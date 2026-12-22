using System.Data;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Field;

namespace SAPB1.Api.Controllers.Workspace;

/// <summary>A business rule the caller broke. Always the caller's message, never an internal one.</summary>
public sealed class WfRule(string message, int status = 400) : Exception(message) { public int Status { get; } = status; }

/// <summary>
/// What the Project Management and CRM controllers have in common: the signed-in company and user (taken only from the validated token),
/// one transaction per change with a company lock, document numbering, the shared activity log, notifications, approvals, comments, files and saved filters.
/// Every row carries the company, so one company can never read or change another's records.
/// </summary>
public abstract class WorkspaceBase(IPortalConnectionFactory portal, ICompanyContext context, ServiceStorage storage) : ControllerBase
{
    protected abstract string ModuleKey { get; }          // "Project" or "Crm": the permission module and the Module column
    protected string Company => !string.IsNullOrWhiteSpace(context.CompanyCode) ? context.CompanyCode : throw new UnauthorizedAccessException();
    protected string Me => context.Username;
    protected IDbConnection Open() { var db = portal.CreateConnection(); db.Open(); return db; }

    protected static IActionResult Ok_(object? data, string? message = null) => new OkObjectResult(ApiResponse<object>.Ok(data ?? new { }, message));
    protected static IActionResult Fail(string message, int status = 400) => new ObjectResult(ApiResponse<object>.Fail(message)) { StatusCode = status };
    protected static void Check(bool ok, string message, int status = 400) { if (!ok) throw new WfRule(message, status); }

    protected async Task<RoleAccess?> AccessAsync() => await RoleAccessResolver.ResolveAsync(HttpContext);
    /// <summary>True when the caller holds this action on the module (the Administrator and the portal Admin always do).</summary>
    protected async Task<bool> Can(string action) => (await AccessAsync())?.Allows("Adv" + ModuleKey, null, action) == true;
    /// <summary>Record scope: who sees every record (holders of Approve or Configure) and who sees only their own and assigned ones.</summary>
    protected async Task<bool> SeesAll() => await Can("Approve") || await Can("Configure");

    /// <summary>Runs one change in a transaction under the company's lock. A broken rule becomes a 400 (or the rule's own status) with its message.</summary>
    protected async Task<IActionResult> Tx(Func<IDbConnection, IDbTransaction, Task<IActionResult>> work)
    {
        using var db = Open();
        using var tx = db.BeginTransaction();
        try
        {
            var locked = db.QuerySingle<int>("DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource=@r,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=8000; SELECT @n;",
                new { r = ModuleKey + "/" + Company.ToUpperInvariant() }, tx);
            Check(locked >= 0, "Another change is in progress. Please retry.", 409);
            var result = await work(db, tx);
            if (result is ObjectResult { StatusCode: >= 400 }) { tx.Rollback(); return result; }
            tx.Commit();
            return result;
        }
        catch (WfRule ex) { try { tx.Rollback(); } catch { /* already closed */ } return Fail(ex.Message, ex.Status); }
    }

    /// <summary>The next number of a kind for this company, e.g. PRJ-000042. Always called inside Tx, so two people can never receive the same number.</summary>
    protected string NextNumber(IDbConnection db, IDbTransaction tx, string kind, string prefix, int width = 6)
    {
        db.Execute("IF NOT EXISTS(SELECT 1 FROM dbo.WfCounters WITH(UPDLOCK,HOLDLOCK) WHERE Company=@Company AND Kind=@kind) INSERT dbo.WfCounters(Company,Kind,Value) VALUES(@Company,@kind,0);", new { Company, kind }, tx);
        var n = db.QuerySingle<int>("UPDATE dbo.WfCounters SET Value=Value+1 OUTPUT inserted.Value WHERE Company=@Company AND Kind=@kind", new { Company, kind }, tx);
        return prefix + n.ToString("D" + width);
    }

    protected void Log(IDbConnection db, IDbTransaction tx, string entityType, int entityId, string action, string? detail, int? projectId = null, int? accountId = null) =>
        db.Execute("INSERT dbo.WfActivity(Company,Module,EntityType,EntityId,ProjectId,AccountId,Action,Detail,Actor) VALUES(@Company,@ModuleKey,@entityType,@entityId,@projectId,@accountId,@action,@detail,@Me)",
            new { Company, ModuleKey, entityType, entityId, projectId, accountId, action, detail = detail is { Length: > 1000 } ? detail[..1000] : detail, Me }, tx);

    /// <summary>An in-app notice. Nothing is sent outside the portal; a person never notifies themselves.</summary>
    protected void Notify(IDbConnection db, IDbTransaction tx, string? username, string title, string? body, string? link)
    {
        if (string.IsNullOrWhiteSpace(username) || string.Equals(username, Me, StringComparison.OrdinalIgnoreCase)) return;
        db.Execute("INSERT dbo.WfNotifications(Company,Username,Module,Title,Body,Link) VALUES(@Company,@username,@ModuleKey,@title,@body,@link)", new { Company, username, ModuleKey, title, body, link }, tx);
    }

    protected static string Text(string? value, int limit, string label, bool required = false)
    {
        var v = value?.Trim() ?? "";
        Check(!required || v.Length > 0, $"{label} is required.");
        Check(v.Length <= limit, $"{label} can have at most {limit} characters.");
        return v;
    }
    protected static string? NullIfBlank(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();

    protected int PageSize(int? size) => Math.Clamp(size ?? 25, 1, 200);

    // ---- people (portal users) ----
    protected bool UserExists(IDbConnection db, IDbTransaction? tx, string? username) =>
        string.IsNullOrWhiteSpace(username) || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.Users WHERE Username=@username AND IsActive=1", new { username }, tx) > 0
        || string.Equals(username, Me, StringComparison.OrdinalIgnoreCase);

    // ---- settings ----
    protected string Setting(IDbConnection db, string key, string fallback, IDbTransaction? tx = null) =>
        db.QuerySingleOrDefault<string>("SELECT SettingValue FROM dbo.WfSettings WHERE Company=@Company AND Module=@ModuleKey AND SettingKey=@key", new { Company, ModuleKey, key }, tx) ?? fallback;

    // ---- approvals ----
    protected int RequestApproval(IDbConnection db, IDbTransaction tx, string entityType, int entityId, string title, string? detail, string? payload = null, int level = 1)
    {
        db.Execute("UPDATE dbo.WfApprovals SET Status='Cancelled',DecidedBy=@Me,DecidedAt=SYSUTCDATETIME() WHERE Company=@Company AND Module=@ModuleKey AND EntityType=@entityType AND EntityId=@entityId AND Status='Pending' AND Level=@level", new { Company, ModuleKey, entityType, entityId, Me, level }, tx);
        return db.QuerySingle<int>(@"INSERT dbo.WfApprovals(Company,Module,EntityType,EntityId,Title,Detail,Level,RequestedBy,Payload) OUTPUT inserted.Id VALUES(@Company,@ModuleKey,@entityType,@entityId,@title,@detail,@level,@Me,@payload)",
            new { Company, ModuleKey, entityType, entityId, title, detail, level, Me, payload }, tx);
    }

    // ---- shared endpoints implemented once, used by both controllers ----
    protected IActionResult NotificationsList(bool unreadOnly)
    {
        using var db = Open();
        var rows = db.Query($"SELECT TOP(60) Id id,Title title,Body body,Link link,CreatedAt createdAt,CAST(CASE WHEN ReadAt IS NULL THEN 0 ELSE 1 END AS bit) [read] FROM dbo.WfNotifications WHERE Company=@Company AND Username=@Me AND Module=@ModuleKey {(unreadOnly ? "AND ReadAt IS NULL" : "")} ORDER BY Id DESC", new { Company, Me, ModuleKey });
        var unread = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.WfNotifications WHERE Company=@Company AND Username=@Me AND Module=@ModuleKey AND ReadAt IS NULL", new { Company, Me, ModuleKey });
        return Ok_(new { unread, items = rows });
    }
    protected IActionResult NotificationsRead(long[]? ids)
    {
        using var db = Open();
        db.Execute("UPDATE dbo.WfNotifications SET ReadAt=SYSUTCDATETIME() WHERE Company=@Company AND Username=@Me AND Module=@ModuleKey AND ReadAt IS NULL AND (@all=1 OR Id IN @ids)", new { Company, Me, ModuleKey, all = ids == null || ids.Length == 0 ? 1 : 0, ids = ids ?? [0L] });
        return Ok_(new { });
    }

    public sealed record CommentInput(string EntityType, int EntityId, string Body, int? ParentId, string? Title, bool IsInternal);
    protected IActionResult CommentsFor(string entityType, int entityId)
    {
        using var db = Open();
        var rows = db.Query("SELECT Id id,ParentId parentId,Title title,Body body,IsInternal isInternal,CreatedBy createdBy,CreatedAt createdAt FROM dbo.WfComments WHERE Company=@Company AND Module=@ModuleKey AND EntityType=@entityType AND EntityId=@entityId AND Active=1 ORDER BY Id",
            new { Company, ModuleKey, entityType, entityId });
        return Ok_(rows);
    }
    /// <summary>Saves a comment and notifies anyone mentioned with @username (an active portal user). Returns the mentioned names.</summary>
    protected int AddComment(IDbConnection db, IDbTransaction tx, CommentInput c, string link, int? projectId, int? accountId)
    {
        var body = Text(c.Body, 2000, "Comment", true);
        if (c.ParentId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.WfComments WHERE Id=@p AND Company=@Company AND Module=@ModuleKey AND EntityType=@t AND EntityId=@i", new { p = c.ParentId, Company, ModuleKey, t = c.EntityType, i = c.EntityId }, tx) == 1, "The comment you are replying to was not found.");
        var id = db.QuerySingle<int>("INSERT dbo.WfComments(Company,Module,EntityType,EntityId,ParentId,Title,Body,IsInternal,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@ModuleKey,@EntityType,@EntityId,@ParentId,@title,@body,@IsInternal,@Me)",
            new { Company, ModuleKey, c.EntityType, c.EntityId, c.ParentId, title = NullIfBlank(c.Title) is { } t ? Text(t, 200, "Title") : null, body, c.IsInternal, Me }, tx);
        foreach (Match m in Regex.Matches(body, @"@([A-Za-z0-9_.\-]{2,100})"))
        {
            var name = db.QueryFirstOrDefault<string>("SELECT Username FROM dbo.Users WHERE Username=@n AND IsActive=1", new { n = m.Groups[1].Value }, tx);
            if (name != null) Notify(db, tx, name, $"{Me} mentioned you", body.Length > 200 ? body[..200] : body, link);
        }
        Log(db, tx, c.EntityType, c.EntityId, c.IsInternal ? "InternalNote" : "Comment", body.Length > 200 ? body[..200] : body, projectId, accountId);
        return id;
    }

    // ---- files ----
    static readonly string[] Allowed = [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".docx", ".xlsx", ".pptx", ".txt", ".csv"];
    protected IActionResult FilesFor(string entityType, int entityId)
    {
        using var db = Open();
        var rows = db.Query(@"SELECT f.Id id,f.DocKey docKey,f.Version version,f.Name name,f.Category category,f.OriginalName originalName,f.ContentType contentType,f.Size size,f.UploadedBy uploadedBy,f.UploadedAt uploadedAt,
                (SELECT COUNT(*) FROM dbo.WfFiles x WHERE x.DocKey=f.DocKey AND x.Active=1) versions
            FROM dbo.WfFiles f WHERE f.Company=@Company AND f.Module=@ModuleKey AND f.EntityType=@entityType AND f.EntityId=@entityId AND f.Active=1
              AND f.Version=(SELECT MAX(x.Version) FROM dbo.WfFiles x WHERE x.DocKey=f.DocKey AND x.Active=1) ORDER BY f.UploadedAt DESC", new { Company, ModuleKey, entityType, entityId });
        return Ok_(rows);
    }
    protected async Task<IActionResult> SaveFile(string entityType, int entityId, string category, string? name, Guid? docKey, IFormFile file, int? projectId, int? accountId, CancellationToken ct)
    {
        Check(file is { Length: > 0 }, "Choose a file to upload.");
        Check(file.Length <= ServiceStorage.MaxDocumentBytes, "The file is larger than 25 MB.");
        var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
        Check(Allowed.Contains(ext), "This file type is not accepted. Use PDF, images, Word, Excel, PowerPoint, text or CSV.");
        using var ms = new MemoryStream(); await file.CopyToAsync(ms, ct);
        var bytes = ms.ToArray();
        var sniffed = ServiceStorage.Sniff(bytes);
        if (ext is ".pdf") Check(sniffed == "application/pdf", "This file is not a real PDF.");
        else if (ext is ".png" or ".jpg" or ".jpeg" or ".webp") Check(sniffed is "image/png" or "image/jpeg" or "image/webp", "This file is not a real image.");
        else if (ext is ".docx" or ".xlsx" or ".pptx") Check(bytes.Length > 4 && bytes[0] == 0x50 && bytes[1] == 0x4B, "This file is not a real Office document.");
        else Check(!bytes.Take(4096).Contains((byte)0), "This file is not plain text.");
        var folder = $"Companies/{ServiceStorage.Segment(Company)}/{ModuleKey}/{ServiceStorage.Segment(entityType + "_" + entityId)}";
        var root = Path.Combine(storage.Root, folder.Replace('/', Path.DirectorySeparatorChar));
        Directory.CreateDirectory(root);
        var stored = Guid.NewGuid().ToString("N") + ext;
        await System.IO.File.WriteAllBytesAsync(Path.Combine(root, stored), bytes, ct);
        var contentType = ext switch { ".pdf" => "application/pdf", ".png" => "image/png", ".jpg" or ".jpeg" => "image/jpeg", ".webp" => "image/webp", ".txt" => "text/plain", ".csv" => "text/csv",
            ".docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            _ => "application/vnd.openxmlformats-officedocument.presentationml.presentation" };
        var sha = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes)).ToLowerInvariant();
        return await Tx((db, tx) =>
        {
            int version = 1; var key = Guid.NewGuid(); var display = Text(name, 200, "Name");
            if (docKey != null)
            {
                var last = db.QueryFirstOrDefault("SELECT TOP(1) Version,Name,Category FROM dbo.WfFiles WHERE DocKey=@k AND Company=@Company AND Module=@ModuleKey AND EntityType=@entityType AND EntityId=@entityId AND Active=1 ORDER BY Version DESC", new { k = docKey, Company, ModuleKey, entityType, entityId }, tx);
                Check(last != null, "The document to add a version to was not found.", 404);
                key = docKey.Value; version = (int)last!.Version + 1; if (display.Length == 0) display = (string)last.Name;
            }
            if (display.Length == 0) display = Path.GetFileNameWithoutExtension(file.FileName);
            var id = db.QuerySingle<int>(@"INSERT dbo.WfFiles(Company,Module,EntityType,EntityId,DocKey,Version,Name,Category,OriginalName,StorageName,RelativePath,ContentType,Size,Sha256,UploadedBy)
                OUTPUT inserted.Id VALUES(@Company,@ModuleKey,@entityType,@entityId,@key,@version,@display,@category,@orig,@stored,@folder,@contentType,@size,@sha,@Me)",
                new { Company, ModuleKey, entityType, entityId, key, version, display, category = Text(category, 40, "Category", true), orig = Path.GetFileName(file.FileName), stored, folder, contentType, size = (long)bytes.Length, sha, Me }, tx);
            Log(db, tx, entityType, entityId, version > 1 ? "FileVersion" : "FileUploaded", $"{display} v{version}", projectId, accountId);
            return Task.FromResult(Ok_(new { id, version }));
        });
    }
    protected IActionResult DownloadFile(int id, string entityType, int entityId)
    {
        using var db = Open();
        var f = db.QuerySingleOrDefault("SELECT RelativePath,StorageName,ContentType,OriginalName FROM dbo.WfFiles WHERE Id=@id AND Company=@Company AND Module=@ModuleKey AND EntityType=@entityType AND EntityId=@entityId AND Active=1", new { id, Company, ModuleKey, entityType, entityId });
        if (f == null) return Fail("File not found.", 404);
        var stream = storage.Open((string)f.RelativePath, (string)f.StorageName);
        if (stream == null) return Fail("File not found.", 404);
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        Response.Headers["Content-Security-Policy"] = "default-src 'none'; sandbox";
        var type = (string)f.ContentType;
        var inline = type is "application/pdf" or "image/png" or "image/jpeg" or "image/webp";
        return File(stream, type, inline && Request.Query["download"] != "1" ? null : (string)f.OriginalName);
    }

    // ---- saved filters ----
    protected IActionResult FiltersFor(string page)
    {
        using var db = Open();
        return Ok_(db.Query("SELECT Id id,Name name,Config config,Shared shared,Username owner FROM dbo.WfSavedFilters WHERE Company=@Company AND Module=@ModuleKey AND Page=@page AND (Username=@Me OR Shared=1) ORDER BY Name", new { Company, ModuleKey, page, Me }));
    }
    public sealed record FilterInput(string Page, string Name, string Config, bool Shared);
    protected IActionResult SaveFilter(FilterInput f)
    {
        try
        {
            var name = Text(f.Name, 80, "Name", true); var config = Text(f.Config, 2000, "Filter", true); var page = Text(f.Page, 60, "Page", true);
            using var db = Open();
            db.Execute(@"MERGE dbo.WfSavedFilters AS t USING (SELECT @Company c,@Me u,@ModuleKey m,@page p,@name n) s ON t.Company=s.c AND t.Username=s.u AND t.Module=s.m AND t.Page=s.p AND t.Name=s.n
                WHEN MATCHED THEN UPDATE SET Config=@config,Shared=@shared WHEN NOT MATCHED THEN INSERT(Company,Username,Module,Page,Name,Config,Shared) VALUES(@Company,@Me,@ModuleKey,@page,@name,@config,@shared);",
                new { Company, Me, ModuleKey, page, name, config, shared = f.Shared });
            return Ok_(new { });
        }
        catch (WfRule ex) { return Fail(ex.Message, ex.Status); }
    }
    protected IActionResult DeleteFilter(int id)
    {
        using var db = Open();
        var n = db.Execute("DELETE FROM dbo.WfSavedFilters WHERE Id=@id AND Company=@Company AND Module=@ModuleKey AND Username=@Me", new { id, Company, ModuleKey, Me });
        return n == 1 ? Ok_(new { }) : Fail("Filter not found.", 404);
    }

    /// <summary>A CSV that Excel opens (UTF-8 with a byte order mark, every value quoted).</summary>
    protected IActionResult Csv(string fileName, string[] header, IEnumerable<object?[]> rows)
    {
        var sb = new System.Text.StringBuilder();
        string Cell(object? v)
        {
            var s = v switch { null => "", DateTime d => d.ToString("yyyy-MM-dd HH:mm"), decimal m => m.ToString("0.##", System.Globalization.CultureInfo.InvariantCulture), _ => Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) ?? "" };
            s = s.Replace("\r", " ").Replace("\n", " ");
            // a text value that starts like a spreadsheet formula is neutralised; real negative numbers are left alone
            if (s.Length > 0 && "=+-@\t".Contains(s[0]) && !decimal.TryParse(s, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out _)) s = "'" + s;
            return "\"" + s.Replace("\"", "\"\"") + "\"";
        }
        sb.Append(string.Join(",", header.Select(Cell)));
        foreach (var r in rows) { sb.Append('\n'); sb.Append(string.Join(",", r.Select(Cell))); }
        var bytes = new System.Text.UTF8Encoding(true).GetPreamble().Concat(System.Text.Encoding.UTF8.GetBytes(sb.ToString())).ToArray();
        return File(bytes, "text/csv; charset=utf-8", fileName);
    }
}
