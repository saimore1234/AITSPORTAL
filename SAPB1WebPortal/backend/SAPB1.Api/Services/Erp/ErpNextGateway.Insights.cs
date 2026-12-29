using System.Text.Json;

namespace SAPB1.Api.Services.Erp;

/// <summary>A report the portal may run through ERPNext's own report engine (read-only).</summary>
public sealed record ErpReportDef(string Key, string Module, string Label, string Report, string Group);

public sealed partial class ErpNextGateway
{
    /// <summary>Fixed catalogue of ERPNext reports. A caller can only run a report listed here.</summary>
    public static readonly IReadOnlyList<ErpReportDef> Reports =
    [
        new("stock-balance", "Inventory", "Stock Balance", "Stock Balance", "Stock"),
        new("stock-ledger", "Inventory", "Stock Ledger", "Stock Ledger", "Stock"),
        new("stock-ageing", "Inventory", "Stock Ageing", "Stock Ageing", "Stock"),
        new("stock-projected", "Inventory", "Stock Projected Qty", "Stock Projected Qty", "Stock"),
        new("item-shortage", "Inventory", "Item Shortage", "Item Shortage Report", "Stock"),
        new("general-ledger", "Accounting", "General Ledger", "General Ledger", "Ledgers"),
        new("trial-balance", "Accounting", "Trial Balance", "Trial Balance", "Statements"),
        new("profit-loss", "Accounting", "Profit and Loss", "Profit and Loss Statement", "Statements"),
        new("balance-sheet", "Accounting", "Balance Sheet", "Balance Sheet", "Statements"),
        new("cash-flow", "Accounting", "Cash Flow", "Cash Flow", "Statements"),
        new("receivable", "Accounting", "Accounts Receivable", "Accounts Receivable", "Receivables / Payables"),
        new("payable", "Accounting", "Accounts Payable", "Accounts Payable", "Receivables / Payables"),
        new("receivable-summary", "Accounting", "Receivable Summary", "Accounts Receivable Summary", "Receivables / Payables"),
        new("payable-summary", "Accounting", "Payable Summary", "Accounts Payable Summary", "Receivables / Payables"),
        new("bank-reconciliation", "Accounting", "Bank Reconciliation Statement", "Bank Reconciliation Statement", "Bank"),
        new("gst-sales", "Accounting", "GST Sales Register", "GST Sales Register", "GST"),
        new("gst-purchase", "Accounting", "GST Purchase Register", "GST Purchase Register", "GST"),
        new("work-order-summary", "Manufacturing", "Work Order Summary", "Work Order Summary", "Production"),
        new("job-card-summary", "Manufacturing", "Job Card Summary", "Job Card Summary", "Production"),
        new("production-planning", "Manufacturing", "Production Planning", "Production Planning Report", "Production"),
        new("bom-stock", "Manufacturing", "BOM Stock", "BOM Stock Report", "Costing"),
        new("bom-cost", "Manufacturing", "BOM Operations Time", "BOM Operations Time", "Costing"),
        new("production-analytics", "Manufacturing", "Production Analytics", "Production Analytics", "Production"),
        new("asset-register", "FixedAssets", "Asset Register", "Fixed Asset Register", "Assets"),
        new("asset-depreciation-ledger", "FixedAssets", "Depreciation Ledger", "Asset Depreciation Ledger", "Assets"),
        new("asset-depreciation-balances", "FixedAssets", "Depreciations and Balances", "Asset Depreciations and Balances", "Assets"),
        new("asset-maintenance", "FixedAssets", "Asset Maintenance", "Asset Maintenance", "Assets"),
    ];

    public static ErpReportDef? ReportDef(string key) => Reports.FirstOrDefault(r => r.Key == key);

    /// <summary>Runs one catalogued report through ERPNext's report runner. Nothing is created or changed in ERPNext.</summary>
    public async Task<JsonElement> RunReport(ErpSite site, ErpReportDef def, Dictionary<string, object?> filters, CancellationToken ct)
    {
        // Stock Balance and Stock Ledger use a MultiSelectList for item_code.
        // The portal accepts a single code in its text field. Preserve leading
        // zeroes and send the list expected by ERPNext's query builder.
        if (def.Key is "stock-balance" or "stock-ledger" &&
            filters.TryGetValue("item_code", out var item) && item is string code)
        {
            if (string.IsNullOrWhiteSpace(code)) filters.Remove("item_code");
            else filters["item_code"] = new[] { code.Trim() };
        }
        if (def.Key == "stock-ageing")
        {
            // The report script expects the ageing range supplied by its UI.
            if (!filters.TryGetValue("range", out var range) || string.IsNullOrWhiteSpace(range?.ToString()))
                filters["range"] = "30, 60, 90";
            if (!filters.TryGetValue("to_date", out var date) || string.IsNullOrWhiteSpace(date?.ToString()))
                filters["to_date"] = DateTime.Today.ToString("yyyy-MM-dd");
        }
        var path = $"method/frappe.desk.query_report.run?report_name={Uri.EscapeDataString(def.Report)}&filters={Json(filters)}&ignore_prepared_report=true";
        var r = await Send(site, HttpMethod.Get, path, null, ct);
        return r.TryGetProperty("message", out var m) ? m : r;
    }

    static readonly HashSet<string> TreeDocs = ["Account", "Cost Center", "Warehouse", "Item Group", "Location", "Territory", "Customer Group", "Supplier Group"];
    public static bool IsTree(string doctype) => TreeDocs.Contains(doctype);

    /// <summary>Children of one node of a hierarchical DocType (Chart of Accounts, Cost Centres, Warehouses …). ERPNext's own tree view method.</summary>
    public async Task<JsonElement> TreeChildren(ErpSite site, string doctype, string? parent, bool root, CancellationToken ct)
    {
        var path = $"method/frappe.desk.treeview.get_children?doctype={Dt(doctype)}&is_root={(root ? "true" : "false")}";
        if (!root && !string.IsNullOrEmpty(parent)) path += "&parent=" + Uri.EscapeDataString(parent);
        if (site.ExternalCompany != "" && doctype is "Account" or "Cost Center" or "Warehouse") path += "&company=" + Uri.EscapeDataString(site.ExternalCompany);
        var r = await Send(site, HttpMethod.Get, path, null, ct);
        return r.TryGetProperty("message", out var m) ? m : r;
    }

    /// <summary>ERPNext's exploded BOM (every level, with quantities and rates) for one BOM.</summary>
    public async Task<JsonElement> BomExplosion(ErpSite site, string bom, CancellationToken ct)
    {
        var r = await Send(site, HttpMethod.Get, $"method/erpnext.manufacturing.doctype.bom.bom.get_children?parent={Uri.EscapeDataString(bom)}&is_root=false", null, ct);
        return r.TryGetProperty("message", out var m) ? m : r;
    }

    /// <summary>Open invoices of one party, for payment allocation (ERPNext's own outstanding-documents method). Read only.</summary>
    public async Task<JsonElement> OutstandingDocuments(ErpSite site, string partyType, string party, string paymentType, string? company, CancellationToken ct)
    {
        var co = company ?? site.ExternalCompany;
        var acc = await Send(site, HttpMethod.Get, $"method/erpnext.accounts.party.get_party_account?party_type={Uri.EscapeDataString(partyType)}&party={Uri.EscapeDataString(party)}&company={Uri.EscapeDataString(co)}", null, ct);
        var partyAccount = acc.TryGetProperty("message", out var pa) && pa.ValueKind == JsonValueKind.String ? pa.GetString() : null;
        if (string.IsNullOrEmpty(partyAccount)) throw new ErpRejected("This party has no receivable/payable account for the company in ERPNext.", 400);
        var args = new Dictionary<string, object?>
        {
            ["posting_date"] = DateTime.Today.ToString("yyyy-MM-dd"), ["company"] = co,
            ["party_type"] = partyType, ["party"] = party, ["payment_type"] = paymentType,
            ["party_account"] = partyAccount, ["get_outstanding_invoices"] = true, ["get_orders_to_be_billed"] = false,
        };
        var r = await Send(site, HttpMethod.Get, $"method/erpnext.accounts.doctype.payment_entry.payment_entry.get_outstanding_reference_documents?args={Json(args)}", null, ct);
        return r.TryGetProperty("message", out var m) ? m : r;
    }

    /// <summary>A fixed (server-defined) aggregate query. Never built from user input.</summary>
    public async Task<List<Dictionary<string, string>>> Aggregate(ErpSite site, string doctype, string[] fields, object[][] filters, string? groupBy, string? orderBy, int limit, CancellationToken ct)
    {
        var path = $"resource/{Dt(doctype)}?fields={Json(fields)}&limit_page_length={limit}";
        if (filters.Length > 0) path += "&filters=" + Json(filters);
        if (!string.IsNullOrEmpty(groupBy)) path += "&group_by=" + Uri.EscapeDataString(groupBy);
        if (!string.IsNullOrEmpty(orderBy)) path += "&order_by=" + Uri.EscapeDataString(orderBy);
        var r = await Send(site, HttpMethod.Get, path, null, ct);
        var list = new List<Dictionary<string, string>>();
        if (r.TryGetProperty("data", out var d) && d.ValueKind == JsonValueKind.Array)
            foreach (var row in d.EnumerateArray())
            {
                var o = new Dictionary<string, string>();
                foreach (var p in row.EnumerateObject()) o[p.Name] = p.Value.ValueKind == JsonValueKind.Null ? "" : p.Value.ToString();
                list.Add(o);
            }
        return list;
    }
}
