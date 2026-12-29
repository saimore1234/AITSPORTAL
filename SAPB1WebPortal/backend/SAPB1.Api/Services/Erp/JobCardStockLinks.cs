using System.Text.Json;

namespace SAPB1.Api.Services.Erp;

/// <summary>Preserves ERPNext's hidden Job Card stock links after validating them against the source card.</summary>
internal static class JobCardStockLinks
{
    static string Text(JsonElement e, string key) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(key, out var v) ? v.ToString() : "";
    internal static async Task Apply(ErpNextGateway gw, ErpSite site, JsonElement input, Dictionary<string, object> payload, CancellationToken ct)
    {
        var cardName = Text(input, "job_card");
        if (cardName == "") return;
        if (Text(input, "purpose") is { Length: > 0 } purpose && purpose != "Material Transfer for Manufacture")
            throw new ErpInvalid(["A Job Card link requires a Material Transfer for Manufacture."]);
        var card = await gw.Raw(site, "Job Card", cardName, ct);
        var order = Text(card, "work_order");
        if (order == "" || order != Text(input, "work_order") || Text(card, "docstatus") == "2")
            throw new ErpInvalid(["The Job Card must belong to the selected active Work Order."]);
        var wo = await gw.Raw(site, "Work Order", order, ct);
        if (Text(wo, "company") != site.ExternalCompany || Text(wo, "docstatus") != "1")
            throw new ErpInvalid(["The Job Card Work Order must be submitted and belong to the connected company."]);
        if (!card.TryGetProperty("items", out var sourceRows) || sourceRows.ValueKind != JsonValueKind.Array ||
            !input.TryGetProperty("items", out var inputRows) || inputRows.ValueKind != JsonValueKind.Array ||
            !payload.TryGetValue("items", out var raw) || raw is not List<object> rows || rows.Count != inputRows.GetArrayLength())
            throw new ErpInvalid(["Reload the Stock Entry from the Job Card."]);
        var allowed = sourceRows.EnumerateArray().Where(r => Text(r, "name") != "").ToDictionary(r => Text(r, "name"), r => Text(r, "item_code"));
        var seen = new HashSet<string>();
        int index = 0;
        foreach (var row in inputRows.EnumerateArray())
        {
            var link = Text(row, "job_card_item");
            if (link == "" || !seen.Add(link) || !allowed.TryGetValue(link, out var item) || item != Text(row, "item_code")
                || rows[index] is not Dictionary<string, object> clean)
                throw new ErpInvalid(["A Stock Entry row does not match the Job Card raw materials. Reload from the Job Card."]);
            clean["job_card_item"] = link;
            index++;
        }
        payload["purpose"] = "Material Transfer for Manufacture";
        payload["job_card"] = cardName;
        payload["work_order"] = order;
    }
}