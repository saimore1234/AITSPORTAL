using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers;

/// <summary>
/// Shared ERPNext integration API used by every module (Sales, Purchasing, Inventory, Accounting, Manufacturing, Fixed Assets, CRM).
/// Administration calls need ServerConfiguration.*; document calls need the portal permission of the owning module
/// (e.g. Sales.View / Sales.Create / Sales.Edit / Sales.Submit) AND the matching ERPNext switch for the company.
/// </summary>
[ApiController, Authorize, RequireErpAccess, Route("api/erp"), ResponseCache(NoStore = true)]
public sealed class ErpIntegrationController(ErpNextGateway gw, ErpSyncEngine engine, IPortalConnectionFactory portal) : ControllerBase
{
    public sealed record ModuleInput(string Module, bool Read, bool Create, bool Update, bool Submit);
    public sealed record SettingsInput(string Mode, int AutoSyncMinutes, List<ModuleInput> Modules);
    public sealed record PushInput(string Kind, string PortalId, string Doctype, JsonElement Fields, int Revision, bool Submit, string? ExpectedName = null);
    public sealed record LinkInput(string Name);
    public sealed record ResolveInput(string Keep);
    public sealed record ListInput(string[]? Columns, string[][]? Filters, string? Search, string? Since, string? OrderBy, int Start, int Size);

    static readonly string[] Modes = ["PortalOnly", "ReadOnly", "ReadWrite", "Sap"];

    IActionResult Ok2(object data) => Ok(ApiResponse<object>.Ok(data));
    IActionResult Bad(string message, object? data = null) => BadRequest(new { success = false, message, data });

    async Task<bool> Can(string module, ErpAction a)
    {
        var access = await RoleAccessResolver.ResolveAsync(HttpContext);
        return access != null && access.Allows(ErpModules.PermissionModule(module), null, ErpModules.PermissionAction(a));
    }

    IActionResult Denied() => StatusCode(403, ApiResponse<object>.Fail("You do not have permission to perform this action."));

    async Task<IActionResult> Run(Func<Task<IActionResult>> work)
    {
        try { return await work(); }
        catch (ErpInvalid e) { return Bad("Check the fields: " + string.Join(" ", e.Issues.Take(5)), e.Issues); }
        catch (ErpRejected e) { return Bad(e.Message); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message)); }
        catch (System.Security.Cryptography.CryptographicException) { return Bad("The saved credentials can no longer be read. Enter the API key and secret again in ERPNext configuration."); }
    }

    // ---------- administration ----------
    [HttpGet("status"), RequirePermission("ServerConfiguration.View")]
    public IActionResult Status()
    {
        var site = gw.Site();
        using var db = portal.CreateConnection();
        var health = db.QuerySingleOrDefault("SELECT ErpVersion version,LastHealthAt at,LastHealthOk ok,AutoSyncMinutes auto FROM dbo.PortalErpNext WHERE Company=@c", new { c = gw.Company });
        var flags = db.Query("SELECT Module module,CanRead [read],CanCreate [create],CanUpdate [update],CanSubmit submit FROM dbo.PortalErpModule WHERE Company=@c", new { c = gw.Company }).ToDictionary(x => (string)x.module, x => x);
        var modules = ErpModules.All.Select(m => flags.TryGetValue(m, out var f)
            ? new { module = m, docTypes = ErpModules.DocTypes(m), read = (bool)f.read, create = (bool)f.create, update = (bool)f.update, submit = (bool)f.submit }
            : new { module = m, docTypes = ErpModules.DocTypes(m), read = false, create = false, update = false, submit = false });
        return Ok2(new
        {
            company = gw.Company, configured = site != null, enabled = site?.Enabled ?? false, mode = site?.Mode ?? "PortalOnly",
            externalCompany = site?.ExternalCompany, origin = site?.Origin, version = (string?)health?.version, lastHealthAt = (DateTime?)health?.at,
            lastHealthOk = (bool?)health?.ok, autoSyncMinutes = (int?)health?.auto ?? 0, modules, summary = engine.Summary()
        });
    }

    [HttpPut("settings"), RequirePermission("ServerConfiguration.Edit")]
    public IActionResult Settings([FromBody] SettingsInput input)
    {
        if (!Modes.Contains(input.Mode)) return Bad("Choose a valid integration mode.");
        if (input.AutoSyncMinutes is not (0 or 5 or 15 or 30 or 60)) return Bad("Choose a valid automatic synchronisation interval.");
        if (gw.Site() == null) return Bad("Save the ERPNext connection first.");
        foreach (var m in input.Modules ?? [])
        {
            if (!ErpModules.All.Contains(m.Module)) return Bad("Unknown module " + m.Module + ".");
            if (m.Submit && !(m.Create || m.Update)) return Bad($"{m.Module}: Submit needs Create or Update enabled.");
        }
        using var db = portal.CreateConnection();
        db.Open();
        using var tx = db.BeginTransaction();
        db.Execute("UPDATE dbo.PortalErpNext SET Mode=@Mode,AutoSyncMinutes=@AutoSyncMinutes,UpdatedBy=@u,UpdatedAt=SYSUTCDATETIME() WHERE Company=@c", new { input.Mode, input.AutoSyncMinutes, u = gw.Actor, c = gw.Company }, tx);
        foreach (var m in input.Modules ?? [])
            db.Execute(@"UPDATE dbo.PortalErpModule SET CanRead=@Read,CanCreate=@Create,CanUpdate=@Update,CanSubmit=@Submit,UpdatedBy=@u,UpdatedAt=SYSUTCDATETIME() WHERE Company=@c AND Module=@Module;
IF @@ROWCOUNT=0 INSERT dbo.PortalErpModule(Company,Module,CanRead,CanCreate,CanUpdate,CanSubmit,UpdatedBy) VALUES(@c,@Module,@Read,@Create,@Update,@Submit,@u)",
                new { m.Module, m.Read, m.Create, m.Update, m.Submit, u = gw.Actor, c = gw.Company }, tx);
        tx.Commit();
        engine.LogSetting($"Mode {input.Mode}; " + string.Join(", ", (input.Modules ?? []).Select(m => $"{m.Module} {(m.Read ? "R" : "-")}{(m.Create ? "C" : "-")}{(m.Update ? "U" : "-")}{(m.Submit ? "S" : "-")}")));
        return Ok2(new { saved = true });
    }

    [HttpPost("health"), RequirePermission("ServerConfiguration.TestConnection")]
    public Task<IActionResult> Health(CancellationToken ct) => Run(async () =>
    {
        var site = gw.Site();
        if (site == null) return Bad("Save the ERPNext connection first.");
        bool ok = false; string? version = null; string message;
        try
        {
            var who = await gw.Identity(site, ct);
            ok = who.TryGetProperty("message", out var m) && string.Equals(m.ToString(), site.LoginName, StringComparison.OrdinalIgnoreCase);
            message = ok ? "Connected as " + site.LoginName : "The API token does not match the saved ERPNext user.";
            if (ok) version = await gw.Version(site, ct);
        }
        catch (ErpRejected e) { message = e.Message; }
        catch (ErpUncertain e) { message = e.Message; }
        using var db = portal.CreateConnection();
        db.Execute("UPDATE dbo.PortalErpNext SET LastHealthAt=SYSUTCDATETIME(),LastHealthOk=@ok,ErpVersion=COALESCE(@version,ErpVersion) WHERE Company=@c", new { ok, version, c = gw.Company });
        return Ok2(new { ok, message, version, externalCompany = site.ExternalCompany });
    });

    // ---------- metadata ----------
    (ErpSite? Site, string? Module, string Doctype) Resolve(string doctype)
    {
        var canon = ErpModules.Canonical(doctype);
        return (gw.Site(), ErpModules.ModuleOf(canon), canon);
    }

    [HttpGet("doctypes")]
    public IActionResult DocTypes() => Ok2(ErpModules.All.Select(m => new { module = m, docTypes = ErpModules.DocTypes(m) }));

    // Read-only schema for the isolated company form preview. Company writes remain outside the ERP document API.
    [HttpGet("lab/company-meta"), RequirePermission("ServerConfiguration.View")]
    public Task<IActionResult> LabCompanyMeta(CancellationToken ct) => Run(async () =>
    {
        var site = gw.Site();
        if (site is not { Enabled: true } || site.Mode is not ("ReadOnly" or "ReadWrite"))
            return Bad("Enable ERPNext read access to load the Company form definition.");
        var meta = await gw.Meta(site, "Company", ct);
        return Ok2(new
        {
            meta.Doctype, meta.Submittable, meta.TitleField, meta.Naming, meta.NamingSeries, meta.MarkerField, unsupported = meta.Unsupported,
            fields = meta.Fields.Select(f => new { f.Key, f.Label, f.Type, f.Options, f.Default, f.Required, f.ReadOnly, f.Hidden, f.DependsOn, f.Custom, f.Section, f.Table })
        });
    });

    [HttpGet("meta/{doctype}")]
    public Task<IActionResult> Meta(string doctype, bool refresh, CancellationToken ct) => Run(async () =>
    {
        var (site, module, canon) = Resolve(doctype);
        if (module == null) return Bad("This ERPNext document type is not enabled for the portal.");
        if (!await Can(module, ErpAction.Read)) return Denied();
        if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read)) return Bad(ErpPolicy.WhyNot(site, module, ErpAction.Read));
        if (refresh) gw.RefreshMetadata();
        var meta = await gw.Meta(site!, canon, ct, refresh);
        return Ok2(new
        {
            meta.Doctype, meta.Submittable, meta.TitleField, meta.Naming, meta.NamingSeries, meta.MarkerField, unsupported = meta.Unsupported,
            fields = meta.Fields.Select(f => new { f.Key, f.Label, f.Type, f.Options, f.Default, f.Required, f.ReadOnly, f.Hidden, f.DependsOn, f.Custom, f.Section, f.Table })
        });
    });

    // ---------- reading ERPNext records ----------
    [HttpPost("docs/{doctype}/list")]
    public Task<IActionResult> List(string doctype, [FromBody] ListInput input, CancellationToken ct) => Run(async () =>
    {
        var (site, module, canon) = Resolve(doctype);
        if (module == null) return Bad("This ERPNext document type is not enabled for the portal.");
        if (!await Can(module, ErpAction.Read)) return Denied();
        if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read)) return Bad(ErpPolicy.WhyNot(site, module, ErpAction.Read));
        var meta = await gw.Meta(site!, canon, ct);
        var page = await gw.List(site!, meta, input.Columns, input.Filters, input.Search, input.Since, input.OrderBy, input.Start, input.Size == 0 ? 25 : input.Size, ct);
        // Attach portal sync state so lists can show "Synced / Pending / Failed" next to ERPNext rows.
        using var db = portal.CreateConnection();
        var names = page.Rows.Select(r => r["name"]).ToArray();
        var links = names.Length == 0 ? [] : db.Query("SELECT ErpName n,State s,PortalKind k,PortalId i FROM dbo.PortalErpSync WHERE Company=@c AND ErpDoctype=@canon AND ErpName IN @names", new { c = gw.Company, canon, names }).ToList();
        return Ok2(new { rows = page.Rows.Select(r => new { fields = r, portal = links.FirstOrDefault(l => (string)l.n == r["name"]) }), page.More, page.Start });
    });

    [HttpGet("docs/{doctype}/{*name}")]
    public Task<IActionResult> Document(string doctype, string name, CancellationToken ct) => Run(async () =>
    {
        var (site, module, canon) = Resolve(doctype);
        if (module == null) return Bad("This ERPNext document type is not enabled for the portal.");
        if (!await Can(module, ErpAction.Read)) return Denied();
        if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read)) return Bad(ErpPolicy.WhyNot(site, module, ErpAction.Read));
        name = ErpDocumentsController.Plain(name);
        var meta = await gw.Meta(site!, canon, ct);
        var doc = await gw.Get(site!, meta, name, ct);
        return Ok2(new { doctype = canon, doc = ErpPayload.Redact(meta, doc), sync = engine.ForRemote(canon, name) });
    });

    // ---------- writing (always through the sync engine) ----------
    [HttpPost("sync")]
    public Task<IActionResult> Push([FromBody] PushInput input, CancellationToken ct) => Run(async () =>
    {
        var module = ErpModules.ModuleOf(input.Doctype ?? "");
        if (module == null) return Bad("This ERPNext document type is not enabled for the portal.");
        var action = engine.IsLinked(input.Kind ?? "", input.PortalId ?? "") ? ErpAction.Update : ErpAction.Create;
        if (!await Can(module, action)) return Denied();
        if (input.Submit && !await Can(module, ErpAction.Submit)) return Denied();
        var result = await engine.Push(new(input.Kind ?? "", input.PortalId ?? "", input.Doctype!, input.Fields, input.Revision, input.Submit, input.ExpectedName), ct);
        return result.State == "Invalid" ? Bad(result.Message, result) : Ok2(result);
    });

    async Task<IActionResult> OnRow(int id, ErpAction action, Func<Task<PushResult>> work)
    {
        var module = ModuleOfSync(id);
        if (module == null) return NotFound(ApiResponse<object>.Fail("Sync record not found."));
        if (!await Can(module, action)) return Denied();
        return Ok2(await work());
    }

    [HttpPost("sync/{id:int}/reconcile")]
    public Task<IActionResult> Reconcile(int id, CancellationToken ct) => Run(() => OnRow(id, ErpAction.Read, () => engine.Reconcile(id, ct)));

    [HttpPost("sync/{id:int}/retry")]
    public Task<IActionResult> Retry(int id, bool submit, CancellationToken ct) => Run(async () =>
    {
        var m = ModuleOfSync(id);
        if (m == null) return NotFound(ApiResponse<object>.Fail("Sync record not found."));
        if (submit && !await Can(m, ErpAction.Submit)) return Denied();
        return await OnRow(id, ErpAction.Update, () => engine.Retry(id, submit, ct));
    });

    [HttpPost("sync/{id:int}/link")]
    public Task<IActionResult> Link(int id, [FromBody] LinkInput input, CancellationToken ct) => Run(() => OnRow(id, ErpAction.Update, () => engine.Link(id, input.Name ?? "", ct)));

    [HttpPost("sync/{id:int}/resolve")]
    public Task<IActionResult> ResolveConflict(int id, [FromBody] ResolveInput input, CancellationToken ct) => Run(() => OnRow(id, ErpAction.Update, () => engine.Resolve(id, input.Keep ?? "", ct)));

    string? ModuleOfSync(int id)
    {
        using var db = portal.CreateConnection();
        return db.QuerySingleOrDefault<string>("SELECT Module FROM dbo.PortalErpSync WHERE Id=@id AND Company=@c", new { id, c = gw.Company });
    }

    // ---------- tracking ----------
    [HttpGet("sync"), RequirePermission("ServerConfiguration.View")]
    public IActionResult Records(string? state, string? module, int start = 0, int size = 25) => Ok2(engine.Records(state, module, start, size));

    [HttpGet("sync/summary"), RequirePermission("ServerConfiguration.View")]
    public IActionResult Summary() => Ok2(engine.Summary());

    [HttpGet("sync/{id:int}/history")]
    public async Task<IActionResult> History(int id)
    {
        var m = ModuleOfSync(id);
        if (m == null) return NotFound(ApiResponse<object>.Fail("Sync record not found."));
        if (!await Can(m, ErpAction.Read)) return Denied();
        return Ok2(engine.History(id));
    }

    [HttpGet("sync/for/{kind}/{portalId}")]
    public IActionResult For(string kind, string portalId) => Ok2(new { sync = engine.ForDocument(kind, portalId) });
}
