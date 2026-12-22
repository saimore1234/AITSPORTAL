using System.Data;
using Dapper;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.Services.Field;

namespace SAPB1.Api.Controllers;

// Photographs and documents. Files sit in protected storage (see ServiceStorage); this table holds metadata only (db/048).
// The browser only ever knows an attachment id; every download is authorised here, never served as a static file.
public sealed partial class FieldServiceController
{
    static readonly string[] EntityTypes = ["Customer", "Item", "Equipment", "Ticket", "Amc", "Document"];
    static readonly string[] Categories = ["Photo", "Logo", "Complaint", "BeforeService", "AfterService", "Inspection", "Signature", "Report", "Manual", "Document", "NamePlate"];
    static readonly string[] TicketCategories = ["Complaint", "BeforeService", "AfterService", "Inspection", "Signature", "Report"];

    sealed record Rights(bool All, bool Edit, bool Masters);
    static object ApiFail(string message) => SAPB1.Api.DTOs.Common.ApiResponse<object>.Fail(message);
    sealed class AttRow
    {
        public string EntityType { get; set; } = ""; public string EntityId { get; set; } = ""; public string RelativePath { get; set; } = "";
        public string StorageName { get; set; } = ""; public string? ThumbName { get; set; } public string ContentType { get; set; } = "";
        public string OriginalName { get; set; } = ""; public string UploadedBy { get; set; } = "";
    }
    async Task<Rights> RightsAsync()
    {
        var a = await RoleAccessResolver.ResolveAsync(HttpContext);
        bool Has(string x) => a?.Allows("Service", null, x) == true;
        return new Rights(Has("Create") || Has("Assign") || Has("Masters"), Has("Edit"), Has("Masters"));
    }

    // Does this entity exist for this company, and may this user work with it? Technicians only reach their own calls and equipment.
    bool Reachable(IDbConnection db, Rights r, string type, string id, bool write, out string? error)
    {
        error = null;
        if (!int.TryParse(id, out var n)) { error = "Unknown record."; return false; }
        var p = new { Company, Me, n };
        var exists = type switch
        {
            "Customer" => db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcCustomers WHERE Company=@Company AND Id=@n", p),
            "Item" => db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcItems WHERE Company=@Company AND Id=@n", p),
            "Equipment" => db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcAssets WHERE Company=@Company AND Id=@n", p),
            "Ticket" => db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@n", p),
            "Amc" => 0, // AMC contracts arrive with their own migration
            "Document" => n == 0 ? 1 : 0,
            _ => 0
        };
        if (exists == 0) { error = "Unknown record."; return false; }
        if (r.All) return true;
        if (type == "Item" && !write) return true;   // item photographs and manuals are reference material for every service user
        if (write && !r.Edit) { error = "You do not have permission."; return false; }
        var own = type switch
        {
            "Ticket" => db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@n AND Technician=@Me", p),
            "Equipment" => db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcLines l JOIN dbo.SvcVisits v ON v.Company=l.Company AND v.Id=l.VisitId
                WHERE l.Company=@Company AND l.AssetId=@n AND v.Technician=@Me", p),
            _ => 0
        };
        if (own == 0) { error = "You do not have access to this record."; return false; }
        return true;
    }

    /// <summary>What this person may do in Service, so a screen can show or hide its buttons without loading every record. The API still enforces each action.</summary>
    [HttpGet("access")]
    public async Task<IActionResult> Access()
    {
        var a = await RoleAccessResolver.ResolveAsync(HttpContext);
        bool Has(string x) => a?.Allows("Service", null, x) == true;
        return OkData(new { create = Has("Create"), edit = Has("Edit"), assign = Has("Assign"), masters = Has("Masters"), approve = Has("Approve"), report = Has("Report"), me = Me });
    }

    public sealed class UploadForm
    {
        public string EntityType { get; set; } = "";
        public string EntityId { get; set; } = "";
        public string Category { get; set; } = "";
        public int? EquipmentId { get; set; }
        public List<IFormFile> Files { get; set; } = new();
    }

    [HttpPost("attachments"), RequestSizeLimit(80L * 1024 * 1024), RequestFormLimits(MultipartBodyLengthLimit = 80L * 1024 * 1024)]
    public async Task<IActionResult> Upload([FromForm] UploadForm form, [FromServices] ServiceStorage storage, CancellationToken ct)
    {
        if (!EntityTypes.Contains(form.EntityType) || !Categories.Contains(form.Category)) return Error("Unknown record type or category.");
        if (form.EntityType == "Ticket" && !TicketCategories.Contains(form.Category)) return Error("Choose a ticket file category.");
        if (form.Files.Count is < 1 or > 10) return Error("Send 1 to 10 files.");
        var rights = await RightsAsync();
        using var db = delivery.Connect();
        if (!Reachable(db, rights, form.EntityType, form.EntityId, true, out var denied))
            return denied!.StartsWith("You do not") ? StatusCode(403, ApiFail(denied)) : Error(denied!);
        if (form.EquipmentId is { } eq && db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcAssets WHERE Company=@Company AND Id=@eq", new { Company, eq }) == 0)
            return Error("Unknown equipment.");
        int ticket = form.EntityType == "Ticket" ? int.Parse(form.EntityId) : 0;
        if (form.Category is "BeforeService" or "AfterService")
        {
            if(ticket==0 || db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcVisits v WHERE Company=@Company AND Id=@ticket AND Technician=@Me
                AND ((@Category='BeforeService' AND State='Assigned' AND TechResponse='Accepted') OR (@Category='AfterService' AND State='In progress'))
                AND (@EquipmentId IS NULL OR EXISTS(SELECT 1 FROM dbo.SvcLines l WHERE l.Company=v.Company AND l.VisitId=v.Id AND l.AssetId=@EquipmentId))",
                new{Company,ticket,Me,form.Category,form.EquipmentId})!=1)
                return Error("Only the assigned technician can upload before photos after acceptance and after photos during service.");
        }
        var allowPdf = form.Category is "Manual" or "Document" or "Report";
        var saved = new List<object>();
        var written = new List<(string Path, StoredFile File)>();
        try
        {
            foreach (var file in form.Files)
            {
                var folder = ServiceStorage.Folder(Company, form.EntityType, form.EntityId, form.Category);
                await using var stream = file.OpenReadStream();
                var stored = await storage.Save(stream, folder, form.Category, allowPdf, ct);
                written.Add((folder, stored));
                var name = Path.GetFileName(file.FileName ?? "file");
                if (name.Length > 200) name = name[^200..];
                var id = db.QuerySingle<long>(@"INSERT dbo.SvcAttachments(Company,EntityType,EntityId,TicketId,EquipmentId,Category,OriginalName,StorageName,RelativePath,
                        ContentType,SizeBytes,Sha256,ThumbName,Width,Height,UploadedBy)
                    OUTPUT inserted.Id VALUES(@Company,@EntityType,@EntityId,@ticket,@EquipmentId,@Category,@name,@StorageName,@RelativePath,@ContentType,@Size,@Sha256,@ThumbName,@Width,@Height,@Me)",
                    new { Company, form.EntityType, form.EntityId, ticket = ticket == 0 ? (int?)null : ticket, form.EquipmentId, form.Category, name,
                          stored.StorageName, stored.RelativePath, stored.ContentType, stored.Size, stored.Sha256, stored.ThumbName, stored.Width, stored.Height, Me });
                // the first photograph / manual becomes the record's main one; later files are extra gallery images
                if (form.EntityType == "Item" && form.Category == "Photo") db.Execute("UPDATE dbo.SvcItems SET PhotoAttachmentId=@id WHERE Company=@Company AND Id=@n AND PhotoAttachmentId IS NULL", new { id, Company, n = int.Parse(form.EntityId) });
                if (form.EntityType == "Item" && form.Category == "Manual") db.Execute("UPDATE dbo.SvcItems SET ManualAttachmentId=@id WHERE Company=@Company AND Id=@n", new { id, Company, n = int.Parse(form.EntityId) });
                if (form.EntityType == "Customer" && form.Category == "Logo") db.Execute("UPDATE dbo.SvcCustomers SET LogoAttachmentId=@id WHERE Company=@Company AND Id=@n", new { id, Company, n = int.Parse(form.EntityId) });
                db.Execute("INSERT dbo.SvcAudit(Company,EntityType,EntityId,Action,ChangedBy,Detail) VALUES(@Company,@t,@e,'FileAdded',@Me,@d)", new { Company, t = form.EntityType, e = form.EntityId, Me, d = form.Category + " " + name });
                saved.Add(new { id, name, stored.ContentType, stored.Size, hasThumb = stored.ThumbName != null });
            }
            return OkData(saved);
        }
        catch (StorageRule ex)
        {
            foreach (var (folder, f) in written) storage.Delete(folder, f.StorageName, f.ThumbName);
            if (saved.Count > 0) db.Execute("UPDATE dbo.SvcAttachments SET Active=0,RemovedBy=@Me,RemovedAt=SYSUTCDATETIME() WHERE Company=@Company AND StorageName IN @names",
                new { Me, Company, names = written.Select(w => w.File.StorageName).ToArray() });
            return Error(ex.Message);
        }
    }

    [HttpGet("attachments")]
    public async Task<IActionResult> Attachments([FromQuery] string entityType, [FromQuery] string entityId, [FromQuery] string? category = null)
    {
        if (!EntityTypes.Contains(entityType)) return Error("Unknown record type.");
        var rights = await RightsAsync();
        using var db = delivery.Connect();
        if (!Reachable(db, rights, entityType, entityId, false, out var denied)) return denied!.StartsWith("You do not") ? StatusCode(403, ApiFail(denied)) : Error(denied!);
        var rows = db.Query(@"SELECT Id id,Category category,OriginalName name,ContentType contentType,SizeBytes size,CAST(CASE WHEN ThumbName IS NULL THEN 0 ELSE 1 END AS bit) hasThumb,
                UploadedBy uploadedBy,UploadedAt uploadedAt,EquipmentId equipmentId
            FROM dbo.SvcAttachments WHERE Company=@Company AND EntityType=@entityType AND EntityId=@entityId AND Active=1 AND (@category IS NULL OR Category=@category)
            ORDER BY Id", new { Company, entityType, entityId, category });
        return OkData(rows);
    }

    async Task<IActionResult> Serve(long id, bool thumb, ServiceStorage storage)
    {
        using var db = delivery.Connect();
        var a = db.QuerySingleOrDefault<AttRow>(
            @"SELECT EntityType,EntityId,RelativePath,StorageName,ThumbName,ContentType,OriginalName,UploadedBy FROM dbo.SvcAttachments WHERE Company=@Company AND Id=@id AND Active=1", new { Company, id });
        if (a == null) return NotFound();
        var rights = await RightsAsync();
        if (!Reachable(db, rights, a.EntityType, a.EntityId, false, out _)) return NotFound();   // a hidden record is reported as missing
        var useThumb = thumb && a.ThumbName != null;
        var stream = storage.Open(a.RelativePath, useThumb ? a.ThumbName! : a.StorageName);
        if (stream == null) return NotFound();
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        Response.Headers["Cache-Control"] = "private, max-age=300";
        Response.Headers["Content-Security-Policy"] = "default-src 'none'; sandbox";
        var type = useThumb ? "image/jpeg" : a.ContentType;
        if (type == "application/pdf") return File(stream, type, a.OriginalName);   // downloaded, never rendered inside the portal origin
        return File(stream, type);
    }

    [HttpGet("attachments/{id:long}/file")]
    public Task<IActionResult> AttachmentFile(long id, [FromServices] ServiceStorage storage) => Serve(id, false, storage);
    [HttpGet("attachments/{id:long}/thumb")]
    public Task<IActionResult> AttachmentThumb(long id, [FromServices] ServiceStorage storage) => Serve(id, true, storage);

    [HttpDelete("attachments/{id:long}")]
    public async Task<IActionResult> RemoveAttachment(long id)
    {
        var rights = await RightsAsync();
        using var db = delivery.Connect();
        var a = db.QuerySingleOrDefault<AttRow>("SELECT EntityType,EntityId,UploadedBy FROM dbo.SvcAttachments WHERE Company=@Company AND Id=@id AND Active=1", new { Company, id });
        if (a == null) return NotFound();
        if (!Reachable(db, rights, a.EntityType, a.EntityId, true, out _)) return NotFound();
        if (db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcAttachments WHERE Company=@Company AND Id=@id AND Category IN ('BeforeService','AfterService')",new{Company,id})>0)
            return Error("Service evidence is retained with the call.");
        if (!rights.All && a.UploadedBy != Me) return StatusCode(403, ApiFail("Only the uploader or a service administrator can remove a file."));
        db.Execute(@"UPDATE dbo.SvcAttachments SET Active=0,RemovedBy=@Me,RemovedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Id=@id;
            INSERT dbo.SvcAudit(Company,EntityType,EntityId,Action,ChangedBy,Detail) VALUES(@Company,@EntityType,@EntityId,'FileRemoved',@Me,@detail)",
            new { Company, id, Me, a.EntityType, a.EntityId, detail = "attachment " + id });
        return OkData(new { id });
    }
}
