using System.Data;
using System.Text.Json;
using Dapper;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Services.Ppc;

/// <summary>
/// Builds ERPNext BOM and Work Order documents from portal production records and pushes them through the existing
/// <see cref="ErpSyncEngine"/> (mode and module switches, idempotency, marker, retry, sync log all stay in that engine).
/// Nothing here writes to ERPNext by itself, and nothing changes PPC data. ERPNext remains the owner of stock.
/// </summary>
public sealed class PpcErpMapper(IPortalConnectionFactory portal, ErpSyncEngine engine)
{
    public const string BomKind = "ppc-bom", WorkOrderKind = "ppc-work-order";

    internal sealed record BomRow(int Id, string BomCode, int VersionNo, string ItemCode, string? Uom, decimal Quantity, string Status, bool IsDefault, int Version);
    internal sealed record ItemRow(string ItemCode, string? Uom, decimal Quantity, decimal? Rate, string? Warehouse);
    internal sealed record OpRow(int Sequence, string OperationName, string? WorkstationName, decimal SetupMinutes, decimal RunMinutes, decimal? BatchSize, decimal? HourRate);
    internal sealed record OrderRow(int Id, string ItemCode, decimal Quantity, string? BomSource, string? BomRef, string? BomCode, int? BomVersion, string? Warehouse, string? WipWarehouse,
        string? SourceWarehouse, DateTime? PlannedStart, DateTime? DueDate, string Status, bool UseMultiLevel, bool SkipTransfer, string? TransferAgainst, int Version);

    public async Task<PushResult> PushBom(string company, int id, bool submit, CancellationToken ct)
    {
        using var db = portal.CreateConnection();
        var bom = await db.QuerySingleOrDefaultAsync<BomRow>("SELECT Id,BomCode,VersionNo,ItemCode,Uom,Quantity,Status,IsDefault,Version FROM dbo.PpcBoms WHERE CompanyCode=@company AND Id=@id", new { company, id });
        if (bom is null) return new("Invalid", "BOM not found.");
        var items = (await db.QueryAsync<ItemRow>("SELECT ItemCode,Uom,Quantity,Rate,Warehouse FROM dbo.PpcBomItems WHERE BomId=@id ORDER BY LineNumber", new { id })).ToList();
        var ops = (await db.QueryAsync<OpRow>("SELECT Sequence,OperationName,WorkstationName,SetupMinutes,RunMinutes,BatchSize,HourRate FROM dbo.PpcBomOperations WHERE BomId=@id ORDER BY Sequence", new { id })).ToList();
        if (items.Count == 0) return new("Invalid", "The BOM has no components.");
        var fields = BomFields(bom, items, ops);
        return await engine.Push(new PushRequest(BomKind, id.ToString(), "BOM", fields, bom.Version, submit), ct);
    }

    public async Task<PushResult> PushWorkOrder(string company, int id, bool submit, CancellationToken ct)
    {
        using var db = portal.CreateConnection();
        var o = await db.QuerySingleOrDefaultAsync<OrderRow>(@"SELECT Id,ItemCode,Quantity,BomSource,BomRef,BomCode,BomVersion,Warehouse,WipWarehouse,SourceWarehouse,PlannedStart,DueDate,Status,
            UseMultiLevel,SkipTransfer,TransferAgainst,Version FROM dbo.PpcWorkOrders WHERE CompanyCode=@company AND Id=@id", new { company, id });
        if (o is null) return new("Invalid", "Work order not found.");
        if (o.Status == "Cancelled") return new("Invalid", "A cancelled work order is not sent to ERPNext.");
        if (!string.Equals(o.BomSource, "Portal", StringComparison.OrdinalIgnoreCase))
            return new("Blocked", "This work order uses a SAP BOM. Only portal BOMs are sent to ERPNext.");
        var bomId = await db.ExecuteScalarAsync<int?>("SELECT Id FROM dbo.PpcBoms WHERE CompanyCode=@company AND BomCode=@code AND VersionNo=@v", new { company, code = o.BomRef ?? o.BomCode, v = o.BomVersion });
        var bomName = bomId is null ? null : await db.ExecuteScalarAsync<string?>("SELECT ErpName FROM dbo.PortalErpSync WHERE Company=@company AND PortalKind=@kind AND PortalId=@pid", new { company, kind = BomKind, pid = bomId.Value.ToString() });
        if (string.IsNullOrEmpty(bomName)) return new("Blocked", "Send the BOM to ERPNext first. The work order needs the ERPNext BOM name.");
        return await engine.Push(new PushRequest(WorkOrderKind, id.ToString(), "Work Order", WorkOrderFields(o, bomName), o.Version, submit), ct);
    }

    internal static JsonElement BomFields(BomRow bom, IReadOnlyList<ItemRow> items, IReadOnlyList<OpRow> ops)
    {
        var d = new Dictionary<string, object?>
        {
            ["item"] = bom.ItemCode, ["quantity"] = bom.Quantity, ["uom"] = bom.Uom,
            ["is_active"] = bom.Status == "Active" ? 1 : 0, ["is_default"] = bom.IsDefault ? 1 : 0, ["with_operations"] = ops.Count > 0 ? 1 : 0,
            ["items"] = items.Select(i => new Dictionary<string, object?> { ["item_code"] = i.ItemCode, ["qty"] = i.Quantity, ["uom"] = i.Uom, ["rate"] = i.Rate, ["source_warehouse"] = i.Warehouse }).ToList(),
        };
        if (ops.Count > 0)
            d["operations"] = ops.Select(p => new Dictionary<string, object?> { ["operation"] = p.OperationName, ["workstation"] = p.WorkstationName, ["time_in_mins"] = p.SetupMinutes + p.RunMinutes,
                ["sequence_id"] = p.Sequence, ["batch_size"] = p.BatchSize is > 0 ? (int)Math.Round(p.BatchSize.Value) : null, ["hour_rate"] = p.HourRate }).ToList();
        return JsonSerializer.SerializeToElement(d);
    }

    // ERPNext fetches required items and operations from the BOM itself, so only the header is sent and its own rules do the rest.
    internal static JsonElement WorkOrderFields(OrderRow o, string bomName) => JsonSerializer.SerializeToElement(new Dictionary<string, object?>
    {
        ["production_item"] = o.ItemCode, ["qty"] = o.Quantity, ["bom_no"] = bomName, ["use_multi_level_bom"] = o.UseMultiLevel ? 1 : 0,
        ["fg_warehouse"] = o.Warehouse, ["wip_warehouse"] = o.WipWarehouse, ["source_warehouse"] = o.SourceWarehouse, ["skip_transfer"] = o.SkipTransfer ? 1 : 0,
        ["transfer_material_against"] = o.TransferAgainst == "JobCard" ? "Job Card" : "Work Order",
        ["planned_start_date"] = o.PlannedStart?.ToString("yyyy-MM-dd HH:mm:ss"), ["expected_delivery_date"] = o.DueDate?.ToString("yyyy-MM-dd"),
    });
}
