using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers;

/// <summary>
/// Sales orders for Service, from two sources that are never mixed up:
///   Portal - a Service order created here (SvcSalesOrders). Nothing is posted to SAP.
///   SAP    - a real sales order, read-only (ORDR/RDR1) for the customer's SAP card; the portal only reads it and never creates or changes one.
/// A machine keeps the order number as its order reference, so scheduling groups machines by it as before.
/// </summary>
public sealed partial class FieldServiceController
{
    public record OrderLineInput(int ItemId, decimal Quantity, decimal UnitPrice);
    public record OrderInput(int CustomerId, DateTime? OrderDate, string? CustomerPo, string? Note, List<OrderLineInput>? Lines, string RequestKey);

    // ---- finding a customer's orders: portal orders and real SAP orders side by side
    [HttpGet("orders/lookup")]
    public async Task<IActionResult> OrderLookup([FromQuery] int customerId, [FromQuery] string? q, CancellationToken ct)
    {
        using var db = delivery.Connect();
        var cust = db.QuerySingleOrDefault("SELECT Id,Name,SapCardCode FROM dbo.SvcCustomers WHERE Company=@Company AND Id=@customerId", new { Company, customerId });
        if (cust == null) return NotFound();
        var text = (q ?? "").Trim();
        if (text.Length > 40) return Error("Search text is too long.");
        var rows = new List<object>();
        var like = "%" + text.Replace("[", "[[]").Replace("%", "[%]").Replace("_", "[_]") + "%";
        foreach (var o in db.Query(@"SELECT TOP (50) o.Id,o.Number,o.OrderDate,o.Status,o.CustomerPo,
                (SELECT SUM(l.Quantity*l.UnitPrice) FROM dbo.SvcSalesOrderLines l WHERE l.OrderId=o.Id) Total,(SELECT COUNT(*) FROM dbo.SvcSalesOrderLines l WHERE l.OrderId=o.Id) Lines
            FROM dbo.SvcSalesOrders o WHERE o.Company=@Company AND o.CustomerId=@customerId AND (@text='' OR o.Number LIKE @like OR o.CustomerPo LIKE @like) ORDER BY o.Id DESC", new { Company, customerId, text, like }))
            rows.Add(new { source = "Portal", key = (long)o.Id, number = (string)o.Number, orderRef = (string)o.Number, date = (DateTime)o.OrderDate, status = (string)o.Status, customerPo = (string?)o.CustomerPo, total = (decimal?)o.Total, lines = (int)o.Lines });
        var sapAvailable = true; string? sapMessage = null;
        if (delivery.Local != null) { sapAvailable = false; sapMessage = "SAP is not connected in this mode."; }
        else
        {
            try
            {
                using var sdb = sap.CreateConnection();
                var card = (string?)cust.SapCardCode;
                var name = (string)cust.Name;
                var sapRows = await sdb.QueryAsync(@"SELECT TOP (50) o.DocEntry,o.DocNum,o.DocDate,o.DocStatus,o.CANCELED,o.NumAtCard,o.DocTotal,(SELECT COUNT(*) FROM RDR1 r WHERE r.DocEntry=o.DocEntry) Lines
                    FROM ORDR o WHERE o.CANCELED<>'Y' AND ((@card IS NOT NULL AND o.CardCode=@card) OR (@card IS NULL AND o.CardName=@name))
                      AND (@text='' OR CAST(o.DocNum AS nvarchar(20)) LIKE @like OR o.NumAtCard LIKE @like) ORDER BY o.DocEntry DESC", new { card, name, text, like });
                foreach (var o in sapRows)
                    rows.Add(new { source = "SAP", key = (long)o.DocEntry, number = "SAP SO " + (int)o.DocNum, orderRef = "SAP-" + (int)o.DocNum, date = (DateTime)o.DocDate, status = (string)o.DocStatus == "O" ? "Open" : "Closed",
                        customerPo = (string?)o.NumAtCard, total = (decimal?)o.DocTotal, lines = (int)o.Lines });
                if (card == null && sapRows.Count() == 0) sapMessage = "No SAP customer code is saved for this customer, so SAP orders were matched by exact name.";
            }
            catch (Exception e) when (e is not OperationCanceledException) { sapAvailable = false; sapMessage = "SAP orders could not be read right now."; }
        }
        return OkData(new { customer = (string)cust.Name, orders = rows, sapAvailable, sapMessage });
    }

    // ---- the lines of one order, each matched to a Service item when one exists, so a machine can be registered from it
    [HttpGet("orders/{source}/{key:long}")]
    public async Task<IActionResult> OrderLines(string source, long key, CancellationToken ct)
    {
        using var db = delivery.Connect();
        if (source == "Portal")
        {
            var o = db.QuerySingleOrDefault("SELECT Id,Number,OrderDate,Status,CustomerPo,Note,CustomerId FROM dbo.SvcSalesOrders WHERE Company=@Company AND Id=@key", new { Company, key = (int)key });
            if (o == null) return NotFound();
            var lines = db.Query("SELECT LineNumber line,ItemId serviceItemId,ItemCode itemCode,Description description,Uom uom,Quantity quantity,UnitPrice unitPrice FROM dbo.SvcSalesOrderLines WHERE OrderId=@key ORDER BY LineNumber", new { key = (int)key });
            return OkData(new { source, number = (string)o.Number, orderRef = (string)o.Number, status = (string)o.Status, customerPo = (string?)o.CustomerPo, note = (string?)o.Note, lines });
        }
        if (source != "SAP") return Error("Source must be Portal or SAP.");
        if (delivery.Local != null) return Error("SAP is not connected in this mode.");
        try
        {
            using var sdb = sap.CreateConnection();
            var o = await sdb.QueryFirstOrDefaultAsync("SELECT DocEntry,DocNum,DocStatus,NumAtCard,CardCode,CardName FROM ORDR WHERE DocEntry=@key AND CANCELED<>'Y'", new { key = (int)key });
            if (o == null) return NotFound();
            // a SAP order may only be read by someone who can see this customer; it must belong to a Service customer of this company
            var owned = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcCustomers WHERE Company=@Company AND ((SapCardCode IS NOT NULL AND SapCardCode=@card) OR (SapCardCode IS NULL AND Name=@name))", new { Company, card = (string)o.CardCode, name = (string)o.CardName });
            if (owned == 0) return NotFound();
            var raw = (await sdb.QueryAsync("SELECT LineNum,ItemCode,Dscription,unitMsr,Quantity,Price FROM RDR1 WHERE DocEntry=@key ORDER BY LineNum", new { key = (int)key })).ToList();
            var codes = raw.Select(r => (string)r.ItemCode).Distinct().ToList();
            var map = codes.Count == 0 ? new Dictionary<string, int>() : db.Query("SELECT Id,ItemCode,SapItemCode FROM dbo.SvcItems WHERE Company=@Company AND Active=1 AND (ItemCode IN @codes OR SapItemCode IN @codes)", new { Company, codes })
                .SelectMany(i => new[] { ((string)i.ItemCode, (int)i.Id), ((string?)i.SapItemCode ?? "", (int)i.Id) }).Where(p => p.Item1 != "").GroupBy(p => p.Item1).ToDictionary(g => g.Key, g => g.First().Item2);
            var lines = raw.Select((r, i) => new { line = i + 1, serviceItemId = map.TryGetValue((string)r.ItemCode, out var id) ? (int?)id : null, itemCode = (string)r.ItemCode, description = (string)(r.Dscription ?? r.ItemCode), uom = (string?)r.unitMsr, quantity = (decimal)r.Quantity, unitPrice = (decimal)(r.Price ?? 0m) }).ToList();
            return OkData(new { source, number = "SAP SO " + (int)o.DocNum, orderRef = "SAP-" + (int)o.DocNum, status = (string)o.DocStatus == "O" ? "Open" : "Closed", customerPo = (string?)o.NumAtCard, note = (string?)null, lines });
        }
        catch (Exception e) when (e is not OperationCanceledException) { return Error("SAP orders could not be read right now."); }
    }

    // ---- creating a portal Service order (portal only: nothing is written to SAP)
    [HttpPost("orders"), RequirePermission("Service.Create")]
    public Task<IActionResult> CreateOrder(OrderInput input) => Write((db, tx) =>
    {
        var key = Key(input.RequestKey);
        var again = db.QuerySingleOrDefault("SELECT Id,Number FROM dbo.SvcSalesOrders WHERE Company=@Company AND RequestKey=@key", new { Company, key }, tx);
        if (again != null) return OkData(new { id = (int)again.Id, number = (string)again.Number, duplicate = true });
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcCustomers WHERE Company=@Company AND Id=@CustomerId AND Active=1", new { Company, input.CustomerId }, tx) == 1, "Choose an active service customer.");
        Check(input.Lines is { Count: > 0 and <= 100 }, "Add 1 to 100 order lines.");
        var date = (input.OrderDate ?? DateTime.UtcNow).Date;
        Check(date.Year is >= 2000 and < 2200, "Enter a valid order date.");
        var po = string.IsNullOrWhiteSpace(input.CustomerPo) ? null : Field(input.CustomerPo, 60);
        var note = string.IsNullOrWhiteSpace(input.Note) ? null : Field(input.Note, 300);
        var items = db.Query("SELECT Id,ItemCode,Name,Uom FROM dbo.SvcItems WHERE Company=@Company AND Active=1 AND Id IN @ids", new { Company, ids = input.Lines!.Select(l => l.ItemId).Distinct().ToList() }, tx).ToDictionary(i => (int)i.Id);
        foreach (var l in input.Lines!)
        {
            Check(items.ContainsKey(l.ItemId), "Every line needs an active Service item.");
            Check(l.Quantity > 0 && l.Quantity <= 1_000_000, "Quantities must be greater than zero.");
            Check(l.UnitPrice >= 0 && l.UnitPrice <= 100_000_000, "Prices cannot be negative.");
        }
        var next = (db.ExecuteScalar<int?>("SELECT MAX(TRY_CAST(SUBSTRING(Number,4,10) AS int)) FROM dbo.SvcSalesOrders WHERE Company=@Company AND Number LIKE 'SO-%'", new { Company }, tx) ?? 0) + 1;
        var number = "SO-" + next.ToString("D6");
        var id = db.ExecuteScalar<int>(@"INSERT dbo.SvcSalesOrders(Company,Number,CustomerId,OrderDate,CustomerPo,Note,RequestKey,CreatedBy) VALUES(@Company,@number,@CustomerId,@date,@po,@note,@key,@Me);
            SELECT CAST(SCOPE_IDENTITY() AS int)", new { Company, number, input.CustomerId, date, po, note, key, Me }, tx);
        var n = 0;
        db.Execute(@"INSERT dbo.SvcSalesOrderLines(OrderId,LineNumber,ItemId,ItemCode,Description,Uom,Quantity,UnitPrice) VALUES(@id,@n,@ItemId,@code,@desc,@uom,@Quantity,@UnitPrice)",
            input.Lines!.Select(l => { var it = items[l.ItemId]; return new { id, n = ++n, l.ItemId, code = (string)it.ItemCode, desc = (string)it.Name, uom = (string?)it.Uom, l.Quantity, l.UnitPrice }; }), tx);
        Audit(db, tx, "Order", id, "Order created", $"{number} · {input.Lines!.Count} line(s)");
        return OkData(new { id, number, duplicate = false });
    });

    [HttpGet("orders")]
    public IActionResult ListOrders([FromQuery] int? customerId)
    {
        using var db = delivery.Connect();
        return OkData(db.Query(@"SELECT TOP (200) o.Id id,o.Number number,o.OrderDate orderDate,o.Status status,o.CustomerPo customerPo,c.Name customer,o.CreatedBy createdBy,
                (SELECT SUM(l.Quantity*l.UnitPrice) FROM dbo.SvcSalesOrderLines l WHERE l.OrderId=o.Id) total,(SELECT COUNT(*) FROM dbo.SvcSalesOrderLines l WHERE l.OrderId=o.Id) lines
            FROM dbo.SvcSalesOrders o JOIN dbo.SvcCustomers c ON c.Company=o.Company AND c.Id=o.CustomerId WHERE o.Company=@Company AND (@customerId IS NULL OR o.CustomerId=@customerId) ORDER BY o.Id DESC", new { Company, customerId }));
    }

    [HttpPost("orders/{id:int}/cancel"), RequirePermission("Service.Create")]
    public Task<IActionResult> CancelOrder(int id) => Write((db, tx) =>
    {
        var o = db.QuerySingleOrDefault("SELECT Number,Status FROM dbo.SvcSalesOrders WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
        if (o == null) return NotFound();
        Check((string)o.Status == "Open", "Only an open order can be cancelled.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcAssets WHERE Company=@Company AND OrderNo=@n AND Active=1", new { Company, n = (string)o.Number }, tx) == 0, "Machines are registered under this order; it can no longer be cancelled.");
        db.Execute("UPDATE dbo.SvcSalesOrders SET Status='Cancelled' WHERE Id=@id", new { id }, tx);
        Audit(db, tx, "Order", id, "Order cancelled", (string)o.Number);
        return OkData(new { id, status = "Cancelled" });
    });
}

public sealed partial class FieldServiceController
{
    /// <summary>Finds the SAP customer that a Service customer corresponds to (saved SAP card code first, otherwise an exact name match), so the Sales order form can start with the customer already chosen. Read-only.</summary>
    [HttpGet("customers/{id:int}/sap-match")]
    public async Task<IActionResult> SapMatch(int id, CancellationToken ct)
    {
        using var db = delivery.Connect();
        var c = db.QuerySingleOrDefault("SELECT Id,Name,SapCardCode,Mobile,Email FROM dbo.SvcCustomers WHERE Company=@Company AND Id=@id", new { Company, id });
        if (c == null) return NotFound();
        var matches = new List<object>();
        if (delivery.Local == null)
        {
            try
            {
                using var sdb = sap.CreateConnection();
                var code = (string?)c.SapCardCode; var name = (string)c.Name;
                var rows = await sdb.QueryAsync(@"SELECT TOP (5) CardCode,CardName FROM OCRD WHERE CardType='C' AND frozenFor<>'Y' AND ((@code IS NOT NULL AND CardCode=@code) OR (@code IS NULL AND CardName=@name)) ORDER BY CardName", new { code, name });
                foreach (var r in rows) matches.Add(new { cardCode = (string)r.CardCode, cardName = (string)r.CardName });
            }
            catch (Exception e) when (e is not OperationCanceledException) { return Error("SAP customers could not be read right now."); }
        }
        return OkData(new { id, name = (string)c.Name, mobile = (string?)c.Mobile, email = (string?)c.Email, matches });
    }
}
