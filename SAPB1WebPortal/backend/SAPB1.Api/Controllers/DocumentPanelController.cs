using SAPB1.Api.Auth;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers;

/// <summary>The ERPNext-style document side panel: comments, assignments, tags, sharing, follow and attachments for any portal or ERPNext document.
/// DocKey: "sales:orders:12" (portal draft) or "erp:Sales Order:SO-0001". Everything is company-scoped and checked against the owning module's permissions.</summary>
[ApiController, Authorize, RequireErpAccess, Route("api/docpanel"), ResponseCache(NoStore = true)]
public sealed class DocumentPanelController(IPortalConnectionFactory portal, ICompanyContext context) : ControllerBase
{
    public sealed record NoteInput(string Key, string Type, string Value);
    string Company => context.CompanyCode;
    static readonly string[] AllowedExt = [".pdf", ".png", ".jpg", ".jpeg", ".xlsx", ".docx", ".csv", ".txt"];

    IActionResult Ok2(object data) => Ok(ApiResponse<object>.Ok(data));
    IActionResult Bad(string m) => BadRequest(ApiResponse<object>.Fail(m));
    IActionResult Denied() => StatusCode(403, ApiResponse<object>.Fail("You do not have permission to perform this action."));

    async Task<(bool Ok, IActionResult? Fail)> Gate(string key, ErpAction a)
    {
        if (string.IsNullOrWhiteSpace(key) || key.Length > 220) return (false, Bad("Invalid document."));
        var module = ErpAccess.ModuleOfKey(key);
        if (module == null) return (false, Bad("Invalid document."));
        return await ErpAccess.Can(HttpContext, module, a) ? (true, null) : (false, Denied());
    }

    [HttpGet]
    public async Task<IActionResult> Panel(string key)
    {
        var g = await Gate(key, ErpAction.Read); if (!g.Ok) return g.Fail!;
        using var db = portal.CreateConnection();
        var notes = db.Query("SELECT Id id,Type type,Value value,CreatedBy [by],CreatedAt at FROM dbo.PortalDocNote WHERE Company=@Company AND DocKey=@key AND Active=1 ORDER BY Id", new { Company, key }).ToList();
        var files = db.Query("SELECT Id id,FileName name,Size size,UploadedBy [by],UploadedAt at FROM dbo.PortalDocFile WHERE Company=@Company AND DocKey=@key AND Active=1 ORDER BY Id", new { Company, key });
        object Pick(string t) => notes.Where(n => (string)n.type == t);
        var mine = notes.FirstOrDefault(n => (string)n.type == "follow" && string.Equals((string)n.value, context.Username, StringComparison.OrdinalIgnoreCase));
        var following = mine != null; int? followId = mine == null ? null : (int)mine.id;
        return Ok2(new { comments = Pick("comment"), assigned = Pick("assign"), tags = Pick("tag"), shared = Pick("share"), following, followId, followers = notes.Count(n => (string)n.type == "follow"), files, me = context.Username });
    }

    [HttpPost("note")]
    public async Task<IActionResult> Add([FromBody] NoteInput i)
    {
        if (i.Type is not ("comment" or "assign" or "tag" or "share" or "follow")) return Bad("Invalid type.");
        var g = await Gate(i.Key, i.Type is "comment" or "follow" ? ErpAction.Read : ErpAction.Update); if (!g.Ok) return g.Fail!;
        var value = (i.Value ?? "").Trim();
        if (i.Type == "follow") value = context.Username;
        if (value.Length is 0 or > 1000) return Bad(i.Type == "comment" ? "Write a comment up to 1000 characters." : "Enter a value.");
        if (i.Type == "tag" && (value.Length > 40 || value.Any(c => char.IsControl(c)))) return Bad("Tags are up to 40 characters.");
        using var db = portal.CreateConnection();
        if (i.Type is "assign" or "share")
        {
            var user = db.QuerySingleOrDefault<string>("SELECT Username FROM Users WHERE Username=@value AND IsActive=1", new { value });
            if (user == null) return Bad("That user was not found or is inactive.");
            value = user;
        }
        if (i.Type != "comment" && db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PortalDocNote WHERE Company=@Company AND DocKey=@key AND Type=@type AND Active=1 AND Value=@value", new { Company, key = i.Key, type = i.Type, value }) > 0)
            return Ok2(new { duplicate = true });
        var id = db.ExecuteScalar<int>("INSERT dbo.PortalDocNote(Company,DocKey,Type,Value,CreatedBy) OUTPUT INSERTED.Id VALUES(@Company,@key,@type,@value,@u)",
            new { Company, key = i.Key, type = i.Type, value, u = context.Username });
        return Ok2(new { id });
    }

    [HttpDelete("note/{id:int}")]
    public async Task<IActionResult> Remove(int id, string key)
    {
        var g = await Gate(key, ErpAction.Read); if (!g.Ok) return g.Fail!;
        using var db = portal.CreateConnection();
        var row = db.QuerySingleOrDefault("SELECT Type type,CreatedBy [by],Value value FROM dbo.PortalDocNote WHERE Id=@id AND Company=@Company AND DocKey=@key AND Active=1", new { id, Company, key });
        if (row == null) return NotFound(ApiResponse<object>.Fail("Not found."));
        // A comment can only be removed by its author; assignments/tags/shares by anyone who can edit; unfollow only by yourself.
        string type = row.type; bool mine = string.Equals((string)row.by, context.Username, StringComparison.OrdinalIgnoreCase);
        if (type == "comment" && !mine) return Denied();
        if (type == "follow" && !string.Equals((string)row.value, context.Username, StringComparison.OrdinalIgnoreCase)) return Denied();
        if (type is "assign" or "tag" or "share") { var e = await Gate(key, ErpAction.Update); if (!e.Ok) return e.Fail!; }
        db.Execute("UPDATE dbo.PortalDocNote SET Active=0 WHERE Id=@id", new { id });
        return Ok2(new { removed = true });
    }

    [HttpGet("users")]
    public async Task<IActionResult> Users(string key, string? q)
    {
        var g = await Gate(key, ErpAction.Read); if (!g.Ok) return g.Fail!;
        using var db = portal.CreateConnection();
        return Ok2(db.Query("SELECT TOP 15 Username username,DisplayName displayName FROM Users WHERE IsActive=1 AND (@q IS NULL OR Username LIKE @like OR DisplayName LIKE @like) ORDER BY Username",
            new { q, like = "%" + (q ?? "").Replace("%", "").Replace("_", "") + "%" }));
    }

    [HttpPost("file"), RequestSizeLimit(6_000_000)]
    public async Task<IActionResult> Upload([FromForm] string key, IFormFile file)
    {
        var g = await Gate(key, ErpAction.Update); if (!g.Ok) return g.Fail!;
        var name = Path.GetFileName(file.FileName ?? "");
        if (file.Length is < 1 or > 5_242_880 || name.Length is 0 or > 190 || !AllowedExt.Contains(Path.GetExtension(name).ToLowerInvariant()))
            return Bad("Choose a PDF, photo, XLSX, DOCX, CSV or TXT file up to 5 MB.");
        using var ms = new MemoryStream(); await file.CopyToAsync(ms);
        using var db = portal.CreateConnection();
        var id = db.ExecuteScalar<int>("INSERT dbo.PortalDocFile(Company,DocKey,FileName,Content,Size,UploadedBy) OUTPUT INSERTED.Id VALUES(@Company,@key,@name,@content,@size,@u)",
            new { Company, key, name, content = ms.ToArray(), size = (int)file.Length, u = context.Username });
        return Ok2(new { id });
    }

    [HttpGet("file/{id:int}")]
    public async Task<IActionResult> Download(int id, string key)
    {
        var g = await Gate(key, ErpAction.Read); if (!g.Ok) return g.Fail!;
        using var db = portal.CreateConnection();
        var f = db.QuerySingleOrDefault("SELECT FileName,Content FROM dbo.PortalDocFile WHERE Id=@id AND Company=@Company AND DocKey=@key AND Active=1", new { id, Company, key });
        return f == null ? NotFound() : File((byte[])f.Content, "application/octet-stream", (string)f.FileName);
    }

    [HttpDelete("file/{id:int}")]
    public async Task<IActionResult> RemoveFile(int id, string key)
    {
        var g = await Gate(key, ErpAction.Update); if (!g.Ok) return g.Fail!;
        using var db = portal.CreateConnection();
        var n = db.Execute("UPDATE dbo.PortalDocFile SET Active=0 WHERE Id=@id AND Company=@Company AND DocKey=@key", new { id, Company, key });
        return n == 1 ? Ok2(new { removed = true }) : NotFound(ApiResponse<object>.Fail("Not found."));
    }
}
