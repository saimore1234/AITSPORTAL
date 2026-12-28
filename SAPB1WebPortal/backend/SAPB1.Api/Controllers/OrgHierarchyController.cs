using System.Data;
using System.Text.Json;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Field;

namespace SAPB1.Api.Controllers;

/// <summary>
/// Organization &amp; project relationship management (Service &gt; Hierarchy).
/// Companies/branches are the existing service customers (SvcCustomers/SvcParent) and projects are the existing project records; only people,
/// departments, contacts, assignments, relationships and their history are new. Writes need Service.Masters (project managers may
/// manage the team of their own projects); everyone else gets a read-only view limited to what they are connected to.
/// </summary>
[ApiController, Authorize, RequirePermission("Service.View"), Route("api/service/org"), ResponseCache(NoStore = true)]
public sealed class OrgHierarchyController(ICompanyContext context, ServiceDelivery delivery) : ControllerBase
{
    string Company => !string.IsNullOrWhiteSpace(context.CompanyCode) ? context.CompanyCode : throw new UnauthorizedAccessException();
    string Me => context.Username;
    static IActionResult Ok2(object data) => new OkObjectResult(ApiResponse<object>.Ok(data));
    static IActionResult Fail(string message, int status = 400) => new ObjectResult(ApiResponse<object>.Fail(message)) { StatusCode = status };
    sealed class Rule(string message) : Exception(message);
    static void Check(bool ok, string message) { if (!ok) throw new Rule(message); }

    static readonly string[] EmpTypes = ["Director", "Department Head", "Senior Manager", "Manager", "Senior Executive", "Executive", "Project Employee", "External Consultant"];
    static readonly string[] Roles = ["Senior Project Manager", "Project Manager", "Site Engineer", "Supervisor", "Contractor", "Consultant", "Team Member", "Site Team"];
    static readonly Regex EmailRx = new(@"^[^@\s]+@[^@\s]+\.[^@\s]+$", RegexOptions.Compiled);
    static readonly Regex PhoneRx = new(@"^[0-9+\-() ]{5,25}$", RegexOptions.Compiled);

    public sealed record Who(bool Manage, int? EmployeeId, string? EmpType, HashSet<int>? Visible);

    async Task<Who> WhoAsync(IDbConnection db)
    {
        var access = await RoleAccessResolver.ResolveAsync(HttpContext);
        var manage = access?.Allows("Service", null, "Masters") == true;
        var me = db.QueryFirstOrDefault<(int Id, string EmpType, int? DepartmentId)?>("SELECT Id,EmpType,DepartmentId FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND PortalUser=@Me", new { Company, Me });
        if (manage || me?.EmpType == "Director") return new(manage, me?.Id, me?.EmpType, null);
        // department head / manager: own department tree and everyone who reports (directly or not) to them; any role: people on their own projects
        var visible = new HashSet<int>();
        if (me != null)
        {
            visible.Add(me.Value.Id);
            foreach (var id in db.Query<int>(@"WITH d AS (SELECT Id FROM dbo.OrgDepartment WHERE Company=@Company AND Deleted=0 AND (HeadEmployeeId=@e OR Id=@dep AND @isHead=1)
UNION ALL SELECT c.Id FROM dbo.OrgDepartment c JOIN d ON c.ParentId=d.Id WHERE c.Deleted=0) SELECT Id FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND DepartmentId IN (SELECT Id FROM d)",
                new { Company, e = me.Value.Id, dep = me.Value.DepartmentId, isHead = me.Value.EmpType == "Department Head" ? 1 : 0 })) visible.Add(id);
            foreach (var id in db.Query<int>(@"WITH r AS (SELECT Id FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND ReportsToId=@e UNION ALL SELECT x.Id FROM dbo.OrgEmployee x JOIN r ON x.ReportsToId=r.Id WHERE x.Deleted=0) SELECT Id FROM r", new { Company, e = me.Value.Id })) visible.Add(id);
            foreach (var id in db.Query<int>(@"SELECT DISTINCT b.EmployeeId FROM dbo.OrgAssignment a JOIN dbo.OrgAssignment b ON b.Company=a.Company AND b.ProjectId=a.ProjectId AND b.Active=1 AND b.EmployeeId IS NOT NULL
WHERE a.Company=@Company AND a.Active=1 AND a.EmployeeId=@e", new { Company, e = me.Value.Id })) visible.Add(id!);
        }
        return new(false, me?.Id, me?.EmpType, visible);
    }

    async Task<IActionResult> Run(Func<IDbConnection, Who, IDbTransaction?, Task<IActionResult>> work, bool write = false, Func<IDbConnection, Who, bool>? allow = null)
    {
        using var db = delivery.Connect();
        if (db.State != ConnectionState.Open) db.Open();
        var who = await WhoAsync(db);
        if (write && !who.Manage && allow?.Invoke(db, who) != true) return Fail("You do not have permission to change the organization structure.", 403);
        IDbTransaction? tx = write ? db.BeginTransaction(IsolationLevel.Serializable) : null;
        try { var r = await work(db, who, tx); if (HttpContext.Items.ContainsKey("org.rollback")) tx?.Rollback(); else tx?.Commit(); return r; }
        catch (Rule e) { tx?.Rollback(); return Fail(e.Message); }
        catch (Microsoft.Data.SqlClient.SqlException e) when (e.Number is 2601 or 2627) { tx?.Rollback(); return Fail("That employee ID, department code or email address is already used."); }
        catch { tx?.Rollback(); throw; }
        finally { tx?.Dispose(); }
    }

    void Log(IDbConnection db, IDbTransaction? tx, string entity, int id, string action, string detail) =>
        db.Execute("INSERT dbo.OrgHistory(Company,Actor,Entity,EntityId,Action,Detail) VALUES(@Company,@Me,@entity,@id,@action,@detail)", new { Company, Me, entity, id, action, detail = detail.Length > 590 ? detail[..590] : detail }, tx);

    static string? Clean(string? s, int max, bool required = false, string label = "Value")
    {
        var v = s?.Trim(); if (string.IsNullOrEmpty(v)) { Check(!required, $"{label} is required."); return null; }
        Check(v.Length <= max, $"{label} must be {max} characters or fewer."); return v;
    }
    static string? Email(string? s, string label) { var v = Clean(s, 320, false, label); Check(v == null || EmailRx.IsMatch(v), $"{label} is not a valid email address."); return v?.ToLowerInvariant(); }
    static string? Phone(string? s, string label) { var v = Clean(s, 40, false, label); Check(v == null || PhoneRx.IsMatch(v), $"{label} is not a valid phone number."); return v; }

    // ------------------------------------------------------------------ reference lists
    [HttpGet("lookups")]
    public Task<IActionResult> Lookups() => Run((db, who, _) =>
    {
        var companies = db.Query("SELECT c.Id id,c.Name name,p.ParentId parentId FROM dbo.SvcCustomers c LEFT JOIN dbo.SvcParent p ON p.Company=c.Company AND p.ChildId=c.Id WHERE c.Company=@Company AND c.Active=1 ORDER BY c.Name", new { Company });
        var categories = db.Query("SELECT Id id,Name name,Builtin builtin FROM dbo.OrgContactCategory WHERE Company=@Company AND Deleted=0 ORDER BY Builtin DESC,Name", new { Company });
        return Task.FromResult(Ok2(new { companies, categories, empTypes = EmpTypes, roles = Roles, manage = who.Manage, me = who.EmployeeId, scoped = who.Visible != null, relTypes = Rel.Types.Select(t => new { t.Key, t.From, to = t.ToType, t.Label, t.NeedsProject }) }));
    });

    // ------------------------------------------------------------------ departments
    public sealed record DeptIn(string? Code, string? Name, int? ParentId, int? CustomerId, int? HeadEmployeeId, string? Email, string? Phone, string? Location, bool? Active);

    [HttpGet("departments")]
    public Task<IActionResult> Departments(string? q, int? customerId, bool includeInactive = true) => Run((db, who, _) =>
    {
        var rows = db.Query(@"SELECT d.Id id,d.Code code,d.Name name,d.ParentId parentId,p.Name parentName,d.CustomerId customerId,c.Name customerName,d.HeadEmployeeId headId,h.FullName headName,d.Email email,d.Phone phone,d.Location location,d.Active active,
 (SELECT COUNT(*) FROM dbo.OrgEmployee e WHERE e.Company=d.Company AND e.DepartmentId=d.Id AND e.Deleted=0 AND e.Active=1) employees
FROM dbo.OrgDepartment d LEFT JOIN dbo.OrgDepartment p ON p.Id=d.ParentId LEFT JOIN dbo.SvcCustomers c ON c.Id=d.CustomerId LEFT JOIN dbo.OrgEmployee h ON h.Id=d.HeadEmployeeId
WHERE d.Company=@Company AND d.Deleted=0 AND (@includeInactive=1 OR d.Active=1) AND (@customerId IS NULL OR d.CustomerId=@customerId)
 AND (@q IS NULL OR d.Name LIKE '%'+@q+'%' OR d.Code LIKE '%'+@q+'%') ORDER BY d.Name", new { Company, q = string.IsNullOrWhiteSpace(q) ? null : q.Trim(), customerId, includeInactive = includeInactive ? 1 : 0 }).ToList();
        return Task.FromResult(Ok2(rows));
    });

    void ValidateDept(IDbConnection db, IDbTransaction tx, DeptIn x, int id, out string code, out string name)
    {
        code = Clean(x.Code, 30, true, "Department code")!.ToUpperInvariant(); name = Clean(x.Name, 160, true, "Department name")!;
        if (x.ParentId != null)
        {
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgDepartment WHERE Company=@Company AND Deleted=0 AND Id=@p", new { Company, p = x.ParentId }, tx) == 1, "Choose an existing parent department.");
            for (int? a = x.ParentId, hops = 0; a != null; a = db.ExecuteScalar<int?>("SELECT ParentId FROM dbo.OrgDepartment WHERE Id=@a", new { a }, tx), hops++)
                Check(a != id && hops < 50, "A department cannot sit under itself or one of its own sub-departments.");
        }
        if (x.CustomerId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcCustomers WHERE Company=@Company AND Id=@c", new { Company, c = x.CustomerId }, tx) == 1, "Choose an existing company or branch.");
        if (x.HeadEmployeeId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND Id=@h", new { Company, h = x.HeadEmployeeId }, tx) == 1, "Choose an existing employee as the department head.");
        Email(x.Email, "Department email"); Phone(x.Phone, "Department phone");
    }

    [HttpPost("departments")]
    public Task<IActionResult> AddDepartment(DeptIn x) => Run((db, who, tx) =>
    {
        ValidateDept(db, tx!, x, 0, out var code, out var name);
        var id = db.ExecuteScalar<int>(@"INSERT dbo.OrgDepartment(Company,Code,Name,ParentId,CustomerId,Email,Phone,Location,Active,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@code,@name,@ParentId,@CustomerId,@e,@p,@l,@a,@Me)",
            new { Company, code, name, x.ParentId, x.CustomerId, e = Email(x.Email, "Email"), p = Phone(x.Phone, "Phone"), l = Clean(x.Location, 200), a = x.Active ?? true, Me }, tx);
        Log(db, tx, "Department", id, "Created", $"{code} · {name}");
        if (x.HeadEmployeeId != null) SetHead(db, tx!, id, x.HeadEmployeeId);
        return Task.FromResult(Ok2(new { id }));
    }, true);

    [HttpPut("departments/{id:int}")]
    public Task<IActionResult> EditDepartment(int id, DeptIn x) => Run((db, who, tx) =>
    {
        var old = db.QueryFirstOrDefault("SELECT Code code,Name name,HeadEmployeeId head,Active active FROM dbo.OrgDepartment WHERE Company=@Company AND Id=@id AND Deleted=0", new { Company, id }, tx) ?? throw new Rule("Department not found.");
        ValidateDept(db, tx!, x, id, out var code, out var name);
        db.Execute(@"UPDATE dbo.OrgDepartment SET Code=@code,Name=@name,ParentId=@ParentId,CustomerId=@CustomerId,Email=@e,Phone=@p,Location=@l,Active=@a,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@id",
            new { Company, id, code, name, x.ParentId, x.CustomerId, e = Email(x.Email, "Email"), p = Phone(x.Phone, "Phone"), l = Clean(x.Location, 200), a = x.Active ?? (bool)old.active, Me }, tx);
        Log(db, tx, "Department", id, (x.Active ?? (bool)old.active) == (bool)old.active ? "Updated" : (x.Active == true ? "Activated" : "Deactivated"), $"{code} · {name}");
        if (x.HeadEmployeeId != (int?)old.head) SetHead(db, tx!, id, x.HeadEmployeeId);
        return Task.FromResult(Ok2(new { id }));
    }, true);

    [HttpDelete("departments/{id:int}")]
    public Task<IActionResult> DeleteDepartment(int id) => Run((db, who, tx) =>
    {
        var n = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@Company AND DepartmentId=@id AND Deleted=0", new { Company, id }, tx);
        var kids = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgDepartment WHERE Company=@Company AND ParentId=@id AND Deleted=0", new { Company, id }, tx);
        Check(n == 0, $"{n} employee(s) still belong to this department. Move them first, or deactivate the department instead.");
        Check(kids == 0, "This department has sub-departments. Move or remove them first.");
        Check(db.Execute("UPDATE dbo.OrgDepartment SET Deleted=1,Active=0,HeadEmployeeId=NULL,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@id AND Deleted=0", new { Company, id, Me }, tx) == 1, "Department not found.");
        Rel.EndAll(db, tx!, Company, Me, "Department", id);
        Log(db, tx, "Department", id, "Deleted", "Soft-deleted; history kept");
        return Task.FromResult(Ok2(new { id }));
    }, true);

    void SetHead(IDbConnection db, IDbTransaction tx, int deptId, int? employeeId)
    {
        db.Execute("UPDATE dbo.OrgDepartment SET HeadEmployeeId=@employeeId WHERE Company=@Company AND Id=@deptId", new { Company, deptId, employeeId }, tx);
        Rel.SetExclusiveTo(db, tx, Company, Me, "ManagesDepartment", "Employee", employeeId, "Department", deptId);
        Log(db, tx, "Department", deptId, "Head changed", employeeId == null ? "No head" : "Head employee #" + employeeId);
    }

    // ------------------------------------------------------------------ employees
    public sealed record EmpIn(string? EmpNo, string? FullName, string? Photo, int? CustomerId, int? BranchId, int? DepartmentId, string? Designation, int? ReportsToId, string? Email, string? AltEmail,
        string? Mobile, string? AltMobile, string? Location, string? EmpType, DateTime? JoinDate, bool? Active, string? PortalUser, string? Remarks);

    static readonly Dictionary<string, string> EmpSort = new(StringComparer.OrdinalIgnoreCase)
    { ["name"] = "e.FullName", ["empNo"] = "e.EmpNo", ["department"] = "d.Name", ["designation"] = "e.Designation", ["company"] = "c.Name", ["type"] = "e.EmpType", ["joined"] = "e.JoinDate" };

    [HttpGet("employees")]
    public Task<IActionResult> Employees(string? q, int? customerId, int? branchId, int? departmentId, string? designation, int? managerId, int? projectId, string? type, string? status, string? sort, bool desc = false, int page = 1, int size = 50) => Run((db, who, _) =>
    {
        size = Math.Clamp(size, 1, 200); page = Math.Max(1, page);
        var order = (sort != null && EmpSort.TryGetValue(sort, out var col) ? col : "e.FullName") + (desc ? " DESC" : "") + ",e.Id";
        var visible = who.Visible?.ToArray();
        var where = @"e.Company=@Company AND e.Deleted=0 AND (@vis=0 OR e.Id IN @visible) AND (@customerId IS NULL OR e.CustomerId=@customerId) AND (@branchId IS NULL OR e.BranchId=@branchId)
 AND (@departmentId IS NULL OR e.DepartmentId=@departmentId) AND (@designation IS NULL OR e.Designation LIKE '%'+@designation+'%') AND (@managerId IS NULL OR e.ReportsToId=@managerId)
 AND (@type IS NULL OR e.EmpType=@type) AND (@status IS NULL OR e.Active=CASE WHEN @status='Active' THEN 1 ELSE 0 END)
 AND (@projectId IS NULL OR EXISTS(SELECT 1 FROM dbo.OrgAssignment a WHERE a.Company=e.Company AND a.EmployeeId=e.Id AND a.ProjectId=@projectId AND a.Active=1))
 AND (@q IS NULL OR e.FullName LIKE '%'+@q+'%' OR e.EmpNo LIKE '%'+@q+'%' OR e.Email LIKE '%'+@q+'%' OR e.Mobile LIKE '%'+@q+'%' OR e.Designation LIKE '%'+@q+'%' OR d.Name LIKE '%'+@q+'%' OR c.Name LIKE '%'+@q+'%'
  OR EXISTS(SELECT 1 FROM dbo.OrgAssignment a JOIN dbo.ProjectRecords pr ON pr.Id=a.ProjectId WHERE a.Company=e.Company AND a.EmployeeId=e.Id AND a.Active=1 AND JSON_VALUE(pr.Payload,'$.name') LIKE '%'+@q+'%'))";
        var p = new { Company, q = string.IsNullOrWhiteSpace(q) ? null : q.Trim(), customerId, branchId, departmentId, designation = string.IsNullOrWhiteSpace(designation) ? null : designation.Trim(), managerId, projectId, type, status,
            vis = visible == null ? 0 : 1, visible = visible is { Length: > 0 } ? visible : [-1], skip = (page - 1) * size, size };
        var from = "FROM dbo.OrgEmployee e LEFT JOIN dbo.OrgDepartment d ON d.Id=e.DepartmentId LEFT JOIN dbo.SvcCustomers c ON c.Id=e.CustomerId LEFT JOIN dbo.OrgEmployee m ON m.Id=e.ReportsToId";
        var total = db.ExecuteScalar<int>($"SELECT COUNT(*) {from} WHERE {where}", p);
        var rows = db.Query($@"SELECT e.Id id,e.EmpNo empNo,e.FullName name,e.Photo photo,e.CustomerId customerId,c.Name customerName,e.BranchId branchId,e.DepartmentId departmentId,d.Name departmentName,e.Designation designation,e.ReportsToId managerId,m.FullName managerName,
 e.Email email,e.AltEmail altEmail,e.Mobile mobile,e.AltMobile altMobile,e.Location location,e.EmpType type,e.JoinDate joinDate,e.Active active,e.PortalUser portalUser,e.Remarks remarks,
 (SELECT COUNT(*) FROM dbo.OrgDepartment h WHERE h.Company=e.Company AND h.HeadEmployeeId=e.Id AND h.Deleted=0) headOf,
 (SELECT STRING_AGG(JSON_VALUE(pr.Payload,'$.name'),', ') FROM dbo.OrgAssignment a JOIN dbo.ProjectRecords pr ON pr.Id=a.ProjectId WHERE a.Company=e.Company AND a.EmployeeId=e.Id AND a.Active=1) projects
 {from} WHERE {where} ORDER BY {order} OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY", p).ToList();
        return Task.FromResult(Ok2(new { total, page, size, rows }));
    });

    (string? Email, string? AltEmail, string? Mobile, string? AltMobile) ValidateEmp(IDbConnection db, IDbTransaction tx, EmpIn x, int id, out string empNo, out string name, out string type)
    {
        empNo = Clean(x.EmpNo, 30, true, "Employee ID")!; name = Clean(x.FullName, 200, true, "Full name")!;
        type = Clean(x.EmpType, 40) ?? "Executive"; Check(EmpTypes.Contains(type), "Choose a valid employee type.");
        var email = Email(x.Email, "Official email"); var alt = Email(x.AltEmail, "Alternate email"); var mob = Phone(x.Mobile, "Mobile number"); var altm = Phone(x.AltMobile, "Alternate contact number");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND EmpNo=@empNo AND Id<>@id", new { Company, empNo, id }, tx) == 0, $"Employee ID {empNo} is already used.");
        Check(email == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND Email=@email AND Id<>@id", new { Company, email, id }, tx) == 0, $"The email address {email} is already used by another employee.");
        Check(x.Photo == null || x.Photo.Length <= 400_000, "The profile photo is too large (limit about 300 KB).");
        Check(x.Photo == null || x.Photo.StartsWith("data:image/"), "The profile photo must be an image.");
        Check(x.JoinDate == null || x.JoinDate.Value.Date <= DateTime.Today.AddYears(1), "Check the joining date.");
        if (x.DepartmentId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgDepartment WHERE Company=@Company AND Deleted=0 AND Id=@d", new { Company, d = x.DepartmentId }, tx) == 1, "Choose an existing department.");
        foreach (var c in new[] { x.CustomerId, x.BranchId }.Where(c => c != null))
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcCustomers WHERE Company=@Company AND Id=@c", new { Company, c }, tx) == 1, "Choose an existing company or branch.");
        if (x.ReportsToId != null)
        {
            Check(x.ReportsToId != id || id == 0, "An employee cannot report to themselves.");
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND Id=@m", new { Company, m = x.ReportsToId }, tx) == 1, "Choose an existing reporting manager.");
            if (id != 0) NoLoop(db, tx, id, x.ReportsToId.Value);
        }
        if (!string.IsNullOrWhiteSpace(x.PortalUser))
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND PortalUser=@u AND Id<>@id", new { Company, u = x.PortalUser!.Trim(), id }, tx) == 0, "That portal login is already linked to another employee.");
        return (email, alt, mob, altm);
    }

    internal static void NoLoop(IDbConnection db, IDbTransaction? tx, int employee, int newManager)
    {
        var seen = new HashSet<int> { employee };
        for (int? a = newManager; a != null; a = db.ExecuteScalar<int?>("SELECT ReportsToId FROM dbo.OrgEmployee WHERE Id=@a", new { a }, tx))
            Check(seen.Add(a.Value), "That reporting line would be circular: the chosen manager already reports (directly or indirectly) to this employee.");
    }

    [HttpPost("employees")]
    public Task<IActionResult> AddEmployee(EmpIn x) => Run((db, who, tx) =>
    {
        var (email, alt, mob, altm) = ValidateEmp(db, tx!, x, 0, out var empNo, out var name, out var type);
        var id = db.ExecuteScalar<int>(@"INSERT dbo.OrgEmployee(Company,EmpNo,FullName,Photo,CustomerId,BranchId,DepartmentId,Designation,Email,AltEmail,Mobile,AltMobile,Location,EmpType,JoinDate,Active,PortalUser,Remarks,CreatedBy)
 OUTPUT inserted.Id VALUES(@Company,@empNo,@name,@Photo,@CustomerId,@BranchId,@DepartmentId,@d,@email,@alt,@mob,@altm,@l,@type,@JoinDate,@a,@pu,@r,@Me)",
            new { Company, empNo, name, x.Photo, x.CustomerId, x.BranchId, x.DepartmentId, d = Clean(x.Designation, 160), email, alt, mob, altm, l = Clean(x.Location, 200), type, x.JoinDate, a = x.Active ?? true, pu = Clean(x.PortalUser, 256), r = Clean(x.Remarks, 1000), Me }, tx);
        Log(db, tx, "Employee", id, "Created", $"{empNo} · {name}");
        if (x.DepartmentId != null) Rel.SetExclusiveFrom(db, tx!, Company, Me, "BelongsToDepartment", "Employee", id, "Department", x.DepartmentId);
        if (x.CustomerId != null) Rel.SetExclusiveFrom(db, tx!, Company, Me, "BelongsToCompany", "Employee", id, "Company", x.CustomerId);
        if (x.ReportsToId != null) SetManager(db, tx!, id, x.ReportsToId);
        return Task.FromResult(Ok2(new { id }));
    }, true);

    void SetManager(IDbConnection db, IDbTransaction tx, int id, int? manager)
    {
        var before = db.ExecuteScalar<int?>("SELECT ReportsToId FROM dbo.OrgEmployee WHERE Id=@id", new { id }, tx);
        db.Execute("UPDATE dbo.OrgEmployee SET ReportsToId=@manager WHERE Company=@Company AND Id=@id", new { Company, id, manager }, tx);
        Rel.SetExclusiveFrom(db, tx, Company, Me, "ReportsTo", "Employee", id, "Employee", manager);
        Log(db, tx, "Employee", id, "Reporting manager changed", $"{(before == null ? "none" : "#" + before)} → {(manager == null ? "none" : "#" + manager)}");
    }

    [HttpPut("employees/{id:int}")]
    public Task<IActionResult> EditEmployee(int id, EmpIn x) => Run((db, who, tx) =>
    {
        var old = db.QueryFirstOrDefault("SELECT DepartmentId dep,CustomerId cust,ReportsToId mgr,Active active,PortalUser pu FROM dbo.OrgEmployee WHERE Company=@Company AND Id=@id AND Deleted=0", new { Company, id }, tx) ?? throw new Rule("Employee not found.");
        var (email, alt, mob, altm) = ValidateEmp(db, tx!, x, id, out var empNo, out var name, out var type);
        db.Execute(@"UPDATE dbo.OrgEmployee SET EmpNo=@empNo,FullName=@name,Photo=@Photo,CustomerId=@CustomerId,BranchId=@BranchId,DepartmentId=@DepartmentId,Designation=@d,Email=@email,AltEmail=@alt,Mobile=@mob,AltMobile=@altm,Location=@l,EmpType=@type,
 JoinDate=@JoinDate,Active=@a,PortalUser=@pu,Remarks=@r,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@id",
            new { Company, id, empNo, name, x.Photo, x.CustomerId, x.BranchId, x.DepartmentId, d = Clean(x.Designation, 160), email, alt, mob, altm, l = Clean(x.Location, 200), type, x.JoinDate, a = x.Active ?? (bool)old.active, pu = Clean(x.PortalUser, 256), r = Clean(x.Remarks, 1000), Me }, tx);
        Log(db, tx, "Employee", id, "Updated", $"{empNo} · {name}");
        if (x.DepartmentId != (int?)old.dep) { Rel.SetExclusiveFrom(db, tx!, Company, Me, "BelongsToDepartment", "Employee", id, "Department", x.DepartmentId); Log(db, tx, "Employee", id, "Department changed", $"{old.dep} → {x.DepartmentId}"); }
        if (x.CustomerId != (int?)old.cust) Rel.SetExclusiveFrom(db, tx!, Company, Me, "BelongsToCompany", "Employee", id, "Company", x.CustomerId);
        if (x.ReportsToId != (int?)old.mgr) SetManager(db, tx!, id, x.ReportsToId);
        return Task.FromResult(Ok2(new { id }));
    }, true);

    public sealed record ManagerIn(int? ManagerId);
    /// <summary>Reassign the reporting manager only (keeps history). Circular lines are refused.</summary>
    [HttpPost("employees/{id:int}/manager")]
    public Task<IActionResult> Reassign(int id, ManagerIn x) => Run((db, who, tx) =>
    {
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@Company AND Id=@id AND Deleted=0", new { Company, id }, tx) == 1, "Employee not found.");
        if (x.ManagerId != null)
        {
            Check(x.ManagerId != id, "An employee cannot report to themselves.");
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@Company AND Id=@m AND Deleted=0 AND Active=1", new { Company, m = x.ManagerId }, tx) == 1, "Choose an existing active manager.");
            NoLoop(db, tx, id, x.ManagerId.Value);
        }
        SetManager(db, tx!, id, x.ManagerId);
        return Task.FromResult(Ok2(new { id }));
    }, true);

    [HttpDelete("employees/{id:int}")]
    public Task<IActionResult> DeleteEmployee(int id) => Run((db, who, tx) =>
    {
        var reports = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@Company AND ReportsToId=@id AND Deleted=0", new { Company, id }, tx);
        Check(reports == 0, $"{reports} employee(s) report to this person. Reassign them first, or deactivate the employee instead.");
        var heads = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgDepartment WHERE Company=@Company AND HeadEmployeeId=@id AND Deleted=0", new { Company, id }, tx);
        Check(heads == 0, "This employee is a department head. Choose another head first.");
        Check(db.Execute("UPDATE dbo.OrgEmployee SET Deleted=1,Active=0,ReportsToId=NULL,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@id AND Deleted=0", new { Company, id, Me }, tx) == 1, "Employee not found.");
        db.Execute("UPDATE dbo.OrgAssignment SET Active=0,EndDate=ISNULL(EndDate,CAST(SYSUTCDATETIME() AS date)) WHERE Company=@Company AND EmployeeId=@id AND Active=1", new { Company, id }, tx);
        Rel.EndAll(db, tx!, Company, Me, "Employee", id);
        Log(db, tx, "Employee", id, "Deleted", "Soft-deleted; history kept");
        return Task.FromResult(Ok2(new { id }));
    }, true);

    /// <summary>Complete picture of one person: reporting chain, direct reports, projects (current and past), relationships and history.</summary>
    [HttpGet("employees/{id:int}")]
    public Task<IActionResult> Employee(int id) => Run((db, who, _) =>
    {
        if (who.Visible != null && !who.Visible.Contains(id)) return Task.FromResult(Fail("You can only open people in your own department or projects.", 403));
        var e = db.QueryFirstOrDefault(@"SELECT e.Id id,e.EmpNo empNo,e.FullName name,e.Photo photo,e.CustomerId customerId,c.Name customerName,e.BranchId branchId,b.Name branchName,e.DepartmentId departmentId,d.Name departmentName,e.Designation designation,
 e.ReportsToId managerId,m.FullName managerName,e.Email email,e.AltEmail altEmail,e.Mobile mobile,e.AltMobile altMobile,e.Location location,e.EmpType type,e.JoinDate joinDate,e.Active active,e.PortalUser portalUser,e.Remarks remarks
 FROM dbo.OrgEmployee e LEFT JOIN dbo.OrgDepartment d ON d.Id=e.DepartmentId LEFT JOIN dbo.SvcCustomers c ON c.Id=e.CustomerId LEFT JOIN dbo.SvcCustomers b ON b.Id=e.BranchId LEFT JOIN dbo.OrgEmployee m ON m.Id=e.ReportsToId
 WHERE e.Company=@Company AND e.Id=@id AND e.Deleted=0", new { Company, id });
        if (e == null) return Task.FromResult(Fail("Employee not found.", 404));
        var chain = db.Query(@"WITH up AS (SELECT Id,FullName,Designation,ReportsToId,0 lvl FROM dbo.OrgEmployee WHERE Id=(SELECT ReportsToId FROM dbo.OrgEmployee WHERE Id=@id) UNION ALL SELECT x.Id,x.FullName,x.Designation,x.ReportsToId,u.lvl+1 FROM dbo.OrgEmployee x JOIN up u ON x.Id=u.ReportsToId WHERE u.lvl<20)
 SELECT Id id,FullName name,Designation designation FROM up ORDER BY lvl", new { id });
        var reports = db.Query("SELECT Id id,FullName name,Designation designation,Email email,Mobile mobile FROM dbo.OrgEmployee WHERE Company=@Company AND ReportsToId=@id AND Deleted=0 ORDER BY FullName", new { Company, id });
        var projects = db.Query(@"SELECT a.Id id,a.ProjectId projectId,JSON_VALUE(pr.Payload,'$.name') project,JSON_VALUE(pr.Payload,'$.customer') customer,a.Role role,a.StartDate startDate,a.EndDate endDate,a.Active active,
 pm.FullName under FROM dbo.OrgAssignment a JOIN dbo.ProjectRecords pr ON pr.Id=a.ProjectId LEFT JOIN dbo.OrgAssignment pa ON pa.Id=a.ParentAssignmentId LEFT JOIN dbo.OrgEmployee pm ON pm.Id=pa.EmployeeId
 WHERE a.Company=@Company AND a.EmployeeId=@id ORDER BY a.Active DESC,a.StartDate DESC", new { Company, id });
        var heads = db.Query("SELECT Id id,Name name FROM dbo.OrgDepartment WHERE Company=@Company AND HeadEmployeeId=@id AND Deleted=0", new { Company, id });
        var rels = RelRows(db, "Employee", id);
        var history = db.Query("SELECT TOP 60 At at,Actor actor,Action action,Detail detail FROM dbo.OrgHistory WHERE Company=@Company AND Entity='Employee' AND EntityId=@id ORDER BY Id DESC", new { Company, id });
        return Task.FromResult(Ok2(new { employee = e, chain, reports, projects, headOf = heads, relationships = rels, history }));
    });

    // ------------------------------------------------------------------ contacts
    public sealed record CatIn(string? Name);
    [HttpPost("contact-categories")]
    public Task<IActionResult> AddCategory(CatIn x) => Run((db, who, tx) =>
    {
        var n = Clean(x.Name, 100, true, "Category name")!;
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgContactCategory WHERE Company=@Company AND Name=@n AND Deleted=0", new { Company, n }, tx) == 0, "That category already exists.");
        var id = db.ExecuteScalar<int>("INSERT dbo.OrgContactCategory(Company,Name) OUTPUT inserted.Id VALUES(@Company,@n)", new { Company, n }, tx);
        Log(db, tx, "Category", id, "Created", n);
        return Task.FromResult(Ok2(new { id }));
    }, true);

    [HttpDelete("contact-categories/{id:int}")]
    public Task<IActionResult> DeleteCategory(int id) => Run((db, who, tx) =>
    {
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgContact WHERE Company=@Company AND CategoryId=@id AND Deleted=0", new { Company, id }, tx) == 0, "Contacts still use this category.");
        Check(db.Execute("UPDATE dbo.OrgContactCategory SET Deleted=1 WHERE Company=@Company AND Id=@id AND Builtin=0 AND Deleted=0", new { Company, id }, tx) == 1, "Built-in categories cannot be removed.");
        return Task.FromResult(Ok2(new { id }));
    }, true);

    public sealed record ContactIn(int? CustomerId, int? CategoryId, string? Name, string? Designation, string? Email, string? Phone, string? Remarks, bool? Active);

    [HttpGet("contacts")]
    public Task<IActionResult> Contacts(string? q, int? customerId, int? categoryId, int? projectId, string? status) => Run((db, who, _) =>
    {
        var rows = db.Query(@"SELECT k.Id id,k.CustomerId customerId,c.Name customerName,k.CategoryId categoryId,t.Name category,k.Name name,k.Designation designation,k.Email email,k.Phone phone,k.Remarks remarks,k.Active active,
 (SELECT STRING_AGG(JSON_VALUE(pr.Payload,'$.name'),', ') FROM dbo.OrgAssignment a JOIN dbo.ProjectRecords pr ON pr.Id=a.ProjectId WHERE a.Company=k.Company AND a.ContactId=k.Id AND a.Active=1) projects
FROM dbo.OrgContact k JOIN dbo.OrgContactCategory t ON t.Id=k.CategoryId LEFT JOIN dbo.SvcCustomers c ON c.Id=k.CustomerId
WHERE k.Company=@Company AND k.Deleted=0 AND (@customerId IS NULL OR k.CustomerId=@customerId) AND (@categoryId IS NULL OR k.CategoryId=@categoryId) AND (@status IS NULL OR k.Active=CASE WHEN @status='Active' THEN 1 ELSE 0 END)
 AND (@projectId IS NULL OR EXISTS(SELECT 1 FROM dbo.OrgAssignment a WHERE a.Company=k.Company AND a.ContactId=k.Id AND a.ProjectId=@projectId AND a.Active=1))
 AND (@q IS NULL OR k.Name LIKE '%'+@q+'%' OR k.Email LIKE '%'+@q+'%' OR k.Phone LIKE '%'+@q+'%' OR c.Name LIKE '%'+@q+'%' OR t.Name LIKE '%'+@q+'%') ORDER BY c.Name,t.Name,k.Name",
            new { Company, q = string.IsNullOrWhiteSpace(q) ? null : q.Trim(), customerId, categoryId, projectId, status }).ToList();
        return Task.FromResult(Ok2(rows));
    });

    (string? email, string? phone) ValidateContact(IDbConnection db, IDbTransaction tx, ContactIn x, out string name)
    {
        name = Clean(x.Name, 200, true, "Contact person name")!;
        Check(x.CategoryId != null && db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgContactCategory WHERE Company=@Company AND Id=@c AND Deleted=0", new { Company, c = x.CategoryId }, tx) == 1, "Choose a contact category.");
        if (x.CustomerId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcCustomers WHERE Company=@Company AND Id=@c", new { Company, c = x.CustomerId }, tx) == 1, "Choose an existing company.");
        var email = Email(x.Email, "Email"); var phone = Phone(x.Phone, "Contact number");
        Check(email != null || phone != null, "Enter an email address or a contact number.");
        return (email, phone);
    }

    [HttpPost("contacts")]
    public Task<IActionResult> AddContact(ContactIn x) => Run((db, who, tx) =>
    {
        var (email, phone) = ValidateContact(db, tx!, x, out var name);
        var id = db.ExecuteScalar<int>("INSERT dbo.OrgContact(Company,CustomerId,CategoryId,Name,Designation,Email,Phone,Remarks,Active,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@CustomerId,@CategoryId,@name,@d,@email,@phone,@r,@a,@Me)",
            new { Company, x.CustomerId, x.CategoryId, name, d = Clean(x.Designation, 160), email, phone, r = Clean(x.Remarks, 1000), a = x.Active ?? true, Me }, tx);
        Log(db, tx, "Contact", id, "Created", name);
        return Task.FromResult(Ok2(new { id }));
    }, true);

    [HttpPut("contacts/{id:int}")]
    public Task<IActionResult> EditContact(int id, ContactIn x) => Run((db, who, tx) =>
    {
        var (email, phone) = ValidateContact(db, tx!, x, out var name);
        Check(db.Execute(@"UPDATE dbo.OrgContact SET CustomerId=@CustomerId,CategoryId=@CategoryId,Name=@name,Designation=@d,Email=@email,Phone=@phone,Remarks=@r,Active=ISNULL(@a,Active),Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME()
 WHERE Company=@Company AND Id=@id AND Deleted=0", new { Company, id, x.CustomerId, x.CategoryId, name, d = Clean(x.Designation, 160), email, phone, r = Clean(x.Remarks, 1000), a = x.Active, Me }, tx) == 1, "Contact not found.");
        Log(db, tx, "Contact", id, "Updated", name);
        return Task.FromResult(Ok2(new { id }));
    }, true);

    [HttpDelete("contacts/{id:int}")]
    public Task<IActionResult> DeleteContact(int id) => Run((db, who, tx) =>
    {
        Check(db.Execute("UPDATE dbo.OrgContact SET Deleted=1,Active=0,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@id AND Deleted=0", new { Company, id, Me }, tx) == 1, "Contact not found.");
        db.Execute("UPDATE dbo.OrgAssignment SET Active=0,EndDate=ISNULL(EndDate,CAST(SYSUTCDATETIME() AS date)) WHERE Company=@Company AND ContactId=@id AND Active=1", new { Company, id }, tx);
        Rel.EndAll(db, tx!, Company, Me, "Contact", id);
        Log(db, tx, "Contact", id, "Deleted", "Soft-deleted; history kept");
        return Task.FromResult(Ok2(new { id }));
    }, true);

    // ------------------------------------------------------------------ projects and team assignments
    const string ProjectSql = @"SELECT p.Id id,'PRJ-'+RIGHT('0000'+CAST(p.Id AS varchar(10)),4) code,JSON_VALUE(p.Payload,'$.name') name,JSON_VALUE(p.Payload,'$.customer') customer,JSON_VALUE(p.Payload,'$.location') location,
 JSON_VALUE(p.Payload,'$.start') startDate,JSON_VALUE(p.Payload,'$.due') endDate,ISNULL(JSON_VALUE(p.Payload,'$.status'),'Open') status,JSON_VALUE(p.Payload,'$.manager') manager,
 (SELECT TOP 1 e.FullName FROM dbo.OrgAssignment a JOIN dbo.OrgEmployee e ON e.Id=a.EmployeeId WHERE a.Company=p.Company AND a.ProjectId=p.Id AND a.Active=1 AND a.Role='Senior Project Manager') seniorPm,
 (SELECT TOP 1 e.FullName FROM dbo.OrgAssignment a JOIN dbo.OrgEmployee e ON e.Id=a.EmployeeId WHERE a.Company=p.Company AND a.ProjectId=p.Id AND a.Active=1 AND a.Role='Project Manager') pm,
 (SELECT COUNT(*) FROM dbo.OrgAssignment a WHERE a.Company=p.Company AND a.ProjectId=p.Id AND a.Active=1 AND a.EmployeeId IS NOT NULL) team,
 (SELECT COUNT(*) FROM dbo.OrgAssignment a WHERE a.Company=p.Company AND a.ProjectId=p.Id AND a.Active=1 AND a.ContactId IS NOT NULL) contacts,
 (SELECT COUNT(*) FROM dbo.OrgAssignment a WHERE a.Company=p.Company AND a.ProjectId=p.Id AND a.Active=1 AND a.Role='Contractor') contractors
 FROM dbo.ProjectRecords p WHERE p.Company=@Company AND p.Kind='project' AND p.Archived=0";

    [HttpGet("projects")]
    public Task<IActionResult> Projects(string? q, string? status) => Run((db, who, _) =>
    {
        var rows = db.Query(ProjectSql + " AND (@q IS NULL OR JSON_VALUE(p.Payload,'$.name') LIKE '%'+@q+'%' OR JSON_VALUE(p.Payload,'$.customer') LIKE '%'+@q+'%') AND (@status IS NULL OR ISNULL(JSON_VALUE(p.Payload,'$.status'),'Open')=@status) ORDER BY p.Id DESC",
            new { Company, q = string.IsNullOrWhiteSpace(q) ? null : q.Trim(), status }).ToList();
        if (who.Visible != null)
        {
            var mine = db.Query<int>("SELECT DISTINCT ProjectId FROM dbo.OrgAssignment WHERE Company=@Company AND Active=1 AND EmployeeId=@e", new { Company, e = who.EmployeeId }).ToHashSet();
            rows = rows.Where(r => mine.Contains((int)r.id)).ToList();
        }
        return Task.FromResult(Ok2(rows));
    });

    [HttpGet("projects/{id:int}")]
    public Task<IActionResult> Project(int id, bool history = false) => Run((db, who, _) =>
    {
        var p = db.QueryFirstOrDefault(ProjectSql + " AND p.Id=@id", new { Company, id });
        if (p == null) return Task.FromResult(Fail("Project not found.", 404));
        var team = db.Query(@"SELECT a.Id id,a.EmployeeId employeeId,a.ContactId contactId,ISNULL(e.FullName,k.Name) name,a.Role role,a.ParentAssignmentId parentId,a.StartDate startDate,a.EndDate endDate,a.Active active,a.Notes notes,
 ISNULL(e.Designation,k.Designation) designation,ISNULL(e.Email,k.Email) email,ISNULL(e.Mobile,k.Phone) phone,e.Photo photo,CASE WHEN a.EmployeeId IS NULL THEN 'Contact' ELSE 'Employee' END kind,t.Name category,
 (SELECT COUNT(DISTINCT x.ProjectId) FROM dbo.OrgAssignment x WHERE x.Company=a.Company AND x.Active=1 AND ((a.EmployeeId IS NOT NULL AND x.EmployeeId=a.EmployeeId) OR (a.ContactId IS NOT NULL AND x.ContactId=a.ContactId))) projectCount
 FROM dbo.OrgAssignment a LEFT JOIN dbo.OrgEmployee e ON e.Id=a.EmployeeId LEFT JOIN dbo.OrgContact k ON k.Id=a.ContactId LEFT JOIN dbo.OrgContactCategory t ON t.Id=k.CategoryId
 WHERE a.Company=@Company AND a.ProjectId=@id AND (@history=1 OR a.Active=1) ORDER BY a.Active DESC,CASE a.Role WHEN 'Senior Project Manager' THEN 0 WHEN 'Project Manager' THEN 1 ELSE 2 END,ISNULL(e.FullName,k.Name)", new { Company, id, history = history ? 1 : 0 }).ToList();
        return Task.FromResult(Ok2(new { project = p, team, canManage = who.Manage || CanManageProject(db, who, id) }));
    });

    bool CanManageProject(IDbConnection db, Who who, int projectId) => who.EmployeeId != null && db.ExecuteScalar<int>(
        "SELECT COUNT(*) FROM dbo.OrgAssignment WHERE Company=@Company AND ProjectId=@projectId AND EmployeeId=@e AND Active=1 AND Role IN ('Senior Project Manager','Project Manager')", new { Company, projectId, e = who.EmployeeId }) > 0;

    public sealed record AsgIn(int ProjectId, int? EmployeeId, int? ContactId, string? Role, int? ParentAssignmentId, DateTime? StartDate, DateTime? EndDate, string? Notes);

    int AddAssignment(IDbConnection db, IDbTransaction tx, AsgIn x)
    {
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.ProjectRecords WHERE Company=@Company AND Id=@p AND Kind='project'", new { Company, p = x.ProjectId }, tx) == 1, "Choose an existing project.");
        Check((x.EmployeeId == null) != (x.ContactId == null), "Choose either an employee or an external contact.");
        var role = Clean(x.Role, 60, true, "Role")!; Check(Roles.Contains(role), "Choose a valid project role.");
        if (x.EmployeeId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@Company AND Id=@e AND Deleted=0 AND Active=1", new { Company, e = x.EmployeeId }, tx) == 1, "Choose an active employee.");
        else Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgContact WHERE Company=@Company AND Id=@c AND Deleted=0 AND Active=1", new { Company, c = x.ContactId }, tx) == 1, "Choose an active contact.");
        Check(x.EndDate == null || x.StartDate == null || x.EndDate >= x.StartDate, "The end date cannot be before the start date.");
        if (x.ParentAssignmentId != null)
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgAssignment WHERE Company=@Company AND Id=@a AND ProjectId=@p AND Active=1 AND EmployeeId IS NOT NULL", new { Company, a = x.ParentAssignmentId, p = x.ProjectId }, tx) == 1, "The person this role reports to must be an employee on the same project.");
        // the same person may hold several roles, but not the same role twice on one project
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgAssignment WHERE Company=@Company AND ProjectId=@p AND Role=@role AND Active=1 AND ((@e IS NOT NULL AND EmployeeId=@e) OR (@c IS NOT NULL AND ContactId=@c))", new { Company, p = x.ProjectId, role, e = x.EmployeeId, c = x.ContactId }, tx) == 0, "That person already has this role on the project.");
        var id = db.ExecuteScalar<int>(@"INSERT dbo.OrgAssignment(Company,ProjectId,EmployeeId,ContactId,Role,ParentAssignmentId,StartDate,EndDate,Notes,CreatedBy) OUTPUT inserted.Id
 VALUES(@Company,@ProjectId,@EmployeeId,@ContactId,@role,@ParentAssignmentId,ISNULL(@StartDate,CAST(SYSUTCDATETIME() AS date)),@EndDate,@n,@Me)", new { Company, x.ProjectId, x.EmployeeId, x.ContactId, role, x.ParentAssignmentId, x.StartDate, x.EndDate, n = Clean(x.Notes, 400), Me }, tx);
        var type = role is "Senior Project Manager" or "Project Manager" ? "ManagesProject" : "AssignedToProject";
        Rel.Add(db, tx, Company, Me, type, x.EmployeeId != null ? "Employee" : "Contact", (x.EmployeeId ?? x.ContactId)!.Value, "Project", x.ProjectId, x.ProjectId, role);
        Log(db, tx, "Project", x.ProjectId, "Assigned", $"{(x.EmployeeId != null ? "Employee #" + x.EmployeeId : "Contact #" + x.ContactId)} as {role}");
        return id;
    }

    [HttpPost("assignments")]
    public Task<IActionResult> Assign(AsgIn x) => Run((db, who, tx) => Task.FromResult(Ok2(new { id = AddAssignment(db, tx!, x) })), true, (db, who) => CanManageProject(db, who, int.TryParse(Request.Query["p"], out var p) ? p : 0));

    public sealed record AsgEdit(string? Role, int? ParentAssignmentId, DateTime? StartDate, DateTime? EndDate, string? Notes, bool? Active);
    [HttpPut("assignments/{id:int}")]
    public Task<IActionResult> EditAssignment(int id, AsgEdit x) => Run((db, who, tx) =>
    {
        var a = db.QueryFirstOrDefault("SELECT ProjectId p,Role role,EmployeeId e,ContactId c,Active active FROM dbo.OrgAssignment WHERE Company=@Company AND Id=@id", new { Company, id }, tx) ?? throw new Rule("Assignment not found.");
        Check(who.Manage || CanManageProject(db, who, (int)a.p), "Only an administrator or the project's manager can change this team.");
        var role = Clean(x.Role, 60) ?? (string)a.role; Check(Roles.Contains(role), "Choose a valid project role.");
        if (x.ParentAssignmentId != null)
        {
            Check(x.ParentAssignmentId != id, "A role cannot report to itself.");
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgAssignment WHERE Company=@Company AND Id=@a AND ProjectId=@p AND Active=1 AND EmployeeId IS NOT NULL", new { Company, a = x.ParentAssignmentId, p = (int)a.p }, tx) == 1, "The person this role reports to must be an employee on the same project.");
            var seen = new HashSet<int> { id };
            for (int? n = x.ParentAssignmentId; n != null; n = db.ExecuteScalar<int?>("SELECT ParentAssignmentId FROM dbo.OrgAssignment WHERE Id=@n", new { n }, tx)) Check(seen.Add(n.Value), "That project reporting line would be circular.");
        }
        var active = x.Active ?? (bool)a.active;
        var end = x.EndDate ?? (!active && (bool)a.active ? DateTime.Today : (DateTime?)null);
        db.Execute(@"UPDATE dbo.OrgAssignment SET Role=@role,ParentAssignmentId=@par,StartDate=ISNULL(@StartDate,StartDate),EndDate=@end,Notes=@n,Active=@active,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@id",
            new { Company, id, role, par = x.ParentAssignmentId, x.StartDate, end, n = Clean(x.Notes, 400), active, Me }, tx);
        if (!active && (bool)a.active) Rel.EndProject(db, tx!, Company, Me, (int?)a.e != null ? "Employee" : "Contact", (int)(a.e ?? a.c), (int)a.p);
        Log(db, tx, "Project", (int)a.p, active ? "Assignment changed" : "Assignment ended", $"#{id} · {role}");
        return Task.FromResult(Ok2(new { id }));
    }, true, (db, who) => true);

    [HttpDelete("assignments/{id:int}")]
    public Task<IActionResult> EndAssignment(int id) => EditAssignment(id, new AsgEdit(null, null, null, null, null, false));

    // ------------------------------------------------------------------ relationships
    IEnumerable<dynamic> RelRows(IDbConnection db, string type, int id) => db.Query(@"SELECT r.Id id,r.FromType fromType,r.FromId fromId,r.ToType toType,r.ToId toId,r.RelType relType,r.ProjectId projectId,r.StartDate startDate,r.EndDate endDate,r.Active active,r.Notes notes,r.CreatedBy createdBy,
 CASE r.FromType WHEN 'Employee' THEN fe.FullName WHEN 'Contact' THEN fc.Name WHEN 'Department' THEN fd.Name ELSE fx.Name END fromName,
 CASE r.ToType WHEN 'Employee' THEN te.FullName WHEN 'Contact' THEN tc.Name WHEN 'Department' THEN td.Name WHEN 'Project' THEN JSON_VALUE(tp.Payload,'$.name') ELSE tx.Name END toName
 FROM dbo.OrgRelationship r
 LEFT JOIN dbo.OrgEmployee fe ON r.FromType='Employee' AND fe.Id=r.FromId LEFT JOIN dbo.OrgContact fc ON r.FromType='Contact' AND fc.Id=r.FromId LEFT JOIN dbo.OrgDepartment fd ON r.FromType='Department' AND fd.Id=r.FromId LEFT JOIN dbo.SvcCustomers fx ON r.FromType='Company' AND fx.Id=r.FromId
 LEFT JOIN dbo.OrgEmployee te ON r.ToType='Employee' AND te.Id=r.ToId LEFT JOIN dbo.OrgContact tc ON r.ToType='Contact' AND tc.Id=r.ToId LEFT JOIN dbo.OrgDepartment td ON r.ToType='Department' AND td.Id=r.ToId
 LEFT JOIN dbo.ProjectRecords tp ON r.ToType='Project' AND tp.Id=r.ToId LEFT JOIN dbo.SvcCustomers tx ON r.ToType='Company' AND tx.Id=r.ToId
 WHERE r.Company=@Company AND ((r.FromType=@type AND r.FromId=@id) OR (r.ToType=@type AND r.ToId=@id)) ORDER BY r.Active DESC,r.Id DESC", new { Company, type, id });

    [HttpGet("relationships")]
    public Task<IActionResult> Relationships(string? type, int? id, string? relType, string? status, int take = 300) => Run((db, who, _) =>
    {
        take = Math.Clamp(take, 1, 1000);
        var rows = (type != null && id != null ? RelRows(db, type, id.Value) : db.Query(@"SELECT TOP (@take) r.Id id,r.FromType fromType,r.FromId fromId,r.ToType toType,r.ToId toId,r.RelType relType,r.ProjectId projectId,r.StartDate startDate,r.EndDate endDate,r.Active active,r.Notes notes,r.CreatedBy createdBy,
 CASE r.FromType WHEN 'Employee' THEN fe.FullName WHEN 'Contact' THEN fc.Name WHEN 'Department' THEN fd.Name ELSE fx.Name END fromName,
 CASE r.ToType WHEN 'Employee' THEN te.FullName WHEN 'Contact' THEN tc.Name WHEN 'Department' THEN td.Name WHEN 'Project' THEN JSON_VALUE(tp.Payload,'$.name') ELSE tx.Name END toName
 FROM dbo.OrgRelationship r
 LEFT JOIN dbo.OrgEmployee fe ON r.FromType='Employee' AND fe.Id=r.FromId LEFT JOIN dbo.OrgContact fc ON r.FromType='Contact' AND fc.Id=r.FromId LEFT JOIN dbo.OrgDepartment fd ON r.FromType='Department' AND fd.Id=r.FromId LEFT JOIN dbo.SvcCustomers fx ON r.FromType='Company' AND fx.Id=r.FromId
 LEFT JOIN dbo.OrgEmployee te ON r.ToType='Employee' AND te.Id=r.ToId LEFT JOIN dbo.OrgContact tc ON r.ToType='Contact' AND tc.Id=r.ToId LEFT JOIN dbo.OrgDepartment td ON r.ToType='Department' AND td.Id=r.ToId
 LEFT JOIN dbo.ProjectRecords tp ON r.ToType='Project' AND tp.Id=r.ToId LEFT JOIN dbo.SvcCustomers tx ON r.ToType='Company' AND tx.Id=r.ToId
 WHERE r.Company=@Company AND (@relType IS NULL OR r.RelType=@relType) ORDER BY r.Active DESC,r.Id DESC", new { Company, take, relType })).ToList();
        if (status == "Active") rows = rows.Where(r => (bool)r.active).ToList(); else if (status == "Ended") rows = rows.Where(r => !(bool)r.active).ToList();
        if (relType != null) rows = rows.Where(r => (string)r.relType == relType).ToList();
        return Task.FromResult(Ok2(rows));
    });

    public sealed record RelIn(string FromType, int FromId, string RelType, string ToType, int ToId, int? ProjectId, string? Role, DateTime? StartDate, string? Notes);

    [HttpPost("relationships")]
    public Task<IActionResult> AddRelationship(RelIn x) => Run((db, who, tx) =>
    {
        var t = Rel.Types.FirstOrDefault(r => r.Key == x.RelType) ?? throw new Rule("Choose a relationship type.");
        Check(t.From.Contains(x.FromType) && t.ToType == x.ToType, $"“{t.Label}” links {string.Join("/", t.From)} to {t.ToType}.");
        foreach (var (ty, i) in new[] { (x.FromType, x.FromId), (x.ToType, x.ToId) })
            Check(Rel.Exists(db, tx!, Company, ty, i), $"The {ty.ToLowerInvariant()} (#{i}) no longer exists.");
        Check(!(x.FromType == x.ToType && x.FromId == x.ToId), "A record cannot be related to itself.");
        switch (x.RelType)
        {
            case "ReportsTo": NoLoop(db, tx, x.FromId, x.ToId); SetManager(db, tx!, x.FromId, x.ToId); break;
            case "BelongsToDepartment": db.Execute("UPDATE dbo.OrgEmployee SET DepartmentId=@t WHERE Company=@Company AND Id=@f", new { Company, f = x.FromId, t = x.ToId }, tx); Rel.SetExclusiveFrom(db, tx!, Company, Me, "BelongsToDepartment", "Employee", x.FromId, "Department", x.ToId); Log(db, tx, "Employee", x.FromId, "Department changed", "→ #" + x.ToId); break;
            case "BelongsToCompany": db.Execute("UPDATE dbo.OrgEmployee SET CustomerId=@t WHERE Company=@Company AND Id=@f", new { Company, f = x.FromId, t = x.ToId }, tx); Rel.SetExclusiveFrom(db, tx!, Company, Me, "BelongsToCompany", "Employee", x.FromId, "Company", x.ToId); Log(db, tx, "Employee", x.FromId, "Company changed", "→ #" + x.ToId); break;
            case "ManagesDepartment": SetHead(db, tx!, x.ToId, x.FromId); break;
            case "AssignedToProject": case "ManagesProject":
                AddAssignment(db, tx!, new AsgIn(x.ToId, x.FromType == "Employee" ? x.FromId : null, x.FromType == "Contact" ? x.FromId : null, x.Role ?? (x.RelType == "ManagesProject" ? "Project Manager" : "Team Member"), null, x.StartDate, null, x.Notes)); break;
            case "WorksUnder":
                {
                    Check(x.ProjectId != null, "Choose the project this reporting line applies to.");
                    var mgr = db.ExecuteScalar<int?>("SELECT TOP 1 Id FROM dbo.OrgAssignment WHERE Company=@Company AND ProjectId=@p AND EmployeeId=@m AND Active=1 ORDER BY CASE Role WHEN 'Project Manager' THEN 0 WHEN 'Senior Project Manager' THEN 1 ELSE 2 END", new { Company, p = x.ProjectId, m = x.ToId }, tx);
                    Check(mgr != null, "The manager must already be assigned to that project.");
                    var n = db.Execute("UPDATE dbo.OrgAssignment SET ParentAssignmentId=@mgr,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND ProjectId=@p AND Active=1 AND ((@ft='Employee' AND EmployeeId=@f) OR (@ft='Contact' AND ContactId=@f))",
                        new { Company, mgr, Me, p = x.ProjectId, ft = x.FromType, f = x.FromId }, tx);
                    Check(n > 0, "The person must already be assigned to that project.");
                    Rel.Add(db, tx!, Company, Me, "WorksUnder", x.FromType, x.FromId, "Employee", x.ToId, x.ProjectId, null); Log(db, tx, "Project", x.ProjectId!.Value, "Works-under set", $"{x.FromType} #{x.FromId} → employee #{x.ToId}"); break;
                }
            default: Rel.Add(db, tx!, Company, Me, x.RelType, x.FromType, x.FromId, x.ToType, x.ToId, x.ProjectId, null, x.Notes); Log(db, tx, x.FromType, x.FromId, "Relationship added", $"{x.RelType} → {x.ToType} #{x.ToId}"); break;
        }
        return Task.FromResult(Ok2(new { ok = true }));
    }, true);

    [HttpPost("relationships/{id:int}/end")]
    public Task<IActionResult> EndRelationship(int id) => Run((db, who, tx) =>
    {
        var r = db.QueryFirstOrDefault("SELECT RelType t,FromType ft,FromId f,ToType tt,ToId o,ProjectId p,Active a FROM dbo.OrgRelationship WHERE Company=@Company AND Id=@id", new { Company, id }, tx) ?? throw new Rule("Relationship not found.");
        Check((bool)r.a, "That relationship has already ended.");
        switch ((string)r.t)
        {
            case "ReportsTo": SetManager(db, tx!, (int)r.f, null); break;
            case "BelongsToDepartment": db.Execute("UPDATE dbo.OrgEmployee SET DepartmentId=NULL WHERE Id=@f", new { f = (int)r.f }, tx); break;
            case "BelongsToCompany": db.Execute("UPDATE dbo.OrgEmployee SET CustomerId=NULL WHERE Id=@f", new { f = (int)r.f }, tx); break;
            case "ManagesDepartment": db.Execute("UPDATE dbo.OrgDepartment SET HeadEmployeeId=NULL WHERE Id=@o", new { o = (int)r.o }, tx); break;
            case "AssignedToProject": case "ManagesProject":
                db.Execute("UPDATE dbo.OrgAssignment SET Active=0,EndDate=ISNULL(EndDate,CAST(SYSUTCDATETIME() AS date)),UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND ProjectId=@p AND Active=1 AND ((@ft='Employee' AND EmployeeId=@f) OR (@ft='Contact' AND ContactId=@f))",
                    new { Company, Me, p = (int)r.o, ft = (string)r.ft, f = (int)r.f }, tx); break;
            case "WorksUnder": db.Execute("UPDATE dbo.OrgAssignment SET ParentAssignmentId=NULL WHERE Company=@Company AND ProjectId=@p AND Active=1 AND ((@ft='Employee' AND EmployeeId=@f) OR (@ft='Contact' AND ContactId=@f))", new { Company, p = (int?)r.p, ft = (string)r.ft, f = (int)r.f }, tx); break;
        }
        db.Execute("UPDATE dbo.OrgRelationship SET Active=0,EndDate=CAST(SYSUTCDATETIME() AS date),EndedBy=@Me WHERE Company=@Company AND Id=@id AND Active=1", new { Company, id, Me }, tx);
        Log(db, tx, (string)r.ft, (int)r.f, "Relationship ended", (string)r.t);
        return Task.FromResult(Ok2(new { id }));
    }, true);

    // ------------------------------------------------------------------ organization chart
    [HttpGet("chart")]
    public Task<IActionResult> Chart(string mode = "company", int? customerId = null, int? projectId = null, int? rootId = null) => Run((db, who, _) =>
    {
        if (mode == "project")
        {
            Check(projectId != null, "Choose a project.");
            var rows = db.Query(@"SELECT a.Id id,a.ParentAssignmentId parentAsg,a.Role role,a.EmployeeId employeeId,a.ContactId contactId,ISNULL(e.FullName,k.Name) name,ISNULL(e.Designation,k.Designation) designation,d.Name department,ISNULL(e.Email,k.Email) email,
 ISNULL(e.Mobile,k.Phone) phone,e.Photo photo,e.EmpType type,t.Name category,(SELECT COUNT(DISTINCT x.ProjectId) FROM dbo.OrgAssignment x WHERE x.Company=a.Company AND x.Active=1 AND ((a.EmployeeId IS NOT NULL AND x.EmployeeId=a.EmployeeId) OR (a.ContactId IS NOT NULL AND x.ContactId=a.ContactId))) projectCount
 FROM dbo.OrgAssignment a LEFT JOIN dbo.OrgEmployee e ON e.Id=a.EmployeeId LEFT JOIN dbo.OrgDepartment d ON d.Id=e.DepartmentId LEFT JOIN dbo.OrgContact k ON k.Id=a.ContactId LEFT JOIN dbo.OrgContactCategory t ON t.Id=k.CategoryId
 WHERE a.Company=@Company AND a.ProjectId=@projectId AND a.Active=1", new { Company, projectId }).ToList();
            int? Spm() => rows.Where(r => (string)r.role == "Senior Project Manager").Select(r => (int?)r.id).FirstOrDefault();
            int? Pm() => rows.Where(r => (string)r.role == "Project Manager").Select(r => (int?)r.id).FirstOrDefault();
            var nodes = rows.Select(r =>
            {
                int? parent = (int?)r.parentAsg;
                if (parent == null) parent = (string)r.role switch { "Senior Project Manager" => null, "Project Manager" => Spm(), _ => Pm() ?? Spm() };
                if (parent == (int)r.id) parent = null;
                return new { id = "a" + (int)r.id, parentId = parent == null ? null : "a" + parent, name = (string)r.name, designation = (string?)r.designation, role = (string)r.role, department = (string?)r.department, email = (string?)r.email,
                    phone = (string?)r.phone, photo = (string?)r.photo, type = (string?)r.type ?? "External", kind = r.employeeId == null ? "Contact" : "Employee", employeeId = (int?)r.employeeId, contactId = (int?)r.contactId, projects = (int)r.projectCount, head = false, manager = (string?)null };
            });
            return Task.FromResult(Ok2(new { mode, nodes }));
        }
        var emp = db.Query(@"SELECT e.Id id,e.ReportsToId parentId,e.FullName name,e.Designation designation,d.Name department,e.Email email,e.Mobile phone,e.Photo photo,e.EmpType type,m.FullName manager,e.CustomerId customerId,
 (SELECT COUNT(*) FROM dbo.OrgDepartment h WHERE h.Company=e.Company AND h.HeadEmployeeId=e.Id AND h.Deleted=0) headOf,
 (SELECT COUNT(DISTINCT a.ProjectId) FROM dbo.OrgAssignment a WHERE a.Company=e.Company AND a.EmployeeId=e.Id AND a.Active=1) projects
 FROM dbo.OrgEmployee e LEFT JOIN dbo.OrgDepartment d ON d.Id=e.DepartmentId LEFT JOIN dbo.OrgEmployee m ON m.Id=e.ReportsToId
 WHERE e.Company=@Company AND e.Deleted=0 AND e.Active=1 AND (@customerId IS NULL OR e.CustomerId=@customerId)", new { Company, customerId }).ToList();
        if (who.Visible != null) emp = emp.Where(r => who.Visible.Contains((int)r.id)).ToList();
        var ids = emp.Select(r => (int)r.id).ToHashSet();
        var list = emp.Select(r => new { id = "e" + (int)r.id, parentId = (int?)r.parentId is int p && ids.Contains(p) ? "e" + p : null, name = (string)r.name, designation = (string?)r.designation, role = (string?)null, department = (string?)r.department,
            email = (string?)r.email, phone = (string?)r.phone, photo = (string?)r.photo, type = (string)r.type, kind = "Employee", employeeId = (int?)r.id, contactId = (int?)null, projects = (int)r.projects, head = (int)r.headOf > 0, manager = (string?)r.manager });
        return Task.FromResult(Ok2(new { mode, nodes = list }));
    });

    // ------------------------------------------------------------------ global search
    [HttpGet("search")]
    public Task<IActionResult> Search(string q) => Run((db, who, _) =>
    {
        q = (q ?? "").Trim(); if (q.Length < 2) return Task.FromResult(Ok2(new { employees = Array.Empty<object>(), contacts = Array.Empty<object>(), projects = Array.Empty<object>(), departments = Array.Empty<object>() }));
        var vis = who.Visible?.ToArray();
        var p = new { Company, q, vis = vis == null ? 0 : 1, visible = vis is { Length: > 0 } ? vis : [-1] };
        var emp = db.Query(@"SELECT TOP 15 e.Id id,e.FullName name,e.Designation designation,d.Name department,e.Email email,e.Mobile mobile FROM dbo.OrgEmployee e LEFT JOIN dbo.OrgDepartment d ON d.Id=e.DepartmentId LEFT JOIN dbo.SvcCustomers c ON c.Id=e.CustomerId
 WHERE e.Company=@Company AND e.Deleted=0 AND (@vis=0 OR e.Id IN @visible) AND (e.FullName LIKE '%'+@q+'%' OR e.EmpNo LIKE '%'+@q+'%' OR e.Email LIKE '%'+@q+'%' OR e.AltEmail LIKE '%'+@q+'%' OR e.Mobile LIKE '%'+@q+'%' OR e.AltMobile LIKE '%'+@q+'%' OR e.Designation LIKE '%'+@q+'%' OR d.Name LIKE '%'+@q+'%' OR c.Name LIKE '%'+@q+'%'
  OR EXISTS(SELECT 1 FROM dbo.OrgAssignment a JOIN dbo.ProjectRecords pr ON pr.Id=a.ProjectId WHERE a.EmployeeId=e.Id AND a.Active=1 AND JSON_VALUE(pr.Payload,'$.name') LIKE '%'+@q+'%')) ORDER BY e.FullName", p);
        var con = who.Visible != null ? [] : db.Query(@"SELECT TOP 15 k.Id id,k.Name name,t.Name category,c.Name company,k.Email email,k.Phone phone FROM dbo.OrgContact k JOIN dbo.OrgContactCategory t ON t.Id=k.CategoryId LEFT JOIN dbo.SvcCustomers c ON c.Id=k.CustomerId
 WHERE k.Company=@Company AND k.Deleted=0 AND (k.Name LIKE '%'+@q+'%' OR k.Email LIKE '%'+@q+'%' OR k.Phone LIKE '%'+@q+'%' OR c.Name LIKE '%'+@q+'%' OR t.Name LIKE '%'+@q+'%') ORDER BY k.Name", p);
        var pro = db.Query("SELECT TOP 10 p.Id id,JSON_VALUE(p.Payload,'$.name') name,JSON_VALUE(p.Payload,'$.customer') customer FROM dbo.ProjectRecords p WHERE p.Company=@Company AND p.Kind='project' AND p.Archived=0 AND (JSON_VALUE(p.Payload,'$.name') LIKE '%'+@q+'%' OR JSON_VALUE(p.Payload,'$.customer') LIKE '%'+@q+'%')", p);
        var dep = db.Query("SELECT TOP 10 Id id,Name name,Code code FROM dbo.OrgDepartment WHERE Company=@Company AND Deleted=0 AND (Name LIKE '%'+@q+'%' OR Code LIKE '%'+@q+'%')", p);
        return Task.FromResult(Ok2(new { employees = emp, contacts = con, projects = pro, departments = dep }));
    });

    // ------------------------------------------------------------------ overview
    [HttpGet("overview")]
    public Task<IActionResult> Overview() => Run((db, who, _) =>
    {
        var p = new { Company };
        var k = db.QueryFirst(@"SELECT
 (SELECT COUNT(*) FROM dbo.SvcCustomers c WHERE c.Company=@Company AND c.Active=1 AND NOT EXISTS(SELECT 1 FROM dbo.SvcParent s WHERE s.Company=c.Company AND s.ChildId=c.Id)) companies,
 (SELECT COUNT(*) FROM dbo.OrgDepartment WHERE Company=@Company AND Deleted=0 AND Active=1) departments,
 (SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND Active=1) employees,
 (SELECT COUNT(DISTINCT HeadEmployeeId) FROM dbo.OrgDepartment WHERE Company=@Company AND Deleted=0 AND HeadEmployeeId IS NOT NULL) heads,
 (SELECT COUNT(*) FROM dbo.ProjectRecords WHERE Company=@Company AND Kind='project' AND Archived=0 AND ISNULL(JSON_VALUE(Payload,'$.status'),'Open') NOT IN ('Closed','Completed','Cancelled')) activeProjects,
 (SELECT COUNT(DISTINCT EmployeeId) FROM dbo.OrgAssignment WHERE Company=@Company AND Active=1 AND Role IN ('Project Manager','Senior Project Manager')) projectManagers,
 (SELECT COUNT(DISTINCT ISNULL(CAST(EmployeeId AS varchar(12)),'c'+CAST(ContactId AS varchar(12)))) FROM dbo.OrgAssignment WHERE Company=@Company AND Active=1 AND Role='Contractor') contractors,
 (SELECT COUNT(*) FROM dbo.OrgContact WHERE Company=@Company AND Deleted=0 AND Active=1) externalContacts", p);
        var byDept = db.Query("SELECT ISNULL(d.Name,'No department') name,COUNT(*) value FROM dbo.OrgEmployee e LEFT JOIN dbo.OrgDepartment d ON d.Id=e.DepartmentId WHERE e.Company=@Company AND e.Deleted=0 AND e.Active=1 GROUP BY d.Name ORDER BY COUNT(*) DESC", p);
        var byProject = db.Query(@"SELECT TOP 12 JSON_VALUE(pr.Payload,'$.name') name,SUM(CASE WHEN a.EmployeeId IS NOT NULL THEN 1 ELSE 0 END) employees,SUM(CASE WHEN a.ContactId IS NOT NULL THEN 1 ELSE 0 END) contacts
 FROM dbo.OrgAssignment a JOIN dbo.ProjectRecords pr ON pr.Id=a.ProjectId WHERE a.Company=@Company AND a.Active=1 GROUP BY a.ProjectId,JSON_VALUE(pr.Payload,'$.name') ORDER BY COUNT(*) DESC", p);
        var recent = db.Query("SELECT TOP 6 e.Id id,e.FullName name,e.Designation designation,d.Name department,e.CreatedAt createdAt FROM dbo.OrgEmployee e LEFT JOIN dbo.OrgDepartment d ON d.Id=e.DepartmentId WHERE e.Company=@Company AND e.Deleted=0 ORDER BY e.Id DESC", p);
        var changes = db.Query("SELECT TOP 10 At at,Actor actor,Entity entity,EntityId entityId,Action action,Detail detail FROM dbo.OrgHistory WHERE Company=@Company ORDER BY Id DESC", p);
        var noManager = db.Query("SELECT TOP 20 Id id,FullName name,Designation designation,EmpType type FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND Active=1 AND ReportsToId IS NULL AND EmpType<>'Director' ORDER BY FullName", p);
        var noPm = db.Query(@"SELECT p.Id id,JSON_VALUE(p.Payload,'$.name') name,JSON_VALUE(p.Payload,'$.customer') customer FROM dbo.ProjectRecords p WHERE p.Company=@Company AND p.Kind='project' AND p.Archived=0 AND ISNULL(JSON_VALUE(p.Payload,'$.status'),'Open') NOT IN ('Closed','Completed','Cancelled')
 AND NOT EXISTS(SELECT 1 FROM dbo.OrgAssignment a WHERE a.Company=p.Company AND a.ProjectId=p.Id AND a.Active=1 AND a.Role IN ('Project Manager','Senior Project Manager'))", p);
        var noHead = db.Query("SELECT Id id,Name name FROM dbo.OrgDepartment WHERE Company=@Company AND Deleted=0 AND Active=1 AND HeadEmployeeId IS NULL", p);
        var multi = db.Query(@"SELECT TOP 10 e.Id id,e.FullName name,COUNT(DISTINCT a.ProjectId) projects FROM dbo.OrgAssignment a JOIN dbo.OrgEmployee e ON e.Id=a.EmployeeId WHERE a.Company=@Company AND a.Active=1 GROUP BY e.Id,e.FullName HAVING COUNT(DISTINCT a.ProjectId)>1 ORDER BY COUNT(DISTINCT a.ProjectId) DESC", p);
        return Task.FromResult(Ok2(new { kpis = k, byDepartment = byDept, byProject, recent, changes, employeesWithoutManager = noManager, projectsWithoutManager = noPm, departmentsWithoutHead = noHead, multiProject = multi }));
    });

    [HttpGet("history")]
    public Task<IActionResult> History(string? entity, int? id, int take = 100) => Run((db, who, _) =>
        Task.FromResult(Ok2(db.Query("SELECT TOP (@take) At at,Actor actor,Entity entity,EntityId entityId,Action action,Detail detail FROM dbo.OrgHistory WHERE Company=@Company AND (@entity IS NULL OR Entity=@entity) AND (@id IS NULL OR EntityId=@id) ORDER BY Id DESC",
            new { Company, take = Math.Clamp(take, 1, 500), entity, id }))));

    // ------------------------------------------------------------------ import (rows are parsed from Excel in the browser; the server validates every row)
    public sealed record ImportIn(List<Dictionary<string, string?>> Rows, bool Commit);

    [HttpPost("import/{kind}")]
    public Task<IActionResult> Import(string kind, ImportIn input) => Run((db, who, tx) =>
    {
        Check(input.Rows is { Count: > 0 and <= 2000 }, "Provide between 1 and 2000 rows.");
        var results = new List<object>(); int ok = 0;
        string? Get(Dictionary<string, string?> r, string k) => r.FirstOrDefault(x => string.Equals(x.Key.Replace(" ", ""), k.Replace(" ", ""), StringComparison.OrdinalIgnoreCase)).Value?.Trim();
        int? Lookup(string sql, object args, string? what, string label) { if (string.IsNullOrWhiteSpace(what)) return null; var v = db.ExecuteScalar<int?>(sql, args, tx); Check(v != null, $"{label} “{what}” was not found."); return v; }
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for (int i = 0; i < input.Rows.Count; i++)
        {
            var row = input.Rows[i]; var sp = db.Execute("SAVE TRANSACTION r" + i, transaction: tx);
            try
            {
                switch (kind)
                {
                    case "departments":
                        {
                            var code = Get(row, "Code") ?? ""; Check(seen.Add("d:" + code), "Duplicate department code in the file.");
                            var parent = Lookup("SELECT Id FROM dbo.OrgDepartment WHERE Company=@Company AND Deleted=0 AND Code=@c", new { Company, c = Get(row, "ParentCode") }, Get(row, "ParentCode"), "Parent department");
                            var cust = Lookup("SELECT TOP 1 Id FROM dbo.SvcCustomers WHERE Company=@Company AND Name=@c", new { Company, c = Get(row, "Company") }, Get(row, "Company"), "Company");
                            var d = new DeptIn(code, Get(row, "Name"), parent, cust, null, Get(row, "Email"), Get(row, "Phone"), Get(row, "Location"), !string.Equals(Get(row, "Status"), "Inactive", StringComparison.OrdinalIgnoreCase));
                            ValidateDept(db, tx!, d, 0, out var c2, out var n2);
                            if (input.Commit) { var id = db.ExecuteScalar<int>("INSERT dbo.OrgDepartment(Company,Code,Name,ParentId,CustomerId,Email,Phone,Location,Active,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@c2,@n2,@ParentId,@CustomerId,@e,@p,@l,@a,@Me)", new { Company, c2, n2, d.ParentId, d.CustomerId, e = Email(d.Email, "Email"), p = Phone(d.Phone, "Phone"), l = Clean(d.Location, 200), a = d.Active ?? true, Me }, tx); Log(db, tx, "Department", id, "Imported", c2); }
                            break;
                        }
                    case "employees":
                        {
                            var no = Get(row, "EmployeeID") ?? Get(row, "EmpNo") ?? ""; Check(seen.Add("n:" + no), "Duplicate employee ID in the file.");
                            var em = Get(row, "Email"); if (!string.IsNullOrEmpty(em)) Check(seen.Add("e:" + em), "Duplicate email in the file.");
                            var dept = Lookup("SELECT Id FROM dbo.OrgDepartment WHERE Company=@Company AND Deleted=0 AND Code=@c", new { Company, c = Get(row, "DepartmentCode") }, Get(row, "DepartmentCode"), "Department");
                            var cust = Lookup("SELECT TOP 1 Id FROM dbo.SvcCustomers WHERE Company=@Company AND Name=@c", new { Company, c = Get(row, "Company") }, Get(row, "Company"), "Company");
                            var mgr = Lookup("SELECT Id FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND EmpNo=@c", new { Company, c = Get(row, "ReportingManagerID") }, Get(row, "ReportingManagerID"), "Reporting manager");
                            DateTime? join = DateTime.TryParse(Get(row, "JoiningDate"), out var jd) ? jd : null;
                            var e = new EmpIn(no, Get(row, "FullName"), null, cust, null, dept, Get(row, "Designation"), mgr, em, Get(row, "AlternateEmail"), Get(row, "Mobile"), Get(row, "AlternateContact"), Get(row, "Location"), Get(row, "EmployeeType"), join, !string.Equals(Get(row, "Status"), "Inactive", StringComparison.OrdinalIgnoreCase), null, Get(row, "Remarks"));
                            var (email, alt, mob, altm) = ValidateEmp(db, tx!, e, 0, out var empNo, out var name, out var type);
                            if (input.Commit)
                            {
                                var id = db.ExecuteScalar<int>(@"INSERT dbo.OrgEmployee(Company,EmpNo,FullName,CustomerId,DepartmentId,Designation,Email,AltEmail,Mobile,AltMobile,Location,EmpType,JoinDate,Active,Remarks,CreatedBy)
 OUTPUT inserted.Id VALUES(@Company,@empNo,@name,@CustomerId,@DepartmentId,@d,@email,@alt,@mob,@altm,@l,@type,@JoinDate,@a,@r,@Me)", new { Company, empNo, name, e.CustomerId, e.DepartmentId, d = Clean(e.Designation, 160), email, alt, mob, altm, l = Clean(e.Location, 200), type, e.JoinDate, a = e.Active ?? true, r = Clean(e.Remarks, 1000), Me }, tx);
                                Log(db, tx, "Employee", id, "Imported", empNo); if (mgr != null) { NoLoop(db, tx, id, mgr.Value); SetManager(db, tx!, id, mgr); }
                                if (dept != null) Rel.SetExclusiveFrom(db, tx!, Company, Me, "BelongsToDepartment", "Employee", id, "Department", dept);
                            }
                            break;
                        }
                    case "contacts":
                        {
                            var cat = Get(row, "Category") ?? "";
                            var catId = db.ExecuteScalar<int?>("SELECT Id FROM dbo.OrgContactCategory WHERE Company=@Company AND Deleted=0 AND Name=@cat", new { Company, cat }, tx);
                            if (catId == null && input.Commit && cat != "") catId = db.ExecuteScalar<int>("INSERT dbo.OrgContactCategory(Company,Name) OUTPUT inserted.Id VALUES(@Company,@cat)", new { Company, cat }, tx);
                            var cust = Lookup("SELECT TOP 1 Id FROM dbo.SvcCustomers WHERE Company=@Company AND Name=@c", new { Company, c = Get(row, "Company") }, Get(row, "Company"), "Company");
                            var c = new ContactIn(cust, catId ?? -1, Get(row, "ContactPerson") ?? Get(row, "Name"), Get(row, "Designation"), Get(row, "Email"), Get(row, "Phone") ?? Get(row, "ContactNumber"), Get(row, "Remarks"), true);
                            if (catId == null) { Clean(c.Name, 200, true, "Contact person name"); Check(cat != "", "Category is required."); }
                            else { var (email, phone) = ValidateContact(db, tx!, c, out var name);
                                Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgContact WHERE Company=@Company AND Deleted=0 AND ISNULL(CustomerId,0)=ISNULL(@cust,0) AND CategoryId=@catId AND Name=@name", new { Company, cust, catId, name }, tx) == 0, "This contact already exists for that company and category.");
                                if (input.Commit) { var id = db.ExecuteScalar<int>("INSERT dbo.OrgContact(Company,CustomerId,CategoryId,Name,Designation,Email,Phone,Remarks,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@cust,@catId,@name,@d,@email,@phone,@r,@Me)", new { Company, cust, catId, name, d = Clean(c.Designation, 160), email, phone, r = Clean(c.Remarks, 1000), Me }, tx); Log(db, tx, "Contact", id, "Imported", name); } }
                            break;
                        }
                    case "assignments":
                        {
                            var projName = Get(row, "Project") ?? "";
                            var proj = Lookup("SELECT TOP 1 Id FROM dbo.ProjectRecords WHERE Company=@Company AND Kind='project' AND Archived=0 AND (JSON_VALUE(Payload,'$.name')=@c OR 'PRJ-'+RIGHT('0000'+CAST(Id AS varchar(10)),4)=@c)", new { Company, c = projName }, projName, "Project") ?? throw new Rule("Project is required.");
                            var emp = Lookup("SELECT Id FROM dbo.OrgEmployee WHERE Company=@Company AND Deleted=0 AND (EmpNo=@c OR Email=@c)", new { Company, c = Get(row, "EmployeeID") ?? Get(row, "Email") }, Get(row, "EmployeeID") ?? Get(row, "Email"), "Employee");
                            var con = emp != null ? null : Lookup("SELECT TOP 1 Id FROM dbo.OrgContact WHERE Company=@Company AND Deleted=0 AND (Email=@c OR Name=@c)", new { Company, c = Get(row, "ContactEmail") ?? Get(row, "Contact") }, Get(row, "ContactEmail") ?? Get(row, "Contact"), "Contact");
                            DateTime? s = DateTime.TryParse(Get(row, "StartDate"), out var sd) ? sd : null;
                            if (input.Commit) AddAssignment(db, tx!, new AsgIn(proj, emp, con, Get(row, "Role"), null, s, null, Get(row, "Notes")));
                            else { Check((emp == null) != (con == null), "Give an employee ID or a contact."); Check(Roles.Contains(Get(row, "Role") ?? ""), "Choose a valid project role."); }
                            break;
                        }
                    default: throw new Rule("Unknown import type.");
                }
                results.Add(new { row = i + 2, ok = true }); ok++;
            }
            catch (Rule e) { db.Execute("ROLLBACK TRANSACTION r" + i, transaction: tx); results.Add(new { row = i + 2, ok = false, error = e.Message }); }
            catch (Microsoft.Data.SqlClient.SqlException e) when (e.Number is 2601 or 2627) { db.Execute("ROLLBACK TRANSACTION r" + i, transaction: tx); results.Add(new { row = i + 2, ok = false, error = "Duplicate employee ID, department code or email." }); }
        }
        // a dry run never keeps anything
        if (!input.Commit) HttpContext.Items["org.rollback"] = true;
        return Task.FromResult(Ok2(new { committed = input.Commit, accepted = ok, rejected = input.Rows.Count - ok, results }));
    }, true);
}

/// <summary>The relationship engine: the allowed relationship types and the history rows behind every change.</summary>
static class Rel
{
    public sealed record T(string Key, string[] From, string ToType, string Label, bool NeedsProject = false);
    public static readonly T[] Types =
    [
        new("BelongsToDepartment", ["Employee"], "Department", "Belongs to department"),
        new("ReportsTo", ["Employee"], "Employee", "Reports to"),
        new("ManagesDepartment", ["Employee"], "Department", "Manages department"),
        new("AssignedToProject", ["Employee", "Contact"], "Project", "Assigned to project"),
        new("ManagesProject", ["Employee"], "Project", "Manages project"),
        new("WorksUnder", ["Employee", "Contact"], "Employee", "Works under (project)", true),
        new("BelongsToCompany", ["Employee"], "Company", "Belongs to company"),
        new("Represents", ["Contact"], "Department", "Represents department"),
        new("WorksWithDepartment", ["Employee"], "Department", "Works with department"),
    ];

    public static bool Exists(IDbConnection db, IDbTransaction tx, string company, string type, int id) => type switch
    {
        "Employee" => db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgEmployee WHERE Company=@company AND Id=@id AND Deleted=0", new { company, id }, tx) == 1,
        "Contact" => db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgContact WHERE Company=@company AND Id=@id AND Deleted=0", new { company, id }, tx) == 1,
        "Department" => db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.OrgDepartment WHERE Company=@company AND Id=@id AND Deleted=0", new { company, id }, tx) == 1,
        "Project" => db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.ProjectRecords WHERE Company=@company AND Id=@id AND Kind='project'", new { company, id }, tx) == 1,
        "Company" => db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcCustomers WHERE Company=@company AND Id=@id", new { company, id }, tx) == 1,
        _ => false
    };

    public static void Add(IDbConnection db, IDbTransaction tx, string company, string me, string rel, string ft, int f, string tt, int t, int? project, string? notes, string? extra = null) =>
        db.Execute("INSERT dbo.OrgRelationship(Company,FromType,FromId,ToType,ToId,RelType,ProjectId,Notes,CreatedBy) VALUES(@company,@ft,@f,@tt,@t,@rel,@project,@n,@me)", new { company, ft, f, tt, t, rel, project, n = notes ?? extra, me }, tx);

    /// <summary>One current target per source (a person reports to one manager, belongs to one department): the old row is closed, a new one opened.</summary>
    public static void SetExclusiveFrom(IDbConnection db, IDbTransaction tx, string company, string me, string rel, string ft, int f, string tt, int? t)
    {
        db.Execute("UPDATE dbo.OrgRelationship SET Active=0,EndDate=CAST(SYSUTCDATETIME() AS date),EndedBy=@me WHERE Company=@company AND RelType=@rel AND FromType=@ft AND FromId=@f AND Active=1", new { company, me, rel, ft, f }, tx);
        if (t != null) Add(db, tx, company, me, rel, ft, f, tt, t.Value, null, null);
    }
    /// <summary>One current source per target (a department has one head).</summary>
    public static void SetExclusiveTo(IDbConnection db, IDbTransaction tx, string company, string me, string rel, string ft, int? f, string tt, int t)
    {
        db.Execute("UPDATE dbo.OrgRelationship SET Active=0,EndDate=CAST(SYSUTCDATETIME() AS date),EndedBy=@me WHERE Company=@company AND RelType=@rel AND ToType=@tt AND ToId=@t AND Active=1", new { company, me, rel, tt, t }, tx);
        if (f != null) Add(db, tx, company, me, rel, ft, f.Value, tt, t, null, null);
    }
    public static void EndAll(IDbConnection db, IDbTransaction tx, string company, string me, string type, int id) =>
        db.Execute("UPDATE dbo.OrgRelationship SET Active=0,EndDate=CAST(SYSUTCDATETIME() AS date),EndedBy=@me WHERE Company=@company AND Active=1 AND ((FromType=@type AND FromId=@id) OR (ToType=@type AND ToId=@id))", new { company, me, type, id }, tx);
    public static void EndProject(IDbConnection db, IDbTransaction tx, string company, string me, string ft, int f, int project) =>
        db.Execute("UPDATE dbo.OrgRelationship SET Active=0,EndDate=CAST(SYSUTCDATETIME() AS date),EndedBy=@me WHERE Company=@company AND Active=1 AND FromType=@ft AND FromId=@f AND ((ToType='Project' AND ToId=@project) OR ProjectId=@project)", new { company, me, ft, f, project }, tx);
}
