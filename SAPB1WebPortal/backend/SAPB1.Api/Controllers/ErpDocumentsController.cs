using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers;

/// <summary>Document-level ERPNext operations used by the shared document screens (any module).</summary>
[ApiController, Authorize, RequireErpAccess, Route("api/erp"), ResponseCache(NoStore = true)]
public sealed class ErpDocumentsController(ErpNextGateway gw, ErpSyncEngine engine, ErpDraftService drafts, ErpGraphService graph, ErpMasterProvisioner masters,
    IPortalConnectionFactory portal, ICompanyContext context) : ControllerBase
{
    public sealed record LocalInput(string Kind, string PortalId, string Doctype, JsonElement Fields, int Revision);
    public sealed record AdoptInput(string Doctype, string Name);
    /// <summary>Catch-all route values keep an encoded slash as "%2F"; ERPNext names such as TTC/SD/1716/25-26 contain slashes.</summary>
    public static string Plain(string name) => name.Contains("%2F", StringComparison.OrdinalIgnoreCase) || name.Contains("%20") ? Uri.UnescapeDataString(name) : name;
    public sealed record CreateFromInput(string Source, string Name, string Target);
    public sealed record DraftInput(JsonElement Document);

    IActionResult Ok2(object data) => Ok(ApiResponse<object>.Ok(data));
    IActionResult Bad(string m, object? data = null) => BadRequest(new { success = false, message = m, data });
    IActionResult Denied() => StatusCode(403, ApiResponse<object>.Fail("You do not have permission to perform this action."));

    Task<bool> Can(string module, ErpAction a) => ErpAccess.Can(HttpContext, module, a);

    async Task<IActionResult> Run(Func<Task<IActionResult>> work)
    {
        try { return await work(); }
        catch (ErpInvalid e) { return Bad("Check the fields: " + string.Join(" ", e.Issues.Take(5)), e.Issues); }
        catch (ErpRejected e) { return e.Status == 404 ? NotFound(ApiResponse<object>.Fail(e.Message)) : Bad(e.Message); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message)); }
        catch (System.Security.Cryptography.CryptographicException) { return Bad("The saved ERPNext credentials can no longer be read. Enter them again in ERPNext configuration."); }
    }

    private bool CompanyDraftRead => User.IsInRole(SAPB1.Api.Models.Roles.Admin);

    static string ModuleOfArea(string area) => area == "sales" ? "Sales" : "Purchasing";

    /// <summary>What the signed-in user needs to render document screens: mode, switches and the ERPNext link target. No secrets.</summary>
    [HttpGet("site")]
    public IActionResult SiteInfo()
    {
        var s = gw.Site();
        using var db = portal.CreateConnection();
        var flags = db.Query("SELECT Module module,CanRead [read],CanCreate [create],CanUpdate [update],CanSubmit submit FROM dbo.PortalErpModule WHERE Company=@c", new { c = context.CompanyCode }).ToList();
        var modules = ErpModules.All.Select(m => flags.FirstOrDefault(f => (string)f.module == m) ?? new { module = m, read = false, create = false, update = false, submit = false });
        return Ok2(new { configured = s != null, enabled = s?.Enabled ?? false, mode = s?.Mode ?? "PortalOnly", origin = s?.Origin, externalCompany = s?.ExternalCompany, modules });
    }

    // ---------- portal drafts ----------
    [HttpGet("drafts/{id:int}")]
    public Task<IActionResult> Draft(int id) => Run(async () =>
    {
        var d = drafts.Load(id, CompanyDraftRead);
        if (d == null) return NotFound(ApiResponse<object>.Fail("Draft not found."));
        if (!await Can(ModuleOfArea(d.Area), ErpAction.Read)) return Denied();
        var target = ErpDraftMapper.Target(d.Area, d.Kind);
        using var doc = JsonDocument.Parse(d.Payload);
        return Ok2(new
        {
            d.Id, d.Area, d.Kind, d.Revision, label = ErpGraphService.Label(d.Area, d.Kind), doctype = target?.Doctype, payload = doc.RootElement.Clone(),
            createdBy = d.CreatedBy, sync = engine.ForDocument($"{d.Area}:{d.Kind}", d.Id.ToString()), editable = string.Equals(d.CreatedBy, context.Username, StringComparison.OrdinalIgnoreCase)
        });
    });

    [HttpPut("drafts/{id:int}")]
    public Task<IActionResult> UpdateDraft(int id, [FromBody] DraftInput input) => Run(async () =>
    {
        var d = drafts.Load(id);
        if (d == null) return NotFound(ApiResponse<object>.Fail("Draft not found."));
        if (!string.Equals(d.CreatedBy, context.Username, StringComparison.OrdinalIgnoreCase)) return Denied();
        if (!await Can(ModuleOfArea(d.Area), ErpAction.Update)) return Denied();
        var doc = input.Document;
        if (doc.ValueKind != JsonValueKind.Object || !doc.TryGetProperty("lines", out var lines) || lines.ValueKind != JsonValueKind.Array || lines.GetArrayLength() is < 1 or > 1000)
            return Bad("A document needs at least one line.");
        foreach (var l in lines.EnumerateArray())
            if (l.ValueKind != JsonValueKind.Object || !l.TryGetProperty("itemCode", out var ic) || ic.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(ic.GetString())
                || !l.TryGetProperty("quantity", out var q) || q.ValueKind != JsonValueKind.Number || !q.TryGetDecimal(out var qv) || qv <= 0)
                return Bad("Check item codes and quantities (quantity must be above zero).");
        var raw = doc.GetRawText();
        if (raw.Length > 1_000_000) return Bad("The document is too large.");
        using var db = portal.CreateConnection();
        // Draft chain keys cannot be re-pointed by an edit.
        db.Execute("UPDATE dbo.PortalDocumentDrafts SET Payload=@raw,Revision=Revision+1,UpdatedAt=SYSUTCDATETIME(),UpdatedBy=@u WHERE Id=@id AND Company=@c", new { raw, u = context.Username, id, c = context.CompanyCode });
        var rev = db.ExecuteScalar<int>("SELECT Revision FROM dbo.PortalDocumentDrafts WHERE Id=@id", new { id });
        db.Execute("UPDATE dbo.PortalErpSync SET State=CASE WHEN ErpName IS NULL THEN State ELSE 'Pending' END,LocalRevision=@rev WHERE Company=@c AND PortalKind=@k AND PortalId=@i AND State NOT IN ('Syncing','Conflict')",
            new { rev, c = context.CompanyCode, k = $"{d.Area}:{d.Kind}", i = id.ToString() });
        return Ok2(new { id, revision = rev });
    });

    [HttpGet("drafts/{id:int}/preview")]
    public Task<IActionResult> Preview(int id, CancellationToken ct) => Run(async () =>
    {
        var d = drafts.Load(id);
        if (d == null) return NotFound(ApiResponse<object>.Fail("Draft not found."));
        if (!await Can(ModuleOfArea(d.Area), ErpAction.Read)) return Denied();
        return Ok2(await drafts.Preview(id, ct));
    });

    [HttpPost("drafts/{id:int}/send")]
    public Task<IActionResult> Send(int id, bool submit, CancellationToken ct) => Run(async () =>
    {
        var d = drafts.Load(id);
        if (d == null) return NotFound(ApiResponse<object>.Fail("Draft not found."));
        var module = ModuleOfArea(d.Area);
        var action = engine.IsLinked($"{d.Area}:{d.Kind}", id.ToString()) ? ErpAction.Update : ErpAction.Create;
        if (!await Can(module, action)) return Denied();
        if (submit && !await Can(module, ErpAction.Submit)) return Denied();
        var createModules = new HashSet<string>(StringComparer.Ordinal);
        foreach (var masterModule in new[] { "Sales", "Purchasing", "Inventory" })
            if (await Can(masterModule, ErpAction.Create)) createModules.Add(masterModule);
        var r = await drafts.Send(id, submit, createModules, ct);
        return r.State == "Invalid" ? Bad(r.Message, r) : Ok2(r);
    });

    [HttpGet("drafts/{id:int}/graph")]
    public Task<IActionResult> DraftGraph(int id) => Run(async () =>
    {
        var d = drafts.Load(id, CompanyDraftRead);
        if (d == null) return NotFound(ApiResponse<object>.Fail("Draft not found."));
        if (!await Can(ModuleOfArea(d.Area), ErpAction.Read)) return Denied();
        return Ok2(graph.ForDraft(id, CompanyDraftRead));
    });

    // ---------- ERPNext documents: map, connections, relationship map ----------
    (string? Module, string Doctype) Resolve(string doctype) { var c = ErpModules.Canonical(doctype); return (ErpModules.ModuleOf(c), c); }

    [HttpGet("graph/{doctype}/{*name}")]
    public Task<IActionResult> ErpGraph(string doctype, string name, CancellationToken ct) => Run(async () =>
    {
        name = Plain(name);
        var (module, canon) = Resolve(doctype);
        if (module == null) return Bad("This ERPNext document type is not enabled for the portal.");
        if (!await Can(module, ErpAction.Read)) return Denied();
        return Ok2(await graph.ForErp(canon, name, ct));
    });

    [HttpGet("graph-local/{kind}/{*portalId}")]
    public async Task<IActionResult> LocalGraph(string kind, string portalId)
    {
        portalId = Plain(portalId);
        var l = engine.GetLocal(kind, portalId);
        if (l == null) return NotFound(ApiResponse<object>.Fail("Draft not found."));
        var module = ErpModules.ModuleOf(l.Value.Doctype) ?? "";
        if (!await Can(module, ErpAction.Read)) return Denied();
        try { return Ok2(graph.ForLocal(kind, portalId)); } catch (ErpRejected e) { return NotFound(ApiResponse<object>.Fail(e.Message)); }
    }

    public sealed record CancelInput(string Doctype, string Name);

    // Cancellation is a separate, explicit lifecycle action. Recheck the live
    // document and company before asking ERPNext to cancel it.
    [HttpPost("document-cancel")]
    public Task<IActionResult> CancelDocument([FromBody] CancelInput input, CancellationToken ct) => Run(async () =>
    {
        var (module, doctype) = Resolve(input.Doctype ?? "");
        if (module == null || string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 200)
            return Bad("Choose a valid document.");
        var site = gw.Site();
        if (!await Can(module, ErpAction.Update) || !await Can(module, ErpAction.Submit) ||
            !ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Update) ||
            !ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Submit)) return Denied();
        var meta = await gw.Meta(site!, doctype, ct);
        if (!meta.Submittable) return Bad("This document type cannot be cancelled.");
        var doc = await gw.Raw(site!, doctype, input.Name, ct);
        static string S(JsonElement d, string key) => d.TryGetProperty(key, out var v) ? v.ToString() : "";
        if (S(doc, "docstatus") != "1") return Bad("Only submitted documents can be cancelled. Refresh the document.");
        if (S(doc, "company") != "" && !string.Equals(S(doc, "company"), site!.ExternalCompany, StringComparison.OrdinalIgnoreCase))
            return Denied();
        if (ManufacturingWritePolicy.Protects(doctype, "erp:" + doctype, doc) &&
            !ManufacturingWritePolicy.Configured(site, gw.Company))
            return Bad("Manufacturing writes require an explicitly configured isolated staging company and site.");
        var cancelled = await gw.Cancel(site!, doctype, input.Name, ct);
        if (S(cancelled, "docstatus") != "2")
            return StatusCode(502, ApiResponse<object>.Fail("Cancellation could not be confirmed. Refresh the document before retrying."));
        using var db = portal.CreateConnection();
        db.Execute("UPDATE dbo.PortalErpSync SET RemoteStatus='Cancelled', RemoteModified=@modified, Updated=SYSUTCDATETIME(), UpdatedBy=@actor WHERE Company=@company AND ErpDoctype=@doctype AND ErpName=@name",
            new { modified = S(cancelled, "modified"), actor = context.Username, company = context.CompanyCode, doctype, name = input.Name });
        return Ok2(new { name = input.Name, status = "Cancelled" });
    });

    [HttpGet("connections/{doctype}/{*name}")]
    public Task<IActionResult> Connections(string doctype, string name, CancellationToken ct) => Run(async () =>
    {
        name = Plain(name);
        var (module, canon) = Resolve(doctype);
        if (module == null) return Bad("This ERPNext document type is not enabled for the portal.");
        if (!await Can(module, ErpAction.Read)) return Denied();
        var site = gw.Site();
        if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read)) return Bad(ErpPolicy.WhyNot(site, module, ErpAction.Read));
        var counts = new List<object>();
        try
        {
            var open = await gw.OpenCount(site!, canon, name, ct);
            foreach (var section in new[] { "internal_links_found", "external_links_found" })
                if (open.ValueKind == JsonValueKind.Object && open.TryGetProperty("count", out var c) && c.TryGetProperty(section, out var arr) && arr.ValueKind == JsonValueKind.Array)
                    foreach (var x in arr.EnumerateArray()) counts.Add(new { doctype = x.GetProperty("doctype").GetString(), count = x.GetProperty("count").GetInt32(), module = ErpModules.ModuleOf(x.GetProperty("doctype").GetString() ?? "") });
        }
        catch (ErpRejected) { }
        catch (ErpUncertain) { }
        var creates = ErpNextGateway.RulesFrom(canon).Select(r => new { target = r.Target, label = r.Label, allowed = ErpModules.ModuleOf(r.Target) != null });
        return Ok2(new { connections = counts, creates, sync = engine.ForRemote(canon, name) });
    });

    [HttpGet("pdf/{doctype}/{*name}")]
    public async Task<IActionResult> Pdf(string doctype, string name, CancellationToken ct)
    {
        name = Plain(name);
        try
        {
            var (module, canon) = Resolve(doctype);
            if (module == null) return Bad("This ERPNext document type is not enabled for the portal.");
            if (!await Can(module, ErpAction.Read)) return Denied();
            var site = gw.Site();
            if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read)) return Bad(ErpPolicy.WhyNot(site, module, ErpAction.Read));
            var bytes = await gw.Pdf(site!, canon, name, ct);
            return File(bytes, "application/pdf", name.Replace("/", "-") + ".pdf");
        }
        catch (ErpRejected e) { return Bad(e.Message); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message)); }
    }

    /// <summary>ERPNext's own Create ▼ mapping: returns an UNSAVED document for review. Nothing is written to ERPNext or the portal.</summary>
    [HttpPost("create-from")]
    public Task<IActionResult> CreateFrom([FromBody] CreateFromInput input, CancellationToken ct) => Run(async () =>
    {
        var (module, source) = Resolve(input.Source);
        var rule = ErpNextGateway.MapRules.Where(r => r.Source == source && (r.Label == input.Target || string.Equals(r.Target, input.Target, StringComparison.OrdinalIgnoreCase))).OrderByDescending(r => r.Label == input.Target).FirstOrDefault();
        if (module == null || rule == null) return Bad("That conversion is not available.");
        var targetModule = ErpModules.ModuleOf(rule.Target);
        if (targetModule == null) return Bad("The target document type is not enabled for the portal.");
        if (!await Can(module, ErpAction.Read) || !await Can(targetModule, ErpAction.Read)) return Denied();
        var site = gw.Site();
        if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read)) return Bad(ErpPolicy.WhyNot(site, module, ErpAction.Read));
        var mapped = await gw.MakeMapped(site!, rule, input.Name, ct);
        var meta = await gw.Meta(site!, rule.Target, ct);
        return Ok2(new { doctype = rule.Target, label = rule.Label, source = $"{source} {input.Name}", fields = ErpPayload.Redact(meta, mapped), note = "Review and edit, then Save (portal draft) or Save & Sync. Nothing has been saved yet." });
    });

    // ---------- portal-only saves of ERPNext-shaped documents ----------
    [HttpPost("local")]
    public async Task<IActionResult> Local([FromBody] LocalInput input)
    {
        var module = ErpModules.ModuleOf(input.Doctype ?? "");
        if (module == null) return Bad("This ERPNext document type is not enabled for the portal.");
        if (!await Can(module, ErpAction.Create)) return Denied();
        var r = engine.SaveLocal(input.Kind, input.PortalId, input.Doctype!, input.Fields, input.Revision);
        return r.State == "Invalid" ? Bad(r.Message, r) : Ok2(r);
    }

    [HttpGet("local/{kind}/{portalId}")]
    public async Task<IActionResult> GetLocal(string kind, string portalId)
    {
        var l = engine.GetLocal(kind, portalId);
        if (l == null) return NotFound(ApiResponse<object>.Fail("Draft not found."));
        var module = ErpModules.ModuleOf(l.Value.Doctype) ?? "";
        if (!await Can(module, ErpAction.Read)) return Denied();
        using var doc = l.Value.Payload == null ? null : JsonDocument.Parse(l.Value.Payload);
        return Ok2(new { id = l.Value.Id, doctype = l.Value.Doctype, state = l.Value.State, erpName = l.Value.ErpName, fields = doc?.RootElement.Clone() });
    }

    [HttpPost("adopt")]
    public Task<IActionResult> Adopt([FromBody] AdoptInput input, CancellationToken ct) => Run(async () =>
    {
        var module = ErpModules.ModuleOf(input.Doctype ?? "");
        if (module == null) return Bad("This ERPNext document type is not enabled for the portal.");
        if (!await Can(module, ErpAction.Update)) return Denied();
        return Ok2(await engine.Adopt(input.Doctype!, input.Name, ct));
    });

    [HttpGet("sync/by-doctype/{doctype}")]
    public async Task<IActionResult> LocalDrafts(string doctype, string? state, int start = 0, int size = 25)
    {
        var (module, canon) = Resolve(doctype);
        if (module == null) return Bad("This ERPNext document type is not enabled for the portal.");
        if (!await Can(module, ErpAction.Read)) return Denied();
        return Ok2(engine.Records(state, null, start, size, canon));
    }

    // ---------- customer / supplier master → ERPNext ----------
    public sealed record MasterFormInput(JsonElement Fields);

    [HttpGet("masters/{doctype}/{code}/form")]
    public Task<IActionResult> MasterForm(string doctype, string code, CancellationToken ct) => Run(async () =>
    {
        var canon = ErpModules.Canonical(doctype);
        if (canon is not ("Customer" or "Supplier" or "Item")) return Bad("Unsupported master type.");
        var module = ErpModules.ModuleOf(canon)!;
        if (!await Can(module, ErpAction.Read) || !await Can(module, ErpAction.Create)) return Denied();
        var site = gw.Site();
        if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read)) return Bad(ErpPolicy.WhyNot(site, module, ErpAction.Read));
        if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Create)) return Bad(ErpPolicy.WhyNot(site, module, ErpAction.Create));
        if (string.IsNullOrWhiteSpace(code) || code.Length > 140) return Bad("Invalid master code.");
        var seed = await masters.Prepare(site!, canon, code, ct, formSeed: true);
        return Ok2(new { doctype = canon, fields = seed.Fields });
    });

    [HttpPost("masters/{doctype}/{code}/form")]
    public Task<IActionResult> SaveMasterForm(string doctype, string code, [FromBody] MasterFormInput input, CancellationToken ct) => Run(async () =>
    {
        var canon = ErpModules.Canonical(doctype);
        if (canon is not ("Customer" or "Supplier" or "Item")) return Bad("Unsupported master type.");
        var module = ErpModules.ModuleOf(canon)!;
        if (!await Can(module, ErpAction.Create)) return Denied();
        var site = gw.Site();
        if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read) || !ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Create))
            return Bad("ERPNext master read and create must be enabled for this company.");
        if (string.IsNullOrWhiteSpace(code) || code.Length > 140 || input.Fields.ValueKind != JsonValueKind.Object)
            return Bad("Invalid master form.");
        await masters.Prepare(site!, canon, code, ct, formSeed: true); // Verify the source belongs to this company.
        var kind = canon.ToLowerInvariant() + "-master";
        if (engine.IsLinked(kind, code)) return Bad("This master already has an ERPNext link. Refresh the document.");
        if (canon == "Item" && (await gw.ExistingItems(site!, [code], ct)).Contains(code))
            return Bad("This item already exists in ERPNext. Refresh the document.");
        if (canon != "Item" && await masters.Party(site!, canon, code, null, ct) != null)
            return Bad("This partner already exists in ERPNext. Refresh the document.");
        if (canon == "Item" && (!input.Fields.TryGetProperty("item_code", out var ic) || ic.ToString() != code))
            return Bad("Item code must match the portal source.");
        var r = await engine.Push(new(kind, code, canon, input.Fields, 1, false), ct);
        return r.State == "Invalid" ? Bad(r.Message, r) : Ok2(r);
    });

    [HttpPost("party/{doctype}/{code}/send")]
    public Task<IActionResult> SendParty(string doctype, string code, string? name, string? group, string? territory, CancellationToken ct) => Run(async () =>
    {
        var canon = ErpModules.Canonical(doctype);
        if (canon is not ("Customer" or "Supplier")) return Bad("Only Customer and Supplier can be sent from here.");
        var module = ErpModules.ModuleOf(canon)!;
        if (!await Can(module, ErpAction.Create)) return Denied();
        var nameField = canon == "Customer" ? "customer_name" : "supplier_name";
        var body = JsonSerializer.SerializeToElement(new Dictionary<string, object?>
        {
            [nameField] = string.IsNullOrWhiteSpace(name) ? code : name!.Trim(),
            [canon == "Customer" ? "customer_group" : "supplier_group"] = string.IsNullOrWhiteSpace(group) ? null : group,
            ["territory"] = canon == "Customer" ? (string.IsNullOrWhiteSpace(territory) ? null : territory) : null,
            [canon == "Customer" ? "customer_type" : "supplier_type"] = "Company"
        });
        var r = await engine.Push(new(canon.ToLowerInvariant() + "-master", code, canon, body, 1, false), ct);
        return r.State == "Invalid" ? Bad(r.Message, r) : Ok2(r);
    });
}
