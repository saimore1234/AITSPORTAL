using System.Text.Json;
using Dapper;
using SAPB1.Api.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers;

/// <summary>Read-only previews using ERPNext's document mapping methods.</summary>
[ApiController, Authorize, RequireErpAccess, Route("api/erp/manufacturing")]
public sealed class ErpManufacturingController(ErpNextGateway gw, IPortalConnectionFactory portal) : ControllerBase
{
    public sealed record PreviewInput(string Source, string Name, string Action, decimal? Quantity);

    [HttpGet("material-tracking")]
    public async Task<IActionResult> MaterialTracking([FromQuery] string name, CancellationToken ct)
    {
        IActionResult Bad(string message) => BadRequest(ApiResponse<object>.Fail(message));
        if (string.IsNullOrWhiteSpace(name) || name.Length > 200) return Bad("Choose a Work Order.");
        var site = gw.Site();
        if (!ErpPolicy.Allows(site, gw.Flags("Manufacturing"), ErpAction.Read) ||
            !await ErpAccess.Can(HttpContext, "Manufacturing", ErpAction.Read))
            return StatusCode(403, ApiResponse<object>.Fail("Work Order access is required."));
        try
        {
            var order = await gw.Raw(site!, "Work Order", name, ct);
            static string S(JsonElement e, string k) => e.TryGetProperty(k, out var v) && v.ValueKind != JsonValueKind.Null ? v.ToString() : "";
            if (!string.Equals(S(order, "company"), site!.ExternalCompany, StringComparison.OrdinalIgnoreCase))
                return Bad("The Work Order belongs to a different company.");
            var rows = new List<object>();
            if (order.TryGetProperty("required_items", out var items) && items.ValueKind == JsonValueKind.Array)
                foreach (var row in items.EnumerateArray())
                    rows.Add(new { item = S(row, "item_code"), description = S(row, "item_name"), warehouse = S(row, "source_warehouse"),
                        operation = S(row, "operation"), uom = S(row, "stock_uom"), required = S(row, "required_qty"),
                        transferred = S(row, "transferred_qty"), consumed = S(row, "consumed_qty") });
            return Ok(ApiResponse<object>.Ok(new { skipTransfer = S(order, "skip_transfer") == "1",
                transferAgainst = S(order, "transfer_material_against"), rows }));
        }
        catch (ErpRejected e) { return Bad(e.Message); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message)); }
    }

    public sealed record CloseWorkOrderInput(string Name);

    [HttpPost("close-work-order")]
    public async Task<IActionResult> CloseWorkOrder([FromBody] CloseWorkOrderInput input, CancellationToken ct)
    {
        IActionResult Bad(string message) => BadRequest(ApiResponse<object>.Fail(message));
        if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 200) return Bad("Choose a Work Order.");
        var site = gw.Site();
        if (!ManufacturingWritePolicy.Configured(site, gw.Company) ||
            !ErpPolicy.Allows(site, gw.Flags("Manufacturing"), ErpAction.Update) ||
            !await ErpAccess.Can(HttpContext, "Manufacturing", ErpAction.Update))
            return StatusCode(403, ApiResponse<object>.Fail("Work Order status changes are not enabled."));
        try
        {
            var order = await gw.Raw(site!, "Work Order", input.Name, ct);
            static string S(JsonElement e, string k) => e.TryGetProperty(k, out var v) ? v.ToString() : "";
            if (!string.Equals(S(order, "company"), site!.ExternalCompany, StringComparison.OrdinalIgnoreCase))
                return Bad("The Work Order belongs to a different company.");
            if (S(order, "docstatus") != "1" || S(order, "status") is "Closed" or "Cancelled")
                return Bad("Only an active submitted Work Order can be closed.");
            await gw.Send(site, HttpMethod.Post, "method/erpnext.manufacturing.doctype.work_order.work_order.close_work_order",
                new { work_order = input.Name, status = "Closed" }, ct);
            return Ok(ApiResponse<object>.Ok(new { status = "Closed" }));
        }
        catch (ErpRejected e) { return Bad(e.Message); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message + " Refresh the Work Order before retrying.")); }
    }

    public sealed record CreateBatchInput(string Item, string BatchId, string? ManufacturingDate, string? ExpiryDate);

    [HttpPost("batches")]
    public async Task<IActionResult> CreateBatch([FromBody] CreateBatchInput input, CancellationToken ct)
    {
        IActionResult Bad(string message) => BadRequest(ApiResponse<object>.Fail(message));
        var site = gw.Site();
        // Batch is an inventory master used by ordinary receipts as well as manufacturing.
        if (!ErpPolicy.Allows(site, gw.Flags("Inventory"), ErpAction.Create) ||
            !await ErpAccess.Can(HttpContext, "Inventory", ErpAction.Create))
            return StatusCode(403, ApiResponse<object>.Fail("Batch creation is not enabled for this company."));
        if (string.IsNullOrWhiteSpace(input.Item) || input.Item.Length > 140 ||
            string.IsNullOrWhiteSpace(input.BatchId) || input.BatchId.Length > 140 ||
            input.BatchId.Any(char.IsControl)) return Bad("Enter a valid item and batch ID.");
        if ((!string.IsNullOrEmpty(input.ManufacturingDate) && !DateOnly.TryParseExact(input.ManufacturingDate, "yyyy-MM-dd", out _)) ||
            (!string.IsNullOrEmpty(input.ExpiryDate) && !DateOnly.TryParseExact(input.ExpiryDate, "yyyy-MM-dd", out _)) ||
            (!string.IsNullOrEmpty(input.ManufacturingDate) && !string.IsNullOrEmpty(input.ExpiryDate) &&
             string.CompareOrdinal(input.ExpiryDate, input.ManufacturingDate) < 0))
            return Bad("Enter valid dates. Expiry cannot precede manufacturing.");
        try
        {
            var item = await gw.Raw(site!, "Item", input.Item.Trim(), ct);
            if (!item.TryGetProperty("has_batch_no", out var batch) || batch.ToString() != "1")
                return Bad("This item is not batch tracked.");
            var body = new Dictionary<string, object?> { ["doctype"] = "Batch", ["item"] = input.Item.Trim(), ["batch_id"] = input.BatchId.Trim() };
            if (!string.IsNullOrEmpty(input.ManufacturingDate)) body["manufacturing_date"] = input.ManufacturingDate;
            if (!string.IsNullOrEmpty(input.ExpiryDate)) body["expiry_date"] = input.ExpiryDate;
            var result = await gw.Send(site!, HttpMethod.Post, "resource/Batch", body, ct);
            var name = result.GetProperty("data").GetProperty("name").GetString();
            return Ok(ApiResponse<object>.Ok(new { batchNo = name }));
        }
        catch (ErpRejected e) { return Bad(e.Message); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message + " Check ERPNext for the batch before retrying.")); }
    }

    public sealed record JobActionInput(string Name, string Action, decimal? Quantity, string[]? Employees);

    [HttpPost("job-card-action")]
    public async Task<IActionResult> JobCardAction([FromBody] JobActionInput input, CancellationToken ct)
    {
        IActionResult Bad(string message) => BadRequest(ApiResponse<object>.Fail(message));
        if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 200 ||
            input.Action is not ("start" or "pause" or "resume" or "complete" or "submit"))
            return Bad("Choose a valid Job Card action.");
        var site = gw.Site();
        var permission = input.Action == "submit" ? ErpAction.Submit : ErpAction.Update;
        if (!ManufacturingWritePolicy.Configured(site, gw.Company) ||
            !ErpPolicy.Allows(site, gw.Flags("Manufacturing"), permission) ||
            !await ErpAccess.Can(HttpContext, "Manufacturing", permission))
            return StatusCode(403, ApiResponse<object>.Fail("Job Card writing is not enabled for this company."));
        try
        {
            static string S(JsonElement e, string key) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(key, out var v) && v.ValueKind != JsonValueKind.Null ? v.ToString() : "";
            var card = await gw.Raw(site!, "Job Card", input.Name, ct);
            var order = S(card, "work_order");
            if (order == "" || S(card, "docstatus") != "0") return Bad("Choose a saved, unsubmitted Job Card.");
            var wo = await gw.Raw(site!, "Work Order", order, ct);
            if (!string.Equals(S(wo, "company"), site!.ExternalCompany, StringComparison.OrdinalIgnoreCase))
                return Bad("The Job Card belongs to a different company.");
            if (input.Action == "submit")
                await gw.Submit(site, "Job Card", input.Name, ct);
            else
            {
                var logs = card.TryGetProperty("time_logs", out var tl) && tl.ValueKind == JsonValueKind.Array ? tl.EnumerateArray().ToList() : [];
                bool running = logs.Any(r => S(r, "from_time") != "" && S(r, "to_time") == "");
                bool paused = S(card, "status") == "On Hold";
                bool canRestart = S(card, "status") is "Complete" or "Completed" &&
                    decimal.TryParse(S(card, "for_quantity"), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var planned)
                    && decimal.TryParse(S(card, "total_completed_qty"), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var done)
                    && done < planned;
                if ((input.Action == "start" && (running || paused || (logs.Count > 0 && !canRestart))) ||
                    (input.Action == "resume" && (!paused || running)) ||
                    (input.Action is "pause" or "complete" && !running))
                    return Bad("The Job Card timer state changed. Refresh the card and try again.");
                if (input.Action == "complete" && (input.Quantity is null or < 0))
                    return Bad("Enter a valid completed quantity.");
                var zone = TimeZoneInfo.FindSystemTimeZoneById(Environment.GetEnvironmentVariable("ERP_JOB_CARD_TIME_ZONE") ?? "Asia/Kolkata");
                var now = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, zone).ToString("yyyy-MM-dd HH:mm:ss");
                var employees = input.Employees?.Where(e => !string.IsNullOrWhiteSpace(e) && e.Length <= 140)
                    .Distinct().Select(e => new { employee = e }).ToArray() ?? [];
                if (employees.Length == 0 && card.TryGetProperty("employee", out var assigned) && assigned.ValueKind == JsonValueKind.Array)
                    employees = assigned.EnumerateArray().Select(e => new { employee = S(e, "employee") }).Where(e => e.employee != "").ToArray();
                string? operation = null;
                if (card.TryGetProperty("sub_operations", out var subs) && subs.ValueKind == JsonValueKind.Array)
                    operation = subs.EnumerateArray().Where(r => S(r, "status") != "Complete").Select(r => S(r, "sub_operation")).FirstOrDefault();
                var args = new Dictionary<string, object?> {
                    ["job_card_id"] = input.Name, ["employees"] = employees, ["sub_operation"] = operation,
                    ["status"] = input.Action switch { "start" => "Work In Progress", "resume" => "Resume Job", "pause" => "On Hold", _ => "Complete" }
                };
                if (input.Action is "start" or "resume") args["start_time"] = now;
                else { args["complete_time"] = now; if (input.Action == "complete") args["completed_qty"] = input.Quantity; }
                await gw.Send(site, HttpMethod.Post, "method/erpnext.manufacturing.doctype.job_card.job_card.make_time_log",
                    new { args = JsonSerializer.Serialize(args) }, ct);
            }
            var updated = await gw.Raw(site!, "Job Card", input.Name, ct);
            using var db = portal.CreateConnection();
            db.Execute(@"UPDATE dbo.PortalErpSync SET RemoteModified=@modified,RemoteStatus=@status,LastSuccess=SYSUTCDATETIME(),Updated=SYSUTCDATETIME()
WHERE Company=@company AND ErpDoctype='Job Card' AND ErpName=@name AND State='Synced'",
                new { modified = S(updated, "modified"), status = S(updated, "docstatus") == "1" ? "Submitted" : "Draft", company = gw.Company, name = input.Name });
            return Ok(ApiResponse<object>.Ok(new { status = S(updated, "status") }));
        }
        catch (ErpRejected e) { return Bad(e.Message); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message + " Refresh the Job Card before retrying.")); }
        catch (TimeZoneNotFoundException) { return Bad("Configure a valid Job Card time zone."); }
    }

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
            if (rule.Item1 == "Stock Entry" && input.Source == "Work Order")
            {
                if (!mapped.TryGetProperty("items", out var mappedRows) || mappedRows.ValueKind != JsonValueKind.Array || mappedRows.GetArrayLength() == 0)
                    return Bad("ERPNext returned no stock items for this action. Check the Work Order quantities and warehouses. If material consumption is already posted, use Finish to create the Manufacture entry.");
                // Keep the mapped production quantity and item rows in the draft even
                // when the parent table is hidden in a customized ERPNext form.
                if (mapped.TryGetProperty("fg_completed_qty", out var finishedQty))
                    fields["fg_completed_qty"] = finishedQty.Clone();
                if (!fields.ContainsKey("items"))
                {
                    var keys = meta.Fields.Where(f => f.Table == "items" && !f.Hidden && f.PermLevel == 0)
                        .Select(f => f.Key).ToHashSet(StringComparer.Ordinal);
                    fields["items"] = mappedRows.EnumerateArray().Select(row => row.EnumerateObject()
                        .Where(p => keys.Contains(p.Name)).ToDictionary(p => p.Name, p => (object?)p.Value.Clone())).ToList();
                }
            }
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
