using System.Text.Json;

namespace SAPB1.Api.Services.Erp;

public enum ErpAction { Read, Create, Update, Submit }

/// <summary>The connection row for the current portal company (credentials stay encrypted and never leave the server).</summary>
public sealed record ErpSite(string Origin, string LoginName, string ExternalCompany, string ProtectedToken, bool Enabled, string Mode);

public sealed record ModuleFlags(bool Read, bool Create, bool Update, bool Submit)
{
    public static readonly ModuleFlags None = new(false, false, false, false);
}

/// <summary>ERPNext rejected the request (validation, permission, missing record). Message is safe to show the user.</summary>
public sealed class ErpRejected(string message, int status) : Exception(message)
{
    public int Status { get; } = status;
}

/// <summary>The outcome is unknown (timeout, network, 5xx). A create must be reconciled before it is repeated.</summary>
public sealed class ErpUncertain(string message) : Exception(message);

/// <summary>Portal-side validation failed; nothing was sent.</summary>
public sealed class ErpInvalid(IReadOnlyList<string> issues) : Exception("Check the highlighted fields.")
{
    public IReadOnlyList<string> Issues { get; } = issues;
}

public sealed record ErpField(
    string Key, string Label, string Type, string Options, string Default, bool Required, bool ReadOnly,
    bool Hidden, string DependsOn, string FetchFrom, bool Custom, string Section, string Table, int PermLevel);

public sealed record ErpMeta(
    string Doctype, bool Submittable, string TitleField, string Naming, IReadOnlyList<ErpField> Fields,
    IReadOnlyList<string> Unsupported, IReadOnlyList<string> NamingSeries, string? MarkerField);

/// <summary>Which ERPNext document types the portal may touch, and which portal module owns each one.
/// Anything not listed here is refused, so a crafted request cannot reach arbitrary DocTypes.</summary>
public static class ErpModules
{
    public static readonly string[] All = ["CRM", "Sales", "Purchasing", "Inventory", "Accounting", "Manufacturing", "FixedAssets"];

    static readonly Dictionary<string, string[]> Docs = new()
    {
        ["CRM"] = ["Lead", "Opportunity", "Prospect", "Campaign", "Appointment", "Contract", "Lead Source", "Sales Stage", "Email Group", "Newsletter"],
        ["Sales"] = ["Customer", "Customer Group", "Territory", "Contact", "Address", "Sales Person", "Sales Partner", "Price List", "Item Price",
                     "Payment Terms Template", "Sales Taxes and Charges Template", "Terms and Conditions", "Quotation", "Sales Order",
                     "Delivery Note", "Sales Invoice", "Payment Request", "Blanket Order"],
        ["Purchasing"] = ["Supplier", "Supplier Group", "Material Request", "Request for Quotation", "Supplier Quotation", "Purchase Order",
                          "Purchase Receipt", "Purchase Invoice", "Purchase Taxes and Charges Template", "Subcontracting Order", "Subcontracting Receipt"],
        ["Inventory"] = ["Item", "Item Group", "Brand", "UOM", "Warehouse", "Item Attribute", "Item Tax Template", "Stock Entry Type", "Batch", "Serial No", "Stock Entry",
                         "Stock Reconciliation", "Quality Inspection", "Quality Inspection Template", "Landed Cost Voucher", "Item Reorder"],
        ["Accounting"] = ["Account", "Cost Center", "Fiscal Year", "Journal Entry", "Payment Entry", "Mode of Payment", "Bank", "Bank Account",
                          "Budget", "Currency", "Bank Transaction", "Finance Book", "Accounting Dimension"],
        ["Manufacturing"] = ["BOM", "Work Order", "Job Card", "Production Plan", "Workstation", "Operation", "Routing", "Workstation Type"],
        ["FixedAssets"] = ["Asset", "Asset Category", "Asset Movement", "Asset Maintenance", "Asset Maintenance Team", "Asset Repair",
                           "Asset Value Adjustment", "Asset Capitalization", "Location"],
    };

    static readonly Dictionary<string, string> Owner = Docs
        .SelectMany(kv => kv.Value.Select(d => (Doc: d, Module: kv.Key)))
        .ToDictionary(x => x.Doc, x => x.Module, StringComparer.OrdinalIgnoreCase);

    public static string? ModuleOf(string doctype) => Owner.TryGetValue(doctype ?? "", out var m) ? m : null;
    public static string Canonical(string doctype) => Docs.Values.SelectMany(v => v).FirstOrDefault(d => string.Equals(d, doctype, StringComparison.OrdinalIgnoreCase)) ?? "";
    public static IReadOnlyList<string> DocTypes(string module) => Docs.TryGetValue(module, out var v) ? v : [];

    /// <summary>The portal RBAC module whose View/Create/Edit/Submit permissions guard the ERPNext module.</summary>
    public static string PermissionModule(string module) => module switch
    {
        "CRM" => "CRM", "Sales" => "Sales", "Purchasing" => "Purchase", "Inventory" => "Inventory",
        "Accounting" => "Finance", "Manufacturing" => "PPC", "FixedAssets" => "Finance", _ => "Administration"
    };

    public static string PermissionAction(ErpAction a) => a switch
    {
        ErpAction.Read => "View", ErpAction.Create => "Create", ErpAction.Update => "Edit", _ => "Submit"
    };
}

public static class ErpPolicy
{
    /// <summary>Integration must be enabled, the company mode must allow the action, and the module switch must be on.
    /// Portal-only and SAP modes never reach ERPNext.</summary>
    public static bool Allows(ErpSite? site, ModuleFlags? flags, ErpAction action)
    {
        if (site is null || !site.Enabled || flags is null) return false;
        return site.Mode switch
        {
            "ReadOnly" => action == ErpAction.Read && flags.Read,
            "ReadWrite" => action switch
            {
                ErpAction.Read => flags.Read, ErpAction.Create => flags.Create,
                ErpAction.Update => flags.Update, _ => flags.Submit
            },
            _ => false
        };
    }

    public static string WhyNot(ErpSite? site, string module, ErpAction action)
    {
        if (site is null || !site.Enabled) return "ERPNext integration is off. The document is kept in the portal only.";
        if (site.Mode is "PortalOnly" or "Sap") return $"This company runs in {(site.Mode == "Sap" ? "SAP B1" : "Portal only")} mode. Nothing was sent to ERPNext.";
        if (site.Mode == "ReadOnly" && action != ErpAction.Read) return "This company is set to ERPNext Read Only. Nothing was sent.";
        return $"An administrator has not enabled {action} for {module} in ERPNext configuration.";
    }
}
