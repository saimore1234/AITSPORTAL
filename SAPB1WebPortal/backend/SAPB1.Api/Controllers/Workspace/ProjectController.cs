using System.Data;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Field;

namespace SAPB1.Api.Controllers.Workspace;

/// <summary>
/// Project Management: projects, members, boards and task groups. Tasks, milestones, resources, timesheets, budget, documents, dashboard and reports are the other
/// parts of this class. Routes are api/adv-project/{page}/..., so the Roles screen's page rules (derived from the navigation tree) apply by convention.
/// Records are visible to people who hold Project.Approve or Project.Configure, and otherwise only to the project's manager, owner, creator and members.
/// </summary>
[ApiController, Authorize, RequirePermission("AdvProject.View"), Route("api/adv-project")]
public sealed partial class ProjectController(IPortalConnectionFactory portal, ICompanyContext context, ServiceStorage storage, ICompanyConnectionFactory sap) : WorkspaceBase(portal, context, storage)
{
    protected override string ModuleKey => "Project";

    public static readonly string[] Priorities = ["Low", "Normal", "High", "Urgent", "Critical"];
    public static readonly string[] ProjectStatuses = ["Draft", "Planning", "Not Started", "In Progress", "On Hold", "At Risk", "Completed", "Cancelled", "Closed"];
    // the standard task statuses and what each means; an administrator may add more (PrjStatuses) with one of these kinds
    public static readonly (string Name, string Kind, string Color)[] StandardStatuses =
    [("Open", "Open", "#94a3b8"), ("To Do", "Open", "#64748b"), ("In Progress", "Active", "#2563eb"), ("Pending Review", "Review", "#d97706"),
     ("Blocked", "Blocked", "#dc2626"), ("On Hold", "Hold", "#7c3aed"), ("Completed", "Done", "#16a34a"), ("Cancelled", "Cancelled", "#9ca3af")];
    static readonly (string Name, string Color, string? Linked)[] DefaultGroups =
    [("To Do", "#64748b", "To Do"), ("In Progress", "#2563eb", "In Progress"), ("Under Review", "#d97706", "Pending Review"), ("Completed", "#16a34a", "Completed"), ("On Hold", "#7c3aed", "On Hold")];

    // ---- visibility and rights ----
    const string Visible = @"(@all=1 OR p.ManagerUser=@Me OR p.OwnerUser=@Me OR p.CreatedBy=@Me OR EXISTS(SELECT 1 FROM dbo.PrjMembers m WHERE m.ProjectId=p.Id AND m.Username=@Me))";

    sealed record Access(dynamic Project, bool All, string? Role, bool CanWrite, bool IsLead);
    /// <summary>Loads a project the caller may see (404 otherwise, so ids are never confirmed to outsiders) and what the caller may do in it.</summary>
    async Task<Access> Project(IDbConnection db, int id, bool write, IDbTransaction? tx = null)
    {
        var all = await SeesAll();
        var p = db.QuerySingleOrDefault($"SELECT p.* FROM dbo.PrjProjects p WHERE p.Id=@id AND p.Company=@Company AND {Visible}", new { id, Company, Me, all = all ? 1 : 0 }, tx);
        if (p == null) throw new WfRule("Project not found.", 404);
        var role = db.QuerySingleOrDefault<string>("SELECT Role FROM dbo.PrjMembers WHERE ProjectId=@id AND Username=@Me", new { id, Me }, tx);
        bool lead = all || (string?)p.ManagerUser == Me || (string?)p.OwnerUser == Me || (string?)p.CreatedBy == Me || role == "Manager";
        bool canWrite = await Can("Edit") && (lead || role == "Member");
        if (write)
        {
            if (!canWrite) throw new WfRule("You do not have permission to change this project.", 403);
            if (p.ArchivedAt != null) throw new WfRule("This project is archived. Restore it before changing it.", 409);
            if ((string)p.Status is "Closed" or "Cancelled") throw new WfRule($"A {((string)p.Status).ToLowerInvariant()} project cannot be changed.", 409);
        }
        return new Access(p, all, role, canWrite, lead);
    }

    // ---- lookups ----
    [HttpGet("lookups")]
    public IActionResult Lookups()
    {
        using var db = Open();
        var custom = db.Query("SELECT Name name,Color color,Kind kind FROM dbo.PrjStatuses WHERE Company=@Company AND Active=1 ORDER BY SortOrder,Id", new { Company });
        var people = db.Query("SELECT Username username,DisplayName displayName FROM dbo.Users WHERE IsActive=1 ORDER BY DisplayName");
        return Ok_(new
        {
            priorities = Priorities, projectStatuses = ProjectStatuses,
            taskStatuses = StandardStatuses.Select(s => new { name = s.Name, kind = s.Kind, color = s.Color }).Concat(custom.Select(c => new { name = (string)c.name, kind = (string)c.kind, color = (string)c.color })),
            people, me = Me
        });
    }

    /// <summary>Customers to link a project to: portal CRM accounts first, then SAP Business Partners (read only). Nothing is copied from SAP.</summary>
    [HttpGet("customers")]
    public async Task<IActionResult> Customers([FromQuery] string? q)
    {
        var term = (q ?? "").Trim();
        if (term.Length < 2) return Ok_(new { accounts = Array.Empty<object>(), sap = Array.Empty<object>() });
        using var db = Open();
        var accounts = db.Query("SELECT TOP(15) Id id,Name name,CardCode cardCode FROM dbo.CrmAccounts WHERE Company=@Company AND Active=1 AND (Name LIKE @like OR CardCode LIKE @like) ORDER BY Name", new { Company, like = "%" + term + "%" });
        object[] sapRows = [];
        string? note = null;
        try
        {
            using var s = sap.CreateConnection();
            sapRows = s.Query("SELECT TOP(15) CardCode cardCode,CardName name FROM OCRD WHERE CardType='C' AND frozenFor<>'Y' AND (CardName LIKE @like OR CardCode LIKE @like) ORDER BY CardName", new { like = "%" + term + "%" }).Cast<object>().ToArray();
        }
        catch { note = "SAP customers are not available right now."; }
        return Ok_(new { accounts, sap = sapRows, note });
    }

    // ---- projects ----
    public sealed record ProjectInput(int Id, int Version, string? Code, string Name, string? Description, string? ProjectType, string? Category, string? CustomerCode, string? CustomerName, string? ContactPerson,
        string? ManagerUser, string? OwnerUser, string? Department, string? Branch, string? Priority, string? Status, DateTime? StartDate, DateTime? PlannedEnd, DateTime? ActualStart, DateTime? ActualEnd,
        decimal EstimatedBudget, decimal ApprovedBudget, string? Currency, string? BillingType, decimal ProjectValue, decimal ExpectedRevenue, string? Tags, string? CoverColor, string? Notes, int? CrmAccountId, int? CrmOpportunityId);

    const string ProjectColumns = @"p.Id id,p.ProjectNo projectNo,p.Code code,p.Name name,p.Description description,p.ProjectType projectType,p.Category category,p.CustomerCode customerCode,p.CustomerName customerName,
        p.ContactPerson contactPerson,p.ManagerUser managerUser,p.OwnerUser ownerUser,p.Department department,p.Branch branch,p.Priority priority,p.Status status,p.StartDate startDate,p.PlannedEnd plannedEnd,
        p.ActualStart actualStart,p.ActualEnd actualEnd,p.EstimatedBudget estimatedBudget,p.ApprovedBudget approvedBudget,p.Currency currency,p.BillingType billingType,p.ProjectValue projectValue,
        p.ExpectedRevenue expectedRevenue,p.Tags tags,p.CoverColor coverColor,p.Notes notes,p.CrmAccountId crmAccountId,p.CrmOpportunityId crmOpportunityId,p.ArchivedAt archivedAt,p.ClosedAt closedAt,
        p.Version version,p.CreatedBy createdBy,p.CreatedAt createdAt,p.UpdatedBy updatedBy,p.UpdatedAt updatedAt";
    // progress, delay and actual cost are always calculated from the real task, timesheet and budget rows
    const string ProjectStats = @",(SELECT COUNT(*) FROM dbo.PrjTasks t WHERE t.ProjectId=p.Id AND t.Active=1 AND t.ParentId IS NULL) taskCount,
        (SELECT COUNT(*) FROM dbo.PrjTasks t WHERE t.ProjectId=p.Id AND t.Active=1 AND t.ParentId IS NULL AND t.Status='Completed') doneCount,
        (SELECT ISNULL(AVG(CAST(CASE WHEN t.Status='Completed' THEN 100 ELSE t.Progress END AS float)),0) FROM dbo.PrjTasks t WHERE t.ProjectId=p.Id AND t.Active=1 AND t.ParentId IS NULL AND t.Status<>'Cancelled') progress,
        (SELECT COUNT(*) FROM dbo.PrjTasks t WHERE t.ProjectId=p.Id AND t.Active=1 AND t.DueDate<CAST(SYSUTCDATETIME() AS date) AND t.Status NOT IN('Completed','Cancelled')) overdueTasks,
        CAST(CASE WHEN p.Status IN('Completed','Closed','Cancelled') THEN 0 WHEN p.PlannedEnd<CAST(SYSUTCDATETIME() AS date) THEN 1 ELSE 0 END AS bit) delayed,
        ISNULL((SELECT SUM(b.Amount) FROM dbo.PrjBudgetEntries b WHERE b.ProjectId=p.Id AND b.Active=1 AND b.Kind='Cost'),0)
          + ISNULL((SELECT SUM(ts.Hours*m.CostRate) FROM dbo.PrjTimesheets ts JOIN dbo.PrjMembers m ON m.ProjectId=ts.ProjectId AND m.Username=ts.Username WHERE ts.ProjectId=p.Id AND ts.Status='Approved' AND ts.Active=1),0) actualCost,
        ISNULL((SELECT SUM(b.Amount) FROM dbo.PrjBudgetEntries b WHERE b.ProjectId=p.Id AND b.Active=1 AND b.Kind='Revenue'),0) actualRevenue,
        (SELECT ISNULL(SUM(ts.Hours),0) FROM dbo.PrjTimesheets ts WHERE ts.ProjectId=p.Id AND ts.Status='Approved' AND ts.Active=1) loggedHours,
        (SELECT ISNULL(SUM(t.EstimatedHours),0) FROM dbo.PrjTasks t WHERE t.ProjectId=p.Id AND t.Active=1 AND t.Status<>'Cancelled') estimatedHours";

    [HttpGet("projects")]
    public async Task<IActionResult> Projects([FromQuery] string? q, [FromQuery] string? status, [FromQuery] bool mine = false, [FromQuery] bool archived = false, [FromQuery] string? manager = null,
        [FromQuery] string? priority = null, [FromQuery] string? sort = null, [FromQuery] int page = 1, [FromQuery] int? pageSize = null, [FromQuery] bool export = false)
    {
        var all = await SeesAll();
        using var db = Open();
        var size = export ? 5000 : PageSize(pageSize);
        var order = sort switch { "name" => "p.Name", "end" => "p.PlannedEnd", "status" => "p.Status", "priority" => "CASE p.Priority WHEN 'Critical' THEN 0 WHEN 'Urgent' THEN 1 WHEN 'High' THEN 2 WHEN 'Normal' THEN 3 ELSE 4 END", "progress" => "progress DESC", _ => "p.CreatedAt DESC" };
        var where = $@"p.Company=@Company AND {Visible} AND (@archived=1 AND p.ArchivedAt IS NOT NULL OR @archived=0 AND p.ArchivedAt IS NULL) AND (@status IS NULL OR p.Status=@status) AND (@priority IS NULL OR p.Priority=@priority)
            AND (@manager IS NULL OR p.ManagerUser=@manager) AND (@mine=0 OR p.ManagerUser=@Me OR p.OwnerUser=@Me OR EXISTS(SELECT 1 FROM dbo.PrjMembers m WHERE m.ProjectId=p.Id AND m.Username=@Me))
            AND (@q IS NULL OR p.Name LIKE @like OR p.Code LIKE @like OR p.ProjectNo LIKE @like OR p.CustomerName LIKE @like OR p.Tags LIKE @like)";
        var prm = new { Company, Me, all = all ? 1 : 0, archived = archived ? 1 : 0, status = NullIfBlank(status), priority = NullIfBlank(priority), manager = NullIfBlank(manager), mine = mine ? 1 : 0, q = NullIfBlank(q), like = "%" + (q ?? "").Trim() + "%", skip = (Math.Max(page, 1) - 1) * size, size };
        var total = db.ExecuteScalar<int>($"SELECT COUNT(*) FROM dbo.PrjProjects p WHERE {where}", prm);
        var rows = db.Query($"SELECT {ProjectColumns}{ProjectStats} FROM dbo.PrjProjects p WHERE {where} ORDER BY {order},p.Id DESC OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY", prm).ToList();
        if (export)
        {
            if (!await Can("Export")) return Fail("You do not have permission to export.", 403);
            return Csv("projects.csv", ["Project ID", "Code", "Name", "Customer", "Manager", "Status", "Priority", "Start", "Planned end", "Progress %", "Approved budget", "Actual cost", "Currency"],
                rows.Select(r => new object?[] { r.projectNo, r.code, r.name, r.customerName, r.managerUser, r.status, r.priority, r.startDate, r.plannedEnd, Math.Round((double)r.progress), r.approvedBudget, r.actualCost, r.currency }));
        }
        return Ok_(new { total, page, pageSize = size, items = rows });
    }

    [HttpGet("projects/{id:int}")]
    public async Task<IActionResult> ProjectDetail(int id)
    {
        try
        {
            using var db = Open();
            var a = await Project(db, id, false);
            var p = db.QuerySingle($"SELECT {ProjectColumns}{ProjectStats} FROM dbo.PrjProjects p WHERE p.Id=@id", new { id });
            var members = db.Query("SELECT m.Username username,u.DisplayName displayName,m.Role role,m.CostRate costRate FROM dbo.PrjMembers m LEFT JOIN dbo.Users u ON u.Username=m.Username WHERE m.ProjectId=@id ORDER BY CASE m.Role WHEN 'Manager' THEN 0 ELSE 1 END,u.DisplayName", new { id });
            var pending = db.Query("SELECT Id id,EntityType entityType,Title title,Detail detail,Status status,RequestedBy requestedBy,RequestedAt requestedAt FROM dbo.WfApprovals WHERE Company=@Company AND Module='Project' AND Status='Pending' AND ((EntityType='Project' AND EntityId=@id) OR (EntityType='Task' AND EntityId IN(SELECT Id FROM dbo.PrjTasks WHERE ProjectId=@id)))", new { Company, id });
            return Ok_(new { project = p, members, pendingApprovals = pending, canWrite = a.CanWrite && p.archivedAt == null && (string)p.status is not ("Closed" or "Cancelled"), isLead = a.IsLead, role = a.Role });
        }
        catch (WfRule ex) { return Fail(ex.Message, ex.Status); }
    }

    void Validate(IDbConnection db, IDbTransaction tx, ProjectInput i, int? selfId)
    {
        Text(i.Name, 200, "Project name", true); Text(i.Description, 2000, "Description"); Text(i.Notes, 2000, "Notes");
        Check(i.Priority == null || Priorities.Contains(i.Priority), "Choose a priority.");
        Check(i.Status == null || ProjectStatuses.Contains(i.Status), "Choose a project status.");
        Check(i.PlannedEnd == null || i.StartDate == null || i.PlannedEnd >= i.StartDate, "The planned end date cannot be before the start date.");
        Check(i.ActualEnd == null || i.ActualStart == null || i.ActualEnd >= i.ActualStart, "The actual completion date cannot be before the actual start date.");
        Check(i.EstimatedBudget >= 0 && i.ApprovedBudget >= 0 && i.ProjectValue >= 0 && i.ExpectedRevenue >= 0, "Amounts cannot be negative.");
        Check(string.IsNullOrWhiteSpace(i.Currency) || i.Currency.Trim().Length == 3, "Use a 3-letter currency code.");
        Check(i.Code == null || System.Text.RegularExpressions.Regex.IsMatch(i.Code.Trim(), @"^[A-Za-z0-9][A-Za-z0-9_\-]{1,29}$"), "The project code uses letters, numbers, - and _ (2–30 characters).");
        foreach (var u in new[] { i.ManagerUser, i.OwnerUser }) Check(UserExists(db, tx, u), $"The user '{u}' is not an active portal user.");
        Check(i.CrmAccountId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmAccounts WHERE Id=@a AND Company=@Company AND Active=1", new { a = i.CrmAccountId, Company }, tx) == 1, "The CRM account was not found.");
        Check(i.CrmOpportunityId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunities WHERE Id=@a AND Company=@Company AND Active=1", new { a = i.CrmOpportunityId, Company }, tx) == 1, "The CRM opportunity was not found.");
    }

    [HttpPost("projects"), RequirePermission("AdvProject.Create")]
    public Task<IActionResult> CreateProject(ProjectInput i) => Tx((db, tx) =>
    {
        Validate(db, tx, i, null);
        var no = NextNumber(db, tx, "Project", "PRJ-");
        var code = NullIfBlank(i.Code)?.ToUpperInvariant() ?? no;
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjProjects WHERE Company=@Company AND Code=@code", new { Company, code }, tx) == 0, $"The project code {code} is already used.", 409);
        var needsApproval = Setting(db, "RequireProjectApproval", "false", tx) == "true";
        var manager = NullIfBlank(i.ManagerUser) ?? Me;
        var id = db.QuerySingle<int>(@"INSERT dbo.PrjProjects(Company,ProjectNo,Code,Name,Description,ProjectType,Category,CustomerCode,CustomerName,ContactPerson,ManagerUser,OwnerUser,Department,Branch,Priority,Status,StartDate,PlannedEnd,
                ActualStart,ActualEnd,EstimatedBudget,ApprovedBudget,Currency,BillingType,ProjectValue,ExpectedRevenue,Tags,CoverColor,Notes,CrmAccountId,CrmOpportunityId,CreatedBy)
            OUTPUT inserted.Id VALUES(@Company,@no,@code,@Name,@Description,@ProjectType,@Category,@CustomerCode,@CustomerName,@ContactPerson,@manager,@owner,@Department,@Branch,@priority,@status,@StartDate,@PlannedEnd,
                @ActualStart,@ActualEnd,@EstimatedBudget,@ApprovedBudget,@currency,@BillingType,@ProjectValue,@ExpectedRevenue,@Tags,@CoverColor,@Notes,@CrmAccountId,@CrmOpportunityId,@Me)",
            new { Company, no, code, i.Name, i.Description, i.ProjectType, i.Category, i.CustomerCode, i.CustomerName, i.ContactPerson, manager, owner = NullIfBlank(i.OwnerUser) ?? manager, i.Department, i.Branch,
                  priority = i.Priority ?? "Normal", status = needsApproval ? "Draft" : (i.Status ?? "Planning"), i.StartDate, i.PlannedEnd, i.ActualStart, i.ActualEnd, i.EstimatedBudget, i.ApprovedBudget, currency = (i.Currency ?? "INR").Trim().ToUpperInvariant(),
                  i.BillingType, i.ProjectValue, i.ExpectedRevenue, i.Tags, i.CoverColor, i.Notes, i.CrmAccountId, i.CrmOpportunityId, Me }, tx);
        db.Execute("INSERT dbo.PrjMembers(ProjectId,Username,Role,AddedBy) SELECT @id,u,'Manager',@Me FROM (SELECT @manager u UNION SELECT @Me) x", new { id, manager, Me }, tx);
        SeedProject(db, tx, id);
        Log(db, tx, "Project", id, "Created", $"{no} {i.Name}", id);
        if (needsApproval) { RequestApproval(db, tx, "Project", id, $"Approve project {no} · {i.Name}", "New project awaiting approval before work starts."); }
        Notify(db, tx, manager, $"You manage project {no}", i.Name, $"/adv-project/projects/{id}");
        return Task.FromResult(Ok_(new { id, projectNo = no, code, needsApproval }));
    });

    void SeedProject(IDbConnection db, IDbTransaction tx, int id)
    {
        var order = 0;
        foreach (var g in DefaultGroups)
            db.Execute("INSERT dbo.PrjGroups(Company,ProjectId,Name,Color,LinkedStatus,SortOrder) VALUES(@Company,@id,@Name,@Color,@Linked,@o)", new { Company, id, g.Name, g.Color, g.Linked, o = order++ }, tx);
        db.Execute("INSERT dbo.PrjBoards(Company,ProjectId,Name,Description,DefaultView,IsDefault,CreatedBy) VALUES(@Company,@id,'Main board','All tasks of the project','Table',1,@Me)", new { Company, id, Me }, tx);
    }

    [HttpPut("projects/{id:int}"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> UpdateProject(int id, ProjectInput i) => Tx(async (db, tx) =>
    {
        var a = await Project(db, id, true, tx);
        Validate(db, tx, i, id);
        Check((int)a.Project.Version == i.Version, "This project was changed by someone else. Reload it and try again.", 409);
        var code = NullIfBlank(i.Code)?.ToUpperInvariant() ?? (string)a.Project.Code;
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjProjects WHERE Company=@Company AND Code=@code AND Id<>@id", new { Company, code, id }, tx) == 0, $"The project code {code} is already used.", 409);
        var oldStatus = (string)a.Project.Status; var newStatus = i.Status ?? oldStatus;
        Check(newStatus != "Closed" || oldStatus == "Closed", "Use Close project to close a project.");
        Check(a.IsLead || (i.ManagerUser ?? (string?)a.Project.ManagerUser) == (string?)a.Project.ManagerUser, "Only a project lead can change the project manager.", 403);
        // a budget change to an already approved budget goes through approval when the company asks for it; everything else is saved now
        decimal approved = (decimal)a.Project.ApprovedBudget; bool budgetPending = false;
        if (i.ApprovedBudget != approved)
        {
            if (approved > 0 && Setting(db, "RequireBudgetApproval", "true", tx) == "true" && !await Can("Approve"))
            {
                RequestApproval(db, tx, "ProjectBudget", id, $"Budget change for {(string)a.Project.ProjectNo}", $"Approved budget {approved:N2} → {i.ApprovedBudget:N2}", i.ApprovedBudget.ToString(System.Globalization.CultureInfo.InvariantCulture));
                budgetPending = true;
            }
            else approved = i.ApprovedBudget;
        }
        DateTime? actualStart = i.ActualStart ?? (newStatus == "In Progress" && a.Project.ActualStart == null ? DateTime.UtcNow.Date : (DateTime?)a.Project.ActualStart);
        DateTime? actualEnd = i.ActualEnd ?? (newStatus == "Completed" && a.Project.ActualEnd == null ? DateTime.UtcNow.Date : (DateTime?)a.Project.ActualEnd);
        db.Execute(@"UPDATE dbo.PrjProjects SET Code=@code,Name=@Name,Description=@Description,ProjectType=@ProjectType,Category=@Category,CustomerCode=@CustomerCode,CustomerName=@CustomerName,ContactPerson=@ContactPerson,
                ManagerUser=@manager,OwnerUser=@owner,Department=@Department,Branch=@Branch,Priority=@priority,Status=@newStatus,StartDate=@StartDate,PlannedEnd=@PlannedEnd,ActualStart=@actualStart,ActualEnd=@actualEnd,
                EstimatedBudget=@EstimatedBudget,ApprovedBudget=@approved,Currency=@currency,BillingType=@BillingType,ProjectValue=@ProjectValue,ExpectedRevenue=@ExpectedRevenue,Tags=@Tags,CoverColor=@CoverColor,Notes=@Notes,
                CrmAccountId=@CrmAccountId,CrmOpportunityId=@CrmOpportunityId,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id AND Company=@Company",
            new { id, Company, code, i.Name, i.Description, i.ProjectType, i.Category, i.CustomerCode, i.CustomerName, i.ContactPerson, manager = NullIfBlank(i.ManagerUser) ?? (string?)a.Project.ManagerUser, owner = NullIfBlank(i.OwnerUser) ?? (string?)a.Project.OwnerUser,
                  i.Department, i.Branch, priority = i.Priority ?? (string)a.Project.Priority, newStatus, i.StartDate, i.PlannedEnd, actualStart, actualEnd, i.EstimatedBudget, approved, currency = (i.Currency ?? (string)a.Project.Currency).Trim().ToUpperInvariant(),
                  i.BillingType, i.ProjectValue, i.ExpectedRevenue, i.Tags, i.CoverColor, i.Notes, i.CrmAccountId, i.CrmOpportunityId, Me }, tx);
        if (!string.IsNullOrWhiteSpace(i.ManagerUser) && i.ManagerUser != (string?)a.Project.ManagerUser)
        {
            db.Execute("IF NOT EXISTS(SELECT 1 FROM dbo.PrjMembers WHERE ProjectId=@id AND Username=@u) INSERT dbo.PrjMembers(ProjectId,Username,Role,AddedBy) VALUES(@id,@u,'Manager',@Me) ELSE UPDATE dbo.PrjMembers SET Role='Manager' WHERE ProjectId=@id AND Username=@u", new { id, u = i.ManagerUser, Me }, tx);
            Notify(db, tx, i.ManagerUser, $"You now manage {(string)a.Project.ProjectNo}", i.Name, $"/adv-project/projects/{id}");
        }
        Log(db, tx, "Project", id, oldStatus != newStatus ? "StatusChanged" : "Updated", oldStatus != newStatus ? $"{oldStatus} → {newStatus}" : i.Name, id);
        if (budgetPending) Log(db, tx, "Project", id, "BudgetChangeRequested", $"{i.ApprovedBudget:N2}", id);
        return Ok_(new { budgetPending, version = i.Version + 1 });
    });

    [HttpPost("projects/{id:int}/duplicate"), RequirePermission("AdvProject.Create")]
    public Task<IActionResult> Duplicate(int id) => Tx(async (db, tx) =>
    {
        var a = await Project(db, id, false, tx);
        var no = NextNumber(db, tx, "Project", "PRJ-");
        var baseCode = ((string)a.Project.Code + "-COPY"); var code = baseCode; var n = 2;
        while (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjProjects WHERE Company=@Company AND Code=@code", new { Company, code }, tx) > 0) code = baseCode + n++;
        var newId = db.QuerySingle<int>(@"INSERT dbo.PrjProjects(Company,ProjectNo,Code,Name,Description,ProjectType,Category,CustomerCode,CustomerName,ContactPerson,ManagerUser,OwnerUser,Department,Branch,Priority,Status,EstimatedBudget,ApprovedBudget,Currency,BillingType,ProjectValue,ExpectedRevenue,Tags,CoverColor,Notes,CrmAccountId,CreatedBy)
            OUTPUT inserted.Id SELECT Company,@no,@code,LEFT(Name+' (copy)',200),Description,ProjectType,Category,CustomerCode,CustomerName,ContactPerson,ManagerUser,OwnerUser,Department,Branch,Priority,'Planning',EstimatedBudget,0,Currency,BillingType,ProjectValue,ExpectedRevenue,Tags,CoverColor,Notes,CrmAccountId,@Me FROM dbo.PrjProjects WHERE Id=@id", new { no, code, Me, id }, tx);
        db.Execute("INSERT dbo.PrjMembers(ProjectId,Username,Role,CostRate,AddedBy) SELECT @newId,Username,Role,CostRate,@Me FROM dbo.PrjMembers WHERE ProjectId=@id", new { newId, id, Me }, tx);
        db.Execute("IF NOT EXISTS(SELECT 1 FROM dbo.PrjMembers WHERE ProjectId=@newId AND Username=@Me) INSERT dbo.PrjMembers(ProjectId,Username,Role,AddedBy) VALUES(@newId,@Me,'Manager',@Me)", new { newId, Me }, tx);
        var groupMap = new Dictionary<int, int>();
        foreach (var g in db.Query("SELECT Id,Name,Color,LinkedStatus,SortOrder FROM dbo.PrjGroups WHERE ProjectId=@id AND Active=1 ORDER BY SortOrder", new { id }, tx).ToList())
            groupMap[(int)g.Id] = db.QuerySingle<int>("INSERT dbo.PrjGroups(Company,ProjectId,Name,Color,LinkedStatus,SortOrder) OUTPUT inserted.Id VALUES(@Company,@newId,@Name,@Color,@Linked,@o)", new { Company, newId, Name = (string)g.Name, Color = (string)g.Color, Linked = (string?)g.LinkedStatus, o = (int)g.SortOrder }, tx);
        if (groupMap.Count == 0) SeedProject(db, tx, newId); else db.Execute("INSERT dbo.PrjBoards(Company,ProjectId,Name,Description,DefaultView,IsDefault,CreatedBy) VALUES(@Company,@newId,'Main board','All tasks of the project','Table',1,@Me)", new { Company, newId, Me }, tx);
        // tasks come over as a fresh plan: same structure and estimates, nothing started, no dates, people or hours
        var map = new Dictionary<int, int>();
        foreach (var t in db.Query("SELECT Id,ParentId,Title,Description,TaskType,Priority,EstimatedHours,Labels,GroupId,SortOrder FROM dbo.PrjTasks WHERE ProjectId=@id AND Active=1 ORDER BY CASE WHEN ParentId IS NULL THEN 0 ELSE 1 END,Id", new { id }, tx).ToList())
        {
            var tno = NextNumber(db, tx, "Task", "T-");
            int? parent = null; int? pOld = (int?)t.ParentId; if (pOld.HasValue && map.TryGetValue(pOld.Value, out int np)) parent = np;
            int? grp = null; int? gOld = (int?)t.GroupId; if (gOld.HasValue && groupMap.TryGetValue(gOld.Value, out int ng)) grp = ng;
            map[(int)t.Id] = db.QuerySingle<int>(@"INSERT dbo.PrjTasks(Company,ProjectId,TaskNo,Title,Description,ParentId,TaskType,Priority,Status,GroupId,EstimatedHours,Labels,SortOrder,CreatedBy)
                OUTPUT inserted.Id VALUES(@Company,@newId,@tno,@Title,@Description,@parent,@TaskType,@Priority,'To Do',@grp,@EstimatedHours,@Labels,@SortOrder,@Me)",
                new { Company, newId, tno, Title = (string)t.Title, Description = (string?)t.Description, parent, TaskType = (string?)t.TaskType, Priority = (string)t.Priority, grp, EstimatedHours = (decimal)t.EstimatedHours, Labels = (string?)t.Labels, SortOrder = (int)t.SortOrder, Me }, tx);
        }
        foreach (var d in db.Query("SELECT d.TaskId,d.DependsOnId,d.LagDays FROM dbo.PrjTaskDependencies d JOIN dbo.PrjTasks t ON t.Id=d.TaskId WHERE t.ProjectId=@id AND t.Active=1", new { id }, tx).ToList())
            if (map.TryGetValue((int)d.TaskId, out var a1) && map.TryGetValue((int)d.DependsOnId, out var b1))
                db.Execute("INSERT dbo.PrjTaskDependencies(TaskId,DependsOnId,LagDays) VALUES(@a1,@b1,@lag)", new { a1, b1, lag = (int)d.LagDays }, tx);
        Log(db, tx, "Project", newId, "Created", $"Copy of {(string)a.Project.ProjectNo}", newId);
        return Ok_(new { id = newId, projectNo = no, code });
    });

    [HttpPost("projects/{id:int}/archive"), RequirePermission("AdvProject.Delete")]
    public Task<IActionResult> Archive(int id) => Tx(async (db, tx) =>
    {
        var a = await Project(db, id, false, tx);
        Check(a.IsLead, "Only a project lead can archive a project.", 403);
        Check(a.Project.ArchivedAt == null, "The project is already archived.", 409);
        db.Execute("UPDATE dbo.PrjProjects SET ArchivedAt=SYSUTCDATETIME(),Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, Me }, tx);
        Log(db, tx, "Project", id, "Archived", null, id);
        return Ok_(new { });
    });

    [HttpPost("projects/{id:int}/restore"), RequirePermission("AdvProject.Delete")]
    public Task<IActionResult> Restore(int id) => Tx(async (db, tx) =>
    {
        var a = await Project(db, id, false, tx);
        Check(a.IsLead, "Only a project lead can restore a project.", 403);
        Check(a.Project.ArchivedAt != null, "The project is not archived.", 409);
        db.Execute("UPDATE dbo.PrjProjects SET ArchivedAt=NULL,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, Me }, tx);
        Log(db, tx, "Project", id, "Restored", null, id);
        return Ok_(new { });
    });

    public sealed record CloseInput(bool Force, string? Remarks);
    [HttpPost("projects/{id:int}/close"), RequirePermission("AdvProject.Close")]
    public Task<IActionResult> Close(int id, CloseInput c) => Tx(async (db, tx) =>
    {
        var a = await Project(db, id, true, tx);
        Check(a.IsLead, "Only a project lead can close a project.", 403);
        var open = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjTasks WHERE ProjectId=@id AND Active=1 AND Status NOT IN('Completed','Cancelled')", new { id }, tx);
        var drafts = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjTimesheets WHERE ProjectId=@id AND Active=1 AND Status IN('Draft','Submitted')", new { id }, tx);
        Check(c.Force || (open == 0 && drafts == 0), $"{open} task(s) are still open and {drafts} timesheet entr(ies) are not approved. Finish them, or close with Force to cancel the open tasks.", 409);
        if (open > 0) db.Execute("UPDATE dbo.PrjTasks SET Status='Cancelled',Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE ProjectId=@id AND Active=1 AND Status NOT IN('Completed','Cancelled')", new { id, Me }, tx);
        db.Execute("UPDATE dbo.PrjProjects SET Status='Closed',ClosedAt=SYSUTCDATETIME(),ActualEnd=ISNULL(ActualEnd,CAST(SYSUTCDATETIME() AS date)),Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, Me }, tx);
        Log(db, tx, "Project", id, "Closed", NullIfBlank(c.Remarks) ?? (open > 0 ? $"{open} open task(s) cancelled" : null), id);
        return Ok_(new { cancelledTasks = open });
    });

    /// <summary>Permanent removal is only possible for a project nothing was ever recorded against. Anything else must be archived.</summary>
    [HttpDelete("projects/{id:int}"), RequirePermission("AdvProject.Delete")]
    public Task<IActionResult> DeleteProject(int id) => Tx(async (db, tx) =>
    {
        var a = await Project(db, id, false, tx);
        Check(a.IsLead, "Only a project lead can delete a project.", 403);
        var used = db.ExecuteScalar<int>(@"SELECT (SELECT COUNT(*) FROM dbo.PrjTasks WHERE ProjectId=@id)+(SELECT COUNT(*) FROM dbo.PrjTimesheets WHERE ProjectId=@id)+(SELECT COUNT(*) FROM dbo.PrjBudgetEntries WHERE ProjectId=@id)
            +(SELECT COUNT(*) FROM dbo.PrjMilestones WHERE ProjectId=@id)+(SELECT COUNT(*) FROM dbo.PrjResources WHERE ProjectId=@id)+(SELECT COUNT(*) FROM dbo.WfFiles WHERE Company=@Company AND Module='Project' AND EntityType='Project' AND EntityId=@id)", new { id, Company }, tx);
        Check(used == 0, "This project has tasks, timesheets, milestones, resources, budget entries or documents, so it cannot be deleted. Archive it instead.", 409);
        db.Execute("DELETE FROM dbo.PrjBoards WHERE ProjectId=@id; DELETE FROM dbo.PrjGroups WHERE ProjectId=@id; DELETE FROM dbo.PrjMembers WHERE ProjectId=@id; DELETE FROM dbo.PrjProjects WHERE Id=@id AND Company=@Company", new { id, Company }, tx);
        Log(db, tx, "Project", id, "Deleted", (string)a.Project.ProjectNo);
        return Ok_(new { });
    });

    // ---- members ----
    public sealed record MemberInput(string Username, string Role, decimal CostRate);
    [HttpPost("projects/{id:int}/members"), RequirePermission("AdvProject.Assign")]
    public Task<IActionResult> AddMember(int id, MemberInput m) => Tx(async (db, tx) =>
    {
        var a = await Project(db, id, true, tx);
        Check(a.IsLead, "Only a project lead can change the team.", 403);
        Check(new[] { "Manager", "Member", "Reviewer", "Viewer" }.Contains(m.Role), "Choose a role.");
        Check(m.CostRate >= 0, "The cost rate cannot be negative.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.Users WHERE Username=@u AND IsActive=1", new { u = m.Username }, tx) > 0, "That is not an active portal user.");
        db.Execute(@"MERGE dbo.PrjMembers AS t USING (SELECT @id p,@u u) s ON t.ProjectId=s.p AND t.Username=s.u WHEN MATCHED THEN UPDATE SET Role=@role,CostRate=@rate
            WHEN NOT MATCHED THEN INSERT(ProjectId,Username,Role,CostRate,AddedBy) VALUES(@id,@u,@role,@rate,@Me);", new { id, u = m.Username, role = m.Role, rate = m.CostRate, Me }, tx);
        Log(db, tx, "Project", id, "MemberSet", $"{m.Username} · {m.Role}", id);
        Notify(db, tx, m.Username, $"You were added to {(string)a.Project.ProjectNo}", (string)a.Project.Name, $"/adv-project/projects/{id}");
        return Ok_(new { });
    });

    [HttpDelete("projects/{id:int}/members/{username}"), RequirePermission("AdvProject.Assign")]
    public Task<IActionResult> RemoveMember(int id, string username) => Tx(async (db, tx) =>
    {
        var a = await Project(db, id, true, tx);
        Check(a.IsLead, "Only a project lead can change the team.", 403);
        Check(!string.Equals(username, (string?)a.Project.ManagerUser, StringComparison.OrdinalIgnoreCase), "Change the project manager before removing them.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjTasks t WHERE t.ProjectId=@id AND t.Active=1 AND t.Status NOT IN('Completed','Cancelled') AND (t.AssigneeUser=@username OR EXISTS(SELECT 1 FROM dbo.PrjTaskAssignees x WHERE x.TaskId=t.Id AND x.Username=@username))", new { id, username }, tx) == 0,
            "This person still has open tasks. Reassign them first.", 409);
        db.Execute("DELETE FROM dbo.PrjMembers WHERE ProjectId=@id AND Username=@username", new { id, username }, tx);
        Log(db, tx, "Project", id, "MemberRemoved", username, id);
        return Ok_(new { });
    });

    // ---- boards and groups ----
    [HttpGet("boards")]
    public async Task<IActionResult> Boards([FromQuery] int? projectId)
    {
        var all = await SeesAll();
        using var db = Open();
        var rows = db.Query($@"SELECT b.Id id,b.ProjectId projectId,p.Name projectName,p.ProjectNo projectNo,b.Name name,b.Description description,b.DefaultView defaultView,b.Columns columns,b.IsDefault isDefault,
                (SELECT COUNT(*) FROM dbo.PrjTasks t WHERE t.ProjectId=b.ProjectId AND t.Active=1 AND (t.BoardId=b.Id OR (b.IsDefault=1 AND t.BoardId IS NULL))) taskCount
            FROM dbo.PrjBoards b JOIN dbo.PrjProjects p ON p.Id=b.ProjectId WHERE b.Company=@Company AND b.Active=1 AND p.ArchivedAt IS NULL AND {Visible} AND (@projectId IS NULL OR b.ProjectId=@projectId) ORDER BY p.Name,b.IsDefault DESC,b.Name",
            new { Company, Me, all = all ? 1 : 0, projectId });
        return Ok_(rows);
    }
    public sealed record BoardInput(string Name, string? Description, string? DefaultView, string? Columns);
    static readonly string[] Views = ["Table", "Kanban", "Timeline", "Calendar", "Gantt", "Workload"];
    [HttpPost("projects/{id:int}/boards"), RequirePermission("AdvProject.Create")]
    public Task<IActionResult> AddBoard(int id, BoardInput b) => Tx(async (db, tx) =>
    {
        await Project(db, id, true, tx);
        Check(b.DefaultView == null || Views.Contains(b.DefaultView), "Choose a view.");
        var name = Text(b.Name, 120, "Board name", true);
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjBoards WHERE ProjectId=@id AND Name=@name", new { id, name }, tx) == 0, "A board with this name already exists.", 409);
        var bid = db.QuerySingle<int>("INSERT dbo.PrjBoards(Company,ProjectId,Name,Description,DefaultView,Columns,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@id,@name,@d,@v,@c,@Me)",
            new { Company, id, name, d = NullIfBlank(b.Description), v = b.DefaultView ?? "Table", c = NullIfBlank(b.Columns), Me }, tx);
        Log(db, tx, "Board", bid, "Created", name, id);
        return Ok_(new { id = bid });
    });
    [HttpPut("boards/{boardId:int}"), RequirePermission("AdvProject.Edit")]
    public Task<IActionResult> EditBoard(int boardId, BoardInput b) => Tx(async (db, tx) =>
    {
        var pid = db.QuerySingleOrDefault<int?>("SELECT ProjectId FROM dbo.PrjBoards WHERE Id=@boardId AND Company=@Company AND Active=1", new { boardId, Company }, tx);
        Check(pid != null, "Board not found.", 404); await Project(db, pid!.Value, true, tx);
        Check(b.DefaultView == null || Views.Contains(b.DefaultView), "Choose a view.");
        db.Execute("UPDATE dbo.PrjBoards SET Name=@name,Description=@d,DefaultView=ISNULL(@v,DefaultView),Columns=@c WHERE Id=@boardId", new { boardId, name = Text(b.Name, 120, "Board name", true), d = NullIfBlank(b.Description), v = b.DefaultView, c = NullIfBlank(b.Columns) }, tx);
        Log(db, tx, "Board", boardId, "Updated", b.Name, pid);
        return Ok_(new { });
    });
    [HttpDelete("boards/{boardId:int}"), RequirePermission("AdvProject.Delete")]
    public Task<IActionResult> DeleteBoard(int boardId) => Tx(async (db, tx) =>
    {
        var row = db.QuerySingleOrDefault("SELECT ProjectId,IsDefault FROM dbo.PrjBoards WHERE Id=@boardId AND Company=@Company AND Active=1", new { boardId, Company }, tx);
        Check(row != null, "Board not found.", 404); await Project(db, (int)row!.ProjectId, true, tx);
        Check(!(bool)row.IsDefault, "The main board cannot be removed.");
        db.Execute("UPDATE dbo.PrjTasks SET BoardId=NULL WHERE BoardId=@boardId; UPDATE dbo.PrjBoards SET Active=0 WHERE Id=@boardId", new { boardId }, tx);
        Log(db, tx, "Board", boardId, "Archived", null, (int)row.ProjectId);
        return Ok_(new { });
    });

    [HttpGet("projects/{id:int}/groups")]
    public async Task<IActionResult> Groups(int id)
    {
        try { using var db = Open(); await Project(db, id, false);
            return Ok_(db.Query("SELECT g.Id id,g.Name name,g.Color color,g.LinkedStatus linkedStatus,g.SortOrder sortOrder,(SELECT COUNT(*) FROM dbo.PrjTasks t WHERE t.GroupId=g.Id AND t.Active=1) taskCount FROM dbo.PrjGroups g WHERE g.ProjectId=@id AND g.Active=1 ORDER BY g.SortOrder,g.Id", new { id })); }
        catch (WfRule ex) { return Fail(ex.Message, ex.Status); }
    }
    public sealed record GroupInput(string Name, string Color, string? LinkedStatus, int? SortOrder);
    [HttpPost("projects/{id:int}/groups"), RequirePermission("AdvProject.Configure")]
    public Task<IActionResult> AddGroup(int id, GroupInput g) => Tx(async (db, tx) =>
    {
        await Project(db, id, true, tx);
        var name = Text(g.Name, 60, "Group name", true);
        Check(System.Text.RegularExpressions.Regex.IsMatch(g.Color ?? "", "^#[0-9a-fA-F]{6}$"), "Choose a colour.");
        Check(g.LinkedStatus == null || StatusKnown(db, tx, g.LinkedStatus), "The linked status does not exist.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjGroups WHERE ProjectId=@id AND Name=@name", new { id, name }, tx) == 0, "A group with this name already exists.", 409);
        var order = g.SortOrder ?? db.ExecuteScalar<int>("SELECT ISNULL(MAX(SortOrder),-1)+1 FROM dbo.PrjGroups WHERE ProjectId=@id", new { id }, tx);
        var gid = db.QuerySingle<int>("INSERT dbo.PrjGroups(Company,ProjectId,Name,Color,LinkedStatus,SortOrder) OUTPUT inserted.Id VALUES(@Company,@id,@name,@c,@l,@order)", new { Company, id, name, c = g.Color, l = NullIfBlank(g.LinkedStatus), order }, tx);
        Log(db, tx, "Group", gid, "Created", name, id);
        return Ok_(new { id = gid });
    });
    [HttpPut("groups/{groupId:int}"), RequirePermission("AdvProject.Configure")]
    public Task<IActionResult> EditGroup(int groupId, GroupInput g) => Tx(async (db, tx) =>
    {
        var pid = db.QuerySingleOrDefault<int?>("SELECT ProjectId FROM dbo.PrjGroups WHERE Id=@groupId AND Company=@Company AND Active=1", new { groupId, Company }, tx);
        Check(pid != null, "Group not found.", 404); await Project(db, pid!.Value, true, tx);
        Check(System.Text.RegularExpressions.Regex.IsMatch(g.Color ?? "", "^#[0-9a-fA-F]{6}$"), "Choose a colour.");
        Check(g.LinkedStatus == null || StatusKnown(db, tx, g.LinkedStatus), "The linked status does not exist.");
        var name = Text(g.Name, 60, "Group name", true);
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjGroups WHERE ProjectId=@pid AND Name=@name AND Id<>@groupId", new { pid, name, groupId }, tx) == 0, "A group with this name already exists.", 409);
        db.Execute("UPDATE dbo.PrjGroups SET Name=@name,Color=@c,LinkedStatus=@l,SortOrder=ISNULL(@o,SortOrder) WHERE Id=@groupId", new { groupId, name, c = g.Color, l = NullIfBlank(g.LinkedStatus), o = g.SortOrder }, tx);
        Log(db, tx, "Group", groupId, "Updated", name, pid);
        return Ok_(new { });
    });
    [HttpDelete("groups/{groupId:int}"), RequirePermission("AdvProject.Configure")]
    public Task<IActionResult> DeleteGroup(int groupId) => Tx(async (db, tx) =>
    {
        var pid = db.QuerySingleOrDefault<int?>("SELECT ProjectId FROM dbo.PrjGroups WHERE Id=@groupId AND Company=@Company AND Active=1", new { groupId, Company }, tx);
        Check(pid != null, "Group not found.", 404); await Project(db, pid!.Value, true, tx);
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjTasks WHERE GroupId=@groupId AND Active=1", new { groupId }, tx) == 0, "Move the tasks out of this group before removing it.", 409);
        db.Execute("UPDATE dbo.PrjGroups SET Active=0 WHERE Id=@groupId", new { groupId }, tx);
        Log(db, tx, "Group", groupId, "Archived", null, pid);
        return Ok_(new { });
    });

    bool StatusKnown(IDbConnection db, IDbTransaction? tx, string status) =>
        StandardStatuses.Any(s => s.Name == status) || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PrjStatuses WHERE Company=@Company AND Name=@status AND Active=1", new { Company, status }, tx) > 0;
    string StatusKind(IDbConnection db, IDbTransaction? tx, string status) =>
        StandardStatuses.FirstOrDefault(s => s.Name == status).Kind ?? db.QuerySingleOrDefault<string>("SELECT Kind FROM dbo.PrjStatuses WHERE Company=@Company AND Name=@status AND Active=1", new { Company, status }, tx) ?? "Open";
}
