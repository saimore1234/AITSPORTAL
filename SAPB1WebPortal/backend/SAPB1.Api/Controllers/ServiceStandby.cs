using Dapper;
using Microsoft.AspNetCore.Mvc;
using System.Data;
namespace SAPB1.Api.Controllers;

public sealed partial class FieldServiceController
{
    public record SupportChange(string Action,int Id=0,int Target=0,string Note="",string Serial="",DateTime? Due=null);

    [HttpGet("standby")]
    public async Task<IActionResult> SupportDesk()
    {
        var r=await RightsAsync();
        if(!r.All)return Forbid();
        using var db=delivery.Connect();
        var p=new{Company};
        var customers=db.Query(@"SELECT c.Id id,c.Name name,h.ParentId parentId FROM SvcCustomers c LEFT JOIN SvcParent h ON h.Company=c.Company AND h.ChildId=c.Id WHERE c.Company=@Company AND c.Active=1 ORDER BY c.Name",p);
        var calls=db.Query(@"SELECT v.Id id,a.Id assetId,concat(v.Number,' · ',v.Customer,' · ',a.Item,' / ',a.Serial) label FROM SvcVisits v JOIN SvcLines l ON l.Company=v.Company AND l.VisitId=v.Id JOIN SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId WHERE v.Company=@Company AND v.Active=1 AND v.State IN ('Planned','Assigned','In progress') AND NOT EXISTS(SELECT 1 FROM SvcLoan x WHERE x.Company=v.Company AND x.AssetId=a.Id AND x.Finished IS NULL) ORDER BY v.Id DESC",p);
        var units=db.Query("SELECT u.Id id,u.Model model,u.Serial serial FROM SvcStandbyUnit u WHERE Company=@Company AND NOT EXISTS(SELECT 1 FROM SvcLoan x WHERE x.Company=u.Company AND x.UnitId=u.Id AND Finished IS NULL) ORDER BY Model",p);
        var loans=db.Query(@"SELECT x.Id id,x.Stage stage,x.Due due,v.Customer customer,v.Number number,v.Id visitId,a.Serial original,u.Model model,u.Serial serial,x.Finished finished FROM SvcLoan x JOIN SvcVisits v ON v.Company=x.Company AND v.Id=x.VisitId JOIN SvcAssets a ON a.Company=x.Company AND a.Id=x.AssetId LEFT JOIN SvcStandbyUnit u ON u.Company=x.Company AND u.Id=x.UnitId WHERE x.Company=@Company ORDER BY x.Finished,x.Due",p);
        var history=db.Query("SELECT TOP 100 Actor actor,EventName action,RefId id,Note note,Recorded recorded FROM SvcSupportLog WHERE Company=@Company ORDER BY Id DESC",p);
        return OkData(new{customers,calls,loans,units,history,manage=r.Masters,edit=r.Edit});
    }

    [HttpPost("standby")]
    public async Task<IActionResult> ChangeSupport(SupportChange x)
    {
        var r=await RightsAsync();
        if(!r.All || !(x.Action is "Link" or "Register" or "Approve" or "Reject" ? r.Masters : r.Edit))return Forbid();
        var note=(x.Note??"").Trim();
        var serial=(x.Serial??"").Trim();
        if(note.Length>400 || serial.Length>100)return Error("Shorten the entry.");
        using var db=delivery.Connect();
        if(db.State!=ConnectionState.Open) db.Open();
        using var tx=db.BeginTransaction(IsolationLevel.Serializable);
        var p=new{Company,x.Id,x.Target,x.Due,note,serial};
        int id=x.Id;
        try {
            switch(x.Action){
            case "Link":
                var parents=db.Query<(int ChildId,int ParentId)>("SELECT ChildId,ParentId FROM SvcParent WITH(UPDLOCK,HOLDLOCK) WHERE Company=@Company",p,tx).ToDictionary(a=>a.ChildId,a=>a.ParentId);
                if(db.ExecuteScalar<int>("SELECT COUNT(*) FROM SvcCustomers WHERE Company=@Company AND Active=1 AND Id IN (@Id,@Target)",p,tx)!=(x.Target==0?1:2))return Error("Choose distinct active customers.");
                var seen=new HashSet<int>{id};
                for(int a=x.Target;a!=0;a=parents.GetValueOrDefault(a))
                    if(!seen.Add(a))return Error("This link would create a circular hierarchy.");
                db.Execute("DELETE SvcParent WHERE Company=@Company AND ChildId=@Id; IF @Target<>0 INSERT SvcParent(Company,ChildId,ParentId) VALUES(@Company,@Id,@Target)",p,tx);
                note="Parent "+parents.GetValueOrDefault(id)+" → "+x.Target;
                break;
            case "Register":
                if(note.Length is 0 or >150 || serial=="")return Error("Enter model and serial number.");
                id=db.ExecuteScalar<int>("INSERT SvcStandbyUnit(Company,Model,Serial) OUTPUT inserted.Id VALUES(@Company,@note,@serial)",p,tx);
                note+=" / "+serial;
                break;
            case "Request":
                if(x.Due==null||x.Due.Value.Date<DateTime.Today||note=="")return Error("Enter a reason and a valid return date.");
                id=db.ExecuteScalar<int>(@"INSERT SvcLoan(Company,VisitId,AssetId,Due,Stage) OUTPUT inserted.Id SELECT DISTINCT v.Company,v.Id,l.AssetId,@Due,'Requested' FROM SvcVisits v JOIN SvcLines l ON l.Company=v.Company AND l.VisitId=v.Id JOIN SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId WHERE v.Company=@Company AND v.Id=@Id AND l.AssetId=@Target AND v.Active=1 AND v.State IN ('Planned','Assigned','In progress')",p,tx);
                if(id==0)return Error("Choose an open service visit and its equipment.");
                break;
            default:
                var (before,after)=x.Action switch{
                    "Approve"=>("Requested","Approved"),"Reject"=>("Requested","Rejected"),
                    "Dispatch"=>("Approved","Dispatched"),"Acknowledge"=>("Dispatched","On site"),
                    "Reinstall"=>("On site","Collect standby"),"Return"=>("Collect standby","Inspection"),
                    "Repair"=>("Inspection","Under repair"),"Retest"=>("Under repair","Inspection"),
                    "Pass"=>("Inspection","Returned"),"Cancel"=>("Approved","Cancelled"),_=>("","")};
                if(before==""||note=="")return Error("Enter a handover, approval or inspection note.");
                if(db.Execute(@"UPDATE SvcLoan SET Stage=@after,UnitId=CASE WHEN @after='Dispatched' THEN @Target ELSE UnitId END,Finished=CASE WHEN @after IN ('Rejected','Returned','Cancelled') THEN SYSUTCDATETIME() END WHERE Company=@Company AND Id=@Id AND Stage=@before AND (@after<>'Dispatched' OR EXISTS(SELECT 1 FROM SvcStandbyUnit WHERE Company=@Company AND Id=@Target))",new{Company,id,before,after,x.Target},tx)!=1)return Error("Refresh the request and select an available unit.");
                break;
            }
            db.Execute("INSERT SvcSupportLog(Company,Actor,EventName,RefId,Note) VALUES(@Company,@Me,@Action,@id,@note)",new{Company,Me,x.Action,id,note},tx);
            tx.Commit();
            return OkData(new{id});
        } catch(Microsoft.Data.SqlClient.SqlException e) when(e.Number is 2601 or 2627){return Error("Serial or equipment already in use. Refresh and try again.");}
    }
}

public sealed partial class CustomerPortalController
{
    [HttpGet("branches"),ResponseCache(NoStore=true)]
    public IActionResult Branches()
    {
        using var db=delivery.Connect();
        var w=Session(db);
        if(w==null)return Fail("Please sign in again.",401);
        return Ok_(db.Query(@"WITH tree AS (
          SELECT Id,Name,0 depth FROM SvcCustomers WHERE Company=@Company AND Id=@CustomerId AND Active=1
          UNION ALL SELECT c.Id,c.Name,t.depth+1 FROM tree t JOIN SvcParent h ON h.Company=@Company AND h.ParentId=t.Id JOIN SvcCustomers c ON c.Company=h.Company AND c.Id=h.ChildId AND c.Active=1
        ) SELECT t.Name name,t.depth depth,h.ParentId parentId,t.Id id,
          (SELECT Site site,Code code,City city,Address address FROM SvcSites WHERE Company=@Company AND CustomerId=t.Id AND Active=1 FOR JSON PATH) sites,
          (SELECT a.Item item,a.Serial serial,a.Code siteCode,a.Status status FROM SvcAssets a WHERE a.Company=@Company AND a.Customer=t.Name AND a.Active=1 FOR JSON PATH) equipment,
          (SELECT v.Number number,v.State state,v.VisitDate visitDate,u.Serial standby,x.Stage stage,x.Due due FROM SvcVisits v LEFT JOIN SvcLoan x ON x.Company=v.Company AND x.VisitId=v.Id AND x.Finished IS NULL LEFT JOIN SvcStandbyUnit u ON u.Company=x.Company AND u.Id=x.UnitId WHERE v.Company=@Company AND v.Customer=t.Name AND v.Active=1 FOR JSON PATH) visits
          FROM tree t JOIN SvcParent h ON h.Company=@Company AND h.ChildId=t.Id WHERE t.depth>0 ORDER BY t.depth,t.Name OPTION(MAXRECURSION 0)",new{w.Company,w.CustomerId}));
    }
}
