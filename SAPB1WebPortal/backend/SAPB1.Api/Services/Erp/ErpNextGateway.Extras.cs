using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.AspNetCore.DataProtection;

namespace SAPB1.Api.Services.Erp;

public sealed partial class ErpNextGateway
{
    /// <summary>ERPNext's own document-mapping methods (the ones behind its Create ▼ menu). The source is read, nothing is saved:
    /// ERPNext returns an unsaved document that the portal shows for review.</summary>
    public sealed record MapRule(string Source, string Target, string Method, string Label, string ArgStyle = "source_name");

    public static readonly MapRule[] MapRules =
    [
        new("Lead", "Opportunity", "erpnext.crm.doctype.lead.lead.make_opportunity", "Opportunity"),
        new("Opportunity", "Quotation", "erpnext.crm.doctype.opportunity.opportunity.make_quotation", "Quotation"),
        new("Quotation", "Sales Order", "erpnext.selling.doctype.quotation.quotation.make_sales_order", "Sales Order"),
        new("Sales Order", "Delivery Note", "erpnext.selling.doctype.sales_order.sales_order.make_delivery_note", "Delivery Note"),
        new("Sales Order", "Sales Invoice", "erpnext.selling.doctype.sales_order.sales_order.make_sales_invoice", "Sales Invoice"),
        new("Delivery Note", "Sales Invoice", "erpnext.stock.doctype.delivery_note.delivery_note.make_sales_invoice", "Sales Invoice"),
        new("Delivery Note", "Delivery Note", "erpnext.stock.doctype.delivery_note.delivery_note.make_sales_return", "Sales Return"),
        new("Sales Invoice", "Sales Invoice", "erpnext.accounts.doctype.sales_invoice.sales_invoice.make_sales_return", "Credit Note"),
        new("Sales Invoice", "Payment Entry", "erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry", "Payment (Incoming)", "dt_dn"),
        new("Material Request", "Request for Quotation", "erpnext.stock.doctype.material_request.material_request.make_request_for_quotation", "Request for Quotation"),
        new("Material Request", "Supplier Quotation", "erpnext.stock.doctype.material_request.material_request.make_supplier_quotation", "Supplier Quotation"),
        new("Material Request", "Purchase Order", "erpnext.stock.doctype.material_request.material_request.make_purchase_order", "Purchase Order"),
        new("Request for Quotation", "Supplier Quotation", "erpnext.buying.doctype.request_for_quotation.request_for_quotation.make_supplier_quotation_from_rfq", "Supplier Quotation"),
        new("Supplier Quotation", "Purchase Order", "erpnext.buying.doctype.supplier_quotation.supplier_quotation.make_purchase_order", "Purchase Order"),
        new("Purchase Order", "Purchase Receipt", "erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_receipt", "Purchase Receipt"),
        new("Purchase Order", "Purchase Invoice", "erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_invoice", "Purchase Invoice"),
        new("Purchase Receipt", "Purchase Invoice", "erpnext.stock.doctype.purchase_receipt.purchase_receipt.make_purchase_invoice", "Purchase Invoice"),
        new("Purchase Receipt", "Purchase Receipt", "erpnext.stock.doctype.purchase_receipt.purchase_receipt.make_purchase_return", "Purchase Return"),
        new("Purchase Invoice", "Purchase Invoice", "erpnext.accounts.doctype.purchase_invoice.purchase_invoice.make_debit_note", "Debit Note"),
        new("Purchase Invoice", "Payment Entry", "erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry", "Payment (Outgoing)", "dt_dn"),
    ];

    public static IEnumerable<MapRule> RulesFrom(string source) => MapRules.Where(r => string.Equals(r.Source, source, StringComparison.OrdinalIgnoreCase));

    public async Task<JsonElement> MakeMapped(ErpSite site, MapRule rule, string sourceName, CancellationToken ct)
    {
        object body = rule.ArgStyle == "dt_dn" ? new { dt = rule.Source, dn = sourceName } : new { source_name = sourceName };
        var r = await Send(site, HttpMethod.Post, "method/" + rule.Method, body, ct);
        return r.GetProperty("message");
    }

    /// <summary>Parents (e.g. Delivery Notes) whose child rows (Delivery Note Item.against_sales_order) point at a document. Fixed, code-owned queries only.</summary>
    public async Task<List<string>> ParentsOfChild(ErpSite site, string parentDoctype, string childDoctype, string field, string value, CancellationToken ct)
    {
        var filters = Uri.EscapeDataString(JsonSerializer.Serialize(new[] { new[] { field, "=", value } }));
        var fields = Uri.EscapeDataString("[\"parent\"]");
        var r = await Send(site, HttpMethod.Get,
            $"resource/{Uri.EscapeDataString(childDoctype)}?parent={Uri.EscapeDataString(parentDoctype)}&fields={fields}&filters={filters}&limit_page_length=20", null, ct);
        return r.GetProperty("data").EnumerateArray().Select(x => P(x, "parent")).Where(x => x != "").Distinct().ToList();
    }

    /// <summary>ERPNext's own "Connections" counts (what its form dashboard shows).</summary>
    public async Task<JsonElement> OpenCount(ErpSite site, string doctype, string name, CancellationToken ct)
    {
        var r = await Send(site, HttpMethod.Get,
            $"method/frappe.desk.notifications.get_open_count?doctype={Uri.EscapeDataString(doctype)}&name={Uri.EscapeDataString(name)}", null, ct);
        return r.TryGetProperty("message", out var m) ? m : r;
    }

    /// <summary>ERPNext's own print format as a PDF (what its Download PDF button produces).</summary>
    public async Task<byte[]> Pdf(ErpSite site, string doctype, string name, CancellationToken ct)
    {
        try { return await PdfOnce(site, doctype, name, false, ct); }
        // A broken image in the company's letterhead makes ERPNext refuse the PDF; the same document prints fine without it.
        catch (ErpRejected e) when (e.Message.Contains("image", StringComparison.OrdinalIgnoreCase)) { return await PdfOnce(site, doctype, name, true, ct); }
    }

    private async Task<byte[]> PdfOnce(ErpSite site, string doctype, string name, bool noLetterhead, CancellationToken ct)
    {
        using var client = clients.CreateClient("PortalErpNext");
        var url = site.Origin + "/api/method/frappe.utils.print_format.download_pdf?doctype=" + Uri.EscapeDataString(doctype) + "&name=" + Uri.EscapeDataString(name) + "&no_letterhead=" + (noLetterhead ? "1" : "0");
        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        req.Headers.Authorization = new("token", keys.CreateProtector("Portal.ErpNext.v1", Company, site.Origin, site.LoginName).Unprotect(site.ProtectedToken));
        HttpResponseMessage res;
        try { res = await client.SendAsync(req, ct); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { throw new ErpUncertain("ERPNext did not answer in time."); }
        catch (HttpRequestException) { throw new ErpUncertain("ERPNext could not be reached."); }
        using (res)
        {
            if (!res.IsSuccessStatusCode) throw new ErpRejected(Explain(await res.Content.ReadAsStringAsync(ct), (int)res.StatusCode), (int)res.StatusCode);
            if (res.Content.Headers.ContentType?.MediaType != "application/pdf") throw new ErpRejected("ERPNext did not return a PDF for this document.", 422);
            return await res.Content.ReadAsByteArrayAsync(ct);
        }
    }

    /// <summary>Finds an ERPNext party by exact name (the portal code), then by display name.</summary>
    public async Task<string?> FindParty(ErpSite site, string doctype, string code, string? displayName, CancellationToken ct)
    {
        var meta = await Meta(site, doctype, ct);
        var nameField = doctype == "Supplier" ? "supplier_name" : "customer_name";
        var byCode = await List(site, meta, ["name"], [["name", "=", code]], null, null, null, 0, 1, ct);
        if (byCode.Rows.Count > 0) return byCode.Rows[0]["name"];
        if (string.IsNullOrWhiteSpace(displayName)) return null;
        var byName = await List(site, meta, ["name"], [[nameField, "=", displayName]], null, null, null, 0, 2, ct);
        if (byName.Rows.Count > 1) throw new ErpRejected($"Multiple ERPNext {doctype} records match '{displayName}'. Resolve the duplicate names before sending.", 409);
        return byName.Rows.Count == 1 ? byName.Rows[0]["name"] : null;
    }

    public async Task<HashSet<string>> ExistingItems(ErpSite site, IEnumerable<string> codes, CancellationToken ct)
    {
        var found = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var batch in codes.Where(c => !string.IsNullOrWhiteSpace(c)).Distinct(StringComparer.OrdinalIgnoreCase).Chunk(100))
        {
            // Frappe's "in" operand must be a JSON array. A comma-separated string is ambiguous.
            var filters = new object[] { new object[] { "name", "in", batch } };
            var path = $"resource/{Dt("Item")}?fields={Json(new[] { "name" })}&filters={Json(filters)}&limit_page_length=100";
            var result = await Send(site, HttpMethod.Get, path, null, ct);
            if (result.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Array)
                foreach (var row in data.EnumerateArray())
                    if (row.TryGetProperty("name", out var name) && name.GetString() is { } value) found.Add(value);
        }
        return found;
    }
}
