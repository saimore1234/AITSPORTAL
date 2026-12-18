using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Services.Field;

namespace SAPB1.Api.Controllers;

/// <summary>
/// Customer self-service (WhatsApp OTP sign-in). Customers are not portal users: a session proves one registered mobile number of one customer of one company,
/// and every query below is bound to that customer. The code is never returned, logged or stored (only a keyed digest); delivery is held unless switched on.
/// </summary>
[ApiController, AllowAnonymous, Route("api/customer-portal")]
public sealed class CustomerPortalController(ServiceDelivery delivery, IDataProtectionProvider protection, ServiceStorage storage, ServiceReportBuilder reports) : ControllerBase
{
    public record RequestCode(string Company, string Mobile);
    public record VerifyCode(string Company, string Mobile, string Code);
    sealed record Who(string Company, int CustomerId, string Name, string Mobile);

    static IActionResult Ok_(object data) => new OkObjectResult(ApiResponse<object>.Ok(data));
    static IActionResult Fail(string message, int status = 400) => new ObjectResult(ApiResponse<object>.Fail(message)) { StatusCode = status };
    static string Sha(string v) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(v)));

    string Pepper(System.Data.IDbConnection db, System.Data.IDbTransaction tx, string company)
    {
        var p = protection.CreateProtector("Service.CustomerOtp.v1");
        var sealedValue = db.QuerySingleOrDefault<string?>("SELECT OtpPepper FROM dbo.SvcMessageSettings WHERE Company=@company", new { company }, tx);
        if (sealedValue != null) return p.Unprotect(sealedValue);
        var fresh = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcMessageSettings WHERE Company=@company", new { company }, tx) == 0)
            db.Execute("INSERT dbo.SvcMessageSettings(Company,OtpPepper) VALUES(@company,@s)", new { company, s = p.Protect(fresh) }, tx);
        else db.Execute("UPDATE dbo.SvcMessageSettings SET OtpPepper=@s WHERE Company=@company", new { company, s = p.Protect(fresh) }, tx);
        return fresh;
    }
    static string Digest(string pepper, string scope, string code) => Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(pepper), Encoding.UTF8.GetBytes(scope + ":" + code)));

    Who? Session(System.Data.IDbConnection db)
    {
        var token = Request.Headers["X-Customer-Session"].ToString();
        if (token.Length is < 20 or > 100) return null;
        return db.QuerySingleOrDefault<Who>(@"SELECT s.Company,s.CustomerId,c.Name,s.Mobile FROM dbo.SvcCustomerSessions s JOIN dbo.SvcCustomers c ON c.Company=s.Company AND c.Id=s.CustomerId
            WHERE s.TokenHash=@h AND s.Revoked=0 AND s.Expires>SYSUTCDATETIME() AND c.Active=1", new { h = Sha(token) });
    }

    [HttpPost("otp/request")]
    public async Task<IActionResult> Request_(RequestCode input)
    {
        var company = (input.Company ?? "").Trim();
        var mobile = (input.Mobile ?? "").Trim();
        if (company.Length is 0 or > 64 || !Regex.IsMatch(mobile, @"^\+[1-9][0-9]{7,14}$")) return Fail("Enter your company code and your registered mobile number with country code.");
        using var db = delivery.Connect();
        db.Open();
        using var tx = db.BeginTransaction();
        var ids = db.Query<int>(@"SELECT DISTINCT c.Id FROM dbo.SvcCustomers c LEFT JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.Id AND s.Active=1
            WHERE c.Company=@company AND c.Active=1 AND (c.WhatsApp=@mobile OR c.Mobile=@mobile OR s.WhatsApp=@mobile OR s.Phone=@mobile)", new { company, mobile }, tx).ToList();
        if (!delivery.Demo)
        {
            var on = db.QuerySingleOrDefault<bool?>("SELECT OtpDelivery FROM dbo.SvcMessageSettings WHERE Company=@company", new { company }, tx);
            if (on != true) return Fail("Sign-in by WhatsApp is not switched on yet. Please contact the service desk.", 409);
        }
        var recent = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcCustomerOtps WHERE Company=@company AND Mobile=@mobile AND Issued>DATEADD(hour,-1,SYSUTCDATETIME())", new { company, mobile }, tx);
        var last = db.ExecuteScalar<DateTime?>("SELECT MAX(Issued) FROM dbo.SvcCustomerOtps WHERE Company=@company AND Mobile=@mobile", new { company, mobile }, tx);
        if (recent >= 3 || (last != null && last.Value.AddSeconds(60) > DateTime.UtcNow)) return Fail("Please wait a minute before asking for another code.", 429);
        // the answer is the same whether or not the number is registered, and a number shared by two customers is never guessed
        if (ids.Count == 1)
        {
            var code = RandomNumberGenerator.GetInt32(1000000).ToString("D6");
            var digest = Digest(Pepper(db, tx, company), $"{company}:{ids[0]}:{mobile}", code);
            db.Execute("UPDATE dbo.SvcCustomerOtps SET Used=1 WHERE Company=@company AND Mobile=@mobile AND Used=0", new { company, mobile }, tx);
            db.Execute("INSERT dbo.SvcCustomerOtps(Company,CustomerId,Mobile,Digest,Expires) VALUES(@company,@id,@mobile,@digest,DATEADD(minute,10,SYSUTCDATETIME()))", new { company, id = ids[0], mobile, digest }, tx);
            delivery.Enqueue(db, tx, company, 0, mobile, "Customer", "Login", $"Your sign-in code is {code}. It is valid for 10 minutes. Never share it with anyone, including our technicians.", code, null);
        }
        else
        {   // keep the attempt visible for rate limiting without any code
            db.Execute("INSERT dbo.SvcCustomerOtps(Company,CustomerId,Mobile,Digest,Expires,Used) VALUES(@company,0,@mobile,REPLICATE('0',64),SYSUTCDATETIME(),1)", new { company, mobile }, tx);
        }
        tx.Commit();
        if (delivery.Demo) await delivery.Process(company);
        return Ok_(new { sent = true });
    }

    [HttpPost("otp/verify")]
    public IActionResult Verify(VerifyCode input)
    {
        var company = (input.Company ?? "").Trim();
        var mobile = (input.Mobile ?? "").Trim();
        if (company.Length is 0 or > 64 || !Regex.IsMatch(mobile, @"^\+[1-9][0-9]{7,14}$") || !Regex.IsMatch(input.Code ?? "", @"^[0-9]{6}$")) return Fail("Incorrect or expired code.", 401);
        using var db = delivery.Connect();
        db.Open();
        using var tx = db.BeginTransaction();
        var row = db.QuerySingleOrDefault(@"SELECT TOP(1) Id id,CustomerId customerId,Digest digest,Failures failures FROM dbo.SvcCustomerOtps WITH(UPDLOCK)
            WHERE Company=@company AND Mobile=@mobile AND Used=0 AND CustomerId>0 AND Expires>SYSUTCDATETIME() ORDER BY Id DESC", new { company, mobile }, tx);
        if (row == null || (int)row.failures >= 5) return Fail("Incorrect or expired code.", 401);
        var expected = Digest(Pepper(db, tx, company), $"{company}:{(int)row.customerId}:{mobile}", input.Code!);
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(expected), Encoding.ASCII.GetBytes((string)row.digest)))
        {
            db.Execute("UPDATE dbo.SvcCustomerOtps SET Failures=Failures+1 WHERE Id=@id", new { id = (long)row.id }, tx);
            tx.Commit();
            return Fail("Incorrect or expired code.", 401);
        }
        db.Execute("UPDATE dbo.SvcCustomerOtps SET Used=1 WHERE Id=@id", new { id = (long)row.id }, tx);
        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).Replace('+', '-').Replace('/', '_').TrimEnd('=');
        db.Execute("INSERT dbo.SvcCustomerSessions(Company,CustomerId,Mobile,TokenHash,Expires) VALUES(@company,@c,@mobile,@h,DATEADD(hour,12,SYSUTCDATETIME()))",
            new { company, c = (int)row.customerId, mobile, h = Sha(token) }, tx);
        tx.Commit();
        return Ok_(new { token });
    }

    [HttpPost("logout")]
    public IActionResult Logout()
    {
        using var db = delivery.Connect();
        var token = Request.Headers["X-Customer-Session"].ToString();
        if (token.Length == 0) return Ok_(new { ok = true });
        db.Execute("UPDATE dbo.SvcCustomerSessions SET Revoked=1 WHERE TokenHash=@h", new { h = Sha(token) });
        return Ok_(new { ok = true });
    }

    [HttpGet("me"), ResponseCache(NoStore = true)]
    public IActionResult Me()
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        var p = new { w.Company, w.CustomerId, name = w.Name };
        var sites = db.Query("SELECT Code code,Site site,City city,Address address FROM dbo.SvcSites WHERE Company=@Company AND CustomerId=@CustomerId AND Active=1 ORDER BY Site", p);
        var equipment = db.Query(@"SELECT a.Id id,a.EquipmentCode code,a.Code siteCode,a.Item item,a.Serial serial,a.Status status,a.WarrantyEnd warrantyEnd,a.AmcEnd amcEnd,it.PhotoAttachmentId photo
            FROM dbo.SvcAssets a LEFT JOIN dbo.SvcItems it ON it.Company=a.Company AND it.Id=a.ItemId WHERE a.Company=@Company AND a.Customer=@name AND a.Active=1 ORDER BY a.Item,a.Serial", p);
        var tickets = db.Query(@"SELECT v.Id id,v.Number number,v.State state,v.Priority priority,v.Category category,v.Description description,v.VisitDate visitDate,v.Code siteCode,v.Kind kind,(SELECT f.Rating FROM dbo.SvcFeedback f WHERE f.Company=v.Company AND f.VisitId=v.Id) rating,
                (SELECT t.DisplayName FROM dbo.SvcTechnicians t WHERE t.Company=v.Company AND t.Username=v.Technician) technician
            FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND (v.Kind='Corrective' OR v.State='Closed') AND v.VisitDate>=DATEADD(month,-18,SYSUTCDATETIME()) ORDER BY v.Id DESC", p);
        var contracts = db.Query(@"SELECT c.AmcNumber amcNumber,c.ContractType contractType,c.Status status,c.StartDate startDate,c.EndDate endDate,c.Frequency frequency,c.SiteCode siteCode,
                (SELECT COUNT(*) FROM dbo.SvcAmcEquipment e WHERE e.Company=c.Company AND e.AmcId=c.Id AND e.Active=1) equipmentCount
            FROM dbo.SvcAmcContracts c WHERE c.Company=@Company AND c.CustomerId=@CustomerId AND c.Status IN ('Active','Approved','Suspended','Expired','Renewed') ORDER BY c.EndDate DESC", p);
        var upcoming = db.Query(@"SELECT TOP(10) v.Number number,v.VisitDate visitDate,v.Code siteCode FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND v.Kind='Preventive' AND v.State IN ('Planned','Assigned') AND v.VisitDate>=CAST(SYSUTCDATETIME() AS date) ORDER BY v.VisitDate", p);
        return Ok_(new { customer = w.Name, sites, equipment, tickets, contracts, upcoming });
    }

    [HttpPost("tickets")]
    public async Task<IActionResult> CreateTicket(FieldServiceController.TicketInput input)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        db.Open();
        using var tx = db.BeginTransaction();
        try
        {
            db.Execute("DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource=@r,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000;", new { r = "Service/" + w.Company.ToUpperInvariant() }, tx);
            // the customer is always the one the session proves, whatever the request says
            var made = FieldServiceController.CreateTicketCore(db, tx, delivery, w.Company, "customer:" + w.CustomerId, "Customer", input with { CustomerId = w.CustomerId, ContactName = input.ContactName ?? w.Name });
            tx.Commit();
            if (delivery.Demo) await delivery.Process(w.Company);
            return Ok_(new { id = made.Id, number = made.Number });
        }
        catch (FieldServiceController.Rule ex) { return Fail(ex.Message); }
    }

    sealed class FileRow { public string RelativePath { get; set; } = ""; public string StorageName { get; set; } = ""; public string? ThumbName { get; set; } public string ContentType { get; set; } = ""; }

    // a customer may open: complaint photographs of their own tickets, their own equipment's photographs, and the item picture of equipment they own
    const string Visible = @"a.Company=@Company AND a.Id=@id AND a.Active=1 AND (
        (a.EntityType='Ticket' AND a.Category IN ('Complaint','AfterService') AND EXISTS(SELECT 1 FROM dbo.SvcVisits v WHERE v.Company=a.Company AND CAST(v.Id AS varchar(20))=a.EntityId AND v.Customer=@name))
     OR (a.EntityType='Equipment' AND EXISTS(SELECT 1 FROM dbo.SvcAssets x WHERE x.Company=a.Company AND CAST(x.Id AS varchar(20))=a.EntityId AND x.Customer=@name))
     OR (a.EntityType='Item' AND a.Category='Photo' AND EXISTS(SELECT 1 FROM dbo.SvcAssets x WHERE x.Company=a.Company AND x.ItemId=TRY_CAST(a.EntityId AS int) AND x.Customer=@name)))";

    IActionResult Serve(long id, bool thumb)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        var a = db.QuerySingleOrDefault<FileRow>($"SELECT a.RelativePath,a.StorageName,a.ThumbName,a.ContentType FROM dbo.SvcAttachments a WHERE {Visible}", new { w.Company, id, name = w.Name });
        if (a == null) return NotFound();
        var useThumb = thumb && a.ThumbName != null;
        var stream = storage.Open(a.RelativePath, useThumb ? a.ThumbName! : a.StorageName);
        if (stream == null) return NotFound();
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        Response.Headers["Cache-Control"] = "private, max-age=300";
        Response.Headers["Content-Security-Policy"] = "default-src 'none'; sandbox";
        return File(stream, useThumb ? "image/jpeg" : a.ContentType);
    }

    public record FeedbackForm(int Rating, string? Comment);

    /// <summary>The customer rates a closed visit of their own, once.</summary>
    [HttpPost("tickets/{id:int}/feedback")]
    public IActionResult Feedback(int id, FeedbackForm form)
    {
        if (form.Rating is < 1 or > 5) return Fail("Choose a rating from 1 to 5.");
        var comment = string.IsNullOrWhiteSpace(form.Comment) ? null : form.Comment.Trim();
        if (comment != null && comment.Length > 500) return Fail("Keep the comment under 500 characters.");
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id AND Customer=@name AND State='Closed'", new { w.Company, id, name = w.Name }) != 1) return NotFound();
        try
        {
            db.Execute("INSERT dbo.SvcFeedback(Company,VisitId,CustomerId,Rating,Comment) VALUES(@Company,@id,@CustomerId,@Rating,@comment)", new { w.Company, id, w.CustomerId, form.Rating, comment });
        }
        catch (Microsoft.Data.SqlClient.SqlException e) when (e.Number is 2601 or 2627) { return Fail("Feedback was already given for this visit."); }
        return Ok_(new { id });
    }

    /// <summary>The customer downloads the report of their own closed visit.</summary>
    [HttpGet("tickets/{id:int}/report.pdf")]
    public IActionResult Report(int id)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id AND Customer=@name AND State='Closed'", new { w.Company, id, name = w.Name }) != 1) return NotFound();
        var pdf = reports.Build(db, w.Company, id);
        if (pdf == null) return NotFound();
        Response.Headers["Cache-Control"] = "private, no-store";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        return File(pdf, "application/pdf", $"service-report-{id}.pdf");
    }

    [HttpGet("attachments/{id:long}/file")] public IActionResult File_(long id) => Serve(id, false);
    [HttpGet("attachments/{id:long}/thumb")] public IActionResult Thumb(long id) => Serve(id, true);

    public sealed class PhotoForm { public List<IFormFile> Files { get; set; } = new(); }

    [HttpPost("tickets/{id:int}/photos"), RequestSizeLimit(60L * 1024 * 1024), RequestFormLimits(MultipartBodyLengthLimit = 60L * 1024 * 1024)]
    public async Task<IActionResult> Photos(int id, [FromForm] PhotoForm form, CancellationToken ct)
    {
        if (form.Files.Count is < 1 or > 10) return Fail("Send 1 to 10 photographs.");
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id AND Customer=@name AND State<>'Closed'", new { w.Company, id, name = w.Name }) != 1) return NotFound();
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcAttachments WHERE Company=@Company AND EntityType='Ticket' AND EntityId=@e AND Category='Complaint' AND Active=1", new { w.Company, e = id.ToString() }) + form.Files.Count > 20)
            return Fail("A ticket can hold up to 20 complaint photographs.");
        var by = "customer:" + w.CustomerId;
        var saved = new List<(string Folder, StoredFile F)>();
        try
        {
            foreach (var file in form.Files)
            {
                var folder = ServiceStorage.Folder(w.Company, "Ticket", id.ToString(), "Complaint");
                await using var stream = file.OpenReadStream();
                var f = await storage.Save(stream, folder, "Complaint", false, ct);
                saved.Add((folder, f));
                var name = Path.GetFileName(file.FileName ?? "photo"); if (name.Length > 200) name = name[^200..];
                db.Execute(@"INSERT dbo.SvcAttachments(Company,EntityType,EntityId,TicketId,Category,OriginalName,StorageName,RelativePath,ContentType,SizeBytes,Sha256,ThumbName,Width,Height,UploadedBy)
                    VALUES(@Company,'Ticket',@e,@id,'Complaint',@name,@StorageName,@RelativePath,@ContentType,@Size,@Sha256,@ThumbName,@Width,@Height,@by)",
                    new { w.Company, e = id.ToString(), id, name, f.StorageName, f.RelativePath, f.ContentType, f.Size, f.Sha256, f.ThumbName, f.Width, f.Height, by });
            }
            return Ok_(new { count = saved.Count });
        }
        catch (StorageRule ex)
        {
            foreach (var (folder, f) in saved) storage.Delete(folder, f.StorageName, f.ThumbName);
            db.Execute("UPDATE dbo.SvcAttachments SET Active=0 WHERE Company=@Company AND UploadedBy=@by AND StorageName IN @n", new { w.Company, by, n = saved.Select(s => s.F.StorageName).ToArray() });
            return Fail(ex.Message);
        }
    }
}
