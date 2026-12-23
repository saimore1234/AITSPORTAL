using System.Data;
using System.Globalization;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers.Workspace;

/// <summary>Leads (import, export, conversion) and opportunities (stages, history, pipeline).</summary>
public sealed partial class CrmController
{
    // ================= leads =================
    public sealed record LeadInput(int Id, int Version, string LeadName, string? CompanyName, string? LeadType, string? LeadSource, string? Status, string? Industry, string? BusinessType, string? Website,
        string? ContactPerson, string? Designation, string? Email, string? Mobile, string? AltNumber, string? WhatsApp, string? Address, string? City, string? State, string? Country, string? Pincode,
        string? SalespersonUser, string? SalesTeam, string? Territory, decimal ExpectedRevenue, DateTime? ExpectedClosing, int? Probability, string? Priority, string? Interest, string? Competitor, string? Remarks,
        int? CampaignId, DateTime? LastContacted, DateTime? NextFollowUp, string? LostReason);

    const string LeadColumns = @"l.Id id,l.LeadNo leadNo,l.LeadName leadName,l.CompanyName companyName,l.LeadType leadType,l.LeadSource leadSource,l.Status status,l.Industry industry,l.BusinessType businessType,l.Website website,
        l.ContactPerson contactPerson,l.Designation designation,l.Email email,l.Mobile mobile,l.AltNumber altNumber,l.WhatsApp whatsApp,l.Address address,l.City city,l.State state,l.Country country,l.Pincode pincode,
        l.SalespersonUser salespersonUser,l.SalesTeam salesTeam,l.Territory territory,l.ExpectedRevenue expectedRevenue,l.ExpectedClosing expectedClosing,l.Probability probability,l.Priority priority,l.Interest interest,
        l.Competitor competitor,l.Remarks remarks,l.CampaignId campaignId,c.Name campaignName,l.LastContacted lastContacted,l.NextFollowUp nextFollowUp,l.LeadScore leadScore,l.ConvertedAt convertedAt,l.ConvertedBy convertedBy,
        l.AccountId accountId,l.ContactId contactId,l.OpportunityId opportunityId,l.LostReason lostReason,l.Version version,l.CreatedBy createdBy,l.CreatedAt createdAt,
        CAST(CASE WHEN l.NextFollowUp<SYSUTCDATETIME() AND l.Status NOT IN('Converted','Lost','Unqualified') THEN 1 ELSE 0 END AS bit) followUpOverdue";
    const string LeadFrom = "FROM dbo.CrmLeads l LEFT JOIN dbo.CrmCampaigns c ON c.Id=l.CampaignId";

    /// <summary>A simple, explainable score from what is known about the lead: reachable contact details, a stated need, expected value, probability and recent contact.</summary>
    static int Score(LeadInput i)
    {
        var s = 0;
        if (!string.IsNullOrWhiteSpace(i.Mobile) || !string.IsNullOrWhiteSpace(i.WhatsApp)) s += 15;
        if (!string.IsNullOrWhiteSpace(i.Email)) s += 10;
        if (!string.IsNullOrWhiteSpace(i.CompanyName)) s += 10;
        if (!string.IsNullOrWhiteSpace(i.Interest)) s += 15;
        s += i.ExpectedRevenue >= 1_000_000 ? 20 : i.ExpectedRevenue >= 100_000 ? 12 : i.ExpectedRevenue > 0 ? 5 : 0;
        s += (i.Probability ?? 10) / 5;
        if (i.LastContacted != null && (DateTime.UtcNow - i.LastContacted.Value).TotalDays <= 14) s += 10;
        if (i.Status is "Qualified") s += 10;
        return Math.Min(s, 100);
    }

    [HttpGet("leads")]
    public async Task<IActionResult> Leads([FromQuery] string? q, [FromQuery] string? status, [FromQuery] string? source, [FromQuery] string? salesperson, [FromQuery] string? priority, [FromQuery] bool mine = false,
        [FromQuery] bool overdueFollowUp = false, [FromQuery] int? campaignId = null, [FromQuery] string? sort = null, [FromQuery] int page = 1, [FromQuery] int? pageSize = null, [FromQuery] bool export = false)
    {
        var all = await SeesAll();
        using var db = Open();
        var size = export ? 5000 : PageSize(pageSize);
        var where = $@"l.Company=@Company AND l.Active=1 AND {LeadVisible} AND (@status IS NULL OR l.Status=@status) AND (@source IS NULL OR l.LeadSource=@source) AND (@salesperson IS NULL OR l.SalespersonUser=@salesperson) AND (@priority IS NULL OR l.Priority=@priority)
            AND (@mine=0 OR l.SalespersonUser=@Me) AND (@overdue=0 OR (l.NextFollowUp<SYSUTCDATETIME() AND l.Status NOT IN('Converted','Lost','Unqualified'))) AND (@campaignId IS NULL OR l.CampaignId=@campaignId)
            AND (@q IS NULL OR l.LeadName LIKE @like OR l.CompanyName LIKE @like OR l.ContactPerson LIKE @like OR l.Email LIKE @like OR l.Mobile LIKE @like OR l.LeadNo LIKE @like OR l.City LIKE @like)";
        var order = sort switch { "score" => "l.LeadScore DESC", "value" => "l.ExpectedRevenue DESC", "followup" => "CASE WHEN l.NextFollowUp IS NULL THEN 1 ELSE 0 END,l.NextFollowUp", "name" => "l.LeadName", _ => "l.CreatedAt DESC" };
        var prm = new { Company, Me, all = all ? 1 : 0, status = NullIfBlank(status), source = NullIfBlank(source), salesperson = NullIfBlank(salesperson), priority = NullIfBlank(priority), mine = mine ? 1 : 0, overdue = overdueFollowUp ? 1 : 0, campaignId,
            q = NullIfBlank(q), like = "%" + (q ?? "").Trim() + "%", skip = (Math.Max(page, 1) - 1) * size, size };
        var total = db.ExecuteScalar<int>($"SELECT COUNT(*) {LeadFrom} WHERE {where}", prm);
        var rows = db.Query($"SELECT {LeadColumns} {LeadFrom} WHERE {where} ORDER BY {order},l.Id DESC OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY", prm).ToList();
        if (export)
        {
            if (!await Can("Export")) return Fail("You do not have permission to export.", 403);
            return Csv("leads.csv", ["Lead", "Name", "Company", "Status", "Source", "Contact", "Mobile", "Email", "City", "Salesperson", "Expected revenue", "Probability %", "Next follow-up", "Score"],
                rows.Select(r => new object?[] { r.leadNo, r.leadName, r.companyName, r.status, r.leadSource, r.contactPerson, r.mobile, r.email, r.city, r.salespersonUser, r.expectedRevenue, r.probability, r.nextFollowUp, r.leadScore }));
        }
        return Ok_(new { total, page, pageSize = size, items = rows });
    }

    [HttpGet("leads/{id:int}")]
    public async Task<IActionResult> LeadDetail(int id)
    {
        var all = await SeesAll();
        using var db = Open();
        var l = db.QuerySingleOrDefault($"SELECT {LeadColumns} {LeadFrom} WHERE l.Id=@id AND l.Company=@Company AND l.Active=1 AND {LeadVisible}", new { id, Company, Me, all = all ? 1 : 0 });
        if (l == null) return Fail("Lead not found.", 404);
        var prm = new { Company, id, Me, all = all ? 1 : 0 };
        var acts = db.Query($"SELECT a.Id id,a.ActivityNo activityNo,a.ActivityType activityType,a.Subject subject,a.DueDate dueDate,a.CompletedAt completedAt,a.Status status,a.AssignedTo assignedTo,a.Outcome outcome,a.NextAction nextAction FROM dbo.CrmActivities a WHERE a.Company=@Company AND a.LeadId=@id AND a.Active=1 AND {ActVisible} ORDER BY a.DueDate DESC", prm);
        var notes = db.Query("SELECT Id id,Body body,CreatedBy createdBy,CreatedAt createdAt FROM dbo.CrmNotes WHERE Company=@Company AND EntityType='Lead' AND EntityId=@id AND Active=1 ORDER BY Id DESC", prm);
        var history = db.Query("SELECT TOP(100) Action action,Detail detail,Actor actor,At at FROM dbo.WfActivity WHERE Company=@Company AND Module='Crm' AND EntityType='Lead' AND EntityId=@id ORDER BY Id DESC", prm);
        return Ok_(new { lead = l, activities = acts, notes, history });
    }

    void ValidateLead(IDbConnection db, IDbTransaction tx, LeadInput i)
    {
        Text(i.LeadName, 200, "Lead name", true); Text(i.CompanyName, 200, "Company name"); Text(i.LeadType, 40, "Lead type"); Text(i.LeadSource, 60, "Lead source"); Text(i.Industry, 80, "Industry");
        Text(i.BusinessType, 80, "Business type"); Text(i.Website, 200, "Website"); Text(i.ContactPerson, 120, "Contact person"); Text(i.Designation, 80, "Designation"); Text(i.Address, 300, "Address");
        Text(i.City, 80, "City"); Text(i.State, 80, "State"); Text(i.Country, 80, "Country"); Text(i.SalesTeam, 80, "Sales team"); Text(i.Territory, 80, "Territory"); Text(i.Interest, 300, "Product / service interest");
        Text(i.Competitor, 120, "Competitor"); Text(i.Remarks, 1000, "Remarks"); Check(i.Pincode == null || i.Pincode.Length <= 15, "The pincode is too long.");
        Mail(i.Email); Mobile(i.Mobile, "Mobile number"); Mobile(i.AltNumber, "Alternate number"); Mobile(i.WhatsApp, "WhatsApp number");
        Check(i.Status == null || LeadStatuses.Contains(i.Status), "Choose a lead status.");
        Check(i.Priority == null || Priorities.Contains(i.Priority), "Choose a priority.");
        Check(i.ExpectedRevenue >= 0 && i.ExpectedRevenue < 1_000_000_000_000m, "Expected revenue cannot be negative.");
        Check(i.Probability == null || i.Probability is >= 0 and <= 100, "Probability must be between 0 and 100.");
        Check(UserExists(db, tx, i.SalespersonUser), $"The salesperson '{i.SalespersonUser}' is not an active portal user.");
        Check(i.CampaignId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmCampaigns WHERE Id=@c AND Company=@Company AND Active=1", new { c = i.CampaignId, Company }, tx) == 1, "The campaign was not found.");
    }

    /// <summary>The same person entered twice: a lead with the same mobile or email that is still being worked.</summary>
    string? DuplicateLead(IDbConnection db, IDbTransaction tx, LeadInput i, int? selfId)
    {
        var mobile = Mobile(i.Mobile, "Mobile number"); var mail = Mail(i.Email);
        if (mobile == null && mail == null) return null;
        var d = db.QueryFirstOrDefault("SELECT TOP(1) LeadNo,LeadName FROM dbo.CrmLeads WHERE Company=@Company AND Active=1 AND Status NOT IN('Converted','Lost') AND (@selfId IS NULL OR Id<>@selfId) AND ((@mobile IS NOT NULL AND Mobile=@mobile) OR (@mail IS NOT NULL AND Email=@mail))", new { Company, selfId, mobile, mail }, tx);
        return d == null ? null : $"{(string)d.LeadName} ({(string)d.LeadNo}) already has this mobile number or email.";
    }

    [HttpPost("leads"), RequirePermission("AdvCrm.Create")]
    public Task<IActionResult> CreateLead(LeadInput i, [FromQuery] bool allowDuplicate = false) => Tx((db, tx) =>
    {
        ValidateLead(db, tx, i);
        var dup = DuplicateLead(db, tx, i, null);
        if (dup != null && !allowDuplicate) return Task.FromResult(Fail(dup + " Open that lead instead, or save anyway.", 409));
        var no = NextNumber(db, tx, "CrmLead", "LD-");
        var id = InsertLead(db, tx, i, no);
        Log(db, tx, "Lead", id, "Created", $"{no} {i.LeadName}");
        Notify(db, tx, NullIfBlank(i.SalespersonUser), $"Lead {no} assigned to you", i.LeadName, $"/adv-crm/leads?open={id}");
        return Task.FromResult(Ok_(new { id, leadNo = no }));
    });

    int InsertLead(IDbConnection db, IDbTransaction tx, LeadInput i, string no) =>
        db.QuerySingle<int>(@"INSERT dbo.CrmLeads(Company,LeadNo,LeadName,CompanyName,LeadType,LeadSource,Status,Industry,BusinessType,Website,ContactPerson,Designation,Email,Mobile,AltNumber,WhatsApp,Address,City,State,Country,Pincode,
                SalespersonUser,SalesTeam,Territory,ExpectedRevenue,ExpectedClosing,Probability,Priority,Interest,Competitor,Remarks,CampaignId,LastContacted,NextFollowUp,LeadScore,CreatedBy) OUTPUT inserted.Id
            VALUES(@Company,@no,@LeadName,@CompanyName,@LeadType,@LeadSource,@status,@Industry,@BusinessType,@Website,@ContactPerson,@Designation,@mail,@mobile,@alt,@wa,@Address,@City,@State,@Country,@Pincode,
                @sp,@SalesTeam,@Territory,@ExpectedRevenue,@ExpectedClosing,@prob,@priority,@Interest,@Competitor,@Remarks,@CampaignId,@LastContacted,@NextFollowUp,@score,@Me)",
            new { Company, no, i.LeadName, i.CompanyName, i.LeadType, i.LeadSource, status = i.Status is "Converted" or null ? "New" : i.Status, i.Industry, i.BusinessType, i.Website, i.ContactPerson, i.Designation, mail = Mail(i.Email), mobile = Mobile(i.Mobile, "Mobile number"), alt = Mobile(i.AltNumber, "Alternate number"),
                  wa = Mobile(i.WhatsApp, "WhatsApp number"), i.Address, i.City, i.State, i.Country, i.Pincode, sp = NullIfBlank(i.SalespersonUser) ?? Me, i.SalesTeam, i.Territory, i.ExpectedRevenue, ExpectedClosing = i.ExpectedClosing?.Date, prob = i.Probability ?? 10, priority = i.Priority ?? "Normal",
                  i.Interest, i.Competitor, i.Remarks, i.CampaignId, i.LastContacted, i.NextFollowUp, score = Score(i), Me }, tx);

    [HttpPut("leads/{id:int}"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> UpdateLead(int id, LeadInput i) => Tx(async (db, tx) =>
    {
        var l = await LoadLead(db, tx, id);
        Check((int)l.Version == i.Version, "This lead was changed by someone else. Reload it and try again.", 409);
        Check((string)l.Status != "Converted", "A converted lead is kept as it was. Open its account or opportunity instead.", 409);
        ValidateLead(db, tx, i);
        Check(i.Status != "Converted", "Use Convert to turn a lead into an account and opportunity.");
        Check(i.Status is not ("Lost" or "Unqualified") || !string.IsNullOrWhiteSpace(i.LostReason), "Give the reason this lead is lost or unqualified.");
        var dup = DuplicateLead(db, tx, i, id);
        Check(dup == null, dup ?? "", 409);
        var oldSp = (string?)l.SalespersonUser;
        db.Execute(@"UPDATE dbo.CrmLeads SET LeadName=@LeadName,CompanyName=@CompanyName,LeadType=@LeadType,LeadSource=@LeadSource,Status=@status,Industry=@Industry,BusinessType=@BusinessType,Website=@Website,ContactPerson=@ContactPerson,Designation=@Designation,
                Email=@mail,Mobile=@mobile,AltNumber=@alt,WhatsApp=@wa,Address=@Address,City=@City,State=@State,Country=@Country,Pincode=@Pincode,SalespersonUser=@sp,SalesTeam=@SalesTeam,Territory=@Territory,ExpectedRevenue=@ExpectedRevenue,
                ExpectedClosing=@ExpectedClosing,Probability=@prob,Priority=@priority,Interest=@Interest,Competitor=@Competitor,Remarks=@Remarks,CampaignId=@CampaignId,LastContacted=@LastContacted,NextFollowUp=@NextFollowUp,LeadScore=@score,
                LostReason=@lost,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id",
            new { id, i.LeadName, i.CompanyName, i.LeadType, i.LeadSource, status = i.Status ?? (string)l.Status, i.Industry, i.BusinessType, i.Website, i.ContactPerson, i.Designation, mail = Mail(i.Email), mobile = Mobile(i.Mobile, "Mobile number"), alt = Mobile(i.AltNumber, "Alternate number"),
                  wa = Mobile(i.WhatsApp, "WhatsApp number"), i.Address, i.City, i.State, i.Country, i.Pincode, sp = NullIfBlank(i.SalespersonUser), i.SalesTeam, i.Territory, i.ExpectedRevenue, ExpectedClosing = i.ExpectedClosing?.Date, prob = i.Probability ?? (int)l.Probability,
                  priority = i.Priority ?? (string)l.Priority, i.Interest, i.Competitor, i.Remarks, i.CampaignId, i.LastContacted, i.NextFollowUp, score = Score(i), lost = i.Status is "Lost" or "Unqualified" ? NullIfBlank(i.LostReason) : null, Me }, tx);
        Log(db, tx, "Lead", id, (string)l.Status != (i.Status ?? (string)l.Status) ? "StatusChanged" : "Updated", (string)l.Status != (i.Status ?? (string)l.Status) ? $"{(string)l.Status} → {i.Status}" : i.LeadName);
        if (!string.IsNullOrWhiteSpace(i.SalespersonUser) && i.SalespersonUser != oldSp) Notify(db, tx, i.SalespersonUser, $"Lead {(string)l.LeadNo} assigned to you", i.LeadName, $"/adv-crm/leads?open={id}");
        return Ok_(new { version = i.Version + 1 });
    });

    async Task<dynamic> LoadLead(IDbConnection db, IDbTransaction? tx, int id)
    {
        var all = await SeesAll();
        var l = db.QuerySingleOrDefault($"SELECT l.* FROM dbo.CrmLeads l WHERE l.Id=@id AND l.Company=@Company AND l.Active=1 AND {LeadVisible}", new { id, Company, Me, all = all ? 1 : 0 }, tx);
        if (l == null) throw new WfRule("Lead not found.", 404);
        return l;
    }

    [HttpDelete("leads/{id:int}"), RequirePermission("AdvCrm.Delete")]
    public Task<IActionResult> ArchiveLead(int id) => Tx(async (db, tx) =>
    {
        var l = await LoadLead(db, tx, id);
        Check((string)l.Status != "Converted", "A converted lead is part of the sales history and cannot be removed.", 409);
        db.Execute("UPDATE dbo.CrmLeads SET Active=0,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, Me }, tx);
        Log(db, tx, "Lead", id, "Archived", (string)l.LeadName);
        return Ok_(new { });
    });

    public sealed record ImportRow(string? LeadName, string? CompanyName, string? ContactPerson, string? Email, string? Mobile, string? City, string? LeadSource, string? Industry, string? Interest, decimal? ExpectedRevenue, string? Remarks);
    public sealed record ImportInput(ImportRow[] Rows, string? DefaultSource, string? SalespersonUser);
    /// <summary>Import from a spreadsheet the browser has read: every row is checked on its own, duplicates are skipped and reported, the rest are saved in one transaction.</summary>
    [HttpPost("leads/import"), RequirePermission("AdvCrm.Create")]
    public Task<IActionResult> ImportLeads(ImportInput imp) => Tx((db, tx) =>
    {
        Check(imp.Rows is { Length: > 0 and <= 1000 }, "Send between 1 and 1000 rows.");
        Check(UserExists(db, tx, imp.SalespersonUser), "The salesperson is not an active portal user.");
        int created = 0; var skipped = new List<object>(); var row = 0;
        foreach (var r in imp.Rows)
        {
            row++;
            try
            {
                var input = new LeadInput(0, 0, r.LeadName ?? r.CompanyName ?? r.ContactPerson ?? "", r.CompanyName, null, r.LeadSource ?? imp.DefaultSource, "New", r.Industry, null, null, r.ContactPerson, null, r.Email, r.Mobile, null, null, null, r.City, null, null, null,
                    NullIfBlank(imp.SalespersonUser) ?? Me, null, null, r.ExpectedRevenue ?? 0, null, 10, "Normal", r.Interest, null, r.Remarks, null, null, null, null);
                ValidateLead(db, tx, input);
                var dup = DuplicateLead(db, tx, input, null);
                if (dup != null) { skipped.Add(new { row, reason = dup }); continue; }
                var id = InsertLead(db, tx, input, NextNumber(db, tx, "CrmLead", "LD-"));
                Log(db, tx, "Lead", id, "Imported", input.LeadName);
                created++;
            }
            catch (WfRule ex) { skipped.Add(new { row, reason = ex.Message }); }
        }
        return Task.FromResult(Ok_(new { created, skipped }));
    });

    // ---- conversion ----
    public sealed record ConvertInput(int Version, int? AccountId, bool CreateNewAccount, int? ContactId, string? OpportunityName, decimal? ExpectedRevenue, DateTime? ExpectedClosing, int? StageId, string? Remarks);
    /// <summary>
    /// Turns a lead into an account, a contact and an opportunity without duplicating records. When a matching account (same name, SAP code, or a contact with the same mobile or email) already exists
    /// the caller must choose it, or confirm a new one. The lead itself is kept, marked Converted, and its activities and notes move to the new opportunity.
    /// </summary>
    [HttpPost("leads/{id:int}/convert"), RequirePermission("AdvCrm.Close")]
    public Task<IActionResult> Convert(int id, ConvertInput c) => Tx(async (db, tx) =>
    {
        var l = await LoadLead(db, tx, id);
        Check((string)l.Status != "Converted", "This lead has already been converted.", 409);
        Check((string)l.Status is not ("Lost" or "Unqualified"), "Reopen the lead (set it Qualified) before converting it.", 409);
        Check((int)l.Version == c.Version, "This lead was changed by someone else. Reload it and try again.", 409);
        EnsureStages(db, tx);
        int accountId;
        if (c.AccountId != null)
        {
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmAccounts WHERE Id=@a AND Company=@Company AND Active=1", new { a = c.AccountId, Company }, tx) == 1, "The account was not found.");
            accountId = c.AccountId.Value;
        }
        else
        {
            var name = ((string?)l.CompanyName) is { Length: > 0 } cn ? cn : (string)l.LeadName;
            var n = Norm(name);
            var mobile = (string?)l.Mobile; var mail = (string?)l.Email;
            var matches = db.Query(@"SELECT DISTINCT a.Id id,a.AccountNo accountNo,a.Name name,a.CardCode cardCode FROM dbo.CrmAccounts a LEFT JOIN dbo.CrmContacts k ON k.AccountId=a.Id AND k.Active=1
                WHERE a.Company=@Company AND a.Active=1 AND (REPLACE(REPLACE(REPLACE(REPLACE(LOWER(a.Name),' ',''),'.',''),',',''),'-','')=@n OR (@mobile IS NOT NULL AND k.Mobile=@mobile) OR (@mail IS NOT NULL AND k.Email=@mail))", new { Company, n, mobile, mail }, tx).ToList();
            if (matches.Count > 0 && !c.CreateNewAccount)
                return new ObjectResult(new { success = false, message = "A matching account already exists. Choose it, or confirm creating a new account.", data = new { matches } }) { StatusCode = 409 };
            var no = NextNumber(db, tx, "CrmAccount", "ACC-");
            accountId = db.QuerySingle<int>(@"INSERT dbo.CrmAccounts(Company,AccountNo,Name,Industry,Territory,Website,Email,Phone,Address,City,State,Country,Pincode,SalespersonUser,CreatedBy) OUTPUT inserted.Id
                VALUES(@Company,@no,@name,@Industry,@Territory,@Website,@Email,@Mobile,@Address,@City,@State,@Country,@Pincode,@SalespersonUser,@Me)",
                new { Company, no, name, Industry = (string?)l.Industry, Territory = (string?)l.Territory, Website = (string?)l.Website, Email = (string?)l.Email, Mobile = (string?)l.Mobile, Address = (string?)l.Address, City = (string?)l.City, State = (string?)l.State, Country = (string?)l.Country,
                      Pincode = (string?)l.Pincode, SalespersonUser = (string?)l.SalespersonUser, Me }, tx);
            Log(db, tx, "Account", accountId, "Created", $"{no} {name} (from lead {(string)l.LeadNo})", null, accountId);
        }
        // contact: reuse one with the same mobile or email on the account, or the one the caller picked
        int? contactId = null;
        if (c.ContactId != null) { Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmContacts WHERE Id=@k AND AccountId=@accountId AND Company=@Company AND Active=1", new { k = c.ContactId, accountId, Company }, tx) == 1, "That contact is not on this account."); contactId = c.ContactId; }
        else if (!string.IsNullOrWhiteSpace((string?)l.ContactPerson) || !string.IsNullOrWhiteSpace((string?)l.Mobile) || !string.IsNullOrWhiteSpace((string?)l.Email))
        {
            contactId = db.QueryFirstOrDefault<int?>("SELECT TOP(1) Id FROM dbo.CrmContacts WHERE Company=@Company AND AccountId=@accountId AND Active=1 AND ((@mobile IS NOT NULL AND Mobile=@mobile) OR (@mail IS NOT NULL AND Email=@mail))", new { Company, accountId, mobile = (string?)l.Mobile, mail = (string?)l.Email }, tx);
            if (contactId == null)
            {
                var person = ((string?)l.ContactPerson) is { Length: > 0 } cp ? cp : (string)l.LeadName;
                var parts = person.Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
                var first = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmContacts WHERE Company=@Company AND AccountId=@accountId AND Active=1", new { Company, accountId }, tx) == 0;
                var cno = NextNumber(db, tx, "CrmContact", "CON-");
                contactId = db.QuerySingle<int>(@"INSERT dbo.CrmContacts(Company,ContactNo,AccountId,FirstName,LastName,ContactName,Designation,Email,Mobile,AltNumber,WhatsApp,IsPrimary,CreatedBy) OUTPUT inserted.Id
                    VALUES(@Company,@cno,@accountId,@fn,@ln,@person,@Designation,@Email,@Mobile,@Alt,@WhatsApp,@first,@Me)",
                    new { Company, cno, accountId, fn = parts[0], ln = parts.Length > 1 ? parts[1] : null, person = person.Trim(), Designation = (string?)l.Designation, Email = (string?)l.Email, Mobile = (string?)l.Mobile, Alt = (string?)l.AltNumber, WhatsApp = (string?)l.WhatsApp, first, Me }, tx);
                Log(db, tx, "Contact", contactId.Value, "Created", $"{cno} {person} (from lead {(string)l.LeadNo})", null, accountId);
            }
        }
        var stageId = c.StageId ?? db.QueryFirst<int>("SELECT TOP(1) Id FROM dbo.CrmOpportunityStages WHERE Company=@Company AND Active=1 AND IsWon=0 AND IsLost=0 ORDER BY SortOrder", new { Company }, tx);
        var stage = db.QuerySingleOrDefault("SELECT Name,Probability,IsWon,IsLost FROM dbo.CrmOpportunityStages WHERE Id=@stageId AND Company=@Company AND Active=1", new { stageId, Company }, tx);
        Check(stage != null && !(bool)stage.IsWon && !(bool)stage.IsLost, "Choose an open sales stage for the new opportunity.");
        var ono = NextNumber(db, tx, "CrmOpportunity", "OPP-");
        var oppName = Text(NullIfBlank(c.OpportunityName) ?? $"{(string)l.LeadName} — {(string?)l.Interest ?? "opportunity"}", 200, "Opportunity name", true);
        var revenue = c.ExpectedRevenue ?? (decimal)l.ExpectedRevenue; Check(revenue >= 0, "Expected revenue cannot be negative.");
        var oppId = db.QuerySingle<int>(@"INSERT dbo.CrmOpportunities(Company,OpportunityNo,Name,AccountId,ContactId,LeadId,CampaignId,SalespersonUser,SalesTeam,Territory,Source,Industry,ExpectedRevenue,StageId,Probability,ExpectedClosing,Competitor,Products,Remarks,Priority,CreatedBy) OUTPUT inserted.Id
            VALUES(@Company,@ono,@oppName,@accountId,@contactId,@id,@CampaignId,@Sp,@SalesTeam,@Territory,@Source,@Industry,@revenue,@stageId,@prob,@closing,@Competitor,@Products,@Remarks,@Priority,@Me)",
            new { Company, ono, oppName, accountId, contactId, id, CampaignId = (int?)l.CampaignId, Sp = (string?)l.SalespersonUser ?? Me, SalesTeam = (string?)l.SalesTeam, Territory = (string?)l.Territory, Source = (string?)l.LeadSource, Industry = (string?)l.Industry, revenue, stageId,
                  prob = (int)stage!.Probability, closing = (c.ExpectedClosing ?? (DateTime?)l.ExpectedClosing)?.Date, Competitor = (string?)l.Competitor, Products = (string?)l.Interest, Remarks = NullIfBlank(c.Remarks) ?? (string?)l.Remarks, Priority = (string)l.Priority, Me }, tx);
        db.Execute("INSERT dbo.CrmOpportunityHistory(OpportunityId,FromStage,ToStage,Probability,ExpectedRevenue,Reason,ChangedBy) VALUES(@oppId,NULL,@stage,@prob,@revenue,@reason,@Me)", new { oppId, stage = (string)stage.Name, prob = (int)stage.Probability, revenue, reason = $"Converted from lead {(string)l.LeadNo}", Me }, tx);
        // history moves with it: activities follow the opportunity, notes are copied to the opportunity and the account so nothing is lost from either side
        db.Execute("UPDATE dbo.CrmActivities SET AccountId=@accountId,ContactId=ISNULL(ContactId,@contactId),OpportunityId=@oppId,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND LeadId=@id AND Active=1", new { accountId, contactId, oppId, Company, id }, tx);
        db.Execute(@"INSERT dbo.CrmNotes(Company,EntityType,EntityId,Body,CreatedBy,CreatedAt) SELECT Company,'Opportunity',@oppId,LEFT('From lead '+@leadNo+': '+Body,2000),CreatedBy,CreatedAt FROM dbo.CrmNotes WHERE Company=@Company AND EntityType='Lead' AND EntityId=@id AND Active=1
            INSERT dbo.CrmNotes(Company,EntityType,EntityId,Body,CreatedBy,CreatedAt) SELECT Company,'Account',@accountId,LEFT('From lead '+@leadNo+': '+Body,2000),CreatedBy,CreatedAt FROM dbo.CrmNotes WHERE Company=@Company AND EntityType='Lead' AND EntityId=@id AND Active=1",
            new { oppId, accountId, leadNo = (string)l.LeadNo, Company, id }, tx);
        db.Execute("UPDATE dbo.CrmLeads SET Status='Converted',ConvertedAt=SYSUTCDATETIME(),ConvertedBy=@Me,AccountId=@accountId,ContactId=@contactId,OpportunityId=@oppId,NextFollowUp=NULL,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, accountId, contactId, oppId, Me }, tx);
        Log(db, tx, "Lead", id, "Converted", $"→ {ono}", null, accountId);
        Log(db, tx, "Opportunity", oppId, "Created", $"{ono} {oppName} (from lead {(string)l.LeadNo})", null, accountId);
        Notify(db, tx, (string?)l.SalespersonUser, $"Lead {(string)l.LeadNo} was converted", $"{ono} · {oppName}", $"/adv-crm/opportunities?open={oppId}");
        return Ok_(new { accountId, contactId, opportunityId = oppId, opportunityNo = ono });
    });

    // ================= opportunities =================
    public sealed record OppInput(int Id, int Version, string Name, int AccountId, int? ContactId, int? LeadId, int? CampaignId, string? SalespersonUser, string? SalesTeam, string? Territory, string? OpportunityType, string? Source, string? Industry,
        decimal ExpectedRevenue, string? Currency, int? StageId, int? Probability, DateTime? ExpectedClosing, string? Competitor, string? Products, string? Remarks, string? Priority);

    const string OppColumns = @"o.Id id,o.OpportunityNo opportunityNo,o.Name name,o.AccountId accountId,a.Name accountName,o.ContactId contactId,k.ContactName contactName,o.LeadId leadId,o.CampaignId campaignId,o.SalespersonUser salespersonUser,o.SalesTeam salesTeam,
        o.Territory territory,o.OpportunityType opportunityType,o.Source source,o.Industry industry,o.ExpectedRevenue expectedRevenue,o.Currency currency,o.StageId stageId,s.Name stage,s.Color stageColor,o.Probability probability,o.WeightedRevenue weightedRevenue,
        o.ExpectedClosing expectedClosing,o.Competitor competitor,o.Products products,o.Remarks remarks,o.Priority priority,o.Status status,o.ClosedAt closedAt,o.ClosedReason closedReason,o.Version version,o.CreatedBy createdBy,o.CreatedAt createdAt,
        CAST(CASE WHEN o.Status='Open' AND o.ExpectedClosing<CAST(SYSUTCDATETIME() AS date) THEN 1 ELSE 0 END AS bit) overdue";
    const string OppFrom = "FROM dbo.CrmOpportunities o JOIN dbo.CrmAccounts a ON a.Id=o.AccountId JOIN dbo.CrmOpportunityStages s ON s.Id=o.StageId LEFT JOIN dbo.CrmContacts k ON k.Id=o.ContactId";

    string OppWhere => $@"o.Company=@Company AND o.Active=1 AND {OppVisible} AND (@status IS NULL OR o.Status=@status) AND (@stageId IS NULL OR o.StageId=@stageId) AND (@salesperson IS NULL OR o.SalespersonUser=@salesperson) AND (@team IS NULL OR o.SalesTeam=@team)
        AND (@territory IS NULL OR o.Territory=@territory) AND (@industry IS NULL OR o.Industry=@industry) AND (@accountId IS NULL OR o.AccountId=@accountId) AND (@from IS NULL OR o.ExpectedClosing>=@from) AND (@to IS NULL OR o.ExpectedClosing<=@to)
        AND (@min IS NULL OR o.ExpectedRevenue>=@min) AND (@max IS NULL OR o.ExpectedRevenue<=@max) AND (@mine=0 OR o.SalespersonUser=@Me)
        AND (@q IS NULL OR o.Name LIKE @like OR o.OpportunityNo LIKE @like OR a.Name LIKE @like OR o.Products LIKE @like)";
    object OppParams(bool all, string? q, string? status, int? stageId, string? salesperson, string? team, string? territory, string? industry, int? accountId, DateTime? from, DateTime? to, decimal? min, decimal? max, bool mine) =>
        new { Company, Me, all = all ? 1 : 0, q = NullIfBlank(q), like = "%" + (q ?? "").Trim() + "%", status = NullIfBlank(status), stageId, salesperson = NullIfBlank(salesperson), team = NullIfBlank(team), territory = NullIfBlank(territory), industry = NullIfBlank(industry), accountId, from = from?.Date, to = to?.Date, min, max, mine = mine ? 1 : 0 };

    [HttpGet("opportunities")]
    public async Task<IActionResult> Opportunities([FromQuery] string? q, [FromQuery] string? status, [FromQuery] int? stageId, [FromQuery] string? salesperson, [FromQuery] string? team, [FromQuery] string? territory, [FromQuery] string? industry,
        [FromQuery] int? accountId, [FromQuery] DateTime? from, [FromQuery] DateTime? to, [FromQuery] decimal? min, [FromQuery] decimal? max, [FromQuery] bool mine = false, [FromQuery] int page = 1, [FromQuery] int? pageSize = null, [FromQuery] bool export = false)
    {
        var all = await SeesAll();
        using var db = Open(); EnsureStages(db);
        var size = export ? 5000 : PageSize(pageSize);
        var p = OppParams(all, q, status, stageId, salesperson, team, territory, industry, accountId, from, to, min, max, mine);
        var total = db.ExecuteScalar<int>($"SELECT COUNT(*) {OppFrom} WHERE {OppWhere}", p);
        var rows = db.Query($"SELECT {OppColumns} {OppFrom} WHERE {OppWhere} ORDER BY o.Id DESC OFFSET {(Math.Max(page, 1) - 1) * size} ROWS FETCH NEXT {size} ROWS ONLY", p).ToList();
        var sum = db.QuerySingle($"SELECT ISNULL(SUM(o.ExpectedRevenue),0) revenue,ISNULL(SUM(o.WeightedRevenue),0) weighted {OppFrom} WHERE {OppWhere}", p);
        if (export)
        {
            if (!await Can("Export")) return Fail("You do not have permission to export.", 403);
            return Csv("opportunities.csv", ["Opportunity", "Name", "Account", "Stage", "Status", "Salesperson", "Expected revenue", "Probability %", "Weighted revenue", "Expected closing", "Source"],
                rows.Select(r => new object?[] { r.opportunityNo, r.name, r.accountName, r.stage, r.status, r.salespersonUser, r.expectedRevenue, r.probability, r.weightedRevenue, r.expectedClosing, r.source }));
        }
        return Ok_(new { total, page, pageSize = size, items = rows, totals = new { revenue = (decimal)sum.revenue, weighted = (decimal)sum.weighted } });
    }

    [HttpGet("opportunities/{id:int}")]
    public async Task<IActionResult> OpportunityDetail(int id)
    {
        var all = await SeesAll();
        using var db = Open();
        var o = db.QuerySingleOrDefault($"SELECT {OppColumns} {OppFrom} WHERE o.Id=@id AND o.Company=@Company AND o.Active=1 AND {OppVisible}", new { id, Company, Me, all = all ? 1 : 0 });
        if (o == null) return Fail("Opportunity not found.", 404);
        var prm = new { Company, id, Me, all = all ? 1 : 0 };
        var history = db.Query("SELECT FromStage fromStage,ToStage toStage,Probability probability,ExpectedRevenue expectedRevenue,Reason reason,ChangedBy changedBy,ChangedAt changedAt FROM dbo.CrmOpportunityHistory WHERE OpportunityId=@id ORDER BY Id DESC", prm);
        var acts = db.Query($"SELECT a.Id id,a.ActivityNo activityNo,a.ActivityType activityType,a.Subject subject,a.DueDate dueDate,a.Status status,a.AssignedTo assignedTo,a.Outcome outcome FROM dbo.CrmActivities a WHERE a.Company=@Company AND a.OpportunityId=@id AND a.Active=1 AND {ActVisible} ORDER BY a.DueDate DESC", prm);
        var quotes = db.Query($"SELECT q.Id id,q.QuotationNo quotationNo,q.Total total,q.Status status,q.QuoteDate quoteDate,q.SapDocNum sapDocNum FROM dbo.CrmQuotations q WHERE q.Company=@Company AND q.OpportunityId=@id AND q.Active=1 AND {QuoteVisible} ORDER BY q.Id DESC", prm);
        var notes = db.Query("SELECT Id id,Body body,CreatedBy createdBy,CreatedAt createdAt FROM dbo.CrmNotes WHERE Company=@Company AND EntityType='Opportunity' AND EntityId=@id AND Active=1 ORDER BY Id DESC", prm);
        var projects = db.Query("SELECT Id id,ProjectNo projectNo,Name name,Status status FROM dbo.PrjProjects WHERE Company=@Company AND CrmOpportunityId=@id AND ArchivedAt IS NULL", prm);
        return Ok_(new { opportunity = o, history, activities = acts, quotations = quotes, notes, projects });
    }

    void ValidateOpp(IDbConnection db, IDbTransaction tx, OppInput i)
    {
        Text(i.Name, 200, "Opportunity name", true); Text(i.Remarks, 1000, "Remarks"); Text(i.Products, 500, "Products / services"); Text(i.Competitor, 120, "Competitor");
        Check(i.ExpectedRevenue >= 0 && i.ExpectedRevenue < 1_000_000_000_000m, "Expected revenue cannot be negative.");
        Check(i.Probability == null || i.Probability is >= 0 and <= 100, "Probability must be between 0 and 100.");
        Check(i.Priority == null || Priorities.Contains(i.Priority), "Choose a priority.");
        Check(string.IsNullOrWhiteSpace(i.Currency) || i.Currency.Trim().Length == 3, "Use a 3-letter currency code.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmAccounts WHERE Id=@a AND Company=@Company AND Active=1", new { a = i.AccountId, Company }, tx) == 1, "Choose an account.");
        Check(i.ContactId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmContacts WHERE Id=@k AND AccountId=@a AND Company=@Company AND Active=1", new { k = i.ContactId, a = i.AccountId, Company }, tx) == 1, "The contact is not on this account.");
        Check(UserExists(db, tx, i.SalespersonUser), $"The salesperson '{i.SalespersonUser}' is not an active portal user.");
        Check(i.CampaignId == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmCampaigns WHERE Id=@c AND Company=@Company AND Active=1", new { c = i.CampaignId, Company }, tx) == 1, "The campaign was not found.");
    }

    [HttpPost("opportunities"), RequirePermission("AdvCrm.Create")]
    public Task<IActionResult> CreateOpportunity(OppInput i) => Tx((db, tx) =>
    {
        EnsureStages(db, tx); ValidateOpp(db, tx, i);
        var stageId = i.StageId ?? db.QueryFirst<int>("SELECT TOP(1) Id FROM dbo.CrmOpportunityStages WHERE Company=@Company AND Active=1 AND IsWon=0 AND IsLost=0 ORDER BY SortOrder", new { Company }, tx);
        var stage = db.QuerySingleOrDefault("SELECT Name,Probability,IsWon,IsLost FROM dbo.CrmOpportunityStages WHERE Id=@stageId AND Company=@Company AND Active=1", new { stageId, Company }, tx);
        Check(stage != null, "Choose a sales stage."); Check(!(bool)stage!.IsWon && !(bool)stage.IsLost, "Create the opportunity in an open stage, then move it to Won or Lost with a reason.");
        var no = NextNumber(db, tx, "CrmOpportunity", "OPP-");
        var prob = i.Probability ?? (int)stage.Probability;
        var id = db.QuerySingle<int>(@"INSERT dbo.CrmOpportunities(Company,OpportunityNo,Name,AccountId,ContactId,LeadId,CampaignId,SalespersonUser,SalesTeam,Territory,OpportunityType,Source,Industry,ExpectedRevenue,Currency,StageId,Probability,ExpectedClosing,Competitor,Products,Remarks,Priority,CreatedBy) OUTPUT inserted.Id
            VALUES(@Company,@no,@Name,@AccountId,@ContactId,@LeadId,@CampaignId,@sp,@SalesTeam,@Territory,@OpportunityType,@Source,@Industry,@ExpectedRevenue,@cur,@stageId,@prob,@closing,@Competitor,@Products,@Remarks,@priority,@Me)",
            new { Company, no, i.Name, i.AccountId, i.ContactId, i.LeadId, i.CampaignId, sp = NullIfBlank(i.SalespersonUser) ?? Me, i.SalesTeam, i.Territory, i.OpportunityType, i.Source, i.Industry, i.ExpectedRevenue, cur = (i.Currency ?? "INR").Trim().ToUpperInvariant(), stageId, prob, closing = i.ExpectedClosing?.Date, i.Competitor, i.Products, i.Remarks, priority = i.Priority ?? "Normal", Me }, tx);
        db.Execute("INSERT dbo.CrmOpportunityHistory(OpportunityId,FromStage,ToStage,Probability,ExpectedRevenue,ChangedBy) VALUES(@id,NULL,@stage,@prob,@rev,@Me)", new { id, stage = (string)stage.Name, prob, rev = i.ExpectedRevenue, Me }, tx);
        Log(db, tx, "Opportunity", id, "Created", $"{no} {i.Name}", null, i.AccountId);
        Notify(db, tx, NullIfBlank(i.SalespersonUser), $"Opportunity {no} is yours", i.Name, $"/adv-crm/opportunities?open={id}");
        return Task.FromResult(Ok_(new { id, opportunityNo = no }));
    });

    async Task<dynamic> LoadOpp(IDbConnection db, IDbTransaction? tx, int id)
    {
        var all = await SeesAll();
        var o = db.QuerySingleOrDefault($"SELECT o.* FROM dbo.CrmOpportunities o WHERE o.Id=@id AND o.Company=@Company AND o.Active=1 AND {OppVisible}", new { id, Company, Me, all = all ? 1 : 0 }, tx);
        if (o == null) throw new WfRule("Opportunity not found.", 404);
        return o;
    }

    [HttpPut("opportunities/{id:int}"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> UpdateOpportunity(int id, OppInput i) => Tx(async (db, tx) =>
    {
        var o = await LoadOpp(db, tx, id);
        Check((int)o.Version == i.Version, "This opportunity was changed by someone else. Reload it and try again.", 409);
        Check((string)o.Status == "Open", "A won or lost opportunity cannot be edited. Reopen it first.", 409);
        ValidateOpp(db, tx, i);
        var oldSp = (string?)o.SalespersonUser;
        db.Execute(@"UPDATE dbo.CrmOpportunities SET Name=@Name,AccountId=@AccountId,ContactId=@ContactId,CampaignId=@CampaignId,SalespersonUser=@sp,SalesTeam=@SalesTeam,Territory=@Territory,OpportunityType=@OpportunityType,Source=@Source,Industry=@Industry,
                ExpectedRevenue=@ExpectedRevenue,Currency=@cur,Probability=@prob,ExpectedClosing=@closing,Competitor=@Competitor,Products=@Products,Remarks=@Remarks,Priority=@priority,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id",
            new { id, i.Name, i.AccountId, i.ContactId, i.CampaignId, sp = NullIfBlank(i.SalespersonUser), i.SalesTeam, i.Territory, i.OpportunityType, i.Source, i.Industry, i.ExpectedRevenue, cur = (i.Currency ?? (string)o.Currency).Trim().ToUpperInvariant(), prob = i.Probability ?? (int)o.Probability,
                  closing = i.ExpectedClosing?.Date, i.Competitor, i.Products, i.Remarks, priority = i.Priority ?? (string)o.Priority, Me }, tx);
        Log(db, tx, "Opportunity", id, "Updated", i.Name, null, i.AccountId);
        if (!string.IsNullOrWhiteSpace(i.SalespersonUser) && i.SalespersonUser != oldSp) Notify(db, tx, i.SalespersonUser, $"Opportunity {(string)o.OpportunityNo} is yours", i.Name, $"/adv-crm/opportunities?open={id}");
        return Ok_(new { version = i.Version + 1 });
    });

    public sealed record StageMove(int StageId, string? Reason, int Version, decimal? FinalRevenue);
    /// <summary>
    /// Moves an opportunity to another stage (the Kanban drag). The move is validated, recorded in the stage history, sets the probability from the stage,
    /// and Won or Lost need a reason. A closed opportunity can only be reopened by someone who holds Crm.Approve.
    /// </summary>
    [HttpPost("opportunities/{id:int}/stage"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> MoveStage(int id, StageMove m) => Tx(async (db, tx) =>
    {
        EnsureStages(db, tx);
        var o = await LoadOpp(db, tx, id);
        Check((int)o.Version == m.Version, "This opportunity was changed by someone else. Reload the pipeline.", 409);
        var to = db.QuerySingleOrDefault("SELECT Id,Name,Probability,IsWon,IsLost FROM dbo.CrmOpportunityStages WHERE Id=@s AND Company=@Company AND Active=1", new { s = m.StageId, Company }, tx);
        Check(to != null, "That stage does not exist.");
        var from = db.QuerySingle("SELECT Id,Name,IsWon,IsLost FROM dbo.CrmOpportunityStages WHERE Id=@s", new { s = (int)o.StageId }, tx);
        Check((int)from.Id != m.StageId, "The opportunity is already in this stage.", 409);
        bool wasClosed = (string)o.Status != "Open", toWon = (bool)to!.IsWon, toLost = (bool)to.IsLost;
        if (wasClosed) Check(await Can("Approve"), "Only a sales manager can reopen a won or lost opportunity.", 403);
        if (toWon || toLost) Check(!string.IsNullOrWhiteSpace(m.Reason), toWon ? "Say why the deal was won (for example price, relationship, product fit)." : "Say why the deal was lost.");
        var prob = Setting(db, "ProbabilityFromStage", "true", tx) == "true" ? (int)to.Probability : (int)o.Probability;
        var revenue = toWon && m.FinalRevenue != null ? m.FinalRevenue.Value : (decimal)o.ExpectedRevenue;
        Check(revenue >= 0, "The final value cannot be negative.");
        var status = toWon ? "Won" : toLost ? "Lost" : "Open";
        db.Execute("UPDATE dbo.CrmOpportunities SET StageId=@s,Probability=@prob,ExpectedRevenue=@revenue,Status=@status,ClosedAt=CASE WHEN @status='Open' THEN NULL ELSE SYSUTCDATETIME() END,ClosedReason=CASE WHEN @status='Open' THEN NULL ELSE @reason END,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id",
            new { id, s = m.StageId, prob, revenue, status, reason = NullIfBlank(m.Reason), Me }, tx);
        db.Execute("INSERT dbo.CrmOpportunityHistory(OpportunityId,FromStage,ToStage,Probability,ExpectedRevenue,Reason,ChangedBy) VALUES(@id,@f,@t,@prob,@revenue,@reason,@Me)", new { id, f = (string)from.Name, t = (string)to.Name, prob, revenue, reason = NullIfBlank(m.Reason), Me }, tx);
        Log(db, tx, "Opportunity", id, status == "Open" ? "StageChanged" : status, $"{(string)from.Name} → {(string)to.Name}" + (m.Reason != null ? $" · {m.Reason}" : ""), null, (int?)o.AccountId);
        Notify(db, tx, (string?)o.SalespersonUser, $"{(string)o.OpportunityNo} moved to {(string)to.Name}", NullIfBlank(m.Reason), $"/adv-crm/opportunities?open={id}");
        return Ok_(new { version = m.Version + 1, status, probability = prob });
    });

    [HttpDelete("opportunities/{id:int}"), RequirePermission("AdvCrm.Delete")]
    public Task<IActionResult> ArchiveOpportunity(int id) => Tx(async (db, tx) =>
    {
        var o = await LoadOpp(db, tx, id);
        Check((string)o.Status != "Won", "A won opportunity is part of the sales history and cannot be removed.", 409);
        db.Execute("UPDATE dbo.CrmOpportunities SET Active=0,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, Me }, tx);
        Log(db, tx, "Opportunity", id, "Archived", (string)o.Name, null, (int?)o.AccountId);
        return Ok_(new { });
    });

    /// <summary>The Kanban board: every stage with its open (or closed) opportunity cards, totals per stage and the same filters as the list.</summary>
    [HttpGet("pipeline")]
    public async Task<IActionResult> Pipeline([FromQuery] string? salesperson, [FromQuery] string? team, [FromQuery] string? territory, [FromQuery] string? industry, [FromQuery] DateTime? from, [FromQuery] DateTime? to,
        [FromQuery] decimal? min, [FromQuery] decimal? max, [FromQuery] bool mine = false, [FromQuery] bool includeClosed = true)
    {
        var all = await SeesAll();
        using var db = Open(); EnsureStages(db);
        var p = OppParams(all, null, null, null, salesperson, team, territory, industry, null, from, to, min, max, mine);
        var stages = db.Query("SELECT Id id,Name name,Probability probability,SortOrder sortOrder,Color color,IsWon isWon,IsLost isLost FROM dbo.CrmOpportunityStages WHERE Company=@Company AND Active=1 ORDER BY SortOrder", new { Company }).ToList();
        var cards = db.Query($"SELECT TOP(1500) {OppColumns} {OppFrom} WHERE {OppWhere} ORDER BY o.ExpectedClosing,o.Id", p).ToList();
        return Ok_(new { stages = stages.Select(s => new { s.id, s.name, s.probability, s.color, s.isWon, s.isLost,
            count = cards.Count(c => (int)c.stageId == (int)s.id), value = cards.Where(c => (int)c.stageId == (int)s.id).Sum(c => (decimal)c.expectedRevenue), weighted = cards.Where(c => (int)c.stageId == (int)s.id).Sum(c => (decimal)c.weightedRevenue),
            cards = (includeClosed || !((bool)s.isWon || (bool)s.isLost)) ? cards.Where(c => (int)c.stageId == (int)s.id).ToList() : [] }),
            totals = new { open = cards.Count(c => (string)c.status == "Open"), openValue = cards.Where(c => (string)c.status == "Open").Sum(c => (decimal)c.expectedRevenue), weighted = cards.Where(c => (string)c.status == "Open").Sum(c => (decimal)c.weightedRevenue) } });
    }
}
