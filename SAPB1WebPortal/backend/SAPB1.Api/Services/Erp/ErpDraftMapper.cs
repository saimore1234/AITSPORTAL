using System.Text.Json;

namespace SAPB1.Api.Services.Erp;

public sealed record DraftTarget(string Doctype, string PartyField, string PartyDoctype, string Module, bool IsReturn = false);

/// <summary>
/// Pure mapping from a portal draft (SAP-shaped JSON saved by the Create screens) to an ERPNext document body.
/// Unknown keys are harmless: <see cref="ErpPayload"/> later keeps only fields the connected ERPNext marks editable.
/// Row links (sales_order + so_detail, delivery_note + dn_detail, …) are filled from the already-synced source document,
/// so ERPNext itself tracks delivered / billed / received quantities for partial flows.
/// </summary>
public static class ErpDraftMapper
{
    public static DraftTarget? Target(string area, string kind) => (area, kind) switch
    {
        ("sales", "quotations") => new("Quotation", "party_name", "Customer", "Sales"),
        ("sales", "orders") => new("Sales Order", "customer", "Customer", "Sales"),
        ("sales", "deliveries") => new("Delivery Note", "customer", "Customer", "Sales"),
        ("sales", "invoices") => new("Sales Invoice", "customer", "Customer", "Sales"),
        ("sales", "credit-memos") => new("Sales Invoice", "customer", "Customer", "Sales", true),
        ("purchase", "requests") => new("Material Request", "", "Supplier", "Purchasing"),
        ("purchase", "quotations") => new("Supplier Quotation", "supplier", "Supplier", "Purchasing"),
        ("purchase", "orders") => new("Purchase Order", "supplier", "Supplier", "Purchasing"),
        ("purchase", "grpo") => new("Purchase Receipt", "supplier", "Supplier", "Purchasing"),
        ("purchase", "invoices") => new("Purchase Invoice", "supplier", "Supplier", "Purchasing"),
        ("purchase", "credit-memos") => new("Purchase Invoice", "supplier", "Supplier", "Purchasing", true),
        _ => null
    };

    /// <summary>(row link field, row detail field, header link field or "") for a target built from a source document.</summary>
    static (string Row, string Detail, string Header)? Link(string area, string kind, string sourceKind) => (area, kind, sourceKind) switch
    {
        ("sales", "orders", "quotations") => ("prevdoc_docname", "quotation_item", ""),
        ("sales", "deliveries", "orders") => ("against_sales_order", "so_detail", ""),
        ("sales", "invoices", "orders") => ("sales_order", "so_detail", ""),
        ("sales", "invoices", "deliveries") => ("delivery_note", "dn_detail", ""),
        ("sales", "credit-memos", "invoices") => ("", "sales_invoice_item", "return_against"),
        ("purchase", "quotations", "requests") => ("material_request", "material_request_item", ""),
        ("purchase", "orders", "requests") => ("material_request", "material_request_item", ""),
        ("purchase", "orders", "quotations") => ("supplier_quotation", "supplier_quotation_item", ""),
        ("purchase", "grpo", "orders") => ("purchase_order", "purchase_order_item", ""),
        ("purchase", "invoices", "orders") => ("purchase_order", "po_detail", ""),
        ("purchase", "invoices", "grpo") => ("purchase_receipt", "pr_detail", ""),
        ("purchase", "credit-memos", "invoices") => ("", "purchase_invoice_item", "return_against"),
        _ => null
    };

    static string? S(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var p) && (p.ValueKind is JsonValueKind.String or JsonValueKind.Number) ? p.ToString() : null;
    static decimal D(JsonElement e, string n) => e.TryGetProperty(n, out var p) && p.ValueKind == JsonValueKind.Number && p.TryGetDecimal(out var v) ? v : 0;
    static bool Has(JsonElement e, string n) => e.TryGetProperty(n, out var p) && p.ValueKind == JsonValueKind.Number;

    /// <param name="source">The already-synced ERPNext source document (full JSON) and its portal kind, when the draft was made from one.</param>
    public static Dictionary<string, object?> Map(string area, string kind, JsonElement draft, string partyName,
        (string Kind, string Name, JsonElement Doc)? source, List<string> warnings)
    {
        var t = Target(area, kind) ?? throw new ArgumentException("Unsupported document.");
        var docDate = S(draft, "docDate") ?? DateTime.UtcNow.ToString("yyyy-MM-dd");
        var due = S(draft, "dueDate");
        var h = new Dictionary<string, object?>();
        var sales = area == "sales";

        if (t.PartyField != "") h[t.PartyField] = partyName;
        if (t.Doctype == "Quotation") h["quotation_to"] = "Customer";
        if (t.Doctype == "Material Request") { h["material_request_type"] = "Purchase"; }
        h[t.Doctype is "Quotation" or "Material Request" or "Supplier Quotation" or "Purchase Order" or "Sales Order" ? "transaction_date" : "posting_date"] = docDate;
        if (t.Doctype is "Quotation" or "Supplier Quotation") h["valid_till"] = due;
        if (t.Doctype is "Sales Order") h["delivery_date"] = due ?? docDate;
        if (t.Doctype is "Purchase Order" or "Material Request") h["schedule_date"] = due ?? docDate;
        if (t.Doctype is "Sales Invoice" or "Purchase Invoice") h["due_date"] = due ?? docDate;
        if (S(draft, "docCurrency") is { } cur) h["currency"] = cur;
        if (S(draft, "partnerReference") is { } pr)
        {
            if (t.Doctype is "Sales Order" or "Delivery Note" or "Sales Invoice") h["po_no"] = pr;
            if (t.Doctype == "Purchase Invoice") { h["bill_no"] = pr; h["bill_date"] = docDate; }
            if (t.Doctype == "Purchase Receipt") h["supplier_delivery_note"] = pr;
        }
        if (S(draft, "remarks") is { } rem) h["remarks"] = rem;
        if (S(draft, "project") is { } pj && t.Doctype is not "Quotation" and not "Material Request") h["project"] = pj;
        if (Has(draft, "discountPercent") && D(draft, "discountPercent") > 0) h["additional_discount_percentage"] = D(draft, "discountPercent");
        if (t.IsReturn) h["is_return"] = 1;

        var link = source is { } s ? Link(area, kind, s.Kind) : null;
        if (source != null && link == null) warnings.Add($"No ERPNext link is defined between {source.Value.Kind} and {kind}; the source reference was not set.");
        if (link is { Header: not "" } lh && source != null) h[lh.Header] = source.Value.Name;

        var used = new HashSet<string>();
        var rows = new List<Dictionary<string, object?>>();
        foreach (var line in draft.GetProperty("lines").EnumerateArray())
        {
            var code = S(line, "itemCode") ?? "";
            var qty = D(line, "quantity");
            var r = new Dictionary<string, object?> { ["item_code"] = code, ["qty"] = t.IsReturn ? -Math.Abs(qty) : qty };
            if (Has(line, "unitPrice") && t.Doctype != "Material Request") r["rate"] = D(line, "unitPrice");
            if (Has(line, "discountPercent") && D(line, "discountPercent") > 0) r["discount_percentage"] = D(line, "discountPercent");
            if (S(line, "warehouseCode") is { } wh) r["warehouse"] = wh;
            var ship = S(line, "shipDate") ?? due ?? docDate;
            if (t.Doctype is "Sales Order") r["delivery_date"] = ship;
            if (t.Doctype is "Purchase Order" or "Material Request") r["schedule_date"] = ship;
            if (link is { } l && source is { } src && src.Doc.TryGetProperty("items", out var srcRows) && srcRows.ValueKind == JsonValueKind.Array)
            {
                var match = srcRows.EnumerateArray().FirstOrDefault(x => S(x, "item_code") == code && !used.Contains(S(x, "name") ?? ""));
                if (match.ValueKind == JsonValueKind.Object)
                {
                    var rowName = S(match, "name") ?? "";
                    used.Add(rowName);
                    if (l.Row != "") r[l.Row] = src.Name;
                    r[l.Detail] = rowName;
                }
                else warnings.Add($"{code}: no matching row in {src.Name}; quantity tracking for this line is not linked.");
            }
            rows.Add(r);
        }
        h["items"] = rows;
        return h;
    }
}
