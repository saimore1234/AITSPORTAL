using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Services.Field;

namespace SAPB1.Api.Controllers;

// Mobile-app endpoints of the customer portal: the notification inbox and push device registration. Same customer session as everything else here.
public sealed partial class CustomerPortalController
{
    public record DeviceInput(string? Token, string? Platform);
    public record ReadInput(long[]? Ids, bool All = false);

    void Device(System.Data.IDbConnection db, Who w, string action, string detail) =>
        db.Execute("INSERT dbo.SvcAudit(Company,EntityType,EntityId,Action,ChangedBy,Detail) VALUES(@Company,'Customer',@sid,@action,@actor,@detail)", new { w.Company, sid = w.CustomerId.ToString(), action, actor = "customer:" + w.CustomerId, detail });

    /// <summary>What was done on the customer's own ticket: the photographs and the inspection summary per machine. Nothing here for someone else's ticket (404).</summary>
    [HttpGet("tickets/{id:int}/work"), ResponseCache(NoStore = true)]
    public async Task<IActionResult> Work(int id)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id AND Customer=@name AND Active=1", new { w.Company, id, name = w.Name }) != 1) return Fail("Not found.", 404);
        var photos = await db.QueryAsync(@"SELECT a.Id AS id,a.Category AS category,a.EquipmentId AS equipmentId FROM dbo.SvcAttachments a WHERE a.Company=@Company AND a.EntityType='Ticket' AND a.EntityId=@sid AND a.Active=1
            AND a.Category IN ('Complaint','BeforeService','AfterService') ORDER BY a.Id", new { w.Company, sid = id.ToString() });
        var work = await db.QueryAsync(@"SELECT a.Id AS assetId,a.Item AS item,a.Serial AS serial,i.Result AS result,i.Observed AS observed,i.WorkPerformed AS workPerformed,i.RecordedAt AS recordedAt
            FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId LEFT JOIN dbo.SvcInspections i ON i.Company=l.Company AND i.VisitId=l.VisitId AND i.AssetId=l.AssetId
            WHERE l.Company=@Company AND l.VisitId=@id ORDER BY a.Serial", new { w.Company, id });
        var parts = await db.QueryAsync(PartsSql + " AND p.VisitId=@id ORDER BY p.Id", new { w.Company, id, name = w.Name });
        return Ok_(new { photos, work, parts });
    }

    // only parts that really left stock (or were used) and are still net of returns; the customer sees what was fitted, why, and whether it is covered or charged
    const string PartsSql = @"SELECT p.Id AS id,p.VisitId AS visitId,v.Number AS number,v.VisitDate AS visitDate,a.Serial AS serial,a.Item AS equipment,p.ItemCode AS itemCode,p.Description AS description,
            p.IssuedQty-p.ReturnedQty AS quantity,p.OldSerial AS oldSerial,p.NewSerial AS newSerial,p.Reason AS reason,p.Coverage AS coverage,p.CoverageNote AS coverageNote,p.Chargeable AS chargeable,
            CASE WHEN p.Chargeable=1 AND p.UnitPrice IS NOT NULL THEN (p.IssuedQty-p.ReturnedQty)*p.UnitPrice END AS amount
        FROM dbo.SvcVisitParts p JOIN dbo.SvcVisits v ON v.Company=p.Company AND v.Id=p.VisitId JOIN dbo.SvcAssets a ON a.Company=p.Company AND a.Id=p.AssetId
        WHERE p.Company=@Company AND v.Customer=@name AND p.Status='Active' AND p.IssuedQty>p.ReturnedQty";

    /// <summary>Every part fitted to this customer's own machines on closed visits, newest first: the replacement history, with old and new serial numbers.</summary>
    [HttpGet("replacements"), ResponseCache(NoStore = true)]
    public async Task<IActionResult> Replacements()
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        return Ok_(await db.QueryAsync(PartsSql + " AND v.State='Closed' ORDER BY v.VisitDate DESC,p.Id DESC", new { w.Company, name = w.Name }));
    }

    [HttpGet("notifications"), ResponseCache(NoStore = true)]
    public async Task<IActionResult> Notifications()
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        return Ok_(await MobileInbox.Customer(db, w.Company, w.Name, "customer:" + w.CustomerId));
    }

    [HttpPost("notifications/read")]
    public async Task<IActionResult> MarkRead(ReadInput input)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        var principal = "customer:" + w.CustomerId;
        // only this customer's own events can be marked, whatever ids are sent
        var own = (await db.QueryAsync<long>(@"SELECT h.Id FROM dbo.SvcHistory h JOIN dbo.SvcVisits v ON v.Company=h.Company AND v.Id=h.VisitId WHERE h.Company=@Company AND v.Customer=@name
            AND (@all=1 OR h.Id IN @ids)", new { w.Company, name = w.Name, all = input.All ? 1 : 0, ids = (input.Ids ?? []).Take(200).DefaultIfEmpty(-1).ToArray() })).ToList();
        await MobileInbox.MarkRead(db, w.Company, principal, own);
        return Ok_(new { marked = own.Count });
    }

    [HttpPost("devices")]
    public async Task<IActionResult> RegisterDevice(DeviceInput input)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        var r = await MobileInbox.Register(db, protection, w.Company, "customer:" + w.CustomerId, "Customer", input.Token, input.Platform);
        if (!r.Ok) return Fail(r.Message!);
        Device(db, w, "DeviceRegistered", input.Platform ?? "");
        return Ok_(new { ok = true });
    }

    [HttpPost("devices/revoke")]
    public async Task<IActionResult> RevokeDevice(DeviceInput input)
    {
        using var db = delivery.Connect();
        var w = Session(db);
        if (w == null) return Fail("Please sign in again.", 401);
        var n = await MobileInbox.Revoke(db, w.Company, "customer:" + w.CustomerId, input.Token);
        if (n > 0) Device(db, w, "DeviceRevoked", "");
        return Ok_(new { revoked = n });
    }
}
