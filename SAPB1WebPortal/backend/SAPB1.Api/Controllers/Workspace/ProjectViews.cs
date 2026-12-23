using System.Data;
using System.Globalization;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers.Workspace;

/// <summary>Documents, comments and discussions, activity, approvals, the dashboard, Gantt and calendar data, reports and settings of Project Management.</summary>
public sealed partial class ProjectController
{
    static readonly string[] DocCategories = ["Proposal", "Agreement", "Requirements", "Design", "Technical Documents", "Meeting Minutes", "Reports", "Other"];

    // ================= documents =================
    [HttpGet("projects/{id:int}/documents")]
    public async Task<IActionResult> Documents(int id)
    { try { using var db = Open(); await Project(db, id, false); return FilesFor("Project", id); } catch (WfRule ex) { return Fail(ex.Message, ex.Status); } }

    [HttpGet("documents/categories")]
    public IActionResult DocumentCategories() => Ok_(DocCategories);

    [HttpPost("projects/{id:int}/documents"), RequirePermission("AdvProject.Create"), RequestSizeLimit(30L * 1024 * 1024)]
    public async Task<IActionResult> Upload(int id, [FromForm] IFormFile file, [FromForm] string category, [FromForm] string? name, [FromForm] Guid? docKey, CancellationToken ct)
    {
        try
        {
            using (var db = Open()) { await Project(db, id, true); }
            Check(DocCategories.Contains(category), "Choose a document category.");
            return await SaveFile("Project", id, category, name, docKey, file, id, null, ct);
        }
        catch (WfRule ex) { return Fail(ex.Message, ex.Status); }
        catch (SAPB1.Api.Services.Field.StorageRule ex) { return Fail(ex.Message); }
    }

    [HttpGet("projects/{id:int}/documents/{fileId:int}/download")]
    public async Task<IActionResult> Download(int id, int fileId)
    { try { using var db = Open(); await Project(db, id, false); return DownloadFile(fileId, "Project", id); } catch (WfRule ex) { return Fail(ex.Message, ex.Status); } }

    [HttpGet("projects/{id:int}/documents/{docKey:guid}/versions")]
    public async Task<IActionResult> Versions(int id, Guid docKey)
    {
        try
        {
            using var db = Open(); await Project(db, id, false);
            return Ok_(db.Query("SELECT Id id,Version version,Name name,Category category,OriginalName originalName,Size size,UploadedBy uploadedBy,UploadedAt uploadedAt FROM dbo.WfFiles WHERE DocKey=@docKey AND Company=@Company AND Module='Project' AND EntityType='Project' AND EntityId=@id AND Active=1 ORDER BY Version DESC", new { docKey, Company, id }));
        }
        catch (WfRule ex) { return Fail(ex.Message, ex.Status); }
    }

    public sealed record RenameInput(string Name, string Category);
    [HttpPut("projects/{id:int}/documents/{docKey:guid}"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> RenameDocument(int id, Guid docKey, RenameInput r) => Tx(async (db, tx) =>
    {
        await Project(db, id, true, tx);
        Check(DocCategories.Contains(r.Category), "Choose a document category.");
        Check(db.Execute("UPDATE dbo.WfFiles SET Name=@n,Category=@c WHERE DocKey=@docKey AND Company=@Company AND Module='Project' AND EntityType='Project' AND EntityId=@id AND Active=1", new { n = Text(r.Name, 200, "Name", true), c = r.Category, docKey, Company, id }, tx) > 0, "Document not found.", 404);
        Log(db, tx, "Project", id, "FileRenamed", r.Name, id);
        return Ok_(new { });
    });

    [HttpDelete("projects/{id:int}/documents/{docKey:guid}"), RequirePermission("AdvProject.Delete")]
    public Task<IActionResult> DeleteDocument(int id, Guid docKey) => Tx(async (db, tx) =>
    {
        var a = await Project(db, id, true, tx);
        var owner = db.QueryFirstOrDefault<string>("SELECT TOP(1) UploadedBy FROM dbo.WfFiles WHERE DocKey=@docKey AND Company=@Company AND Module='Project' AND EntityType='Project' AND EntityId=@id AND Active=1", new { docKey, Company, id }, tx);
        Check(owner != null, "Document not found.", 404);
        Check(a.IsLead || owner == Me, "Only a project lead or the person who uploaded it can delete a document.", 403);
        db.Execute("UPDATE dbo.WfFiles SET Active=0 WHERE DocKey=@docKey AND Company=@Company", new { docKey, Company }, tx);   // the stored bytes are kept; the record is archived
        Log(db, tx, "Project", id, "FileRemoved", null, id);
        return Ok_(new { });
    });

    // ================= comments, discussions, activity =================
    async Task<int> EntityProject(IDbConnection db, string entityType, int entityId, bool write)
    {
        Check(entityType is "Project" or "Task", "Unknown record type.");
        var pid = entityType == "Project" ? entityId : db.QuerySingleOrDefault<int?>("SELECT ProjectId FROM dbo.PrjTasks WHERE Id=@entityId AND Company=@Company AND Active=1", new { entityId, Company });
        Check(pid != null, "Record not found.", 404);
        var a = await Project(db, pid!.Value, false);
        if (write) Check(await Can("Create") || await Can("Edit"), "You do not have permission to comment.", 403);
        return pid.Value;
    }

    [HttpGet("comments")]
    public async Task<IActionResult> Comments([FromQuery] string entityType, [FromQuery] int entityId)
    { try { using var db = Open(); await EntityProject(db, entityType, entityId, false); return CommentsFor(entityType, entityId); } catch (WfRule ex) { return Fail(ex.Message, ex.Status); } }

    [HttpPost("comments"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> PostComment(CommentInput c) => Tx(async (db, tx) =>
    {
        var pid = await EntityProject(db, c.EntityType, c.EntityId, true);
        var id = AddComment(db, tx, c, c.EntityType == "Task" ? $"/adv-project/my-tasks?task={c.EntityId}" : $"/adv-project/projects/{pid}", pid, null);
        if (c.EntityType == "Task") { var t = db.QuerySingle("SELECT AssigneeUser,TaskNo FROM dbo.PrjTasks WHERE Id=@i", new { i = c.EntityId }, tx); Notify(db, tx, (string?)t.AssigneeUser, $"New comment on {(string)t.TaskNo}", c.Body.Length > 160 ? c.Body[..160] : c.Body, $"/adv-project/my-tasks?task={c.EntityId}"); }
        return Ok_(new { id });
    });

    [HttpDelete("comments/{id:int}")]
    public Task<IActionResult> RemoveComment(int id) => Tx(async (db, tx) =>
    {
        var c = db.QuerySingleOrDefault("SELECT * FROM dbo.WfComments WHERE Id=@id AND Company=@Company AND Module='Project' AND Active=1", new { id, Company }, tx);
        Check(c != null, "Comment not found.", 404);
        Check((string)c!.CreatedBy == Me || await SeesAll(), "You can only remove your own comments.", 403);
        db.Execute("UPDATE dbo.WfComments SET Active=0 WHERE Id=@id", new { id }, tx);
        Log(db, tx, (string)c.EntityType, (int)c.EntityId, "CommentRemoved", null);
        return Ok_(new { });
    });

    [HttpGet("projects/{id:int}/activity")]
    public async Task<IActionResult> Activity(int id, [FromQuery] int take = 100)
    {
        try
        {
            using var db = Open(); await Project(db, id, false);
            return Ok_(db.Query("SELECT TOP(@take) Id id,EntityType entityType,EntityId entityId,Action action,Detail detail,Actor actor,At at FROM dbo.WfActivity WHERE Company=@Company AND Module='Project' AND ProjectId=@id ORDER BY Id DESC", new { take = Math.Clamp(take, 1, 500), Company, id }));
        }
        catch (WfRule ex) { return Fail(ex.Message, ex.Status); }
    }

    // ================= approvals =================
    [HttpGet("approvals")]
    public async Task<IActionResult> Approvals([FromQuery] string? status)
    {
        var canDecide = await Can("Approve"); var all = await SeesAll();
        using var db = Open();
        var rows = db.Query(@"SELECT a.Id id,a.EntityType entityType,a.EntityId entityId,a.Title title,a.Detail detail,a.Status status,a.RequestedBy requestedBy,a.RequestedAt requestedAt,a.DecidedBy decidedBy,a.DecidedAt decidedAt,a.Comment comment
            FROM dbo.WfApprovals a WHERE a.Company=@Company AND a.Module='Project' AND (@status IS NULL OR a.Status=@status) AND (a.RequestedBy=@Me OR @decide=1) ORDER BY CASE a.Status WHEN 'Pending' THEN 0 ELSE 1 END,a.Id DESC",
            new { Company, Me, status = NullIfBlank(status), decide = canDecide && all ? 1 : 0 });
        var pendingTimesheets = canDecide ? db.ExecuteScalar<int>($"SELECT COUNT(*) FROM dbo.PrjTimesheets ts JOIN dbo.PrjProjects p ON p.Id=ts.ProjectId WHERE ts.Company=@Company AND ts.Status='Submitted' AND ts.Active=1 AND {Visible}", new { Company, Me, all = all ? 1 : 0 }) : 0;
        return Ok_(new { items = rows, canDecide, pendingTimesheets });
    }

    public sealed record ApprovalDecision(bool Approve, string? Comment);
    [HttpPost("approvals/{id:int}/decision"), RequirePermission("AdvProject.Approve")]
    public Task<IActionResult> DecideApproval(int id, ApprovalDecision d) => Tx(async (db, tx) =>
    {
        var ap = db.QuerySingleOrDefault("SELECT * FROM dbo.WfApprovals WHERE Id=@id AND Company=@Company AND Module='Project'", new { id, Company }, tx);
        Check(ap != null, "Approval not found.", 404);
        Check((string)ap!.Status == "Pending", "This request has already been decided.", 409);
        if (!d.Approve) { Check(await Can("Reject"), "You do not have permission to reject.", 403); Check(!string.IsNullOrWhiteSpace(d.Comment), "Give a reason for rejecting."); }
        Check((await AccessAsync())?.IsFullAccess == true || (string)ap.RequestedBy != Me, "You cannot decide your own request.", 403);
        var type = (string)ap.EntityType; int eid = ap.EntityId;
        if (type == "Project")
        {
            var p = db.QuerySingleOrDefault("SELECT Status,ProjectNo FROM dbo.PrjProjects WHERE Id=@eid AND Company=@Company", new { eid, Company }, tx); Check(p != null, "The project no longer exists.", 404);
            db.Execute("UPDATE dbo.PrjProjects SET Status=CASE WHEN @ok=1 THEN 'Planning' ELSE 'Cancelled' END,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@eid", new { eid, ok = d.Approve ? 1 : 0, Me }, tx);
            Log(db, tx, "Project", eid, d.Approve ? "ProjectApproved" : "ProjectRejected", d.Comment, eid);
        }
        else if (type == "ProjectBudget")
        {
            if (d.Approve) db.Execute("UPDATE dbo.PrjProjects SET ApprovedBudget=@v,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@eid AND Company=@Company", new { eid, Company, v = decimal.Parse((string)ap.Payload, CultureInfo.InvariantCulture), Me }, tx);
            Log(db, tx, "Project", eid, d.Approve ? "BudgetApproved" : "BudgetRejected", d.Comment, eid);
        }
        else if (type == "Task")
        {
            var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@eid AND Company=@Company", new { eid, Company }, tx); Check(t != null, "The task no longer exists.", 404);
            var status = d.Approve ? "Completed" : "In Progress";
            var grp = db.QueryFirstOrDefault<int?>("SELECT TOP(1) Id FROM dbo.PrjGroups WHERE ProjectId=@p AND Active=1 AND LinkedStatus=@status ORDER BY SortOrder", new { p = (int)t!.ProjectId, status }, tx);
            db.Execute("UPDATE dbo.PrjTasks SET Status=@status,GroupId=ISNULL(@grp,GroupId),CompletedAt=CASE WHEN @ok=1 THEN SYSUTCDATETIME() END,Progress=CASE WHEN @ok=1 THEN 100 ELSE Progress END,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@eid", new { eid, status, grp, ok = d.Approve ? 1 : 0, Me }, tx);
            Log(db, tx, "Task", eid, d.Approve ? "CompletionApproved" : "CompletionRejected", d.Comment, (int)t.ProjectId);
            Notify(db, tx, (string?)t.AssigneeUser, d.Approve ? $"{(string)t.TaskNo} approved" : $"{(string)t.TaskNo} sent back", d.Comment, $"/adv-project/my-tasks?task={eid}");
            if ((int?)t.ParentId != null) Rollup(db, tx, (int)t.ParentId);
        }
        db.Execute("UPDATE dbo.WfApprovals SET Status=@st,DecidedBy=@Me,DecidedAt=SYSUTCDATETIME(),Comment=@c WHERE Id=@id", new { id, st = d.Approve ? "Approved" : "Rejected", Me, c = NullIfBlank(d.Comment) }, tx);
        Notify(db, tx, (string)ap.RequestedBy, $"{(string)ap.Title}: {(d.Approve ? "approved" : "rejected")}", d.Comment, "/adv-project");
        return Ok_(new { });
    });

    // ================= dashboard =================
    [HttpGet("dashboard")]
    public async Task<IActionResult> Dashboard()
    {
        var all = await SeesAll();
        using var db = Open();
        var prm = new { Company, Me, all = all ? 1 : 0 };
        var k = db.QuerySingle($@"SELECT
            COUNT(*) total,SUM(CASE WHEN p.Status='In Progress' THEN 1 ELSE 0 END) active,SUM(CASE WHEN p.Status IN('Completed','Closed') THEN 1 ELSE 0 END) completed,SUM(CASE WHEN p.Status='On Hold' THEN 1 ELSE 0 END) onHold,
            SUM(CASE WHEN p.Status NOT IN('Completed','Closed','Cancelled') AND p.PlannedEnd<CAST(SYSUTCDATETIME() AS date) THEN 1 ELSE 0 END) delayed,SUM(CASE WHEN p.Status='At Risk' THEN 1 ELSE 0 END) atRisk,
            ISNULL(SUM(CASE WHEN p.Status NOT IN('Cancelled') THEN p.ApprovedBudget END),0) approvedBudget FROM dbo.PrjProjects p WHERE p.Company=@Company AND p.ArchivedAt IS NULL AND {Visible}", prm);
        var tasks = db.QuerySingle($@"SELECT SUM(CASE WHEN t.DueDate=CAST(SYSUTCDATETIME() AS date) AND t.Status NOT IN('Completed','Cancelled') THEN 1 ELSE 0 END) dueToday,
            SUM(CASE WHEN t.DueDate<CAST(SYSUTCDATETIME() AS date) AND t.Status NOT IN('Completed','Cancelled') THEN 1 ELSE 0 END) overdue,COUNT(*) total,SUM(CASE WHEN t.Status='Completed' THEN 1 ELSE 0 END) done
            FROM dbo.PrjTasks t JOIN dbo.PrjProjects p ON p.Id=t.ProjectId WHERE t.Company=@Company AND t.Active=1 AND p.ArchivedAt IS NULL AND {Visible}", prm);
        var pendingTs = db.ExecuteScalar<int>($"SELECT COUNT(*) FROM dbo.PrjTimesheets ts JOIN dbo.PrjProjects p ON p.Id=ts.ProjectId WHERE ts.Company=@Company AND ts.Active=1 AND ts.Status='Submitted' AND {Visible}", prm);
        var pendingAp = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.WfApprovals WHERE Company=@Company AND Module='Project' AND Status='Pending'", prm);
        var actualCost = db.ExecuteScalar<decimal>($@"SELECT ISNULL(SUM(x.c),0) FROM (SELECT ISNULL((SELECT SUM(b.Amount) FROM dbo.PrjBudgetEntries b WHERE b.ProjectId=p.Id AND b.Active=1 AND b.Kind='Cost'),0)
            +ISNULL((SELECT SUM(ts.Hours*m.CostRate) FROM dbo.PrjTimesheets ts JOIN dbo.PrjMembers m ON m.ProjectId=ts.ProjectId AND m.Username=ts.Username WHERE ts.ProjectId=p.Id AND ts.Status='Approved' AND ts.Active=1),0) c
            FROM dbo.PrjProjects p WHERE p.Company=@Company AND p.ArchivedAt IS NULL AND p.Status<>'Cancelled' AND {Visible}) x", prm);
        var hrs = db.QuerySingle($@"SELECT ISNULL(SUM(ts.Hours),0) logged FROM dbo.PrjTimesheets ts JOIN dbo.PrjProjects p ON p.Id=ts.ProjectId WHERE ts.Company=@Company AND ts.Active=1 AND ts.Status IN('Submitted','Approved') AND ts.WorkDate>=DATEADD(day,-29,CAST(SYSUTCDATETIME() AS date)) AND {Visible}", prm);
        var planned = db.ExecuteScalar<decimal>($@"SELECT ISNULL(SUM(r.AllocationPct/100.0*40.0*(CAST(DATEDIFF(day,CASE WHEN r.StartDate>DATEADD(day,-29,CAST(SYSUTCDATETIME() AS date)) THEN r.StartDate ELSE DATEADD(day,-29,CAST(SYSUTCDATETIME() AS date)) END,
              CASE WHEN r.EndDate<CAST(SYSUTCDATETIME() AS date) THEN r.EndDate ELSE CAST(SYSUTCDATETIME() AS date) END)+1 AS float)/7.0)),0) FROM dbo.PrjResources r JOIN dbo.PrjProjects p ON p.Id=r.ProjectId
            WHERE r.Company=@Company AND r.Active=1 AND r.StartDate<=CAST(SYSUTCDATETIME() AS date) AND r.EndDate>=DATEADD(day,-29,CAST(SYSUTCDATETIME() AS date)) AND {Visible}", prm);
        var logged = (decimal)hrs.logged;

        var status = db.Query($"SELECT p.Status name,COUNT(*) value FROM dbo.PrjProjects p WHERE p.Company=@Company AND p.ArchivedAt IS NULL AND {Visible} GROUP BY p.Status ORDER BY COUNT(*) DESC", prm);
        var monthly = db.Query($@"SELECT FORMAT(m.d,'MMM yy') month,ISNULL((SELECT COUNT(*) FROM dbo.PrjTasks t JOIN dbo.PrjProjects p ON p.Id=t.ProjectId WHERE t.Company=@Company AND t.Active=1 AND t.CompletedAt>=m.d AND t.CompletedAt<DATEADD(month,1,m.d) AND {Visible}),0) tasksCompleted,
              ISNULL((SELECT COUNT(*) FROM dbo.PrjProjects p WHERE p.Company=@Company AND p.ActualEnd>=m.d AND p.ActualEnd<DATEADD(month,1,m.d) AND p.Status IN('Completed','Closed') AND {Visible}),0) projectsCompleted
            FROM (SELECT DATEADD(month,-n,DATEFROMPARTS(YEAR(SYSUTCDATETIME()),MONTH(SYSUTCDATETIME()),1)) d FROM (VALUES(0),(1),(2),(3),(4),(5)) v(n)) m ORDER BY m.d", prm);
        var trend = db.Query($@"SELECT FORMAT(w.d,'dd MMM') week,ISNULL((SELECT COUNT(*) FROM dbo.PrjTasks t JOIN dbo.PrjProjects p ON p.Id=t.ProjectId WHERE t.Company=@Company AND t.Active=1 AND t.CompletedAt>=w.d AND t.CompletedAt<DATEADD(day,7,w.d) AND {Visible}),0) completed,
              ISNULL((SELECT COUNT(*) FROM dbo.PrjTasks t JOIN dbo.PrjProjects p ON p.Id=t.ProjectId WHERE t.Company=@Company AND t.Active=1 AND t.CreatedAt>=w.d AND t.CreatedAt<DATEADD(day,7,w.d) AND {Visible}),0) created
            FROM (SELECT DATEADD(day,-7*n,DATEADD(day,-(DATEDIFF(day,'19000101',CAST(SYSUTCDATETIME() AS date))%7),CAST(SYSUTCDATETIME() AS date))) d FROM (VALUES(0),(1),(2),(3),(4),(5),(6),(7)) v(n)) w ORDER BY w.d", prm);
        var workload = db.Query($@"SELECT TOP(10) x.username,ISNULL(u.DisplayName,x.username) displayName,x.allocation,x.openTasks FROM (
              SELECT r.Username username,SUM(r.AllocationPct) allocation,(SELECT COUNT(*) FROM dbo.PrjTasks t WHERE t.Company=@Company AND t.Active=1 AND t.AssigneeUser=r.Username AND t.Status NOT IN('Completed','Cancelled')) openTasks
              FROM dbo.PrjResources r JOIN dbo.PrjProjects p ON p.Id=r.ProjectId WHERE r.Company=@Company AND r.Active=1 AND r.StartDate<=CAST(SYSUTCDATETIME() AS date) AND r.EndDate>=CAST(SYSUTCDATETIME() AS date) AND {Visible} GROUP BY r.Username) x
            LEFT JOIN dbo.Users u ON u.Username=x.username ORDER BY x.allocation DESC", prm);
        var budget = db.Query($@"SELECT TOP(8) p.Code code,p.Name name,p.ApprovedBudget approved,
              ISNULL((SELECT SUM(b.Amount) FROM dbo.PrjBudgetEntries b WHERE b.ProjectId=p.Id AND b.Active=1 AND b.Kind='Cost'),0)+ISNULL((SELECT SUM(ts.Hours*m.CostRate) FROM dbo.PrjTimesheets ts JOIN dbo.PrjMembers m ON m.ProjectId=ts.ProjectId AND m.Username=ts.Username WHERE ts.ProjectId=p.Id AND ts.Status='Approved' AND ts.Active=1),0) actual
            FROM dbo.PrjProjects p WHERE p.Company=@Company AND p.ArchivedAt IS NULL AND p.Status NOT IN('Cancelled') AND p.ApprovedBudget>0 AND {Visible} ORDER BY p.ApprovedBudget DESC", prm);
        var delayedList = db.Query($@"SELECT TOP(8) p.Id id,p.ProjectNo projectNo,p.Name name,p.PlannedEnd plannedEnd,DATEDIFF(day,p.PlannedEnd,CAST(SYSUTCDATETIME() AS date)) daysLate,p.ManagerUser managerUser FROM dbo.PrjProjects p
            WHERE p.Company=@Company AND p.ArchivedAt IS NULL AND p.Status NOT IN('Completed','Closed','Cancelled') AND p.PlannedEnd<CAST(SYSUTCDATETIME() AS date) AND {Visible} ORDER BY p.PlannedEnd", prm);
        var dueSoon = db.Query($@"SELECT TOP(8) t.Id id,t.TaskNo taskNo,t.Title title,t.DueDate dueDate,t.Status status,t.Priority priority,p.Code projectCode FROM dbo.PrjTasks t JOIN dbo.PrjProjects p ON p.Id=t.ProjectId
            WHERE t.Company=@Company AND t.Active=1 AND p.ArchivedAt IS NULL AND t.Status NOT IN('Completed','Cancelled') AND t.DueDate<=DATEADD(day,3,CAST(SYSUTCDATETIME() AS date)) AND (t.AssigneeUser=@Me OR @all=1) AND {Visible} ORDER BY t.DueDate", prm);
        return Ok_(new
        {
            kpis = new { totalProjects = (int)k.total, activeProjects = (int)(k.active ?? 0), completedProjects = (int)(k.completed ?? 0), onHoldProjects = (int)(k.onHold ?? 0), delayedProjects = (int)(k.delayed ?? 0), atRiskProjects = (int)(k.atRisk ?? 0),
                tasksDueToday = (int)(tasks.dueToday ?? 0), overdueTasks = (int)(tasks.overdue ?? 0), totalTasks = (int)tasks.total, completedTasks = (int)(tasks.done ?? 0), pendingApprovals = pendingTs + pendingAp, pendingTimesheets = pendingTs,
                loggedHours30d = logged, plannedHours30d = Math.Round(planned, 1), utilizationPct = planned > 0 ? Math.Round(logged / planned * 100, 1) : (decimal?)null, approvedBudget = (decimal)k.approvedBudget, actualCost },
            charts = new { statusDistribution = status, monthlyProgress = monthly, taskCompletionTrend = trend, resourceWorkload = workload, budgetUtilization = budget, delayedProjects = delayedList },
            dueSoon
        });
    }

    // ================= gantt and calendar =================
    [HttpGet("gantt")]
    public async Task<IActionResult> Gantt([FromQuery] int projectId)
    {
        try
        {
            using var db = Open(); var a = await Project(db, projectId, false);
            var tasks = db.Query($@"SELECT t.Id id,t.TaskNo taskNo,t.Title title,t.ParentId parentId,t.StartDate startDate,t.DueDate dueDate,t.Progress progress,t.Status status,t.Priority priority,t.AssigneeUser assigneeUser,t.MilestoneId milestoneId,t.Version version,
                    t.EstimatedHours estimatedHours,t.SortOrder sortOrder,CAST(CASE WHEN t.DueDate<CAST(SYSUTCDATETIME() AS date) AND t.Status NOT IN('Completed','Cancelled') THEN 1 ELSE 0 END AS bit) overdue,
                    ISNULL((SELECT STRING_AGG(x.Username,',') FROM dbo.PrjTaskAssignees x WHERE x.TaskId=t.Id),t.AssigneeUser) assignees
                FROM dbo.PrjTasks t WHERE t.ProjectId=@projectId AND t.Active=1 AND t.Status<>'Cancelled' ORDER BY ISNULL(t.StartDate,t.DueDate),t.SortOrder,t.Id", new { projectId }).ToList();
            var deps = db.Query("SELECT d.TaskId taskId,d.DependsOnId dependsOnId,d.LagDays lagDays FROM dbo.PrjTaskDependencies d JOIN dbo.PrjTasks t ON t.Id=d.TaskId WHERE t.ProjectId=@projectId AND t.Active=1", new { projectId }).ToList();
            var milestones = db.Query("SELECT Id id,MilestoneNo milestoneNo,Name name,PlannedDate plannedDate,ActualDate actualDate,Status status,IsCritical isCritical FROM dbo.PrjMilestones WHERE ProjectId=@projectId AND Active=1 ORDER BY PlannedDate", new { projectId });
            // critical = finishes last, or feeds a critical task with no slack (the successor starts within a day of the predecessor's finish plus lag)
            var byId = tasks.ToDictionary(t => (int)t.id);
            var dated = tasks.Where(t => t.dueDate != null).ToList();
            var critical = new HashSet<int>();
            if (dated.Count > 0)
            {
                var last = dated.Max(t => (DateTime)t.dueDate);
                foreach (var t in dated.Where(t => (DateTime)t.dueDate == last)) critical.Add((int)t.id);
                for (var changed = true; changed;)
                {
                    changed = false;
                    foreach (var d in deps)
                    {
                        if (!critical.Contains((int)d.taskId)) continue;
                        dynamic? succ = byId.GetValueOrDefault((int)d.taskId), pred = byId.GetValueOrDefault((int)d.dependsOnId);
                        if (succ == null || pred == null || succ.startDate == null || pred.dueDate == null) continue;
                        var gap = ((DateTime)succ.startDate - ((DateTime)pred.dueDate).AddDays((int)d.lagDays)).TotalDays;
                        if (gap <= 1 && critical.Add((int)d.dependsOnId)) changed = true;
                    }
                }
            }
            var withFlags = tasks.Select(t => new { t.id, t.taskNo, t.title, t.parentId, t.startDate, t.dueDate, t.progress, t.status, t.priority, t.assigneeUser, t.assignees, t.milestoneId, t.version, t.estimatedHours, t.overdue, critical = critical.Contains((int)t.id) && (string)t.status != "Completed" });
            return Ok_(new { project = new { id = (int)a.Project.Id, name = (string)a.Project.Name, startDate = (DateTime?)a.Project.StartDate, plannedEnd = (DateTime?)a.Project.PlannedEnd, status = (string)a.Project.Status }, tasks = withFlags, dependencies = deps, milestones, canWrite = a.CanWrite && a.Project.ArchivedAt == null });
        }
        catch (WfRule ex) { return Fail(ex.Message, ex.Status); }
    }

    [HttpGet("calendar")]
    public async Task<IActionResult> CalendarData([FromQuery] DateTime from, [FromQuery] DateTime to, [FromQuery] int? projectId, [FromQuery] bool mine = false)
    {
        Check(to >= from && (to - from).TotalDays <= 100, "Choose a period of up to 100 days.");
        var all = await SeesAll();
        using var db = Open();
        var prm = new { Company, Me, all = all ? 1 : 0, from = from.Date, to = to.Date, projectId, mine = mine ? 1 : 0 };
        var tasks = db.Query($@"SELECT t.Id id,t.TaskNo taskNo,t.Title title,t.StartDate startDate,t.DueDate dueDate,t.Status status,t.Priority priority,t.AssigneeUser assigneeUser,t.ProjectId projectId,p.Code projectCode,t.Version version,
                CAST(CASE WHEN t.DueDate<CAST(SYSUTCDATETIME() AS date) AND t.Status NOT IN('Completed','Cancelled') THEN 1 ELSE 0 END AS bit) overdue
            FROM dbo.PrjTasks t JOIN dbo.PrjProjects p ON p.Id=t.ProjectId WHERE t.Company=@Company AND t.Active=1 AND p.ArchivedAt IS NULL AND {Visible} AND (@projectId IS NULL OR t.ProjectId=@projectId)
              AND (@mine=0 OR t.AssigneeUser=@Me OR EXISTS(SELECT 1 FROM dbo.PrjTaskAssignees a WHERE a.TaskId=t.Id AND a.Username=@Me))
              AND ((t.DueDate BETWEEN @from AND @to) OR (t.StartDate BETWEEN @from AND @to) OR (t.StartDate<=@from AND t.DueDate>=@to))", prm);
        var milestones = db.Query($"SELECT m.Id id,m.Name name,m.PlannedDate plannedDate,m.Status status,m.IsCritical isCritical,m.ProjectId projectId,p.Code projectCode FROM dbo.PrjMilestones m JOIN dbo.PrjProjects p ON p.Id=m.ProjectId WHERE m.Company=@Company AND m.Active=1 AND {Visible} AND (@projectId IS NULL OR m.ProjectId=@projectId) AND m.PlannedDate BETWEEN @from AND @to", prm);
        return Ok_(new { tasks, milestones });
    }

    // ================= reports =================
    static readonly string[] ReportKinds = ["projects", "tasks-overdue", "hours-by-project", "hours-by-employee", "budget", "milestones", "task-status"];
    [HttpGet("reports/{kind}"), RequirePermission("AdvProject.Export")]
    public async Task<IActionResult> Report(string kind, [FromQuery] DateTime? from, [FromQuery] DateTime? to, [FromQuery] int? projectId, [FromQuery] bool export = false)
    {
        Check(ReportKinds.Contains(kind), "Unknown report.", 404);
        var all = await SeesAll();
        using var db = Open();
        var prm = new { Company, Me, all = all ? 1 : 0, from = from?.Date ?? DateTime.UtcNow.Date.AddMonths(-1), to = to?.Date ?? DateTime.UtcNow.Date, projectId };
        string title; string[] cols; string sql;
        switch (kind)
        {
            case "projects": title = "Project summary"; cols = ["Project", "Name", "Customer", "Manager", "Status", "Priority", "Planned end", "Progress %", "Approved budget", "Actual cost"];
                sql = $"SELECT p.ProjectNo [Project],p.Name [Name],p.CustomerName [Customer],p.ManagerUser [Manager],p.Status [Status],p.Priority [Priority],p.PlannedEnd [Planned end],CAST(ROUND(q.progress,0) AS int) [Progress %],p.ApprovedBudget [Approved budget],q.actualCost [Actual cost] FROM dbo.PrjProjects p CROSS APPLY (SELECT 1 one{ProjectStats}) q WHERE p.Company=@Company AND p.ArchivedAt IS NULL AND {Visible} AND (@projectId IS NULL OR p.Id=@projectId) ORDER BY p.Id DESC"; break;
            case "tasks-overdue": title = "Overdue tasks"; cols = ["Task", "Project", "Title", "Assigned to", "Due", "Days late", "Priority", "Status"];
                sql = $"SELECT t.TaskNo [Task],p.Code [Project],t.Title [Title],t.AssigneeUser [Assigned to],t.DueDate [Due],DATEDIFF(day,t.DueDate,CAST(SYSUTCDATETIME() AS date)) [Days late],t.Priority [Priority],t.Status [Status] FROM dbo.PrjTasks t JOIN dbo.PrjProjects p ON p.Id=t.ProjectId WHERE t.Company=@Company AND t.Active=1 AND p.ArchivedAt IS NULL AND {Visible} AND t.DueDate<CAST(SYSUTCDATETIME() AS date) AND t.Status NOT IN('Completed','Cancelled') AND (@projectId IS NULL OR t.ProjectId=@projectId) ORDER BY t.DueDate"; break;
            case "hours-by-project": title = "Hours by project"; cols = ["Project", "Name", "Entries", "Total hours", "Billable hours", "Non-billable hours", "Approved hours"];
                sql = $"SELECT p.Code [Project],p.Name [Name],COUNT(*) [Entries],SUM(ts.Hours) [Total hours],SUM(ts.BillableHours) [Billable hours],SUM(ts.Hours-ts.BillableHours) [Non-billable hours],SUM(CASE WHEN ts.Status='Approved' THEN ts.Hours ELSE 0 END) [Approved hours] FROM dbo.PrjTimesheets ts JOIN dbo.PrjProjects p ON p.Id=ts.ProjectId WHERE ts.Company=@Company AND ts.Active=1 AND ts.Status IN('Submitted','Approved') AND {Visible} AND ts.WorkDate BETWEEN @from AND @to AND (@projectId IS NULL OR ts.ProjectId=@projectId) GROUP BY p.Code,p.Name ORDER BY SUM(ts.Hours) DESC"; break;
            case "hours-by-employee": title = "Hours by employee"; cols = ["Employee", "Name", "Entries", "Total hours", "Billable hours", "Approved hours"];
                sql = $"SELECT ts.Username [Employee],ISNULL(u.DisplayName,ts.Username) [Name],COUNT(*) [Entries],SUM(ts.Hours) [Total hours],SUM(ts.BillableHours) [Billable hours],SUM(CASE WHEN ts.Status='Approved' THEN ts.Hours ELSE 0 END) [Approved hours] FROM dbo.PrjTimesheets ts JOIN dbo.PrjProjects p ON p.Id=ts.ProjectId LEFT JOIN dbo.Users u ON u.Username=ts.Username WHERE ts.Company=@Company AND ts.Active=1 AND ts.Status IN('Submitted','Approved') AND {Visible} AND ts.WorkDate BETWEEN @from AND @to AND (@projectId IS NULL OR ts.ProjectId=@projectId) GROUP BY ts.Username,u.DisplayName ORDER BY SUM(ts.Hours) DESC"; break;
            case "milestones": title = "Milestones"; cols = ["Milestone", "Project", "Name", "Planned", "Actual", "Status", "Owner", "Completion %"];
                sql = $"SELECT m.MilestoneNo [Milestone],p.Code [Project],m.Name [Name],m.PlannedDate [Planned],m.ActualDate [Actual],m.Status [Status],m.OwnerUser [Owner],CAST(ISNULL((SELECT AVG(CAST(CASE WHEN t.Status='Completed' THEN 100 ELSE t.Progress END AS float)) FROM dbo.PrjTasks t WHERE t.MilestoneId=m.Id AND t.Active=1 AND t.Status<>'Cancelled'),0) AS int) [Completion %] FROM dbo.PrjMilestones m JOIN dbo.PrjProjects p ON p.Id=m.ProjectId WHERE m.Company=@Company AND m.Active=1 AND {Visible} AND (@projectId IS NULL OR m.ProjectId=@projectId) ORDER BY m.PlannedDate"; break;
            case "task-status": title = "Tasks by status"; cols = ["Project", "Status", "Tasks", "Estimated hours"];
                sql = $"SELECT p.Code [Project],t.Status [Status],COUNT(*) [Tasks],SUM(t.EstimatedHours) [Estimated hours] FROM dbo.PrjTasks t JOIN dbo.PrjProjects p ON p.Id=t.ProjectId WHERE t.Company=@Company AND t.Active=1 AND p.ArchivedAt IS NULL AND {Visible} AND (@projectId IS NULL OR t.ProjectId=@projectId) GROUP BY p.Code,t.Status ORDER BY p.Code,t.Status"; break;
            default: title = "Budget"; cols = ["Project", "Name", "Currency", "Estimated", "Approved", "Actual cost", "Remaining", "Used %"];
                sql = $"SELECT p.Code [Project],p.Name [Name],p.Currency [Currency],p.EstimatedBudget [Estimated],p.ApprovedBudget [Approved],q.actualCost [Actual cost],p.ApprovedBudget-q.actualCost [Remaining],CASE WHEN p.ApprovedBudget>0 THEN CAST(ROUND(q.actualCost*100.0/p.ApprovedBudget,1) AS decimal(9,1)) END [Used %] FROM dbo.PrjProjects p CROSS APPLY (SELECT 1 one{ProjectStats}) q WHERE p.Company=@Company AND p.ArchivedAt IS NULL AND {Visible} AND (@projectId IS NULL OR p.Id=@projectId) ORDER BY p.Id DESC"; break;
        }
        var rows = db.Query(sql, prm).Cast<IDictionary<string, object>>().ToList();
        if (export)
        {
            Check(await Can("Export"), "You do not have permission to export.", 403);
            return Csv($"{kind}.csv", cols, rows.Select(r => cols.Select(c => r.TryGetValue(c, out var v) ? v : null).ToArray()));
        }
        return Ok_(new { title, columns = cols, rows = rows.Select(r => cols.Select(c => r.TryGetValue(c, out var v) ? v : null).ToArray()), from = prm.from, to = prm.to });
    }

    // ================= settings, statuses, notifications, saved filters =================
    static readonly Dictionary<string, (string Default, string Help, string[]? Options)> SettingDefs = new()
    {
        ["RequireProjectApproval"] = ("false", "New projects start as Draft until an approver approves them", ["true", "false"]),
        ["RequireBudgetApproval"] = ("true", "Changing an approved budget needs approval", ["true", "false"]),
        ["RequireTaskCompletionApproval"] = ("false", "Completing a task needs its reviewer or a project lead", ["true", "false"]),
        ["RequireTimesheetApproval"] = ("true", "Timesheets must be approved before they count as cost", ["true", "false"]),
        ["ParentRollup"] = ("true", "A parent task's progress follows its subtasks", ["true", "false"]),
        ["AllocationConflict"] = ("Warn", "What to do when a person is allocated over 100%", ["Warn", "Block"]),
        ["WorkHoursPerWeek"] = ("40", "Hours in a full working week (workload and utilisation)", null),
        ["TimesheetBackdateDays"] = ("30", "How many days back people may record time without a project lead", null),
    };
    [HttpGet("settings")]
    public IActionResult Settings()
    {
        using var db = Open();
        var saved = db.Query("SELECT SettingKey k,SettingValue v FROM dbo.WfSettings WHERE Company=@Company AND Module='Project'", new { Company }).ToDictionary(x => (string)x.k, x => (string)x.v);
        var statuses = db.Query("SELECT Id id,Name name,Color color,Kind kind,SortOrder sortOrder,Active active FROM dbo.PrjStatuses WHERE Company=@Company ORDER BY SortOrder,Id", new { Company });
        return Ok_(new { settings = SettingDefs.Select(d => new { key = d.Key, value = saved.TryGetValue(d.Key, out var v) ? v : d.Value.Default, help = d.Value.Help, options = d.Value.Options }), customStatuses = statuses, standardStatuses = StandardStatuses.Select(s => new { name = s.Name, kind = s.Kind, color = s.Color }) });
    }
    public sealed record SettingInput(string Key, string Value);
    [HttpPut("settings"), RequirePermission("AdvProject.Configure")]
    public Task<IActionResult> SaveSetting(SettingInput s) => Tx((db, tx) =>
    {
        Check(SettingDefs.TryGetValue(s.Key ?? "", out var def), "Unknown setting.");
        var value = (s.Value ?? "").Trim();
        if (def.Options != null) Check(def.Options.Contains(value), "Choose one of the listed values.");
        else Check(decimal.TryParse(value, NumberStyles.Number, CultureInfo.InvariantCulture, out var n) && n is >= 1 and <= 1000, "Enter a number between 1 and 1000.");
        db.Execute(@"MERGE dbo.WfSettings AS t USING (SELECT @Company c,'Project' m,@k k) s ON t.Company=s.c AND t.Module=s.m AND t.SettingKey=s.k WHEN MATCHED THEN UPDATE SET SettingValue=@v,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME()
            WHEN NOT MATCHED THEN INSERT(Company,Module,SettingKey,SettingValue,UpdatedBy) VALUES(@Company,'Project',@k,@v,@Me);", new { Company, k = s.Key, v = value, Me }, tx);
        Log(db, tx, "Settings", 0, "SettingChanged", $"{s.Key} = {value}");
        return Task.FromResult(Ok_(new { }));
    });

    public sealed record StatusInput(string Name, string Color, string Kind, int? SortOrder);
    static readonly string[] StatusKinds = ["Open", "Active", "Review", "Blocked", "Hold", "Done", "Cancelled"];
    [HttpPost("statuses"), RequirePermission("AdvProject.Configure")]
    public Task<IActionResult> AddStatus(StatusInput s) => Tx((db, tx) =>
    {
        var name = Text(s.Name, 16, "Status name", true);
        Check(StatusKinds.Contains(s.Kind), "Choose what this status means.");
        Check(System.Text.RegularExpressions.Regex.IsMatch(s.Color ?? "", "^#[0-9a-fA-F]{6}$"), "Choose a colour.");
        Check(!StandardStatuses.Any(x => x.Name.Equals(name, StringComparison.OrdinalIgnoreCase)) && db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjStatuses WHERE Company=@Company AND Name=@name", new { Company, name }, tx) == 0, "A status with this name already exists.", 409);
        var id = db.QuerySingle<int>("INSERT dbo.PrjStatuses(Company,Name,Color,Kind,SortOrder) OUTPUT inserted.Id VALUES(@Company,@name,@c,@k,@o)", new { Company, name, c = s.Color, k = s.Kind, o = s.SortOrder ?? db.ExecuteScalar<int>("SELECT ISNULL(MAX(SortOrder),0)+1 FROM dbo.PrjStatuses WHERE Company=@Company", new { Company }, tx) }, tx);
        Log(db, tx, "Settings", id, "StatusAdded", name);
        return Task.FromResult(Ok_(new { id }));
    });
    [HttpDelete("statuses/{id:int}"), RequirePermission("AdvProject.Configure")]
    public Task<IActionResult> RemoveStatus(int id) => Tx((db, tx) =>
    {
        var s = db.QuerySingleOrDefault("SELECT Name FROM dbo.PrjStatuses WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(s != null, "Status not found.", 404);
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjTasks WHERE Company=@Company AND Status=@n", new { Company, n = (string)s!.Name }, tx) == 0, "Tasks still use this status. Move them first.", 409);
        db.Execute("UPDATE dbo.PrjStatuses SET Active=0 WHERE Id=@id", new { id }, tx);
        Log(db, tx, "Settings", id, "StatusRemoved", (string)s.Name);
        return Task.FromResult(Ok_(new { }));
    });

    [HttpGet("notifications")] public IActionResult Notifications([FromQuery] bool unread = false) => NotificationsList(unread);
    public sealed record ReadInput(long[]? Ids);
    [HttpPost("notifications/read")] public IActionResult MarkRead(ReadInput r) => NotificationsRead(r.Ids);
    [HttpGet("filters")] public IActionResult Filters([FromQuery] string page) => FiltersFor(page);
    [HttpPost("filters")] public IActionResult SaveFilterEndpoint(FilterInput f) => SaveFilter(f);
    [HttpDelete("filters/{id:int}")] public IActionResult RemoveFilter(int id) => DeleteFilter(id);
}
