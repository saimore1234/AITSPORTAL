using System.Data;
using System.Globalization;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers.Workspace;

/// <summary>Activities and follow-ups, campaigns, quotations (local drafts and links to existing SAP quotations), notes, comments and files.</summary>
public sealed partial class CrmController
{
    // ================= activities and follow-ups =================
    public sealed record ActivityInput(int Id, string ActivityType, string Subject, string? Description, int? LeadId, int? ContactId, int? AccountId, int? OpportunityId, string? AssignedTo, DateTime? StartDate, DateTime DueDate,
        string? Priority, string? Remarks);

    const string ActivityColumns = @"a.Id id,a.ActivityNo activityNo,a.ActivityType activityType,a.Subject subject,a.Description description,a.LeadId leadId,l.LeadName leadName,a.ContactId contactId,k.ContactName contactName,a.AccountId accountId,ac.Name accountName,
        a.OpportunityId opportunityId,o.Name opportunityName,a.AssignedTo assignedTo,a.StartDate startDate,a.DueDate dueDate,a.CompletedAt completedAt,a.Status status,a.Priority priority,a.Outcome outcome,a.NextAction nextAction,a.Remarks remarks,a.CreatedBy createdBy,
        CAST(CASE WHEN a.Status='Planned' AND a.DueDate<SYSUTCDATETIME() THEN 1 ELSE 0 END AS bit) overdue";
    const string ActivityFrom = @"FROM dbo.CrmActivities a LEFT JOIN dbo.CrmLeads l ON l.Id=a.LeadId LEFT JOIN dbo.CrmContacts k ON k.Id=a.ContactId LEFT JOIN dbo.CrmAccounts ac ON ac.Id=a.AccountId LEFT JOIN dbo.CrmOpportunities o ON o.Id=a.OpportunityId";

    [HttpGet("activities")]
    public async Task<IActionResult> Activities([FromQuery] string? status, [FromQuery] string? type, [FromQuery] string? assignedTo, [FromQuery] bool mine = false, [FromQuery] bool overdue = false, [FromQuery] bool today = false, [FromQuery] bool followUps = false,
        [FromQuery] int? leadId = null, [FromQuery] int? accountId = null, [FromQuery] int? opportunityId = null, [FromQuery] DateTime? from = null, [FromQuery] DateTime? to = null, [FromQuery] string? q = null,
        [FromQuery] int page = 1, [FromQuery] int? pageSize = null, [FromQuery] bool export = false)
    {
        var all = await SeesAll();
        using var db = Open();
        var size = export ? 5000 : PageSize(pageSize ?? 50);
        var where = $@"a.Company=@Company AND a.Active=1 AND {ActVisible} AND (@status IS NULL OR a.Status=@status) AND (@type IS NULL OR a.ActivityType=@type) AND (@assigned IS NULL OR a.AssignedTo=@assigned) AND (@mine=0 OR a.AssignedTo=@Me)
            AND (@overdue=0 OR (a.Status='Planned' AND a.DueDate<SYSUTCDATETIME())) AND (@today=0 OR (a.Status='Planned' AND CAST(a.DueDate AS date)=CAST(SYSUTCDATETIME() AS date))) AND (@followUps=0 OR (a.ActivityType='Follow-up' OR a.Status='Planned'))
            AND (@leadId IS NULL OR a.LeadId=@leadId) AND (@accountId IS NULL OR a.AccountId=@accountId) AND (@opportunityId IS NULL OR a.OpportunityId=@opportunityId) AND (@from IS NULL OR a.DueDate>=@from) AND (@to IS NULL OR a.DueDate<DATEADD(day,1,@to))
            AND (@q IS NULL OR a.Subject LIKE @like OR a.ActivityNo LIKE @like OR l.LeadName LIKE @like OR ac.Name LIKE @like)";
        var order = followUps || status == "Planned" ? "a.DueDate" : "a.DueDate DESC";
        var prm = new { Company, Me, all = all ? 1 : 0, status = NullIfBlank(status), type = NullIfBlank(type), assigned = NullIfBlank(assignedTo), mine = mine ? 1 : 0, overdue = overdue ? 1 : 0, today = today ? 1 : 0, followUps = followUps ? 1 : 0, leadId, accountId, opportunityId,
            from = from?.Date, to = to?.Date, q = NullIfBlank(q), like = "%" + (q ?? "").Trim() + "%", skip = (Math.Max(page, 1) - 1) * size, size };
        var total = db.ExecuteScalar<int>($"SELECT COUNT(*) {ActivityFrom} WHERE {where}", prm);
        var rows = db.Query($"SELECT {ActivityColumns} {ActivityFrom} WHERE {where} ORDER BY {order},a.Id OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY", prm).ToList();
        var counts = db.QuerySingle($"SELECT SUM(CASE WHEN a.Status='Planned' AND a.DueDate<SYSUTCDATETIME() THEN 1 ELSE 0 END) overdue,SUM(CASE WHEN a.Status='Planned' AND CAST(a.DueDate AS date)=CAST(SYSUTCDATETIME() AS date) THEN 1 ELSE 0 END) today,SUM(CASE WHEN a.Status='Planned' THEN 1 ELSE 0 END) pending FROM dbo.CrmActivities a WHERE a.Company=@Company AND a.Active=1 AND {ActVisible} AND (@mine=0 OR a.AssignedTo=@Me)", prm);
        if (export)
        {
            if (!await Can("Export")) return Fail("You do not have permission to export.", 403);
            return Csv("activities.csv", ["Activity", "Type", "Subject", "Lead", "Account", "Assigned to", "Due", "Status", "Outcome"], rows.Select(r => new object?[] { r.activityNo, r.activityType, r.subject, r.leadName, r.accountName, r.assignedTo, r.dueDate, r.status, r.outcome }));
        }
        return Ok_(new { total, page, pageSize = size, items = rows, counts = new { overdue = (int)(counts.overdue ?? 0), today = (int)(counts.today ?? 0), pending = (int)(counts.pending ?? 0) } });
    }

    void ValidateActivity(IDbConnection db, IDbTransaction tx, ActivityInput i)
    {
        Check(ActivityTypes.Contains(i.ActivityType), "Choose an activity type.");
        Text(i.Subject, 200, "Subject", true); Text(i.Description, 2000, "Description"); Text(i.Remarks, 500, "Remarks");
        Check(i.Priority == null || Priorities.Contains(i.Priority), "Choose a priority.");
        Check(i.StartDate == null || i.DueDate >= i.StartDate, "The due date cannot be before the start.");
        Check(i.LeadId != null || i.AccountId != null || i.OpportunityId != null || i.ContactId != null, "Link the activity to a lead, contact, account or opportunity.");
        Check(i.LeadId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmLeads WHERE Id=@x AND Company=@Company AND Active=1", new { x = i.LeadId, Company }, tx) == 1, "The lead was not found.");
        Check(i.ContactId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmContacts WHERE Id=@x AND Company=@Company AND Active=1", new { x = i.ContactId, Company }, tx) == 1, "The contact was not found.");
        Check(i.AccountId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmAccounts WHERE Id=@x AND Company=@Company AND Active=1", new { x = i.AccountId, Company }, tx) == 1, "The account was not found.");
        Check(i.OpportunityId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunities WHERE Id=@x AND Company=@Company AND Active=1", new { x = i.OpportunityId, Company }, tx) == 1, "The opportunity was not found.");
        Check(UserExists(db, tx, i.AssignedTo), $"'{i.AssignedTo}' is not an active portal user.");
    }

    /// <summary>The next pending follow-up decides a lead's "next follow-up" date; the last completed contact decides "last contacted".</summary>
    void SyncLead(IDbConnection db, IDbTransaction tx, int? leadId)
    {
        if (leadId == null) return;
        db.Execute(@"UPDATE dbo.CrmLeads SET NextFollowUp=(SELECT MIN(DueDate) FROM dbo.CrmActivities WHERE LeadId=@leadId AND Status='Planned' AND Active=1),
            LastContacted=(SELECT MAX(CompletedAt) FROM dbo.CrmActivities WHERE LeadId=@leadId AND Status='Completed' AND Active=1 AND ActivityType IN('Phone Call','Email','Meeting','WhatsApp','Demo','Site Visit')) WHERE Id=@leadId AND Status NOT IN('Converted')", new { leadId }, tx);
    }

    [HttpPost("activities"), RequirePermission("AdvCrm.Create")]
    public Task<IActionResult> CreateActivity(ActivityInput i) => Tx((db, tx) =>
    {
        ValidateActivity(db, tx, i);
        var accountId = i.AccountId ?? (i.OpportunityId != null ? db.QueryFirstOrDefault<int?>("SELECT AccountId FROM dbo.CrmOpportunities WHERE Id=@x", new { x = i.OpportunityId }, tx) : null) ?? (i.ContactId != null ? db.QueryFirstOrDefault<int?>("SELECT AccountId FROM dbo.CrmContacts WHERE Id=@x", new { x = i.ContactId }, tx) : null);
        var no = NextNumber(db, tx, "CrmActivity", "ACT-");
        var assigned = NullIfBlank(i.AssignedTo) ?? Me;
        var id = db.QuerySingle<int>(@"INSERT dbo.CrmActivities(Company,ActivityNo,ActivityType,Subject,Description,LeadId,ContactId,AccountId,OpportunityId,AssignedTo,StartDate,DueDate,Priority,Remarks,CreatedBy) OUTPUT inserted.Id
            VALUES(@Company,@no,@ActivityType,@Subject,@Description,@LeadId,@ContactId,@accountId,@OpportunityId,@assigned,@StartDate,@DueDate,@priority,@Remarks,@Me)",
            new { Company, no, i.ActivityType, i.Subject, i.Description, i.LeadId, i.ContactId, accountId, i.OpportunityId, assigned, i.StartDate, i.DueDate, priority = i.Priority ?? "Normal", i.Remarks, Me }, tx);
        SyncLead(db, tx, i.LeadId);
        Log(db, tx, "Activity", id, "Scheduled", $"{no} {i.ActivityType}: {i.Subject} due {i.DueDate:dd MMM yyyy HH:mm}", null, accountId);
        Notify(db, tx, assigned, $"{i.ActivityType} scheduled for you", $"{i.Subject} · due {i.DueDate:dd MMM HH:mm}", $"/adv-crm/activities?open={id}");
        return Task.FromResult(Ok_(new { id, activityNo = no }));
    });

    [HttpPut("activities/{id:int}"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> UpdateActivity(int id, ActivityInput i) => Tx(async (db, tx) =>
    {
        var a = await LoadActivity(db, tx, id);
        Check((string)a.Status == "Planned", "A completed or cancelled activity cannot be changed.", 409);
        ValidateActivity(db, tx, i);
        db.Execute(@"UPDATE dbo.CrmActivities SET ActivityType=@ActivityType,Subject=@Subject,Description=@Description,LeadId=@LeadId,ContactId=@ContactId,AccountId=@AccountId,OpportunityId=@OpportunityId,AssignedTo=@assigned,StartDate=@StartDate,DueDate=@DueDate,Priority=@priority,Remarks=@Remarks,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id",
            new { id, i.ActivityType, i.Subject, i.Description, i.LeadId, i.ContactId, i.AccountId, i.OpportunityId, assigned = NullIfBlank(i.AssignedTo) ?? (string)a.AssignedTo, i.StartDate, i.DueDate, priority = i.Priority ?? (string)a.Priority, i.Remarks }, tx);
        SyncLead(db, tx, i.LeadId); SyncLead(db, tx, (int?)a.LeadId);
        Log(db, tx, "Activity", id, "Updated", i.Subject, null, i.AccountId);
        return Ok_(new { });
    });

    async Task<dynamic> LoadActivity(IDbConnection db, IDbTransaction? tx, int id)
    {
        var all = await SeesAll();
        var a = db.QuerySingleOrDefault($"SELECT a.* FROM dbo.CrmActivities a WHERE a.Id=@id AND a.Company=@Company AND a.Active=1 AND {ActVisible}", new { id, Company, Me, all = all ? 1 : 0 }, tx);
        if (a == null) throw new WfRule("Activity not found.", 404);
        return a;
    }

    public sealed record CompleteInput(string? Outcome, string? NextAction, DateTime? FollowUpDue, string? FollowUpSubject, string? FollowUpType);
    /// <summary>Completes an activity with its outcome; when a next action and date are given a follow-up is scheduled for the same person and links.</summary>
    [HttpPost("activities/{id:int}/complete"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> CompleteActivity(int id, CompleteInput c) => Tx(async (db, tx) =>
    {
        var a = await LoadActivity(db, tx, id);
        Check((string)a.Status == "Planned", "This activity is already completed or cancelled.", 409);
        Check(!string.IsNullOrWhiteSpace(c.Outcome), "Record the outcome of the activity.");
        Check(c.FollowUpType == null || ActivityTypes.Contains(c.FollowUpType), "Choose a follow-up type.");
        Check(c.FollowUpDue == null || c.FollowUpDue > DateTime.UtcNow.AddMinutes(-5), "The follow-up must be in the future.");
        db.Execute("UPDATE dbo.CrmActivities SET Status='Completed',CompletedAt=SYSUTCDATETIME(),Outcome=@o,NextAction=@n,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, o = Text(c.Outcome, 300, "Outcome", true), n = Text(c.NextAction, 300, "Next action") }, tx);
        int? followId = null;
        if (c.FollowUpDue != null)
        {
            var no = NextNumber(db, tx, "CrmActivity", "ACT-");
            followId = db.QuerySingle<int>(@"INSERT dbo.CrmActivities(Company,ActivityNo,ActivityType,Subject,LeadId,ContactId,AccountId,OpportunityId,AssignedTo,DueDate,Priority,CreatedBy) OUTPUT inserted.Id
                VALUES(@Company,@no,@t,@s,@LeadId,@ContactId,@AccountId,@OpportunityId,@AssignedTo,@due,@Priority,@Me)",
                new { Company, no, t = c.FollowUpType ?? "Follow-up", s = NullIfBlank(c.FollowUpSubject) ?? $"Follow up: {(string)a.Subject}", LeadId = (int?)a.LeadId, ContactId = (int?)a.ContactId, AccountId = (int?)a.AccountId, OpportunityId = (int?)a.OpportunityId, AssignedTo = (string)a.AssignedTo, due = c.FollowUpDue, Priority = (string)a.Priority, Me }, tx);
        }
        SyncLead(db, tx, (int?)a.LeadId);
        Log(db, tx, "Activity", id, "Completed", c.Outcome, null, (int?)a.AccountId);
        return Ok_(new { followUpId = followId });
    });

    [HttpPost("activities/{id:int}/cancel"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> CancelActivity(int id) => Tx(async (db, tx) =>
    {
        var a = await LoadActivity(db, tx, id);
        Check((string)a.Status == "Planned", "Only a planned activity can be cancelled.", 409);
        db.Execute("UPDATE dbo.CrmActivities SET Status='Cancelled',UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id }, tx);
        SyncLead(db, tx, (int?)a.LeadId);
        Log(db, tx, "Activity", id, "Cancelled", (string)a.Subject, null, (int?)a.AccountId);
        return Ok_(new { });
    });

    // ================= campaigns =================
    public sealed record CampaignInput(int Id, int Version, string Name, string? CampaignType, DateTime? StartDate, DateTime? EndDate, decimal Budget, decimal ExpectedRevenue, decimal ActualCost, string? TargetAudience, string? Description, string? OwnerUser, string? Status);
    static readonly string[] CampaignStatuses = ["Planned", "Active", "Completed", "Cancelled"];

    const string CampaignColumns = @"c.Id id,c.CampaignNo campaignNo,c.Name name,c.CampaignType campaignType,c.StartDate startDate,c.EndDate endDate,c.Budget budget,c.ExpectedRevenue expectedRevenue,c.ActualCost actualCost,c.TargetAudience targetAudience,
        c.Description description,c.OwnerUser ownerUser,c.Status status,c.Version version,
        (SELECT COUNT(*) FROM dbo.CrmLeads l WHERE l.CampaignId=c.Id AND l.Active=1) leadsGenerated,(SELECT COUNT(*) FROM dbo.CrmLeads l WHERE l.CampaignId=c.Id AND l.Active=1 AND l.Status='Converted') leadsConverted,
        (SELECT COUNT(*) FROM dbo.CrmOpportunities o WHERE o.CampaignId=c.Id AND o.Active=1) opportunities,(SELECT COUNT(*) FROM dbo.CrmOpportunities o WHERE o.CampaignId=c.Id AND o.Active=1 AND o.Status='Won') wonOpportunities,
        (SELECT ISNULL(SUM(o.ExpectedRevenue),0) FROM dbo.CrmOpportunities o WHERE o.CampaignId=c.Id AND o.Active=1 AND o.Status='Won') wonRevenue";

    [HttpGet("campaigns")]
    public async Task<IActionResult> Campaigns([FromQuery] string? status, [FromQuery] string? q, [FromQuery] bool export = false)
    {
        using var db = Open();
        var rows = db.Query($"SELECT {CampaignColumns} FROM dbo.CrmCampaigns c WHERE c.Company=@Company AND c.Active=1 AND (@status IS NULL OR c.Status=@status) AND (@q IS NULL OR c.Name LIKE @like OR c.CampaignNo LIKE @like) ORDER BY c.Id DESC",
            new { Company, status = NullIfBlank(status), q = NullIfBlank(q), like = "%" + (q ?? "").Trim() + "%" }).Select(r => new { r, rate = (int)r.leadsGenerated > 0 ? Math.Round((double)(int)r.leadsConverted / (int)r.leadsGenerated * 100, 1) : (double?)null }).ToList();
        var shaped = rows.Select(x => { var d = (IDictionary<string, object>)x.r; var o = new Dictionary<string, object?>(d.ToDictionary(k => k.Key, k => (object?)k.Value)) { ["conversionRate"] = x.rate, ["roi"] = (decimal)x.r.actualCost > 0 ? Math.Round(((decimal)x.r.wonRevenue - (decimal)x.r.actualCost) / (decimal)x.r.actualCost * 100, 1) : (decimal?)null }; return o; }).ToList();
        if (export)
        {
            if (!await Can("Export")) return Fail("You do not have permission to export.", 403);
            return Csv("campaigns.csv", ["Campaign", "Name", "Type", "Status", "Start", "End", "Budget", "Cost", "Leads", "Converted", "Opportunities", "Won", "Won revenue", "Conversion %"],
                shaped.Select(r => new object?[] { r["campaignNo"], r["name"], r["campaignType"], r["status"], r["startDate"], r["endDate"], r["budget"], r["actualCost"], r["leadsGenerated"], r["leadsConverted"], r["opportunities"], r["wonOpportunities"], r["wonRevenue"], r["conversionRate"] }));
        }
        return Ok_(new { items = shaped });
    }

    void ValidateCampaign(IDbConnection db, IDbTransaction tx, CampaignInput i)
    {
        Text(i.Name, 150, "Campaign name", true); Text(i.CampaignType, 40, "Campaign type"); Text(i.TargetAudience, 300, "Target audience"); Text(i.Description, 1000, "Description");
        Check(i.Budget >= 0 && i.ExpectedRevenue >= 0 && i.ActualCost >= 0, "Amounts cannot be negative.");
        Check(i.EndDate == null || i.StartDate == null || i.EndDate >= i.StartDate, "The end date cannot be before the start date.");
        Check(i.Status == null || CampaignStatuses.Contains(i.Status), "Choose a campaign status.");
        Check(UserExists(db, tx, i.OwnerUser), $"'{i.OwnerUser}' is not an active portal user.");
    }
    [HttpPost("campaigns"), RequirePermission("AdvCrm.Create")]
    public Task<IActionResult> CreateCampaign(CampaignInput i) => Tx((db, tx) =>
    {
        ValidateCampaign(db, tx, i);
        var no = NextNumber(db, tx, "CrmCampaign", "CMP-");
        var id = db.QuerySingle<int>("INSERT dbo.CrmCampaigns(Company,CampaignNo,Name,CampaignType,StartDate,EndDate,Budget,ExpectedRevenue,ActualCost,TargetAudience,Description,OwnerUser,Status,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@no,@Name,@CampaignType,@s,@e,@Budget,@ExpectedRevenue,@ActualCost,@TargetAudience,@Description,@o,@st,@Me)",
            new { Company, no, i.Name, i.CampaignType, s = i.StartDate?.Date, e = i.EndDate?.Date, i.Budget, i.ExpectedRevenue, i.ActualCost, i.TargetAudience, i.Description, o = NullIfBlank(i.OwnerUser) ?? Me, st = i.Status ?? "Planned", Me }, tx);
        Log(db, tx, "Campaign", id, "Created", $"{no} {i.Name}");
        return Task.FromResult(Ok_(new { id, campaignNo = no }));
    });
    [HttpPut("campaigns/{id:int}"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> UpdateCampaign(int id, CampaignInput i) => Tx((db, tx) =>
    {
        var c = db.QuerySingleOrDefault("SELECT Version FROM dbo.CrmCampaigns WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(c != null, "Campaign not found.", 404); Check((int)c!.Version == i.Version, "This campaign was changed by someone else. Reload it and try again.", 409);
        ValidateCampaign(db, tx, i);
        db.Execute("UPDATE dbo.CrmCampaigns SET Name=@Name,CampaignType=@CampaignType,StartDate=@s,EndDate=@e,Budget=@Budget,ExpectedRevenue=@ExpectedRevenue,ActualCost=@ActualCost,TargetAudience=@TargetAudience,Description=@Description,OwnerUser=@o,Status=ISNULL(@Status,Status),Version=Version+1,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id",
            new { id, i.Name, i.CampaignType, s = i.StartDate?.Date, e = i.EndDate?.Date, i.Budget, i.ExpectedRevenue, i.ActualCost, i.TargetAudience, i.Description, o = NullIfBlank(i.OwnerUser), i.Status }, tx);
        Log(db, tx, "Campaign", id, "Updated", i.Name);
        return Task.FromResult(Ok_(new { version = i.Version + 1 }));
    });
    [HttpDelete("campaigns/{id:int}"), RequirePermission("AdvCrm.Delete")]
    public Task<IActionResult> ArchiveCampaign(int id) => Tx((db, tx) =>
    {
        var c = db.QuerySingleOrDefault("SELECT Name FROM dbo.CrmCampaigns WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(c != null, "Campaign not found.", 404);
        db.Execute("UPDATE dbo.CrmCampaigns SET Active=0,Version=Version+1,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id }, tx);
        Log(db, tx, "Campaign", id, "Archived", (string)c!.Name);
        return Task.FromResult(Ok_(new { }));
    });

    // ================= quotations =================
    public sealed record QuoteLine(string? ItemCode, string Description, string? Uom, decimal Quantity, decimal UnitPrice, decimal DiscountPct, decimal TaxPct);
    public sealed record QuoteInput(int Id, int Version, int AccountId, int? ContactId, int? OpportunityId, DateTime QuoteDate, DateTime? ValidUntil, string? Currency, decimal DiscountPct, string? Terms, string? Remarks, string? SalespersonUser, QuoteLine[] Lines);

    const string QuoteColumns = @"q.Id id,q.QuotationNo quotationNo,q.AccountId accountId,a.Name accountName,q.ContactId contactId,q.OpportunityId opportunityId,o.OpportunityNo opportunityNo,q.QuoteDate quoteDate,q.ValidUntil validUntil,q.Currency currency,q.SubTotal subTotal,
        q.DiscountPct discountPct,q.TaxAmount taxAmount,q.Total total,q.Terms terms,q.Remarks remarks,q.Status status,q.SapDocEntry sapDocEntry,q.SapDocNum sapDocNum,q.SalespersonUser salespersonUser,q.Version version,q.CreatedBy createdBy,q.CreatedAt createdAt,
        CAST(CASE WHEN q.SapDocEntry IS NULL THEN 0 ELSE 1 END AS bit) fromSap";
    const string QuoteFrom = "FROM dbo.CrmQuotations q JOIN dbo.CrmAccounts a ON a.Id=q.AccountId LEFT JOIN dbo.CrmOpportunities o ON o.Id=q.OpportunityId";

    [HttpGet("quotations")]
    public async Task<IActionResult> Quotations([FromQuery] string? status, [FromQuery] int? accountId, [FromQuery] int? opportunityId, [FromQuery] string? q, [FromQuery] int page = 1, [FromQuery] int? pageSize = null, [FromQuery] bool export = false)
    {
        var all = await SeesAll();
        using var db = Open();
        var size = export ? 5000 : PageSize(pageSize);
        var where = $"q.Company=@Company AND q.Active=1 AND {QuoteVisible} AND (@status IS NULL OR q.Status=@status) AND (@accountId IS NULL OR q.AccountId=@accountId) AND (@opportunityId IS NULL OR q.OpportunityId=@opportunityId) AND (@q IS NULL OR q.QuotationNo LIKE @like OR a.Name LIKE @like)";
        var prm = new { Company, Me, all = all ? 1 : 0, status = NullIfBlank(status), accountId, opportunityId, q = NullIfBlank(q), like = "%" + (q ?? "").Trim() + "%", skip = (Math.Max(page, 1) - 1) * size, size };
        var total = db.ExecuteScalar<int>($"SELECT COUNT(*) {QuoteFrom} WHERE {where}", prm);
        var rows = db.Query($"SELECT {QuoteColumns} {QuoteFrom} WHERE {where} ORDER BY q.Id DESC OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY", prm).ToList();
        if (export)
        {
            if (!await Can("Export")) return Fail("You do not have permission to export.", 403);
            return Csv("quotations.csv", ["Quotation", "Account", "Date", "Valid until", "Total", "Currency", "Status", "SAP quotation"], rows.Select(r => new object?[] { r.quotationNo, r.accountName, r.quoteDate, r.validUntil, r.total, r.currency, r.status, r.sapDocNum }));
        }
        return Ok_(new { total, page, pageSize = size, items = rows });
    }

    [HttpGet("quotations/{id:int}")]
    public async Task<IActionResult> QuotationDetail(int id)
    {
        var all = await SeesAll();
        using var db = Open();
        var q = db.QuerySingleOrDefault($"SELECT {QuoteColumns} {QuoteFrom} WHERE q.Id=@id AND q.Company=@Company AND q.Active=1 AND {QuoteVisible}", new { id, Company, Me, all = all ? 1 : 0 });
        if (q == null) return Fail("Quotation not found.", 404);
        var lines = db.Query("SELECT Line line,ItemCode itemCode,Description description,Uom uom,Quantity quantity,UnitPrice unitPrice,DiscountPct discountPct,TaxPct taxPct FROM dbo.CrmQuotationLines WHERE QuotationId=@id ORDER BY Line", new { id });
        var approvals = db.Query("SELECT Id id,Title title,Detail detail,Status status,RequestedBy requestedBy,DecidedBy decidedBy,Comment comment,RequestedAt requestedAt FROM dbo.WfApprovals WHERE Company=@Company AND Module='Crm' AND EntityType='Quotation' AND EntityId=@id ORDER BY Id DESC", new { Company, id });
        var account = db.QuerySingle("SELECT Name name,Address address,City city,State state,Pincode pincode,Email email,Phone phone FROM dbo.CrmAccounts WHERE Id=@a", new { a = (int)q.accountId });
        var contact = q.contactId == null ? null : db.QuerySingleOrDefault("SELECT ContactName contactName,Email email,Mobile mobile FROM dbo.CrmContacts WHERE Id=@c", new { c = (int)q.contactId });
        return Ok_(new { quotation = q, lines, approvals, account, contact });
    }

    /// <summary>Totals are always calculated here from the lines, never taken from the browser.</summary>
    static (decimal sub, decimal tax, decimal total) Totals(QuoteInput i)
    {
        decimal sub = 0, tax = 0;
        foreach (var l in i.Lines)
        {
            var net = Math.Round(l.Quantity * l.UnitPrice * (1 - l.DiscountPct / 100m), 2);
            sub += net; tax += Math.Round(net * l.TaxPct / 100m, 2);
        }
        var disc = Math.Round(sub * i.DiscountPct / 100m, 2);
        var taxAfter = sub == 0 ? 0 : Math.Round(tax * (1 - i.DiscountPct / 100m), 2);
        return (sub, taxAfter, sub - disc + taxAfter);
    }
    void ValidateQuote(IDbConnection db, IDbTransaction tx, QuoteInput i)
    {
        Check(i.Lines is { Length: > 0 and <= 200 }, "Add at least one line.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmAccounts WHERE Id=@a AND Company=@Company AND Active=1", new { a = i.AccountId, Company }, tx) == 1, "Choose an account.");
        Check(i.ContactId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmContacts WHERE Id=@k AND AccountId=@a AND Company=@Company AND Active=1", new { k = i.ContactId, a = i.AccountId, Company }, tx) == 1, "The contact is not on this account.");
        Check(i.OpportunityId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunities WHERE Id=@o AND AccountId=@a AND Company=@Company AND Active=1", new { o = i.OpportunityId, a = i.AccountId, Company }, tx) == 1, "The opportunity is not on this account.");
        Check(i.ValidUntil == null || i.ValidUntil >= i.QuoteDate, "The validity date cannot be before the quotation date.");
        Check(i.DiscountPct is >= 0 and <= 100, "The discount must be between 0 and 100.");
        Text(i.Terms, 1500, "Terms and conditions"); Text(i.Remarks, 500, "Remarks");
        Check(string.IsNullOrWhiteSpace(i.Currency) || i.Currency.Trim().Length == 3, "Use a 3-letter currency code.");
        foreach (var l in i.Lines)
        {
            Text(l.Description, 300, "Line description", true); Text(l.ItemCode, 50, "Item code"); Text(l.Uom, 20, "Unit");
            Check(l.Quantity > 0 && l.Quantity < 1_000_000_000, "Every quantity must be greater than zero.");
            Check(l.UnitPrice >= 0 && l.UnitPrice < 1_000_000_000_000m, "A price cannot be negative.");
            Check(l.DiscountPct is >= 0 and <= 100 && l.TaxPct is >= 0 and <= 100, "Discount and tax are percentages between 0 and 100.");
        }
    }
    void SaveLines(IDbConnection db, IDbTransaction tx, int id, QuoteInput i)
    {
        db.Execute("DELETE FROM dbo.CrmQuotationLines WHERE QuotationId=@id", new { id }, tx);
        var n = 0;
        foreach (var l in i.Lines) db.Execute("INSERT dbo.CrmQuotationLines(QuotationId,Line,ItemCode,Description,Uom,Quantity,UnitPrice,DiscountPct,TaxPct) VALUES(@id,@line,@ItemCode,@Description,@Uom,@Quantity,@UnitPrice,@DiscountPct,@TaxPct)",
            new { id, line = ++n, l.ItemCode, l.Description, l.Uom, l.Quantity, l.UnitPrice, l.DiscountPct, l.TaxPct }, tx);
    }

    [HttpPost("quotations"), RequirePermission("AdvCrm.Create")]
    public Task<IActionResult> CreateQuotation(QuoteInput i) => Tx((db, tx) =>
    {
        ValidateQuote(db, tx, i);
        var (sub, tax, total) = Totals(i);
        var no = NextNumber(db, tx, "CrmQuotation", "QT-");
        var id = db.QuerySingle<int>(@"INSERT dbo.CrmQuotations(Company,QuotationNo,AccountId,ContactId,OpportunityId,QuoteDate,ValidUntil,Currency,SubTotal,DiscountPct,TaxAmount,Total,Terms,Remarks,SalespersonUser,CreatedBy) OUTPUT inserted.Id
            VALUES(@Company,@no,@AccountId,@ContactId,@OpportunityId,@d,@v,@cur,@sub,@DiscountPct,@tax,@total,@Terms,@Remarks,@sp,@Me)",
            new { Company, no, i.AccountId, i.ContactId, i.OpportunityId, d = i.QuoteDate.Date, v = i.ValidUntil?.Date, cur = (i.Currency ?? "INR").Trim().ToUpperInvariant(), sub, i.DiscountPct, tax, total, i.Terms, i.Remarks, sp = NullIfBlank(i.SalespersonUser) ?? Me, Me }, tx);
        SaveLines(db, tx, id, i);
        Log(db, tx, "Quotation", id, "Created", $"{no} {total:N2}", null, i.AccountId);
        return Task.FromResult(Ok_(new { id, quotationNo = no, total }));
    });

    async Task<dynamic> LoadQuote(IDbConnection db, IDbTransaction? tx, int id)
    {
        var all = await SeesAll();
        var q = db.QuerySingleOrDefault($"SELECT q.* FROM dbo.CrmQuotations q WHERE q.Id=@id AND q.Company=@Company AND q.Active=1 AND {QuoteVisible}", new { id, Company, Me, all = all ? 1 : 0 }, tx);
        if (q == null) throw new WfRule("Quotation not found.", 404);
        return q;
    }

    [HttpPut("quotations/{id:int}"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> UpdateQuotation(int id, QuoteInput i) => Tx(async (db, tx) =>
    {
        var q = await LoadQuote(db, tx, id);
        Check((int)q.Version == i.Version, "This quotation was changed by someone else. Reload it and try again.", 409);
        Check(q.SapDocEntry == null, "A quotation linked from SAP is read only. Change it in SAP.", 409);
        Check((string)q.Status is "Draft" or "Rejected", "Only a draft or rejected quotation can be edited.", 409);
        ValidateQuote(db, tx, i);
        var (sub, tax, total) = Totals(i);
        db.Execute(@"UPDATE dbo.CrmQuotations SET AccountId=@AccountId,ContactId=@ContactId,OpportunityId=@OpportunityId,QuoteDate=@d,ValidUntil=@v,Currency=@cur,SubTotal=@sub,DiscountPct=@DiscountPct,TaxAmount=@tax,Total=@total,Terms=@Terms,Remarks=@Remarks,
            Status='Draft',Version=Version+1,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, i.AccountId, i.ContactId, i.OpportunityId, d = i.QuoteDate.Date, v = i.ValidUntil?.Date, cur = (i.Currency ?? (string)q.Currency).Trim().ToUpperInvariant(), sub, i.DiscountPct, tax, total, i.Terms, i.Remarks }, tx);
        SaveLines(db, tx, id, i);
        Log(db, tx, "Quotation", id, "Updated", $"{total:N2}", null, i.AccountId);
        return Ok_(new { total, version = i.Version + 1 });
    });

    /// <summary>Submitting checks the discount against the company limit: within it the quotation is approved at once, above it an approver must decide.</summary>
    [HttpPost("quotations/{id:int}/submit"), RequirePermission("AdvCrm.Submit")]
    public Task<IActionResult> SubmitQuotation(int id) => Tx(async (db, tx) =>
    {
        var q = await LoadQuote(db, tx, id);
        Check((string)q.Status is "Draft" or "Rejected", "Only a draft quotation can be submitted.", 409);
        var limit = decimal.Parse(Setting(db, "QuoteDiscountApprovalPct", "10", tx), CultureInfo.InvariantCulture);
        var maxLine = db.ExecuteScalar<decimal>("SELECT ISNULL(MAX(DiscountPct),0) FROM dbo.CrmQuotationLines WHERE QuotationId=@id", new { id }, tx);
        var discount = Math.Max((decimal)q.DiscountPct, maxLine);
        if (discount > limit && !await Can("Approve"))
        {
            db.Execute("UPDATE dbo.CrmQuotations SET Status='Pending Approval',Version=Version+1,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id }, tx);
            RequestApproval(db, tx, "Quotation", id, $"Approve discount on {(string)q.QuotationNo}", $"Discount {discount:0.##}% is above the {limit:0.##}% limit. Total {(decimal)q.Total:N2}.");
            Log(db, tx, "Quotation", id, "SubmittedForApproval", $"{discount:0.##}% discount", null, (int)q.AccountId);
            return Ok_(new { status = "Pending Approval" });
        }
        db.Execute("UPDATE dbo.CrmQuotations SET Status='Approved',Version=Version+1,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id }, tx);
        Log(db, tx, "Quotation", id, "Approved", discount > limit ? "Approved on submit by an approver" : "Within the discount limit", null, (int)q.AccountId);
        return Ok_(new { status = "Approved" });
    });

    public sealed record QuoteStatus(string Status);
    [HttpPost("quotations/{id:int}/status"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> SetQuoteStatus(int id, QuoteStatus s) => Tx(async (db, tx) =>
    {
        var q = await LoadQuote(db, tx, id);
        var allowed = (string)q.Status switch { "Approved" => new[] { "Sent", "Cancelled" }, "Sent" => ["Accepted", "Declined", "Cancelled"], "Draft" or "Rejected" => ["Cancelled"], "Pending Approval" => ["Cancelled"], _ => Array.Empty<string>() };
        Check(allowed.Contains(s.Status), $"A {((string)q.Status).ToLowerInvariant()} quotation cannot become {s.Status}.", 409);
        db.Execute("UPDATE dbo.CrmQuotations SET Status=@st,Version=Version+1,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, st = s.Status }, tx);
        if (s.Status == "Cancelled") db.Execute("UPDATE dbo.WfApprovals SET Status='Cancelled',DecidedBy=@Me,DecidedAt=SYSUTCDATETIME() WHERE Company=@Company AND Module='Crm' AND EntityType='Quotation' AND EntityId=@id AND Status='Pending'", new { Company, id, Me }, tx);
        Log(db, tx, "Quotation", id, "Status", $"{(string)q.Status} → {s.Status}", null, (int)q.AccountId);
        return Ok_(new { });
    });

    /// <summary>Quotations that already exist in SAP for the account (read only), so one can be linked instead of being created again.</summary>
    [HttpGet("quotations/sap")]
    public IActionResult SapQuotations([FromQuery] int accountId)
    {
        using var db = Open();
        var code = db.QuerySingleOrDefault<string?>("SELECT CardCode FROM dbo.CrmAccounts WHERE Id=@accountId AND Company=@Company AND Active=1", new { accountId, Company });
        if (string.IsNullOrWhiteSpace(code)) return Ok_(new { items = Array.Empty<object>(), note = "This account is not linked to a SAP customer." });
        try
        {
            using var s = sap.CreateConnection();
            var rows = s.Query("SELECT TOP(40) DocEntry docEntry,DocNum docNum,DocDate docDate,DocDueDate validUntil,DocTotal total,DocCur currency,DocStatus docStatus,CANCELED canceled FROM OQUT WHERE CardCode=@code ORDER BY DocEntry DESC", new { code }).ToList();
            var linked = db.Query<int>("SELECT SapDocEntry FROM dbo.CrmQuotations WHERE Company=@Company AND Active=1 AND SapDocEntry IS NOT NULL", new { Company }).ToHashSet();
            return Ok_(new { items = rows.Select(r => new { r.docEntry, r.docNum, r.docDate, r.validUntil, r.total, r.currency, r.docStatus, r.canceled, linked = linked.Contains((int)r.docEntry) }) });
        }
        catch { return Ok_(new { items = Array.Empty<object>(), note = "SAP quotations are not available right now." }); }
    }

    public sealed record LinkQuote(int AccountId, int DocEntry, int? OpportunityId);
    [HttpPost("quotations/link-sap"), RequirePermission("AdvCrm.Create")]
    public Task<IActionResult> LinkSapQuotation(LinkQuote l) => Tx((db, tx) =>
    {
        var acc = db.QuerySingleOrDefault("SELECT CardCode FROM dbo.CrmAccounts WHERE Id=@a AND Company=@Company AND Active=1", new { a = l.AccountId, Company }, tx);
        Check(acc != null && !string.IsNullOrWhiteSpace((string?)acc.CardCode), "The account must be linked to a SAP customer first.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmQuotations WHERE Company=@Company AND SapDocEntry=@e AND Active=1", new { Company, e = l.DocEntry }, tx) == 0, "This SAP quotation is already linked.", 409);
        Check(l.OpportunityId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunities WHERE Id=@o AND AccountId=@a AND Company=@Company AND Active=1", new { o = l.OpportunityId, a = l.AccountId, Company }, tx) == 1, "The opportunity is not on this account.");
        dynamic? d;
        try { using var s = sap.CreateConnection(); d = s.QuerySingleOrDefault("SELECT DocEntry,DocNum,DocDate,DocDueDate,DocTotal,DocCur,VatSum,CANCELED FROM OQUT WHERE DocEntry=@e AND CardCode=@c", new { e = l.DocEntry, c = (string)acc!.CardCode }); }
        catch { throw new WfRule("SAP quotations are not available right now.", 503); }
        Check(d != null, "That quotation does not belong to this customer in SAP.", 404);
        Check((string)d!.CANCELED != "Y", "That SAP quotation is cancelled.");
        var no = NextNumber(db, tx, "CrmQuotation", "QT-");
        var total = (decimal)d.DocTotal; var tax = (decimal)d.VatSum;
        var id = db.QuerySingle<int>(@"INSERT dbo.CrmQuotations(Company,QuotationNo,AccountId,OpportunityId,QuoteDate,ValidUntil,Currency,SubTotal,TaxAmount,Total,Status,SapDocEntry,SapDocNum,SalespersonUser,CreatedBy) OUTPUT inserted.Id
            VALUES(@Company,@no,@a,@o,@d,@v,@cur,@sub,@tax,@total,'Sent',@e,@n,@Me,@Me)",
            new { Company, no, a = l.AccountId, o = l.OpportunityId, d = ((DateTime)d.DocDate).Date, v = d.DocDueDate == null ? (DateTime?)null : ((DateTime)d.DocDueDate).Date, cur = ((string?)d.DocCur ?? "INR").Trim().ToUpperInvariant().PadRight(3)[..3].Trim(), sub = total - tax, tax, total, e = l.DocEntry, n = (int)d.DocNum, Me }, tx);
        Log(db, tx, "Quotation", id, "LinkedToSap", $"{no} ← SAP quotation {(int)d.DocNum}", null, l.AccountId);
        return Task.FromResult(Ok_(new { id, quotationNo = no }));
    });

    // ================= approvals (quotation discounts) =================
    [HttpGet("approvals")]
    public async Task<IActionResult> Approvals([FromQuery] string? status)
    {
        var canDecide = await Can("Approve");
        using var db = Open();
        var rows = db.Query(@"SELECT Id id,EntityType entityType,EntityId entityId,Title title,Detail detail,Status status,RequestedBy requestedBy,RequestedAt requestedAt,DecidedBy decidedBy,DecidedAt decidedAt,Comment comment FROM dbo.WfApprovals
            WHERE Company=@Company AND Module='Crm' AND (@status IS NULL OR Status=@status) AND (RequestedBy=@Me OR @decide=1) ORDER BY CASE Status WHEN 'Pending' THEN 0 ELSE 1 END,Id DESC", new { Company, Me, status = NullIfBlank(status), decide = canDecide ? 1 : 0 });
        return Ok_(new { items = rows, canDecide });
    }
    public sealed record ApprovalDecision(bool Approve, string? Comment);
    [HttpPost("approvals/{id:int}/decision"), RequirePermission("AdvCrm.Approve")]
    public Task<IActionResult> Decide(int id, ApprovalDecision d) => Tx(async (db, tx) =>
    {
        var ap = db.QuerySingleOrDefault("SELECT * FROM dbo.WfApprovals WHERE Id=@id AND Company=@Company AND Module='Crm'", new { id, Company }, tx);
        Check(ap != null, "Approval not found.", 404);
        Check((string)ap!.Status == "Pending", "This request has already been decided.", 409);
        if (!d.Approve) { Check(await Can("Reject"), "You do not have permission to reject.", 403); Check(!string.IsNullOrWhiteSpace(d.Comment), "Give a reason for rejecting."); }
        Check((await AccessAsync())?.IsFullAccess == true || (string)ap.RequestedBy != Me, "You cannot decide your own request.", 403);
        if ((string)ap.EntityType == "Quotation")
        {
            var q = db.QuerySingleOrDefault("SELECT QuotationNo,AccountId,CreatedBy FROM dbo.CrmQuotations WHERE Id=@e AND Company=@Company", new { e = (int)ap.EntityId, Company }, tx); Check(q != null, "The quotation no longer exists.", 404);
            db.Execute("UPDATE dbo.CrmQuotations SET Status=@st,Version=Version+1,UpdatedAt=SYSUTCDATETIME() WHERE Id=@e AND Status='Pending Approval'", new { e = (int)ap.EntityId, st = d.Approve ? "Approved" : "Rejected" }, tx);
            Log(db, tx, "Quotation", (int)ap.EntityId, d.Approve ? "Approved" : "Rejected", d.Comment, null, (int?)q!.AccountId);
        }
        db.Execute("UPDATE dbo.WfApprovals SET Status=@st,DecidedBy=@Me,DecidedAt=SYSUTCDATETIME(),Comment=@c WHERE Id=@id", new { id, st = d.Approve ? "Approved" : "Rejected", Me, c = NullIfBlank(d.Comment) }, tx);
        Notify(db, tx, (string)ap.RequestedBy, $"{(string)ap.Title}: {(d.Approve ? "approved" : "rejected")}", d.Comment, "/adv-crm/quotations");
        return Ok_(new { });
    });

    // ================= notes, comments, files =================
    public sealed record NoteInput(string EntityType, int EntityId, string Body);
    static readonly string[] NoteTypes = ["Lead", "Contact", "Account", "Opportunity"];
    [HttpPost("notes"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> AddNote(NoteInput n) => Tx(async (db, tx) =>
    {
        Check(NoteTypes.Contains(n.EntityType), "Unknown record type.");
        var accountId = await Reach(db, tx, n.EntityType, n.EntityId);
        var id = db.QuerySingle<int>("INSERT dbo.CrmNotes(Company,EntityType,EntityId,Body,CreatedBy) OUTPUT inserted.Id VALUES(@Company,@t,@i,@b,@Me)", new { Company, t = n.EntityType, i = n.EntityId, b = Text(n.Body, 2000, "Note", true), Me }, tx);
        Log(db, tx, n.EntityType, n.EntityId, "NoteAdded", n.Body.Length > 200 ? n.Body[..200] : n.Body, null, accountId);
        return Ok_(new { id });
    });
    [HttpDelete("notes/{id:int}"), RequirePermission("AdvCrm.Delete")]
    public Task<IActionResult> RemoveNote(int id) => Tx(async (db, tx) =>
    {
        var n = db.QuerySingleOrDefault("SELECT * FROM dbo.CrmNotes WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(n != null, "Note not found.", 404);
        Check((string)n!.CreatedBy == Me || await SeesAll(), "You can only remove your own notes.", 403);
        db.Execute("UPDATE dbo.CrmNotes SET Active=0 WHERE Id=@id", new { id }, tx);
        return Ok_(new { });
    });

    static readonly string[] CommentTypes = ["Lead", "Contact", "Account", "Opportunity", "Quotation", "Campaign"];
    /// <summary>Checks that the caller may see the record and returns its account (for the customer timeline).</summary>
    async Task<int?> Reach(IDbConnection db, IDbTransaction? tx, string type, int id)
    {
        Check(CommentTypes.Contains(type), "Unknown record type.");
        var all = await SeesAll(); var prm = new { id, Company, Me, all = all ? 1 : 0 };
        switch (type)
        {
            case "Lead": { var r = db.QuerySingleOrDefault("SELECT l.AccountId FROM dbo.CrmLeads l WHERE l.Id=@id AND l.Company=@Company AND l.Active=1 AND " + LeadVisible, prm, tx); Check(r != null, "Record not found.", 404); return (int?)r!.AccountId; }
            case "Opportunity": { var r = db.QuerySingleOrDefault("SELECT o.AccountId FROM dbo.CrmOpportunities o WHERE o.Id=@id AND o.Company=@Company AND o.Active=1 AND " + OppVisible, prm, tx); Check(r != null, "Record not found.", 404); return (int?)r!.AccountId; }
            case "Quotation": { var r = db.QuerySingleOrDefault("SELECT q.AccountId FROM dbo.CrmQuotations q WHERE q.Id=@id AND q.Company=@Company AND q.Active=1 AND " + QuoteVisible, prm, tx); Check(r != null, "Record not found.", 404); return (int?)r!.AccountId; }
            case "Account": Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmAccounts WHERE Id=@id AND Company=@Company AND Active=1", prm, tx) == 1, "Record not found.", 404); return id;
            case "Contact": { var r = db.QuerySingleOrDefault("SELECT AccountId FROM dbo.CrmContacts WHERE Id=@id AND Company=@Company AND Active=1", prm, tx); Check(r != null, "Record not found.", 404); return (int?)r!.AccountId; }
            default: Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmCampaigns WHERE Id=@id AND Company=@Company AND Active=1", prm, tx) == 1, "Record not found.", 404); return null;
        }
    }

    [HttpGet("comments")]
    public async Task<IActionResult> Comments([FromQuery] string entityType, [FromQuery] int entityId)
    { try { using var db = Open(); await Reach(db, null, entityType, entityId); return CommentsFor(entityType, entityId); } catch (WfRule ex) { return Fail(ex.Message, ex.Status); } }
    [HttpPost("comments"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> PostComment(CommentInput c) => Tx(async (db, tx) =>
    {
        var accountId = await Reach(db, tx, c.EntityType, c.EntityId);
        return Ok_(new { id = AddComment(db, tx, c, $"/adv-crm/{c.EntityType.ToLowerInvariant()}s?open={c.EntityId}", null, accountId) });
    });

    [HttpGet("files")]
    public async Task<IActionResult> Files([FromQuery] string entityType, [FromQuery] int entityId)
    { try { using var db = Open(); await Reach(db, null, entityType, entityId); return FilesFor(entityType, entityId); } catch (WfRule ex) { return Fail(ex.Message, ex.Status); } }
    [HttpPost("files"), RequirePermission("AdvCrm.Create"), RequestSizeLimit(30L * 1024 * 1024)]
    public async Task<IActionResult> Upload([FromForm] string entityType, [FromForm] int entityId, [FromForm] IFormFile file, [FromForm] string? category, [FromForm] string? name, [FromForm] Guid? docKey, CancellationToken ct)
    {
        try { int? acc; using (var db = Open()) { acc = await Reach(db, null, entityType, entityId); } return await SaveFile(entityType, entityId, category ?? "Other", name, docKey, file, null, acc, ct); }
        catch (WfRule ex) { return Fail(ex.Message, ex.Status); }
    }
    [HttpGet("files/{fileId:int}/download")]
    public async Task<IActionResult> Download(int fileId, [FromQuery] string entityType, [FromQuery] int entityId)
    { try { using var db = Open(); await Reach(db, null, entityType, entityId); return DownloadFile(fileId, entityType, entityId); } catch (WfRule ex) { return Fail(ex.Message, ex.Status); } }
    [HttpDelete("files/{docKey:guid}")]
    public Task<IActionResult> RemoveFile(Guid docKey, [FromQuery] string entityType, [FromQuery] int entityId) => Tx(async (db, tx) =>
    {
        await Reach(db, tx, entityType, entityId);
        var owner = db.QueryFirstOrDefault<string>("SELECT TOP(1) UploadedBy FROM dbo.WfFiles WHERE DocKey=@docKey AND Company=@Company AND Module='Crm' AND EntityType=@entityType AND EntityId=@entityId AND Active=1", new { docKey, Company, entityType, entityId }, tx);
        Check(owner != null, "File not found.", 404);
        Check(owner == Me || await Can("Delete"), "You can only remove files you uploaded.", 403);
        db.Execute("UPDATE dbo.WfFiles SET Active=0 WHERE DocKey=@docKey AND Company=@Company", new { docKey, Company }, tx);
        return Ok_(new { });
    });

    [HttpGet("notifications")] public IActionResult Notifications([FromQuery] bool unread = false) => NotificationsList(unread);
    public sealed record ReadInput(long[]? Ids);
    [HttpPost("notifications/read")] public IActionResult MarkRead(ReadInput r) => NotificationsRead(r.Ids);
    [HttpGet("filters")] public IActionResult Filters([FromQuery] string page) => FiltersFor(page);
    [HttpPost("filters")] public IActionResult SaveFilterEndpoint(FilterInput f) => SaveFilter(f);
    [HttpDelete("filters/{id:int}")] public IActionResult RemoveFilter(int id) => DeleteFilter(id);
}
