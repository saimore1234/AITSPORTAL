using System.Data;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers.Workspace;

/// <summary>Tasks: board rows, subtasks, several assignees, dependencies (cycles refused), checklists, completion rules and parent progress roll-up.</summary>
public sealed partial class ProjectController
{
    public sealed record TaskInput(int Id, int Version, int ProjectId, int? BoardId, string Title, string? Description, int? ParentId, string? TaskType, string? AssigneeUser, string[]? Assignees,
        string? ReviewerUser, string? Priority, string? Status, int? GroupId, int? MilestoneId, DateTime? StartDate, DateTime? DueDate, decimal EstimatedHours, int? Progress, string? Labels, DateTime? ReminderAt, bool? RollupFromChildren);

    const string TaskColumns = @"t.Id id,t.TaskNo taskNo,t.ProjectId projectId,p.Name projectName,p.Code projectCode,t.BoardId boardId,t.Title title,t.Description description,t.ParentId parentId,t.TaskType taskType,
        t.AssigneeUser assigneeUser,t.ReviewerUser reviewerUser,t.Priority priority,t.Status status,t.GroupId groupId,g.Name groupName,t.MilestoneId milestoneId,t.StartDate startDate,t.DueDate dueDate,
        t.CompletedAt completedAt,t.EstimatedHours estimatedHours,t.Progress progress,t.Labels labels,t.ReminderAt reminderAt,t.SortOrder sortOrder,t.RollupFromChildren rollupFromChildren,t.Version version,
        t.CreatedBy createdBy,t.CreatedAt createdAt,ISNULL(t.UpdatedAt,t.CreatedAt) updatedAt,
        ISNULL((SELECT STRING_AGG(a.Username,',') FROM dbo.PrjTaskAssignees a WHERE a.TaskId=t.Id),t.AssigneeUser) assignees,
        (SELECT ISNULL(SUM(ts.Hours),0) FROM dbo.PrjTimesheets ts WHERE ts.TaskId=t.Id AND ts.Active=1 AND ts.Status IN('Submitted','Approved')) actualHours,
        (SELECT STRING_AGG(d.TaskNo,',') FROM dbo.PrjTaskDependencies x JOIN dbo.PrjTasks d ON d.Id=x.DependsOnId WHERE x.TaskId=t.Id) dependsOn,
        (SELECT COUNT(*) FROM dbo.PrjTasks c WHERE c.ParentId=t.Id AND c.Active=1) subtasks,
        (SELECT COUNT(*) FROM dbo.PrjChecklists c WHERE c.TaskId=t.Id) checklistTotal,(SELECT COUNT(*) FROM dbo.PrjChecklists c WHERE c.TaskId=t.Id AND c.Done=1) checklistDone,
        CAST(CASE WHEN t.DueDate<CAST(SYSUTCDATETIME() AS date) AND t.Status NOT IN('Completed','Cancelled') THEN 1 ELSE 0 END AS bit) overdue";
    const string TaskFrom = "FROM dbo.PrjTasks t JOIN dbo.PrjProjects p ON p.Id=t.ProjectId LEFT JOIN dbo.PrjGroups g ON g.Id=t.GroupId";

    [HttpGet("tasks")]
    public async Task<IActionResult> Tasks([FromQuery] int? projectId, [FromQuery] int? boardId, [FromQuery] string? q, [FromQuery] string? status, [FromQuery] string? assignee, [FromQuery] string? priority,
        [FromQuery] bool mine = false, [FromQuery] bool overdue = false, [FromQuery] bool dueToday = false, [FromQuery] int? parentId = null, [FromQuery] bool topLevel = false, [FromQuery] bool export = false,
        [FromQuery] string? sort = null, [FromQuery] int page = 1, [FromQuery] int? pageSize = null)
    {
        var all = await SeesAll();
        using var db = Open();
        var size = export ? 5000 : PageSize(pageSize ?? 100);
        var where = $@"t.Company=@Company AND t.Active=1 AND p.ArchivedAt IS NULL AND {Visible} AND (@projectId IS NULL OR t.ProjectId=@projectId)
            AND (@boardId IS NULL OR t.BoardId=@boardId OR (t.BoardId IS NULL AND EXISTS(SELECT 1 FROM dbo.PrjBoards b WHERE b.Id=@boardId AND b.IsDefault=1))) AND (@status IS NULL OR t.Status=@status) AND (@priority IS NULL OR t.Priority=@priority)
            AND (@assignee IS NULL OR t.AssigneeUser=@assignee OR EXISTS(SELECT 1 FROM dbo.PrjTaskAssignees a WHERE a.TaskId=t.Id AND a.Username=@assignee))
            AND (@mine=0 OR t.AssigneeUser=@Me OR t.ReviewerUser=@Me OR EXISTS(SELECT 1 FROM dbo.PrjTaskAssignees a WHERE a.TaskId=t.Id AND a.Username=@Me))
            AND (@overdue=0 OR (t.DueDate<CAST(SYSUTCDATETIME() AS date) AND t.Status NOT IN('Completed','Cancelled')))
            AND (@dueToday=0 OR (t.DueDate=CAST(SYSUTCDATETIME() AS date) AND t.Status NOT IN('Completed','Cancelled')))
            AND (@parentId IS NULL OR t.ParentId=@parentId) AND (@topLevel=0 OR t.ParentId IS NULL)
            AND (@q IS NULL OR t.Title LIKE @like OR t.TaskNo LIKE @like OR t.Labels LIKE @like OR t.Description LIKE @like)";
        var order = sort switch { "due" => "CASE WHEN t.DueDate IS NULL THEN 1 ELSE 0 END,t.DueDate", "priority" => "CASE t.Priority WHEN 'Critical' THEN 0 WHEN 'Urgent' THEN 1 WHEN 'High' THEN 2 WHEN 'Normal' THEN 3 ELSE 4 END", "title" => "t.Title", "updated" => "ISNULL(t.UpdatedAt,t.CreatedAt) DESC", _ => "g.SortOrder,t.SortOrder" };
        var prm = new { Company, Me, all = all ? 1 : 0, projectId, boardId, status = NullIfBlank(status), priority = NullIfBlank(priority), assignee = NullIfBlank(assignee), mine = mine ? 1 : 0, overdue = overdue ? 1 : 0, dueToday = dueToday ? 1 : 0,
            parentId, topLevel = topLevel ? 1 : 0, q = NullIfBlank(q), like = "%" + (q ?? "").Trim() + "%", skip = (Math.Max(page, 1) - 1) * size, size };
        var total = db.ExecuteScalar<int>($"SELECT COUNT(*) {TaskFrom} WHERE {where}", prm);
        var rows = db.Query($"SELECT {TaskColumns} {TaskFrom} WHERE {where} ORDER BY {order},t.Id OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY", prm).ToList();
        if (export)
        {
            if (!await Can("Export")) return Fail("You do not have permission to export.", 403);
            return Csv("tasks.csv", ["Task", "Project", "Title", "Status", "Priority", "Assigned to", "Start", "Due", "Progress %", "Estimated h", "Actual h", "Depends on", "Labels"],
                rows.Select(r => new object?[] { r.taskNo, r.projectCode, r.title, r.status, r.priority, r.assignees, r.startDate, r.dueDate, r.progress, r.estimatedHours, r.actualHours, r.dependsOn, r.labels }));
        }
        return Ok_(new { total, page, pageSize = size, items = rows });
    }

    [HttpGet("tasks/{id:int}")]
    public async Task<IActionResult> TaskDetail(int id)
    {
        try
        {
            using var db = Open();
            var pid = db.QuerySingleOrDefault<int?>("SELECT ProjectId FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company });
            Check(pid != null, "Task not found.", 404);
            var a = await Project(db, pid!.Value, false);
            var t = db.QuerySingle($"SELECT {TaskColumns} {TaskFrom} WHERE t.Id=@id", new { id });
            var assignees = db.Query("SELECT a.Username username,u.DisplayName displayName FROM dbo.PrjTaskAssignees a LEFT JOIN dbo.Users u ON u.Username=a.Username WHERE a.TaskId=@id", new { id });
            var deps = db.Query("SELECT d.Id id,d.TaskNo taskNo,d.Title title,d.Status status,x.LagDays lagDays FROM dbo.PrjTaskDependencies x JOIN dbo.PrjTasks d ON d.Id=x.DependsOnId WHERE x.TaskId=@id", new { id });
            var blocks = db.Query("SELECT d.Id id,d.TaskNo taskNo,d.Title title,d.Status status FROM dbo.PrjTaskDependencies x JOIN dbo.PrjTasks d ON d.Id=x.TaskId WHERE x.DependsOnId=@id AND d.Active=1", new { id });
            var check = db.Query("SELECT Id id,Text text,Done done,DoneBy doneBy,DoneAt doneAt FROM dbo.PrjChecklists WHERE TaskId=@id ORDER BY SortOrder,Id", new { id });
            var subs = db.Query($"SELECT {TaskColumns} {TaskFrom} WHERE t.ParentId=@id AND t.Active=1 ORDER BY t.SortOrder,t.Id", new { id });
            var history = db.Query("SELECT TOP(100) Action action,Detail detail,Actor actor,At at FROM dbo.WfActivity WHERE Company=@Company AND Module='Project' AND EntityType='Task' AND EntityId=@id ORDER BY Id DESC", new { Company, id });
            var approvals = db.Query("SELECT Id id,Title title,Status status,RequestedBy requestedBy,DecidedBy decidedBy,Comment comment FROM dbo.WfApprovals WHERE Company=@Company AND Module='Project' AND EntityType='Task' AND EntityId=@id ORDER BY Id DESC", new { Company, id });
            return Ok_(new { task = t, assignees, dependsOn = deps, blocks, checklist = check, subtasks = subs, history, approvals, canWrite = await TaskWritable(db, a, (string?)t.assigneeUser, id) });
        }
        catch (WfRule ex) { return Fail(ex.Message, ex.Status); }
    }

    async Task<bool> TaskWritable(IDbConnection db, Access a, string? assignee, int taskId, IDbTransaction? tx = null)
    {
        if (a.CanWrite) return true;
        if (!await Can("Edit")) return false;
        if (a.Role is "Viewer") return false;
        return assignee == Me || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjTaskAssignees WHERE TaskId=@taskId AND Username=@Me", new { taskId, Me }, tx) > 0;
    }

    void ValidateTask(IDbConnection db, IDbTransaction tx, TaskInput i, int projectId, int? selfId)
    {
        Text(i.Title, 250, "Task name", true); Text(i.Description, 4000, "Description"); Text(i.Labels, 200, "Labels");
        Check(i.Priority == null || Priorities.Contains(i.Priority), "Choose a priority.");
        Check(i.Status == null || StatusKnown(db, tx, i.Status), "Choose a task status.");
        Check(i.DueDate == null || i.StartDate == null || i.DueDate >= i.StartDate, "The due date cannot be before the start date.");
        Check(i.EstimatedHours >= 0 && i.EstimatedHours <= 100000, "Estimated hours must be between 0 and 100000.");
        Check(i.Progress == null || i.Progress is >= 0 and <= 100, "Progress must be between 0 and 100.");
        if (i.GroupId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjGroups WHERE Id=@g AND ProjectId=@projectId AND Active=1", new { g = i.GroupId, projectId }, tx) == 1, "The group does not belong to this project.");
        if (i.MilestoneId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjMilestones WHERE Id=@m AND ProjectId=@projectId AND Active=1", new { m = i.MilestoneId, projectId }, tx) == 1, "The milestone does not belong to this project.");
        if (i.BoardId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjBoards WHERE Id=@b AND ProjectId=@projectId AND Active=1", new { b = i.BoardId, projectId }, tx) == 1, "The board does not belong to this project.");
        if (i.ParentId != null)
        {
            Check(i.ParentId != selfId, "A task cannot be its own parent.");
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjTasks WHERE Id=@p AND ProjectId=@projectId AND Active=1", new { p = i.ParentId, projectId }, tx) == 1, "The parent task must be in the same project.");
            if (selfId != null)   // a task cannot be moved under one of its own subtasks
                Check(db.ExecuteScalar<int>(@";WITH up AS(SELECT Id,ParentId FROM dbo.PrjTasks WHERE Id=@p UNION ALL SELECT t.Id,t.ParentId FROM dbo.PrjTasks t JOIN up ON t.Id=up.ParentId) SELECT COUNT(*) FROM up WHERE Id=@self", new { p = i.ParentId, self = selfId }, tx) == 0, "A task cannot be placed under its own subtask.");
            var depth = db.ExecuteScalar<int>(";WITH up AS(SELECT Id,ParentId,1 d FROM dbo.PrjTasks WHERE Id=@p UNION ALL SELECT t.Id,t.ParentId,d+1 FROM dbo.PrjTasks t JOIN up ON t.Id=up.ParentId) SELECT MAX(d) FROM up", new { p = i.ParentId }, tx);
            Check(depth < 4, "Subtasks can be nested at most four levels deep.");
        }
        Check(UserExists(db, tx, i.ReviewerUser), $"The reviewer '{i.ReviewerUser}' is not an active portal user.");
    }

    /// <summary>People assigned to a task must be on the project. A project lead assigning someone new adds them to the team.</summary>
    void EnsureMembers(IDbConnection db, IDbTransaction tx, int projectId, bool lead, IEnumerable<string> users)
    {
        foreach (var u in users.Where(x => !string.IsNullOrWhiteSpace(x)).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.Users WHERE Username=@u AND IsActive=1", new { u }, tx) > 0 || u == Me, $"'{u}' is not an active portal user.");
            if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjMembers WHERE ProjectId=@projectId AND Username=@u", new { projectId, u }, tx) > 0) continue;
            Check(lead, $"'{u}' is not on this project's team. Ask a project lead to add them.", 403);
            db.Execute("INSERT dbo.PrjMembers(ProjectId,Username,Role,AddedBy) VALUES(@projectId,@u,'Member',@Me)", new { projectId, u, Me }, tx);
            Log(db, tx, "Project", projectId, "MemberSet", $"{u} · Member (added with a task)", projectId);
        }
    }

    (string status, int? group) ResolveStatusGroup(IDbConnection db, IDbTransaction tx, int projectId, string? status, int? groupId, string? oldStatus, int? oldGroup)
    {
        var st = status ?? oldStatus ?? "To Do"; var gr = groupId ?? oldGroup;
        if (groupId != null && groupId != oldGroup && (status == null || status == oldStatus))
        {
            var linked = db.QuerySingleOrDefault<string>("SELECT LinkedStatus FROM dbo.PrjGroups WHERE Id=@groupId", new { groupId }, tx);
            if (linked != null) st = linked;
        }
        else if (status != null && status != oldStatus && (groupId == null || groupId == oldGroup))
        {
            var g = db.QueryFirstOrDefault<int?>("SELECT TOP(1) Id FROM dbo.PrjGroups WHERE ProjectId=@projectId AND Active=1 AND LinkedStatus=@st ORDER BY SortOrder", new { projectId, st }, tx);
            if (g != null) gr = g;
        }
        return (st, gr);
    }

    [HttpPost("tasks"), RequirePermission("AdvProject.Create")]
    public Task<IActionResult> CreateTask(TaskInput i) => Tx(async (db, tx) =>
    {
        var a = await Project(db, i.ProjectId, true, tx);
        ValidateTask(db, tx, i, i.ProjectId, null);
        var assignees = (i.Assignees ?? []).Concat(string.IsNullOrWhiteSpace(i.AssigneeUser) ? [] : [i.AssigneeUser]).Where(x => !string.IsNullOrWhiteSpace(x)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (assignees.Count > 0) Check(await Can("Assign") || (assignees.Count == 1 && assignees[0] == Me), "You do not have permission to assign tasks to others.", 403);
        EnsureMembers(db, tx, i.ProjectId, a.IsLead, assignees);
        var (status, group) = ResolveStatusGroup(db, tx, i.ProjectId, i.Status ?? "To Do", i.GroupId, null, null);
        if (group == null) group = db.QueryFirstOrDefault<int?>("SELECT TOP(1) Id FROM dbo.PrjGroups WHERE ProjectId=@p AND Active=1 AND LinkedStatus=@status ORDER BY SortOrder", new { p = i.ProjectId, status }, tx);
        var no = NextNumber(db, tx, "Task", "T-");
        var order = db.ExecuteScalar<int>("SELECT ISNULL(MAX(SortOrder),0)+1 FROM dbo.PrjTasks WHERE ProjectId=@p AND ISNULL(GroupId,0)=ISNULL(@group,0)", new { p = i.ProjectId, group }, tx);
        var kind = StatusKind(db, tx, status);
        var id = db.QuerySingle<int>(@"INSERT dbo.PrjTasks(Company,ProjectId,BoardId,TaskNo,Title,Description,ParentId,TaskType,AssigneeUser,ReviewerUser,Priority,Status,GroupId,MilestoneId,StartDate,DueDate,CompletedAt,EstimatedHours,Progress,Labels,ReminderAt,SortOrder,RollupFromChildren,CreatedBy)
            OUTPUT inserted.Id VALUES(@Company,@ProjectId,@BoardId,@no,@Title,@Description,@ParentId,@TaskType,@first,@ReviewerUser,@priority,@status,@group,@MilestoneId,@StartDate,@DueDate,@completed,@EstimatedHours,@progress,@Labels,@ReminderAt,@order,@rollup,@Me)",
            new { Company, i.ProjectId, i.BoardId, no, i.Title, i.Description, i.ParentId, i.TaskType, first = assignees.FirstOrDefault(), i.ReviewerUser, priority = i.Priority ?? "Normal", status, group, i.MilestoneId, i.StartDate, i.DueDate,
                  completed = kind == "Done" ? (DateTime?)DateTime.UtcNow : null, i.EstimatedHours, progress = kind == "Done" ? 100 : (i.Progress ?? 0), i.Labels, i.ReminderAt, order, rollup = i.RollupFromChildren ?? true, Me }, tx);
        foreach (var u in assignees) { db.Execute("INSERT dbo.PrjTaskAssignees(TaskId,Username,AddedBy) VALUES(@id,@u,@Me)", new { id, u, Me }, tx); Notify(db, tx, u, $"Task {no} assigned to you", i.Title, $"/adv-project/my-tasks?task={id}"); }
        if (i.ParentId != null) Rollup(db, tx, i.ParentId.Value);
        Log(db, tx, "Task", id, "Created", $"{no} {i.Title}", i.ProjectId);
        return Ok_(new { id, taskNo = no });
    });

    [HttpPut("tasks/{id:int}"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> UpdateTask(int id, TaskInput i) => Tx(async (db, tx) =>
    {
        var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(t != null, "Task not found.", 404);
        int pid = t!.ProjectId;
        var a = await Project(db, pid, false, tx);
        if (a.Project.ArchivedAt != null || (string)a.Project.Status is "Closed" or "Cancelled") throw new WfRule("This project is no longer open for changes.", 409);
        Check(await TaskWritable(db, a, (string?)t.AssigneeUser, id, tx), "You do not have permission to change this task.", 403);
        Check((int)t.Version == i.Version, "This task was changed by someone else. Reload it and try again.", 409);
        ValidateTask(db, tx, i with { ProjectId = pid }, pid, id);
        var oldStatus = (string)t.Status;
        var assignees = (i.Assignees ?? []).Where(x => !string.IsNullOrWhiteSpace(x)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (i.Assignees == null && !string.IsNullOrWhiteSpace(i.AssigneeUser)) assignees = [i.AssigneeUser];
        var currentAssignees = db.Query<string>("SELECT Username FROM dbo.PrjTaskAssignees WHERE TaskId=@id", new { id }, tx).ToList();
        bool assigneesChanged = (i.Assignees != null || i.AssigneeUser != null) && !assignees.OrderBy(x => x).SequenceEqual(currentAssignees.OrderBy(x => x), StringComparer.OrdinalIgnoreCase);
        if (assigneesChanged) { Check(await Can("Assign"), "You do not have permission to assign tasks.", 403); EnsureMembers(db, tx, pid, a.IsLead, assignees); }
        var (status, group) = ResolveStatusGroup(db, tx, pid, i.Status, i.GroupId, oldStatus, (int?)t.GroupId);
        var message = await ApplyStatusRules(db, tx, a, id, (string)t.TaskNo, (string)t.Title, oldStatus, status, (string?)t.ReviewerUser ?? i.ReviewerUser);
        if (message.Status != null) { status = message.Status; group = db.QueryFirstOrDefault<int?>("SELECT TOP(1) Id FROM dbo.PrjGroups WHERE ProjectId=@pid AND Active=1 AND LinkedStatus=@status ORDER BY SortOrder", new { pid, status }, tx) ?? group; }
        var kind = StatusKind(db, tx, status);
        int progress = kind == "Done" ? 100 : (i.Progress ?? (int)t.Progress);
        if (kind != "Done" && oldStatus == "Completed" && i.Progress == null) progress = Math.Min(progress, 99);
        DateTime? completed = kind == "Done" ? ((DateTime?)t.CompletedAt ?? DateTime.UtcNow) : null;
        db.Execute(@"UPDATE dbo.PrjTasks SET BoardId=@BoardId,Title=@Title,Description=@Description,ParentId=@ParentId,TaskType=@TaskType,AssigneeUser=@first,ReviewerUser=@ReviewerUser,Priority=@priority,Status=@status,GroupId=@group,MilestoneId=@MilestoneId,
                StartDate=@StartDate,DueDate=@DueDate,CompletedAt=@completed,EstimatedHours=@EstimatedHours,Progress=@progress,Labels=@Labels,ReminderAt=@ReminderAt,RollupFromChildren=ISNULL(@rollup,RollupFromChildren),Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id",
            new { id, i.BoardId, i.Title, i.Description, i.ParentId, i.TaskType, first = assigneesChanged ? assignees.FirstOrDefault() : (string?)t.AssigneeUser, i.ReviewerUser, priority = i.Priority ?? (string)t.Priority, status, group, i.MilestoneId, i.StartDate, i.DueDate,
                  completed, i.EstimatedHours, progress, i.Labels, i.ReminderAt, rollup = i.RollupFromChildren, Me }, tx);
        if (assigneesChanged)
        {
            db.Execute("DELETE FROM dbo.PrjTaskAssignees WHERE TaskId=@id", new { id }, tx);
            foreach (var u in assignees) db.Execute("INSERT dbo.PrjTaskAssignees(TaskId,Username,AddedBy) VALUES(@id,@u,@Me)", new { id, u, Me }, tx);
            foreach (var u in assignees.Except(currentAssignees, StringComparer.OrdinalIgnoreCase)) Notify(db, tx, u, $"Task {(string)t.TaskNo} assigned to you", i.Title, $"/adv-project/my-tasks?task={id}");
            Log(db, tx, "Task", id, "Assigned", string.Join(", ", assignees), pid);
        }
        if (oldStatus != status) { Log(db, tx, "Task", id, "StatusChanged", $"{oldStatus} → {status}", pid); }
        else Log(db, tx, "Task", id, "Updated", i.Title, pid);
        if ((int?)t.ParentId != null) Rollup(db, tx, (int)t.ParentId);
        if (i.ParentId != null && i.ParentId != (int?)t.ParentId) Rollup(db, tx, i.ParentId.Value);
        if (message.Pending) Notify(db, tx, (string?)t.ReviewerUser ?? (string)a.Project.ManagerUser, $"{(string)t.TaskNo} needs your approval", i.Title, "/adv-project/my-tasks");
        return Ok_(new { status, pendingApproval = message.Pending, version = i.Version + 1 });
    });

    sealed record StatusOutcome(string? Status, bool Pending);
    /// <summary>The rules that apply when a task changes status: predecessors and subtasks must be done before it is, completion may need a reviewer, reopening needs a lead.</summary>
    async Task<StatusOutcome> ApplyStatusRules(IDbConnection db, IDbTransaction tx, Access a, int taskId, string taskNo, string title, string oldStatus, string status, string? reviewer)
    {
        if (oldStatus == status) return new StatusOutcome(null, false);
        var oldKind = StatusKind(db, tx, oldStatus); var newKind = StatusKind(db, tx, status);
        if (oldKind == "Done" && newKind != "Done") Check(a.IsLead || await Can("Approve") || reviewer == Me, "Only a project lead or the reviewer can reopen a completed task.", 403);
        if (newKind == "Done")
        {
            var blockedBy = db.Query<string>("SELECT d.TaskNo FROM dbo.PrjTaskDependencies x JOIN dbo.PrjTasks d ON d.Id=x.DependsOnId WHERE x.TaskId=@taskId AND d.Active=1 AND d.Status NOT IN('Completed','Cancelled')", new { taskId }, tx).ToList();
            Check(blockedBy.Count == 0, $"{taskNo} cannot be completed while {string.Join(", ", blockedBy)} {(blockedBy.Count == 1 ? "is" : "are")} unfinished.", 409);
            var openChildren = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjTasks WHERE ParentId=@taskId AND Active=1 AND Status NOT IN('Completed','Cancelled')", new { taskId }, tx);
            Check(openChildren == 0, $"{openChildren} subtask(s) are still open.", 409);
            if (Setting(db, "RequireTaskCompletionApproval", "false", tx) == "true" && !(a.IsLead || await Can("Approve") || reviewer == Me))
            {
                RequestApproval(db, tx, "Task", taskId, $"Approve completion of {taskNo} · {title}", $"Completion requested by {Me}");
                return new StatusOutcome("Pending Review", true);
            }
        }
        return new StatusOutcome(null, false);
    }

    /// <summary>A parent task's progress is the average of its subtasks (completed = 100, cancelled ignored) while roll-up is on for it and in the company settings.</summary>
    void Rollup(IDbConnection db, IDbTransaction tx, int parentId)
    {
        if (Setting(db, "ParentRollup", "true", tx) != "true") return;
        var p = db.QuerySingleOrDefault("SELECT ParentId,RollupFromChildren,Status FROM dbo.PrjTasks WHERE Id=@parentId AND Active=1", new { parentId }, tx);
        if (p == null || !(bool)p.RollupFromChildren) return;
        var avg = db.QuerySingleOrDefault<double?>("SELECT AVG(CAST(CASE WHEN Status='Completed' THEN 100 ELSE Progress END AS float)) FROM dbo.PrjTasks WHERE ParentId=@parentId AND Active=1 AND Status<>'Cancelled'", new { parentId }, tx);
        if (avg != null && (string)p.Status != "Completed") db.Execute("UPDATE dbo.PrjTasks SET Progress=@v,UpdatedAt=SYSUTCDATETIME() WHERE Id=@parentId", new { v = (int)Math.Round(avg.Value), parentId }, tx);
        if ((int?)p.ParentId != null) Rollup(db, tx, (int)p.ParentId);
    }

    public sealed record MoveInput(int? GroupId, string? Status, int? Index, int Version);
    /// <summary>Drag and drop on the board: moves the card to a lane (keeping the linked status in step) and to a position inside it.</summary>
    [HttpPost("tasks/{id:int}/move"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> Move(int id, MoveInput m) => Tx(async (db, tx) =>
    {
        var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(t != null, "Task not found.", 404);
        int pid = t!.ProjectId; var a = await Project(db, pid, false, tx);
        if (a.Project.ArchivedAt != null || (string)a.Project.Status is "Closed" or "Cancelled") throw new WfRule("This project is no longer open for changes.", 409);
        Check(await TaskWritable(db, a, (string?)t.AssigneeUser, id, tx), "You do not have permission to change this task.", 403);
        Check((int)t.Version == m.Version, "This task was changed by someone else. Reload the board.", 409);
        var oldStatus = (string)t.Status;
        if (m.GroupId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjGroups WHERE Id=@g AND ProjectId=@pid AND Active=1", new { g = m.GroupId, pid }, tx) == 1, "The group does not belong to this project.");
        if (m.Status != null) Check(StatusKnown(db, tx, m.Status), "Choose a task status.");
        var (status, group) = ResolveStatusGroup(db, tx, pid, m.Status, m.GroupId, oldStatus, (int?)t.GroupId);
        var outcome = await ApplyStatusRules(db, tx, a, id, (string)t.TaskNo, (string)t.Title, oldStatus, status, (string?)t.ReviewerUser);
        if (outcome.Status != null) { status = outcome.Status; group = db.QueryFirstOrDefault<int?>("SELECT TOP(1) Id FROM dbo.PrjGroups WHERE ProjectId=@pid AND Active=1 AND LinkedStatus=@status ORDER BY SortOrder", new { pid, status }, tx) ?? group; }
        var kind = StatusKind(db, tx, status);
        db.Execute("UPDATE dbo.PrjTasks SET Status=@status,GroupId=@group,CompletedAt=@completed,Progress=CASE WHEN @done=1 THEN 100 WHEN Status='Completed' THEN 99 ELSE Progress END,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id",
            new { id, status, group, completed = kind == "Done" ? (DateTime?)DateTime.UtcNow : null, done = kind == "Done" ? 1 : 0, Me }, tx);
        // renumber the target lane so the card sits at the chosen position
        var lane = db.Query<int>("SELECT Id FROM dbo.PrjTasks WHERE ProjectId=@pid AND Active=1 AND ISNULL(GroupId,0)=ISNULL(@group,0) AND Id<>@id AND ParentId IS NULL ORDER BY SortOrder,Id", new { pid, group, id }, tx).ToList();
        lane.Insert(Math.Clamp(m.Index ?? lane.Count, 0, lane.Count), id);
        for (var n = 0; n < lane.Count; n++) db.Execute("UPDATE dbo.PrjTasks SET SortOrder=@n WHERE Id=@t", new { n, t = lane[n] }, tx);
        if (oldStatus != status) Log(db, tx, "Task", id, "StatusChanged", $"{oldStatus} → {status}", pid); else Log(db, tx, "Task", id, "Moved", null, pid);
        if ((int?)t.ParentId != null) Rollup(db, tx, (int)t.ParentId);
        if (outcome.Pending) Notify(db, tx, (string?)t.ReviewerUser ?? (string)a.Project.ManagerUser, $"{(string)t.TaskNo} needs your approval", (string)t.Title, "/adv-project/my-tasks");
        return Ok_(new { status, pendingApproval = outcome.Pending, version = (int)t.Version + 1 });
    });

    public sealed record DatesInput(DateTime? StartDate, DateTime? DueDate, int Version);
    /// <summary>The Gantt chart and calendar drag a task's dates. Starting before a predecessor has finished is refused.</summary>
    [HttpPut("tasks/{id:int}/dates"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> SetDates(int id, DatesInput d) => Tx(async (db, tx) =>
    {
        var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(t != null, "Task not found.", 404);
        int pid = t!.ProjectId; var a = await Project(db, pid, true, tx);
        Check(await TaskWritable(db, a, (string?)t.AssigneeUser, id, tx), "You do not have permission to change this task.", 403);
        Check((int)t.Version == d.Version, "This task was changed by someone else. Reload the chart.", 409);
        Check(d.DueDate == null || d.StartDate == null || d.DueDate >= d.StartDate, "The due date cannot be before the start date.");
        if (d.StartDate != null)
        {
            var late = db.QueryFirstOrDefault("SELECT TOP(1) p.TaskNo,p.DueDate,x.LagDays FROM dbo.PrjTaskDependencies x JOIN dbo.PrjTasks p ON p.Id=x.DependsOnId WHERE x.TaskId=@id AND p.Active=1 AND p.DueDate IS NOT NULL AND DATEADD(day,x.LagDays,p.DueDate)>@s ORDER BY p.DueDate DESC", new { id, s = d.StartDate.Value.Date }, tx);
            Check(late == null, $"{(string)t.TaskNo} cannot start before {(string)late!.TaskNo} finishes on {((DateTime)late.DueDate):dd MMM yyyy}.", 409);
        }
        if (d.DueDate != null)
        {
            var early = db.QueryFirstOrDefault("SELECT TOP(1) s.TaskNo,s.StartDate FROM dbo.PrjTaskDependencies x JOIN dbo.PrjTasks s ON s.Id=x.TaskId WHERE x.DependsOnId=@id AND s.Active=1 AND s.StartDate IS NOT NULL AND DATEADD(day,x.LagDays,@due)>s.StartDate", new { id, due = d.DueDate.Value.Date }, tx);
            Check(early == null, $"{(string)early!.TaskNo} is planned to start on {((DateTime)early.StartDate):dd MMM yyyy}, before this task finishes.", 409);
        }
        db.Execute("UPDATE dbo.PrjTasks SET StartDate=@s,DueDate=@d,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, s = d.StartDate?.Date, d = d.DueDate?.Date, Me }, tx);
        Log(db, tx, "Task", id, "Rescheduled", $"{d.StartDate:dd MMM yyyy} → {d.DueDate:dd MMM yyyy}", pid);
        return Ok_(new { version = d.Version + 1 });
    });

    public sealed record ProgressInput(int Progress, string? Status, int Version);
    [HttpPost("tasks/{id:int}/duplicate"), RequirePermission("AdvProject.Create")]
    public Task<IActionResult> DuplicateTask(int id) => Tx(async (db, tx) =>
    {
        var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(t != null, "Task not found.", 404);
        int pid = t!.ProjectId; await Project(db, pid, true, tx);
        var no = NextNumber(db, tx, "Task", "T-");
        var nid = db.QuerySingle<int>(@"INSERT dbo.PrjTasks(Company,ProjectId,BoardId,TaskNo,Title,Description,ParentId,TaskType,AssigneeUser,ReviewerUser,Priority,Status,GroupId,MilestoneId,EstimatedHours,Progress,Labels,SortOrder,CreatedBy)
            OUTPUT inserted.Id SELECT Company,ProjectId,BoardId,@no,LEFT(Title+' (copy)',250),Description,ParentId,TaskType,AssigneeUser,ReviewerUser,Priority,'To Do',(SELECT TOP(1) Id FROM dbo.PrjGroups WHERE ProjectId=@pid AND Active=1 AND LinkedStatus='To Do' ORDER BY SortOrder),MilestoneId,EstimatedHours,0,Labels,SortOrder+1,@Me FROM dbo.PrjTasks WHERE Id=@id",
            new { no, pid, Me, id }, tx);
        db.Execute("INSERT dbo.PrjTaskAssignees(TaskId,Username,AddedBy) SELECT @nid,Username,@Me FROM dbo.PrjTaskAssignees WHERE TaskId=@id", new { nid, Me, id }, tx);
        db.Execute("INSERT dbo.PrjChecklists(TaskId,Text,Done,SortOrder) SELECT @nid,Text,0,SortOrder FROM dbo.PrjChecklists WHERE TaskId=@id", new { nid, id }, tx);
        Log(db, tx, "Task", nid, "Created", $"{no} copy of {(string)t.TaskNo}", pid);
        return Ok_(new { id = nid, taskNo = no });
    });

    [HttpDelete("tasks/{id:int}"), RequirePermission("AdvProject.Delete")]
    public Task<IActionResult> ArchiveTask(int id) => Tx(async (db, tx) =>
    {
        var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(t != null, "Task not found.", 404);
        int pid = t!.ProjectId; var a = await Project(db, pid, true, tx);
        Check(a.IsLead || (string)t.CreatedBy == Me, "Only a project lead or the person who created the task can remove it.", 403);
        var ids = db.Query<int>(";WITH d AS(SELECT Id FROM dbo.PrjTasks WHERE Id=@id UNION ALL SELECT t.Id FROM dbo.PrjTasks t JOIN d ON t.ParentId=d.Id) SELECT Id FROM d", new { id }, tx).ToList();
        db.Execute("UPDATE dbo.PrjTasks SET Active=0,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Id IN @ids", new { ids, Me }, tx);
        db.Execute("DELETE FROM dbo.PrjTaskDependencies WHERE TaskId IN @ids OR DependsOnId IN @ids", new { ids }, tx);
        Log(db, tx, "Task", id, "Archived", $"{(string)t.TaskNo} {(string)t.Title}" + (ids.Count > 1 ? $" and {ids.Count - 1} subtask(s)" : ""), pid);
        if ((int?)t.ParentId != null) Rollup(db, tx, (int)t.ParentId);
        return Ok_(new { removed = ids.Count });
    });

    public sealed record BulkInput(int[] Ids, string Action, string? Value, int? GroupId);
    [HttpPost("tasks/bulk"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> Bulk(BulkInput b) => Tx(async (db, tx) =>
    {
        Check(b.Ids is { Length: > 0 and <= 200 }, "Select 1 to 200 tasks.");
        var done = 0; var skipped = new List<string>();
        foreach (var id in b.Ids.Distinct())
        {
            var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
            if (t == null) continue;
            int pid = t.ProjectId;
            try
            {
                var a = await Project(db, pid, true, tx);
                Check(await TaskWritable(db, a, (string?)t.AssigneeUser, id, tx), "no permission");
                switch (b.Action)
                {
                    case "status":
                        Check(b.Value != null && StatusKnown(db, tx, b.Value), "Choose a task status.");
                        var (st, gr) = ResolveStatusGroup(db, tx, pid, b.Value, null, (string)t.Status, (int?)t.GroupId);
                        var o = await ApplyStatusRules(db, tx, a, id, (string)t.TaskNo, (string)t.Title, (string)t.Status, st, (string?)t.ReviewerUser);
                        if (o.Status != null) st = o.Status;
                        var k = StatusKind(db, tx, st);
                        db.Execute("UPDATE dbo.PrjTasks SET Status=@st,GroupId=@gr,CompletedAt=@c,Progress=CASE WHEN @d=1 THEN 100 ELSE Progress END,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, st, gr, c = k == "Done" ? (DateTime?)DateTime.UtcNow : null, d = k == "Done" ? 1 : 0, Me }, tx);
                        Log(db, tx, "Task", id, "StatusChanged", $"{(string)t.Status} → {st} (bulk)", pid); break;
                    case "priority":
                        Check(b.Value != null && Priorities.Contains(b.Value), "Choose a priority.");
                        db.Execute("UPDATE dbo.PrjTasks SET Priority=@v,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, v = b.Value, Me }, tx);
                        Log(db, tx, "Task", id, "Updated", $"Priority {b.Value} (bulk)", pid); break;
                    case "assign":
                        Check(await Can("Assign"), "no assign permission"); EnsureMembers(db, tx, pid, a.IsLead, [b.Value ?? ""]);
                        db.Execute("UPDATE dbo.PrjTasks SET AssigneeUser=@v,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id; DELETE FROM dbo.PrjTaskAssignees WHERE TaskId=@id; INSERT dbo.PrjTaskAssignees(TaskId,Username,AddedBy) VALUES(@id,@v,@Me)", new { id, v = b.Value, Me }, tx);
                        Notify(db, tx, b.Value, $"Task {(string)t.TaskNo} assigned to you", (string)t.Title, $"/adv-project/my-tasks?task={id}"); Log(db, tx, "Task", id, "Assigned", b.Value, pid); break;
                    case "group":
                        Check(b.GroupId != null && db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjGroups WHERE Id=@g AND ProjectId=@pid AND Active=1", new { g = b.GroupId, pid }, tx) == 1, "group");
                        var (s2, g2) = ResolveStatusGroup(db, tx, pid, null, b.GroupId, (string)t.Status, (int?)t.GroupId);
                        db.Execute("UPDATE dbo.PrjTasks SET GroupId=@g2,Status=@s2,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, g2, s2, Me }, tx); Log(db, tx, "Task", id, "Moved", "bulk", pid); break;
                    case "archive":
                        Check(await Can("Delete") && (a.IsLead || (string)t.CreatedBy == Me), "no delete permission");
                        db.Execute("UPDATE dbo.PrjTasks SET Active=0,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, Me }, tx); Log(db, tx, "Task", id, "Archived", "bulk", pid); break;
                    default: throw new WfRule("Unknown bulk action.");
                }
                done++;
            }
            catch (WfRule ex) when (ex.Status != 409 || true) { if (ex.Message == "Unknown bulk action.") throw; skipped.Add($"{(string)t.TaskNo}: {ex.Message}"); }
        }
        return Ok_(new { updated = done, skipped });
    });

    // ---- dependencies ----
    public sealed record DependencyInput(int DependsOnId, int LagDays);
    [HttpPost("tasks/{id:int}/dependencies"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> AddDependency(int id, DependencyInput d) => Tx(async (db, tx) =>
    {
        var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(t != null, "Task not found.", 404);
        int pid = t!.ProjectId; var a = await Project(db, pid, true, tx);
        Check(await TaskWritable(db, a, (string?)t.AssigneeUser, id, tx), "You do not have permission to change this task.", 403);
        Check(d.DependsOnId != id, "A task cannot depend on itself.");
        Check(d.LagDays is >= -365 and <= 365, "The lag must be within a year.");
        var other = db.QuerySingleOrDefault("SELECT Id,TaskNo FROM dbo.PrjTasks WHERE Id=@o AND ProjectId=@pid AND Active=1", new { o = d.DependsOnId, pid }, tx);
        Check(other != null, "The task it depends on must be in the same project.");
        // adding "id depends on X" closes a loop when X already (directly or through others) depends on id
        var loop = db.ExecuteScalar<int>(@";WITH walk AS(SELECT DependsOnId n FROM dbo.PrjTaskDependencies WHERE TaskId=@o UNION ALL SELECT x.DependsOnId FROM dbo.PrjTaskDependencies x JOIN walk w ON x.TaskId=w.n) SELECT COUNT(*) FROM walk WHERE n=@id OPTION(MAXRECURSION 500)", new { o = d.DependsOnId, id }, tx);
        Check(loop == 0, $"{(string)other!.TaskNo} already depends on {(string)t.TaskNo}, so this would create a circular dependency.", 409);
        db.Execute("MERGE dbo.PrjTaskDependencies AS t USING (SELECT @id a,@o b) s ON t.TaskId=s.a AND t.DependsOnId=s.b WHEN MATCHED THEN UPDATE SET LagDays=@lag WHEN NOT MATCHED THEN INSERT(TaskId,DependsOnId,LagDays) VALUES(@id,@o,@lag);", new { id, o = d.DependsOnId, lag = d.LagDays }, tx);
        Log(db, tx, "Task", id, "DependencyAdded", $"{(string)t.TaskNo} after {(string)other.TaskNo}", pid);
        return Ok_(new { });
    });
    [HttpDelete("tasks/{id:int}/dependencies/{dependsOnId:int}"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> RemoveDependency(int id, int dependsOnId) => Tx(async (db, tx) =>
    {
        var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(t != null, "Task not found.", 404);
        int pid = t!.ProjectId; var a = await Project(db, pid, true, tx);
        Check(await TaskWritable(db, a, (string?)t.AssigneeUser, id, tx), "You do not have permission to change this task.", 403);
        db.Execute("DELETE FROM dbo.PrjTaskDependencies WHERE TaskId=@id AND DependsOnId=@dependsOnId", new { id, dependsOnId }, tx);
        Log(db, tx, "Task", id, "DependencyRemoved", null, pid);
        return Ok_(new { });
    });

    // ---- checklist ----
    public sealed record ChecklistInput(string Text);
    [HttpPost("tasks/{id:int}/checklist"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> AddChecklist(int id, ChecklistInput c) => Tx(async (db, tx) =>
    {
        var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(t != null, "Task not found.", 404);
        int pid = t!.ProjectId; var a = await Project(db, pid, true, tx);
        Check(await TaskWritable(db, a, (string?)t.AssigneeUser, id, tx), "You do not have permission to change this task.", 403);
        var text = Text(c.Text, 300, "Checklist item", true);
        var n = db.QuerySingle<int>("INSERT dbo.PrjChecklists(TaskId,Text,SortOrder) OUTPUT inserted.Id VALUES(@id,@text,(SELECT ISNULL(MAX(SortOrder),0)+1 FROM dbo.PrjChecklists WHERE TaskId=@id))", new { id, text }, tx);
        Log(db, tx, "Task", id, "ChecklistAdded", text, pid);
        return Ok_(new { id = n });
    });
    public sealed record ChecklistTick(bool Done);
    [HttpPut("tasks/{id:int}/checklist/{itemId:int}"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> TickChecklist(int id, int itemId, ChecklistTick c) => Tx(async (db, tx) =>
    {
        var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(t != null, "Task not found.", 404);
        int pid = t!.ProjectId; var a = await Project(db, pid, true, tx);
        Check(await TaskWritable(db, a, (string?)t.AssigneeUser, id, tx), "You do not have permission to change this task.", 403);
        Check(db.Execute("UPDATE dbo.PrjChecklists SET Done=@d,DoneBy=CASE WHEN @d=1 THEN @Me END,DoneAt=CASE WHEN @d=1 THEN SYSUTCDATETIME() END WHERE Id=@itemId AND TaskId=@id", new { d = c.Done ? 1 : 0, Me, itemId, id }, tx) == 1, "Checklist item not found.", 404);
        Log(db, tx, "Task", id, c.Done ? "ChecklistDone" : "ChecklistReopened", null, pid);
        return Ok_(new { });
    });
    [HttpDelete("tasks/{id:int}/checklist/{itemId:int}"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> RemoveChecklist(int id, int itemId) => Tx(async (db, tx) =>
    {
        var t = db.QuerySingleOrDefault("SELECT * FROM dbo.PrjTasks WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(t != null, "Task not found.", 404);
        int pid = t!.ProjectId; var a = await Project(db, pid, true, tx);
        Check(await TaskWritable(db, a, (string?)t.AssigneeUser, id, tx), "You do not have permission to change this task.", 403);
        db.Execute("DELETE FROM dbo.PrjChecklists WHERE Id=@itemId AND TaskId=@id", new { itemId, id }, tx);
        return Ok_(new { });
    });
}
