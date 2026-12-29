using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers;

/// <summary>Read-only previews using ERPNext's document mapping methods.</summary>
[ApiController, Authorize, RequireErpAccess, Route("api/erp/manufacturing")]
public sealed class ErpManufacturingController(ErpNextGateway gw) : ControllerBase
{
    public sealed record PreviewInput(string Source, string Name, string Action, decimal? Quantity);

    [HttpGet("plan-requirements")]
    public async Task<IActionResult> PlanRequirements([FromQuery] string name, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(name) || name.Length > 200)
            return BadRequest(ApiResponse<object>.Fail("A Production Plan is required."));
        var site = gw.Site();
        if (!ErpPolicy.Allows(site, gw.Flags("Manufacturing"), ErpAction.Read)
            || !ErpPolicy.Allows(site, gw.Flags("Inventory"), ErpAction.Read)
            || !await ErpAccess.Can(HttpContext, "Manufacturing", ErpAction.Read)
            || !await ErpAccess.Can(HttpContext, "Inventory", ErpAction.Read)) return StatusCode(403);
        try
        {
            var plan = await gw.Raw(site!, "Production Plan", name, ct);
            if (!plan.TryGetProperty("company", out var company) || company.ValueKind != JsonValueKind.String
                || !string.Equals(company.GetString(), site!.ExternalCompany, StringComparison.OrdinalIgnoreCase))
                return BadRequest(ApiResponse<object>.Fail("The plan belongs to a different company."));
            // ERPNext calculates projected availability and BOM requirements without saving the plan.
            var response = await gw.Send(site!, HttpMethod.Post,
                "method/erpnext.manufacturing.doctype.production_plan.production_plan.get_items_for_material_requests",
                new { doc = plan.GetRawText() }, ct);
            var rows = response.GetProperty("message");
            var keys = new[] { "item_code", "item_name", "quantity", "required_bom_qty", "stock_uom", "uom", "warehouse", "actual_qty", "projected_qty", "material_request_type", "sales_order" };
            var result = rows.EnumerateArray().Select(row => row.EnumerateObject()
                .Where(p => keys.Contains(p.Name)).ToDictionary(p => p.Name, p => p.Value.Clone())).ToList();
            return Ok(ApiResponse<object>.Ok(result));
        }
        catch (ErpRejected e) { return BadRequest(ApiResponse<object>.Fail(e.Message)); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message)); }
        catch (System.Security.Cryptography.CryptographicException) { return BadRequest(ApiResponse<object>.Fail("Re-enter the saved ERPNext credentials.")); }
    }

    [HttpPost("preview")]
    public async Task<IActionResult> Preview([FromBody] PreviewInput input, CancellationToken ct)
    {
        IActionResult Bad(string message) => BadRequest(ApiResponse<object>.Fail(message));
        if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 200) return Bad("A source document is required.");
        var rule = (input.Source, input.Action) switch
        {
            ("BOM", "Work Order") => ("Work Order", "erpnext.manufacturing.doctype.work_order.work_order.make_work_order"),
            ("Work Order", "Material Transfer for Manufacture") => ("Stock Entry", "erpnext.manufacturing.doctype.work_order.work_order.make_stock_entry"),
            ("Work Order", "Material Consumption for Manufacture") => ("Stock Entry", "erpnext.manufacturing.doctype.work_order.work_order.make_stock_entry"),
            ("Work Order", "Manufacture") => ("Stock Entry", "erpnext.manufacturing.doctype.work_order.work_order.make_stock_entry"),
            ("Job Card", "Material Request") => ("Material Request", "erpnext.manufacturing.doctype.job_card.job_card.make_material_request"),
            ("Job Card", "Stock Entry") => ("Stock Entry", "erpnext.manufacturing.doctype.job_card.job_card.make_stock_entry"),
            _ => ("", "")
        };
        if (rule.Item1 == "") return Bad("This manufacturing conversion is unavailable.");
        if (input.Quantity is <= 0 || (input.Source == "BOM" && input.Quantity == null)) return Bad("Enter a quantity above zero.");
        var sourceModule = ErpModules.ModuleOf(input.Source);
        var targetModule = ErpModules.ModuleOf(rule.Item1);
        if (sourceModule == null || targetModule == null) return Bad("Document type is unavailable.");
        var site = gw.Site();
        if (!ErpPolicy.Allows(site, gw.Flags(sourceModule), ErpAction.Read)
            || !ErpPolicy.Allows(site, gw.Flags(targetModule), ErpAction.Read)
            || !await ErpAccess.Can(HttpContext, sourceModule, ErpAction.Read)
            || !await ErpAccess.Can(HttpContext, targetModule, ErpAction.Create))
            return StatusCode(403, ApiResponse<object>.Fail("Permission is required to preview this document."));
        try
        {
            var source = await gw.Raw(site!, input.Source, input.Name, ct);
            if (!source.TryGetProperty("docstatus", out var status) || !status.TryGetInt32(out var docstatus))
                return Bad($"Could not verify the status of {input.Source} {input.Name}. Refresh and try again.");
            if (docstatus == 2)
                return Bad($"{input.Source} {input.Name} is cancelled. Choose an active document.");
            if (docstatus != 1 && !(input.Source == "Job Card" && docstatus == 0))
                return Bad($"{input.Source} {input.Name} is not submitted in ERPNext. Open it, save and submit it, then retry {input.Action}.");
            // A linked work order establishes the company for Job Cards.
            var companyDoc = source;
            if (input.Source == "Job Card")
            {
                if (!source.TryGetProperty("work_order", out var wo) || wo.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(wo.GetString()))
                    return Bad("The Job Card must have a linked Work Order.");
                if (!await ErpAccess.Can(HttpContext, "Manufacturing", ErpAction.Read)) return StatusCode(403);
                companyDoc = await gw.Raw(site!, "Work Order", wo.GetString()!, ct);
            }
            if (companyDoc.TryGetProperty("company", out var company) && company.ValueKind == JsonValueKind.String
                && !string.Equals(company.GetString(), site!.ExternalCompany, StringComparison.OrdinalIgnoreCase))
                return Bad("The source belongs to a different ERPNext company.");
            var transferIssue = ManufacturingTransferRules.Validate(input.Source, input.Action, source);
            if (transferIssue != null) return Bad(transferIssue);
            object args;
            if (input.Source == "BOM")
            {
                if (!source.TryGetProperty("item", out var item) || string.IsNullOrWhiteSpace(item.GetString()))
                    return Bad("The BOM has no production item.");
                args = new { bom_no = input.Name, item = item.GetString(), qty = input.Quantity, company = site!.ExternalCompany };
            }
            else if (input.Source == "Work Order")
                args = new { work_order_id = input.Name, purpose = input.Action, qty = input.Quantity };
            else args = new { source_name = input.Name };
            var response = await gw.Send(site!, HttpMethod.Post, "method/" + rule.Item2, args, ct);
            var mapped = response.GetProperty("message");
            if (mapped.TryGetProperty("company", out var mappedCompany) && mappedCompany.ValueKind == JsonValueKind.String
                && !string.IsNullOrWhiteSpace(mappedCompany.GetString())
                && !string.Equals(mappedCompany.GetString(), site!.ExternalCompany, StringComparison.OrdinalIgnoreCase))
                return Bad("ERPNext selected a different default company. Correct the ERPNext user defaults before creating this draft.");
            var meta = await gw.Meta(site!, rule.Item1, ct);
            var fields = ErpPayload.Redact(meta, mapped);
            if (input.Source == "Job Card" && input.Action == "Stock Entry")
            {
                // ERPNext uses these hidden/read-only links to update the Job Card on stock submission.
                fields["job_card"] = input.Name;
                if (source.TryGetProperty("work_order", out var linkedOrder)) fields["work_order"] = linkedOrder.GetString();
                if (mapped.TryGetProperty("items", out var mappedItems) && mappedItems.ValueKind == JsonValueKind.Array
                    && fields.TryGetValue("items", out var cleanItems) && cleanItems is List<Dictionary<string, object?>> rows)
                {
                    int i = 0;
                    foreach (var row in mappedItems.EnumerateArray())
                    {
                        if (i < rows.Count && row.TryGetProperty("job_card_item", out var link)) rows[i]["job_card_item"] = link.GetString();
                        i++;
                    }
                }
            }
            if (input.Source == "BOM" && source.TryGetProperty("transfer_material_against", out var transferMode)
                && transferMode.ValueKind == JsonValueKind.String && transferMode.GetString() is "Job Card" or "Work Order")
                fields["transfer_material_against"] = transferMode.GetString();
            return Ok(ApiResponse<object>.Ok(new { doctype = rule.Item1, source = input.Source + " " + input.Name,
                fields }));
        }
        catch (ErpRejected e) { return Bad(e.Message); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message)); }
        catch (System.Security.Cryptography.CryptographicException) { return Bad("Re-enter the saved ERPNext credentials."); }
    }
}
