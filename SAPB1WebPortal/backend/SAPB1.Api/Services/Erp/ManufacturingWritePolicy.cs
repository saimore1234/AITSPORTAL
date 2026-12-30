namespace SAPB1.Api.Services.Erp;

/// <summary>Manufacturing writes require an explicitly configured isolated staging site.</summary>
public static class ManufacturingWritePolicy
{
    public static bool Protects(string doctype, string kind, System.Text.Json.JsonElement fields)
    {
        if (new[] { "BOM", "Work Order", "Job Card", "Production Plan", "Workstation", "Workstation Type", "Operation", "Routing", "Quality Inspection" }
            .Contains(doctype, StringComparer.OrdinalIgnoreCase)) return true;
        if (kind.StartsWith("ppc", StringComparison.OrdinalIgnoreCase)) return true;
        if (doctype.Equals("Stock Entry", StringComparison.OrdinalIgnoreCase))
            return !IsOrdinaryStockEntry(fields);
        return doctype.Equals("Material Request", StringComparison.OrdinalIgnoreCase)
            && fields.ValueKind == System.Text.Json.JsonValueKind.Object
            && Linked(fields);
    }

    // Only the three standard inventory purposes can bypass the manufacturing gate.
    // Unknown purposes and linked entries remain protected.
    public static bool IsOrdinaryStockEntry(System.Text.Json.JsonElement fields)
    {
        if (fields.ValueKind != System.Text.Json.JsonValueKind.Object || Linked(fields)) return false;
        static bool Ordinary(string? value) => value is "Material Receipt" or "Material Issue" or "Material Transfer";
        string? found = null;
        foreach (var key in new[] { "stock_entry_type", "purpose" })
        {
            if (!fields.TryGetProperty(key, out var v) || v.ValueKind == System.Text.Json.JsonValueKind.Null || string.IsNullOrWhiteSpace(v.ToString())) continue;
            if (v.ValueKind != System.Text.Json.JsonValueKind.String || !Ordinary(v.GetString())) return false;
            if (found != null && found != v.GetString()) return false;
            found = v.GetString();
        }
        return found != null;
    }

    static bool Linked(System.Text.Json.JsonElement value)
    {
        if (value.ValueKind == System.Text.Json.JsonValueKind.Array) return value.EnumerateArray().Any(Linked);
        if (value.ValueKind != System.Text.Json.JsonValueKind.Object) return false;
        foreach (var p in value.EnumerateObject())
        {
            if (new[] { "work_order", "job_card", "job_card_item", "bom_no", "production_plan", "material_request_plan_item" }.Contains(p.Name, StringComparer.OrdinalIgnoreCase)
                && p.Value.ValueKind == System.Text.Json.JsonValueKind.String && !string.IsNullOrWhiteSpace(p.Value.GetString())) return true;
            if (p.Name.Equals("from_bom", StringComparison.OrdinalIgnoreCase) && p.Value.ToString() is "1" or "true" or "True") return true;
            if (Linked(p.Value)) return true;
        }
        return false;
    }

    public static bool Allows(ErpSite? site, string portalCompany, string? origin, string? externalCompany, string? stagingPortalCompany, bool allowConnectedTestSite = false)
    {
        if (site == null || !site.Enabled || string.IsNullOrWhiteSpace(origin) || string.IsNullOrWhiteSpace(externalCompany)
            || string.IsNullOrWhiteSpace(stagingPortalCompany)) return false;
        static bool Eq(string? a, string? b) => string.Equals(a?.Trim(), b?.Trim(), StringComparison.OrdinalIgnoreCase);
        if ((!allowConnectedTestSite && (Eq(portalCompany, "AOPL") || Eq(site.ExternalCompany, "AOPL"))) || !Eq(portalCompany, stagingPortalCompany)
            || !Eq(site.ExternalCompany, externalCompany)) return false;
        if (!Uri.TryCreate(site.Origin, UriKind.Absolute, out var actual) || !Uri.TryCreate(origin, UriKind.Absolute, out var expected)) return false;
        if (!allowConnectedTestSite && actual.Host.Equals("gubbi.m.erpnext.com", StringComparison.OrdinalIgnoreCase)) return false;
        if (actual.UserInfo.Length != 0 || expected.UserInfo.Length != 0 || actual.Query.Length != 0 || expected.Query.Length != 0
            || actual.Fragment.Length != 0 || expected.Fragment.Length != 0) return false;
        if (actual.Scheme != "https" && !(actual.Scheme == "http" && actual.IsLoopback)) return false;
        return Eq(actual.AbsoluteUri.TrimEnd('/'), expected.AbsoluteUri.TrimEnd('/'));
    }

    // Explicitly approved live Operation master writes only.
    public static bool AllowsLiveOperation(ErpSite? site, string company, string doctype, bool enabled) =>
        enabled && string.Equals(doctype, "Operation", StringComparison.OrdinalIgnoreCase)
        && string.Equals(company, "AOPL", StringComparison.OrdinalIgnoreCase)
        && site is { Enabled: true, Mode: "ReadWrite" }
        && string.Equals(site.Origin.TrimEnd('/'), "https://aits-chintamaniengineering.m.frappe.cloud", StringComparison.OrdinalIgnoreCase)
        && string.Equals(site.ExternalCompany, "Chintamani Engineering Industries India Private Limited", StringComparison.OrdinalIgnoreCase);

    public static bool LiveOperationConfigured(ErpSite? site, string company, string doctype) =>
        AllowsLiveOperation(site, company, doctype,
            Environment.GetEnvironmentVariable("ERP_LIVE_OPERATION_WRITES") == "1");
    public static bool Configured(ErpSite? site, string company) => Allows(site, company,
        Environment.GetEnvironmentVariable("ERP_MANUFACTURING_STAGING_ORIGIN"),
        Environment.GetEnvironmentVariable("ERP_MANUFACTURING_STAGING_COMPANY"),
        Environment.GetEnvironmentVariable("ERP_MANUFACTURING_STAGING_PORTAL_COMPANY"),
        Environment.GetEnvironmentVariable("ERP_MANUFACTURING_CONNECTED_TEST_WRITES") == "1");
}
