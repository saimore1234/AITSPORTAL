using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers.Admin;

/// <summary>Site-wide ERPNext company provisioning. Never changes the portal's active company.</summary>
[ApiController, Authorize, Route("api/admin/erp/companies"), ResponseCache(NoStore = true)]
public sealed class CompanySetupController(ErpNextGateway gw) : ControllerBase
{
    public sealed record CreateInput(JsonElement Fields);

    IActionResult Fail(string message, int status = 400) =>
        StatusCode(status, ApiResponse<object>.Fail(message));

    async Task<IActionResult> Run(Func<Task<object>> work)
    {
        try { return Ok(ApiResponse<object>.Ok(await work())); }
        catch (ErpRejected e) { return Fail(e.Message); }
        catch (ErpUncertain e) { return Fail(e.Message, 502); }
        catch (ErpInvalid e) { return Fail(string.Join(" ", e.Issues)); }
        catch (System.Security.Cryptography.CryptographicException) { return Fail("Re-enter the ERPNext credentials."); }
        catch (ArgumentException e) { return Fail(e.Message); }
    }

    ErpSite Site(bool write)
    {
        var site = gw.Site();
        if (site == null || !site.Enabled || site.Mode is not ("ReadOnly" or "ReadWrite"))
            throw new ErpRejected("Enable the ERPNext integration first.", 403);
        if (write && site.Mode != "ReadWrite")
            throw new ErpRejected("Company creation requires ERPNext ReadWrite mode.", 403);
        return site;
    }

    [HttpGet("form"), RequirePermission("ServerConfiguration.View")]
    public Task<IActionResult> Form(CancellationToken ct) => Run(async () =>
    {
        var site = Site(false);
        var meta = await gw.Meta(site, "Company", ct);
        return new { fields = meta.Fields.Where(f => f.Table == "" && !f.Hidden && !f.ReadOnly && f.PermLevel == 0 && f.FetchFrom == ""), canCreate = site.Mode == "ReadWrite" };
    });

    [HttpGet("options"), RequirePermission("ServerConfiguration.View")]
    public Task<IActionResult> Options(string type, string? search, CancellationToken ct) => Run(async () =>
    {
        if (type is not ("Country" or "Currency" or "Company")) throw new ArgumentException("Unsupported lookup.");
        var site = Site(false);
        var fields = Uri.EscapeDataString("[\"name\"]");
        var path = $"resource/{type}?fields={fields}&limit_page_length=50&order_by=name%20asc";
        if (!string.IsNullOrWhiteSpace(search))
        {
            var q = search.Trim();
            if (q.Length > 100) throw new ArgumentException("Search is too long.");
            path += "&filters=" + Uri.EscapeDataString(JsonSerializer.Serialize(new[] { new[] { "name", "like", "%" + q + "%" } }));
        }
        var result = await gw.Send(site, HttpMethod.Get, path, null, ct);
        return new { names = result.GetProperty("data").EnumerateArray().Select(x => x.GetProperty("name").GetString()).ToArray() };
    });

    [HttpGet("charts"), RequirePermission("ServerConfiguration.View")]
    public Task<IActionResult> Charts(string country, CancellationToken ct) => Run(async () =>
    {
        if (string.IsNullOrWhiteSpace(country) || country.Length > 100) throw new ArgumentException("Select a country first.");
        var result = await gw.Send(Site(false), HttpMethod.Get,
            "method/erpnext.accounts.doctype.account.chart_of_accounts.chart_of_accounts.get_charts_for_country?with_standard=1&country=" +
            Uri.EscapeDataString(country.Trim()), null, ct);
        return new { names = result.GetProperty("message").EnumerateArray().Select(x => x.GetString()).ToArray() };
    });

    [HttpGet, RequirePermission("ServerConfiguration.View")]
    public Task<IActionResult> List(string? search, int start = 0, CancellationToken ct = default) => Run(async () =>
    {
        var site = Site(false);
        var meta = await gw.Meta(site, "Company", ct);
        var page = await gw.List(site, meta, ["name", "abbr", "country", "default_currency"], null,
            search is { Length: > 100 } ? throw new ArgumentException("Search is too long.") : search,
            null, "name asc", Math.Max(0, start), 25, ct);
        return new { rows = page.Rows, more = page.More };
    });

    [HttpGet("{name}"), RequirePermission("ServerConfiguration.View")]
    public Task<IActionResult> Detail(string name, CancellationToken ct) => Run(async () =>
    {
        if (string.IsNullOrWhiteSpace(name) || name.Length > 140) throw new ArgumentException("Invalid company name.");
        var site = Site(false);
        var meta = await gw.Meta(site, "Company", ct);
        var doc = await gw.Raw(site, "Company", name, ct);
        return new { fields = ErpPayload.Redact(meta, doc) };
    });

    [HttpPut("{name}"), RequirePermission("ServerConfiguration.Edit")]
    public Task<IActionResult> Update(string name, CreateInput input, CancellationToken ct) => Run(async () =>
    {
        if (string.IsNullOrWhiteSpace(name) || name.Length > 140 || input.Fields.ValueKind != JsonValueKind.Object)
            throw new ArgumentException("Invalid company details.");
        var site = Site(true);
        var meta = await gw.Meta(site, "Company", ct);
        var current = await gw.Raw(site, "Company", name, ct);
        var body = ErpPayload.Build(meta, input.Fields, false, "", current, null, null);
        // Company names and abbreviations have dedicated ERPNext rename workflows.
        body.Remove("company_name"); body.Remove("abbr");
        if (body.Count > 0) await gw.Update(site, "Company", name, body, ct);
        return new { name };
    });

    [HttpPost, RequirePermission("ServerConfiguration.Edit")]
    public Task<IActionResult> Create(CreateInput input, CancellationToken ct) => Run(async () =>
    {
        var site = Site(true);
        if (input.Fields.ValueKind != JsonValueKind.Object) throw new ArgumentException("Enter company details.");
        var meta = await gw.Meta(site, "Company", ct);
        var allowed = meta.Fields.Where(f => f.Table == "" && !f.Hidden && !f.ReadOnly && f.PermLevel == 0 && f.FetchFrom == "" &&
            f.Type is not ("Table" or "Table MultiSelect")).ToDictionary(f => f.Key);
        var values = new Dictionary<string, object?>();
        foreach (var p in input.Fields.EnumerateObject())
        {
            if (!allowed.ContainsKey(p.Name) || p.Value.ValueKind is JsonValueKind.Array or JsonValueKind.Object)
                throw new ArgumentException("Unsupported company field: " + p.Name);
            values[p.Name] = p.Value.Clone();
        }
        string Text(string k) => input.Fields.TryGetProperty(k, out var v) ? v.ToString().Trim() : "";
        foreach (var k in new[] { "company_name", "abbr", "country", "default_currency" })
            if (Text(k).Length == 0) throw new ArgumentException("Complete company name, abbreviation, country and currency.");
        if (Text("abbr").Length > 5) throw new ArgumentException("Use an abbreviation of up to five characters.");
        var result = await gw.Create(site, "Company", values, ct);
        return new { name = result.GetProperty("name").GetString() };
    });
}
