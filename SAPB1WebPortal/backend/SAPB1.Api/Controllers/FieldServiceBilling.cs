using System.Text;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Services.Field;

namespace SAPB1.Api.Controllers;

// Billing & payment on a service call. The invoice itself lives in the existing Sales Invoice module; these endpoints prepare it, hand it over and collect against it.
public sealed partial class FieldServiceController
{
    public record PayInput(string Mode, bool? Send);
    public record ManualPay(string Mode, decimal Amount, string Reference);
    public record BillingSettingsInput(bool Enabled, string Mode, string Currency, decimal? DefaultTaxPercent, string? DefaultTaxCode, string? VisitChargeItemCode, decimal? VisitCharge, string? LabourItemCode,
        decimal? LabourRatePerHour, string? ServiceItemCode, string? SpareItemCode, string? Warehouse, string PaymentModes, string? UpiVpa, string? UpiPayee, string? PaymentLinkBase, int? PaymentLinkHours);

    private IActionResult Refused(PaymentRefused e) => new ObjectResult(ApiResponse<object>.Fail(e.Message)) { StatusCode = e.Status };

    /// <summary>Only the assigned technician, or someone who assigns / approves service work, may act on the call's billing.</summary>
    private async Task<bool> MayAct(int id, bool approve = false)
    {
        var access = await RoleAccessResolver.ResolveAsync(HttpContext);
        if (access == null) return false;
        if (approve) return access.Allows("Service", null, "Approve");
        if (access.Allows("Service", null, "Assign") || access.Allows("Service", null, "Approve")) return true;
        if (access.Allows("Service", null, "Edit") != true) return false;
        using var db = delivery.Connect();
        return db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id AND Technician=@Me", new { Company, id, Me }) > 0;
    }

    [HttpGet("{id:int}/billing")]
    public async Task<IActionResult> Billing(int id)
    {
        using var db = delivery.Connect();
        var visible = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id });
        if (visible == 0) return NotFound();
        if (!await MayAct(id) && !await MayAct(id, true))
        {
            var a = await RoleAccessResolver.ResolveAsync(HttpContext);
            if (a?.Allows("Service", null, "View") != true) return Forbid();
        }
        var view = pay.View(db, Company, id);
        return view == null ? OkData(new { enabled = false }) : OkData(view);
    }

    /// <summary>The estimate shown to the technician and customer before the completion code is requested.</summary>
    [HttpPost("{id:int}/billing/estimate")]
    public async Task<IActionResult> BillingEstimate(int id)
    {
        if (!await MayAct(id)) return Forbid();
        using var db = delivery.Connect();
        db.Open();
        using var tx = db.BeginTransaction();
        var e = billing.Estimate(db, tx, Company, id, Me);
        tx.Commit();
        return OkData(e ?? new { enabled = false });
    }

    [HttpPost("{id:int}/billing/invoice/retry")]
    public async Task<IActionResult> BillingRetry(int id)
    {
        if (!await MayAct(id, true)) return Forbid();
        var (status, message) = await billing.InvoiceAsync(Company, id, Me, true);
        return OkData(new { status, message });
    }

    /// <summary>Authorised billing review: recalculate after prices, tax or coverage were corrected.</summary>
    [HttpPost("{id:int}/billing/recalculate")]
    public async Task<IActionResult> BillingRecalculate(int id)
    {
        if (!await MayAct(id, true)) return Forbid();
        using var db = delivery.Connect();
        var s = billing.Settings(db, Company);
        var cur = db.QueryFirstOrDefault("SELECT Status,SapDocEntry,InvoiceRef FROM dbo.SvcBilling WHERE Company=@Company AND VisitId=@id", new { Company, id });
        if (cur != null && ((string?)cur.InvoiceRef != null)) return Error("The invoice already exists and cannot be recalculated.");
        if (db.ExecuteScalar<string>("SELECT State FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id }) != "Closed") return Error("Recalculate after the call is closed.");
        if (db.State != System.Data.ConnectionState.Open) db.Open();
        db.Execute("UPDATE dbo.SvcBilling SET Status='Estimated' WHERE Company=@Company AND VisitId=@id AND Status IN ('ReviewRequired','Failed','InvoicePending')", new { Company, id });
        await billing.AfterClosureAsync(Company, id, Me);
        return OkData(pay.View(db, Company, id) ?? new { enabled = s.Enabled });
    }

    [HttpPost("{id:int}/billing/pay")]
    public async Task<IActionResult> InitiatePayment(int id, PayInput input)
    {
        if (!await MayAct(id)) return Forbid();
        try
        {
            var r = pay.Initiate(Company, id, input.Mode, Me, input.Send ?? true);
            await delivery.Process(Company);
            return OkData(r);
        }
        catch (PaymentRefused e) { return Refused(e); }
    }

    [HttpGet("{id:int}/billing/qr.png")]
    public async Task<IActionResult> PaymentQr(int id)
    {
        if (!await MayAct(id) && !await MayAct(id, true)) return Forbid();
        using var db = delivery.Connect();
        var rid = db.ExecuteScalar<long?>("SELECT TOP 1 Id FROM dbo.SvcPaymentRequests WHERE Company=@Company AND VisitId=@id AND Status IN ('Created','Sent') AND ExpiresAt>SYSUTCDATETIME() ORDER BY Id DESC", new { Company, id });
        var png = rid == null ? null : ServicePayments.RequestQr(db, Company, rid.Value);
        if (png == null) return NotFound();
        Response.Headers["Cache-Control"] = "private, no-store";
        return File(png, "image/png");
    }

    [HttpPost("{id:int}/billing/payments/record")]
    public async Task<IActionResult> RecordPayment(int id, ManualPay input)
    {
        if (!await MayAct(id)) return Forbid();
        try { return OkData(pay.RecordManual(Company, id, input.Mode, input.Amount, input.Reference, Me)); }
        catch (PaymentRefused e) { return Refused(e); }
    }

    [HttpPost("billing/payments/{paymentId:long}/{decision}")]
    public async Task<IActionResult> VerifyPayment(long paymentId, string decision)
    {
        var access = await RoleAccessResolver.ResolveAsync(HttpContext);
        if (access?.Allows("Service", null, "Approve") != true || decision is not ("verify" or "reject")) return Forbid();
        try { return OkData(pay.Verify(Company, paymentId, decision == "verify", Me)); }
        catch (PaymentRefused e) { return Refused(e); }
    }

    [HttpGet("{id:int}/billing/invoice.pdf")]
    public async Task<IActionResult> InvoicePdf(int id)
    {
        if (!await MayAct(id) && !await MayAct(id, true)) return Forbid();
        using var db = delivery.Connect();
        var pdf = ServicePayments.InvoicePdf(db, Company, id);
        if (pdf == null) return NotFound();
        Response.Headers["Cache-Control"] = "private, no-store";
        return File(pdf, "application/pdf", $"service-invoice-{id}.pdf");
    }

    [HttpGet("billing/receipts/{paymentId:long}.pdf")]
    public async Task<IActionResult> ReceiptPdf(long paymentId)
    {
        using var db = delivery.Connect();
        var visit = db.ExecuteScalar<int?>("SELECT VisitId FROM dbo.SvcPayments WHERE Company=@Company AND Id=@paymentId", new { Company, paymentId });
        if (visit == null || (!await MayAct(visit.Value) && !await MayAct(visit.Value, true))) return Forbid();
        var pdf = ServicePayments.ReceiptPdf(db, Company, paymentId);
        return pdf == null ? NotFound() : File(pdf, "application/pdf", $"payment-receipt-{paymentId}.pdf");
    }

    [HttpPost("{id:int}/billing/resend")]
    public async Task<IActionResult> ResendPaymentMessage(int id)
    {
        if (!await MayAct(id)) return Forbid();
        using var db = delivery.Connect();
        var m = db.QueryFirstOrDefault("SELECT Mode FROM dbo.SvcPaymentRequests WHERE Company=@Company AND VisitId=@id AND Status IN ('Created','Sent') AND ExpiresAt>SYSUTCDATETIME() ORDER BY Id DESC", new { Company, id });
        if (m == null) return Error("Initiate a payment first.");
        try { var r = pay.Initiate(Company, id, (string)m.Mode, Me, true); await delivery.Process(Company); return OkData(r); }
        catch (PaymentRefused e) { return Refused(e); }
    }

    // ---- documents: Service Call -> Sales Invoice -> Incoming Payment, both ways ------------------------------------------------------

    [HttpGet("billing/by-invoice/{docEntry:int}")]
    public async Task<IActionResult> ByInvoice(int docEntry)
    {
        using var db = delivery.Connect();
        var r = db.QueryFirstOrDefault("SELECT b.VisitId id,v.Number number FROM dbo.SvcBilling b JOIN dbo.SvcVisits v ON v.Company=b.Company AND v.Id=b.VisitId WHERE b.Company=@Company AND b.SapDocEntry=@docEntry", new { Company, docEntry });
        if (r == null) return OkData(new { found = false });
        if (!await MayAct((int)r.id) && !await MayAct((int)r.id, true)) return Forbid();
        return OkData(new { found = true, id = (int)r.id, number = (string)r.number });
    }

    [HttpGet("billing/by-payment/{docEntry:int}")]
    public async Task<IActionResult> ByPayment(int docEntry)
    {
        using var db = delivery.Connect();
        var r = db.QueryFirstOrDefault(@"SELECT p.VisitId id,v.Number number,b.SapDocEntry invoiceDocEntry,b.InvoiceRef invoice FROM dbo.SvcPayments p JOIN dbo.SvcBilling b ON b.Company=p.Company AND b.VisitId=p.VisitId
            JOIN dbo.SvcVisits v ON v.Company=p.Company AND v.Id=p.VisitId WHERE p.Company=@Company AND p.IncomingPaymentDocEntry=@docEntry", new { Company, docEntry });
        if (r == null) return OkData(new { found = false });
        if (!await MayAct((int)r.id) && !await MayAct((int)r.id, true)) return Forbid();
        return OkData(new { found = true, id = (int)r.id, number = (string)r.number, invoiceDocEntry = (int?)r.invoiceDocEntry, invoice = (string)r.invoice });
    }

    // ---- control tower & settings ----------------------------------------------------------------------------------------------------

    [HttpGet("billing/summary")]
    public async Task<IActionResult> BillingSummary()
    {
        var access = await RoleAccessResolver.ResolveAsync(HttpContext);
        if (access?.Allows("Service", null, "Assign") != true && access?.Allows("Service", null, "Approve") != true) return Forbid();
        using var db = delivery.Connect();
        var s = billing.Settings(db, Company);
        return OkData(new { enabled = s.Enabled, mode = s.Mode, kpi = pay.Summary(db, Company) });
    }

    [HttpGet("billing/settings"), RequirePermission("Service.Masters")]
    public IActionResult GetBillingSettings() { using var db = delivery.Connect(); return OkData(billing.Settings(db, Company)); }

    [HttpPut("billing/settings"), RequirePermission("Service.Masters")]
    public Task<IActionResult> SaveBillingSettings(BillingSettingsInput i) => Write((db, tx) =>
    {
        Check(i.Mode is "Live" or "Test", "Mode must be Live or Test.");
        Check(i.Currency?.Length == 3, "Currency must be a 3-letter code.");
        var modes = (i.PaymentModes ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        Check(modes.Length > 0 && modes.All(m => m is "Gateway" or "UpiQr" or "Cash" or "Credit" or "Test"), "Payment modes are not valid.");
        Check(i.Mode == "Test" || !modes.Contains("Test"), "Test payments can only be enabled while billing is in test mode.");
        Check(i.DefaultTaxPercent is null or (>= 0 and <= 100), "Tax percent must be between 0 and 100.");
        db.Execute(@"MERGE dbo.SvcBillingSettings t USING (SELECT @Company c) s ON t.Company=s.c WHEN MATCHED THEN UPDATE SET Enabled=@Enabled,Mode=@Mode,Currency=@Currency,DefaultTaxPercent=@DefaultTaxPercent,DefaultTaxCode=@DefaultTaxCode,
              VisitChargeItemCode=@VisitChargeItemCode,VisitCharge=@VisitCharge,LabourItemCode=@LabourItemCode,LabourRatePerHour=@LabourRatePerHour,ServiceItemCode=@ServiceItemCode,SpareItemCode=@SpareItemCode,Warehouse=@Warehouse,PaymentModes=@PaymentModes,
              UpiVpa=@UpiVpa,UpiPayee=@UpiPayee,PaymentLinkBase=@PaymentLinkBase,PaymentLinkHours=@hours,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME()
            WHEN NOT MATCHED THEN INSERT(Company,Enabled,Mode,Currency,DefaultTaxPercent,DefaultTaxCode,VisitChargeItemCode,VisitCharge,LabourItemCode,LabourRatePerHour,ServiceItemCode,SpareItemCode,Warehouse,PaymentModes,UpiVpa,UpiPayee,PaymentLinkBase,PaymentLinkHours,UpdatedBy,UpdatedAt)
              VALUES(@Company,@Enabled,@Mode,@Currency,@DefaultTaxPercent,@DefaultTaxCode,@VisitChargeItemCode,@VisitCharge,@LabourItemCode,@LabourRatePerHour,@ServiceItemCode,@SpareItemCode,@Warehouse,@PaymentModes,@UpiVpa,@UpiPayee,@PaymentLinkBase,@hours,@Me,SYSUTCDATETIME());",
            new { Company, Me, i.Enabled, i.Mode, i.Currency, i.DefaultTaxPercent, i.DefaultTaxCode, i.VisitChargeItemCode, i.VisitCharge, i.LabourItemCode, i.LabourRatePerHour, i.ServiceItemCode, i.SpareItemCode, i.Warehouse, PaymentModes = string.Join(',', modes), i.UpiVpa, i.UpiPayee, i.PaymentLinkBase, hours = i.PaymentLinkHours ?? 48 }, tx);
        return OkData(new { saved = true });
    });
}

/// <summary>Payment notifications from a gateway (or the test provider). Anonymous by design: every request must carry a valid HMAC signature.</summary>
[ApiController, AllowAnonymous, Route("api/service-payments")]
public sealed class ServicePaymentsController(ServicePayments pay, ServiceDelivery delivery) : ControllerBase
{
    public record Notification(string Token, string TxnId, decimal Amount, string Currency, string Reference, string Status);

    [HttpPost("webhook/{provider}")]
    public async Task<IActionResult> Webhook(string provider)
    {
        if (!pay.WebhookEnabled) return StatusCode(503, ApiResponse<object>.Fail("Payment notifications are not configured."));
        if (provider is not ("Test" or "Gateway")) return NotFound();
        string body;
        using (var reader = new StreamReader(Request.Body, Encoding.UTF8)) body = await reader.ReadToEndAsync();
        if (body.Length > 8000) return BadRequest();
        var given = Request.Headers["X-Signature"].ToString();
        var secret = HttpContext.RequestServices.GetRequiredService<IConfiguration>()["ServicePayments:WebhookSecret"]!;
        var expected = ServicePayments.Sign(secret, body);
        if (given.Length != expected.Length || !System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(given), Encoding.ASCII.GetBytes(expected)))
            return Unauthorized(ApiResponse<object>.Fail("Invalid signature."));
        Notification? n;
        try { n = JsonSerializer.Deserialize<Notification>(body, new JsonSerializerOptions(JsonSerializerDefaults.Web)); } catch { return BadRequest(); }
        if (n == null || string.IsNullOrWhiteSpace(n.Token) || string.IsNullOrWhiteSpace(n.TxnId) || n.TxnId.Length > 80) return BadRequest();
        try
        {
            var (result, detail) = pay.Confirm("", provider, n.Token, n.TxnId, n.Amount, n.Currency ?? "", n.Reference ?? "", n.Status ?? "", provider);
            await delivery.Process(null);
            return Ok(ApiResponse<object>.Ok(new { result, detail }));
        }
        catch (PaymentRefused e) { return StatusCode(e.Status, ApiResponse<object>.Fail(e.Message)); }
    }

    /// <summary>Test mode only: stands in for the gateway so the whole flow can be tried without money. Refused for any request that is not a test request on a test invoice.</summary>
    [HttpPost("test-pay/{token}")]
    public async Task<IActionResult> TestPay(string token, [FromQuery] decimal? amount)
    {
        if (token.Length != 32) return NotFound();
        using var db = delivery.Connect();
        var r = db.QueryFirstOrDefault(@"SELECT r.Company,r.Amount,r.Currency,r.InvoiceRef,r.Mode,r.Status,b.InvoiceMode FROM dbo.SvcPaymentRequests r JOIN dbo.SvcBilling b ON b.Company=r.Company AND b.VisitId=r.VisitId WHERE r.Token=@token", new { token });
        if (r == null) return NotFound();
        if ((string)r.Mode != "Test" || (string?)r.InvoiceMode != "Test") return StatusCode(403, ApiResponse<object>.Fail("Only test payments can be simulated."));
        try
        {
            var (result, detail) = pay.Confirm((string)r.Company, "Test", token, "TEST-" + Guid.NewGuid().ToString("N")[..12], amount ?? (decimal)r.Amount, (string)r.Currency, (string)r.InvoiceRef, "captured", "Test");
            await delivery.Process(null);
            return Ok(ApiResponse<object>.Ok(new { result, detail }));
        }
        catch (PaymentRefused e) { return StatusCode(e.Status, ApiResponse<object>.Fail(e.Message)); }
    }

    /// <summary>The page behind the payment link: the amount and status only, nothing else about the customer.</summary>
    [HttpGet("link/{token}")]
    public IActionResult Link(string token)
    {
        if (token.Length != 32) return NotFound();
        using var db = delivery.Connect();
        var r = db.QueryFirstOrDefault(@"SELECT r.Mode mode,r.Amount amount,r.Currency currency,r.InvoiceRef invoice,r.Status status,r.ExpiresAt expiresAt,v.Number number FROM dbo.SvcPaymentRequests r JOIN dbo.SvcVisits v ON v.Company=r.Company AND v.Id=r.VisitId WHERE r.Token=@token", new { token });
        if (r == null) return NotFound();
        var expired = (DateTime)r.expiresAt <= DateTime.UtcNow;
        return Ok(ApiResponse<object>.Ok(new { r.mode, r.amount, r.currency, r.invoice, r.number, status = expired && (string)r.status is "Created" or "Sent" ? "Expired" : (string)r.status, testable = (string)r.mode == "Test" }));
    }
}
