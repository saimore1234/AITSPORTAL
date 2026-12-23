using System.Data;
using System.Globalization;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers.Workspace;

/// <summary>Milestones, resource allocation, timesheets and the project budget.</summary>
public sealed partial class ProjectController
{
    // ================= milestones =================
    public sealed record MilestoneInput(int Id, int ProjectId, string Name, string? Description, DateTime PlannedDate, DateTime? ActualDate, string? OwnerUser, string? Status, bool IsCritical, string? Remarks);
    static readonly string[] MilestoneStatuses = ["Pending", "In Progress", "Achieved", "Missed", "Cancelled"];

    [HttpGet("milestones")]
    public async Task<IActionResult> Milestones([FromQuery] int? projectId, [FromQuery] string? status)
    {
        var all = await SeesAll();
        using var db = Open();
        var rows = db.Query($@"SELECT m.Id id,m.MilestoneNo milestoneNo,m.ProjectId projectId,p.Name projectName,p.Code projectCode,m.Name name,m.Description description,m.PlannedDate plannedDate,m.ActualDate actualDate,m.OwnerUser ownerUser,
                m.Status status,m.IsCritical isCritical,m.Remarks remarks,
                (SELECT COUNT(*) FROM dbo.PrjTasks t WHERE t.MilestoneId=m.Id AND t.Active=1 AND t.Status<>'Cancelled') taskCount,
                (SELECT COUNT(*) FROM dbo.PrjTasks t WHERE t.MilestoneId=m.Id AND t.Active=1 AND t.Status='Completed') doneCount,
                (SELECT ISNULL(AVG(CAST(CASE WHEN t.Status='Completed' THEN 100 ELSE t.Progress END AS float)),0) FROM dbo.PrjTasks t WHERE t.MilestoneId=m.Id AND t.Active=1 AND t.Status<>'Cancelled') completion,
                CAST(CASE WHEN m.Status IN('Pending','In Progress') AND m.PlannedDate<CAST(SYSUTCDATETIME() AS date) THEN 1 ELSE 0 END AS bit) overdue
            FROM dbo.PrjMilestones m JOIN dbo.PrjProjects p ON p.Id=m.ProjectId WHERE m.Company=@Company AND m.Active=1 AND p.ArchivedAt IS NULL AND {Visible} AND (@projectId IS NULL OR m.ProjectId=@projectId) AND (@status IS NULL OR m.Status=@status)
            ORDER BY m.PlannedDate,m.Id", new { Company, Me, all = all ? 1 : 0, projectId, status = NullIfBlank(status) });
        return Ok_(rows);
    }

    void ValidateMilestone(IDbConnection db, IDbTransaction tx, MilestoneInput i)
    {
        Text(i.Name, 150, "Milestone name", true); Text(i.Description, 1000, "Description"); Text(i.Remarks, 500, "Remarks");
        Check(i.Status == null || MilestoneStatuses.Contains(i.Status), "Choose a milestone status.");
        Check(UserExists(db, tx, i.OwnerUser), $"The owner '{i.OwnerUser}' is not an active portal user.");
        Check(i.ActualDate == null || i.Status == "Achieved" || i.Status == null, "An actual date is only recorded when the milestone is achieved.");
    }

    [HttpPost("milestones"), RequirePermission("AdvProject.Create")]
    public Task<IActionResult> CreateMilestone(MilestoneInput i) => Tx(async (db, tx) =>
    {
        await Project(db, i.ProjectId, true, tx); ValidateMilestone(db, tx, i);
        var no = NextNumber(db, tx, "Milestone", "MS-");
        var id = db.QuerySingle<int>("INSERT dbo.PrjMilestones(Company,ProjectId,MilestoneNo,Name,Description,PlannedDate,OwnerUser,IsCritical,Remarks,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@ProjectId,@no,@Name,@Description,@PlannedDate,@OwnerUser,@IsCritical,@Remarks,@Me)",
            new { Company, i.ProjectId, no, i.Name, i.Description, PlannedDate = i.PlannedDate.Date, OwnerUser = NullIfBlank(i.OwnerUser), i.IsCritical, i.Remarks, Me }, tx);
        Log(db, tx, "Milestone", id, "Created", $"{no} {i.Name}", i.ProjectId);
        Notify(db, tx, i.OwnerUser, $"Milestone {no} is yours", i.Name, "/adv-project/milestones");
        return Ok_(new { id, milestoneNo = no });
    });

    [HttpPut("milestones/{id:int}"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> UpdateMilestone(int id, MilestoneInput i) => Tx(async (db, tx) =>
    {
        var m = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjMilestones WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(m != null, "Milestone not found.", 404);
        int pid = m!.ProjectId; await Project(db, pid, true, tx); ValidateMilestone(db, tx, i);
        var status = i.Status ?? (string)m.Status; DateTime? actual = null;
        if (status == "Achieved")
        {
            var open = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjTasks WHERE MilestoneId=@id AND Active=1 AND Status NOT IN('Completed','Cancelled')", new { id }, tx);
            Check(open == 0, $"{open} task(s) linked to this milestone are not finished.", 409);
            actual = i.ActualDate?.Date ?? (DateTime?)m.ActualDate ?? DateTime.UtcNow.Date;
        }
        db.Execute("UPDATE dbo.PrjMilestones SET Name=@Name,Description=@Description,PlannedDate=@p,ActualDate=@actual,OwnerUser=@owner,Status=@status,IsCritical=@IsCritical,Remarks=@Remarks,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id",
            new { id, i.Name, i.Description, p = i.PlannedDate.Date, actual, owner = NullIfBlank(i.OwnerUser), status, i.IsCritical, i.Remarks }, tx);
        Log(db, tx, "Milestone", id, (string)m.Status != status ? "StatusChanged" : "Updated", (string)m.Status != status ? $"{(string)m.Status} → {status}" : i.Name, pid);
        return Ok_(new { });
    });

    [HttpDelete("milestones/{id:int}"), RequirePermission("AdvProject.Delete")]
    public Task<IActionResult> ArchiveMilestone(int id) => Tx(async (db, tx) =>
    {
        var m = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjMilestones WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(m != null, "Milestone not found.", 404);
        int pid = m!.ProjectId; var a = await Project(db, pid, true, tx); Check(a.IsLead, "Only a project lead can remove a milestone.", 403);
        db.Execute("UPDATE dbo.PrjTasks SET MilestoneId=NULL WHERE MilestoneId=@id; UPDATE dbo.PrjMilestones SET Active=0,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id }, tx);
        Log(db, tx, "Milestone", id, "Archived", (string)m.Name, pid);
        return Ok_(new { });
    });

    // ================= resources =================
    public sealed record ResourceInput(int Id, int ProjectId, string Username, string? Role, string? Department, decimal AllocationPct, decimal PlannedHours, DateTime StartDate, DateTime EndDate);

    [HttpGet("resources")]
    public async Task<IActionResult> Resources([FromQuery] int? projectId, [FromQuery] string? username)
    {
        var all = await SeesAll();
        using var db = Open();
        var rows = db.Query($@"SELECT r.Id id,r.ProjectId projectId,p.Name projectName,p.Code projectCode,r.Username username,u.DisplayName displayName,r.Role role,r.Department department,r.AllocationPct allocationPct,r.PlannedHours plannedHours,
                r.StartDate startDate,r.EndDate endDate,
                (SELECT ISNULL(SUM(ts.Hours),0) FROM dbo.PrjTimesheets ts WHERE ts.ProjectId=r.ProjectId AND ts.Username=r.Username AND ts.Active=1 AND ts.Status IN('Submitted','Approved') AND ts.WorkDate BETWEEN r.StartDate AND r.EndDate) actualHours
            FROM dbo.PrjResources r JOIN dbo.PrjProjects p ON p.Id=r.ProjectId LEFT JOIN dbo.Users u ON u.Username=r.Username
            WHERE r.Company=@Company AND r.Active=1 AND p.ArchivedAt IS NULL AND {Visible} AND (@projectId IS NULL OR r.ProjectId=@projectId) AND (@username IS NULL OR r.Username=@username) ORDER BY r.StartDate,r.Id",
            new { Company, Me, all = all ? 1 : 0, projectId, username = NullIfBlank(username) });
        return Ok_(rows);
    }

    /// <summary>The highest total allocation (%) this person would have on any day of the period, counting their other active allocations.</summary>
    decimal PeakAllocation(IDbConnection db, IDbTransaction tx, string username, DateTime start, DateTime end, decimal pct, int? ignoreId)
    {
        var others = db.Query("SELECT StartDate,EndDate,AllocationPct FROM dbo.PrjResources WHERE Company=@Company AND Username=@username AND Active=1 AND StartDate<=@end AND EndDate>=@start AND (@ignoreId IS NULL OR Id<>@ignoreId)",
            new { Company, username, start = start.Date, end = end.Date, ignoreId }, tx).ToList();
        var days = new List<DateTime> { start.Date };
        foreach (var o in others) { days.Add(((DateTime)o.StartDate).Date); }
        decimal peak = 0;
        foreach (var d in days.Where(d => d >= start.Date && d <= end.Date).Distinct())
            peak = Math.Max(peak, pct + others.Where(o => ((DateTime)o.StartDate).Date <= d && ((DateTime)o.EndDate).Date >= d).Sum(o => (decimal)o.AllocationPct));
        return peak;
    }

    async Task<(IActionResult? result, string? warning)> SaveResource(IDbConnection db, IDbTransaction tx, ResourceInput i, int? id)
    {
        var a = await Project(db, i.ProjectId, true, tx);
        Check(a.IsLead || await Can("Assign"), "You do not have permission to allocate resources.", 403);
        Check(i.AllocationPct > 0 && i.AllocationPct <= 200, "Allocation must be between 1% and 200%.");
        Check(i.PlannedHours >= 0 && i.PlannedHours <= 100000, "Planned hours are out of range.");
        Check(i.EndDate.Date >= i.StartDate.Date, "The end date cannot be before the start date.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.Users WHERE Username=@u AND IsActive=1", new { u = i.Username }, tx) > 0, "That is not an active portal user.");
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjMembers WHERE ProjectId=@p AND Username=@u", new { p = i.ProjectId, u = i.Username }, tx) == 0)
        {
            Check(a.IsLead, "Add this person to the project team first.", 403);
            db.Execute("INSERT dbo.PrjMembers(ProjectId,Username,Role,AddedBy) VALUES(@p,@u,'Member',@Me)", new { p = i.ProjectId, u = i.Username, Me }, tx);
        }
        var peak = PeakAllocation(db, tx, i.Username, i.StartDate, i.EndDate, i.AllocationPct, id);
        string? warning = null;
        if (peak > 100)
        {
            var msg = $"{i.Username} would be allocated {peak:0.#}% at the busiest point of this period.";
            Check(Setting(db, "AllocationConflict", "Warn", tx) != "Block", msg + " Allocations that exceed 100% are blocked by the company settings.", 409);
            warning = msg + " Over 100%: please check the workload.";
        }
        return (null, warning);
    }

    [HttpPost("resources"), RequirePermission("AdvProject.Assign")]
    public Task<IActionResult> AddResource(ResourceInput i) => Tx(async (db, tx) =>
    {
        var (_, warning) = await SaveResource(db, tx, i, null);
        var id = db.QuerySingle<int>("INSERT dbo.PrjResources(Company,ProjectId,Username,Role,Department,AllocationPct,PlannedHours,StartDate,EndDate,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@ProjectId,@Username,@Role,@Department,@AllocationPct,@PlannedHours,@s,@e,@Me)",
            new { Company, i.ProjectId, i.Username, i.Role, i.Department, i.AllocationPct, i.PlannedHours, s = i.StartDate.Date, e = i.EndDate.Date, Me }, tx);
        Log(db, tx, "Resource", id, "Allocated", $"{i.Username} {i.AllocationPct:0.#}% {i.StartDate:dd MMM}–{i.EndDate:dd MMM}", i.ProjectId);
        Notify(db, tx, i.Username, "You were allocated to a project", $"{i.AllocationPct:0.#}% from {i.StartDate:dd MMM yyyy} to {i.EndDate:dd MMM yyyy}", "/adv-project/resources");
        return Ok_(new { id, warning });
    });
    [HttpPut("resources/{id:int}"), RequirePermission("AdvProject.Assign")]
    public Task<IActionResult> UpdateResource(int id, ResourceInput i) => Tx(async (db, tx) =>
    {
        var r = db.QuerySingleOrDefault("SELECT ProjectId FROM dbo.PrjResources WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(r != null, "Allocation not found.", 404);
        var (_, warning) = await SaveResource(db, tx, i with { ProjectId = (int)r!.ProjectId }, id);
        db.Execute("UPDATE dbo.PrjResources SET Username=@Username,Role=@Role,Department=@Department,AllocationPct=@AllocationPct,PlannedHours=@PlannedHours,StartDate=@s,EndDate=@e WHERE Id=@id",
            new { id, i.Username, i.Role, i.Department, i.AllocationPct, i.PlannedHours, s = i.StartDate.Date, e = i.EndDate.Date }, tx);
        Log(db, tx, "Resource", id, "Updated", $"{i.Username} {i.AllocationPct:0.#}%", (int)r.ProjectId);
        return Ok_(new { warning });
    });
    [HttpDelete("resources/{id:int}"), RequirePermission("AdvProject.Assign")]
    public Task<IActionResult> RemoveResource(int id) => Tx(async (db, tx) =>
    {
        var r = db.QuerySingleOrDefault("SELECT ProjectId,Username FROM dbo.PrjResources WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(r != null, "Allocation not found.", 404);
        var a = await Project(db, (int)r!.ProjectId, true, tx); Check(a.IsLead || await Can("Assign"), "You do not have permission.", 403);
        db.Execute("UPDATE dbo.PrjResources SET Active=0 WHERE Id=@id", new { id }, tx);
        Log(db, tx, "Resource", id, "Released", (string)r.Username, (int)r.ProjectId);
        return Ok_(new { });
    });

    /// <summary>Weekly workload per person: allocated %, hours logged, hours of open tasks falling due, and whether they are over- or under-used.</summary>
    [HttpGet("resources/workload")]
    public async Task<IActionResult> Workload([FromQuery] DateTime? from, [FromQuery] int weeks = 8)
    {
        var all = await SeesAll();
        weeks = Math.Clamp(weeks, 1, 26);
        var start = (from ?? DateTime.UtcNow).Date; start = start.AddDays(-(((int)start.DayOfWeek + 6) % 7));   // Monday of that week
        var end = start.AddDays(weeks * 7 - 1);
        using var db = Open();
        var perWeek = Math.Clamp(decimal.Parse(Setting(db, "WorkHoursPerWeek", "40"), CultureInfo.InvariantCulture), 1, 168);
        var res = db.Query($@"SELECT r.Username username,r.ProjectId projectId,p.Code projectCode,r.AllocationPct allocationPct,r.StartDate startDate,r.EndDate endDate FROM dbo.PrjResources r JOIN dbo.PrjProjects p ON p.Id=r.ProjectId
            WHERE r.Company=@Company AND r.Active=1 AND p.ArchivedAt IS NULL AND {Visible} AND r.StartDate<=@end AND r.EndDate>=@start", new { Company, Me, all = all ? 1 : 0, start, end }).ToList();
        var logged = db.Query($@"SELECT ts.Username username,ts.WorkDate workDate,ts.Hours hours FROM dbo.PrjTimesheets ts JOIN dbo.PrjProjects p ON p.Id=ts.ProjectId WHERE ts.Company=@Company AND ts.Active=1 AND ts.Status IN('Submitted','Approved') AND {Visible} AND ts.WorkDate BETWEEN @start AND @end",
            new { Company, Me, all = all ? 1 : 0, start, end }).ToList();
        var due = db.Query($@"SELECT t.AssigneeUser username,t.DueDate dueDate,t.EstimatedHours hours FROM dbo.PrjTasks t JOIN dbo.PrjProjects p ON p.Id=t.ProjectId WHERE t.Company=@Company AND t.Active=1 AND t.AssigneeUser IS NOT NULL AND t.Status NOT IN('Completed','Cancelled')
            AND t.DueDate BETWEEN @start AND @end AND {Visible}", new { Company, Me, all = all ? 1 : 0, start, end }).ToList();
        var names = db.Query("SELECT Username,DisplayName FROM dbo.Users WHERE IsActive=1").ToDictionary(x => (string)x.Username, x => (string)x.DisplayName, StringComparer.OrdinalIgnoreCase);
        var users = res.Select(r => (string)r.username).Concat(logged.Select(l => (string)l.username)).Concat(due.Select(d => (string)d.username)).Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(x => x).ToList();
        var result = users.Select(u =>
        {
            var cells = Enumerable.Range(0, weeks).Select(w =>
            {
                var ws = start.AddDays(w * 7); var we = ws.AddDays(6);
                // the busiest day of the week decides the allocation shown
                decimal alloc = Enumerable.Range(0, 7).Select(d => ws.AddDays(d)).Max(day => res.Where(r => (string)r.username == u && ((DateTime)r.startDate).Date <= day && ((DateTime)r.endDate).Date >= day).Sum(r => (decimal)r.allocationPct));
                var hours = logged.Where(l => (string)l.username == u && (DateTime)l.workDate >= ws && (DateTime)l.workDate <= we).Sum(l => (decimal)l.hours);
                var taskHours = due.Where(d => (string)d.username == u && (DateTime)d.dueDate >= ws && (DateTime)d.dueDate <= we).Sum(d => (decimal)d.hours);
                return new { weekStart = ws, allocationPct = alloc, plannedHours = Math.Round(alloc * perWeek / 100, 1), loggedHours = hours, taskHours, available = Math.Max(0, 100 - alloc), over = alloc > 100 };
            }).ToList();
            return new { username = u, displayName = names.TryGetValue(u, out var dn) ? dn : u, weeks = cells, maxAllocation = cells.Max(c => c.allocationPct), overallocated = cells.Any(c => c.over), projects = res.Where(r => (string)r.username == u).Select(r => (string)r.projectCode).Distinct() };
        });
        return Ok_(new { start, weeks, hoursPerWeek = perWeek, people = result });
    }

    // ================= timesheets =================
    public sealed record TimesheetInput(int Id, int ProjectId, int? TaskId, string? Username, DateTime WorkDate, string? StartTime, string? EndTime, int BreakMinutes, decimal? Hours, decimal? BillableHours, string? Description);

    const string TimesheetColumns = @"ts.Id id,ts.TimesheetNo timesheetNo,ts.Username username,u.DisplayName displayName,ts.ProjectId projectId,p.Code projectCode,p.Name projectName,ts.TaskId taskId,t.TaskNo taskNo,t.Title taskTitle,ts.WorkDate workDate,
        CONVERT(varchar(5),ts.StartTime,108) startTime,CONVERT(varchar(5),ts.EndTime,108) endTime,ts.BreakMinutes breakMinutes,ts.Hours hours,ts.BillableHours billableHours,ts.Hours-ts.BillableHours nonBillableHours,ts.Description description,
        ts.Status status,ts.SubmittedAt submittedAt,ts.ApprovedBy approvedBy,ts.ApprovedAt approvedAt,ts.RejectReason rejectReason,ts.CreatedAt createdAt";
    const string TimesheetFrom = "FROM dbo.PrjTimesheets ts JOIN dbo.PrjProjects p ON p.Id=ts.ProjectId LEFT JOIN dbo.PrjTasks t ON t.Id=ts.TaskId LEFT JOIN dbo.Users u ON u.Username=ts.Username";

    /// <summary>The hours of an entry: end minus start minus break (an end before the start means it crossed midnight), or the hours typed when no times are given.</summary>
    static decimal CalcHours(TimesheetInput i)
    {
        if (!string.IsNullOrWhiteSpace(i.StartTime) && !string.IsNullOrWhiteSpace(i.EndTime))
        {
            var okS = TimeSpan.TryParse(i.StartTime, CultureInfo.InvariantCulture, out var s); var okE = TimeSpan.TryParse(i.EndTime, CultureInfo.InvariantCulture, out var e);
            Check(okS && okE, "Enter the start and end times as HH:mm.");
            var minutes = (e - s).TotalMinutes; if (minutes <= 0) minutes += 24 * 60;
            minutes -= i.BreakMinutes;
            Check(i.BreakMinutes >= 0 && minutes > 0, "The break is longer than the time worked.");
            return Math.Round((decimal)minutes / 60m, 2);
        }
        Check(i.Hours is > 0 and <= 24, "Enter the hours worked (up to 24) or a start and end time.");
        return Math.Round(i.Hours!.Value, 2);
    }

    [HttpGet("timesheets")]
    public async Task<IActionResult> Timesheets([FromQuery] DateTime? from, [FromQuery] DateTime? to, [FromQuery] int? projectId, [FromQuery] string? username, [FromQuery] string? status, [FromQuery] bool mine = false,
        [FromQuery] bool pendingApproval = false, [FromQuery] bool export = false)
    {
        var all = await SeesAll();
        using var db = Open();
        // a person always sees their own entries; others' entries need the project to be visible (managers and approvers)
        var where = $@"ts.Company=@Company AND ts.Active=1 AND (ts.Username=@Me OR (@all=1 OR p.ManagerUser=@Me OR p.OwnerUser=@Me)) AND (@mine=0 OR ts.Username=@Me) AND (@from IS NULL OR ts.WorkDate>=@from) AND (@to IS NULL OR ts.WorkDate<=@to)
            AND (@projectId IS NULL OR ts.ProjectId=@projectId) AND (@username IS NULL OR ts.Username=@username) AND (@status IS NULL OR ts.Status=@status) AND (@pending=0 OR ts.Status='Submitted')";
        var prm = new { Company, Me, all = all ? 1 : 0, mine = mine ? 1 : 0, from = from?.Date, to = to?.Date, projectId, username = NullIfBlank(username), status = NullIfBlank(status), pending = pendingApproval ? 1 : 0 };
        var rows = db.Query($"SELECT TOP(2000) {TimesheetColumns} {TimesheetFrom} WHERE {where} ORDER BY ts.WorkDate DESC,ts.Id DESC", prm).ToList();
        if (export)
        {
            if (!await Can("Export")) return Fail("You do not have permission to export.", 403);
            return Csv("timesheets.csv", ["Timesheet", "Date", "Employee", "Project", "Task", "Start", "End", "Break min", "Hours", "Billable", "Non-billable", "Status", "Approved by", "Description"],
                rows.Select(r => new object?[] { r.timesheetNo, r.workDate is DateTime d ? d.ToString("yyyy-MM-dd") : null, r.username, r.projectCode, r.taskNo, r.startTime, r.endTime, r.breakMinutes, r.hours, r.billableHours, r.nonBillableHours, r.status, r.approvedBy, r.description }));
        }
        return Ok_(new { items = rows, totalHours = rows.Sum(r => (decimal)r.hours), billableHours = rows.Sum(r => (decimal)r.billableHours) });
    }

    async Task<string> TimesheetOwner(IDbConnection db, IDbTransaction tx, TimesheetInput i)
    {
        var owner = NullIfBlank(i.Username) ?? Me;
        if (!string.Equals(owner, Me, StringComparison.OrdinalIgnoreCase)) Check(await Can("Assign"), "You can only record your own time.", 403);
        return owner;
    }

    async Task PrepareTimesheet(IDbConnection db, IDbTransaction tx, TimesheetInput i, string owner, int? selfId)
    {
        var a = await Project(db, i.ProjectId, true, tx);
        Check(i.WorkDate.Date <= DateTime.UtcNow.Date.AddDays(1), "You cannot record time in the future.");
        var back = int.Parse(Setting(db, "TimesheetBackdateDays", "30", tx), CultureInfo.InvariantCulture);
        Check(a.IsLead || i.WorkDate.Date >= DateTime.UtcNow.Date.AddDays(-back), $"Time can be recorded up to {back} days back. Ask a project lead for older entries.", 403);
        var member = db.QuerySingleOrDefault<string>("SELECT Role FROM dbo.PrjMembers WHERE ProjectId=@p AND Username=@owner", new { p = i.ProjectId, owner }, tx);
        Check(member != null && member != "Viewer", $"{owner} is not a working member of this project.", 403);
        if (i.TaskId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjTasks WHERE Id=@t AND ProjectId=@p AND Active=1", new { t = i.TaskId, p = i.ProjectId }, tx) == 1, "The task does not belong to this project.");
        Text(i.Description, 500, "Description");
        var hours = CalcHours(i);
        var billable = i.BillableHours ?? hours;
        Check(billable >= 0 && billable <= hours, "Billable hours cannot be more than the hours worked.");
        var day = db.ExecuteScalar<decimal>("SELECT ISNULL(SUM(Hours),0) FROM dbo.PrjTimesheets WHERE Company=@Company AND Username=@owner AND WorkDate=@d AND Active=1 AND Status<>'Rejected' AND (@self IS NULL OR Id<>@self)", new { Company, owner, d = i.WorkDate.Date, self = selfId }, tx);
        Check(day + hours <= 24, $"That would make {day + hours:0.##} hours on {i.WorkDate:dd MMM yyyy}. A day has 24.", 409);
    }

    [HttpPost("timesheets"), RequirePermission("AdvProject.Create")]
    public Task<IActionResult> AddTimesheet(TimesheetInput i) => Tx(async (db, tx) =>
    {
        var owner = await TimesheetOwner(db, tx, i);
        await PrepareTimesheet(db, tx, i, owner, null);
        var hours = CalcHours(i); var billable = i.BillableHours ?? hours;
        var no = NextNumber(db, tx, "Timesheet", "TS-");
        var id = db.QuerySingle<int>(@"INSERT dbo.PrjTimesheets(Company,TimesheetNo,Username,ProjectId,TaskId,WorkDate,StartTime,EndTime,BreakMinutes,Hours,BillableHours,Description,CreatedBy)
            OUTPUT inserted.Id VALUES(@Company,@no,@owner,@ProjectId,@TaskId,@d,@s,@e,@BreakMinutes,@hours,@billable,@Description,@Me)",
            new { Company, no, owner, i.ProjectId, i.TaskId, d = i.WorkDate.Date, s = string.IsNullOrWhiteSpace(i.StartTime) ? (TimeSpan?)null : TimeSpan.Parse(i.StartTime), e = string.IsNullOrWhiteSpace(i.EndTime) ? (TimeSpan?)null : TimeSpan.Parse(i.EndTime), i.BreakMinutes, hours, billable, i.Description, Me }, tx);
        Log(db, tx, "Timesheet", id, "Created", $"{no} {hours:0.##} h", i.ProjectId);
        return Ok_(new { id, timesheetNo = no, hours });
    });

    [HttpPut("timesheets/{id:int}"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> UpdateTimesheet(int id, TimesheetInput i) => Tx(async (db, tx) =>
    {
        var ts = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTimesheets WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(ts != null, "Timesheet entry not found.", 404);
        Check((string)ts!.Status != "Approved", "An approved timesheet cannot be edited.", 403);
        Check((string)ts.Status != "Submitted", "A submitted timesheet is waiting for approval and cannot be edited. Ask the approver to reject it first.", 409);
        Check((string)ts.Username == Me || await Can("Assign"), "You can only change your own entries.", 403);
        i = i with { ProjectId = (int)ts.ProjectId, Username = (string)ts.Username };
        await PrepareTimesheet(db, tx, i, (string)ts.Username, id);
        var hours = CalcHours(i); var billable = i.BillableHours ?? hours;
        db.Execute(@"UPDATE dbo.PrjTimesheets SET TaskId=@TaskId,WorkDate=@d,StartTime=@s,EndTime=@e,BreakMinutes=@BreakMinutes,Hours=@hours,BillableHours=@billable,Description=@Description,Status='Draft',RejectReason=NULL,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id",
            new { id, i.TaskId, d = i.WorkDate.Date, s = string.IsNullOrWhiteSpace(i.StartTime) ? (TimeSpan?)null : TimeSpan.Parse(i.StartTime), e = string.IsNullOrWhiteSpace(i.EndTime) ? (TimeSpan?)null : TimeSpan.Parse(i.EndTime), i.BreakMinutes, hours, billable, i.Description }, tx);
        Log(db, tx, "Timesheet", id, "Updated", $"{hours:0.##} h", (int)ts.ProjectId);
        return Ok_(new { hours });
    });

    [HttpDelete("timesheets/{id:int}"), RequirePermission("AdvProject.Delete")]
    public Task<IActionResult> DeleteTimesheet(int id) => Tx((db, tx) =>
    {
        var ts = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTimesheets WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(ts != null, "Timesheet entry not found.", 404);
        Check((string)ts!.Status is "Draft" or "Rejected", "Only draft or rejected entries can be removed.", 403);
        Check((string)ts.Username == Me, "You can only remove your own entries.", 403);
        db.Execute("UPDATE dbo.PrjTimesheets SET Active=0,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id }, tx);
        Log(db, tx, "Timesheet", id, "Removed", (string)ts.TimesheetNo, (int)ts.ProjectId);
        return Task.FromResult(Ok_(new { }));
    });

    public sealed record IdList(int[] Ids);
    [HttpPost("timesheets/submit"), RequirePermission("AdvProject.Submit")]
    public Task<IActionResult> SubmitTimesheets(IdList l) => Tx((db, tx) =>
    {
        Check(l.Ids is { Length: > 0 and <= 200 }, "Select the entries to submit.");
        var auto = Setting(db, "RequireTimesheetApproval", "true", tx) != "true";
        int n = 0;
        foreach (var id in l.Ids.Distinct())
        {
            var ts = db.QuerySingleOrDefault("SELECT ts.*,p.ManagerUser FROM dbo.PrjTimesheets ts JOIN dbo.PrjProjects p ON p.Id=ts.ProjectId WHERE ts.Id=@id AND ts.Company=@Company AND ts.Active=1", new { id, Company }, tx);
            if (ts == null || (string)ts.Username != Me || (string)ts.Status is not ("Draft" or "Rejected")) continue;
            db.Execute("UPDATE dbo.PrjTimesheets SET Status=@st,SubmittedAt=SYSUTCDATETIME(),RejectReason=NULL,ApprovedBy=CASE WHEN @auto=1 THEN 'auto' END,ApprovedAt=CASE WHEN @auto=1 THEN SYSUTCDATETIME() END WHERE Id=@id", new { id, st = auto ? "Approved" : "Submitted", auto = auto ? 1 : 0 }, tx);
            Log(db, tx, "Timesheet", id, "Submitted", $"{(string)ts.TimesheetNo} {(decimal)ts.Hours:0.##} h", (int)ts.ProjectId);
            if (!auto) Notify(db, tx, (string?)ts.ManagerUser, $"Timesheet {(string)ts.TimesheetNo} awaits approval", $"{Me} · {(decimal)ts.Hours:0.##} h", "/adv-project/timesheets?pending=1");
            n++;
        }
        Check(n > 0, "None of the selected entries can be submitted (only your own draft or rejected entries).");
        return Task.FromResult(Ok_(new { submitted = n, autoApproved = auto }));
    });

    public sealed record DecisionInput(int[] Ids, bool Approve, string? Reason);
    [HttpPost("timesheets/decision"), RequirePermission("AdvProject.Approve")]
    public Task<IActionResult> DecideTimesheets(DecisionInput d) => Tx(async (db, tx) =>
    {
        Check(d.Ids is { Length: > 0 and <= 200 }, "Select the entries to decide.");
        if (!d.Approve) { Check(await Can("Reject"), "You do not have permission to reject timesheets.", 403); Check(!string.IsNullOrWhiteSpace(d.Reason), "Give a reason for rejecting."); }
        var full = (await AccessAsync())?.IsFullAccess == true; int n = 0;
        foreach (var id in d.Ids.Distinct())
        {
            var ts = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTimesheets WHERE Id=@id AND Company=@Company AND Active=1 AND Status='Submitted'", new { id, Company }, tx);
            if (ts == null) continue;
            if (!full && (string)ts.Username == Me) continue;      // nobody approves their own time unless they hold full access
            db.Execute("UPDATE dbo.PrjTimesheets SET Status=@st,ApprovedBy=@Me,ApprovedAt=SYSUTCDATETIME(),RejectReason=@reason WHERE Id=@id", new { id, st = d.Approve ? "Approved" : "Rejected", Me, reason = d.Approve ? null : Text(d.Reason, 300, "Reason") }, tx);
            Log(db, tx, "Timesheet", id, d.Approve ? "Approved" : "Rejected", d.Approve ? null : d.Reason, (int)ts.ProjectId);
            Notify(db, tx, (string)ts.Username, d.Approve ? $"Timesheet {(string)ts.TimesheetNo} approved" : $"Timesheet {(string)ts.TimesheetNo} rejected", d.Approve ? null : d.Reason, "/adv-project/timesheets");
            n++;
        }
        Check(n > 0, "None of the selected entries could be decided (they must be submitted, and not your own).", 409);
        return Ok_(new { decided = n });
    });

    // ================= budget =================
    [HttpGet("projects/{id:int}/budget")]
    public async Task<IActionResult> Budget(int id)
    {
        try
        {
            using var db = Open(); var a = await Project(db, id, false);
            var s = db.QuerySingle($"SELECT p.EstimatedBudget estimated,p.ApprovedBudget approved,p.ProjectValue projectValue,p.ExpectedRevenue expectedRevenue,p.Currency currency{ProjectStats} FROM dbo.PrjProjects p WHERE p.Id=@id", new { id });
            var labour = db.ExecuteScalar<decimal>("SELECT ISNULL(SUM(ts.Hours*m.CostRate),0) FROM dbo.PrjTimesheets ts JOIN dbo.PrjMembers m ON m.ProjectId=ts.ProjectId AND m.Username=ts.Username WHERE ts.ProjectId=@id AND ts.Status='Approved' AND ts.Active=1", new { id });
            var entries = db.Query("SELECT Id id,EntryDate entryDate,Kind kind,Category category,Description description,Amount amount,Reference reference,CreatedBy createdBy FROM dbo.PrjBudgetEntries WHERE ProjectId=@id AND Active=1 ORDER BY EntryDate DESC,Id DESC", new { id });
            var byCategory = db.Query("SELECT Category category,SUM(Amount) amount FROM dbo.PrjBudgetEntries WHERE ProjectId=@id AND Active=1 AND Kind='Cost' GROUP BY Category ORDER BY SUM(Amount) DESC", new { id });
            var actual = (decimal)s.actualCost; var approved = (decimal)s.approved;
            return Ok_(new { summary = new { s.estimated, s.approved, s.projectValue, s.expectedRevenue, s.currency, actualCost = actual, labourCost = labour, otherCost = actual - labour, remaining = approved - actual, utilizationPct = approved > 0 ? Math.Round(actual / approved * 100, 1) : (decimal?)null,
                actualRevenue = s.actualRevenue, loggedHours = s.loggedHours, estimatedHours = s.estimatedHours }, entries, byCategory, canEdit = a.IsLead || await Can("Approve") });
        }
        catch (WfRule ex) { return Fail(ex.Message, ex.Status); }
    }

    public sealed record BudgetEntryInput(DateTime EntryDate, string Kind, string Category, string? Description, decimal Amount, string? Reference);
    [HttpPost("projects/{id:int}/budget"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> AddBudgetEntry(int id, BudgetEntryInput e) => Tx(async (db, tx) =>
    {
        var a = await Project(db, id, true, tx);
        Check(a.IsLead || await Can("Approve"), "Only a project lead can record costs and revenue.", 403);
        Check(e.Kind is "Cost" or "Revenue", "Choose Cost or Revenue.");
        Check(e.Amount > 0 && e.Amount < 1_000_000_000_000m, "Enter an amount greater than zero.");
        var eid = db.QuerySingle<int>("INSERT dbo.PrjBudgetEntries(Company,ProjectId,EntryDate,Kind,Category,Description,Amount,Reference,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@id,@d,@Kind,@c,@desc,@Amount,@r,@Me)",
            new { Company, id, d = e.EntryDate.Date, e.Kind, c = Text(e.Category, 60, "Category", true), desc = Text(e.Description, 300, "Description"), e.Amount, r = Text(e.Reference, 60, "Reference"), Me }, tx);
        Log(db, tx, "Budget", eid, "EntryAdded", $"{e.Kind} {e.Category} {e.Amount:N2}", id);
        var actual = db.ExecuteScalar<decimal>("SELECT ISNULL(SUM(Amount),0) FROM dbo.PrjBudgetEntries WHERE ProjectId=@id AND Active=1 AND Kind='Cost'", new { id }, tx);
        var approved = (decimal)a.Project.ApprovedBudget;
        string? warning = e.Kind == "Cost" && approved > 0 && actual > approved ? "Costs are now above the approved budget." : null;
        if (warning != null) Notify(db, tx, (string?)a.Project.ManagerUser, $"{(string)a.Project.ProjectNo} is over budget", warning, $"/adv-project/projects/{id}");
        return Ok_(new { id = eid, warning });
    });
    [HttpDelete("projects/{id:int}/budget/{entryId:int}"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> RemoveBudgetEntry(int id, int entryId) => Tx(async (db, tx) =>
    {
        var a = await Project(db, id, true, tx); Check(a.IsLead || await Can("Approve"), "Only a project lead can change budget entries.", 403);
        Check(db.Execute("UPDATE dbo.PrjBudgetEntries SET Active=0 WHERE Id=@entryId AND ProjectId=@id AND Active=1", new { entryId, id }, tx) == 1, "Entry not found.", 404);
        Log(db, tx, "Budget", entryId, "EntryRemoved", null, id);
        return Ok_(new { });
    });
}
