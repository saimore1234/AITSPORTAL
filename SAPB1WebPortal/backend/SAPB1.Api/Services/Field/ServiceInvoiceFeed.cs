using Dapper;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Sales;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Services.Field;

/// <summary>
/// Shows the invoices raised automatically from closed service calls in the normal Sales &gt; A/R Invoices list and detail, in the same shape as a SAP invoice.
/// Only simulated (Test) invoices and invoices held because SAP posting is off are shown here; once an invoice exists in SAP it comes from SAP like any other.
/// A service invoice has a NEGATIVE DocEntry (minus the service call id), so it can never be mistaken for a SAP document. Read-only: nothing here writes anywhere.
/// </summary>
public sealed class ServiceInvoiceFeed(ServiceDelivery delivery, ICompanyContext company, ILogger<ServiceInvoiceFeed> log)
{
    const string Where = "b.Company=@co AND b.SapDocEntry IS NULL AND (b.InvoiceRef LIKE 'TEST-%' OR b.Status='InvoicePending')";

    static string Label(string? invoiceRef, int visitId) => invoiceRef ?? $"PENDING-{visitId:D6}";

    public List<ArInvoiceDto> List(SalesDocumentQuery q)
    {
        var rows = new List<ArInvoiceDto>();
        if (q.Page > 1 || !string.IsNullOrWhiteSpace(q.SalesEmployee) || !string.IsNullOrWhiteSpace(q.Warehouse)) return rows;
        try
        {
            if (string.IsNullOrWhiteSpace(company.CompanyCode)) return rows;
            using var db = delivery.Connect();
            var found = db.Query(@"SELECT b.VisitId,b.InvoiceRef,b.Total,b.AmountReceived,b.PaymentStatus,b.Currency,ISNULL(b.InvoiceDate,CAST(b.CalculatedAt AS date)) InvoiceDate,v.Customer,v.Number,c.SapCardCode
                FROM dbo.SvcBilling b JOIN dbo.SvcVisits v ON v.Company=b.Company AND v.Id=b.VisitId LEFT JOIN dbo.SvcCustomers c ON c.Company=v.Company AND c.Name=v.Customer
                WHERE " + Where + " ORDER BY b.VisitId DESC", new { co = company.CompanyCode });
            foreach (var r in found)
            {
                string label = Label((string?)r.InvoiceRef, (int)r.VisitId), name = (string)r.Customer, number = (string)r.Number; string? card = (string?)r.SapCardCode;
                decimal total = r.Total, paid = r.AmountReceived; var open = (string)r.PaymentStatus != "Paid"; DateTime date = r.InvoiceDate;
                if (!string.IsNullOrWhiteSpace(q.Status) && !string.Equals(q.Status, open ? "Open" : "Closed", StringComparison.OrdinalIgnoreCase)) continue;
                if (!string.IsNullOrWhiteSpace(q.Customer) && !string.Equals(q.Customer, card, StringComparison.OrdinalIgnoreCase)) continue;
                if (q.DateFrom != null && date < q.DateFrom.Value.Date) continue;
                if (q.DateTo != null && date > q.DateTo.Value.Date) continue;
                var s = q.Search?.Trim();
                if (!string.IsNullOrEmpty(s) && !new[] { label, name, number, card ?? "" }.Any(x => x.Contains(s, StringComparison.OrdinalIgnoreCase))) continue;
                rows.Add(new ArInvoiceDto { DocEntry = -(int)r.VisitId, DocNum = (int)r.VisitId, DocLabel = label, CustomerCode = card ?? "", CustomerName = name, PostingDate = date, DueDate = date.AddDays(7), SalesEmployee = "Service",
                    Status = open ? "Open" : "Closed", Total = total, Paid = paid, Balance = Math.Max(0, total - paid), Currency = (string?)r.Currency, ServiceCallId = (int)r.VisitId, ServiceCallNumber = number });
            }
        }
        catch (Exception e) { log.LogWarning(e, "Service invoices could not be added to the A/R invoice list"); rows.Clear(); }
        return rows;
    }

    public ArInvoiceDetailDto? Detail(int docEntry)
    {
        if (docEntry >= 0 || string.IsNullOrWhiteSpace(company.CompanyCode)) return null;
        var visit = -docEntry;
        try
        {
            using var db = delivery.Connect();
            var r = db.QueryFirstOrDefault(@"SELECT b.VisitId,b.InvoiceRef,b.Subtotal,b.Discount,b.Tax,b.Total,b.AmountReceived,b.PaymentStatus,b.Currency,ISNULL(b.InvoiceDate,CAST(b.CalculatedAt AS date)) InvoiceDate,v.Customer,v.Number,c.SapCardCode,c.Terms
                FROM dbo.SvcBilling b JOIN dbo.SvcVisits v ON v.Company=b.Company AND v.Id=b.VisitId LEFT JOIN dbo.SvcCustomers c ON c.Company=v.Company AND c.Name=v.Customer
                WHERE " + Where + " AND b.VisitId=@visit", new { co = company.CompanyCode, visit });
            if (r == null) return null;
            decimal total = r.Total, paid = r.AmountReceived; DateTime date = r.InvoiceDate; var status = (string)r.PaymentStatus;
            var d = new ArInvoiceDetailDto
            {
                DocEntry = docEntry, DocNum = visit, DocLabel = Label((string?)r.InvoiceRef, visit), CustomerCode = (string?)r.SapCardCode ?? "", CustomerName = (string)r.Customer, PostingDate = date, DueDate = date.AddDays(7), DocumentDate = date,
                SalesEmployee = "Service", Status = status == "Paid" ? "Closed" : "Open", Remarks = $"Service call {(string)r.Number}", Currency = (string?)r.Currency, CustomerReference = (string)r.Number,
                Subtotal = r.Subtotal, Discount = r.Discount, Tax = r.Tax, GrandTotal = total, Paid = paid, Balance = Math.Max(0, total - paid), PaymentTerms = (string?)r.Terms,
                PaymentStatus = status == "Paid" ? "Paid" : paid > 0 ? "Partially paid" : "Unpaid", ServiceCallId = visit, ServiceCallNumber = (string)r.Number,
                IsSimulated = ((string?)r.InvoiceRef)?.StartsWith("TEST-") == true
            };
            var n = 0;
            foreach (var l in db.Query(@"SELECT ItemCode,Description,Quantity,UnitPrice,TaxPercent,Amount,TaxAmount FROM dbo.SvcBillingLines WHERE Company=@co AND VisitId=@visit AND Covered=0 AND Quantity>0 ORDER BY Id", new { co = company.CompanyCode, visit }))
                d.Lines.Add(new SalesDocumentLineDto { LineNum = n++, ItemCode = (string?)l.ItemCode ?? "", ItemName = (string)l.Description, Quantity = (double)(decimal)l.Quantity, Price = l.UnitPrice, TaxCode = l.TaxPercent == null ? null : $"{(decimal)l.TaxPercent:0.##}%",
                    LineTotal = l.Amount, TaxAmount = l.TaxAmount });
            return d;
        }
        catch (Exception e) { log.LogWarning(e, "Service invoice {Visit} could not be read", visit); return null; }
    }
}
