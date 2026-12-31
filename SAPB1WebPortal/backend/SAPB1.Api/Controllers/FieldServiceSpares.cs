using System.Data;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers;

/// <summary>
/// Spare parts on a service visit, from two item sources that are never mixed up:
///   Portal  - an item created in the portal's Service item master (SvcItems). Its stock is the portal ledger SvcStockMovements; issuing a part deducts it once, returning adds it back.
///   SAP     - an existing SAP B1 item, read-only. The part is recorded as USAGE on the visit; nothing is written to SAP and no SAP stock is deducted.
/// A part row stores either the portal item id or the SAP item code (a database rule forbids both), so the same code in both sources is two different items.
/// </summary>
public sealed partial class FieldServiceController
{
    public record PartInput(string Source, int? ItemId, string? SapItemCode, string? Warehouse, decimal Quantity, int AssetId, string? OldSerial, string? NewSerial, string? Reason, string RequestKey, bool? Issue, string? BatchNo=null, string? SerialList=null);
    public record PartMove(decimal Quantity, string? RequestKey);
    public record PartKey(string? RequestKey);
    public record ReceiptInput(int ItemId, string? Warehouse, decimal Quantity, decimal? UnitCost, string? Note, string? RequestKey);
    public record AdjustInput(int ItemId, string? Warehouse, decimal Quantity, string? Note, string? RequestKey);

    const string DefaultWarehouse = "SVC";

    static string Wh(string? w)
    {
        var v = string.IsNullOrWhiteSpace(w) ? DefaultWarehouse : w.Trim().ToUpperInvariant();
        Check(Regex.IsMatch(v, @"^[A-Z0-9_\-]{1,10}$"), "Warehouse must be 1 to 10 letters or digits.");
        return v;
    }
    static string Key(string? k, string prefix = "")
    {
        var v = (k ?? "").Trim();
        Check(Regex.IsMatch(v, @"^[A-Za-z0-9_\-:.]{8,40}$"), "The request needs a unique key of 8 to 40 characters (this stops the same action being applied twice).");
        return prefix + v;
    }
    static decimal Qty(decimal q)
    {
        Check(q > 0 && q <= 100000 && decimal.Round(q, 3) == q, "Quantity must be more than 0 and up to 100000, with at most 3 decimals.");
        return q;
    }
    static bool Listed(string? list, string code, string description) =>
        !string.IsNullOrWhiteSpace(list) && Regex.Split(list, @"[,;\r\n]+").Select(s => s.Trim()).Where(s => s.Length > 0)
            .Any(s => s.Equals(code, StringComparison.OrdinalIgnoreCase) || s.Equals(description, StringComparison.OrdinalIgnoreCase));

    decimal PortalBalance(IDbConnection db, IDbTransaction? tx, int itemId, string warehouse) =>
        db.ExecuteScalar<decimal>("SELECT ISNULL(SUM(Quantity),0) FROM dbo.SvcStockMovements WHERE Company=@Company AND ItemId=@itemId AND Warehouse=@warehouse", new { Company, itemId, warehouse }, tx);

    /// <summary>Is this part covered for this machine today? An active AMC for the machine decides first (its coverage type and its included / excluded part lists), then the warranty; otherwise the customer pays.</summary>
    (string Coverage, bool Chargeable, string Note) Cover(IDbConnection db, IDbTransaction tx, int assetId, string code, string description)
    {
        var today = DateTime.UtcNow.Date;
        var amc = db.QueryFirstOrDefault(@"SELECT TOP 1 c.AmcNumber,e.Coverage,e.IncludedSpares,e.ExcludedSpares FROM dbo.SvcAmcEquipment e
            JOIN dbo.SvcAmcContracts c ON c.Company=e.Company AND c.Id=e.AmcId
            WHERE e.Company=@Company AND e.AssetId=@assetId AND e.Active=1 AND c.Status='Active' AND @today BETWEEN c.StartDate AND c.EndDate ORDER BY c.Id DESC", new { Company, assetId, today }, tx);
        if (amc != null)
        {
            string number = amc.AmcNumber, cover = amc.Coverage;
            if (Listed((string?)amc.ExcludedSpares, code, description)) return ("Chargeable", true, $"Excluded by AMC {number}");
            if (cover == "Comprehensive") return ("AMC", false, $"Covered by comprehensive AMC {number}");
            if (cover == "NonComprehensive" && Listed((string?)amc.IncludedSpares, code, description)) return ("AMC", false, $"Listed as covered in AMC {number}");
            return ("Chargeable", true, cover == "NonComprehensive" ? $"Not listed as covered in AMC {number}" : $"AMC {number} is {cover}: parts are charged");
        }
        var w = db.QueryFirstOrDefault(@"SELECT WarrantyStart,WarrantyEnd FROM dbo.SvcAssets WHERE Company=@Company AND Id=@assetId", new { Company, assetId }, tx);
        if (w != null && (DateTime?)w.WarrantyEnd >= today && ((DateTime?)w.WarrantyStart ?? today) <= today) return ("Warranty", false, $"Under warranty until {((DateTime)w.WarrantyEnd):dd MMM yyyy}");
        return ("Chargeable", true, "No active AMC or warranty on this machine");
    }

    static string PartState(dynamic p)
    {
        if ((string)p.Status == "Cancelled") return "Cancelled";
        decimal q = p.Quantity, i = p.IssuedQty, r = p.ReturnedQty;
        return i == 0 ? "Recorded" : r >= i ? "Returned" : r > 0 ? "Partly returned" : "Issued";
    }

    object ShapePart(dynamic p) => new
    {
        id = (long)p.Id, visitId = (int)p.VisitId, assetId = (int)p.AssetId, equipment = (string?)p.Equipment, serial = (string?)p.Serial,
        source = (string)p.Source, itemId = (int?)p.ItemId, sapItemCode = (string?)p.SapItemCode, itemCode = (string)p.ItemCode, description = (string)p.Description, uom = (string?)p.Uom, warehouse = (string?)p.Warehouse,
        quantity = (decimal)p.Quantity, issuedQty = (decimal)p.IssuedQty, returnedQty = (decimal)p.ReturnedQty, netQty = (decimal)p.IssuedQty - (decimal)p.ReturnedQty,
        oldSerial = (string?)p.OldSerial, newSerial = (string?)p.NewSerial, reason = (string)p.Reason, coverage = (string)p.Coverage, coverageNote = (string?)p.CoverageNote, chargeable = (bool)p.Chargeable,
        unitPrice = (decimal?)p.UnitPrice, state = PartState(p), createdBy = (string)p.CreatedBy, createdAt = (DateTime)p.CreatedAt,
        stockEffect = (string)p.Source == "Portal" ? "Portal stock" : "Usage record only (SAP is not changed)"
    };

    const string PartSelect = @"SELECT p.*,a.EquipmentCode Equipment,a.Serial FROM dbo.SvcVisitParts p JOIN dbo.SvcAssets a ON a.Company=p.Company AND a.Id=p.AssetId";

    // ---- finding a part: both sources side by side, each row saying where it comes from
    [HttpGet("spares")]
    public async Task<IActionResult> FindSpares([FromQuery] string? q, [FromQuery] string? source, CancellationToken ct)
    {
        var text = (q ?? "").Trim();
        if (text.Length > 60) return Error("Search text is too long.");
        var like = "%" + Regex.Replace(text, @"[%_\[]", m => "[" + m.Value + "]") + "%";
        var technician = string.Equals(User.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value,"Service Technician",StringComparison.OrdinalIgnoreCase);
        if (technician) source = "Portal";
        var spareOnly = technician || source == "Portal";
        var rows = new List<object>();
        using var db = delivery.Connect();
        if (source is null or "" or "Portal")
        {
            // every active portal item is a candidate the moment it is created: no separate "make it a spare" step
            var items = (await db.QueryAsync(@"SELECT TOP (30) Id,ItemCode,Name,Uom,IsSparePart,SellingPrice FROM dbo.SvcItems
                WHERE Company=@Company AND Active=1 AND SapItemCode IS NULL AND (@spareOnly=0 OR IsSparePart=1) AND (@text='' OR ItemCode LIKE @like OR Name LIKE @like) ORDER BY IsSparePart DESC,Name", new { Company, text, like, spareOnly })).ToList();
            var ids = items.Select(i => (int)i.Id).ToArray();
            var bal = ids.Length == 0 ? new List<dynamic>() : (await db.QueryAsync(@"SELECT ItemId,Warehouse,SUM(Quantity) Stock FROM dbo.SvcStockMovements WHERE Company=@Company AND ItemId IN @ids GROUP BY ItemId,Warehouse", new { Company, ids })).ToList();
            foreach (var i in items)
            {
                var mine = bal.Where(b => (int)b.ItemId == (int)i.Id).ToList();
                if (mine.Count == 0) mine.Add(new { ItemId = (int)i.Id, Warehouse = DefaultWarehouse, Stock = 0m });
                foreach (var b in mine)
                    rows.Add(new { source = "Portal", itemId = (int?)(int)i.Id, sapItemCode = (string?)null, itemCode = (string)i.ItemCode, description = (string)i.Name, uom = (string)i.Uom, warehouse = (string)b.Warehouse,
                        stock = (decimal)b.Stock, price = (decimal?)i.SellingPrice, isSpare = (bool)i.IsSparePart });
            }
        }
        var sapAvailable = true; string? sapMessage = null;
        if (source is null or "" or "SAP")
        {
            if (delivery.Local != null) { sapAvailable = false; sapMessage = "SAP is not connected in this mode."; }
            else if (text.Length < 2) { sapMessage = "Type at least 2 characters to search SAP items."; }
            else
            {
                try
                {
                    using var sdb = sap.CreateConnection();
                    var sapRows = await sdb.QueryAsync(@"SELECT TOP (40) i.ItemCode,i.ItemName,i.InvntryUom Uom,w.WhsCode,h.WhsName,w.OnHand,w.IsCommited
                        FROM OITM i LEFT JOIN OITW w ON w.ItemCode=i.ItemCode LEFT JOIN OWHS h ON h.WhsCode=w.WhsCode
                        WHERE (i.frozenFor IS NULL OR i.frozenFor<>'Y') AND (i.ItemCode LIKE @like OR i.ItemName LIKE @like) ORDER BY i.ItemCode,w.OnHand DESC", new { like });
                    foreach (var r in sapRows)
                        rows.Add(new { source = "SAP", itemId = (int?)null, sapItemCode = (string?)(string)r.ItemCode, itemCode = (string)r.ItemCode, description = (string)(r.ItemName ?? r.ItemCode), uom = (string)(r.Uom ?? ""),
                            warehouse = (string)(r.WhsCode ?? ""), warehouseName = (string?)r.WhsName, stock = (decimal)(r.OnHand ?? 0m), available = (decimal)((r.OnHand ?? 0m) - (r.IsCommited ?? 0m)), price = (decimal?)null, isSpare = false });
                }
                catch (Exception e) when (e is not OperationCanceledException) { sapAvailable = false; sapMessage = "SAP items could not be read right now."; }
            }
        }
        return OkData(new { items = rows, sapAvailable, sapMessage });
    }

    // ---- parts of one visit
    [HttpGet("{id:int}/parts")]
    public async Task<IActionResult> VisitParts(int id)
    {
        var rights = await RightsAsync();
        using var db = delivery.Connect();
        var v = db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id });
        if (v == null || !CanWorkTicket(v, rights.All)) return NotFound();
        var rows = db.Query(PartSelect + " WHERE p.Company=@Company AND p.VisitId=@id ORDER BY p.Id", new { Company, id }).Select(ShapePart).ToList();
        return OkData(new { number = v.Number, state = v.State, canEdit = v.State == "In progress" && (rights.Edit || rights.All), parts = rows });
    }

    [HttpPost("{id:int}/parts")]
    public async Task<IActionResult> AddPart(int id, PartInput input)
    {
        var rights = await RightsAsync();
        if (!rights.Edit && !rights.All) return Forbid();
        // SAP is read BEFORE the write transaction so a slow SAP never holds the company lock
        (string Code, string Name, string? Uom, decimal? Stock)? sapItem = null;
        if (input.Source == "SAP")
        {
            var code = (input.SapItemCode ?? "").Trim();
            if (code.Length is 0 or > 50) return Error("Choose a SAP item.");
            if (delivery.Local != null) return Error("SAP is not connected in this mode.");
            var wh = string.IsNullOrWhiteSpace(input.Warehouse) ? null : input.Warehouse.Trim();
            try
            {
                using var sdb = sap.CreateConnection();
                var r = await sdb.QueryFirstOrDefaultAsync(@"SELECT i.ItemCode,i.ItemName,i.InvntryUom Uom,(SELECT SUM(w.OnHand) FROM OITW w WHERE w.ItemCode=i.ItemCode AND (@wh IS NULL OR w.WhsCode=@wh)) Stock
                    FROM OITM i WHERE i.ItemCode=@code AND (i.frozenFor IS NULL OR i.frozenFor<>'Y')", new { code, wh });
                if (r == null) return Error("That SAP item was not found or is not active.");
                sapItem = ((string)r.ItemCode, (string)(r.ItemName ?? r.ItemCode), (string?)r.Uom, (decimal?)r.Stock);
            }
            catch (Exception e) when (e is not OperationCanceledException) { return Error("SAP items could not be read right now. Try again."); }
        }
        return await Write((db, tx) =>
        {
            var v = db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
            if (v == null || !CanWorkTicket(v, rights.All)) return NotFound();
            var key = Key(input.RequestKey);
            var again = db.QuerySingleOrDefault(PartSelect + " WHERE p.Company=@Company AND p.RequestKey=@key", new { Company, key }, tx);
            if (again != null)   // the same submission sent twice: show the first result, change nothing
            {
                Check((int)again.VisitId == id, "That request key was used for another visit.");
                return OkData(new { part = ShapePart(again), duplicate = true });
            }
            Check(v.State == "In progress", "Check in at the site before recording parts.");
            var qty = Qty(input.Quantity);
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcLines WHERE Company=@Company AND VisitId=@id AND AssetId=@a", new { Company, id, a = input.AssetId }, tx) == 1, "Choose the machine this part belongs to (it must be on this visit).");
            var oldSerial = string.IsNullOrWhiteSpace(input.OldSerial) ? null : Field(input.OldSerial, 60);
            var newSerial = string.IsNullOrWhiteSpace(input.NewSerial) ? null : Field(input.NewSerial, 60);
            Check((oldSerial == null) == (newSerial == null), "Enter both the old and the new serial number, or neither.");
            Check(oldSerial == null || !oldSerial.Equals(newSerial, StringComparison.OrdinalIgnoreCase), "The new serial number must differ from the old one.");
            var reason = Field(input.Reason, 300);
            Check(reason.Length >= 3, "Give a short replacement reason.");
            string code, name; string? uom, warehouse; int? itemId = null; string? sapCode = null; decimal? price = null, sapSeen = null;
            if (input.Source == "Portal")
            {
                var it = db.QuerySingleOrDefault(@"SELECT Id,ItemCode,Name,Uom,SellingPrice FROM dbo.SvcItems WHERE Company=@Company AND Id=@i AND Active=1 AND SapItemCode IS NULL AND IsNonStockService=0", new { Company, i = input.ItemId ?? 0 }, tx);
                Check(it != null, "Choose an active portal item.");
                itemId = (int)it!.Id; code = (string)it.ItemCode; name = (string)it.Name; uom = (string?)it.Uom; price = (decimal?)it.SellingPrice; warehouse = Wh(input.Warehouse);
            }
            else if (input.Source == "SAP")
            {
                Check(sapItem != null, "Choose a SAP item.");
                sapCode = sapItem!.Value.Code; code = sapCode; name = sapItem.Value.Name; uom = sapItem.Value.Uom; sapSeen = sapItem.Value.Stock;
                warehouse = string.IsNullOrWhiteSpace(input.Warehouse) ? null : Field(input.Warehouse, 10);
            }
            else throw new Rule("Choose where the part comes from: Portal or SAP.");
            var (coverage, chargeable, note) = Cover(db, tx, input.AssetId, code, name);
            // a SAP part is a usage record from the start; a portal part is recorded first and its stock is deducted by the issue below (or the separate Issue action)
            var batch=NullIfEmpty(Field(input.BatchNo,100,false));
            var serials=NullIfEmpty(Field(input.SerialList,2000,false));
            var partId = db.ExecuteScalar<long>(@"INSERT dbo.SvcVisitParts(Company,VisitId,AssetId,Source,ItemId,SapItemCode,ItemCode,Description,Uom,Warehouse,Quantity,IssuedQty,OldSerial,NewSerial,Reason,Coverage,CoverageNote,Chargeable,UnitPrice,SapStockSeen,RequestKey,CreatedBy,BatchNo,SerialList)
                OUTPUT INSERTED.Id VALUES(@Company,@id,@asset,@Source,@itemId,@sapCode,@code,@name,@uom,@warehouse,@qty,@issued,@oldSerial,@newSerial,@reason,@coverage,@note,@chargeable,@price,@sapSeen,@key,@Me,@batch,@serials)",
                new { Company, id, asset = input.AssetId, input.Source, itemId, sapCode, code, name, uom, warehouse, qty, issued = input.Source == "SAP" ? qty : 0m, oldSerial, newSerial, reason, coverage, note, chargeable, price, sapSeen, key, Me, batch, serials }, tx);
            db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Part added',@Me,@d)", new { Company, id, Me, d = $"{input.Source} {code} x{qty:0.###} · {coverage}" }, tx);
            if (input.Source == "Portal" && input.Issue != false) IssuePortal(db, tx, partId, "iss:" + key);
            return OkData(new { part = ShapePart(db.QuerySingle(PartSelect + " WHERE p.Id=@partId", new { partId }, tx)), duplicate = false });
        });
    }

    /// <summary>Deducts a portal part from portal stock, once. The movement key makes a second attempt for the same part a no-op; the balance may never go below zero.</summary>
    void IssuePortal(IDbConnection db, IDbTransaction tx, long partId, string movementKey)
    {
        var p = db.QuerySingle(PartSelect + " WHERE p.Company=@Company AND p.Id=@partId", new { Company, partId }, tx);
        Check((string)p.Source == "Portal", "SAP parts are usage records: nothing is issued from portal stock.");
        Check((string)p.Status == "Active", "This part was cancelled.");
        Check((decimal)p.IssuedQty == 0, "This part has already been issued.");
        decimal qty = p.Quantity; int itemId = p.ItemId; string wh = p.Warehouse;
        var tracking=db.QuerySingle("SELECT TracksSerial,TracksBatch,IsNonStockService FROM dbo.SvcItems WHERE Company=@Company AND Id=@itemId AND Active=1",new{Company,itemId},tx);
        Check(!(bool)tracking.IsNonStockService,"Non-stock services cannot be issued.");
        Check(!(bool)tracking.TracksBatch || !string.IsNullOrWhiteSpace((string?)p.BatchNo),"Enter the batch number before issuing.");
        if((bool)tracking.TracksSerial){
            var serials=((string?)p.SerialList??"").Split(',',StringSplitOptions.RemoveEmptyEntries|StringSplitOptions.TrimEntries);
            Check(qty==serials.Length && serials.Distinct(StringComparer.OrdinalIgnoreCase).Count()==serials.Length &&
                serials.All(s=>s.Length<=100),"Enter one distinct serial number per unit.");
        }
        var have = PortalBalance(db, tx, itemId, wh);
        Check(have >= qty, $"Not enough portal stock: {have:0.###} on hand in {wh}, {qty:0.###} needed.");
        db.Execute(@"INSERT dbo.SvcStockMovements(Company,ItemId,Warehouse,MovementType,Quantity,VisitId,PartId,Note,RequestKey,CreatedBy) VALUES(@Company,@itemId,@wh,'Issue',@neg,@visit,@partId,@note,@movementKey,@Me)",
            new { Company, itemId, wh, neg = -qty, visit = (int)p.VisitId, partId, note = $"Visit part {partId}", movementKey, Me }, tx);
        db.Execute("UPDATE dbo.SvcVisitParts SET IssuedQty=Quantity,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@partId", new { Company, partId }, tx);
        db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@v,'Part issued',@Me,@d)", new { Company, v = (int)p.VisitId, Me, d = $"Portal {(string)p.ItemCode} x{qty:0.###} from {wh}" }, tx);
    }

    [HttpPost("{id:int}/parts/{partId:long}/issue")]
    public async Task<IActionResult> IssuePart(int id, long partId, PartKey input)
    {
        var rights = await RightsAsync();
        if (!rights.Edit && !rights.All) return Forbid();
        return await Write((db, tx) =>
        {
            var v = db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
            if (v == null || !CanWorkTicket(v, rights.All)) return NotFound();
            var key = Key(input.RequestKey, "iss:");
            if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcStockMovements WHERE Company=@Company AND RequestKey=@key AND PartId=@partId", new { Company, key, partId }, tx) > 0)
                return OkData(new { part = ShapePart(db.QuerySingle(PartSelect + " WHERE p.Id=@partId", new { partId }, tx)), duplicate = true });
            Check(v.State == "In progress", "Parts can be issued only while the visit is in progress.");
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisitParts WHERE Company=@Company AND Id=@partId AND VisitId=@id", new { Company, partId, id }, tx) == 1, "That part is not on this visit.");
            IssuePortal(db, tx, partId, key);
            return OkData(new { part = ShapePart(db.QuerySingle(PartSelect + " WHERE p.Id=@partId", new { partId }, tx)), duplicate = false });
        });
    }

    [HttpPost("{id:int}/parts/{partId:long}/return")]
    public async Task<IActionResult> ReturnPart(int id, long partId, PartMove input)
    {
        var rights = await RightsAsync();
        if (!rights.Edit && !rights.All) return Forbid();
        return await Write((db, tx) =>
        {
            var v = db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
            if (v == null || !CanWorkTicket(v, rights.All)) return NotFound();
            var key = Key(input.RequestKey, "ret:");
            var p = db.QuerySingleOrDefault(PartSelect + " WHERE p.Company=@Company AND p.Id=@partId AND p.VisitId=@id", new { Company, partId, id }, tx);
            Check(p != null, "That part is not on this visit.");
            // a return sent twice (same key) is applied once, for SAP usage records as well as portal stock
            if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcHistory WHERE Company=@Company AND VisitId=@id AND Event='Part returned' AND CHARINDEX(@k,Details)>0", new { Company, id, k = $"[{key}]" }, tx) > 0)
                return OkData(new { part = ShapePart(p!), duplicate = true });
            Check(v.State == "In progress", "Parts can be returned only while the visit is in progress.");
            var qty = Qty(input.Quantity);
            Check((string)p!.Status == "Active", "This part was cancelled.");
            decimal issued = p.IssuedQty, returned = p.ReturnedQty;
            Check(qty <= issued - returned, $"Only {issued - returned:0.###} can still be returned.");
            if ((string)p.Source == "Portal")
                db.Execute(@"INSERT dbo.SvcStockMovements(Company,ItemId,Warehouse,MovementType,Quantity,VisitId,PartId,Note,RequestKey,CreatedBy) VALUES(@Company,@itemId,@wh,'Return',@qty,@id,@partId,@note,@key,@Me)",
                    new { Company, itemId = (int)p.ItemId, wh = (string)p.Warehouse, qty, id, partId, note = $"Return of visit part {partId}", key, Me }, tx);
            db.Execute("UPDATE dbo.SvcVisitParts SET ReturnedQty=ReturnedQty+@qty,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@partId", new { Company, partId, qty }, tx);
            db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Part returned',@Me,@d)", new { Company, id, Me, d = $"{(string)p.Source} {(string)p.ItemCode} x{qty:0.###} [{key}]" }, tx);
            return OkData(new { part = ShapePart(db.QuerySingle(PartSelect + " WHERE p.Id=@partId", new { partId }, tx)), duplicate = false });
        });
    }

    [HttpPost("{id:int}/parts/{partId:long}/cancel")]
    public async Task<IActionResult> CancelPart(int id, long partId)
    {
        var rights = await RightsAsync();
        if (!rights.Edit && !rights.All) return Forbid();
        return await Write((db, tx) =>
        {
            var v = db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
            if (v == null || !CanWorkTicket(v, rights.All)) return NotFound();
            Check(v.State == "In progress", "Parts can be changed only while the visit is in progress.");
            var p = db.QuerySingleOrDefault(PartSelect + " WHERE p.Company=@Company AND p.Id=@partId AND p.VisitId=@id", new { Company, partId, id }, tx);
            Check(p != null, "That part is not on this visit.");
            Check((string)p!.Status == "Active", "This part is already cancelled.");
            // portal stock that left the shelf is put back by a return, never by deleting history
            Check((string)p.Source == "SAP" || (decimal)p.IssuedQty == 0, "This part was issued from portal stock. Return it instead of cancelling.");
            db.Execute("UPDATE dbo.SvcVisitParts SET Status='Cancelled',UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@partId", new { Company, partId }, tx);
            db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Part cancelled',@Me,@d)", new { Company, id, Me, d = $"{(string)p.Source} {(string)p.ItemCode}" }, tx);
            return OkData(new { part = ShapePart(db.QuerySingle(PartSelect + " WHERE p.Id=@partId", new { partId }, tx)) });
        });
    }

    // ---- portal stock: only the Service masters role receives or adjusts it
    [HttpGet("stock")]
    public IActionResult Stock([FromQuery] string? q)
    {
        var text = (q ?? "").Trim();
        if (text.Length > 60) return Error("Search text is too long.");
        using var db = delivery.Connect();
        var rows = db.Query(@"SELECT i.Id itemId,i.ItemCode itemCode,i.Name description,i.Uom uom,i.IsSparePart isSpare,i.SellingPrice price,m.Warehouse warehouse,
                SUM(m.Quantity) stock,SUM(CASE WHEN m.MovementType='Receipt' THEN m.Quantity ELSE 0 END) received,SUM(CASE WHEN m.MovementType='Issue' THEN -m.Quantity ELSE 0 END) issued,
                SUM(CASE WHEN m.MovementType='Return' THEN m.Quantity ELSE 0 END) returned
            FROM dbo.SvcItems i LEFT JOIN dbo.SvcStockMovements m ON m.Company=i.Company AND m.ItemId=i.Id
            WHERE i.Company=@Company AND i.SapItemCode IS NULL AND i.Active=1 AND (@text='' OR i.ItemCode LIKE '%'+@text+'%' OR i.Name LIKE '%'+@text+'%')
            GROUP BY i.Id,i.ItemCode,i.Name,i.Uom,i.IsSparePart,i.SellingPrice,m.Warehouse ORDER BY i.Name,m.Warehouse", new { Company, text });
        return OkData(new { source = "Portal", rows });
    }

    [HttpGet("stock/movements")]
    public IActionResult StockMovements([FromQuery] int itemId)
    {
        using var db = delivery.Connect();
        return OkData(db.Query(@"SELECT TOP (200) m.Id id,m.MovementType type,m.Quantity quantity,m.Warehouse warehouse,m.VisitId visitId,v.Number number,m.Note note,m.CreatedBy createdBy,m.CreatedAt createdAt
            FROM dbo.SvcStockMovements m LEFT JOIN dbo.SvcVisits v ON v.Company=m.Company AND v.Id=m.VisitId WHERE m.Company=@Company AND m.ItemId=@itemId ORDER BY m.Id DESC", new { Company, itemId }));
    }

    [HttpPost("stock/receipts")]
    public async Task<IActionResult> Receive(ReceiptInput input)
    {
        if (!(await RightsAsync()).Masters) return Forbid();
        return await Write((db, tx) =>
        {
            var key = Key(input.RequestKey, "rcv:");
            var existing = db.QuerySingleOrDefault("SELECT Id,ItemId,Warehouse,Quantity FROM dbo.SvcStockMovements WHERE Company=@Company AND RequestKey=@key", new { Company, key }, tx);
            if (existing != null) return OkData(new { id = (long)existing.Id, balance = PortalBalance(db, tx, (int)existing.ItemId, (string)existing.Warehouse), duplicate = true });
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcItems WHERE Company=@Company AND Id=@i AND Active=1 AND SapItemCode IS NULL", new { Company, i = input.ItemId }, tx) == 1,
                "Receive stock only for an active portal item. SAP item stock is received in SAP.");
            var wh = Wh(input.Warehouse); var qty = Qty(input.Quantity);
            Check(input.UnitCost is null or >= 0, "Unit cost cannot be negative.");
            var note = string.IsNullOrWhiteSpace(input.Note) ? null : Field(input.Note, 200);
            var mid = db.ExecuteScalar<long>(@"INSERT dbo.SvcStockMovements(Company,ItemId,Warehouse,MovementType,Quantity,UnitCost,Note,RequestKey,CreatedBy) OUTPUT INSERTED.Id
                VALUES(@Company,@ItemId,@wh,'Receipt',@qty,@UnitCost,@note,@key,@Me)", new { Company, input.ItemId, wh, qty, input.UnitCost, note, key, Me }, tx);
            Audit(db, tx, "Stock", input.ItemId, "Receipt", $"{qty:0.###} into {wh}");
            return OkData(new { id = mid, balance = PortalBalance(db, tx, input.ItemId, wh), duplicate = false });
        });
    }

    [HttpPost("stock/adjust")]
    public async Task<IActionResult> Adjust(AdjustInput input)
    {
        if (!(await RightsAsync()).Masters) return Forbid();
        return await Write((db, tx) =>
        {
            var key = Key(input.RequestKey, "adj:");
            if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcStockMovements WHERE Company=@Company AND RequestKey=@key", new { Company, key }, tx) > 0)
                return OkData(new { balance = PortalBalance(db, tx, input.ItemId, Wh(input.Warehouse)), duplicate = true });
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcItems WHERE Company=@Company AND Id=@i AND Active=1 AND SapItemCode IS NULL", new { Company, i = input.ItemId }, tx) == 1, "Adjust stock only for an active portal item.");
            var wh = Wh(input.Warehouse);
            Check(input.Quantity != 0 && Math.Abs(input.Quantity) <= 100000 && decimal.Round(input.Quantity, 3) == input.Quantity, "Enter a non-zero quantity (negative to reduce).");
            var note = Field(input.Note, 200);
            Check(PortalBalance(db, tx, input.ItemId, wh) + input.Quantity >= 0, "Stock cannot go below zero.");
            db.Execute("INSERT dbo.SvcStockMovements(Company,ItemId,Warehouse,MovementType,Quantity,Note,RequestKey,CreatedBy) VALUES(@Company,@ItemId,@wh,'Adjust',@Quantity,@note,@key,@Me)", new { Company, input.ItemId, wh, input.Quantity, note, key, Me }, tx);
            Audit(db, tx, "Stock", input.ItemId, "Adjust", $"{input.Quantity:0.###} in {wh}: {note}");
            return OkData(new { balance = PortalBalance(db, tx, input.ItemId, wh), duplicate = false });
        });
    }

    // ---- reports: inventory and service usage, and a customer's replacement history
    [HttpGet("reports/spares")]
    public async Task<IActionResult> SparesReport([FromQuery] DateTime? from, [FromQuery] DateTime? to, [FromQuery] string? source, [FromQuery] int? customerId)
    {
        var rights = await RightsAsync();
        if (!rights.All && !rights.Masters) return Forbid();
        if (source is not (null or "" or "Portal" or "SAP")) return Error("Source must be Portal or SAP.");
        var f = (from ?? DateTime.UtcNow.Date.AddDays(-90)).Date; var t = (to ?? DateTime.UtcNow.Date).Date;
        using var db = delivery.Connect();
        var name = customerId is int cid ? db.QuerySingleOrDefault<string>("SELECT Name FROM dbo.SvcCustomers WHERE Company=@Company AND Id=@cid", new { Company, cid }) : null;
        if (customerId != null && name == null) return NotFound();
        var rows = db.Query(@"SELECT v.Number number,v.VisitDate visitDate,v.Customer customer,v.Site site,a.EquipmentCode equipment,a.Serial serial,p.Source source,p.ItemCode itemCode,p.Description description,p.Warehouse warehouse,
                p.IssuedQty issued,p.ReturnedQty returned,p.IssuedQty-p.ReturnedQty net,p.OldSerial oldSerial,p.NewSerial newSerial,p.Reason reason,p.Coverage coverage,p.Chargeable chargeable,p.UnitPrice unitPrice,
                CASE WHEN p.Chargeable=1 AND p.UnitPrice IS NOT NULL THEN (p.IssuedQty-p.ReturnedQty)*p.UnitPrice END amount
            FROM dbo.SvcVisitParts p JOIN dbo.SvcVisits v ON v.Company=p.Company AND v.Id=p.VisitId JOIN dbo.SvcAssets a ON a.Company=p.Company AND a.Id=p.AssetId
            WHERE p.Company=@Company AND p.Status='Active' AND v.VisitDate BETWEEN @f AND @t AND (@source IS NULL OR p.Source=@source) AND (@name IS NULL OR v.Customer=@name) ORDER BY v.VisitDate DESC,v.Number",
            new { Company, f, t, source = string.IsNullOrEmpty(source) ? null : source, name }).ToList();
        // one line per (source, code): portal and SAP items with the same code are listed separately and never added together
        var summary = rows.GroupBy(r => new { s = (string)r.source, c = (string)r.itemCode }).Select(g => new
        {
            source = g.Key.s, itemCode = g.Key.c, description = (string)g.First().description,
            issued = g.Sum(x => (decimal)x.issued), returned = g.Sum(x => (decimal)x.returned), net = g.Sum(x => (decimal)x.net),
            coveredQty = g.Where(x => !(bool)x.chargeable).Sum(x => (decimal)x.net), chargeableQty = g.Where(x => (bool)x.chargeable).Sum(x => (decimal)x.net),
            chargeableAmount = g.Sum(x => (decimal?)x.amount ?? 0m)
        }).OrderBy(x => x.source).ThenBy(x => x.itemCode).ToList();
        return OkData(new { from = f, to = t, rows, summary, totals = new { net = summary.Sum(s => s.net), coveredQty = summary.Sum(s => s.coveredQty), chargeableQty = summary.Sum(s => s.chargeableQty), chargeableAmount = summary.Sum(s => s.chargeableAmount) } });
    }

    [HttpGet("customers/{id:int}/replacements")]
    public async Task<IActionResult> Replacements(int id)
    {
        var rights = await RightsAsync();
        if (!rights.All && !rights.Masters) return Forbid();
        using var db = delivery.Connect();
        var name = db.QuerySingleOrDefault<string>("SELECT Name FROM dbo.SvcCustomers WHERE Company=@Company AND Id=@id", new { Company, id });
        if (name == null) return NotFound();
        return OkData(db.Query(@"SELECT v.Id visitId,v.Number number,v.VisitDate visitDate,v.State state,a.EquipmentCode equipment,a.Serial serial,p.Source source,p.ItemCode itemCode,p.Description description,p.IssuedQty-p.ReturnedQty net,
                p.OldSerial oldSerial,p.NewSerial newSerial,p.Reason reason,p.Coverage coverage,p.Chargeable chargeable
            FROM dbo.SvcVisitParts p JOIN dbo.SvcVisits v ON v.Company=p.Company AND v.Id=p.VisitId JOIN dbo.SvcAssets a ON a.Company=p.Company AND a.Id=p.AssetId
            WHERE p.Company=@Company AND v.Customer=@name AND p.Status='Active' AND p.IssuedQty>0 ORDER BY v.VisitDate DESC,p.Id DESC", new { Company, name }));
    }
}
