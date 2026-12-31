using Dapper;
using Microsoft.AspNetCore.Mvc;

namespace SAPB1.Api.Controllers;

public sealed partial class CustomerPortalController
{
    [HttpGet("standby")]
    public IActionResult StandbyRequests()
    {
        using var db=delivery.Connect();
        var w=Session(db);
        if(w==null)return Fail("Please sign in again.",401);
        return Ok_(db.Query(@"SELECT o.Id id,v.Id visitId,v.Number number,o.Eta eta,o.Expires expires,s.WindowEnd windowEnd
          FROM dbo.SvcStandbyOffer o JOIN dbo.SvcVisits v ON v.Company=o.Company AND v.Id=o.VisitId
          JOIN dbo.SvcStandbyCase s ON s.Company=o.Company AND s.VisitId=o.VisitId
          WHERE o.Company=@Company AND v.Customer=@Name AND o.Status='Awaiting approval'
            AND o.Expires>SYSUTCDATETIME() AND s.Status='Finding replacement' ORDER BY o.Id DESC",w));
    }

    [HttpPost("standby/{offerId:long}")]
    public async Task<IActionResult> DecideStandby(long offerId, [FromBody] StandbyDecision input)
    {
        using var db=delivery.Connect();db.Open();
        var w=Session(db);
        if(w==null)return Fail("Please sign in again.",401);
        if(input.Decision is not ("Approve" or "Decline"))return Fail("Choose approve or decline.");
        using var tx=db.BeginTransaction();
        int locked=db.QuerySingle<int>(@"DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource=@resource,
          @LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000; SELECT @n;",
          new{resource="Service/"+w.Company.ToUpperInvariant()},tx);
        if(locked<0)return Fail("Please retry.",409);
        var p=new{w.Company,w.Name,offerId};
        var row=db.QuerySingleOrDefault(@"SELECT o.VisitId FROM dbo.SvcStandbyOffer o
          JOIN dbo.SvcVisits v ON v.Company=o.Company AND v.Id=o.VisitId
          JOIN dbo.SvcStandbyCase s ON s.Company=o.Company AND s.VisitId=o.VisitId
          WHERE o.Company=@Company AND v.Customer=@Name AND o.Id=@offerId AND o.Status='Awaiting approval'
            AND o.Expires>SYSUTCDATETIME() AND s.Status='Finding replacement' AND v.State IN ('Planned','Assigned')",p,tx);
        if(row==null)return Fail("This approval has expired or is no longer available.",409);
        int visitId=(int)row.VisitId;
        string status=input.Decision=="Approve"?"Customer approved":"Customer declined";
        db.Execute("UPDATE dbo.SvcStandbyOffer SET Status=@status,ApprovalNote=@note WHERE Company=@Company AND Id=@offerId",
          new{w.Company,offerId,status,note=input.Decision},tx);
        db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@visitId,@status,'Customer',@note)",
          new{w.Company,visitId,status,note="Offer "+offerId},tx);
        tx.Commit();
        await delivery.Process(w.Company);
        return Ok_(new{status});
    }
    public record StandbyDecision(string Decision);
}
