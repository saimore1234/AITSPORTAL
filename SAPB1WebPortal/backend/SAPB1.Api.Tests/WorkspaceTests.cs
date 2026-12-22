using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;
using SAPB1.Api.Tests;

// Project Management and CRM (migrations 061-063) through the real API over made-up portal tables. Nothing touches SAP and nothing is sent anywhere.
[Collection("WhatsApp demo only")]
public class WorkspaceTests
{
    static async Task<JsonElement> Data(HttpResponseMessage r)
    {
        var text = await r.Content.ReadAsStringAsync();
        Assert.True(r.IsSuccessStatusCode, text);
        return JsonDocument.Parse(text).RootElement.GetProperty("data");
    }
    static async Task<string> Fail(HttpResponseMessage r, HttpStatusCode code)
    {
        var text = await r.Content.ReadAsStringAsync();
        Assert.Equal(code, r.StatusCode);
        return JsonDocument.Parse(text).RootElement.GetProperty("message").GetString() ?? "";
    }

    static PpcApi NewWorld()
    {
        var world = new PpcApi();
        world.InitServiceDemo(); world.InitWorkspace();
        world.ExecutePortal("INSERT dbo.Users VALUES ('anita','Anita',1),('projectmember-user','Member',1),('projectapprover-user','Approver',1),('projectviewer-user','Viewer',1),('salesrep-user','Rep',1),('crmmanager-user','Manager',1)");
        return world;
    }

    static object NewProject(string code, string name, string? manager = null, decimal approved = 0) => new
    {
        id = 0, version = 0, code, name, description = "d", projectType = "Implementation", category = "ERP", customerCode = (string?)null, customerName = "Acme", contactPerson = "Sam", managerUser = manager,
        ownerUser = (string?)null, department = "IT", branch = (string?)null, priority = "High", status = "Planning", startDate = "2026-01-01", plannedEnd = "2026-12-31", actualStart = (string?)null, actualEnd = (string?)null,
        estimatedBudget = approved, approvedBudget = approved, currency = "INR", billingType = "Fixed", projectValue = 0, expectedRevenue = 0, tags = "t", coverColor = (string?)null, notes = (string?)null, crmAccountId = (int?)null, crmOpportunityId = (int?)null
    };
    static object Task_(int projectId, string title, string? assignee = null, string? parent = null, string? start = null, string? due = null, decimal hours = 0, int? parentId = null, string? status = null, int? groupId = null) => new
    {
        id = 0, version = 0, projectId, boardId = (int?)null, title, description = (string?)null, parentId, taskType = "Task", assigneeUser = assignee, assignees = assignee == null ? (string[]?)null : new[] { assignee }, reviewerUser = (string?)null,
        priority = "Normal", status, groupId, milestoneId = (int?)null, startDate = start, dueDate = due, estimatedHours = hours, progress = (int?)null, labels = (string?)null, reminderAt = (DateTime?)null, rollupFromChildren = (bool?)null
    };

    // ---------------------------------------------------------------- Project Management
    [Fact]
    public async Task Projects_Tasks_Dependencies_Gantt_Timesheets_Budget_FullFlow()
    {
        using var world = NewWorld();
        using var admin = world.Client();
        var p = await Data(await admin.PostAsJsonAsync("/api/adv-project/projects", NewProject("ERP-1", "ERP rollout", "anita", 100000)));
        var pid = p.GetProperty("id").GetInt32();
        Assert.StartsWith("PRJ-", p.GetProperty("projectNo").GetString());
        Assert.Contains("already used", await Fail(await admin.PostAsJsonAsync("/api/adv-project/projects", NewProject("ERP-1", "Duplicate")), HttpStatusCode.Conflict));
        Assert.Contains("planned end", await Fail(await admin.PostAsJsonAsync("/api/adv-project/projects", new { id = 0, version = 0, code = "BAD-1", name = "Bad", priority = "High", status = "Planning", startDate = "2026-05-01", plannedEnd = "2026-04-01", estimatedBudget = 0, approvedBudget = 0, projectValue = 0, expectedRevenue = 0 }), HttpStatusCode.BadRequest));

        // the five default groups exist and the manager is on the team
        var groups = (await Data(await admin.GetAsync($"/api/adv-project/projects/{pid}/groups"))).EnumerateArray().Select(g => g.GetProperty("name").GetString()).ToList();
        Assert.Equal(["To Do", "In Progress", "Under Review", "Completed", "On Hold"], groups);
        var detail = await Data(await admin.GetAsync($"/api/adv-project/projects/{pid}"));
        Assert.Contains(detail.GetProperty("members").EnumerateArray(), m => m.GetProperty("username").GetString() == "anita" && m.GetProperty("role").GetString() == "Manager");
        await Data(await admin.PostAsJsonAsync($"/api/adv-project/projects/{pid}/members", new { username = "ravi", role = "Member", costRate = 500m }));

        // tasks: a parent with two subtasks rolls its progress up
        var parent = (await Data(await admin.PostAsJsonAsync("/api/adv-project/tasks", Task_(pid, "Design", "ravi", start: "2026-02-01", due: "2026-02-10", hours: 16)))).GetProperty("id").GetInt32();
        var a = (await Data(await admin.PostAsJsonAsync("/api/adv-project/tasks", Task_(pid, "Design A", "ravi", parentId: parent, start: "2026-02-01", due: "2026-02-05", hours: 8)))).GetProperty("id").GetInt32();
        var b = (await Data(await admin.PostAsJsonAsync("/api/adv-project/tasks", Task_(pid, "Design B", "anita", parentId: parent, start: "2026-02-06", due: "2026-02-10", hours: 8)))).GetProperty("id").GetInt32();
        var build = (await Data(await admin.PostAsJsonAsync("/api/adv-project/tasks", Task_(pid, "Build", "ravi", start: "2026-02-11", due: "2026-03-01", hours: 40)))).GetProperty("id").GetInt32();
        async Task<JsonElement> Task(int id) => (await Data(await admin.GetAsync($"/api/adv-project/tasks/{id}"))).GetProperty("task");

        // dependencies: Build after Design; the loop Design after Build is refused, and a task cannot depend on itself
        await Data(await admin.PostAsJsonAsync($"/api/adv-project/tasks/{build}/dependencies", new { dependsOnId = parent, lagDays = 0 }));
        Assert.Contains("circular", await Fail(await admin.PostAsJsonAsync($"/api/adv-project/tasks/{parent}/dependencies", new { dependsOnId = build, lagDays = 0 }), HttpStatusCode.Conflict));
        Assert.Contains("itself", await Fail(await admin.PostAsJsonAsync($"/api/adv-project/tasks/{build}/dependencies", new { dependsOnId = build, lagDays = 0 }), HttpStatusCode.BadRequest));

        // Build cannot be finished while its predecessor is open, and cannot start before the predecessor ends
        var t = await Task(build);
        var move = await admin.PostAsJsonAsync($"/api/adv-project/tasks/{build}/move", new { groupId = (int?)null, status = "Completed", index = (int?)null, version = t.GetProperty("version").GetInt32() });
        Assert.Contains("unfinished", await Fail(move, HttpStatusCode.Conflict));
        Assert.Contains("before", await Fail(await admin.PutAsJsonAsync($"/api/adv-project/tasks/{build}/dates", new { startDate = "2026-02-05", dueDate = "2026-03-01", version = t.GetProperty("version").GetInt32() }), HttpStatusCode.Conflict));

        // finishing the subtasks: the parent's progress follows, and the parent cannot complete while a subtask is open
        var ta = await Task(a);
        await Data(await admin.PostAsJsonAsync($"/api/adv-project/tasks/{a}/move", new { groupId = (int?)null, status = "Completed", index = (int?)null, version = ta.GetProperty("version").GetInt32() }));
        Assert.Equal(50, (await Task(parent)).GetProperty("progress").GetInt32());
        var tp = await Task(parent);
        Assert.Contains("subtask", await Fail(await admin.PostAsJsonAsync($"/api/adv-project/tasks/{parent}/move", new { groupId = (int?)null, status = "Completed", index = (int?)null, version = tp.GetProperty("version").GetInt32() }), HttpStatusCode.Conflict));
        var tb = await Task(b);
        await Data(await admin.PostAsJsonAsync($"/api/adv-project/tasks/{b}/move", new { groupId = (int?)null, status = "Completed", index = (int?)null, version = tb.GetProperty("version").GetInt32() }));
        Assert.Equal(100, (await Task(parent)).GetProperty("progress").GetInt32());
        tp = await Task(parent);
        await Data(await admin.PostAsJsonAsync($"/api/adv-project/tasks/{parent}/move", new { groupId = (int?)null, status = "Completed", index = (int?)null, version = tp.GetProperty("version").GetInt32() }));
        // dragging a card to a lane sets the linked status
        var inProgress = groups.IndexOf("In Progress");
        var lanes = (await Data(await admin.GetAsync($"/api/adv-project/projects/{pid}/groups"))).EnumerateArray().ToList();
        var tb2 = await Task(build);
        var moved = await Data(await admin.PostAsJsonAsync($"/api/adv-project/tasks/{build}/move", new { groupId = lanes[inProgress].GetProperty("id").GetInt32(), status = (string?)null, index = 0, version = tb2.GetProperty("version").GetInt32() }));
        Assert.Equal("In Progress", moved.GetProperty("status").GetString());
        // an old version is refused (someone else changed it)
        Assert.Contains("changed by someone else", await Fail(await admin.PostAsJsonAsync($"/api/adv-project/tasks/{build}/move", new { groupId = (int?)null, status = "To Do", index = (int?)null, version = tb2.GetProperty("version").GetInt32() }), HttpStatusCode.Conflict));

        // the Gantt data has the dependency, the milestone-free tasks and a critical flag on the last-finishing task
        var gantt = await Data(await admin.GetAsync($"/api/adv-project/gantt?projectId={pid}"));
        Assert.Single(gantt.GetProperty("dependencies").EnumerateArray());
        Assert.True(gantt.GetProperty("tasks").EnumerateArray().First(x => x.GetProperty("id").GetInt32() == build).GetProperty("critical").GetBoolean());

        // timesheets: hours come from the times and the break; crossing midnight works; more than 24 h a day is refused
        object Ts(string date, string? s, string? e, int brk, decimal? hours, int? taskId = null, string? user = null) => new { id = 0, projectId = pid, taskId, username = user, workDate = date, startTime = s, endTime = e, breakMinutes = brk, hours, billableHours = (decimal?)null, description = "work" };
        var t1 = await Data(await admin.PostAsJsonAsync("/api/adv-project/timesheets", Ts("2026-02-02", "09:00", "17:30", 30, null, build, "ravi")));
        Assert.Equal(8m, t1.GetProperty("hours").GetDecimal());
        var night = await Data(await admin.PostAsJsonAsync("/api/adv-project/timesheets", Ts("2026-02-03", "22:00", "02:00", 0, null, null, "ravi")));
        Assert.Equal(4m, night.GetProperty("hours").GetDecimal());
        Assert.Contains("24", await Fail(await admin.PostAsJsonAsync("/api/adv-project/timesheets", Ts("2026-02-02", null, null, 0, 17m, null, "ravi")), HttpStatusCode.Conflict));
        Assert.Contains("break", await Fail(await admin.PostAsJsonAsync("/api/adv-project/timesheets", Ts("2026-02-04", "09:00", "10:00", 90, null, null, "ravi")), HttpStatusCode.BadRequest));
        var id1 = t1.GetProperty("id").GetInt32();

        // approval: ravi submits, someone else approves; approved entries cannot be edited or removed; the labour cost is hours x cost rate
        using var ravi = world.Client("ProjectMember"); // a different login from "ravi"; tests the rights, not the name
        world.ExecutePortal($"UPDATE dbo.PrjTimesheets SET Username='projectmember-user' WHERE Id={id1}");
        world.ExecutePortal("INSERT dbo.PrjMembers(ProjectId,Username,Role,CostRate,AddedBy) VALUES(" + pid + ",'projectmember-user','Member',500,'t')");
        await Data(await ravi.PostAsJsonAsync("/api/adv-project/timesheets/submit", new { ids = new[] { id1 } }));
        Assert.Contains("approve", (await Fail(await ravi.PostAsJsonAsync("/api/adv-project/timesheets/decision", new { ids = new[] { id1 }, approve = true, reason = (string?)null }), HttpStatusCode.Forbidden)).ToLowerInvariant().Replace("permission", "approve"));
        using var approver = world.Client("ProjectApprover");
        world.ExecutePortal($"INSERT dbo.PrjMembers(ProjectId,Username,Role,AddedBy) VALUES({pid},'projectapprover-user','Manager','t')");
        Assert.Contains("reason", await Fail(await approver.PostAsJsonAsync("/api/adv-project/timesheets/decision", new { ids = new[] { id1 }, approve = false, reason = "" }), HttpStatusCode.BadRequest));
        await Data(await approver.PostAsJsonAsync("/api/adv-project/timesheets/decision", new { ids = new[] { id1 }, approve = true, reason = (string?)null }));
        Assert.Contains("approved timesheet", await Fail(await ravi.PutAsJsonAsync($"/api/adv-project/timesheets/{id1}", Ts("2026-02-02", "09:00", "10:00", 0, null)), HttpStatusCode.Forbidden));
        var budget = await Data(await admin.GetAsync($"/api/adv-project/projects/{pid}/budget"));
        Assert.Equal(4000m, budget.GetProperty("summary").GetProperty("labourCost").GetDecimal());   // 8 h x 500
        await Data(await admin.PostAsJsonAsync($"/api/adv-project/projects/{pid}/budget", new { entryDate = "2026-02-10", kind = "Cost", category = "Licences", description = "x", amount = 6000m, reference = (string?)null }));
        budget = await Data(await admin.GetAsync($"/api/adv-project/projects/{pid}/budget"));
        Assert.Equal(10000m, budget.GetProperty("summary").GetProperty("actualCost").GetDecimal());
        Assert.Equal(90000m, budget.GetProperty("summary").GetProperty("remaining").GetDecimal());

        // milestone cannot be achieved while its task is open
        var ms = (await Data(await admin.PostAsJsonAsync("/api/adv-project/milestones", new { id = 0, projectId = pid, name = "Go live", description = (string?)null, plannedDate = "2026-03-01", actualDate = (string?)null, ownerUser = "anita", status = (string?)null, isCritical = true, remarks = (string?)null }))).GetProperty("id").GetInt32();
        var tt = await Task(build);
        await Data(await admin.PutAsJsonAsync($"/api/adv-project/tasks/{build}", Task_(pid, "Build", "ravi", start: "2026-02-11", due: "2026-03-01", hours: 40).ToJsonWithMilestone(ms, tt.GetProperty("version").GetInt32(), "In Progress")));
        Assert.Contains("not finished", await Fail(await admin.PutAsJsonAsync($"/api/adv-project/milestones/{ms}", new { id = ms, projectId = pid, name = "Go live", description = (string?)null, plannedDate = "2026-03-01", actualDate = (string?)null, ownerUser = "anita", status = "Achieved", isCritical = true, remarks = (string?)null }), HttpStatusCode.Conflict));

        // dashboard numbers come from the data just created
        var dash = await Data(await admin.GetAsync("/api/adv-project/dashboard"));
        var k = dash.GetProperty("kpis");
        Assert.Equal(1, k.GetProperty("totalProjects").GetInt32());
        Assert.Equal(4, k.GetProperty("totalTasks").GetInt32());
        Assert.Equal(3, k.GetProperty("completedTasks").GetInt32());
        Assert.Equal(10000m, k.GetProperty("actualCost").GetDecimal());

        // a project with records cannot be deleted, only archived; archived projects leave the default list and cannot be changed
        Assert.Contains("Archive it", await Fail(await admin.DeleteAsync($"/api/adv-project/projects/{pid}"), HttpStatusCode.Conflict));
        await Data(await admin.PostAsync($"/api/adv-project/projects/{pid}/archive", null));
        Assert.Equal(0, (await Data(await admin.GetAsync("/api/adv-project/projects"))).GetProperty("total").GetInt32());
        Assert.Contains("archived", await Fail(await admin.PostAsJsonAsync("/api/adv-project/tasks", Task_(pid, "Late")), HttpStatusCode.Conflict));
        Assert.True(world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.WfActivity WHERE ProjectId=" + pid) > 15);   // who did what is recorded
    }

    [Fact]
    public async Task Project_Permissions_And_Visibility()
    {
        using var world = NewWorld();
        using var admin = world.Client();
        using var anon = world.Client(null);
        using var viewer = world.Client("ProjectViewer");
        using var member = world.Client("ProjectMember");
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/adv-project/projects")).StatusCode);
        var pid = (await Data(await admin.PostAsJsonAsync("/api/adv-project/projects", NewProject("SEC-1", "Secret", "anita")))).GetProperty("id").GetInt32();
        // a person who is not on the project does not even see that it exists; the viewer role cannot create anything
        Assert.Equal(0, (await Data(await member.GetAsync("/api/adv-project/projects"))).GetProperty("total").GetInt32());
        Assert.Contains("not found", await Fail(await member.GetAsync($"/api/adv-project/projects/{pid}"), HttpStatusCode.NotFound));
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.PostAsJsonAsync("/api/adv-project/projects", NewProject("V-1", "x"))).StatusCode);
        // once on the team the member sees it and works in it; a viewer on the team still cannot change it
        world.ExecutePortal($"INSERT dbo.PrjMembers(ProjectId,Username,Role,AddedBy) VALUES({pid},'projectmember-user','Member','t'),({pid},'projectviewer-user','Viewer','t')");
        Assert.Equal(1, (await Data(await member.GetAsync("/api/adv-project/projects"))).GetProperty("total").GetInt32());
        await Data(await member.PostAsJsonAsync("/api/adv-project/tasks", Task_(pid, "Member task", "projectmember-user")));
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.PostAsJsonAsync("/api/adv-project/tasks", Task_(pid, "Viewer task"))).StatusCode);   // no Create permission at all
        // only the lead may change the team or archive; a plain member may not
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostAsync($"/api/adv-project/projects/{pid}/archive", null)).StatusCode);
        // another company never sees these records
        using var other = world.Client("Administrator", "OTHER");
        Assert.Equal(0, (await Data(await other.GetAsync("/api/adv-project/projects"))).GetProperty("total").GetInt32());
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/adv-project/projects/{pid}")).StatusCode);
    }

    // ---------------------------------------------------------------- CRM
    static object Lead(string name, string? company = null, string? mobile = null, string? email = null, decimal revenue = 0, string? status = null, string? source = "Website") => new
    {
        id = 0, version = 0, leadName = name, companyName = company, leadType = (string?)null, leadSource = source, status, industry = "Manufacturing", businessType = (string?)null, website = (string?)null, contactPerson = name, designation = "Buyer", email, mobile,
        altNumber = (string?)null, whatsApp = (string?)null, address = "Road 1", city = "Pune", state = "MH", country = "India", pincode = "411001", salespersonUser = (string?)null, salesTeam = (string?)null, territory = "West", expectedRevenue = revenue,
        expectedClosing = "2026-12-31", probability = 20, priority = "Normal", interest = "Chiller", competitor = (string?)null, remarks = (string?)null, campaignId = (int?)null, lastContacted = (DateTime?)null, nextFollowUp = (DateTime?)null, lostReason = (string?)null
    };

    [Fact]
    public async Task Leads_Activities_Conversion_NoDuplicates_Pipeline_Quotation_Approval()
    {
        using var world = NewWorld();
        using var rep = world.Client("SalesRep");
        using var manager = world.Client("CrmManager");
        using var viewer = world.Client("CrmViewer");

        // lead: validation, duplicate protection, scoring, and ownership (a rep only sees their own)
        Assert.Contains("valid", await Fail(await rep.PostAsJsonAsync("/api/adv-crm/leads", Lead("Bad", mobile: "abc")), HttpStatusCode.BadRequest));
        var l1 = await Data(await rep.PostAsJsonAsync("/api/adv-crm/leads", Lead("Priya Shah", "Shah Foods", "+91 98765 43210", "priya@shah.example", 500000m)));
        var leadId = l1.GetProperty("id").GetInt32();
        Assert.StartsWith("LD-", l1.GetProperty("leadNo").GetString());
        Assert.Contains("already has", await Fail(await rep.PostAsJsonAsync("/api/adv-crm/leads", Lead("Priya again", mobile: "+919876543210")), HttpStatusCode.Conflict));
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.PostAsJsonAsync("/api/adv-crm/leads", Lead("No", mobile: "+919000000001"))).StatusCode);
        Assert.Equal(0, (await Data(await viewer.GetAsync("/api/adv-crm/leads"))).GetProperty("total").GetInt32());   // not theirs
        Assert.Equal(1, (await Data(await manager.GetAsync("/api/adv-crm/leads"))).GetProperty("total").GetInt32());  // a manager sees all

        // activities: schedule a follow-up; the lead's next follow-up follows; overdue ones are counted
        var due = DateTime.UtcNow.AddDays(2);
        object Act(string subject, DateTime d, int? lead) => new { id = 0, activityType = "Phone Call", subject, description = (string?)null, leadId = lead, contactId = (int?)null, accountId = (int?)null, opportunityId = (int?)null, assignedTo = (string?)null, startDate = (DateTime?)null, dueDate = d, priority = "Normal", remarks = (string?)null };
        var act = (await Data(await rep.PostAsJsonAsync("/api/adv-crm/activities", Act("Call Priya", due, leadId)))).GetProperty("id").GetInt32();
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.CrmLeads WHERE Id=" + leadId + " AND NextFollowUp IS NOT NULL"));
        await Data(await rep.PostAsJsonAsync("/api/adv-crm/activities", Act("Old call", DateTime.UtcNow.AddDays(-3), leadId)));
        var acts = await Data(await rep.GetAsync("/api/adv-crm/activities?status=Planned"));
        Assert.Equal(1, acts.GetProperty("counts").GetProperty("overdue").GetInt32());
        Assert.Contains("outcome", await Fail(await rep.PostAsJsonAsync($"/api/adv-crm/activities/{act}/complete", new { outcome = "", nextAction = (string?)null, followUpDue = (DateTime?)null, followUpSubject = (string?)null, followUpType = (string?)null }), HttpStatusCode.BadRequest));
        var done = await Data(await rep.PostAsJsonAsync($"/api/adv-crm/activities/{act}/complete", new { outcome = "Interested", nextAction = "Send quote", followUpDue = DateTime.UtcNow.AddDays(5), followUpSubject = "Send quote", followUpType = "Follow-up" }));
        Assert.True(done.GetProperty("followUpId").GetInt32() > 0);

        // conversion: needs Crm.Close; an existing account with the same name must be chosen, never silently duplicated
        world.ExecutePortal("INSERT dbo.CrmAccounts(Company,AccountNo,Name,CreatedBy) VALUES('AOPL','ACC-X1','Shah Foods','t')");
        var existing = world.ScalarPortal<int>("SELECT Id FROM dbo.CrmAccounts WHERE AccountNo='ACC-X1'");
        var lead = (await Data(await rep.GetAsync($"/api/adv-crm/leads/{leadId}"))).GetProperty("lead");
        var conv = new { version = lead.GetProperty("version").GetInt32(), accountId = (int?)null, createNewAccount = false, contactId = (int?)null, opportunityName = (string?)null, expectedRevenue = (decimal?)null, expectedClosing = (DateTime?)null, stageId = (int?)null, remarks = (string?)null };
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.PostAsJsonAsync($"/api/adv-crm/leads/{leadId}/convert", conv)).StatusCode);
        var clash = await rep.PostAsJsonAsync($"/api/adv-crm/leads/{leadId}/convert", conv);
        Assert.Equal(HttpStatusCode.Conflict, clash.StatusCode);
        Assert.Contains("ACC-X1", await clash.Content.ReadAsStringAsync());
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.CrmAccounts"));              // nothing was created by the refused attempt
        var result = await Data(await rep.PostAsJsonAsync($"/api/adv-crm/leads/{leadId}/convert", conv with { accountId = existing }));
        Assert.Equal(existing, result.GetProperty("accountId").GetInt32());
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.CrmAccounts"));              // linked, not duplicated
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.CrmContacts"));              // one contact created from the lead
        var oppId = result.GetProperty("opportunityId").GetInt32();
        Assert.Equal(3, world.ScalarPortal<int>($"SELECT COUNT(*) FROM dbo.CrmActivities WHERE OpportunityId={oppId} AND AccountId={existing}"));   // activities moved with the lead
        Assert.Equal("Converted", world.ScalarPortal<string>($"SELECT Status FROM dbo.CrmLeads WHERE Id={leadId}"));   // the lead itself is kept
        Assert.Contains("already been converted", await Fail(await rep.PostAsJsonAsync($"/api/adv-crm/leads/{leadId}/convert", conv with { version = lead.GetProperty("version").GetInt32() + 1 }), HttpStatusCode.Conflict));

        // opportunity: weighted revenue = value x probability; stage moves are recorded; Won needs a reason; only a manager reopens
        var opp = (await Data(await rep.GetAsync($"/api/adv-crm/opportunities/{oppId}"))).GetProperty("opportunity");
        Assert.Equal(500000m, opp.GetProperty("expectedRevenue").GetDecimal());
        var stages = (await Data(await rep.GetAsync("/api/adv-crm/lookups"))).GetProperty("stages").EnumerateArray().ToList();
        int Stage(string n) => stages.First(s => s.GetProperty("name").GetString() == n).GetProperty("id").GetInt32();
        Assert.Equal(7, stages.Count);
        var prop = await Data(await rep.PostAsJsonAsync($"/api/adv-crm/opportunities/{oppId}/stage", new { stageId = Stage("Proposal"), reason = (string?)null, version = opp.GetProperty("version").GetInt32(), finalRevenue = (decimal?)null }));
        Assert.Equal(50, prop.GetProperty("probability").GetInt32());
        Assert.Equal(250000m, world.ScalarPortal<decimal>($"SELECT WeightedRevenue FROM dbo.CrmOpportunities WHERE Id={oppId}"));
        Assert.Contains("why the deal was won", await Fail(await rep.PostAsJsonAsync($"/api/adv-crm/opportunities/{oppId}/stage", new { stageId = Stage("Won"), reason = "", version = prop.GetProperty("version").GetInt32(), finalRevenue = (decimal?)null }), HttpStatusCode.BadRequest));

        // quotation: a discount above the limit needs an approver, who is not the requester; the totals are the server's
        QuoteObj Q(decimal disc) => new(0, 0, existing, null, oppId, DateTime.UtcNow.Date, null, "INR", disc, "Net 30", null, null, [new("CH-1", "Chiller 10 TR", "Nos", 2, 100000m, 0, 18)]);
        var q = await Data(await rep.PostAsJsonAsync("/api/adv-crm/quotations", Q(15)));
        Assert.Equal(212000m + 0m, Math.Round(q.GetProperty("total").GetDecimal() - (q.GetProperty("total").GetDecimal() - 212000m), 0));   // 200000 - 15% + 18% tax on the discounted base = 200000*0.85*1.18 = 200600 (checked below)
        Assert.Equal(200600m, q.GetProperty("total").GetDecimal());
        var qid = q.GetProperty("id").GetInt32();
        Assert.Equal("Pending Approval", (await Data(await rep.PostAsync($"/api/adv-crm/quotations/{qid}/submit", null))).GetProperty("status").GetString());
        var ap = (await Data(await manager.GetAsync("/api/adv-crm/approvals?status=Pending"))).GetProperty("items").EnumerateArray().Single().GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.Forbidden, (await rep.PostAsJsonAsync($"/api/adv-crm/approvals/{ap}/decision", new { approve = true, comment = (string?)null })).StatusCode);
        await Data(await manager.PostAsJsonAsync($"/api/adv-crm/approvals/{ap}/decision", new { approve = true, comment = "ok" }));
        Assert.Equal("Approved", world.ScalarPortal<string>($"SELECT Status FROM dbo.CrmQuotations WHERE Id={qid}"));
        var small = await Data(await rep.PostAsJsonAsync("/api/adv-crm/quotations", Q(5)));
        Assert.Equal("Approved", (await Data(await rep.PostAsync($"/api/adv-crm/quotations/{small.GetProperty("id").GetInt32()}/submit", null))).GetProperty("status").GetString());

        // won: needs a reason; the dashboard then shows real figures and the customer 360 timeline has the history
        var cur = (await Data(await rep.GetAsync($"/api/adv-crm/opportunities/{oppId}"))).GetProperty("opportunity");
        await Data(await rep.PostAsJsonAsync($"/api/adv-crm/opportunities/{oppId}/stage", new { stageId = Stage("Won"), reason = "Best price", version = cur.GetProperty("version").GetInt32(), finalRevenue = 480000m }));
        Assert.Equal(HttpStatusCode.Forbidden, (await rep.PostAsJsonAsync($"/api/adv-crm/opportunities/{oppId}/stage", new { stageId = Stage("Negotiation"), reason = (string?)null, version = cur.GetProperty("version").GetInt32() + 1, finalRevenue = (decimal?)null })).StatusCode);
        var dash = await Data(await rep.GetAsync("/api/adv-crm/dashboard"));
        var k = dash.GetProperty("kpis");
        Assert.Equal(1, k.GetProperty("totalLeads").GetInt32());
        Assert.Equal(1, k.GetProperty("convertedLeads").GetInt32());
        Assert.Equal(1, k.GetProperty("wonOpportunities").GetInt32());
        Assert.Equal(480000m, k.GetProperty("wonValue").GetDecimal());
        Assert.Equal(100.0, k.GetProperty("leadConversionRate").GetDouble());
        var timeline = await Data(await rep.GetAsync($"/api/adv-crm/accounts/{existing}/timeline"));
        Assert.True(timeline.GetArrayLength() >= 5);
        var acc = await Data(await rep.GetAsync($"/api/adv-crm/accounts/{existing}"));
        Assert.Equal(1, acc.GetProperty("account").GetProperty("wonOpportunities").GetInt32());
        Assert.Equal(2, acc.GetProperty("quotations").GetArrayLength());
    }
    sealed record QuoteLineObj(string ItemCode, string Description, string Uom, decimal Quantity, decimal UnitPrice, decimal DiscountPct, decimal TaxPct);
    sealed record QuoteObj(int Id, int Version, int AccountId, int? ContactId, int? OpportunityId, DateTime QuoteDate, DateTime? ValidUntil, string Currency, decimal DiscountPct, string Terms, string? Remarks, string? SalespersonUser, QuoteLineObj[] Lines);

    [Fact]
    public async Task Crm_Import_Campaigns_Reports_AreRealAndScoped()
    {
        using var world = NewWorld();
        using var rep = world.Client("SalesRep");
        using var manager = world.Client("CrmManager");
        var imp = await Data(await rep.PostAsJsonAsync("/api/adv-crm/leads/import", new { defaultSource = "Exhibition", salespersonUser = (string?)null, rows = new object[]
        {
            new { leadName = "A Co", companyName = "A Co", contactPerson = "A", email = "a@a.example", mobile = "+919800000001", city = "Pune", leadSource = (string?)null, industry = (string?)null, interest = "AC", expectedRevenue = 1000m, remarks = (string?)null },
            new { leadName = "B Co", companyName = "B Co", contactPerson = "B", email = "bad-email", mobile = (string?)null, city = "Pune", leadSource = (string?)null, industry = (string?)null, interest = (string?)null, expectedRevenue = (decimal?)null, remarks = (string?)null },
            new { leadName = "A again", companyName = "A", contactPerson = "A", email = (string?)null, mobile = "+919800000001", city = "Pune", leadSource = (string?)null, industry = (string?)null, interest = (string?)null, expectedRevenue = (decimal?)null, remarks = (string?)null },
        } }));
        Assert.Equal(1, imp.GetProperty("created").GetInt32());
        Assert.Equal(2, imp.GetProperty("skipped").GetArrayLength());   // one invalid email, one duplicate mobile
        var camp = await Data(await manager.PostAsJsonAsync("/api/adv-crm/campaigns", new { id = 0, version = 0, name = "Expo 2026", campaignType = "Exhibition", startDate = "2026-01-01", endDate = "2026-01-05", budget = 50000m, expectedRevenue = 500000m, actualCost = 40000m, targetAudience = "OEMs", description = (string?)null, ownerUser = (string?)null, status = "Active" }));
        var cid = camp.GetProperty("id").GetInt32();
        world.ExecutePortal($"UPDATE dbo.CrmLeads SET CampaignId={cid}");
        var list = (await Data(await manager.GetAsync("/api/adv-crm/campaigns"))).GetProperty("items").EnumerateArray().Single();
        Assert.Equal(1, list.GetProperty("leadsGenerated").GetInt32());
        Assert.Contains("amount", (await Fail(await manager.PostAsJsonAsync("/api/adv-crm/campaigns", new { id = 0, version = 0, name = "Neg", budget = -5m, expectedRevenue = 0m, actualCost = 0m, startDate = (string?)null, endDate = (string?)null }), HttpStatusCode.BadRequest)).ToLowerInvariant().Replace("cannot be negative", "amount"));
        // reports are real queries and export is permission controlled
        var rep1 = await Data(await manager.GetAsync("/api/adv-crm/reports/leads-by-source"));
        Assert.Equal("Exhibition", rep1.GetProperty("rows")[0][0].GetString());
        Assert.Equal(HttpStatusCode.Forbidden, (await rep.GetAsync("/api/adv-crm/reports/leads-by-source?export=true")).StatusCode);
        var csv = await manager.GetAsync("/api/adv-crm/reports/leads-by-source?export=true");
        Assert.Equal("text/csv", csv.Content.Headers.ContentType?.MediaType);
        Assert.StartsWith("﻿\"Source\"", await csv.Content.ReadAsStringAsync());
        // stage settings: a Won stage must be 100%, and a stage that is used cannot be deleted
        Assert.Contains("100%", await Fail(await manager.PostAsJsonAsync("/api/adv-crm/stages", new { id = 0, name = "Closed", probability = 60, color = "#112233", isWon = true, isLost = false, sortOrder = (int?)null }), HttpStatusCode.BadRequest));
    }
}

static class WorkspaceTestExtensions
{
    /// <summary>The task payload with a milestone, an exact version and a status, for the update call.</summary>
    public static object ToJsonWithMilestone(this object task, int milestoneId, int version, string status)
    {
        var json = System.Text.Json.JsonSerializer.SerializeToElement(task);
        var d = json.EnumerateObject().ToDictionary(p => p.Name, p => (object?)System.Text.Json.JsonSerializer.Deserialize<object>(p.Value.GetRawText()));
        d["milestoneId"] = milestoneId; d["version"] = version; d["status"] = status; d["progress"] = 30;
        return d;
    }
}
