using System.Data;
using System.Text.Json;
using System.Text.RegularExpressions;
using Dapper;
using SAPB1.Api.Services.SapWrites;

namespace SAPB1.Api.Services.Field;

/// <summary>AMC / warranty coverage, shared by spare-part recording and billing so both always agree.</summary>
public static class ServiceCoverage
{
    public static bool Listed(string? list, string code, string description) =>
        !string.IsNullOrWhiteSpace(list) && Regex.Split(list, @"[,;\r\n]+").Select(s => s.Trim()).Where(s => s.Length > 0)
            .Any(s => s.Equals(code, StringComparison.OrdinalIgnoreCase) || s.Equals(description, StringComparison.OrdinalIgnoreCase));

    /// <summary>Is this part covered for this machine today? An active AMC for the machine decides first (coverage type and included / excluded part lists), then the warranty; otherwise the customer pays.</summary>
    public static (string Coverage, bool Chargeable, string Note) Part(IDbConnection db, IDbTransaction? tx, string company, int assetId, string code, string description, DateTime? on = null)
    {
        var today = (on ?? DateTime.UtcNow).Date;
        var amc = db.QueryFirstOrDefault(@"SELECT TOP 1 c.AmcNumber,e.Coverage,e.IncludedSpares,e.ExcludedSpares FROM dbo.SvcAmcEquipment e
            JOIN dbo.SvcAmcContracts c ON c.Company=e.Company AND c.Id=e.AmcId
            WHERE e.Company=@company AND e.AssetId=@assetId AND e.Active=1 AND c.Status='Active' AND @today BETWEEN c.StartDate AND c.EndDate ORDER BY c.Id DESC", new { company, assetId, today }, tx);
        if (amc != null)
        {
            string number = amc.AmcNumber, cover = amc.Coverage;
            if (Listed((string?)amc.ExcludedSpares, code, description)) return ("Chargeable", true, $"Excluded by AMC {number}");
            if (cover == "Comprehensive") return ("AMC", false, $"Covered by comprehensive AMC {number}");
            if (cover == "NonComprehensive" && Listed((string?)amc.IncludedSpares, code, description)) return ("AMC", false, $"Listed as covered in AMC {number}");
            return ("Chargeable", true, cover == "NonComprehensive" ? $"Not listed as covered in AMC {number}" : $"AMC {number} is {cover}: parts are charged");
        }
        var w = db.QueryFirstOrDefault(@"SELECT WarrantyStart,WarrantyEnd FROM dbo.SvcAssets WHERE Company=@company AND Id=@assetId", new { company, assetId }, tx);
        if (w != null && (DateTime?)w.WarrantyEnd >= today && ((DateTime?)w.WarrantyStart ?? today) <= today) return ("Warranty", false, $"Under warranty until {((DateTime)w.WarrantyEnd):dd MMM yyyy}");
        return ("Chargeable", true, "No active AMC or warranty on this machine");
    }

    /// <summary>Labour, service and visiting charges: an active AMC (any contract type) or a warranty covers the machine's service work; parts are decided separately by <see cref="Part"/>.</summary>
    public static (string Coverage, bool Covered, string Note) Service(IDbConnection db, IDbTransaction? tx, string company, int assetId, DateTime? on = null)
    {
        var today = (on ?? DateTime.UtcNow).Date;
        var amc = db.QueryFirstOrDefault(@"SELECT TOP 1 c.AmcNumber,e.Coverage FROM dbo.SvcAmcEquipment e JOIN dbo.SvcAmcContracts c ON c.Company=e.Company AND c.Id=e.AmcId
            WHERE e.Company=@company AND e.AssetId=@assetId AND e.Active=1 AND c.Status='Active' AND @today BETWEEN c.StartDate AND c.EndDate ORDER BY c.Id DESC", new { company, assetId, today }, tx);
        if (amc != null) return ("AMC", true, $"Service covered by AMC {(string)amc.AmcNumber}");
        var w = db.QueryFirstOrDefault(@"SELECT WarrantyStart,WarrantyEnd FROM dbo.SvcAssets WHERE Company=@company AND Id=@assetId", new { company, assetId }, tx);
        if (w != null && (DateTime?)w.WarrantyEnd >= today && ((DateTime?)w.WarrantyStart ?? today) <= today) return ("Warranty", true, $"Under warranty until {((DateTime)w.WarrantyEnd):dd MMM yyyy}");
        return ("Chargeable", false, "No active AMC or warranty on this machine");
    }
}

public sealed class BillingSettings
{
    public bool Enabled { get; set; }
    public string Mode { get; set; } = "Live";
    public string Currency { get; set; } = "INR";
    public decimal? DefaultTaxPercent { get; set; }
    public string? DefaultTaxCode { get; set; }
    public string? VisitChargeItemCode { get; set; }
    public decimal? VisitCharge { get; set; }
    public string? LabourItemCode { get; set; }
    public decimal? LabourRatePerHour { get; set; }
    public string? ServiceItemCode { get; set; }
    public string? SpareItemCode { get; set; }
    public string? Warehouse { get; set; }
    public string PaymentModes { get; set; } = "Test";
    public string? UpiVpa { get; set; }
    public string? UpiPayee { get; set; }
    public string? PaymentLinkBase { get; set; }
    public int PaymentLinkHours { get; set; } = 48;
}

public sealed record BillingLine(long Id, int? AssetId, string Kind, long? PartId, string? ItemCode, string? SapItemCode, string Description, decimal Quantity, decimal? UnitPrice,
    decimal DiscountPercent, decimal? TaxPercent, decimal Amount, decimal TaxAmount, bool Covered, string Coverage, string? CoverageNote, string? Problem);

public sealed class BillingInvalid(string message) : Exception(message);

/// <summary>
/// Service billing. It never keeps an invoice of its own: charges are calculated per machine and per line (AMC / warranty first), and the payable
/// total is handed to the EXISTING A/R Invoice service (<see cref="IDocumentCreateService"/>, same numbering series and SAP validation). With SAP writes
/// switched off the prepared invoice is held and can be retried; a closed service call is never reopened by a billing problem.
/// </summary>
public sealed class ServiceBillingService(ServiceDelivery delivery, IDocumentCreateService documents, ILogger<ServiceBillingService> log)
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public BillingSettings Settings(IDbConnection db, string company, IDbTransaction? tx = null) =>
        db.QueryFirstOrDefault<BillingSettings>("SELECT Enabled,Mode,Currency,DefaultTaxPercent,DefaultTaxCode,VisitChargeItemCode,VisitCharge,LabourItemCode,LabourRatePerHour,ServiceItemCode,SpareItemCode,Warehouse,PaymentModes,UpiVpa,UpiPayee,PaymentLinkBase,PaymentLinkHours FROM dbo.SvcBillingSettings WHERE Company=@company", new { company }, tx)
        ?? new BillingSettings();

    public void Audit(IDbConnection db, IDbTransaction? tx, string company, int visitId, string actor, string @event, string? details = null) =>
        db.Execute("INSERT dbo.SvcBillingAudit(Company,VisitId,Event,Actor,Details) VALUES(@company,@visitId,@event,@actor,@details)", new { company, visitId, @event, actor, details = details?.Length > 590 ? details[..590] : details }, tx);

    /// <summary>Calculate the charges of a visit. Never touches an invoice that already exists.</summary>
    public (string Status, decimal Subtotal, decimal Tax, decimal Total, decimal Covered, string? Review, List<BillingLine> Lines) Calculate(IDbConnection db, IDbTransaction? tx, string company, int visitId, bool persist, string actor)
    {
        var s = Settings(db, company, tx);
        var v = db.QueryFirstOrDefault(@"SELECT v.Number,v.Kind,v.State,v.CheckIn,v.CheckOut FROM dbo.SvcVisits v WHERE v.Company=@company AND v.Id=@visitId", new { company, visitId }, tx)
            ?? throw new BillingInvalid("Service call not found.");
        var lines = new List<BillingLine>();
        var problems = new List<string>();
        long next = 0;
        decimal covered = 0;

        decimal? Tax(decimal? itemTax, string what) { var t = itemTax ?? s.DefaultTaxPercent; if (t == null) problems.Add($"No tax percent for {what}"); return t; }
        void Add(int? asset, string kind, long? partId, string? code, string? sap, string desc, decimal qty, decimal? price, decimal? taxPct, bool coveredLine, string coverage, string? note)
        {
            string? problem = null;
            decimal amount = 0, tax = 0;
            if (coveredLine) { if (price != null) covered += Math.Round(qty * price.Value, 2); }
            else if (price == null) { problem = $"No price for {desc}"; problems.Add(problem); }
            else
            {
                amount = Math.Round(qty * price.Value, 2);
                if (taxPct == null) { problem = $"No tax percent for {desc}"; problems.Add(problem); } else tax = Math.Round(amount * taxPct.Value / 100m, 2);
            }
            lines.Add(new BillingLine(--next, asset, kind, partId, code, sap, desc, qty, price, 0, taxPct, amount, tax, coveredLine, coverage, note, problem));
        }

        var assets = db.Query(@"SELECT l.AssetId,a.Item,a.Serial,a.ItemId,i.ItemCode,i.SapItemCode,i.ServiceCharge,i.TaxPercent FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId
            LEFT JOIN dbo.SvcItems i ON i.Company=a.Company AND i.Id=a.ItemId WHERE l.Company=@company AND l.VisitId=@visitId ORDER BY a.Serial", new { company, visitId }, tx).ToList();
        var coverages = new Dictionary<int, (string Coverage, bool Covered, string Note)>();
        foreach (var a in assets)
        {
            int id = a.AssetId;
            var c = ServiceCoverage.Service(db, tx, company, id);
            coverages[id] = c;
            string label = $"{(string)a.Item} · {(string)a.Serial}";
            decimal? price = (decimal?)a.ServiceCharge;
            string? sap = (string?)a.SapItemCode ?? s.ServiceItemCode;
            if (c.Covered && price == null) Add(id, "Service", null, (string?)a.ItemCode, sap, $"Service charge · {label}", 1, null, null, true, c.Coverage, c.Note);
            else Add(id, "Service", null, (string?)a.ItemCode, sap, $"Service charge · {label}", 1, price, price == null ? null : Tax((decimal?)a.TaxPercent, label), c.Covered, c.Coverage, c.Note);
        }
        // visiting and labour charges follow the whole call: free only when every machine on it is covered
        bool allCovered = coverages.Count > 0 && coverages.Values.All(x => x.Covered);
        string wholeCoverage = coverages.Count == 0 ? "Chargeable" : allCovered ? coverages.Values.First().Coverage : "Chargeable";
        string wholeNote = allCovered ? "Every machine on this call is covered" : "At least one machine on this call is not covered";
        if ((string)v.Kind == "Corrective" && s.VisitCharge is > 0)
            Add(null, "Visit", null, s.VisitChargeItemCode, s.VisitChargeItemCode, "Visiting charge", 1, s.VisitCharge, Tax(null, "visiting charge"), allCovered, wholeCoverage, wholeNote);
        if (s.LabourRatePerHour is > 0 && v.CheckIn != null && v.CheckOut != null)
        {
            var hours = Math.Max(0.5m, Math.Ceiling((decimal)((DateTime)v.CheckOut - (DateTime)v.CheckIn).TotalHours * 2m) / 2m);
            Add(null, "Labour", null, s.LabourItemCode, s.LabourItemCode, $"Labour · {hours:0.##} h", hours, s.LabourRatePerHour, Tax(null, "labour"), allCovered, wholeCoverage, wholeNote);
        }
        var parts = db.Query(@"SELECT p.Id,p.AssetId,p.ItemId,p.SapItemCode,p.ItemCode,p.Description,p.Quantity,p.IssuedQty,p.ReturnedQty,p.UnitPrice,i.SellingPrice,i.TaxPercent,i.SapItemCode portalSap
            FROM dbo.SvcVisitParts p LEFT JOIN dbo.SvcItems i ON i.Company=p.Company AND i.Id=p.ItemId WHERE p.Company=@company AND p.VisitId=@visitId AND p.Status<>'Cancelled' ORDER BY p.Id", new { company, visitId }, tx).ToList();
        foreach (var p in parts)
        {
            decimal issued = p.IssuedQty, returned = p.ReturnedQty, qty = issued > 0 ? issued - returned : (decimal)p.Quantity;
            if (qty <= 0) continue;
            string code = (string?)p.ItemCode ?? (string?)p.SapItemCode ?? "", desc = (string?)p.Description ?? code;
            var cov = ServiceCoverage.Part(db, tx, company, (int)p.AssetId, code, desc);
            decimal? price = (decimal?)p.UnitPrice ?? (decimal?)p.SellingPrice;
            Add((int)p.AssetId, "Part", (long)p.Id, code, (string?)p.SapItemCode ?? (string?)p.portalSap ?? s.SpareItemCode, desc, qty, price, price == null ? null : Tax((decimal?)p.TaxPercent, desc), !cov.Chargeable, cov.Coverage, cov.Note);
        }

        decimal subtotal = lines.Where(l => !l.Covered).Sum(l => l.Amount), taxTotal = lines.Where(l => !l.Covered).Sum(l => l.TaxAmount), total = subtotal + taxTotal;
        string? review = problems.Count == 0 ? null : string.Join("; ", problems.Distinct().Take(6));
        string status = review != null ? "ReviewRequired" : total == 0 ? "NoPaymentRequired" : "Estimated";
        if (persist) Save(db, tx, company, visitId, s, status, subtotal, taxTotal, total, covered, review, lines, actor);
        return (status, subtotal, taxTotal, total, covered, review, lines);
    }

    void Save(IDbConnection db, IDbTransaction? tx, string company, int visitId, BillingSettings s, string status, decimal subtotal, decimal tax, decimal total, decimal covered, string? review, List<BillingLine> lines, string actor)
    {
        var existing = db.QueryFirstOrDefault("SELECT Status,SapDocEntry,InvoiceRef FROM dbo.SvcBilling WHERE Company=@company AND VisitId=@visitId", new { company, visitId }, tx);
        if (existing != null && (existing.SapDocEntry != null || (string?)existing.InvoiceRef != null || (string)existing.Status is "Invoiced" or "PendingApproval")) return; // an issued invoice is never recalculated
        if (existing == null)
            db.Execute("INSERT dbo.SvcBilling(Company,VisitId,Status,Currency) VALUES(@company,@visitId,@status,@cur)", new { company, visitId, status, cur = s.Currency }, tx);
        db.Execute(@"UPDATE dbo.SvcBilling SET Status=@status,Subtotal=@subtotal,Tax=@tax,Total=@total,Covered=@covered,Currency=@cur,ReviewReason=@review,CalculatedAt=SYSUTCDATETIME(),Version=Version+1
            WHERE Company=@company AND VisitId=@visitId", new { company, visitId, status, subtotal, tax, total, covered, review, cur = s.Currency }, tx);
        db.Execute("DELETE dbo.SvcBillingLines WHERE Company=@company AND VisitId=@visitId", new { company, visitId }, tx);
        foreach (var l in lines)
            db.Execute(@"INSERT dbo.SvcBillingLines(Company,VisitId,AssetId,Kind,PartId,ItemCode,SapItemCode,Description,Quantity,UnitPrice,DiscountPercent,TaxPercent,Amount,TaxAmount,Covered,Coverage,CoverageNote,Problem)
                VALUES(@company,@visitId,@AssetId,@Kind,@PartId,@ItemCode,@SapItemCode,@Description,@Quantity,@UnitPrice,@DiscountPercent,@TaxPercent,@Amount,@TaxAmount,@Covered,@Coverage,@CoverageNote,@Problem)",
                new { company, visitId, l.AssetId, l.Kind, l.PartId, l.ItemCode, l.SapItemCode, l.Description, l.Quantity, l.UnitPrice, l.DiscountPercent, l.TaxPercent, l.Amount, l.TaxAmount, l.Covered, l.Coverage, l.CoverageNote, l.Problem }, tx);
        Audit(db, tx, company, visitId, actor, "Calculated", $"{status} · total {total:0.00}{(review != null ? " · " + review : "")}");
    }

    /// <summary>The estimate the technician and the customer see before the completion code is requested.</summary>
    public object? Estimate(IDbConnection db, IDbTransaction? tx, string company, int visitId, string actor)
    {
        var s = Settings(db, company, tx);
        if (!s.Enabled) return null;
        var r = Calculate(db, tx, company, visitId, true, actor);
        return new { r.Status, r.Subtotal, r.Tax, r.Total, r.Covered, currency = s.Currency, review = r.Review, lines = r.Lines };
    }

    /// <summary>Runs once the closing code has been verified and the call is closed. Safe to repeat: one billing event creates at most one invoice.</summary>
    public async Task AfterClosureAsync(string company, int visitId, string actor)
    {
        try
        {
            using var db = delivery.Connect();
            db.Open();
            var s = Settings(db, company);
            if (!s.Enabled) return;
            using (var tx = db.BeginTransaction())
            {
                db.Execute("DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource=@r,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;", new { r = $"Service/Billing/{company}/{visitId}" }, tx);
                var current = db.QueryFirstOrDefault("SELECT Status,SapDocEntry,InvoiceRef FROM dbo.SvcBilling WHERE Company=@company AND VisitId=@visitId", new { company, visitId }, tx);
                if (current != null && (current.SapDocEntry != null || (string?)current.InvoiceRef != null)) { tx.Commit(); return; }   // already billed: a repeated closure changes nothing
                var r = Calculate(db, tx, company, visitId, true, actor);
                if (r.Status == "NoPaymentRequired")
                {
                    db.Execute("UPDATE dbo.SvcBilling SET PaymentStatus='None',ClosedBilling=1 WHERE Company=@company AND VisitId=@visitId", new { company, visitId }, tx);
                    Audit(db, tx, company, visitId, actor, "NoPaymentRequired", "Every charge is covered by AMC / warranty or nothing is billable.");
                }
                else if (r.Status == "Estimated")
                {
                    var draft = BuildDraft(db, tx, company, visitId, s, r.Lines, out var missing);
                    if (missing != null)
                    {
                        db.Execute("UPDATE dbo.SvcBilling SET Status='ReviewRequired',ReviewReason=@missing WHERE Company=@company AND VisitId=@visitId", new { company, visitId, missing }, tx);
                        Audit(db, tx, company, visitId, actor, "ReviewRequired", missing);
                    }
                    else
                        db.Execute("UPDATE dbo.SvcBilling SET Status='InvoicePending',InvoiceKey=@key,InvoiceDraft=@draft,InvoiceMode=@mode WHERE Company=@company AND VisitId=@visitId",
                            new { company, visitId, key = $"SVCBILL:{company}:{visitId}", draft = JsonSerializer.Serialize(draft, Json), mode = s.Mode }, tx);
                }
                tx.Commit();
            }
            await InvoiceAsync(company, visitId, actor, false);
        }
        catch (Exception e) { log.LogError(e, "Billing after closure failed for visit {Visit}; the service call stays closed", visitId); }
    }

    CreateDocumentDto BuildDraft(IDbConnection db, IDbTransaction? tx, string company, int visitId, BillingSettings s, List<BillingLine> lines, out string? missing)
    {
        var v = db.QuerySingle(@"SELECT v.Number,v.Customer,v.Code,c.SapCardCode,c.BillingAddress,c.ShippingAddress,c.Terms,sv.Address FROM dbo.SvcVisits v
            LEFT JOIN dbo.SvcCustomers c ON c.Company=v.Company AND c.Name=v.Customer LEFT JOIN dbo.SvcSites sv ON sv.Company=v.Company AND sv.CustomerId=c.Id AND sv.Code=v.Code
            WHERE v.Company=@company AND v.Id=@visitId", new { company, visitId }, tx);
        var equipment = string.Join(", ", db.Query<string>(@"SELECT a.Item+' '+a.Serial FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId WHERE l.Company=@company AND l.VisitId=@visitId", new { company, visitId }, tx));
        var gaps = new List<string>();
        if (s.Mode != "Test" && string.IsNullOrWhiteSpace((string?)v.SapCardCode)) gaps.Add("The customer is not linked to a SAP business partner (card code)");
        var dto = new CreateDocumentDto
        {
            CardCode = (string?)v.SapCardCode ?? "", DocDate = DateTime.UtcNow.Date, DueDate = DateTime.UtcNow.Date.AddDays(7), PartnerReference = (string)v.Number,
            Remarks = $"Service call {(string)v.Number} · {equipment}".Length > 240 ? $"Service call {(string)v.Number}" : $"Service call {(string)v.Number} · {equipment}",
        };
        foreach (var l in lines.Where(l => !l.Covered))
        {
            if (s.Mode != "Test" && string.IsNullOrWhiteSpace(l.SapItemCode)) gaps.Add($"No SAP item for {l.Description}");
            var note = l.Kind == "Part" && l.PartId != null ? " (stock already issued on the service call)" : "";
            dto.Lines.Add(new CreateDocumentLineDto { ItemCode = l.SapItemCode, Description = l.Description + note, Quantity = l.Quantity, UnitPrice = l.UnitPrice, WarehouseCode = s.Warehouse, TaxCode = s.DefaultTaxCode });
        }
        missing = gaps.Count == 0 ? null : string.Join("; ", gaps.Distinct().Take(5));
        return dto;
    }

    /// <summary>Create (or retry creating) the invoice through the existing A/R Invoice service. Never changes the service call's closed status.</summary>
    public async Task<(string Status, string? Message)> InvoiceAsync(string company, int visitId, string actor, bool manualRetry)
    {
        using var db = delivery.Connect();
        db.Open();
        var s = Settings(db, company);
        var b = db.QueryFirstOrDefault("SELECT Status,InvoiceDraft,InvoiceKey,InvoiceMode,SapDocEntry,InvoiceRef,Total,Currency FROM dbo.SvcBilling WHERE Company=@company AND VisitId=@visitId", new { company, visitId });
        if (b == null) return ("NotFound", "No billing record for this call.");
        if (b.SapDocEntry != null || (string?)b.InvoiceRef != null) return ((string)b.Status, "Already invoiced.");
        if ((string)b.Status is not ("InvoicePending" or "Failed")) return ((string)b.Status, "Nothing to invoice.");
        using var tx = db.BeginTransaction();
        db.Execute("DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource=@r,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;", new { r = $"Service/Billing/{company}/{visitId}" }, tx);
        var again = db.QueryFirst("SELECT Status,SapDocEntry,InvoiceRef FROM dbo.SvcBilling WHERE Company=@company AND VisitId=@visitId", new { company, visitId }, tx);
        if (again.SapDocEntry != null || (string?)again.InvoiceRef != null) { tx.Commit(); return ((string)again.Status, "Already invoiced."); }
        db.Execute("UPDATE dbo.SvcBilling SET Attempts=Attempts+1 WHERE Company=@company AND VisitId=@visitId", new { company, visitId }, tx);
        string status, message; int? docEntry = null, docNum = null; string? reference = null;
        if (s.Mode == "Test")
        {
            // simulation only: never reaches SAP and never uses the real numbering series
            reference = $"TEST-INV-{visitId:D6}"; status = "Invoiced"; message = "Test invoice created (simulated, not in SAP).";
        }
        else
        {
            try
            {
                var dto = JsonSerializer.Deserialize<CreateDocumentDto>((string)b.InvoiceDraft, Json)!;
                var r = await documents.CreateAsync("sales", "invoices", dto, (string)b.InvoiceKey);
                docEntry = r.DocEntry; docNum = r.DocNum; reference = r.DocNum.ToString();
                status = r.Status.Contains("pending", StringComparison.OrdinalIgnoreCase) ? "PendingApproval" : "Invoiced"; message = "Invoice created through the Sales Invoice service.";
            }
            catch (SapWritesDisabledException e) { status = "InvoicePending"; message = e.Message; }
            catch (WriteValidationException e) { status = "Failed"; message = e.Message; }
            catch (Exception e) { log.LogError(e, "Invoice creation failed for visit {Visit}", visitId); status = "Failed"; message = "The invoice could not be created. It can be retried."; }
        }
        if (reference != null)
            db.Execute(@"UPDATE dbo.SvcBilling SET Status=@status,SapDocEntry=@docEntry,SapDocNum=@docNum,InvoiceRef=@reference,InvoiceDate=CAST(SYSUTCDATETIME() AS date),InvoiceTotal=Total,InvoicedAt=SYSUTCDATETIME(),
                PaymentStatus=CASE WHEN @status='Invoiced' THEN 'Unpaid' ELSE PaymentStatus END,LastError=NULL,Version=Version+1 WHERE Company=@company AND VisitId=@visitId",
                new { company, visitId, status, docEntry, docNum, reference }, tx);
        else
            db.Execute("UPDATE dbo.SvcBilling SET Status=@status,LastError=@message,Version=Version+1 WHERE Company=@company AND VisitId=@visitId", new { company, visitId, status, message }, tx);
        if ((s.Mode == "Test" && reference != null) || status == "InvoicePending") SaveSalesDraft(db, tx, company, visitId, reference);
        Audit(db, tx, company, visitId, actor, reference != null ? "Invoiced" : manualRetry ? "RetryFailed" : "InvoiceHeld", $"{status} · {message}");
        tx.Commit();
        return (status, message);
    }

    /// <summary>
    /// Puts the invoice where Sales people look for it: the existing "portal drafts" of Sales > A/R Invoices (nothing is sent to SAP). Used for the simulated Test invoice and for an invoice held
    /// because SAP posting is off. One draft per service call (the request key makes a repeat a no-op); it carries the service call and, once known, the invoice number.
    /// </summary>
    public static void SaveSalesDraft(IDbConnection db, IDbTransaction? tx, string company, int visitId, string? reference)
    {
        if (db.ExecuteScalar<int>("SELECT CASE WHEN OBJECT_ID(N'dbo.PortalDocumentDrafts',N'U') IS NULL THEN 0 ELSE 1 END", transaction: tx) == 0) return;   // portal drafts not installed: nothing to show, invoicing is unaffected
        var v = db.QueryFirstOrDefault(@"SELECT v.Number,v.Customer,c.SapCardCode,b.Currency,b.Total,b.Subtotal,b.Tax FROM dbo.SvcVisits v JOIN dbo.SvcBilling b ON b.Company=v.Company AND b.VisitId=v.Id
            LEFT JOIN dbo.SvcCustomers c ON c.Company=v.Company AND c.Name=v.Customer WHERE v.Company=@company AND v.Id=@visitId", new { company, visitId }, tx);
        if (v == null) return;
        var lines = db.Query(@"SELECT ISNULL(NULLIF(SapItemCode,''),ItemCode) itemCode,Description description,Quantity quantity,UnitPrice unitPrice,TaxPercent taxPercent,Amount amount FROM dbo.SvcBillingLines
            WHERE Company=@company AND VisitId=@visitId AND Covered=0 AND Quantity>0 ORDER BY Id", new { company, visitId }, tx).ToList();
        if (lines.Count == 0) return;
        var payload = JsonSerializer.Serialize(new
        {
            cardCode = (string?)v.SapCardCode ?? "", cardName = (string)v.Customer, docDate = DateTime.UtcNow.Date.ToString("yyyy-MM-dd"), partnerReference = (string)v.Number,
            remarks = $"Service call {(string)v.Number}", serviceCall = new { id = visitId, number = (string)v.Number }, invoiceRef = reference, currency = (string?)v.Currency, total = (decimal)v.Total,
            lines = lines.Select(l => new { itemCode = (string)l.itemCode, description = (string)l.description, quantity = (decimal)l.quantity, unitPrice = (decimal)l.unitPrice, taxPercent = (decimal?)l.taxPercent })
        });
        db.Execute(@"IF NOT EXISTS(SELECT 1 FROM dbo.PortalDocumentDrafts WHERE Company=@company AND Area='sales' AND CreatedBy='service-billing' AND RequestKey=@key)
                INSERT dbo.PortalDocumentDrafts(Company,Area,Kind,CreatedBy,RequestKey,Payload) VALUES(@company,'sales','invoices','service-billing',@key,@payload)
            ELSE UPDATE dbo.PortalDocumentDrafts SET Payload=@payload WHERE Company=@company AND Area='sales' AND CreatedBy='service-billing' AND RequestKey=@key", new { company, key = $"SVCINV-{visitId}", payload }, tx);
    }
}
