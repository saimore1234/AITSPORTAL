using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers;

// Service Control Tower numbers, counted straight from the contract, call and feedback tables. Service heads and approvers count the whole company;
// regional and desk staff count their own regions; technicians count only their own calls.
public sealed partial class FieldServiceController
{
    [HttpGet("overview")]
    public async Task<IActionResult> Overview()
    {
        var a = await RoleAccessResolver.ResolveAsync(HttpContext);
        bool Has(string x) => a?.Allows("Service", null, x) == true;
        var all = Has("Masters") || Has("Approve");
        var desk = Has("Create") || Has("Assign");
        using var db = delivery.Connect();
        ExpireDue(db);
        var p = new { Company, Me, all = all ? 1 : 0, desk = desk ? 1 : 0 };
        // which calls and contracts count for this person
        const string myRegions = "(SELECT Id FROM dbo.SvcRegions WHERE Company=@Company AND (AdminUser=@Me OR BackupAdminUser=@Me OR EscalationUser=@Me))";
        const string callScope = $"(@all=1 OR (@desk=1 AND (v.RegionId IN {myRegions} OR v.CreatedBy=@Me)) OR v.Technician=@Me)";
        const string amcScope = $"(@all=1 OR (@desk=1 AND (c.RegionId IN {myRegions} OR c.CreatedBy=@Me)))";
        var today = "CAST(SYSUTCDATETIME() AS date)";
        var contracts = db.QuerySingle($@"SELECT
              SUM(CASE WHEN c.Status='Active' THEN 1 ELSE 0 END) active,
              SUM(CASE WHEN c.Status IN ('Active','Approved') AND c.EndDate BETWEEN {today} AND DATEADD(day,60,{today}) THEN 1 ELSE 0 END) expiring,
              SUM(CASE WHEN c.Status='PendingApproval' THEN 1 ELSE 0 END) pending
            FROM dbo.SvcAmcContracts c WHERE c.Company=@Company AND {amcScope}", p);
        var calls = db.QuerySingle($@"SELECT
              SUM(CASE WHEN v.Kind='Corrective' AND v.State<>'Closed' THEN 1 ELSE 0 END) openTickets,
              SUM(CASE WHEN v.Kind='Corrective' AND v.State='Planned' AND v.Technician IS NULL THEN 1 ELSE 0 END) unassigned,
              SUM(CASE WHEN v.State IN ('In progress','Work completed') THEN 1 ELSE 0 END) inProgress,
              SUM(CASE WHEN v.State='Awaiting OTP' THEN 1 ELSE 0 END) awaitingOtp,
              SUM(CASE WHEN v.State='Closed' THEN 1 ELSE 0 END) closed,
              SUM(CASE WHEN v.Kind='Preventive' AND v.State IN ('Planned','Assigned') AND v.VisitDate<{today} THEN 1 ELSE 0 END) overdue,
              SUM(CASE WHEN v.Kind='Preventive' AND v.State IN ('Planned','Assigned') AND v.VisitDate BETWEEN {today} AND DATEADD(day,30,{today}) THEN 1 ELSE 0 END) upcoming,
              SUM(CASE WHEN v.Kind='Preventive' AND v.State IN ('Planned','Assigned') AND v.VisitDate>DATEADD(day,30,{today}) THEN 1 ELSE 0 END) later
            FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.Active=1 AND {callScope}", p);
        var resched = db.ExecuteScalar<int>($@"SELECT COUNT(*) FROM dbo.SvcRescheduleRequests q JOIN dbo.SvcVisits v ON v.Company=q.Company AND v.Id=q.VisitId WHERE q.Company=@Company AND q.Status='Requested' AND {callScope}", p);
        var sla = db.QuerySingle($@"SELECT COUNT(*) n FROM dbo.SvcVisits v {SlaApply} WHERE v.Company=@Company AND v.Active=1 AND v.Kind='Corrective' AND v.State='Planned' AND s.due<SYSUTCDATETIME() AND {callScope}", p);
        var escalations = db.Query($@"SELECT TOP(5) v.Number AS number,r.Name AS region,v.Priority AS priority,DATEDIFF(hour,s.due,SYSUTCDATETIME()) AS hoursOver,r.EscalationUser AS escalateTo
            FROM dbo.SvcVisits v {SlaApply} LEFT JOIN dbo.SvcRegions r ON r.Id=v.RegionId WHERE v.Company=@Company AND v.Active=1 AND v.Kind='Corrective' AND v.State='Planned' AND s.due<SYSUTCDATETIME() AND {callScope} ORDER BY s.due", p);
        var sat = db.QuerySingle($@"SELECT COUNT(*) n,AVG(CAST(f.Rating AS decimal(4,2))) average
            FROM dbo.SvcFeedback f JOIN dbo.SvcVisits v ON v.Company=f.Company AND v.Id=f.VisitId WHERE f.Company=@Company AND {callScope}", p);
        var regions = db.Query($@"SELECT r.Name AS region,
              SUM(CASE WHEN v.State<>'Closed' THEN 1 ELSE 0 END) AS openCalls,
              SUM(CASE WHEN v.State='Closed' THEN 1 ELSE 0 END) AS closedCalls,
              SUM(CASE WHEN v.State IN ('Planned','Assigned') AND v.VisitDate<{today} THEN 1 ELSE 0 END) AS overdueCalls,
              (SELECT AVG(CAST(f.Rating AS decimal(4,2))) FROM dbo.SvcFeedback f JOIN dbo.SvcVisits fv ON fv.Company=f.Company AND fv.Id=f.VisitId WHERE f.Company=@Company AND fv.RegionId=r.Id) AS rating
            FROM dbo.SvcRegions r JOIN dbo.SvcVisits v ON v.Company=r.Company AND v.RegionId=r.Id
            WHERE r.Company=@Company AND v.Active=1 AND {callScope} GROUP BY r.Id,r.Name ORDER BY r.Name", p);
        return OkData(new
        {
            activeContracts = (int?)contracts.active ?? 0, expiringContracts = (int?)contracts.expiring ?? 0, pendingApprovals = (int?)contracts.pending ?? 0,
            upcomingVisits = (int?)calls.upcoming ?? 0, overdueVisits = (int?)calls.overdue ?? 0, laterVisits = (int?)calls.later ?? 0,
            openTickets = (int?)calls.openTickets ?? 0, unassignedTickets = (int?)calls.unassigned ?? 0, inProgress = (int?)calls.inProgress ?? 0,
            awaitingOtp = (int?)calls.awaitingOtp ?? 0, rescheduleRequests = resched, slaBreached = (int)sla.n, escalations, closed = (int?)calls.closed ?? 0,
            satisfaction = new { responses = (int)sat.n, average = (decimal?)sat.average },
            regions
        });
    }

    /// <summary>Staff download of a call's service report: service masters and approvers, the call's own regional administrator, and the assigned technician.</summary>
    [HttpGet("{id:int}/report.pdf")]
    public async Task<IActionResult> Report(int id)
    {
        var a = await RoleAccessResolver.ResolveAsync(HttpContext);
        using var db = delivery.Connect();
        var v = db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id });
        if (v == null) return NotFound();
        var ok = a?.Allows("Service", null, "Masters") == true || a?.Allows("Service", null, "Approve") == true
              || (a?.Allows("Service", null, "Assign") == true && v.RegionId is int r && RunsRegion(db, r))
              || string.Equals(v.Technician, Me, StringComparison.OrdinalIgnoreCase);
        if (!ok) return NotFound();
        var pdf = reports.Build(db, Company, id);
        if (pdf == null) return NotFound();
        Response.Headers["Cache-Control"] = "private, no-store";
        return File(pdf, "application/pdf", $"service-report-{v.Number}.pdf");
    }
}
