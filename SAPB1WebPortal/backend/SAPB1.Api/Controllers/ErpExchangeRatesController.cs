using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers;

[ApiController, Authorize, RequireErpAccess, Route("api/erp/exchange-rates"), ResponseCache(NoStore = true)]
public sealed class ErpExchangeRatesController(ErpNextGateway gw) : ControllerBase
{
    static readonly HashSet<string> Forms = new(StringComparer.Ordinal)
    {
        "Quotation", "Sales Order", "Delivery Note", "Sales Invoice",
        "Supplier Quotation", "Purchase Order", "Purchase Receipt", "Purchase Invoice"
    };

    [HttpGet]
    public async Task<IActionResult> Get(string doctype, string? currency, string? priceCurrency, string? date, CancellationToken ct)
    {
        var site = gw.Site();
        var module = ErpModules.ModuleOf(doctype);
        IActionResult Fail(string message, int status = 400) => StatusCode(status, ApiResponse<object>.Fail(message));
        if (!Forms.Contains(doctype) || module == null || !await ErpAccess.Can(HttpContext, module, ErpAction.Read)
            || !ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read))
            return Fail("This form is unavailable.", 403);
        if (site == null || string.IsNullOrWhiteSpace(site.ExternalCompany)) return Fail("Configure the ERPNext company first.");
        if ((currency?.Length ?? 0) > 12 || (priceCurrency?.Length ?? 0) > 12 ||
            !DateTime.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
            return Fail("Choose a valid currency and date.");
        try
        {
            var company = await gw.Raw(site, "Company", site.ExternalCompany, ct);
            var home = company.TryGetProperty("default_currency", out var c) ? c.GetString() : null;
            if (string.IsNullOrWhiteSpace(home)) return Fail("Set the company default currency in ERPNext.");
            async Task<decimal?> Rate(string? from)
            {
                if (string.IsNullOrWhiteSpace(from)) return null;
                if (from == home) return 1m;
                var path = "method/erpnext.setup.utils.get_exchange_rate?from_currency=" + Uri.EscapeDataString(from)
                    + "&to_currency=" + Uri.EscapeDataString(home) + "&transaction_date=" + Uri.EscapeDataString(date!);
                var result = await gw.Send(site, HttpMethod.Get, path, null, ct);
                if (!result.TryGetProperty("message", out var value)) return null;
                return decimal.TryParse(value.ToString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var rate) && rate > 0 ? rate : null;
            }
            var documentRate = await Rate(string.IsNullOrWhiteSpace(currency) ? home : currency);
            var listRate = string.IsNullOrWhiteSpace(priceCurrency) || priceCurrency == currency ? documentRate : await Rate(priceCurrency);
            return Ok(ApiResponse<object>.Ok(new { companyCurrency = home, conversionRate = documentRate, priceListRate = listRate }));
        }
        catch (ErpRejected e) { return Fail(e.Message); }
        catch (ErpUncertain e) { return Fail(e.Message, 502); }
        catch (System.Security.Cryptography.CryptographicException) { return Fail("Re-enter the ERPNext credentials."); }
    }
}
