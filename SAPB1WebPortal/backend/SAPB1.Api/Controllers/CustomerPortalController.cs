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
public sealed partial class CustomerPortalController(ServiceDelivery delivery, IDataProtectionProvider protection, ServiceStorage storage, ServiceReportBuilder reports, ServicePayments pay) : ControllerBase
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
        if (recent >= 10 || (last != null && last.Value.AddSeconds(30) > DateTime.UtcNow)) return Fail("Please wait a minute before asking for another code.", 429);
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
        await delivery.Process(company);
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
        // too many wrong guesses for this number in a short time, whichever code they were against
        if (db.ExecuteScalar<int>("SELECT ISNULL(SUM(Failures),0) FROM dbo.SvcCustomerOtps WHERE Company=@company AND Mobile=@mobile AND Issued>DATEADD(minute,-15,SYSUTCDATETIME())", new { company, mobile }, tx) >= 10)
            return Fail("Too many incorrect codes. Please wait a few minutes and try again.", 429);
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
        var sites = db.Query("SELECT s.Code code,s.Site site,s.City city,COALESCE(NULLIF(LTRIM(RTRIM(s.Address)),''),NULLIF(c.ShippingAddress,''),c.BillingAddress) address FROM dbo.SvcSites s JOIN dbo.SvcCustomers c ON s.Company=c.Company AND s.CustomerId=c.Id WHERE s.Company=@Company AND s.CustomerId=@CustomerId AND s.Active=1 ORDER BY s.Site", p);
        var equipment = db.Query(@"SELECT a.Id id,a.EquipmentCode code,a.Code siteCode,it.ItemCode itemCode,a.Item item,a.Serial serial,a.Status status,a.WarrantyEnd warrantyEnd,a.AmcEnd amcEnd,it.PhotoAttachmentId photo
            FROM dbo.SvcAssets a LEFT JOIN dbo.SvcItems it ON it.Company=a.Company AND it.Id=a.ItemId WHERE a.Company=@Company AND a.Customer=@name AND a.Active=1 ORDER BY a.Item,a.Serial", p);
        var tickets = db.Query(@"SELECT v.Id id,v.Number number,v.State state,v.Priority priority,v.Category category,v.Description description,v.VisitDate visitDate,v.Code siteCode,v.Kind kind,(SELECT f.Rating FROM dbo.SvcFeedback f WHERE f.Company=v.Company AND f.VisitId=v.Id) rating,
                v.CustomerConfirmedAt confirmedAt,v.TravelStatus travelStatus,(SELECT TOP(1) q.RequestedDate FROM dbo.SvcRescheduleRequests q WHERE q.Company=v.Company AND q.VisitId=v.Id AND q.Status='Requested') requestedDate,(SELECT TOP(1) q.Status FROM dbo.SvcRescheduleRequests q WHERE q.Company=v.Company AND q.VisitId=v.Id ORDER BY q.Id DESC) lastRequest,
                (SELECT t.DisplayName FROM dbo.SvcTechnicians t WHERE t.Company=v.Company AND t.Username=v.Technician) technician
            FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND (v.Kind='Corrective' OR v.State='Closed') AND v.VisitDate>=DATEADD(month,-18,SYSUTCDATETIME()) ORDER BY v.Id DESC", p);
        var contracts = db.Query(@"SELECT c.Id id,c.AmcNumber amcNumber,c.ContractType contractType,c.Status status,c.StartDate startDate,c.EndDate endDate,c.Frequency frequency,c.SiteCode siteCode,
                (SELECT COUNT(*) FROM dbo.SvcAmcEquipment e WHERE e.Company=c.Company AND e.AmcId=c.Id AND e.Active=1) equipmentCount
            FROM dbo.SvcAmcContracts c WHERE c.Company=@Company AND c.CustomerId=@CustomerId AND c.Status IN ('Active','Approved','Suspended','Expired','Renewed') ORDER BY c.EndDate DESC", p);
        var upcoming = db.Query(@"SELECT TOP(10) v.Id id,v.Number number,v.State state,v.VisitDate visitDate,v.Code siteCode,v.CustomerConfirmedAt confirmedAt,(SELECT TOP(1) q.RequestedDate FROM dbo.SvcRescheduleRequests q WHERE q.Company=v.Company AND q.VisitId=v.Id AND q.Status='Requested') requestedDate FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND v.Kind='Preventive' AND v.State IN ('Planned','Assigned') AND v.VisitDate>=CAST(SYSUTCDATETIME() AS date) ORDER BY v.VisitDate", p);
        // recent progress on this customer's calls: only the event name, call number and time are shown, never notes, positions or names of staff
        var activity = db.Query(@"SELECT TOP(12) h.Id AS id,h.Event AS ev,v.Id AS visitId,v.Number AS number,h.Recorded AS at FROM dbo.SvcHistory h JOIN dbo.SvcVisits v ON v.Company=h.Company AND v.Id=h.VisitId
            WHERE h.Company=@Company AND v.Customer=@name AND h.Event IN ('Registered','Scheduled','Assign','Accept','Start travel','Arrived','Check in','Check out','Verify','Reschedule','Reschedule requested','Reschedule declined','Customer confirmed')
            ORDER BY h.Id DESC", p);
        // things that need the customer: unconfirmed visits in the next week, visits waiting for their code, closed visits not yet rated, contracts ending soon
        var attention = db.Query(@"SELECT 'confirm' AS kind,v.Id AS id,v.Number AS label,v.VisitDate AS date FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND v.Active=1 AND v.State IN ('Planned','Assigned') AND v.CustomerConfirmedAt IS NULL AND v.VisitDate BETWEEN CAST(SYSUTCDATETIME() AS date) AND DATEADD(day,7,CAST(SYSUTCDATETIME() AS date))
            UNION ALL SELECT 'code',v.Id,v.Number,v.VisitDate FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND v.Active=1 AND v.State='Awaiting OTP'
            UNION ALL SELECT 'rate',v.Id,v.Number,v.ClosedAt FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND v.Active=1 AND v.State='Closed' AND v.ClosedAt>=DATEADD(day,-30,SYSUTCDATETIME()) AND NOT EXISTS(SELECT 1 FROM dbo.SvcFeedback f WHERE f.Company=v.Company AND f.VisitId=v.Id)
            UNION ALL SELECT 'renew',c.Id,c.AmcNumber,c.EndDate FROM dbo.SvcAmcContracts c WHERE c.Company=@Company AND c.CustomerId=@CustomerId AND c.Status='Active' AND c.EndDate BETWEEN CAST(SYSUTCDATETIME() AS date) AND DATEADD(day,30,CAST(SYSUTCDATETIME() AS date))", p);
        var health = db.QuerySingle(@"SELECT
              (SELECT COUNT(*) FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND v.Active=1 AND v.Kind='Corrective' AND v.State<>'Closed') AS openCalls,
              (SELECT COUNT(*) FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND v.Active=1 AND v.State IN ('Planned','Assigned') AND v.VisitDate<CAST(SYSUTCDATETIME() AS date)) AS overdueVisits,
              (SELECT COUNT(*) FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND v.Active=1 AND v.State='Closed' AND v.ClosedAt>=DATEADD(day,-90,SYSUTCDATETIME())) AS closed90,
              (SELECT MAX(v.ClosedAt) FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND v.State='Closed') AS lastServiceAt,
              (SELECT MIN(v.VisitDate) FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Customer=@name AND v.Active=1 AND v.State IN ('Planned','Assigned') AND v.VisitDate>=CAST(SYSUTCDATETIME() AS date)) AS nextVisit,
              (SELECT AVG(CAST(f.Rating AS decimal(4,2))) FROM dbo.SvcFeedback f JOIN dbo.SvcVisits v ON v.Company=f.Company AND v.Id=f.VisitId WHERE f.Company=@Company AND v.Customer=@name) AS avgRating,
              (SELECT COUNT(*) FROM dbo.SvcAssets a WHERE a.Company=@Company AND a.Customer=@name AND a.Active=1 AND NOT EXISTS(SELECT 1 FROM dbo.SvcAmcEquipment e JOIN dbo.SvcAmcContracts c ON c.Company=e.Company AND c.Id=e.AmcId
                  WHERE e.Company=a.Company AND e.AssetId=a.Id AND e.Active=1 AND c.Status='Active' AND c.EndDate>=CAST(SYSUTCDATETIME() AS date))) AS uncovered", p);
        return Ok_(new { customer = w.Name, sites, equipment, tickets, contracts, upcoming, activity, attention, health });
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
            if(db.ExecuteScalar<int>("DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource=@r,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000; SELECT @n;", new { r = "Service/" + w.Company.ToUpperInvariant() }, tx)<0)
                return Fail("Another service change is in progress. Please retry.",409);
            // the customer is always the one the session proves, whatever the request says
            var made = FieldServiceController.CreateTicketCore(db, tx, delivery, w.Company, "customer:" + w.CustomerId, "Customer", input with { CustomerId = w.CustomerId, ContactName = input.ContactName ?? w.Name });
            db.Execute("UPDATE dbo.SvcVisits SET ClosurePhone=@Mobile WHERE Company=@Company AND Id=@id",new{w.Mobile,w.Company,id=made.Id},tx);
            tx.Commit();
            await delivery.Process(w.Company);
            return Ok_(new { id = made.Id, number = made.Number });
        }
        catch (FieldServiceController.Rule ex) { return Fail(ex.Message); }
    }

    sealed class FileRow { public string RelativePath { get; set; } = ""; public string StorageName { get; set; } = ""; public string? ThumbName { get; set; } public string ContentType { get; set; } = ""; }

    // a customer may open: complaint photographs of their own tickets, their own equipment's photographs, and the item picture of equipment they own
    const string Visible = @"a.Company=@Company AND a.Id=@id AND a.Active=1 AND (
        (a.EntityType='Ticket' AND a.Category IN ('Complaint','BeforeService','AfterService') AND EXISTS(SELECT 1 FROM dbo.SvcVisits v WHERE v.Company=a.Company AND CAST(v.Id AS varchar(20))=a.EntityId AND v.Customer=@name))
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

    void Trail(System.Data.IDbConnection db, Who w, int visitId, string action, string detail) =>
        db.Execute("INSERT dbo.SvcAudit(Company,EntityType,EntityId,Action,ChangedBy,Detail) VALUES(@Company,'Ticket',@sid,@action,@actor,@detail)", new { w.Company, sid = visitId.ToString(), action, actor = "customer:" + w.CustomerId, detail });

    sealed record Stage(string Key, string Label, DateTime? At, bool Evidence);

    /// <summary>One of the customer's own calls with a progress timeline built only from recorded events: a step with no record is never shown as done, and positions are never exposed.</summary>
    [HttpGet("tickets/{id:int}"), ResponseCache(NoStore = true)]
    public IActionResult TicketDetail(int id)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        var v = db.QuerySingleOrDefault(@"SELECT v.Id,v.Number,v.Kind,v.State,v.Priority,v.Category,v.Description,v.VisitDate,v.Code,v.Site,v.Technician,v.TechResponse,v.TechRespondedAt,v.TravelStatus,v.CustomerConfirmedAt,v.CheckIn,v.CheckOut,v.ClosedAt,v.CreatedAt,v.Version,
                (SELECT t.DisplayName FROM dbo.SvcTechnicians t WHERE t.Company=v.Company AND t.Username=v.Technician) TechName,
                (SELECT t.Mobile FROM dbo.SvcTechnicians t WHERE t.Company=v.Company AND t.Username=v.Technician) TechMobile,
                (SELECT f.Rating FROM dbo.SvcFeedback f WHERE f.Company=v.Company AND f.VisitId=v.Id) Rating,
                (SELECT TOP(1) q.RequestedDate FROM dbo.SvcRescheduleRequests q WHERE q.Company=v.Company AND q.VisitId=v.Id AND q.Status='Requested') RequestedDate
            FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Id=@id AND v.Customer=@name AND v.Active=1", new { w.Company, id, name = w.Name });
        if (v == null) return NotFound();
        var events = db.Query("SELECT Id,Event,Recorded FROM dbo.SvcHistory WHERE Company=@Company AND VisitId=@id ORDER BY Id", new { w.Company, id }).ToList();
        long lastAssign = events.Where(e => (string)e.Event == "Assign").Select(e => (long)e.Id).DefaultIfEmpty(0).Max();
        DateTime? At(string ev, bool sinceAssign) => events.Where(e => (string)e.Event == ev && (!sinceAssign || (long)e.Id > lastAssign)).Select(e => (DateTime?)e.Recorded).LastOrDefault();
        string state = v.State;
        bool started = v.CheckIn != null, finished = v.CheckOut != null, closed = state == "Closed";
        var stages = new List<Stage>
        {
            new("registered", "Request registered", At("Registered", false) ?? At("Scheduled", false) ?? (DateTime?)v.CreatedAt, true),
            new("assigned", "Technician assigned", v.Technician != null ? At("Assign", false) : null, v.Technician != null || started),
            new("accepted", "Technician accepted", (DateTime?)v.TechRespondedAt, v.TechResponse == "Accepted"),
            new("onway", "Technician on the way", At("Start travel", true), v.TravelStatus != null && At("Start travel", true) != null),
            new("arrived", "Technician arrived", At("Arrived", true), v.TravelStatus == "Arrived"),
            new("checkin", "Checked in", (DateTime?)v.CheckIn, started),
            new("inspection", "Inspection in progress", events.Where(e => (string)e.Event == "Inspection").Select(e => (DateTime?)e.Recorded).FirstOrDefault(), events.Any(e => (string)e.Event == "Inspection") || finished),
            new("checkout", "Checked out", (DateTime?)v.CheckOut, finished),
            new("verify", "Customer verification", closed ? (DateTime?)v.ClosedAt : At("Request OTP", false), closed),
            new("closed", "Closed", (DateTime?)v.ClosedAt, closed),
        };
        int last = stages.FindLastIndex(s => s.Evidence);
        var timeline = stages.Select((s, i) => new
        {
            key = s.Key, label = s.Label, at = s.At,
            status = s.Evidence ? "done" : i < last ? "skipped" : i == last + 1 && !closed ? "current" : "pending",
        }).ToList();
        bool travelling = v.TravelStatus != null && state is "Assigned" or "In progress";
        string next = state switch
        {
            "Planned" => "The service team will assign a technician. You will see the technician's name here.",
            "Assigned" => v.TravelStatus == "OnTheWay" ? "Your technician is on the way." : v.TravelStatus == "Arrived" ? "Your technician has arrived and will start the visit." : "Your technician will accept the call and set off. You can confirm the date or ask for another.",
            "In progress" => "The work is in progress.",
            "Work completed" => "The technician has finished. A completion code will be sent to your WhatsApp.",
            "Awaiting OTP" => "Share the completion code sent to your WhatsApp with the technician only if you are satisfied with the work.",
            "Closed" => v.Rating == null ? "This visit is closed. Please rate the service." : "This visit is closed. Thank you for your feedback.",
            _ => ""
        };
        var equipment = db.Query(@"SELECT a.Id id,a.EquipmentCode code,a.Item item,a.Serial serial,l.Outcome outcome FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId WHERE l.Company=@Company AND l.VisitId=@id ORDER BY a.Id", new { w.Company, id });
        return Ok_(new
        {
            id = (int)v.Id, number = (string)v.Number, kind = (string)v.Kind, state, priority = (string?)v.Priority, category = (string?)v.Category, description = (string?)v.Description, site = (string)v.Site, siteCode = (string)v.Code,
            visitDate = (DateTime)v.VisitDate, confirmedAt = (DateTime?)v.CustomerConfirmedAt, requestedDate = (DateTime?)v.RequestedDate, rating = (int?)v.Rating, version = (int)v.Version,
            technician = v.Technician == null ? null : new { name = (string?)v.TechName ?? "Your technician", phone = state is "Assigned" or "In progress" && v.TravelStatus != null ? (string?)v.TechMobile : null },
            equipment, timeline, next, serverTime = DateTime.UtcNow
        });
    }

    /// <summary>One of the customer's own contracts: status, cover, every covered machine with its included and excluded spares, upcoming preventive visits and renewal state.</summary>
    [HttpGet("contracts/{id:int}"), ResponseCache(NoStore = true)]
    public IActionResult ContractDetail(int id)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        var c = db.QuerySingleOrDefault(@"SELECT c.Id,c.AmcNumber,c.ContractType,c.Status,c.StartDate,c.EndDate,c.Frequency,c.IncludedVisits,c.SlaResponseHours,c.PaymentStatus,c.RenewalReminderAt,c.RenewedFromId,c.SiteCode,s.Site,
                DATEDIFF(day,CAST(SYSUTCDATETIME() AS date),c.EndDate) DaysLeft,
                (SELECT TOP(1) n.Status FROM dbo.SvcAmcContracts n WHERE n.Company=c.Company AND n.RenewedFromId=c.Id AND n.Status<>'Cancelled' ORDER BY n.Id DESC) RenewalStatus
            FROM dbo.SvcAmcContracts c LEFT JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.CustomerId AND s.Code=c.SiteCode
            WHERE c.Company=@Company AND c.Id=@id AND c.CustomerId=@CustomerId AND c.Status IN ('Approved','Active','Suspended','Expired','Renewed')", new { w.Company, id, w.CustomerId });
        if (c == null) return NotFound();
        var machines = db.Query(@"SELECT a.Id id,a.EquipmentCode code,a.Item item,a.Serial serial,e.Coverage coverage,e.Frequency frequency,e.IncludedSpares includedSpares,e.ExcludedSpares excludedSpares,a.LastServiceAt lastServiceAt
            FROM dbo.SvcAmcEquipment e JOIN dbo.SvcAssets a ON a.Company=e.Company AND a.Id=e.AssetId WHERE e.Company=@Company AND e.AmcId=@id AND e.Active=1 ORDER BY e.Id", new { w.Company, id });
        var visits = db.Query(@"SELECT TOP(12) v.Id id,v.Number number,v.VisitDate visitDate,v.State state,v.CustomerConfirmedAt confirmedAt
            FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.AmcId=@id AND v.Active=1 AND v.State IN ('Planned','Assigned') AND v.VisitDate>=CAST(SYSUTCDATETIME() AS date) ORDER BY v.VisitDate", new { w.Company, id });
        var done = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND AmcId=@id AND Active=1 AND State='Closed'", new { w.Company, id });
        string renewal = (string?)c.RenewalStatus != null ? ((string)c.RenewalStatus == "Active" || (string)c.RenewalStatus == "Approved" ? "Renewed" : "Renewal in progress")
            : (string)c.Status == "Renewed" ? "Renewed" : (string)c.Status == "Expired" ? "Expired, please renew" : (int)c.DaysLeft <= 60 ? "Due for renewal" : "Not due yet";
        return Ok_(new
        {
            id = (int)c.Id, amcNumber = (string)c.AmcNumber, contractType = (string)c.ContractType, status = (string)c.Status, startDate = (DateTime)c.StartDate, endDate = (DateTime)c.EndDate, daysLeft = (int)c.DaysLeft,
            frequency = (string)c.Frequency, includedVisits = (int?)c.IncludedVisits, responseHours = (int?)c.SlaResponseHours, siteCode = (string)c.SiteCode, site = (string?)c.Site, renewal, renewalReminderAt = (DateTime?)c.RenewalReminderAt,
            visitsDone = done, machines, upcoming = visits
        });
    }

    /// <summary>One of the customer's own machines: details, the contract and warranty that cover it, and its service history of closed visits.</summary>
    [HttpGet("equipment/{id:int}"), ResponseCache(NoStore = true)]
    public IActionResult EquipmentDetail(int id)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        var a = db.QuerySingleOrDefault(@"SELECT a.Id,a.EquipmentCode,a.Item,a.Serial,a.Code,a.Status,a.WarrantyEnd,a.AmcEnd,a.LastServiceAt,a.InstallDate,s.Site
            FROM dbo.SvcAssets a LEFT JOIN dbo.SvcSites s ON s.Company=a.Company AND s.Code=a.Code AND s.CustomerId=@CustomerId WHERE a.Company=@Company AND a.Id=@id AND a.Customer=@name AND a.Active=1", new { w.Company, id, w.CustomerId, name = w.Name });
        if (a == null) return NotFound();
        var cover = db.QuerySingleOrDefault(@"SELECT TOP(1) c.Id id,c.AmcNumber amcNumber,c.ContractType contractType,c.Status status,c.StartDate startDate,c.EndDate endDate,e.Coverage coverage,e.Frequency frequency,e.IncludedSpares includedSpares,e.ExcludedSpares excludedSpares
            FROM dbo.SvcAmcEquipment e JOIN dbo.SvcAmcContracts c ON c.Company=e.Company AND c.Id=e.AmcId WHERE e.Company=@Company AND e.AssetId=@id AND e.Active=1 AND c.CustomerId=@CustomerId AND c.Status IN ('Active','Approved','Suspended')
            ORDER BY c.EndDate DESC", new { w.Company, id, w.CustomerId });
        var history = db.Query(@"SELECT TOP(30) v.Id id,v.Number number,v.Kind kind,v.VisitDate visitDate,v.ClosedAt closedAt,l.Outcome outcome,v.Category category,(SELECT f.Rating FROM dbo.SvcFeedback f WHERE f.Company=v.Company AND f.VisitId=v.Id) rating
            FROM dbo.SvcLines l JOIN dbo.SvcVisits v ON v.Company=l.Company AND v.Id=l.VisitId WHERE l.Company=@Company AND l.AssetId=@id AND v.Customer=@name AND v.Active=1 AND v.State='Closed' ORDER BY v.ClosedAt DESC", new { w.Company, id, name = w.Name });
        var next = db.QuerySingleOrDefault(@"SELECT TOP(1) v.Id id,v.Number number,v.VisitDate visitDate,v.Kind kind FROM dbo.SvcLines l JOIN dbo.SvcVisits v ON v.Company=l.Company AND v.Id=l.VisitId
            WHERE l.Company=@Company AND l.AssetId=@id AND v.Customer=@name AND v.Active=1 AND v.State IN ('Planned','Assigned') AND v.VisitDate>=CAST(SYSUTCDATETIME() AS date) ORDER BY v.VisitDate", new { w.Company, id, name = w.Name });
        return Ok_(new
        {
            id = (int)a.Id, code = (string?)a.EquipmentCode, item = (string)a.Item, serial = (string)a.Serial, site = (string?)a.Site, siteCode = (string)a.Code, status = (string)a.Status,
            warrantyEnd = (DateTime?)a.WarrantyEnd, installDate = (DateTime?)a.InstallDate, lastServiceAt = (DateTime?)a.LastServiceAt, cover, nextVisit = next, history
        });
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
            Trail(db, w, id, "Feedback", $"{form.Rating}/5");
        }
        catch (Microsoft.Data.SqlClient.SqlException e) when (e.Number is 2601 or 2627) { return Fail("Feedback was already given for this visit."); }
        return Ok_(new { id });
    }

    /// <summary>Payment information for the customer's own call: the invoice, what is outstanding, and the payments made.</summary>
    [HttpGet("tickets/{id:int}/billing")]
    public IActionResult Billing(int id)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id AND Customer=@name", new { w.Company, id, name = w.Name }) != 1) return NotFound();
        var view = pay.View(db, w.Company, id);
        return Ok_(view ?? new { enabled = false });
    }

    /// <summary>Pay now: a fresh request for the current balance. Nothing is sent to WhatsApp; the customer is already here.</summary>
    [HttpPost("tickets/{id:int}/pay")]
    public IActionResult PayNow(int id)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id AND Customer=@name", new { w.Company, id, name = w.Name }) != 1) return NotFound();
        var modes = db.ExecuteScalar<string>("SELECT PaymentModes FROM dbo.SvcBillingSettings WHERE Company=@Company", new { w.Company }) ?? "";
        var mode = new[] { "Gateway", "UpiQr", "Test" }.FirstOrDefault(m => modes.Split(',', StringSplitOptions.TrimEntries).Contains(m));
        if (mode == null) return Fail("Online payment is not available for this company.", 409);
        try { return Ok_(pay.Initiate(w.Company, id, mode, "customer:" + w.Mobile, false)); }
        catch (PaymentRefused e) { return Fail(e.Message, e.Status); }
    }

    [HttpGet("tickets/{id:int}/invoice.pdf")]
    public IActionResult InvoicePdf(int id)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id AND Customer=@name", new { w.Company, id, name = w.Name }) != 1) return NotFound();
        var pdf = ServicePayments.InvoicePdf(db, w.Company, id);
        return pdf == null ? NotFound() : File(pdf, "application/pdf", $"service-invoice-{id}.pdf");
    }

    [HttpGet("receipts/{paymentId:long}.pdf")]
    public IActionResult Receipt(long paymentId)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcPayments p JOIN dbo.SvcVisits v ON v.Company=p.Company AND v.Id=p.VisitId WHERE p.Company=@Company AND p.Id=@paymentId AND v.Customer=@name", new { w.Company, paymentId, name = w.Name }) != 1) return NotFound();
        var pdf = ServicePayments.ReceiptPdf(db, w.Company, paymentId);
        return pdf == null ? NotFound() : File(pdf, "application/pdf", $"payment-receipt-{paymentId}.pdf");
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

    /// <summary>The customer confirms that the planned date suits them. Confirmation is cleared if the visit is moved.</summary>
    [HttpPost("tickets/{id:int}/confirm")]
    public IActionResult Confirm(int id)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        var v = db.QuerySingleOrDefault("SELECT State,VisitDate,CustomerConfirmedAt FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id AND Customer=@name", new { w.Company, id, name = w.Name });
        if (v == null) return NotFound();
        if ((string)v.State is not ("Planned" or "Assigned") || (DateTime)v.VisitDate < DateTime.UtcNow.Date) return Fail("Only an upcoming visit can be confirmed.");
        if (v.CustomerConfirmedAt != null) return Fail("You have already confirmed this visit.");
        db.Execute(@"UPDATE dbo.SvcVisits SET CustomerConfirmedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Id=@id;
            INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Customer confirmed',@actor,@d)",
            new { w.Company, id, actor = "customer:" + w.CustomerId, d = ((DateTime)v.VisitDate).ToString("dd MMM yyyy") });
        Trail(db, w, id, "Confirmed", ((DateTime)v.VisitDate).ToString("yyyy-MM-dd"));
        return Ok_(new { id });
    }

    public record RescheduleForm(DateTime Date, string? Reason);

    /// <summary>The customer asks for another date. Nothing moves until the visit's regional administrator approves.</summary>
    [HttpPost("tickets/{id:int}/reschedule")]
    public IActionResult RequestReschedule(int id, RescheduleForm form)
    {
        var reason = (form.Reason ?? "").Trim();
        if (reason.Length is < 3 or > 300) return Fail("Give a short reason (3 to 300 characters).");
        var day = form.Date.Date;
        if (day <= DateTime.UtcNow.Date || day > DateTime.UtcNow.Date.AddYears(1)) return Fail("Choose a date after today and within one year.");
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        var v = db.QuerySingleOrDefault("SELECT State,VisitDate FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id AND Customer=@name", new { w.Company, id, name = w.Name });
        if (v == null) return NotFound();
        if ((string)v.State is not ("Planned" or "Assigned")) return Fail("A visit that has started or finished cannot be moved.");
        if (day == ((DateTime)v.VisitDate).Date) return Fail("That is already the planned date.");
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcRescheduleRequests WHERE Company=@Company AND VisitId=@id", new { w.Company, id }) >= 3) return Fail("This visit has reached the limit of three reschedule requests. Please call the service desk.");
        db.Open();
        using var tx = db.BeginTransaction();
        try
        {
            db.Execute(@"INSERT dbo.SvcRescheduleRequests(Company,VisitId,CustomerId,RequestedDate,Reason) VALUES(@Company,@id,@CustomerId,@day,@reason);
                INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Reschedule requested',@actor,@d)",
                new { w.Company, id, w.CustomerId, day, reason, actor = "customer:" + w.CustomerId, d = $"{day:dd MMM yyyy}: {reason}" }, tx);
            tx.Commit();
            Trail(db, w, id, "RescheduleRequested", $"{day:yyyy-MM-dd}");
        }
        catch (Microsoft.Data.SqlClient.SqlException e) when (e.Number is 2601 or 2627) { return Fail("You already have a pending request for this visit."); }
        return Ok_(new { id });
    }

    /// <summary>The customer downloads the agreement of their own contract once it is approved.</summary>
    [HttpGet("contracts/{id:int}/agreement.pdf")]
    public IActionResult Agreement(int id)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcAmcContracts WHERE Company=@Company AND Id=@id AND CustomerId=@CustomerId AND Status IN ('Approved','Active','Suspended','Expired','Renewed')", new { w.Company, id, w.CustomerId }) != 1) return NotFound();
        var pdf = reports.BuildAgreement(db, w.Company, id);
        if (pdf == null) return NotFound();
        Response.Headers["Cache-Control"] = "private, no-store";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        return File(pdf, "application/pdf", $"amc-agreement-{id}.pdf");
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
