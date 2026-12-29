using System.Globalization;
using System.Text.RegularExpressions;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers;

/// <summary>Read-only ERPNext reports, tree views and module dashboards. Every call needs the module's Read switch; nothing is written.</summary>
[ApiController, Authorize, RequireErpAccess, Route("api/erp/insights"), ResponseCache(NoStore = true)]
public sealed class ErpInsightsController(ErpNextGateway gw) : ControllerBase
{
    public sealed record ReportInput(Dictionary<string, JsonElement>? Filters);
    static readonly Regex Key = new("^[a-z_]{2,40}$", RegexOptions.Compiled);

    IActionResult Ok2(object data) => Ok(ApiResponse<object>.Ok(data));
    IActionResult Bad(string m) => BadRequest(new { success = false, message = m });

    async Task<IActionResult> Run(string module, Func<ErpSite, Task<IActionResult>> work)
    {
        try
        {
            if (!await ErpAccess.Can(HttpContext, module, ErpAction.Read)) return StatusCode(403, ApiResponse<object>.Fail("You do not have permission to perform this action."));
            var site = gw.Site();
            if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read)) return Bad(ErpPolicy.WhyNot(site, module, ErpAction.Read));
            return await work(site!);
        }
        catch (ErpInvalid e) { return Bad(string.Join(" ", e.Issues.Take(3))); }
        catch (ErpRejected e) { return e.Status == 404 ? NotFound(ApiResponse<object>.Fail(e.Message)) : Bad(e.Message); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message)); }
        catch (System.Security.Cryptography.CryptographicException) { return Bad("The saved ERPNext credentials can no longer be read."); }
    }

    [HttpGet("reports")]
    public IActionResult Catalogue() => Ok2(ErpNextGateway.Reports.Select(r => new { r.Key, r.Module, r.Label, r.Group }));

    // ---------- reports ----------
    [HttpPost("reports/{key}")]
    public Task<IActionResult> Report(string key, [FromBody] ReportInput? input, CancellationToken ct)
    {
        var def = ErpNextGateway.Reports.FirstOrDefault(r => r.Key == key);
        if (def == null) return Task.FromResult(NotFound(ApiResponse<object>.Fail("Unknown report.")) as IActionResult);
        return Run(def.Module, async site =>
        {
            if (string.IsNullOrWhiteSpace(site.ExternalCompany)) return Bad("Configure an ERPNext company before running reports.");
            var f = await DefaultFilters(site, def, ct);
            foreach (var (k, v) in input?.Filters ?? [])
            {
                if (!Key.IsMatch(k)) continue;
                if (k == "company")
                {
                    if (v.ValueKind != JsonValueKind.String || v.GetString() != site.ExternalCompany)
                        return Bad("Reports are restricted to the configured ERPNext company.");
                    continue;
                }
                f[k] = v.ValueKind switch { JsonValueKind.String => v.GetString(), JsonValueKind.Number => v.GetDouble(), JsonValueKind.True => true, JsonValueKind.False => false, _ => null };
            }
            var msg = await gw.RunReport(site, def, f, ct);
            return Ok2(Normalise(def, msg, f));
        });
    }

    async Task<Dictionary<string, object?>> DefaultFilters(ErpSite site, ErpReportDef def, CancellationToken ct)
    {
        var f = new Dictionary<string, object?> { ["company"] = site.ExternalCompany };
        var today = DateTime.Today;
        string D(DateTime d) => d.ToString("yyyy-MM-dd");
        switch (def.Key)
        {
            case "stock-balance": f["from_date"] = D(today.AddMonths(-12)); f["to_date"] = D(today); break;
            case "stock-ledger": f["from_date"] = D(today.AddDays(-30)); f["to_date"] = D(today); break;
            case "stock-ageing": f["to_date"] = D(today); f["range"] = "30, 60, 90"; break;
            case "general-ledger": f["from_date"] = D(today.AddDays(-30)); f["to_date"] = D(today); f["group_by"] = "Group by Voucher (Consolidated)"; break;
            case "receivable": case "payable": case "receivable-summary": case "payable-summary":
                f["report_date"] = D(today); f["ageing_based_on"] = "Due Date"; f["range"] = "30, 60, 90, 120"; break;
            case "production-planning": f["based_on"] = "Work Order"; break;
            case "bom-stock": f["qty_to_produce"] = 1; break;
            case "trial-balance": case "profit-loss": case "balance-sheet": case "cash-flow":
                {
                    var fy = await gw.Aggregate(site, "Fiscal Year", ["name", "year_start_date", "year_end_date"], [["year_start_date", "<=", D(today)], ["year_end_date", ">=", D(today)]], null, "year_start_date desc", 1, ct);
                    var name = fy.FirstOrDefault()?["name"] ?? "";
                    f["fiscal_year"] = name; f["from_fiscal_year"] = name; f["to_fiscal_year"] = name;
                    f["filter_based_on"] = "Fiscal Year"; f["periodicity"] = "Yearly"; f["accumulated_values"] = 1; f["show_zero_values"] = 0;
                    if (fy.Count > 0) { f["from_date"] = fy[0]["year_start_date"]; f["to_date"] = fy[0]["year_end_date"]; }
                    break;
                }
            case "bank-reconciliation": f["report_date"] = D(today); break;
            case "asset-depreciation-ledger": case "asset-depreciation-balances": f["from_date"] = D(today.AddMonths(-12)); f["to_date"] = D(today); break;
            case "gst-sales": case "gst-purchase": f["from_date"] = D(today.AddMonths(-3)); f["to_date"] = D(today); break;
            case "production-analytics": f["from_date"] = D(today.AddMonths(-6)); f["to_date"] = D(today); f["range"] = "Monthly"; break;
            case "work-order-summary": f["from_date"] = D(today.AddMonths(-6)); f["to_date"] = D(today); break;
        }
        return f;
    }

    static object Normalise(ErpReportDef def, JsonElement msg, Dictionary<string, object?> filters)
    {
        var cols = new List<object>(); var fields = new List<string>();
        if (msg.TryGetProperty("columns", out var c) && c.ValueKind == JsonValueKind.Array)
        {
            int i = 0;
            foreach (var col in c.EnumerateArray())
            {
                string field, label, type = "Data", options = ""; int width = 120;
                if (col.ValueKind == JsonValueKind.String)
                {
                    var p = (col.GetString() ?? "").Split(':');
                    label = p[0]; var t = p.ElementAtOrDefault(1) ?? "Data"; var slash = t.IndexOf('/');
                    type = slash > 0 ? t[..slash] : t; options = slash > 0 ? t[(slash + 1)..] : "";
                    if (int.TryParse(p.ElementAtOrDefault(2), out var w)) width = w;
                    field = Regex.Replace(label.ToLowerInvariant(), "[^a-z0-9]+", "_").Trim('_');
                    if (field == "") field = "col" + i;
                }
                else
                {
                    string S(string n) => col.TryGetProperty(n, out var v) && v.ValueKind != JsonValueKind.Null ? v.ToString() : "";
                    field = S("fieldname"); label = S("label"); type = S("fieldtype") == "" ? "Data" : S("fieldtype"); options = S("options");
                    if (int.TryParse(S("width"), out var w)) width = w;
                    if (field == "") field = "col" + i;
                }
                cols.Add(new { field, label, type, options, width }); fields.Add(field); i++;
            }
        }
        var rows = new List<Dictionary<string, object?>>();
        if (msg.TryGetProperty("result", out var res) && res.ValueKind == JsonValueKind.Array)
            foreach (var r in res.EnumerateArray().Take(2000))
            {
                var o = new Dictionary<string, object?>();
                if (r.ValueKind == JsonValueKind.Object) foreach (var p in r.EnumerateObject()) o[p.Name] = Scalar(p.Value);
                else if (r.ValueKind == JsonValueKind.Array) { int i = 0; foreach (var v in r.EnumerateArray()) { if (i < fields.Count) o[fields[i]] = Scalar(v); i++; } }
                else continue;
                rows.Add(o);
            }
        JsonElement? summary = msg.TryGetProperty("report_summary", out var rs) && rs.ValueKind == JsonValueKind.Array ? rs : null;
        JsonElement? chart = msg.TryGetProperty("chart", out var ch) && ch.ValueKind == JsonValueKind.Object ? ch : null;
        var total = msg.TryGetProperty("result", out var rr) && rr.ValueKind == JsonValueKind.Array ? rr.GetArrayLength() : 0;
        return new { report = def.Label, key = def.Key, columns = cols, rows, truncated = total > rows.Count, summary, chart, filters };
    }

    static object? Scalar(JsonElement v) => v.ValueKind switch
    {
        JsonValueKind.Number => v.TryGetInt64(out var l) ? l : v.GetDouble(),
        JsonValueKind.String => v.GetString(), JsonValueKind.True => true, JsonValueKind.False => false, JsonValueKind.Null => null,
        _ => v.ToString()
    };

    // ---------- tree views ----------
    [HttpGet("tree/{doctype}")]
    public Task<IActionResult> Tree(string doctype, string? parent, CancellationToken ct)
    {
        if (!ErpNextGateway.IsTree(doctype)) return Task.FromResult(Bad("This document type has no tree view.") as IActionResult);
        var module = ErpModules.ModuleOf(doctype);
        if (module == null) return Task.FromResult(Bad("This ERPNext document type is not enabled for the portal.") as IActionResult);
        return Run(module, async site =>
        {
            var m = await gw.TreeChildren(site, doctype, parent, string.IsNullOrEmpty(parent), ct);
            var nodes = new List<object>();
            if (m.ValueKind == JsonValueKind.Array)
                foreach (var n in m.EnumerateArray())
                {
                    string S(string k) => n.TryGetProperty(k, out var v) && v.ValueKind != JsonValueKind.Null ? v.ToString() : "";
                    var value = S("value");
                    var title = S("title") != "" ? S("title") : value;
                    nodes.Add(new { name = value, title, expandable = n.TryGetProperty("expandable", out var e) && (e.ValueKind == JsonValueKind.True || (e.ValueKind == JsonValueKind.Number && e.GetInt32() == 1)), rootType = S("root_type"), accountType = S("account_type"), currency = S("account_currency") });
                }
            return Ok2(new { doctype, parent, nodes });
        });
    }

    [HttpGet("bom/{*name}")]
    public Task<IActionResult> Bom(string name, CancellationToken ct) => Run("Manufacturing", async site =>
    {
        name = ErpDocumentsController.Plain(name);
        // Multi-level: walk each level the first time it is opened. Depth is capped to keep one request bounded.
        var nodes = new List<object>();
        async Task Walk(string parent, int depth, string path)
        {
            if (depth > 6 || nodes.Count > 400) return;
            var m = await gw.BomExplosion(site, parent, ct);
            if (m.ValueKind != JsonValueKind.Array) return;
            foreach (var n in m.EnumerateArray())
            {
                string S(string k) => n.TryGetProperty(k, out var v) && v.ValueKind != JsonValueKind.Null ? v.ToString() : "";
                var item = S("item_code"); var sub = S("value");
                var hasBom = n.TryGetProperty("expandable", out var e) && (e.ValueKind == JsonValueKind.True || (e.ValueKind == JsonValueKind.Number && e.GetInt32() == 1));
                nodes.Add(new { parent = path, name = sub, item, title = S("title"), qty = S("qty"), uom = S("stock_uom"), rate = S("rate"), amount = S("amount"), level = depth, expandable = hasBom });
                if (hasBom && sub != "") await Walk(sub, depth + 1, sub);
            }
        }
        await Walk(name, 1, name);
        return Ok2(new { bom = name, nodes });
    });

    // ---------- stock reconciliation ----------
    [HttpGet("item-batches")]
    public Task<IActionResult> ItemBatches(string item, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(item) || item.Length > 140)
            return Task.FromResult(Bad("Choose an item.") as IActionResult);
        return Run("Inventory", async site =>
        {
            var rows = await gw.Aggregate(site, "Batch", ["name", "item", "expiry_date"],
                [["item", "=", item], ["disabled", "=", 0]], null, "name asc", 500, ct);
            return Ok2(rows.Select(r => new { batchNo = r.GetValueOrDefault("name"), expiryDate = r.GetValueOrDefault("expiry_date") }));
        });
    }

    [HttpGet("stock-batches")]
    public Task<IActionResult> StockBatches(string item, string warehouse, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(item) || item.Length > 140 || string.IsNullOrWhiteSpace(warehouse) || warehouse.Length > 140)
            return Task.FromResult(Bad("Choose an item and warehouse.") as IActionResult);
        return Run("Inventory", async site =>
        {
            if (string.IsNullOrWhiteSpace(site.ExternalCompany)) return Bad("Configure the ERPNext company first.");
            var wh = await gw.Aggregate(site, "Warehouse", ["name", "is_group"],
                [["name", "=", warehouse], ["company", "=", site.ExternalCompany]], null, null, 1, ct);
            if (wh.Count == 0 || wh[0].GetValueOrDefault("is_group") == "1")
                return Bad("Choose a leaf warehouse belonging to the configured company.");
            var query = "method/erpnext.stock.doctype.batch.batch.get_batch_qty?item_code=" + Uri.EscapeDataString(item)
                + "&warehouse=" + Uri.EscapeDataString(warehouse);
            var response = await gw.Send(site, HttpMethod.Get, query, null, ct);
            var batches = new List<object>();
            if (response.TryGetProperty("message", out var rows) && rows.ValueKind == JsonValueKind.Array)
                foreach (var row in rows.EnumerateArray())
                    if (row.ValueKind == JsonValueKind.Object && row.TryGetProperty("batch_no", out var batch))
                        batches.Add(new { batchNo = batch.ToString(), qty = row.TryGetProperty("qty", out var qty) ? qty.ToString() : "" });
            return Ok2(batches);
        });
    }

    [HttpGet("stock-snapshot")]
    public Task<IActionResult> StockSnapshot(string item, string warehouse, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(item) || item.Length > 140 ||
            string.IsNullOrWhiteSpace(warehouse) || warehouse.Length > 140)
            return Task.FromResult(Bad("Choose an item and warehouse.") as IActionResult);
        return Run("Inventory", async site =>
        {
            if (string.IsNullOrWhiteSpace(site.ExternalCompany)) return Bad("Configure an ERPNext company first.");
            var wh = await gw.Aggregate(site, "Warehouse", ["name", "is_group"],
                [["name", "=", warehouse], ["company", "=", site.ExternalCompany]], null, null, 1, ct);
            if (wh.Count == 0 || wh[0].GetValueOrDefault("is_group") == "1")
                return Bad("Choose a leaf warehouse belonging to the configured company.");
            var items = await gw.Aggregate(site, "Item", ["name"], [["name", "=", item]], null, null, 1, ct);
            if (items.Count == 0) return Bad("The item was not found.");
            var bins = await gw.Aggregate(site, "Bin", ["actual_qty", "valuation_rate"],
                [["item_code", "=", item], ["warehouse", "=", warehouse]], null, null, 1, ct);
            return Ok2(new { item, warehouse, found = bins.Count > 0,
                actualQty = bins.FirstOrDefault()?.GetValueOrDefault("actual_qty") ?? "0",
                valuationRate = bins.FirstOrDefault()?.GetValueOrDefault("valuation_rate") ?? "0" });
        });
    }

    // ---------- payment allocation ----------
    [HttpGet("outstanding")]
    public Task<IActionResult> Outstanding(string partyType, string party, string paymentType, CancellationToken ct)
    {
        if (partyType is not ("Customer" or "Supplier" or "Employee")) return Task.FromResult(Bad("Party type must be Customer or Supplier.") as IActionResult);
        if (paymentType is not ("Receive" or "Pay")) return Task.FromResult(Bad("Payment type must be Receive or Pay.") as IActionResult);
        if (string.IsNullOrWhiteSpace(party) || party.Length > 140) return Task.FromResult(Bad("Choose a party first.") as IActionResult);
        return Run("Accounting", async site =>
        {
            var m = await gw.OutstandingDocuments(site, partyType, party, paymentType, null, ct);
            var rows = new List<object>();
            if (m.ValueKind == JsonValueKind.Array)
                foreach (var n in m.EnumerateArray())
                {
                    string S(string k) => n.TryGetProperty(k, out var v) && v.ValueKind != JsonValueKind.Null ? v.ToString() : "";
                    rows.Add(new { type = S("voucher_type"), name = S("voucher_no"), date = S("posting_date"), dueDate = S("due_date"), total = Num(S("invoice_amount")), outstanding = Num(S("outstanding_amount")), currency = S("currency") });
                }
            return Ok2(new { party, rows });
        });
    }

    static double Num(string s) => double.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out var d) ? d : 0;

    // ---------- dashboards ----------
    [HttpGet("dashboard/{module}")]
    public Task<IActionResult> Dashboard(string module, CancellationToken ct)
    {
        if (module is not ("inventory" or "accounting" or "manufacturing" or "assets")) return Task.FromResult(NotFound(ApiResponse<object>.Fail("Unknown dashboard.")) as IActionResult);
        var area = module switch { "inventory" => "Inventory", "accounting" => "Accounting", "manufacturing" => "Manufacturing", _ => "FixedAssets" };
        return Run(area, async site =>
        {
            var errors = new List<string>();
            var d = new Dashboards(gw, site, errors, ct);
            object data = module switch { "inventory" => await d.Inventory(), "accounting" => await d.Accounting(), "manufacturing" => await d.Manufacturing(), _ => await d.Assets() };
            return Ok2(new { module, data, errors });
        });
    }

    sealed class Dashboards(ErpNextGateway gw, ErpSite site, List<string> errors, CancellationToken ct)
    {
        readonly string co = site.ExternalCompany;
        static string D(DateTime d) => d.ToString("yyyy-MM-dd");

        async Task<List<Dictionary<string, string>>> Q(string label, string doctype, string[] fields, object[][] filters, string? group = null, string? order = null, int limit = 500)
        {
            try { return await gw.Aggregate(site, doctype, fields, filters, group, order, limit, ct); }
            catch (ErpRejected e) { errors.Add($"{label}: {e.Message}"); return []; }
            catch (ErpUncertain e) { errors.Add($"{label}: {e.Message}"); return []; }
        }

        async Task<List<Row>> Rep(string key, Dictionary<string, object?> filters)
        {
            try
            {
                var def = ErpNextGateway.ReportDef(key)!; var m = await gw.RunReport(site, def, filters, ct); var list = new List<Row>();
                if (m.TryGetProperty("result", out var res) && res.ValueKind == JsonValueKind.Array) foreach (var x in res.EnumerateArray().Take(3000)) if (x.ValueKind == JsonValueKind.Object) list.Add(new Row(x));
                return list;
            }
            catch (ErpRejected e) { errors.Add($"{Lbl(key)}: {e.Message}"); return []; }
            catch (ErpUncertain e) { errors.Add($"{Lbl(key)}: {e.Message}"); return []; }
        }
        static string Lbl(string key) => ErpNextGateway.ReportDef(key)?.Label ?? key;
        readonly record struct Row(JsonElement E)
        {
            public string Str(string k) => E.TryGetProperty(k, out var v) && v.ValueKind != JsonValueKind.Null ? v.ToString() : "";
            public double Num(string k) => E.TryGetProperty(k, out var v) ? v.ValueKind == JsonValueKind.Number ? v.GetDouble() : double.TryParse(v.ToString(), NumberStyles.Any, CultureInfo.InvariantCulture, out var d) ? d : 0 : 0;
        }

        static double N(Dictionary<string, string> r, string k) => r.TryGetValue(k, out var v) ? Num(v) : 0;

        public async Task<object> Inventory()
        {
            var wh = await Q("Warehouses", "Warehouse", ["name", "is_group"], [["company", "=", co], ["disabled", "=", 0]], null, null, 500);
            var whNames = wh.Where(w => w["is_group"] != "1").Select(w => w["name"]).ToArray();
            var items = await Q("Items", "Item", ["count(name) as n"], [["disabled", "=", 0], ["is_stock_item", "=", 1]]);
            var all = await Q("All items", "Item", ["count(name) as n"], [["disabled", "=", 0]]);
            var bins = whNames.Length == 0 ? [] : await Q("Stock", "Bin", ["warehouse", "sum(actual_qty) as qty", "sum(stock_value) as value", "sum(reserved_qty) as reserved", "sum(projected_qty) as projected", "count(name) as n_bins"], [["warehouse", "in", whNames]], "warehouse", "value desc", 200);
            var perItem = whNames.Length == 0 ? [] : await Q("Item stock", "Bin", ["item_code", "sum(actual_qty) as qty", "sum(reserved_qty) as reserved", "sum(projected_qty) as projected"], [["warehouse", "in", whNames]], "item_code", null, 2000);
            var shortage = await Rep("item-shortage", new() { ["company"] = co });
            var since = D(DateTime.Today.AddDays(-90));
            var moves = await Q("Movements", "Stock Ledger Entry", ["voucher_type", "count(name) as n", "sum(abs(actual_qty)) as qty"], [["company", "=", co], ["posting_date", ">=", since], ["is_cancelled", "=", 0]], "voucher_type", "n desc", 20);
            var outflow = await Q("Fast movers", "Stock Ledger Entry", ["item_code", "sum(abs(actual_qty)) as qty", "count(name) as n"], [["company", "=", co], ["posting_date", ">=", since], ["is_cancelled", "=", 0], ["actual_qty", "<", 0]], "item_code", "qty desc", 200);
            var outSet = outflow.Select(o => o["item_code"]).ToHashSet();
            var lowAll = shortage.GroupBy(r => r.Str("item_code")).Select(g => new { item = g.Key, qty = g.Sum(x => x.Num("projected_qty")) }).Where(x => x.item != "" && x.qty < 0).OrderBy(x => x.qty).ToList();
            var low = lowAll.Take(20).ToList(); var lowByReorder = lowAll.Count;
            var out0 = perItem.Where(r => N(r, "qty") <= 0).Select(r => new { item = r["item_code"], qty = N(r, "qty") }).Take(20).ToList();
            var slow = perItem.Where(r => N(r, "qty") > 0 && !outSet.Contains(r["item_code"])).OrderByDescending(r => N(r, "qty")).Take(10).Select(r => new { item = r["item_code"], qty = N(r, "qty") }).ToList();
            return new
            {
                totalItems = all.FirstOrDefault() is { } a ? (long)N(a, "n") : 0, stockItems = items.FirstOrDefault() is { } s ? (long)N(s, "n") : 0,
                stockValue = bins.Sum(b => N(b, "value")), reservedQty = bins.Sum(b => N(b, "reserved")), warehouses = whNames.Length,
                byWarehouse = bins.Select(b => new { warehouse = b["warehouse"], qty = N(b, "qty"), value = N(b, "value"), reserved = N(b, "reserved") }),
                lowStockCount = lowByReorder, lowStock = low, outOfStockCount = perItem.Count(r => N(r, "qty") <= 0), outOfStock = out0,
                movements = moves.Select(m => new { type = m["voucher_type"], entries = (long)N(m, "n"), qty = N(m, "qty") }),
                fastMoving = outflow.Take(10).Select(o => new { item = o["item_code"], qty = N(o, "qty"), moves = (long)N(o, "n") }), slowMoving = slow,
            };
        }

        public async Task<object> Accounting()
        {
            var today = DateTime.Today;
            var ar = await Q("Receivables", "Sales Invoice", ["sum(outstanding_amount) as v", "count(name) as n"], [["company", "=", co], ["docstatus", "=", 1], ["outstanding_amount", ">", 0]]);
            var ap = await Q("Payables", "Purchase Invoice", ["sum(outstanding_amount) as v", "count(name) as n"], [["company", "=", co], ["docstatus", "=", 1], ["outstanding_amount", ">", 0]]);
            var from = D(new DateTime(today.Year, today.Month, 1).AddMonths(-11));
            var sales = await Q("Sales trend", "Sales Invoice", ["posting_date", "base_grand_total"], [["company", "=", co], ["docstatus", "=", 1], ["posting_date", ">=", from]], null, "posting_date asc", 3000);
            var purch = await Q("Purchase trend", "Purchase Invoice", ["posting_date", "base_grand_total"], [["company", "=", co], ["docstatus", "=", 1], ["posting_date", ">=", from]], null, "posting_date asc", 3000);
            var pays = await Q("Payments", "Payment Entry", ["payment_type", "sum(base_paid_amount) as v", "count(name) as n"], [["company", "=", co], ["docstatus", "=", 1], ["posting_date", ">=", from]], "payment_type");
            var je = await Q("Journals", "Journal Entry", ["count(name) as n"], [["company", "=", co], ["docstatus", "=", 1], ["posting_date", ">=", from]]);
            var draftJe = await Q("Draft journals", "Journal Entry", ["count(name) as n"], [["company", "=", co], ["docstatus", "=", 0]]);
            var overdue = await Q("Overdue", "Sales Invoice", ["sum(outstanding_amount) as v", "count(name) as n"], [["company", "=", co], ["docstatus", "=", 1], ["outstanding_amount", ">", 0], ["due_date", "<", D(today)]]);
            var banks = await Q("Bank accounts", "Account", ["name", "account_currency"], [["company", "=", co], ["account_type", "in", new[] { "Bank", "Cash" }], ["is_group", "=", 0]], null, null, 20);
            List<object> Bucket(List<Dictionary<string, string>> rows, string key)
            {
                var m = rows.GroupBy(r => r["posting_date"][..7]).ToDictionary(g => g.Key, g => g.Sum(x => N(x, key)));
                return Enumerable.Range(0, 12).Select(i => new DateTime(today.Year, today.Month, 1).AddMonths(i - 11).ToString("yyyy-MM")).Select(k => (object)new { month = k, value = m.GetValueOrDefault(k) }).ToList();
            }
            return new
            {
                receivable = ar.FirstOrDefault() is { } a ? N(a, "v") : 0, receivableCount = ar.FirstOrDefault() is { } a2 ? (long)N(a2, "n") : 0,
                payable = ap.FirstOrDefault() is { } p ? N(p, "v") : 0, payableCount = ap.FirstOrDefault() is { } p2 ? (long)N(p2, "n") : 0,
                overdue = overdue.FirstOrDefault() is { } o ? N(o, "v") : 0, overdueCount = overdue.FirstOrDefault() is { } o2 ? (long)N(o2, "n") : 0,
                salesTrend = Bucket(sales, "base_grand_total"), purchaseTrend = Bucket(purch, "base_grand_total"),
                payments = pays.Select(x => new { type = x["payment_type"], amount = N(x, "v"), count = (long)N(x, "n") }),
                journals = je.FirstOrDefault() is { } j ? (long)N(j, "n") : 0, draftJournals = draftJe.FirstOrDefault() is { } dj ? (long)N(dj, "n") : 0,
                cashAndBankAccounts = banks.Select(b => new { account = b["name"], currency = b["account_currency"] }),
            };
        }

        public async Task<object> Manufacturing()
        {
            var today = DateTime.Today;
            var byStatus = await Q("Work orders", "Work Order", ["status", "count(name) as n", "sum(qty) as planned", "sum(produced_qty) as produced"], [["company", "=", co], ["docstatus", "<", 2]], "status");
            var pending = await Q("Pending work orders", "Work Order", ["name", "production_item", "qty", "produced_qty", "status", "planned_start_date", "expected_delivery_date"], [["company", "=", co], ["docstatus", "=", 1], ["status", "in", new[] { "Not Started", "In Process" }]], null, "planned_start_date asc", 15);
            var overdueWo = await Q("Late work orders", "Work Order", ["count(name) as n"], [["company", "=", co], ["docstatus", "=", 1], ["status", "in", new[] { "Not Started", "In Process" }], ["expected_delivery_date", "<", D(today)]]);
            var cards = await Q("Job cards", "Job Card", ["status", "count(name) as n"], [["company", "=", co], ["docstatus", "<", 2]], "status");
            var load = await Q("Workstation load", "Job Card", ["workstation", "count(name) as cards", "sum(for_quantity) as qty", "sum(total_time_in_mins) as mins"], [["company", "=", co], ["docstatus", "<", 2], ["status", "in", new[] { "Open", "Work In Progress" }]], "workstation", "cards desc", 15);
            var month = D(today.AddMonths(-6));
            var cost = await Q("Production cost", "Work Order", ["name", "production_item", "qty", "produced_qty", "total_operating_cost", "additional_operating_cost", "planned_operating_cost", "actual_operating_cost"], [["company", "=", co], ["docstatus", "=", 1], ["status", "=", "Completed"], ["modified", ">=", month]], null, "modified desc", 50);
            var scrap = await Q("Scrap", "Work Order", ["sum(process_loss_qty) as loss", "sum(produced_qty) as produced"], [["company", "=", co], ["docstatus", "=", 1]]);
            var plan = await Rep("production-planning", new() { ["company"] = co, ["based_on"] = "Work Order" });
            var shortages = plan.GroupBy(r => r.Str("item_code")).Select(g => new { item = g.Key, required = g.Sum(x => x.Num("required_qty")), allotted = g.Sum(x => x.Num("allotted_qty")) }).Where(x => x.item != "" && x.required > x.allotted).OrderByDescending(x => x.required - x.allotted).Take(10).ToList();
            var boms = await Q("BOMs", "BOM", ["count(name) as n"], [["company", "=", co], ["docstatus", "=", 1], ["is_active", "=", 1]]);
            var plans = await Q("Production plans", "Production Plan", ["status", "count(name) as n"], [["company", "=", co], ["docstatus", "<", 2]], "status");
            var planned = byStatus.Sum(x => N(x, "planned")); var produced = byStatus.Sum(x => N(x, "produced"));
            var loss = scrap.FirstOrDefault() is { } s ? N(s, "loss") : 0; var prodTotal = scrap.FirstOrDefault() is { } s2 ? N(s2, "produced") : 0;
            return new
            {
                workOrders = byStatus.Select(x => new { status = x["status"], count = (long)N(x, "n"), planned = N(x, "planned"), produced = N(x, "produced") }),
                plannedQty = planned, producedQty = produced, progressPct = planned > 0 ? Math.Round(produced / planned * 100, 1) : 0,
                pending = pending.Select(w => new { name = w["name"], item = w["production_item"], qty = N(w, "qty"), produced = N(w, "produced_qty"), status = w["status"], start = w["planned_start_date"], due = w["expected_delivery_date"] }),
                lateCount = overdueWo.FirstOrDefault() is { } l ? (long)N(l, "n") : 0,
                jobCards = cards.Select(x => new { status = x["status"], count = (long)N(x, "n") }),
                workstations = load.Where(x => x["workstation"] != "").Select(x => new { workstation = x["workstation"], cards = (long)N(x, "cards"), qty = N(x, "qty"), minutes = N(x, "mins") }),
                costVariance = cost.Select(c => new { name = c["name"], item = c["production_item"], planned = N(c, "planned_operating_cost"), actual = N(c, "actual_operating_cost"), variance = N(c, "actual_operating_cost") - N(c, "planned_operating_cost") }),
                scrapQty = loss, scrapPct = prodTotal + loss > 0 ? Math.Round(loss / (prodTotal + loss) * 100, 2) : 0,
                shortages = shortages.Select(x => new { item = x.item, required = x.required, transferred = x.allotted, missing = x.required - x.allotted }),
                activeBoms = boms.FirstOrDefault() is { } b ? (long)N(b, "n") : 0, plans = plans.Select(x => new { status = x["status"], count = (long)N(x, "n") }),
            };
        }

        public async Task<object> Assets()
        {
            var today = DateTime.Today;
            var tot = await Q("Assets", "Asset", ["sum(gross_purchase_amount) as gross", "sum(value_after_depreciation) as nbv", "count(name) as n"], [["company", "=", co], ["docstatus", "=", 1]]);
            var byStatus = await Q("Asset status", "Asset", ["status", "count(name) as n", "sum(gross_purchase_amount) as gross", "sum(value_after_depreciation) as nbv"], [["company", "=", co], ["docstatus", "=", 1]], "status");
            var byCat = await Q("Asset category", "Asset", ["asset_category", "count(name) as n", "sum(gross_purchase_amount) as gross", "sum(value_after_depreciation) as nbv"], [["company", "=", co], ["docstatus", "=", 1]], "asset_category", "gross desc", 20);
            var dueMaint = await Q("Maintenance due", "Asset Maintenance Log", ["name", "asset_name", "item_code", "due_date", "maintenance_status"], [["maintenance_status", "in", new[] { "Planned", "Overdue" }], ["due_date", "<=", D(today.AddDays(30))]], null, "due_date asc", 20);
            var repairs = await Q("Repairs", "Asset Repair", ["count(name) as n", "sum(repair_cost) as cost"], [["company", "=", co], ["docstatus", "=", 1]]);
            var dep = await Q("Pending assets", "Asset", ["count(name) as n"], [["company", "=", co], ["docstatus", "=", 0]]);
            var recent = await Q("Recent assets", "Asset", ["name", "asset_name", "asset_category", "purchase_date", "gross_purchase_amount", "value_after_depreciation", "status"], [["company", "=", co], ["docstatus", "=", 1]], null, "modified desc", 10);
            var gross = tot.FirstOrDefault() is { } t ? N(t, "gross") : 0; var nbv = tot.FirstOrDefault() is { } t2 ? N(t2, "nbv") : 0;
            return new
            {
                assets = tot.FirstOrDefault() is { } t3 ? (long)N(t3, "n") : 0, grossValue = gross, netBookValue = nbv, accumulatedDepreciation = Math.Max(0, gross - nbv),
                byStatus = byStatus.Select(x => new { status = x["status"], count = (long)N(x, "n"), gross = N(x, "gross"), nbv = N(x, "nbv") }),
                byCategory = byCat.Select(x => new { category = x["asset_category"], count = (long)N(x, "n"), gross = N(x, "gross"), nbv = N(x, "nbv") }),
                maintenanceDue = dueMaint.Select(x => new { name = x["name"], asset = x["asset_name"], due = x["due_date"], status = x["maintenance_status"] }),
                repairCount = repairs.FirstOrDefault() is { } r ? (long)N(r, "n") : 0, repairCost = repairs.FirstOrDefault() is { } r2 ? N(r2, "cost") : 0,
                pendingDepreciation = dep.FirstOrDefault() is { } d ? (long)N(d, "n") : 0,
                recent = recent.Select(x => new { name = x["name"], title = x["asset_name"], category = x["asset_category"], date = x["purchase_date"], gross = N(x, "gross_purchase_amount"), nbv = N(x, "value_after_depreciation"), status = x["status"] }),
            };
        }
    }
}
