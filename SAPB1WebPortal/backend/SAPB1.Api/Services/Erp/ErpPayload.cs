using System.Globalization;
using System.Text.Json;

namespace SAPB1.Api.Services.Erp;

/// <summary>Validates portal field values against the connected ERPNext metadata and builds the exact payload to send.
/// Only fields ERPNext itself marks editable are forwarded; system/restricted fields and docstatus can never be sent.</summary>
public static class ErpPayload
{
    // ERPNext fills these on its own when blank, so the portal must not block on them.
    static readonly HashSet<string> ServerFilled = new(StringComparer.Ordinal)
    {
        "company","currency","posting_date","transaction_date","conversion_rate","plc_conversion_rate","price_list_currency","selling_price_list",
        "buying_price_list","naming_series","status","set_posting_time","schedule_date","order_type","is_return","fiscal_year","cost_center","docstatus"
    };

    static bool Eligible(ErpField f) => !f.ReadOnly && !f.Hidden && f.PermLevel == 0;

    public static Dictionary<string, object> Build(ErpMeta meta, JsonElement input, bool creating, string externalCompany,
        JsonElement? remote, string? marker, string? markerField)
    {
        var issues = new List<string>();
        var body = Fields(meta, "", input, issues, creating, remote);
        if (meta.Doctype == "Operation" && meta.Fields.Any(f => f.Key == "__prompt_name" && f.Table == ""))
        {
            body.Remove("__prompt_name");
            if (creating)
            {
                var name = input.ValueKind == JsonValueKind.Object && input.TryGetProperty("__prompt_name", out var n)
                    && n.ValueKind == JsonValueKind.String ? n.GetString()?.Trim() : null;
                if (string.IsNullOrWhiteSpace(name) || name.Length > 140 || name.Any(char.IsControl))
                    issues.Add("Operation Name is required and must be at most 140 characters.");
                else body["name"] = name;
            }
        }
        // ERPNext restricts changes to item stock tracking after transactions exist.
        // Avoid resending unchanged flags from a fully populated edit form.
        if (!creating && meta.Doctype == "Item" && remote is { ValueKind: JsonValueKind.Object } item)
        {
            foreach (var key in new[] { "is_stock_item", "has_batch_no", "has_serial_no" })
            {
                if (body.TryGetValue(key, out var value) && item.TryGetProperty(key, out var original)
                    && TrackingFlag(value) is { } next && TrackingFlag(original) is { } previous && next == previous)
                    body.Remove(key);
            }
        }
        if (externalCompany != "" && meta.Fields.Any(f => f.Table == "" && f.Key == "company" && f.Type == "Link"))
            body["company"] = externalCompany;                        // portal company ↔ ERPNext company isolation
        if (creating && marker != null && markerField != null)
        {
            var existing = body.TryGetValue(markerField, out var v) ? v?.ToString() ?? "" : "";
            body[markerField] = (existing + "\n" + marker).Trim();
        }
        if (issues.Count > 0) throw new ErpInvalid(issues);
        return body;
    }

    static bool? TrackingFlag(object? value)
    {
        var text = value is JsonElement element ? element.ToString() : value?.ToString();
        return text?.Trim().ToLowerInvariant() switch
        {
            "1" or "true" => true,
            "0" or "false" => false,
            _ => null
        };
    }

    static Dictionary<string, object> Fields(ErpMeta meta, string table, JsonElement obj, List<string> issues, bool creating, JsonElement? remote)
    {
        var result = new Dictionary<string, object>();
        if (obj.ValueKind != JsonValueKind.Object) { issues.Add("The document body must be an object."); return result; }
        var scope = meta.Fields.Where(f => f.Table == table).ToList();
        foreach (var f in scope.Where(Eligible))
        {
            if (!obj.TryGetProperty(f.Key, out var v) || v.ValueKind == JsonValueKind.Null) continue;
            // Clearing a contact when the party changes must reach ERPNext on updates.
            if (!creating && table == "" && f.Key == "contact_person" && v.ValueKind == JsonValueKind.String && v.GetString() == "")
            {
                result[f.Key] = "";
                continue;
            }
            var label = string.IsNullOrEmpty(table) ? f.Label : table + " · " + f.Label;
            if (f.Type is "Table" or "Table MultiSelect")
            {
                if (v.ValueKind != JsonValueKind.Array || v.GetArrayLength() > 500) { issues.Add(label + ": send at most 500 rows."); continue; }
                var rows = new List<object>();
                var old = remote is { } r && r.TryGetProperty(f.Key, out var ro) && ro.ValueKind == JsonValueKind.Array ? ro.EnumerateArray().ToList() : [];
                static string RowName(JsonElement row) => row.ValueKind == JsonValueKind.Object && row.TryGetProperty("name", out var n) ? n.ToString() : "";
                var named = old.Where(x => RowName(x) != "").GroupBy(RowName).ToDictionary(g => g.Key, g => g.First());
                var used = new HashSet<string>(StringComparer.Ordinal);
                int i = 0;
                foreach (var row in v.EnumerateArray())
                {
                    var clean = Fields(meta, f.Key, row, issues, creating, null);
                    // Match existing child rows by their ERPNext identity. Positions change on delete or reorder.
                    var merged = new Dictionary<string, object>();
                    var id = RowName(row);
                    JsonElement? source = null;
                    if (id != "" && named.Count > 0)
                    {
                        if (!used.Add(id) || !named.TryGetValue(id, out var match))
                            issues.Add($"{f.Label} row {i + 1}: unknown or duplicate ERPNext row. Reload the document.");
                        else source = match;
                    }
                    // Older local/fake documents may not contain ERPNext child names.
                    else if (named.Count == 0 && i < old.Count) source = old[i];
                    if (source is { } original)
                        foreach (var p in original.EnumerateObject()) merged[p.Name] = Plain(p.Value);
                    foreach (var kv in clean) merged[kv.Key] = kv.Value;
                    if (meta.Doctype == "Stock Entry" && f.Key == "items" && clean.TryGetValue("use_serial_batch_fields", out var useBatch)
                        && useBatch.ToString() == "1")
                        merged["serial_and_batch_bundle"] = "";
                    rows.Add(merged);
                    i++;
                }
                result[f.Key] = rows;
                continue;
            }
            var val = Coerce(f, v, label, issues);
            if (val != null) result[f.Key] = val;
        }
        if (creating)
        {
            foreach (var f in scope.Where(Eligible))
            {
                if (f.Type is "Table" or "Table MultiSelect" || !f.Required || f.Type == "Check") continue;
                if (f.Default != "" || f.DependsOn != "" || f.FetchFrom != "" || ServerFilled.Contains(f.Key)) continue;
                if (!result.ContainsKey(f.Key)) issues.Add((string.IsNullOrEmpty(table) ? f.Label : table + " · " + f.Label) + " is required.");
            }
            foreach (var f in scope.Where(x => x.Table == "" && (x.Type is "Table")))
                if (table == "" && f.Required && !result.ContainsKey(f.Key)) issues.Add(f.Label + " needs at least one row.");
        }
        return result;
    }

    static object Plain(JsonElement e) => e.ValueKind switch
    {
        JsonValueKind.String => e.GetString()!, JsonValueKind.Number => e.TryGetInt64(out var l) ? l : e.GetDouble(),
        JsonValueKind.True => 1, JsonValueKind.False => 0, JsonValueKind.Null => null!, _ => e.GetRawText()
    };

    static object? Coerce(ErpField f, JsonElement v, string label, List<string> issues)
    {
        string text = v.ValueKind switch { JsonValueKind.String => v.GetString() ?? "", JsonValueKind.Number => v.GetRawText(), JsonValueKind.True => "1", JsonValueKind.False => "0", _ => "" };
        if (v.ValueKind is JsonValueKind.Object or JsonValueKind.Array) { issues.Add(label + ": invalid value."); return null; }
        text = text.Trim();
        int max = f.Type is "Text Editor" or "HTML Editor" or "Markdown Editor" or "Long Text" ? 60000 : 8000;
        if (text.Length > max) { issues.Add(label + ": too long."); return null; }
        switch (f.Type)
        {
            case "Check": return text is "1" or "true" or "True" ? 1 : 0;
            case "Int" or "Rating":
                if (text == "") return null;
                if (!long.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out var l)) { issues.Add(label + ": enter a whole number."); return null; }
                return l;
            case "Float" or "Currency" or "Percent":
                if (text == "") return null;
                if (!decimal.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var d)) { issues.Add(label + ": enter a number."); return null; }
                return d;
            case "Date":
                if (text == "") return null;
                if (!DateTime.TryParseExact(text.Length >= 10 ? text[..10] : text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)) { issues.Add(label + ": use a date like 2026-12-31."); return null; }
                return date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            case "Datetime":
                if (text == "") return null;
                if (!DateTime.TryParse(text.Replace('T', ' '), CultureInfo.InvariantCulture, DateTimeStyles.None, out var dt)) { issues.Add(label + ": use a valid date and time."); return null; }
                return dt.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture);
            case "Select":
                if (text == "") return null;
                var allowed = f.Options.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                if (allowed.Length > 0 && !allowed.Contains(text)) { issues.Add($"{label}: '{text}' is not one of {string.Join(", ", allowed.Take(8))}."); return null; }
                return text;
            default:
                return text == "" ? null : text;
        }
    }

    /// <summary>Drops fields the portal must never show: passwords, hidden and system internals.</summary>
    public static Dictionary<string, object?> Redact(ErpMeta meta, JsonElement doc)
    {
        var allowed = new HashSet<string>(meta.Fields.Where(f => f.Table == "" && !f.Hidden && f.PermLevel == 0).Select(f => f.Key)) { "name", "creation", "modified", "owner", "modified_by", "docstatus" };
        var o = new Dictionary<string, object?>();
        foreach (var p in doc.EnumerateObject())
        {
            if (!allowed.Contains(p.Name)) continue;
            if (p.Value.ValueKind == JsonValueKind.Array)
            {
                var rowKeys = new HashSet<string>(meta.Fields.Where(f => f.Table == p.Name && !f.Hidden).Select(f => f.Key)) { "name", "idx" };
                o[p.Name] = p.Value.EnumerateArray().Select(r => r.EnumerateObject().Where(x => rowKeys.Contains(x.Name)).ToDictionary(x => x.Name, x => (object?)Plain(x.Value))).ToList();
            }
            else o[p.Name] = Plain(p.Value);
        }
        return o;
    }
}

