using System.Data;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers;

// Customer reschedule requests (db/056). A customer asks for another date for a visit that has not started; the visit's regional administrator (or a service master) approves
// or declines. Approving moves the visit with exactly the same rules as an administrator's own reschedule, so a customer can never push a visit onto a weekly-off day,
// outside the contract, or onto a day that already has the same service.
public sealed partial class FieldServiceController
{
    public record RescheduleDecision(string Action, string? Note);

    /// <summary>Response deadline of a call: the shortest response time of an active AMC covering its machines, otherwise a default by priority (Critical 4 h, High 8 h, Medium 24 h, Low 72 h). Used as CROSS APPLY on alias v; exposes s.due.</summary>
    internal const string SlaApply = @"CROSS APPLY (SELECT DATEADD(hour,COALESCE((SELECT MIN(c.SlaResponseHours) FROM dbo.SvcLines l
            JOIN dbo.SvcAmcEquipment e ON e.Company=l.Company AND e.AssetId=l.AssetId AND e.Active=1
            JOIN dbo.SvcAmcContracts c ON c.Company=e.Company AND c.Id=e.AmcId AND c.Status='Active' AND c.SlaResponseHours IS NOT NULL AND CAST(v.CreatedAt AS date) BETWEEN c.StartDate AND c.EndDate
            WHERE l.Company=v.Company AND l.VisitId=v.Id),CASE v.Priority WHEN 'Critical' THEN 4 WHEN 'High' THEN 8 WHEN 'Medium' THEN 24 ELSE 72 END),v.CreatedAt) AS due) s";

    /// <summary>Move a not-yet-started visit to another working day. Throws a Rule with a plain message when the date is not allowed. The customer must confirm the new date again.</summary>
    void MoveVisit(IDbConnection db, IDbTransaction tx, Visit v, DateTime day, string reason)
    {
        var id = v.Id;
        Check(day >= DateTime.UtcNow.Date && day <= DateTime.UtcNow.Date.AddYears(1) && day != v.VisitDate.Date, "Choose another date within the next year.");
        var span = v.AmcId is int amc ? db.QuerySingleOrDefault("SELECT StartDate s,EndDate e FROM dbo.SvcAmcContracts WHERE Company=@Company AND Id=@amc", new { Company, amc }, tx) : null;
        if (span != null) Check(day >= ((DateTime)span.s).Date && day <= ((DateTime)span.e).Date, "The new date is outside the contract.");
        if (v.RegionId is int rg)
        {
            var off = (db.QuerySingleOrDefault<string?>("SELECT WeeklyOff FROM dbo.SvcRegions WHERE Company=@Company AND Id=@rg", new { Company, rg }, tx) ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            Check(!off.Contains(day.DayOfWeek.ToString()[..3], StringComparer.OrdinalIgnoreCase), "That day is the region's weekly off.");
        }
        Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcVisits x JOIN dbo.SvcVisits me ON me.Company=x.Company AND me.Customer=x.Customer AND me.Code=x.Code AND me.Kind=x.Kind
            WHERE x.Company=@Company AND me.Id=@id AND x.VisitDate=@day AND x.Id<>@id", new { Company, id, day }, tx) == 0, "This location already has a visit of the same kind on that date.");
        Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcLines l JOIN dbo.SvcLines o ON o.Company=l.Company AND o.AssetId=l.AssetId AND o.Frequency=l.Frequency AND o.VisitDate=@day AND o.VisitId<>l.VisitId
            WHERE l.Company=@Company AND l.VisitId=@id", new { Company, id, day }, tx) == 0, "One of the machines already has a service on that date.");
        Check(!Holidays(db, tx, v.RegionId, day, day).Contains(day), "That day is a holiday.");
        db.Execute(@"UPDATE dbo.SvcLines SET VisitDate=@day WHERE Company=@Company AND VisitId=@id;
            UPDATE dbo.SvcVisits SET VisitDate=@day,CustomerConfirmedAt=NULL,Version=Version+1 WHERE Company=@Company AND Id=@id;
            INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Reschedule',@Me,@d)",
            new { Company, id, day, Me, d = $"{v.VisitDate:dd MMM yyyy} → {day:dd MMM yyyy}: {reason}" }, tx);
    }

    /// <summary>Holiday dates that block visits for a region (company-wide holidays have RegionId 0) between two dates.</summary>
    HashSet<DateTime> Holidays(IDbConnection db, IDbTransaction? tx, int? regionId, DateTime from, DateTime to) =>
        db.Query<DateTime>("SELECT HolidayDate FROM dbo.SvcHolidays WHERE Company=@Company AND RegionId IN (0,@r) AND HolidayDate BETWEEN @from AND @to",
            new { Company, r = regionId ?? 0, from = from.Date, to = to.Date }, tx).Select(d => d.Date).ToHashSet();

    public record HolidayInput(int RegionId, DateTime Date, string Name);

    [HttpGet("holidays")]
    public IActionResult HolidayList()
    {
        using var db = delivery.Connect();
        return OkData(db.Query(@"SELECT h.Id id,h.RegionId regionId,COALESCE(r.Name,'All regions') region,h.HolidayDate date,h.Name name FROM dbo.SvcHolidays h LEFT JOIN dbo.SvcRegions r ON r.Id=h.RegionId
            WHERE h.Company=@Company AND h.HolidayDate>=DATEADD(month,-1,CAST(SYSUTCDATETIME() AS date)) ORDER BY h.HolidayDate,h.RegionId", new { Company }));
    }

    [HttpPost("holidays"), RequirePermission("Service.Masters")]
    public Task<IActionResult> AddHoliday(HolidayInput input) => Write((db, tx) =>
    {
        var name = Field(input.Name, 100);
        var day = input.Date.Date;
        Check(day >= DateTime.UtcNow.Date.AddMonths(-1) && day <= DateTime.UtcNow.Date.AddYears(3), "Choose a date within the next three years.");
        if (input.RegionId != 0)
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcRegions WHERE Company=@Company AND Id=@r", new { Company, r = input.RegionId }, tx) == 1, "Choose a region or all regions.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcHolidays WHERE Company=@Company AND RegionId=@r AND HolidayDate=@day", new { Company, r = input.RegionId, day }, tx) == 0, "That holiday already exists.");
        var id = db.QuerySingle<int>("INSERT dbo.SvcHolidays(Company,RegionId,HolidayDate,Name,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@r,@day,@name,@Me)", new { Company, r = input.RegionId, day, name, Me }, tx);
        Audit(db, tx, "Holiday", id, "Added", $"{day:yyyy-MM-dd} {name}");
        return OkData(new { id });
    });

    [HttpDelete("holidays/{id:int}"), RequirePermission("Service.Masters")]
    public Task<IActionResult> RemoveHoliday(int id) => Write((db, tx) =>
    {
        Check(db.Execute("DELETE FROM dbo.SvcHolidays WHERE Company=@Company AND Id=@id", new { Company, id }, tx) == 1, "That holiday no longer exists.");
        Audit(db, tx, "Holiday", id, "Removed");
        return OkData(new { id });
    });

    /// <summary>Run the scheduled customer messages now (reminders, feedback requests, AMC expiry). They also run by themselves every 30 minutes. Safe to repeat: nothing is queued twice.</summary>
    [HttpPost("reminders/run"), RequirePermission("Service.Approve")]
    public async Task<IActionResult> RunReminders([FromServices] SAPB1.Api.Services.Field.ServiceReminders reminders)
    {
        var r = reminders.Run(Company);
        using var db = delivery.Connect();
        db.Execute("INSERT dbo.SvcAudit(Company,EntityType,EntityId,Action,ChangedBy,Detail) VALUES(@Company,'Messaging','reminders','Run',@Me,@d)", new { Company, Me, d = $"visits {r.VisitReminders}, preventive {r.PreventiveReminders}, feedback {r.FeedbackRequests}, amc {r.AmcReminders}" });
        await delivery.Process(Company);
        return OkData(r);
    }

    [HttpGet("reschedule-requests"), RequirePermission("Service.Assign")]
    public async Task<IActionResult> RescheduleRequests()
    {
        var rights = await RightsAsync();
        using var db = delivery.Connect();
        var rows = db.Query(@"SELECT q.Id id,q.VisitId visitId,v.Number number,v.Customer customer,v.Site site,v.Kind kind,v.State state,v.VisitDate currentDate,q.RequestedDate requestedDate,q.Reason reason,q.RequestedAt requestedAt,r.Name region
            FROM dbo.SvcRescheduleRequests q JOIN dbo.SvcVisits v ON v.Company=q.Company AND v.Id=q.VisitId LEFT JOIN dbo.SvcRegions r ON r.Id=v.RegionId
            WHERE q.Company=@Company AND q.Status='Requested'
              AND (@masters=1 OR v.RegionId IN (SELECT Id FROM dbo.SvcRegions WHERE Company=@Company AND (AdminUser=@Me OR BackupAdminUser=@Me OR EscalationUser=@Me)))
            ORDER BY q.RequestedAt", new { Company, Me, masters = rights.Masters ? 1 : 0 });
        return OkData(rows);
    }

    [HttpPost("reschedule-requests/{id:int}/decision"), RequirePermission("Service.Assign")]
    public async Task<IActionResult> DecideReschedule(int id, RescheduleDecision input)
    {
        var rights = await RightsAsync();
        return await Write((db, tx) =>
        {
            Check(input.Action is "Approve" or "Decline", "Choose Approve or Decline.");
            var q = db.QuerySingleOrDefault("SELECT Id,VisitId,RequestedDate,Reason,Status FROM dbo.SvcRescheduleRequests WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
            if (q == null) return NotFound();
            var v = db.QuerySingle<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@vid", new { Company, vid = (int)q.VisitId }, tx);
            Check(rights.Masters || (v.RegionId is int r && RunsRegion(db, r, tx)), "Only this region's administrator can decide this request.");
            Check((string)q.Status == "Requested", "This request has already been decided.");
            var note = NullIfEmpty(Field(input.Note, 300, input.Action == "Decline"));
            if (input.Action == "Approve")
            {
                Check(v.State is "Planned" or "Assigned", "The visit has already started, so it cannot be moved.");
                MoveVisit(db, tx, v, ((DateTime)q.RequestedDate).Date, "Customer request: " + (string)q.Reason);
            }
            else
                db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@vid,'Reschedule declined',@Me,@d)", new { Company, vid = v.Id, Me, d = note }, tx);
            db.Execute("UPDATE dbo.SvcRescheduleRequests SET Status=@s,DecidedBy=@Me,DecidedAt=SYSUTCDATETIME(),DecisionNote=@note WHERE Company=@Company AND Id=@id",
                new { Company, id, Me, s = input.Action == "Approve" ? "Approved" : "Declined", note }, tx);
            Audit(db, tx, "Ticket", v.Id, "Reschedule" + input.Action, note ?? "");
            return OkData(new { id, status = input.Action == "Approve" ? "Approved" : "Declined" });
        });
    }
}
