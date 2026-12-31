using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers;

/// <summary>Searches approved link targets referenced by a visible field on an authorized ERP form.</summary>
[ApiController, Authorize, RequireErpAccess, Route("api/erp/link-options"), ResponseCache(NoStore = true)]
public sealed class ErpLinkLookupController(ErpNextGateway gateway, IMemoryCache cache) : ControllerBase
{
    static readonly HashSet<string> Targets = new(StringComparer.Ordinal)
    {
        "Country", "Currency", "Customer Group", "Territory", "Supplier Group", "UOM",
        "Item Group", "Warehouse", "Item", "Customer", "Supplier", "Account",
        "Cost Center", "Sales Person", "Price List", "Company", "Payment Terms Template",
        "Operation", "Workstation", "Workstation Type", "BOM", "Routing", "Quality Inspection Template", "GST HSN Code",
        "Brand", "Item Attribute", "Item Tax Template", "Stock Entry Type", "Lead", "Contact"
    };
    // Shared reference masters have no company ownership. The target must still be
    // declared by a visible Link field on the authorized parent form.
    static readonly HashSet<string> Global = new(StringComparer.Ordinal) {
        "Country", "Currency", "GST HSN Code", "Salutation", "Gender", "Designation",
        "Industry Type", "Market Segment", "Language", "UOM Category"
    };
    IActionResult Fail(string message, int status = 400) => StatusCode(status, ApiResponse<object>.Fail(message));

    [HttpGet]
    public async Task<IActionResult> Search(string parent, string field, string? table, string? q, CancellationToken ct,
        [FromQuery] string? linkType = null, [FromQuery] string? partyType = null, [FromQuery] string? partyName = null)
    {
        var canon = ErpModules.Canonical(parent);
        var module = ErpModules.ModuleOf(canon);
        var site = gateway.Site();
        if (module == null || !await ErpAccess.Can(HttpContext, module, ErpAction.Read) ||
            !ErpPolicy.Allows(site, gateway.Flags(module), ErpAction.Read))
            return Fail("This form is unavailable.", 403);
        if (string.IsNullOrWhiteSpace(field) || field.Length > 140 || (table?.Length ?? 0) > 140 || (q?.Length ?? 0) > 80)
            return Fail("Invalid lookup.");
        try
        {
            var meta = await gateway.Meta(site!, canon, ct);
            var link = meta.Fields.FirstOrDefault(f => f.Key == field && f.Table == (table ?? "") &&
                (f.Type == "Link" || f.Type == "Dynamic Link") && !f.Hidden && f.PermLevel == 0);
            if (link == null) return Fail("This link has no portal lookup.");
            var target = link.Type == "Dynamic Link" && canon == "Quotation" && field == "party_name"
                && link.Table == "" && link.Options == "quotation_to" && linkType is "Customer" or "Lead"
                ? linkType : link.Type == "Link" ? link.Options : "";
            if (!Targets.Contains(target) && !Global.Contains(target) && ErpModules.ModuleOf(target) == null)
                return Fail("This link has no portal lookup.");
            var targetModule = ErpModules.ModuleOf(target);
            if (!Global.Contains(target) && (targetModule == null ||
                !await ErpAccess.Can(HttpContext, targetModule, ErpAction.Read) ||
                !ErpPolicy.Allows(site, gateway.Flags(targetModule), ErpAction.Read)))
                return Fail("You do not have access to this linked record type.", 403);
            var filters = new List<string[]>();
            if (target == "Contact")
            {
                if (field != "contact_person" || !string.IsNullOrEmpty(table) ||
                    partyType is not ("Customer" or "Supplier" or "Lead") ||
                    string.IsNullOrWhiteSpace(partyName) || partyName.Length > 140)
                    return Ok(ApiResponse<object>.Ok(new { names = Array.Empty<string>() }));
                filters.Add(["Dynamic Link", "link_doctype", "=", partyType]);
                filters.Add(["Dynamic Link", "link_name", "=", partyName.Trim()]);
            }
            if (!Global.Contains(target))
            {
                var targetMeta = await gateway.Meta(site!, target, ct);
                if (targetMeta.Fields.Any(f => f.Table == "" && f.Key == "company"))
                {
                    if (string.IsNullOrWhiteSpace(site!.ExternalCompany)) return Fail("Configure the ERPNext company before searching company records.");
                    filters.Add(["company", "=", site.ExternalCompany]);
                }
                if (target == "Company")
                {
                    if (string.IsNullOrWhiteSpace(site!.ExternalCompany)) return Fail("Configure the ERPNext company first.");
                    filters.Add(["name", "=", site.ExternalCompany]);
                }
            }
            if (!string.IsNullOrWhiteSpace(q)) filters.Add(["name", "like", "%" + q.Trim() + "%"]);
            string Encode(object x) => Uri.EscapeDataString(JsonSerializer.Serialize(x));
            var path = "resource/" + Uri.EscapeDataString(target) + "?fields=" + Encode(new[] { "name" }) +
                "&limit_page_length=20&order_by=name%20asc";
            if (filters.Count > 0) path += "&filters=" + Encode(filters);
            // Cache only successful results after parent and target authorization.
            // Include company and ERP identity to prevent cross-tenant reuse.
            var key = ("erp-link-options", gateway.Company, site!.Origin, site.LoginName,
                site.ExternalCompany, target, path);
            if (!cache.TryGetValue<string?[]>(key, out var names) || names == null)
            {
                var result = await gateway.Send(site, HttpMethod.Get, path, null, ct);
                names = result.GetProperty("data").EnumerateArray().Select(x => x.GetProperty("name").GetString()).ToArray();
                cache.Set(key, names, TimeSpan.FromSeconds(20));
            }
            return Ok(ApiResponse<object>.Ok(new { names }));
        }
        catch (ErpRejected e) { return Fail(e.Message); }
        catch (ErpUncertain e) { return Fail(e.Message, 502); }
        catch (System.Security.Cryptography.CryptographicException) { return Fail("Re-enter the ERPNext credentials."); }
    }
}
