using System.Text.Json;
using Dapper;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Services.Erp;

public sealed record MissingMaster(string Doctype, string Code, string? Name);
public sealed record DraftPreview(string Doctype, string Module, string Area, string Kind, JsonElement Fields, IReadOnlyList<string> Issues,
    IReadOnlyList<string> Warnings, string? PartyName, string? Source, IReadOnlyList<MissingMaster> MissingMasters);

/// <summary>Turns a portal draft (sales / purchase) into an ERPNext document: resolves the customer/supplier and items in ERPNext,
/// links the synced source document so ERPNext tracks partial quantities, and sends through the sync engine.</summary>
public sealed class ErpDraftService(IPortalConnectionFactory portal, ICompanyContext context, ErpNextGateway gw, ErpSyncEngine engine, ErpMasterProvisioner masters)
{
    public sealed class DraftRow
    {
        public int Id { get; set; } public string Area { get; set; } = ""; public string Kind { get; set; } = "";
        public string Payload { get; set; } = ""; public int Revision { get; set; } public string CreatedBy { get; set; } = "";
    }

    string Company => context.CompanyCode;

    public DraftRow? Load(int id, bool companyRead = false)
    {
        using var db = portal.CreateConnection();
        return db.QuerySingleOrDefault<DraftRow>(
            "SELECT Id,Area,Kind,Payload,Revision,CreatedBy FROM dbo.PortalDocumentDrafts WHERE Id=@id AND Company=@Company AND (@companyRead=1 OR CreatedBy=@u OR (CreatedBy='service-billing' AND Kind='invoices'))",
            new { id, Company, companyRead, u = context.Username });
    }

    static string? S(JsonElement e, string n) => e.TryGetProperty(n, out var p) && (p.ValueKind is JsonValueKind.String or JsonValueKind.Number) ? p.ToString() : null;

    public async Task<DraftPreview> Preview(int id, CancellationToken ct)
    {
        var d = Load(id) ?? throw new ErpRejected("Draft not found.", 404);
        var t = ErpDraftMapper.Target(d.Area, d.Kind) ?? throw new ErpRejected("This kind of draft cannot be sent to ERPNext.", 400);
        var issues = new List<string>(); var warnings = new List<string>(); var missing = new List<MissingMaster>();
        using var doc = JsonDocument.Parse(d.Payload);
        var draft = doc.RootElement;
        var site = gw.Site();
        if (!ErpPolicy.Allows(site, gw.Flags(t.Module), ErpAction.Read))
            throw new ErpRejected(ErpPolicy.WhyNot(site, t.Module, ErpAction.Read), 409);

        string? party = null;
        if (t.PartyField != "")
        {
            var code = S(draft, "cardCode") ?? "";
            party = await masters.Party(site!, t.PartyDoctype, code, S(draft, "cardName"), ct);
            if (party == null)
            {
                issues.Add($"{t.PartyDoctype} '{S(draft, "cardName") ?? code}' ({code}) is missing in ERPNext.");
                missing.Add(new(t.PartyDoctype, code, S(draft, "cardName")));
            }
        }
        var codes = draft.GetProperty("lines").EnumerateArray().Select(l => S(l, "itemCode") ?? "").Where(x => x != "").ToList();
        var known = await gw.ExistingItems(site!, codes, ct);
        foreach (var c in codes.Distinct(StringComparer.OrdinalIgnoreCase).Where(c => !known.Contains(c)))
        {
            issues.Add($"Item '{c}' is missing in ERPNext.");
            missing.Add(new("Item", c, null));
        }

        (string, string, JsonElement)? source = null; string? srcLabel = null;
        var sid = S(draft, "portalSourceId"); var skind = S(draft, "portalSourceKind");
        if (sid != null && skind != null)
        {
            var local = engine.GetLocal($"{d.Area}:{skind}", sid);
            if (local is { ErpName: { Length: > 0 } nm } l)
            {
                try { source = (skind, nm, await gw.Raw(site!, l.Doctype, nm, ct)); srcLabel = $"{l.Doctype} {nm}"; }
                catch (ErpRejected) { warnings.Add("The source document could not be read from ERPNext; links were not set."); }
            }
            else warnings.Add($"The source {skind} draft #{sid} has not been sent to ERPNext, so this document will not be linked to it. Send the source first for quantity tracking.");
        }
        var fields = ErpDraftMapper.Map(d.Area, d.Kind, draft, party ?? "", source, warnings);
        return new(t.Doctype, t.Module, d.Area, d.Kind, JsonSerializer.SerializeToElement(fields), issues, warnings, party, srcLabel, missing);
    }

    public async Task<PushResult> Send(int id, bool submit, IReadOnlySet<string> createModules, CancellationToken ct)
    {
        DraftPreview p;
        try { p = await Preview(id, ct); }
        catch (ErpRejected e) { return new("Blocked", e.Message); }
        catch (ErpUncertain e) { return new("Failed", e.Message + " Nothing was sent."); }
        var d = Load(id)!;
        var site = gw.Site();
        var kind = $"{d.Area}:{d.Kind}";
        var action = engine.IsLinked(kind, id.ToString()) ? ErpAction.Update : ErpAction.Create;
        if (!ErpPolicy.Allows(site, gw.Flags(p.Module), action))
            return new("Blocked", ErpPolicy.WhyNot(site, p.Module, action));
        if (submit && !ErpPolicy.Allows(site, gw.Flags(p.Module), ErpAction.Submit))
            return new("Blocked", ErpPolicy.WhyNot(site, p.Module, ErpAction.Submit));
        if (p.Issues.Count > 0)
        {
            if (string.IsNullOrWhiteSpace(site?.ExternalCompany))
                return new("Blocked", "Map the portal company to an ERPNext company before creating missing masters.");
            try
            {
                using var json = JsonDocument.Parse(d.Payload);
                var draft = json.RootElement;
                var target = ErpDraftMapper.Target(d.Area, d.Kind)!;
                var missing = new List<(string Type, string Code)>();
                if (target.PartyField != "")
                {
                    var code = S(draft, "cardCode") ?? "";
                    if (string.IsNullOrWhiteSpace(code)) return new("Invalid", "Select a portal customer or supplier first.");
                    if (await masters.Party(site!, target.PartyDoctype, code, S(draft, "cardName"), ct) == null)
                        missing.Add((target.PartyDoctype, code));
                }
                var codes = draft.GetProperty("lines").EnumerateArray().Select(l => S(l, "itemCode") ?? "")
                    .Where(c => c != "").Distinct(StringComparer.OrdinalIgnoreCase).ToList();
                var known = await gw.ExistingItems(site!, codes, ct);
                missing.AddRange(codes.Where(c => !known.Contains(c)).Select(c => ("Item", c)));

                // Preflight every permission and source before making any remote changes.
                foreach (var (type, _) in missing)
                {
                    var module = ErpModules.ModuleOf(type)!;
                    if (!createModules.Contains(module)) return new("Blocked", $"Creating {type} requires {module} create permission.");
                    if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read))
                        return new("Blocked", ErpPolicy.WhyNot(site, module, ErpAction.Read));
                    if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Create))
                        return new("Blocked", ErpPolicy.WhyNot(site, module, ErpAction.Create));
                }
                var prepared = new List<PushRequest>();
                foreach (var (type, code) in missing)
                {
                    if (engine.IsLinked(type.ToLowerInvariant() + "-master", code))
                        return new("Blocked", $"{type} '{code}' already has an ERPNext link. Check the linked master before sending.");
                    prepared.Add(await masters.Prepare(site!, type, code, ct));
                }
                foreach (var request in prepared)
                {
                    var created = await engine.Push(request, ct);
                    if (created.State != "Synced" || string.IsNullOrEmpty(created.ErpName))
                        return created with { Message = $"Could not create {request.Doctype} '{request.PortalId}': " + created.Message };
                }
                p = await Preview(id, ct);
                if (p.Issues.Count > 0) return new("Invalid", "Master records could not be resolved after creation. Check ERPNext naming and sync mappings. " + string.Join(" ", p.Issues.Take(4)), Issues: p.Issues);
            }
            catch (ErpRejected e) { return new("Blocked", e.Message); }
            catch (ErpUncertain e) { return new("Failed", e.Message + " The transaction was not sent."); }
        }
        var result = await engine.Push(new($"{d.Area}:{d.Kind}", id.ToString(), p.Doctype, p.Fields, d.Revision, submit), ct);
        return p.Warnings.Count == 0 ? result : result with { Message = result.Message + " Note: " + string.Join(" ", p.Warnings) };
    }
}
