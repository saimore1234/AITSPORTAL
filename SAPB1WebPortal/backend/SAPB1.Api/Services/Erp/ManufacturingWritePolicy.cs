namespace SAPB1.Api.Services.Erp;

/// <summary>Manufacturing writes require an explicitly configured isolated staging site.</summary>
public static class ManufacturingWritePolicy
{
    public static bool Protects(string doctype, string kind, System.Text.Json.JsonElement fields)
    {
        if (new[] { "BOM", "Work Order", "Job Card", "Production Plan", "Workstation", "Workstation Type", "Operation", "Routing", "Stock Entry", "Quality Inspection" }
            .Contains(doctype, StringComparer.OrdinalIgnoreCase)) return true;
        if (kind.StartsWith("ppc", StringComparison.OrdinalIgnoreCase)) return true;
        return doctype.Equals("Material Request", StringComparison.OrdinalIgnoreCase)
            && fields.ValueKind == System.Text.Json.JsonValueKind.Object
            && Linked(fields);
    }

    static bool Linked(System.Text.Json.JsonElement value)
    {
        if (value.ValueKind == System.Text.Json.JsonValueKind.Array) return value.EnumerateArray().Any(Linked);
        if (value.ValueKind != System.Text.Json.JsonValueKind.Object) return false;
        foreach (var p in value.EnumerateObject())
        {
            if (new[] { "work_order", "job_card", "production_plan", "material_request_plan_item" }.Contains(p.Name, StringComparer.OrdinalIgnoreCase)
                && p.Value.ValueKind == System.Text.Json.JsonValueKind.String && !string.IsNullOrWhiteSpace(p.Value.GetString())) return true;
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

    public static bool Configured(ErpSite? site, string company) => Allows(site, company,
        Environment.GetEnvironmentVariable("ERP_MANUFACTURING_STAGING_ORIGIN"),
        Environment.GetEnvironmentVariable("ERP_MANUFACTURING_STAGING_COMPANY"),
        Environment.GetEnvironmentVariable("ERP_MANUFACTURING_STAGING_PORTAL_COMPANY"),
        Environment.GetEnvironmentVariable("ERP_MANUFACTURING_CONNECTED_TEST_WRITES") == "1");
}
