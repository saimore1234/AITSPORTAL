using System.Data;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers;

public sealed partial class FieldServiceController
{
    public record StandbyChange(string Action, int VisitId, long OfferId=0, string? Username=null,
        DateTime? WindowStart=null, DateTime? WindowEnd=null, DateTime? Eta=null, string? Note=null, DateTime? NewDate=null);

    async Task<bool> CanDispatchStandby(IDbConnection db, Visit v, IDbTransaction? tx=null)
    {
        var access=await RoleAccessResolver.ResolveAsync(HttpContext);
        return access?.Allows("Service",null,"Masters")==true ||
            (v.RegionId is int region ? RunsRegion(db,region,tx) : access?.Allows("Service",null,"Assign")==true);
    }

    void StandbyMessage(IDbConnection db, IDbTransaction tx, int id, string action, string text)
    {
        var contact=db.QuerySingleOrDefault(@"SELECT COALESCE(NULLIF(v.ClosurePhone,''),NULLIF(s.WhatsApp,''),NULLIF(c.WhatsApp,''),s.Phone) phone,
            s.Phone sms, CASE WHEN c.WhatsAppConsent=1 OR v.RaisedBy='Customer' THEN 1 ELSE 0 END consent
            FROM dbo.SvcVisits v JOIN dbo.SvcCustomers c ON c.Company=v.Company AND c.Name=v.Customer
            JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.Id AND s.Code=v.Code
            WHERE v.Company=@Company AND v.Id=@id",new{Company,id},tx);
        if(contact!=null && (int)contact.consent==1 && !string.IsNullOrWhiteSpace((string?)contact.phone))
            delivery.Enqueue(db,tx,Company,id,(string)contact.phone,"Customer",action,text,null,(string?)contact.sms);
    }

    void BeginStandby(IDbConnection db, IDbTransaction tx, Visit v, string reason)
    {
        var p=new{Company,id=v.Id,previous=v.Technician,reason};
        var window=db.QuerySingleOrDefault(@"SELECT WindowStart,WindowEnd FROM dbo.SvcStandbyCase WHERE Company=@Company AND VisitId=@id",p,tx);
        // A date alone is not a promised time window. Dispatch must supply one before offers can be made.
        if(window==null)
            db.Execute(@"INSERT dbo.SvcStandbyCase(Company,VisitId,WindowStart,WindowEnd,Status,Reason,PreviousTech)
                VALUES(@Company,@id,@day,DATEADD(day,1,@day),'Finding replacement',@reason,@previous)",new{Company,id=v.Id,previous=v.Technician,reason,day=v.VisitDate.Date},tx);
        else db.Execute(@"UPDATE dbo.SvcStandbyCase SET Status='Finding replacement',Reason=@reason,PreviousTech=@previous,
            UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND VisitId=@id",p,tx);
        db.Execute("UPDATE dbo.SvcStandbyOffer SET Status='Expired' WHERE Company=@Company AND VisitId=@id AND Status IN ('Offered','Awaiting approval','Customer approved')",p,tx);
        db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Finding replacement',@Me,@reason)",new{Company,id=v.Id,Me,reason},tx);
        StandbyMessage(db,tx,v.Id,"Finding replacement",$"{v.Number} · We are finding a replacement technician. We will update you shortly.");
    }

    // Exact configured service skill and region are required. Legacy visits without a region need dispatch configuration.
    const string EligibleSql=@"SELECT t.Username username,t.DisplayName name,COALESCE(NULLIF(t.WhatsApp,''),t.Mobile) phone
        FROM dbo.SvcTechnicians t JOIN dbo.SvcVisits v ON v.Company=t.Company AND v.Id=@id
        JOIN dbo.SvcStandbyCase sc ON sc.Company=v.Company AND sc.VisitId=v.Id
        WHERE t.Company=@Company AND t.Active=1 AND t.Available=1 AND t.Mobile IS NOT NULL
        AND (v.Technician IS NULL OR t.Username<>v.Technician)
        AND (sc.PreviousTech IS NULL OR t.Username<>sc.PreviousTech)
        AND v.RegionId IS NOT NULL
        AND EXISTS(SELECT 1 FROM dbo.SvcTechnicianRegions r WHERE r.Company=t.Company AND r.Username=t.Username AND r.RegionId=v.RegionId)
        AND EXISTS(SELECT 1 FROM dbo.SvcTechnicianSkills s WHERE s.Company=t.Company AND s.Username=t.Username AND s.Skill=COALESCE(NULLIF(v.Category,''),v.Kind))
        AND (SELECT COUNT(*) FROM dbo.SvcVisits d WHERE d.Company=t.Company AND d.Technician=t.Username AND d.Id<>v.Id
             AND d.State NOT IN ('Closed','Cancelled') AND d.VisitDate=v.VisitDate)<t.MaxVisitsPerDay
        AND NOT EXISTS(SELECT 1 FROM dbo.SvcVisits d LEFT JOIN dbo.SvcStandbyCase w ON w.Company=d.Company AND w.VisitId=d.Id
          WHERE d.Company=t.Company AND d.Technician=t.Username AND d.Id<>v.Id AND d.State NOT IN ('Closed','Cancelled')
          AND ((w.VisitId IS NOT NULL AND w.WindowStart<sc.WindowEnd AND w.WindowEnd>sc.WindowStart)
            OR (w.VisitId IS NULL AND d.VisitDate BETWEEN CONVERT(date,sc.WindowStart) AND CONVERT(date,sc.WindowEnd))))";

    [HttpGet("standby-offers")]
    public IActionResult MyStandbyOffers()
    {
        using var db=delivery.Connect();
        return OkData(db.Query(@"SELECT o.Id id,o.VisitId visitId,v.Number number,v.Site site,v.Customer customer,o.Eta eta,o.Expires expires,
            CASE WHEN o.Status='Offered' AND o.Expires<=SYSUTCDATETIME() THEN 'Expired' ELSE o.Status END status,
            s.WindowStart windowStart,s.WindowEnd windowEnd FROM dbo.SvcStandbyOffer o
            JOIN dbo.SvcVisits v ON v.Company=o.Company AND v.Id=o.VisitId
            JOIN dbo.SvcStandbyCase s ON s.Company=o.Company AND s.VisitId=o.VisitId
            WHERE o.Company=@Company AND o.Username=@Me ORDER BY o.Id DESC",new{Company,Me}));
    }

    [HttpGet("standby-board"),RequirePermission("Service.Assign")]
    public async Task<IActionResult> StandbyBoard()
    {
        using var db=delivery.Connect();
        var access=await RoleAccessResolver.ResolveAsync(HttpContext);
        bool masters=access?.Allows("Service",null,"Masters")==true;
        return OkData(db.Query(@"SELECT s.VisitId id,s.Status status,s.Eta eta,s.WindowStart windowStart,s.WindowEnd windowEnd,s.WindowConfirmed windowConfirmed
          FROM dbo.SvcStandbyCase s JOIN dbo.SvcVisits v ON v.Company=s.Company AND v.Id=s.VisitId
          WHERE s.Company=@Company AND (@masters=1 OR v.RegionId IS NULL OR EXISTS(
            SELECT 1 FROM dbo.SvcRegions r WHERE r.Company=v.Company AND r.Id=v.RegionId
            AND (r.AdminUser=@Me OR r.BackupAdminUser=@Me OR r.EscalationUser=@Me)))",new{Company,Me,masters}));
    }

    [HttpGet("{id:int}/standby")]
    public async Task<IActionResult> StandbyDetail(int id)
    {
        using var db=delivery.Connect();
        var v=db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id",new{Company,id});
        if(v==null)return NotFound();
        bool dispatch=await CanDispatchStandby(db,v);
        if(!dispatch && !string.Equals(v.Technician,Me,StringComparison.OrdinalIgnoreCase))return Forbid();
        var p=new{Company,id};
        var current=db.QuerySingleOrDefault("SELECT WindowStart windowStart,WindowEnd windowEnd,WindowConfirmed windowConfirmed,Eta eta,Status status,Reason reason,PreviousTech previousTech FROM dbo.SvcStandbyCase WHERE Company=@Company AND VisitId=@id",p);
        var offers=db.Query(@"SELECT Id id,Username username,Eta eta,Expires expires,
          CASE WHEN Status='Offered' AND Expires<=SYSUTCDATETIME() THEN 'Expired' ELSE Status END status,ApprovalNote approvalNote
          FROM dbo.SvcStandbyOffer WHERE Company=@Company AND VisitId=@id ORDER BY Id DESC",p);
        var candidates=dispatch && current!=null?db.Query(EligibleSql,p):[];
        var history=db.Query(@"SELECT TOP 50 Event action,Actor actor,Details note,Recorded recorded FROM dbo.SvcHistory
            WHERE Company=@Company AND VisitId=@id ORDER BY Id DESC",p);
        var updates=db.Query(@"SELECT TOP 20 Event action,Status status,CreatedAt recorded FROM dbo.SvcMessages
          WHERE Company=@Company AND VisitId=@id AND Recipient='Customer' AND Event IN ('Finding replacement','Later ETA','Replacement assigned','Cancelled','Rescheduled')
          ORDER BY Id DESC",p);
        return OkData(new{current,offers,candidates,history,updates,dispatch,technician=v.Technician});
    }

    [HttpPost("standby-change")]
    public async Task<IActionResult> ChangeStandby(StandbyChange x)
    {
        // Resolve authorization before entering the company write lock, then revalidate the visit inside it.
        using var read=delivery.Connect();
        var visit=read.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id",new{Company,id=x.VisitId});
        if(visit==null)return NotFound();
        bool dispatch=await CanDispatchStandby(read,visit);
        var access=await RoleAccessResolver.ResolveAsync(HttpContext);
        bool respond=x.Action is "Accept" or "Decline" or "Delay";
        if(respond ? access?.Allows("Service",null,"Edit")!=true : !dispatch) return Forbid();
        return await Write((db,tx)=>{
            int id=x.VisitId;
            var p=new{Company,id};
            var v=db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id",p,tx);
            Check(v!=null && v.State is "Planned" or "Assigned","Only visits that have not started can be replaced.");
            var note=Field(x.Note,300,false);
            void Log(string action,string detail)=>db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,@action,@Me,@detail)",new{Company,id,action,Me,detail},tx);
            var sc=db.QuerySingleOrDefault("SELECT * FROM dbo.SvcStandbyCase WHERE Company=@Company AND VisitId=@id",p,tx);
            var offer=db.QuerySingleOrDefault("SELECT * FROM dbo.SvcStandbyOffer WHERE Company=@Company AND VisitId=@id AND Id=@offer",new{Company,id,offer=x.OfferId},tx);
            if(x.Action=="Delay"){
                Check(string.Equals(v!.Technician,Me,StringComparison.OrdinalIgnoreCase),"Only the assigned technician can report a delay.");
                Check(sc!=null && (bool)sc.WindowConfirmed && x.Eta.HasValue && x.Eta.Value.ToUniversalTime()>(DateTime)sc.WindowEnd,"Confirm the promised window and enter an ETA after it.");
                Check(note.Length>0,"Enter the reason for the delay.");
                BeginStandby(db,tx,v,"Delay: "+note);
            } else if(x.Action=="Start"){
                Check(note.Length>0,"Enter the reason for replacement.");
                BeginStandby(db,tx,v!,note);
            } else if(x.Action is "Reschedule" or "Cancel"){
                Check(sc!=null && (string)sc.Status=="Finding replacement","Replacement is not open.");
                Check(note.Length>0,"Enter a reason.");
                Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcBilling WHERE Company=@Company AND VisitId=@id",p,tx)==0 &&
                    db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcPaymentRequests WHERE Company=@Company AND VisitId=@id",p,tx)==0,
                    "This visit has billing records. Resolve them through the billing workflow first.");
                if(x.Action=="Reschedule"){
                    Check(x.NewDate.HasValue,"Choose a new date.");
                    MoveVisit(db,tx,v!,x.NewDate!.Value.Date,note);
                    db.Execute(@"UPDATE dbo.SvcVisits SET State='Planned',Technician=NULL,TechPhone=NULL,TechResponse=NULL,
                        TravelStatus=NULL,TravelAt=NULL WHERE Company=@Company AND Id=@id",p,tx);
                } else {
                    db.Execute("UPDATE dbo.SvcVisits SET State='Cancelled',Technician=NULL,TechPhone=NULL,Version=Version+1 WHERE Company=@Company AND Id=@id",p,tx);
                    Log("Cancelled",note);
                }
                db.Execute(@"UPDATE dbo.SvcStandbyCase SET Status=@status,WindowConfirmed=0,Eta=NULL,UpdatedAt=SYSUTCDATETIME()
                    WHERE Company=@Company AND VisitId=@id;
                    UPDATE dbo.SvcStandbyOffer SET Status='Expired' WHERE Company=@Company AND VisitId=@id
                    AND Status IN ('Offered','Awaiting approval','Customer approved')",new{Company,id,status=x.Action=="Cancel"?"Cancelled":"Rescheduled"},tx);
                StandbyMessage(db,tx,id,x.Action=="Cancel"?"Cancelled":"Rescheduled",
                    x.Action=="Cancel"?$"{v!.Number} · Your visit has been cancelled.":$"{v!.Number} · Your visit has been moved to {x.NewDate:dd MMM yyyy}. Please confirm the new date in the portal.");            } else if(x.Action=="Window"){
                Check(sc==null || (string)sc.Status!="Assigned","This replacement is already assigned.");
                Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcStandbyOffer WHERE Company=@Company AND VisitId=@id AND Status IN ('Offered','Awaiting approval','Customer approved') AND Expires>SYSUTCDATETIME()",p,tx)==0,
                    "Finish or expire open offers before changing the promised window.");
                Check(x.WindowStart.HasValue && x.WindowEnd.HasValue && x.WindowEnd>x.WindowStart,"Enter a valid promised window.");
                var start=x.WindowStart!.Value.ToUniversalTime(); var end=x.WindowEnd!.Value.ToUniversalTime();
                Check((end-start).TotalHours<=24,"The promised window must be within 24 hours.");
                db.Execute(@"UPDATE dbo.SvcStandbyCase SET WindowStart=@start,WindowEnd=@end,WindowConfirmed=1,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND VisitId=@id;
                  IF @@ROWCOUNT=0 INSERT dbo.SvcStandbyCase(Company,VisitId,WindowStart,WindowEnd,WindowConfirmed,Status,Reason) VALUES(@Company,@id,@start,@end,1,'Scheduled','Window set')",new{Company,id,start,end},tx);
                Log("Promised window",start.ToString("O")+" – "+end.ToString("O"));
            } else if(x.Action=="Offer"){
                Check(sc!=null && (string)sc.Status=="Finding replacement","Start replacement first.");
                Check((bool)sc!.WindowConfirmed,"Confirm the promised window before offering this visit.");
                Check(x.Eta.HasValue && x.Eta.Value.ToUniversalTime()>DateTime.UtcNow,"Enter a future ETA.");
                var candidate=db.Query(EligibleSql,p,tx).FirstOrDefault(t=>string.Equals((string)t.username,x.Username,StringComparison.OrdinalIgnoreCase));
                Check(candidate!=null,"Technician is unavailable or does not cover this service.");
                db.Execute("UPDATE dbo.SvcStandbyOffer SET Status='Expired' WHERE Company=@Company AND VisitId=@id AND Username=@username AND Status='Offered' AND Expires<=SYSUTCDATETIME()",new{Company,id,username=x.Username},tx);
                Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcStandbyOffer WHERE Company=@Company AND VisitId=@id AND Username=@username AND Status='Offered'",new{Company,id,username=x.Username},tx)==0,"An offer is already open.");
                db.Execute(@"INSERT dbo.SvcStandbyOffer(Company,VisitId,Username,Eta,Expires,Status)
                    VALUES(@Company,@id,@username,@eta,DATEADD(minute,15,SYSUTCDATETIME()),'Offered')",new{Company,id,username=x.Username,eta=x.Eta!.Value.ToUniversalTime()},tx);
                delivery.Enqueue(db,tx,Company,id,(string)candidate!.phone,"Technician","Standby offer",$"{v!.Number} · Standby offer. Please respond in the portal.",null);
                Log("Standby offered",x.Username??"");
            } else if(x.Action is "Accept" or "Decline" or "Approve later"){
                Check(offer!=null && sc!=null && (string)sc.Status=="Finding replacement","This replacement is no longer open.");
                bool approval=x.Action=="Approve later";
                Check(approval ? (string)offer!.Status=="Customer approved" && (DateTime)offer.Expires>DateTime.UtcNow :
                    string.Equals((string)offer!.Username,Me,StringComparison.OrdinalIgnoreCase) && (string)offer.Status=="Offered" && (DateTime)offer.Expires>DateTime.UtcNow,
                    "This offer expired or is not yours. Refresh the page.");
                if(x.Action=="Decline"){
                    db.Execute("UPDATE dbo.SvcStandbyOffer SET Status='Declined' WHERE Id=@offer",new{offer=x.OfferId},tx);
                    Log("Standby declined",note);
                } else {
                    var candidate=db.Query(EligibleSql,p,tx).FirstOrDefault(t=>string.Equals((string)t.username,(string)offer!.Username,StringComparison.OrdinalIgnoreCase));
                    Check(candidate!=null,"Technician is no longer available.");
                    bool late=(DateTime)offer!.Eta>(DateTime)sc!.WindowEnd;
                    if(late && !approval){
                        db.Execute("UPDATE dbo.SvcStandbyOffer SET Status='Awaiting approval' WHERE Id=@offer",new{offer=x.OfferId},tx);
                        Log("Customer approval required","Later ETA");
                        StandbyMessage(db,tx,id,"Later ETA",$"{v!.Number} · A replacement has a later ETA. Please review it in your customer portal.");
                    } else {
                        Check(!approval || late,"This offer does not require late approval.");
                        var username=(string)offer.Username; var phone=Phone((string)candidate!.phone);
                        db.Execute(@"UPDATE dbo.SvcVisits SET Technician=@username,TechPhone=@phone,State='Assigned',TechResponse='Accepted',
                          TechRespondedAt=SYSUTCDATETIME(),AssignedAt=SYSUTCDATETIME(),TravelStatus=NULL,TravelAt=NULL,Version=Version+1
                          WHERE Company=@Company AND Id=@id;
                          UPDATE dbo.SvcStandbyCase SET Status='Assigned',Eta=@eta,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND VisitId=@id;
                          UPDATE dbo.SvcStandbyOffer SET Status=CASE WHEN Id=@offer THEN 'Accepted' ELSE 'Expired' END,
                            ApprovalNote=CASE WHEN Id=@offer AND @note<>'' THEN @note ELSE ApprovalNote END
                            WHERE Company=@Company AND VisitId=@id AND Status IN ('Offered','Awaiting approval','Customer approved')",
                          new{Company,id,username,phone,eta=(DateTime)offer.Eta,offer=x.OfferId,note},tx);
                        Log("Replacement assigned",$"{v!.Technician} → {username} · ETA {((DateTime)offer.Eta):O} · {note}");
                        StandbyMessage(db,tx,id,"Replacement assigned",$"{v.Number} · {username} is assigned. ETA {((DateTime)offer.Eta):O}.");
                    }
                }
            } else throw new Rule("Unknown standby action.");
            return OkData(new{id});
        });
    }
}


