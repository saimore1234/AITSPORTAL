using System.Text.Json;

namespace SAPB1.Api.Services.Erp;

internal static class ManufacturingTransferRules
{
    internal static string? Validate(string sourceType, string action, JsonElement source)
    {
        if (sourceType == "Work Order" && action == "Material Transfer for Manufacture")
        {
            var against = source.TryGetProperty("transfer_material_against", out var mode) && mode.ValueKind == JsonValueKind.String ? mode.GetString() : null;
            var skip = source.TryGetProperty("skip_transfer", out var flag) && flag.ToString() == "1";
            var operations = source.TryGetProperty("operations", out var ops) && ops.ValueKind == JsonValueKind.Array && ops.GetArrayLength() > 0;
            if (skip) return "This Work Order skips transfer to WIP. Create a Manufacture entry from the Work Order.";
            if (against == "Job Card" && operations)
                return "This Work Order transfers materials against Job Cards. Open Connections → Job Card and create Material Transfer from the relevant card.";
        }
        if (sourceType == "Job Card" && action == "Stock Entry"
            && (!source.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array || items.GetArrayLength() == 0))
            return "This Job Card has no raw materials to transfer. Check the BOM operation assignments and Job Card Raw Materials.";
        return null;
    }
}