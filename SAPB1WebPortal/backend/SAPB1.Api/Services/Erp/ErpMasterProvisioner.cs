using System.Text.Json;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Services.Erp;

/// <summary>Resolve and, on an authorized send only, create missing ERPNext masters from the current portal company.</summary>
public sealed class ErpMasterProvisioner(ISapB1Service sap, ErpNextGateway gw, ErpSyncEngine engine, IConfiguration config)
{
    public async Task<string?> Party(ErpSite site, string type, string code, string? name, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(code)) return null;
        var local = engine.GetLocal(type.ToLowerInvariant() + "-master", code);
        if (!string.IsNullOrEmpty(local?.ErpName))
        {
            var meta = await gw.Meta(site, type, ct);
            await gw.Get(site, meta, local.Value.ErpName!, ct);
            return local.Value.ErpName;
        }
        return await gw.FindParty(site, type, code, name, ct);
    }

    string? Setting(string key) => config["ErpNext:MasterDefaults:" + gw.Company + ":" + key]?.Trim() is { Length: > 0 } v ? v : null;

    async Task<string> Link(ErpSite site, string doctype, string? source, string setting, CancellationToken ct)
    {
        var value = Setting(setting) ?? source?.Trim();
        if (string.IsNullOrWhiteSpace(value))
            throw new ErpRejected($"Configure {setting} for portal company {gw.Company} or map the portal value to an existing ERPNext {doctype}.", 409);
        var meta = await gw.Meta(site, doctype, ct);
        var rows = await gw.List(site, meta, ["name"], [["name", "=", value]], null, null, null, 0, 1, ct);
        if (rows.Rows.Count == 0)
            throw new ErpRejected($"ERPNext {doctype} '{value}' was not found. Configure {setting} for portal company {gw.Company}.", 409);
        return rows.Rows[0]["name"];
    }

    public async Task<PushRequest> Prepare(ErpSite site, string type, string code, CancellationToken ct, bool formSeed = false)
    {
        async Task<string> Resolve(string doctype, string? source, string setting)
        {
            try { return await Link(site, doctype, source, setting, ct); }
            catch (ErpRejected) when (formSeed) { return ""; }
        }
        Dictionary<string, object?> fields;
        if (type == "Customer")
        {
            var c = await sap.GetCustomerByCardCodeAsync(code, ct);
            if (c == null || !c.Active || string.IsNullOrWhiteSpace(c.CardName))
                throw new ErpRejected($"Customer '{code}' is missing, inactive or unnamed in this portal company.", 409);
            fields = new() { ["customer_name"] = c.CardName, ["customer_type"] = Setting("CustomerType") ?? "Company",
                ["customer_group"] = await Resolve("Customer Group", c.GroupName, "CustomerGroup"),
                ["territory"] = await Resolve("Territory", c.Territory, "Territory") };
        }
        else if (type == "Supplier")
        {
            var s = await sap.GetSupplierByCardCodeAsync(code, ct);
            if (s == null || !s.Active || string.IsNullOrWhiteSpace(s.CardName))
                throw new ErpRejected($"Supplier '{code}' is missing, inactive or unnamed in this portal company.", 409);
            fields = new() { ["supplier_name"] = s.CardName, ["supplier_type"] = Setting("SupplierType") ?? "Company",
                ["supplier_group"] = await Resolve("Supplier Group", s.GroupName, "SupplierGroup") };
        }
        else if (type == "Item")
        {
            var i = await sap.GetItemByCodeAsync(code, ct);
            if (i == null || !i.Active || string.IsNullOrWhiteSpace(i.ItemName))
                throw new ErpRejected($"Item '{code}' is missing, inactive or unnamed in this portal company.", 409);
            fields = new() { ["item_code"] = i.ItemCode, ["item_name"] = i.ItemName,
                ["item_group"] = await Resolve("Item Group", i.ItemGroup, "ItemGroup"),
                ["stock_uom"] = await Resolve("UOM", i.InventoryUom, "StockUom"),
                ["is_stock_item"] = i.InventoryItem ? 1 : 0 };
        }
        else throw new ErpRejected("Unsupported master type.", 400);
        return new(type.ToLowerInvariant() + "-master", code, type, JsonSerializer.SerializeToElement(fields), 1, false);
    }
}
