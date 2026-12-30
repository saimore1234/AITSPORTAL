using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Caching.Memory;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Services.Erp;

/// <summary>
/// The single backend door to ERPNext. Reuses the encrypted credentials saved under Administration → ERPNext.
/// Credentials are decrypted only inside <see cref="Send"/>, never logged and never returned. All calls go through the
/// "PortalErpNext" HttpClient, which refuses private/loopback addresses unless approved in configuration.
/// </summary>
public sealed partial class ErpNextGateway(IPortalConnectionFactory portal, ICompanyContext context, IDataProtectionProvider keys,
    IHttpClientFactory clients, IMemoryCache cache)
{
    static readonly ConcurrentDictionary<string, int> Epoch = new();
    public string Company => context.CompanyCode;
    public string Actor => context.Username;

    // ---------- connection + switches ----------
    public ErpSite? Site()
    {
        using var db = portal.CreateConnection();
        return db.QuerySingleOrDefault<ErpSite>(
            "SELECT Origin,LoginName,ExternalCompany,ProtectedToken,Enabled,Mode FROM dbo.PortalErpNext WHERE Company=@Company", new { Company });
    }

    public ModuleFlags Flags(string module)
    {
        using var db = portal.CreateConnection();
        var f = db.QuerySingleOrDefault<ModuleFlags>(
            "SELECT CanRead [Read],CanCreate [Create],CanUpdate [Update],CanSubmit [Submit] FROM dbo.PortalErpModule WHERE Company=@Company AND Module=@module",
            new { Company, module });
        return f ?? ModuleFlags.None;
    }

    // ---------- transport ----------
    internal async Task<JsonElement> Send(ErpSite site, HttpMethod method, string path, object? body, CancellationToken ct)
    {
        using var client = clients.CreateClient("PortalErpNext");
        using var req = new HttpRequestMessage(method, site.Origin + "/api/" + path);
        var protector = keys.CreateProtector("Portal.ErpNext.v1", Company, site.Origin, site.LoginName);
        req.Headers.Authorization = new("token", protector.Unprotect(site.ProtectedToken));
        req.Headers.Accept.ParseAdd("application/json");
        if (body != null) req.Content = JsonContent.Create(body);
        HttpResponseMessage res;
        try { res = await client.SendAsync(req, ct); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { throw new ErpUncertain("ERPNext did not answer in time."); }
        catch (HttpRequestException) { throw new ErpUncertain("ERPNext could not be reached."); }
        using (res)
        {
            var text = await res.Content.ReadAsStringAsync(ct);
            var code = (int)res.StatusCode;
            if (res.IsSuccessStatusCode)
            {
                try { using var d = JsonDocument.Parse(text); return d.RootElement.Clone(); }
                catch (JsonException) { throw new ErpUncertain("ERPNext returned an unreadable response."); }
            }
            var why = Explain(text, code);
            // 4xx (except busy/timeout) is a definite refusal. Everything else leaves the outcome unknown.
            if (code is >= 400 and < 500 && code is not (408 or 429)) throw new ErpRejected(why, code);
            throw new ErpUncertain(why);
        }
    }

    static readonly Regex Tags = new("<[^>]+>", RegexOptions.Compiled);
    static readonly Regex Spaces = new(@"\s+", RegexOptions.Compiled);
    static string Plain(string s)
    {
        s = Spaces.Replace(Tags.Replace(WebUtility.HtmlDecode(s ?? ""), " "), " ").Trim();
        return s.Length > 400 ? s[..400] + "…" : s;
    }

    /// <summary>Turns a Frappe error body into one short, safe sentence (no stack traces, no URLs, no internals).</summary>
    public static string Explain(string body, int status)
    {
        var parts = new List<string>();
        try
        {
            using var d = JsonDocument.Parse(body);
            var r = d.RootElement;
            if (r.ValueKind == JsonValueKind.Object)
            {
                // Frappe may include informational messages alongside a validation
                // exception. Report the exception first so notices cannot hide it.
                if (r.TryGetProperty("exception", out var ex) && ex.ValueKind == JsonValueKind.String)
                {
                    var line = (ex.GetString() ?? "").Split('\n')[0];
                    var i = line.IndexOf(':');
                    if (i >= 0 && i < 180) parts.Add(Plain(line[(i + 1)..]));
                }
                if (parts.Count == 0 && r.TryGetProperty("_server_messages", out var sm) && sm.ValueKind == JsonValueKind.String)
                {
                    using var arr = JsonDocument.Parse(sm.GetString()!);
                    foreach (var item in arr.RootElement.EnumerateArray())
                    {
                        var s = item.ValueKind == JsonValueKind.String ? item.GetString() ?? "" : item.ToString();
                        try { using var m = JsonDocument.Parse(s); if (m.RootElement.TryGetProperty("message", out var mm)) parts.Add(Plain(mm.ToString())); }
                        catch (JsonException) { parts.Add(Plain(s)); }
                    }
                }
                if (parts.Count == 0 && r.TryGetProperty("message", out var msg) && msg.ValueKind == JsonValueKind.String) parts.Add(Plain(msg.GetString() ?? ""));
            }
        }
        catch (JsonException) { }
        parts = parts.Where(p => p.Length > 0).Distinct().Take(3).ToList();
        var detail = parts.Count > 0 ? string.Join(" ", parts) : "";
        var lead = status switch
        {
            401 => "ERPNext rejected the API credentials.",
            403 => "The ERPNext API user does not have permission for this.",
            404 => "ERPNext could not find that record or document type.",
            409 => "ERPNext reports a conflict or duplicate.",
            417 or 422 or 400 => "ERPNext validation failed.",
            429 => "ERPNext is busy. Retry shortly.",
            >= 500 => "ERPNext had a server error.",
            _ => "ERPNext did not accept the request."
        };
        return detail.Length == 0 ? lead : $"{lead} {detail}";
    }

    static string Json(object v) => Uri.EscapeDataString(JsonSerializer.Serialize(v));
    static string Dt(string doctype) => Uri.EscapeDataString(doctype);

    // ---------- health ----------
    public async Task<JsonElement> Identity(ErpSite site, CancellationToken ct) => await Send(site, HttpMethod.Get, "method/frappe.auth.get_logged_user", null, ct);

    public async Task<string?> Version(ErpSite site, CancellationToken ct)
    {
        try
        {
            var r = await Send(site, HttpMethod.Get, "method/frappe.utils.change_log.get_versions", null, ct);
            if (r.TryGetProperty("message", out var m) && m.ValueKind == JsonValueKind.Object)
            {
                var parts = new List<string>();
                foreach (var app in new[] { "erpnext", "frappe" })
                    if (m.TryGetProperty(app, out var a) && a.TryGetProperty("version", out var v)) parts.Add($"{app} {v}");
                return parts.Count > 0 ? string.Join(" · ", parts) : null;
            }
        }
        catch (ErpRejected) { }
        return null;
    }

    // ---------- metadata ----------
    static readonly HashSet<string> Writable = new(StringComparer.Ordinal)
    {
        "Data","Link","Dynamic Link","Select","Date","Datetime","Time","Check","Text","Small Text","Long Text","Text Editor","Int","Float",
        "Percent","Currency","Phone","Duration","Autocomplete","Rating","HTML Editor","Color","Markdown Editor"
    };
    static readonly HashSet<string> Layout = new(StringComparer.Ordinal)
        { "Section Break", "Column Break", "Tab Break", "HTML", "Heading", "Fold", "Button", "Read Only", "Image" };
    static readonly HashSet<string> System = new(StringComparer.Ordinal)
    {
        "name","owner","creation","modified","modified_by","docstatus","idx","doctype","amended_from","parent","parenttype","parentfield","lft","rgt","old_parent"
    };
    static readonly string[] MarkerCandidates = ["remarks", "description", "notes", "terms", "message_for_supplier"];

    static string P(JsonElement x, string n) => x.ValueKind == JsonValueKind.Object && x.TryGetProperty(n, out var p) && p.ValueKind != JsonValueKind.Null ? p.ToString() : "";

    public async Task<ErpMeta> Meta(ErpSite site, string doctype, CancellationToken ct, bool refresh = false)
    {
        var epoch = Epoch.GetOrAdd(Company, 0);
        var key = ("erp-meta", Company, site.Origin, site.LoginName, doctype, epoch);
        if (!refresh && cache.TryGetValue(key, out ErpMeta? hit) && hit != null) return hit;
        var json = await Send(site, HttpMethod.Get, "method/frappe.desk.form.load.getdoctype?with_parent=1&doctype=" + Dt(doctype), null, ct);
        if (!json.TryGetProperty("docs", out var docsEl) || docsEl.ValueKind != JsonValueKind.Array) throw new ErpRejected("ERPNext returned no field definitions for " + doctype + ".", 404);
        var docs = docsEl.EnumerateArray().ToList();
        var fields = new List<ErpField>();
        var unsupported = new List<string>();
        var main = docs.FirstOrDefault(x => P(x, "name") == doctype);
        if (main.ValueKind != JsonValueKind.Object) throw new ErpRejected("ERPNext returned no field definitions for " + doctype + ".", 404);

        void Read(string dt, string table)
        {
            var doc = docs.FirstOrDefault(x => P(x, "name") == dt);
            if (doc.ValueKind != JsonValueKind.Object || !doc.TryGetProperty("fields", out var fs)) return;
            var section = "Details";
            foreach (var f in fs.EnumerateArray())
            {
                string k = P(f, "fieldname"), t = P(f, "fieldtype"), label = P(f, "label"), opts = P(f, "options");
                if (t is "Section Break" or "Tab Break") { if (label != "") section = label; continue; }
                if (Layout.Contains(t) || k == "" || k.StartsWith('_') || System.Contains(k)) continue;
                int perm = int.TryParse(P(f, "permlevel"), out var pl) ? pl : 0;
                bool ro = P(f, "read_only") == "1", hid = P(f, "hidden") == "1";
                if (t is "Table" or "Table MultiSelect")
                {
                    if (table != "") { unsupported.Add($"{doctype}.{table}.{k} (nested table)"); continue; }
                    var before = fields.Count;
                    Read(opts, k);
                    if (fields.Count > before) fields.Add(new(k, label != "" ? label : k, t, opts, "", P(f, "reqd") == "1", ro, hid, P(f, "depends_on"), "", P(f, "is_custom_field") == "1", section, "", perm));
                    continue;
                }
                if (!Writable.Contains(t)) { if (!ro && !hid) unsupported.Add($"{(table == "" ? doctype : doctype + "." + table)}.{k} ({t})"); continue; }
                fields.Add(new(k, label != "" ? label : k, t, opts, P(f, "default"), P(f, "reqd") == "1", ro, hid, P(f, "depends_on"),
                    P(f, "fetch_from"), P(f, "is_custom_field") == "1", section, table, perm));
            }
        }
        Read(doctype, "");
        // Prompt names are supplied by the user and are not ordinary DocFields.
        if (doctype == "Operation" && string.Equals(P(main, "autoname"), "Prompt", StringComparison.OrdinalIgnoreCase))
            fields.Insert(0, new ErpField("__prompt_name", "Operation Name", "Data", "", "", true, false,
                false, "", "", false, "Details", "", 0));
        var series = fields.FirstOrDefault(f => f.Table == "" && f.Key == "naming_series")?.Options
            .Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries) ?? [];
        string? marker = MarkerCandidates.FirstOrDefault(c => fields.Any(f => f.Table == "" && f.Key == c && !f.ReadOnly && !f.Hidden && f.Type is "Text" or "Small Text" or "Long Text" or "Text Editor"));
        var meta = new ErpMeta(doctype, P(main, "is_submittable") == "1", P(main, "title_field"), P(main, "autoname"), fields, unsupported.Distinct().ToList(), series, marker);
        return cache.Set(key, meta, TimeSpan.FromMinutes(10));
    }

    public void RefreshMetadata() => Epoch.AddOrUpdate(Company, 1, (_, v) => v + 1);

    // ---------- documents ----------
    static readonly HashSet<string> Ops = new(StringComparer.OrdinalIgnoreCase) { "=", "!=", ">", "<", ">=", "<=", "like", "not like", "in", "not in", "is", "between" };
    static readonly Regex OrderRx = new(@"^[a-z_][a-z0-9_]*\s(asc|desc)$", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    static bool Known(ErpMeta m, string f) => f is "name" or "modified" or "creation" or "docstatus" || m.Fields.Any(x => x.Table == "" && x.Key == f);

    public sealed record Page(IReadOnlyList<Dictionary<string, string>> Rows, bool More, int Start);

    /// <summary>Paged, server-side filtered list. Only whitelisted fields/operators are forwarded; results are limited to the mapped ERPNext company.</summary>
    public async Task<Page> List(ErpSite site, ErpMeta meta, IEnumerable<string>? columns, IEnumerable<string[]>? filters, string? search,
        string? since, string? orderBy, int start, int size, CancellationToken ct)
    {
        size = Math.Clamp(size, 1, 100); start = Math.Max(0, start);
        var cols = (columns ?? []).Where(c => Known(meta, c)).Distinct().ToList();
        if (cols.Count == 0) cols = new[] { "name", "modified", "docstatus" }.Concat(meta.Fields.Where(f => f.Table == "" && f.Type is "Link" or "Data" or "Select" or "Date" or "Currency" && !f.Hidden).Select(f => f.Key).Take(6)).Distinct().ToList();
        if (!cols.Contains("name")) cols.Insert(0, "name");
        var flt = new List<object[]>();
        foreach (var f in filters ?? [])
        {
            if (f.Length != 3 || !Known(meta, f[0]) || !Ops.Contains(f[1])) throw new ErpInvalid([$"Filter on '{f.ElementAtOrDefault(0)}' is not allowed."]);
            flt.Add([f[0], f[1].ToLowerInvariant(), f[2]]);
        }
        if (!string.IsNullOrEmpty(since)) flt.Add(["modified", ">", since]);
        if (meta.Fields.Any(f => f.Table == "" && f.Key == "company") && site.ExternalCompany != "") flt.Add(["company", "=", site.ExternalCompany]);
        var path = $"resource/{Dt(meta.Doctype)}?fields={Json(cols)}&limit_start={start}&limit_page_length={size + 1}";
        if (flt.Count > 0) path += "&filters=" + Json(flt);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var like = "%" + search.Trim().Replace("%", "") + "%";
            var or = new List<object[]> { new object[] { "name", "like", like } };
            if (meta.TitleField != "" && Known(meta, meta.TitleField)) or.Add([meta.TitleField, "like", like]);
            path += "&or_filters=" + Json(or);
        }
        var order = !string.IsNullOrEmpty(orderBy) && OrderRx.IsMatch(orderBy) && Known(meta, orderBy.Split(' ')[0]) ? orderBy : "modified desc";
        path += "&order_by=" + Uri.EscapeDataString(order);
        var r = await Send(site, HttpMethod.Get, path, null, ct);
        var rows = r.TryGetProperty("data", out var d) && d.ValueKind == JsonValueKind.Array
            ? d.EnumerateArray().Select(x => cols.ToDictionary(c => c, c => P(x, c))).ToList() : [];
        return new(rows.Take(size).ToList(), rows.Count > size, start);
    }

    /// <summary>One document with restricted fields (passwords, system internals) removed and the company boundary enforced.</summary>
    public async Task<JsonElement> Get(ErpSite site, ErpMeta meta, string name, CancellationToken ct)
    {
        var r = await Send(site, HttpMethod.Get, $"resource/{Dt(meta.Doctype)}/{Uri.EscapeDataString(name)}", null, ct);
        var doc = r.GetProperty("data");
        if (site.ExternalCompany != "" && meta.Fields.Any(f => f.Table == "" && f.Key == "company")
            && P(doc, "company") != "" && P(doc, "company") != site.ExternalCompany)
            throw new ErpRejected("That record belongs to a different ERPNext company.", 404);
        return doc;
    }

    public async Task<JsonElement> Raw(ErpSite site, string doctype, string name, CancellationToken ct)
    {
        var r = await Send(site, HttpMethod.Get, $"resource/{Dt(doctype)}/{Uri.EscapeDataString(name)}", null, ct);
        return r.GetProperty("data");
    }

    public async Task<JsonElement> Create(ErpSite site, string doctype, object payload, CancellationToken ct)
    {
        var r = await Send(site, HttpMethod.Post, "resource/" + Dt(doctype), payload, ct);
        return r.GetProperty("data");
    }

    public async Task<JsonElement> Update(ErpSite site, string doctype, string name, object payload, CancellationToken ct)
    {
        var r = await Send(site, HttpMethod.Put, $"resource/{Dt(doctype)}/{Uri.EscapeDataString(name)}", payload, ct);
        return r.GetProperty("data");
    }

    /// <summary>Submits a saved draft through ERPNext's own submit method, so every ERPNext validation and posting rule still runs.</summary>
    public async Task<JsonElement> Submit(ErpSite site, string doctype, string name, CancellationToken ct)
    {
        var doc = await Raw(site, doctype, name, ct);
        var r = await Send(site, HttpMethod.Post, "method/frappe.client.submit", new { doc = JsonSerializer.Serialize(doc) }, ct);
        return r.GetProperty("message");
    }

    public async Task<JsonElement> Cancel(ErpSite site, string doctype, string name, CancellationToken ct)
    {
        var r = await Send(site, HttpMethod.Post, "method/frappe.client.cancel", new { doctype, name }, ct);
        return r.TryGetProperty("message", out var m) ? m : r;
    }

    public async Task<List<string>> FindByMarker(ErpSite site, string doctype, string field, string marker, CancellationToken ct)
    {
        var path = $"resource/{Dt(doctype)}?fields={Json(new[] { "name" })}&filters={Json(new[] { new[] { field, "like", "%" + marker + "%" } })}&limit_page_length=3";
        var r = await Send(site, HttpMethod.Get, path, null, ct);
        return r.GetProperty("data").EnumerateArray().Select(x => P(x, "name")).ToList();
    }
}
