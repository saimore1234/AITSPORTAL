using System.Text.Json;
using System.Text.Json.Nodes;

namespace SAPB1.Api.Services.Erp;

/// <summary>Preserves ERPNext's hidden Job Card stock links after validating them against the source card.</summary>
internal static class JobCardStockLinks
{
    static string Text(JsonElement e, string key) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(key, out var v) ? v.ToString() : "";
    // Mapped Stock Entries can contain the source Job Card Item's name.
    // That name is a link to the source, never the Stock Entry Detail identity.
    internal static async Task<JsonElement> NormalizeInput(ErpNextGateway gw, ErpSite site, JsonElement input, JsonElement? remote, CancellationToken ct)
    {
        var cardName = Text(input, "job_card");
        if (cardName == "" || !input.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
            return input;
        var card = await gw.Raw(site, "Job Card", cardName, ct);
        if (!card.TryGetProperty("items", out var source) || source.ValueKind != JsonValueKind.Array) return input;
        var sourceNames = source.EnumerateArray().Select(r => Text(r, "name")).Where(n => n != "").ToHashSet(StringComparer.Ordinal);
        var savedNames = new HashSet<string>(StringComparer.Ordinal);
        if (remote is { } doc && doc.TryGetProperty("items", out var saved) && saved.ValueKind == JsonValueKind.Array)
            foreach (var row in saved.EnumerateArray()) savedNames.Add(Text(row, "name"));
        var node = JsonNode.Parse(input.GetRawText())!.AsObject();
        foreach (var row in node["items"]!.AsArray().OfType<JsonObject>())
        {
            var name = row["name"]?.ToString() ?? "";
            if (name == "" || savedNames.Contains(name) || !sourceNames.Contains(name)) continue;
            if (string.IsNullOrEmpty(row["job_card_item"]?.ToString())) row["job_card_item"] = name;
            row.Remove("name");
        }
        return JsonSerializer.SerializeToElement(node);
    }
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
        var source = sourceRows.EnumerateArray().Where(r => Text(r, "name") != "" && Text(r, "item_code") != "").ToList();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        int index = 0;
        foreach (var row in inputRows.EnumerateArray())
        {
            var link = Text(row, "job_card_item");
            var itemCode = Text(row, "item_code");
            if (rows[index] is not Dictionary<string, object> clean)
                throw new ErpInvalid(["Reload the Stock Entry from the Job Card."]);
            // Some ERPNext mappings omit the hidden child-row link. Recover it only
            // when the source identifies one unambiguous, unused material row.
            if (link == "")
            {
                var candidates = source.Where(r => Text(r, "item_code") == itemCode && !seen.Contains(Text(r, "name"))).ToList();
                var warehouse = Text(row, "s_warehouse");
                if (candidates.Count > 1 && warehouse != "")
                    candidates = candidates.Where(r => Text(r, "source_warehouse") == warehouse || Text(r, "warehouse") == warehouse).ToList();
                if (candidates.Count != 1)
                    throw new ErpInvalid([$"Cannot identify the Job Card material row for {itemCode}. Reload the transfer from the Job Card."]);
                link = Text(candidates[0], "name");
            }
            if (itemCode == "" || !seen.Add(link) || !source.Any(r => Text(r, "name") == link && Text(r, "item_code") == itemCode))
                throw new ErpInvalid([$"Stock Entry row {index + 1} does not match the Job Card material. Reload the transfer from the Job Card."]);
            clean["job_card_item"] = link;
            index++;
        }
        payload["purpose"] = "Material Transfer for Manufacture";
        payload["job_card"] = cardName;
        payload["work_order"] = order;
    }
}