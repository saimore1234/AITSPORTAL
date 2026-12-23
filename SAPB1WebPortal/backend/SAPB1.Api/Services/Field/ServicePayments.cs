using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Dapper;
using QRCoder;
using SkiaSharp;

namespace SAPB1.Api.Services.Field;

public sealed class PaymentRefused(string message, int status = 400) : Exception(message) { public int Status { get; } = status; }

/// <summary>
/// Collecting money against a service invoice. A payment is recorded as received only from a verified source: a gateway notification whose signature,
/// reference, currency and amount all check out, or an accounts person confirming it. A screenshot, an entered UTR or a browser callback never does.
/// The invoice itself stays in the existing Sales Invoice module; the receipt references the existing Incoming Payment once that is posted.
/// </summary>
public sealed class ServicePayments(ServiceDelivery delivery, ServiceBillingService billing, IConfiguration config, ILogger<ServicePayments> log)
{
    /// <summary>Same rule as every other informational message: only a customer who consented, or who raised the call themselves.</summary>
    static bool MayMessage(IDbConnection db, IDbTransaction tx, string company, int visitId) => db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcVisits v JOIN dbo.SvcCustomers cu ON cu.Company=v.Company AND cu.Name=v.Customer
        WHERE v.Company=@company AND v.Id=@visitId AND (cu.WhatsAppConsent=1 OR v.RaisedBy='Customer')", new { company, visitId }, tx) > 0;

    static readonly string[] Modes = ["Gateway", "UpiQr", "Cash", "Credit", "Test"];

    string? WebhookSecret => config["ServicePayments:WebhookSecret"] is { Length: >= 24 } w ? w : null;
    public bool WebhookEnabled => WebhookSecret != null;
    public static string Sign(string secret, string body) => Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(body))).ToLowerInvariant();

    public static decimal Outstanding(dynamic b) => Math.Max(0, (decimal)(b.InvoiceTotal ?? b.Total) - (decimal)b.AmountReceived);

    dynamic Eligible(IDbConnection db, IDbTransaction? tx, string company, int visitId)
    {
        var b = db.QueryFirstOrDefault("SELECT Status,Total,InvoiceTotal,AmountReceived,InvoiceRef,Currency,PaymentStatus,InvoiceMode FROM dbo.SvcBilling WHERE Company=@company AND VisitId=@visitId", new { company, visitId }, tx)
            ?? throw new PaymentRefused("There is no billing for this call.", 404);
        if ((string)b.Status != "Invoiced") throw new PaymentRefused((string)b.Status == "PendingApproval" ? "The invoice is waiting for approval. Payment opens once it is approved." : "Payment opens once the invoice has been created.", 409);
        if (Outstanding(b) <= 0) throw new PaymentRefused("This invoice has nothing outstanding.", 409);
        return b;
    }

    /// <summary>Create a payment request for the CURRENT outstanding balance and queue the WhatsApp message (text with the QR, then the invoice PDF).</summary>
    public object Initiate(string company, int visitId, string mode, string actor, bool send)
    {
        using var db = delivery.Connect();
        db.Open();
        var s = billing.Settings(db, company);
        if (!Modes.Contains(mode)) throw new PaymentRefused("Choose a payment mode.");
        if (!s.PaymentModes.Split(',', StringSplitOptions.TrimEntries).Contains(mode)) throw new PaymentRefused($"{mode} payments are not switched on for this company.", 409);
        if (mode == "Test" && s.Mode != "Test") throw new PaymentRefused("Test payments are only available while billing is in test mode.", 409);
        if (mode == "UpiQr" && string.IsNullOrWhiteSpace(s.UpiVpa)) throw new PaymentRefused("The company UPI ID has not been configured.", 409);
        if (mode == "Gateway") throw new PaymentRefused("No payment gateway has been connected yet.", 409);
        using var tx = db.BeginTransaction();
        db.Execute("DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource=@r,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;", new { r = $"Service/Billing/{company}/{visitId}" }, tx);
        var b = Eligible(db, tx, company, visitId);
        decimal amount = Outstanding(b);
        string reference = (string)b.InvoiceRef;
        db.Execute("UPDATE dbo.SvcPaymentRequests SET Status='Cancelled' WHERE Company=@company AND VisitId=@visitId AND Status IN ('Created','Sent')", new { company, visitId }, tx);
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
        var link = $"{(s.PaymentLinkBase ?? config["ServicePayments:LinkBase"] ?? "").TrimEnd('/')}/pay/{token}";
        string? upi = mode == "UpiQr" ? $"upi://pay?pa={Uri.EscapeDataString(s.UpiVpa!)}&pn={Uri.EscapeDataString(s.UpiPayee ?? "Service")}&am={amount:0.00}&cu={s.Currency}&tn={Uri.EscapeDataString(reference)}&tr={token}" : null;
        var id = db.ExecuteScalar<long>(@"INSERT dbo.SvcPaymentRequests(Company,VisitId,Token,Mode,Amount,Currency,InvoiceRef,Status,Link,UpiUri,CreatedBy,ExpiresAt)
            OUTPUT INSERTED.Id VALUES(@company,@visitId,@token,@mode,@amount,@cur,@reference,'Created',@link,@upi,@actor,DATEADD(hour,@hours,SYSUTCDATETIME()))",
            new { company, visitId, token, mode, amount, cur = (string)b.Currency, reference, link, upi, actor, hours = s.PaymentLinkHours }, tx);
        billing.Audit(db, tx, company, visitId, actor, "PaymentInitiated", $"{mode} · {amount:0.00} · request {id}");
        bool queued = false;
        if (send && mode is "UpiQr" or "Test" or "Gateway" && MayMessage(db, tx, company, visitId))
        {
            var v = db.QuerySingle(@"SELECT v.Number,v.Customer,COALESCE(v.ClosurePhone,NULLIF(s.WhatsApp,''),NULLIF(c.WhatsApp,''),s.Phone) phone FROM dbo.SvcVisits v
                JOIN dbo.SvcCustomers c ON c.Company=v.Company AND c.Name=v.Customer LEFT JOIN dbo.SvcSites s ON s.Company=v.Company AND s.CustomerId=c.Id AND s.Code=v.Code
                WHERE v.Company=@company AND v.Id=@visitId", new { company, visitId }, tx);
            var equipment = string.Join(", ", db.Query<string>("SELECT a.Item+' '+a.Serial FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId WHERE l.Company=@company AND l.VisitId=@visitId", new { company, visitId }, tx));
            var lines = db.Query("SELECT Description d,Amount a FROM dbo.SvcBillingLines WHERE Company=@company AND VisitId=@visitId AND Covered=0 AND Amount>0 ORDER BY Id", new { company, visitId }, tx).ToList();
            var summary = string.Join("\n", lines.Take(8).Select(l => $"• {(string)l.d}: {s.Currency} {(decimal)l.a:0.00}"));
            var text = $"Dear {(string)v.Customer},\nService call {(string)v.Number} is complete.\nInvoice: {reference}\nEquipment: {equipment}\n{summary}\n*Outstanding: {s.Currency} {amount:0.00}*\nPay securely: {link}";
            if (!string.IsNullOrWhiteSpace((string?)v.phone))
            {
                delivery.Enqueue(db, tx, company, visitId, (string)v.phone, "Customer", "PaymentRequest", text, null, null, $"PAYMSG:{id}", $"qr:{id}");
                delivery.Enqueue(db, tx, company, visitId, (string)v.phone, "Customer", "PaymentInvoice", $"{(string)v.Number} · Invoice {reference}", null, null, $"PAYINV:{id}", $"invoice:{visitId}");
                queued = true;
            }
        }
        tx.Commit();
        return new { id, token, mode, amount, currency = (string)b.Currency, link, upiUri = upi, messageQueued = queued };
    }

    public static byte[] QrPng(string text)
    {
        using var gen = new QRCodeGenerator();
        using var data = gen.CreateQrCode(text, QRCodeGenerator.ECCLevel.M);
        return new PngByteQRCode(data).GetGraphic(12);
    }

    public static byte[]? RequestQr(IDbConnection db, string company, long requestId)
    {
        var r = db.QueryFirstOrDefault("SELECT Link,UpiUri,Status FROM dbo.SvcPaymentRequests WHERE Company=@company AND Id=@requestId", new { company, requestId });
        return r == null ? null : QrPng((string?)r.UpiUri ?? (string)r.Link);
    }

    /// <summary>A verified payment notification. Idempotent per gateway transaction; the amount may be less than the balance (part payment) but never more.</summary>
    public (string Result, object Detail) Confirm(string company, string provider, string token, string txnId, decimal amount, string currency, string reference, string status, string verifiedBy)
    {
        using var db = delivery.Connect();
        db.Open();
        using var tx = db.BeginTransaction();
        var rq = db.QueryFirstOrDefault("SELECT Id,Company,VisitId,Amount,Currency,InvoiceRef,Status,ExpiresAt,Mode FROM dbo.SvcPaymentRequests WHERE Token=@token", new { token }, tx);
        if (rq == null || (company.Length > 0 && !string.Equals((string)rq.Company, company, StringComparison.OrdinalIgnoreCase))) throw new PaymentRefused("Unknown payment request.", 404);
        string co = rq.Company; int visitId = rq.VisitId;
        db.Execute("DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource=@r,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;", new { r = $"Service/Billing/{co}/{visitId}" }, tx);
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcPayments WHERE Company=@co AND Provider=@provider AND TxnId=@txnId", new { co, provider, txnId }, tx) > 0)
        { tx.Commit(); return ("Duplicate", new { txnId }); }
        if (status != "captured")
        {
            db.Execute("UPDATE dbo.SvcPaymentRequests SET Status='Failed' WHERE Id=@id AND Status IN ('Created','Sent')", new { id = (long)rq.Id }, tx);
            billing.Audit(db, tx, co, visitId, provider, "PaymentFailed", $"{txnId} · {status}");
            tx.Commit(); return ("Failed", new { txnId });
        }
        var b = db.QueryFirst("SELECT Status,Total,InvoiceTotal,AmountReceived,InvoiceRef,Currency FROM dbo.SvcBilling WHERE Company=@co AND VisitId=@visitId", new { co, visitId }, tx);
        if (!string.Equals(reference, (string)rq.InvoiceRef, StringComparison.Ordinal) || (string)b.InvoiceRef != (string)rq.InvoiceRef) throw new PaymentRefused("The payment does not match this invoice.");
        if (!string.Equals(currency, (string)b.Currency, StringComparison.OrdinalIgnoreCase)) throw new PaymentRefused("The payment currency does not match the invoice.");
        decimal outstanding = Outstanding(b);
        if (amount <= 0 || amount > outstanding) throw new PaymentRefused($"The amount must be between 0.01 and the outstanding balance {outstanding:0.00}.");
        if (((string)rq.Status) is "Cancelled" or "Expired") throw new PaymentRefused("This payment request is no longer valid.", 409);
        var verified = provider is "Test" or "Gateway" or "Accounts";
        var pid = db.ExecuteScalar<long>(@"INSERT dbo.SvcPayments(Company,VisitId,RequestId,Provider,TxnId,Amount,Currency,Status,VerifiedBy,VerifiedAt)
            OUTPUT INSERTED.Id VALUES(@co,@visitId,@rid,@provider,@txnId,@amount,@currency,@st,@by,CASE WHEN @v=1 THEN SYSUTCDATETIME() END)",
            new { co, visitId, rid = (long)rq.Id, provider, txnId, amount, currency = currency.ToUpperInvariant(), st = verified ? "Verified" : "AwaitingVerification", by = verifiedBy, v = verified ? 1 : 0 }, tx);
        if (verified) Settle(db, tx, co, visitId, pid, (long)rq.Id, amount, provider, (string)rq.InvoiceRef);
        else
        {
            db.Execute("UPDATE dbo.SvcBilling SET PaymentStatus='AwaitingVerification' WHERE Company=@co AND VisitId=@visitId AND PaymentStatus<>'Paid'", new { co, visitId }, tx);
            billing.Audit(db, tx, co, visitId, verifiedBy, "PaymentAwaitingVerification", $"{provider} · {txnId} · {amount:0.00}");
        }
        tx.Commit();
        return (verified ? "Verified" : "AwaitingVerification", new { paymentId = pid, outstanding = outstanding - (verified ? amount : 0) });
    }

    void Settle(IDbConnection db, IDbTransaction tx, string co, int visitId, long paymentId, long requestId, decimal amount, string provider, string invoiceRef)
    {
        var test = db.ExecuteScalar<string>("SELECT InvoiceMode FROM dbo.SvcBilling WHERE Company=@co AND VisitId=@visitId", new { co, visitId }, tx) == "Test";
        db.Execute(@"UPDATE dbo.SvcBilling SET AmountReceived=AmountReceived+@amount,
            PaymentStatus=CASE WHEN AmountReceived+@amount>=COALESCE(InvoiceTotal,Total) THEN 'Paid' ELSE 'PartlyPaid' END,Version=Version+1 WHERE Company=@co AND VisitId=@visitId", new { co, visitId, amount }, tx);
        var receipt = $"RCP-{paymentId:D6}";
        // the existing Incoming Payment is posted by the accounts team (SAP posting is switched off here); a test payment gets a clearly simulated reference
        db.Execute("UPDATE dbo.SvcPayments SET ReceiptNo=@receipt,IncomingPaymentRef=@ip WHERE Id=@paymentId", new { receipt, paymentId, ip = test ? $"TEST-RCT-{paymentId:D6}" : null }, tx);
        db.Execute(@"UPDATE dbo.SvcPaymentRequests SET Status=CASE WHEN @amount>=Amount THEN 'Paid' ELSE Status END WHERE Id=@requestId", new { requestId, amount }, tx);
        billing.Audit(db, tx, co, visitId, provider, "PaymentVerified", $"{amount:0.00} · receipt {receipt}");
        var phone = db.QueryFirstOrDefault<string>(@"SELECT COALESCE(v.ClosurePhone,NULLIF(s.WhatsApp,''),NULLIF(c.WhatsApp,''),s.Phone) FROM dbo.SvcVisits v JOIN dbo.SvcCustomers c ON c.Company=v.Company AND c.Name=v.Customer
            LEFT JOIN dbo.SvcSites s ON s.Company=v.Company AND s.CustomerId=c.Id AND s.Code=v.Code WHERE v.Company=@co AND v.Id=@visitId", new { co, visitId }, tx);
        if (!string.IsNullOrWhiteSpace(phone) && MayMessage(db, tx, co, visitId))
            delivery.Enqueue(db, tx, co, visitId, phone, "Customer", "PaymentReceipt", $"Payment of {amount:0.00} received for invoice {invoiceRef}. Receipt {receipt}. Thank you.", null, null, $"RCPT:{paymentId}", $"receipt:{paymentId}");
    }

    /// <summary>Cash handed to an authorised collector, or a direct UPI transfer: recorded as awaiting verification, never as paid.</summary>
    public object RecordManual(string company, int visitId, string mode, decimal amount, string reference, string actor)
    {
        if (mode is not ("Cash" or "UpiQr")) throw new PaymentRefused("Only cash or UPI transfers are recorded this way.");
        if (string.IsNullOrWhiteSpace(reference) || reference.Length > 60) throw new PaymentRefused("Enter the receipt or transaction reference.");
        using var db = delivery.Connect();
        db.Open();
        using var tx = db.BeginTransaction();
        db.Execute("DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource=@r,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;", new { r = $"Service/Billing/{company}/{visitId}" }, tx);
        var b = Eligible(db, tx, company, visitId);
        if (amount <= 0 || amount > Outstanding(b)) throw new PaymentRefused($"The amount must be between 0.01 and {Outstanding(b):0.00}.");
        var txn = $"{mode}:{reference.Trim()}";
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcPayments WHERE Company=@company AND Provider=@mode AND TxnId=@txn", new { company, mode, txn }, tx) > 0) throw new PaymentRefused("This reference was already recorded.", 409);
        var id = db.ExecuteScalar<long>("INSERT dbo.SvcPayments(Company,VisitId,Provider,TxnId,Amount,Currency,Status) OUTPUT INSERTED.Id VALUES(@company,@visitId,@mode,@txn,@amount,@cur,'AwaitingVerification')",
            new { company, visitId, mode, txn, amount, cur = (string)b.Currency }, tx);
        db.Execute("UPDATE dbo.SvcBilling SET PaymentStatus='AwaitingVerification' WHERE Company=@company AND VisitId=@visitId", new { company, visitId }, tx);
        billing.Audit(db, tx, company, visitId, actor, "PaymentRecorded", $"payment {id} · {mode} · {amount:0.00} · {reference}");
        tx.Commit();
        return new { id, status = "AwaitingVerification" };
    }

    /// <summary>Accounts confirms the money reached the bank or the cash book. The person who recorded it cannot verify it.</summary>
    public object Verify(string company, long paymentId, bool accept, string actor)
    {
        using var db = delivery.Connect();
        db.Open();
        using var tx = db.BeginTransaction();
        var p = db.QueryFirstOrDefault("SELECT Id,VisitId,Amount,Provider,Status FROM dbo.SvcPayments WHERE Company=@company AND Id=@paymentId", new { company, paymentId }, tx) ?? throw new PaymentRefused("Payment not found.", 404);
        int visitId = p.VisitId;
        db.Execute("DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource=@r,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;", new { r = $"Service/Billing/{company}/{visitId}" }, tx);
        if ((string)db.ExecuteScalar<string>("SELECT Status FROM dbo.SvcPayments WHERE Id=@paymentId", new { paymentId }, tx) != "AwaitingVerification") throw new PaymentRefused("This payment was already decided.", 409);
        var recorder = db.ExecuteScalar<string>("SELECT TOP 1 Actor FROM dbo.SvcBillingAudit WHERE Company=@company AND VisitId=@visitId AND Event='PaymentRecorded' AND Details LIKE @like ORDER BY Id DESC", new { company, visitId, like = $"payment {paymentId} %" }, tx);
        if (string.Equals(recorder, actor, StringComparison.OrdinalIgnoreCase)) throw new PaymentRefused("A different person must verify this payment.", 403);
        var b = db.QueryFirst("SELECT Total,InvoiceTotal,AmountReceived,InvoiceRef FROM dbo.SvcBilling WHERE Company=@company AND VisitId=@visitId", new { company, visitId }, tx);
        if (!accept)
        {
            db.Execute("UPDATE dbo.SvcPayments SET Status='Rejected',VerifiedBy=@actor,VerifiedAt=SYSUTCDATETIME() WHERE Id=@paymentId", new { actor, paymentId }, tx);
            db.Execute("UPDATE dbo.SvcBilling SET PaymentStatus=CASE WHEN AmountReceived>=COALESCE(InvoiceTotal,Total) THEN 'Paid' WHEN AmountReceived>0 THEN 'PartlyPaid' ELSE 'Unpaid' END WHERE Company=@company AND VisitId=@visitId", new { company, visitId }, tx);
            billing.Audit(db, tx, company, visitId, actor, "PaymentRejected", $"payment {paymentId}");
            tx.Commit(); return new { status = "Rejected" };
        }
        decimal amount = p.Amount;
        if (amount > Outstanding(b)) throw new PaymentRefused("This would collect more than the outstanding balance.");
        db.Execute("UPDATE dbo.SvcPayments SET Status='Verified',VerifiedBy=@actor,VerifiedAt=SYSUTCDATETIME() WHERE Id=@paymentId", new { actor, paymentId }, tx);
        Settle(db, tx, company, visitId, paymentId, 0, amount, "Accounts", (string)b.InvoiceRef);
        tx.Commit();
        return new { status = "Verified" };
    }

    // ---- documents ------------------------------------------------------------------------------------------------------------------

    static byte[] Pdf(string title, IEnumerable<(string Left, string Right, bool Bold)> rows, string footer)
    {
        using var ms = new MemoryStream();
        using (var doc = SKDocument.CreatePdf(ms))
        {
            var canvas = doc.BeginPage(595, 842);
            using var head = new SKPaint { TextSize = 20, IsAntialias = true, Typeface = SKTypeface.FromFamilyName(null, SKFontStyleWeight.Bold, SKFontStyleWidth.Normal, SKFontStyleSlant.Upright) };
            using var body = new SKPaint { TextSize = 11, IsAntialias = true };
            using var bold = new SKPaint { TextSize = 11, IsAntialias = true, Typeface = SKTypeface.FromFamilyName(null, SKFontStyleWeight.Bold, SKFontStyleWidth.Normal, SKFontStyleSlant.Upright) };
            float y = 60; canvas.DrawText(title, 40, y, head); y += 34;
            foreach (var (l, r, b) in rows)
            {
                if (y > 790) { doc.EndPage(); canvas = doc.BeginPage(595, 842); y = 50; }
                var paint = b ? bold : body;
                canvas.DrawText(l.Length > 62 ? l[..62] : l, 40, y, paint);
                var w = paint.MeasureText(r); canvas.DrawText(r, 555 - w, y, paint); y += 18;
            }
            canvas.DrawText(footer, 40, 820, body);
            doc.EndPage(); doc.Close();
        }
        return ms.ToArray();
    }

    /// <summary>The service invoice statement: the real A/R Invoice number and the lines sent to it. Printing the SAP layout itself stays with the existing print module.</summary>
    public static byte[]? InvoicePdf(IDbConnection db, string company, int visitId)
    {
        var b = db.QueryFirstOrDefault("SELECT b.InvoiceRef,b.InvoiceDate,b.Subtotal,b.Tax,b.Total,b.InvoiceTotal,b.AmountReceived,b.Currency,b.InvoiceMode,v.Number,v.Customer FROM dbo.SvcBilling b JOIN dbo.SvcVisits v ON v.Company=b.Company AND v.Id=b.VisitId WHERE b.Company=@company AND b.VisitId=@visitId AND b.InvoiceRef IS NOT NULL", new { company, visitId });
        if (b == null) return null;
        string cur = b.Currency;
        var rows = new List<(string, string, bool)> { ($"Customer: {(string)b.Customer}", $"Service call {(string)b.Number}", false), ($"Invoice {(string)b.InvoiceRef}", ((DateTime?)b.InvoiceDate)?.ToString("dd MMM yyyy") ?? "", true), ("", "", false) };
        foreach (var l in db.Query("SELECT Description,Quantity,Amount,TaxAmount FROM dbo.SvcBillingLines WHERE Company=@company AND VisitId=@visitId AND Covered=0 ORDER BY Id", new { company, visitId }))
            rows.Add(($"{(string)l.Description} × {(decimal)l.Quantity:0.##}", $"{cur} {(decimal)l.Amount + (decimal)l.TaxAmount:0.00}", false));
        rows.Add(("", "", false)); rows.Add(("Subtotal", $"{cur} {(decimal)b.Subtotal:0.00}", false)); rows.Add(("Tax", $"{cur} {(decimal)b.Tax:0.00}", false));
        rows.Add(("Total", $"{cur} {(decimal)(b.InvoiceTotal ?? b.Total):0.00}", true)); rows.Add(("Received", $"{cur} {(decimal)b.AmountReceived:0.00}", false));
        rows.Add(("Outstanding", $"{cur} {Outstanding(b):0.00}", true));
        return Pdf("Service invoice", rows, (string?)b.InvoiceMode == "Test" ? "TEST DOCUMENT · simulated · not a SAP invoice" : "AITS Service");
    }

    public static byte[]? ReceiptPdf(IDbConnection db, string company, long paymentId)
    {
        var p = db.QueryFirstOrDefault(@"SELECT p.Amount,p.Currency,p.ReceiptNo,p.TxnId,p.Provider,p.VerifiedAt,p.IncomingPaymentRef,b.InvoiceRef,b.InvoiceMode,v.Number,v.Customer FROM dbo.SvcPayments p
            JOIN dbo.SvcBilling b ON b.Company=p.Company AND b.VisitId=p.VisitId JOIN dbo.SvcVisits v ON v.Company=p.Company AND v.Id=p.VisitId WHERE p.Company=@company AND p.Id=@paymentId AND p.Status='Verified'", new { company, paymentId });
        if (p == null) return null;
        var rows = new List<(string, string, bool)> { ($"Receipt {(string)p.ReceiptNo}", ((DateTime?)p.VerifiedAt)?.ToString("dd MMM yyyy HH:mm") + " UTC", true), ($"Received from {(string)p.Customer}", "", false),
            ($"Service call {(string)p.Number}", $"Invoice {(string)p.InvoiceRef}", false), ($"Mode {(string)p.Provider}", $"Ref {(string)p.TxnId}", false), ("Amount received", $"{(string)p.Currency} {(decimal)p.Amount:0.00}", true) };
        if (p.IncomingPaymentRef != null) rows.Add(("Incoming payment", (string)p.IncomingPaymentRef, false));
        return Pdf("Payment receipt", rows, (string?)p.InvoiceMode == "Test" ? "TEST DOCUMENT · simulated" : "AITS Service");
    }

    // ---- views ----------------------------------------------------------------------------------------------------------------------

    public object? View(IDbConnection db, string company, int visitId)
    {
        var s = billing.Settings(db, company);
        var b = db.QueryFirstOrDefault("SELECT * FROM dbo.SvcBilling WHERE Company=@company AND VisitId=@visitId", new { company, visitId });
        if (b == null) return s.Enabled ? new { enabled = true, status = "NotCalculated" } : null;
        var lines = db.Query("SELECT Id id,AssetId assetId,Kind kind,Description description,Quantity quantity,UnitPrice unitPrice,TaxPercent taxPercent,Amount amount,TaxAmount taxAmount,Covered covered,Coverage coverage,CoverageNote note,Problem problem FROM dbo.SvcBillingLines WHERE Company=@company AND VisitId=@visitId ORDER BY Id", new { company, visitId });
        var payments = db.Query("SELECT Id id,Provider provider,TxnId txnId,Amount amount,Status status,ReceiptNo receiptNo,IncomingPaymentRef incomingPayment,IncomingPaymentDocEntry incomingPaymentDocEntry,VerifiedAt verifiedAt,CreatedAt createdAt FROM dbo.SvcPayments WHERE Company=@company AND VisitId=@visitId ORDER BY Id DESC", new { company, visitId });
        var req = db.QueryFirstOrDefault("SELECT TOP 1 Id id,Mode mode,Amount amount,Status status,Link link,ExpiresAt expiresAt FROM dbo.SvcPaymentRequests WHERE Company=@company AND VisitId=@visitId ORDER BY Id DESC", new { company, visitId });
        var msg = req == null ? null : db.QueryFirstOrDefault("SELECT TOP 1 Event ev,Status status,CreatedAt createdAt FROM dbo.SvcMessages WHERE Company=@company AND VisitId=@visitId AND Event IN ('PaymentRequest','PaymentInvoice') ORDER BY Id DESC", new { company, visitId });
        decimal outstanding = (string)b.Status == "Invoiced" ? Outstanding(b) : 0;
        return new
        {
            enabled = s.Enabled, mode = s.Mode, modes = s.PaymentModes.Split(',', StringSplitOptions.TrimEntries), currency = (string)b.Currency, status = (string)b.Status, review = (string?)b.ReviewReason, error = (string?)b.LastError,
            subtotal = (decimal)b.Subtotal, tax = (decimal)b.Tax, total = (decimal)b.Total, covered = (decimal)b.Covered,
            invoice = b.InvoiceRef == null ? null : new { reference = (string)b.InvoiceRef, docEntry = (int?)b.SapDocEntry, docNum = (int?)b.SapDocNum, date = (DateTime?)b.InvoiceDate, total = (decimal?)b.InvoiceTotal, test = (string?)b.InvoiceMode == "Test" },
            received = (decimal)b.AmountReceived, outstanding, paymentStatus = (string)b.PaymentStatus, lines, payments, request = req, message = msg,
        };
    }

    public object Summary(IDbConnection db, string company) => db.QuerySingle(@"SELECT
        (SELECT COUNT(*) FROM dbo.SvcBilling WHERE Company=@company AND InvoiceRef IS NOT NULL) invoices,
        (SELECT ISNULL(SUM(COALESCE(InvoiceTotal,Total)),0) FROM dbo.SvcBilling WHERE Company=@company AND InvoiceRef IS NOT NULL) billed,
        (SELECT ISNULL(SUM(AmountReceived),0) FROM dbo.SvcBilling WHERE Company=@company) received,
        (SELECT ISNULL(SUM(COALESCE(InvoiceTotal,Total)-AmountReceived),0) FROM dbo.SvcBilling WHERE Company=@company AND Status='Invoiced') outstanding,
        (SELECT COUNT(*) FROM dbo.SvcPaymentRequests WHERE Company=@company AND Status IN ('Created','Sent') AND ExpiresAt>SYSUTCDATETIME()) pendingLinks,
        (SELECT COUNT(*) FROM dbo.SvcBilling WHERE Company=@company AND Status IN ('Failed','InvoicePending')) failedInvoices,
        (SELECT COUNT(*) FROM dbo.SvcBilling WHERE Company=@company AND Status='ReviewRequired') reviews,
        (SELECT COUNT(*) FROM dbo.SvcPayments WHERE Company=@company AND Status='AwaitingVerification') awaitingVerification", new { company });
}
