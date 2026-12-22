using System.Data;
using System.Globalization;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Field;

namespace SAPB1.Api.Controllers.Workspace;

/// <summary>
/// CRM: accounts (linked to SAP Business Partners, read only), contacts, leads with conversion, opportunities and the sales pipeline, activities and follow-ups,
/// campaigns and quotations. Routes are api/adv-crm/{page}/... so the Roles screen's page rules apply by convention.
/// Leads, opportunities, activities and quotations are visible to their owner and creator, and to everyone who holds Crm.Approve or Crm.Configure.
/// SAP master data is never written and nothing is posted to SAP: an account only stores the CardCode it points at.
/// </summary>
[ApiController, Authorize, RequirePermission("AdvCrm.View"), Route("api/adv-crm")]
public sealed partial class CrmController(IPortalConnectionFactory portal, ICompanyContext context, ServiceStorage storage, ICompanyConnectionFactory sap) : WorkspaceBase(portal, context, storage)
{
    protected override string ModuleKey => "Crm";

    public static readonly string[] LeadStatuses = ["New", "Contacted", "Qualified", "Unqualified", "Nurturing", "Converted", "Lost"];
    public static readonly string[] Priorities = ["Low", "Normal", "High", "Urgent"];
    public static readonly string[] ActivityTypes = ["Phone Call", "Email", "Meeting", "WhatsApp", "Demo", "Site Visit", "Task", "Follow-up"];
    public static readonly string[] DefaultStageNames = ["Qualification", "Needs Analysis", "Proposal", "Negotiation", "Decision Pending", "Won", "Lost"];
    static readonly (string Name, int Prob, string Color, bool Won, bool Lost)[] DefaultStages =
    [("Qualification", 10, "#64748b", false, false), ("Needs Analysis", 25, "#0ea5e9", false, false), ("Proposal", 50, "#2563eb", false, false), ("Negotiation", 70, "#7c3aed", false, false),
     ("Decision Pending", 85, "#d97706", false, false), ("Won", 100, "#16a34a", true, false), ("Lost", 0, "#dc2626", false, true)];

    const string LeadVisible = "(@all=1 OR l.SalespersonUser=@Me OR l.CreatedBy=@Me)";
    const string OppVisible = "(@all=1 OR o.SalespersonUser=@Me OR o.CreatedBy=@Me)";
    const string ActVisible = "(@all=1 OR a.AssignedTo=@Me OR a.CreatedBy=@Me)";
    const string QuoteVisible = "(@all=1 OR q.SalespersonUser=@Me OR q.CreatedBy=@Me)";

    static readonly Regex Email = new(@"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$", RegexOptions.Compiled);
    static string? Mobile(string? v, string label)
    {
        if (string.IsNullOrWhiteSpace(v)) return null;
        var digits = Regex.Replace(v, @"[\s\-().]", "");
        Check(Regex.IsMatch(digits, @"^\+?[0-9]{7,15}$"), $"{label} must be a valid phone number (7–15 digits, optional +).");
        return digits;
    }
    static string? Mail(string? v) { if (string.IsNullOrWhiteSpace(v)) return null; Check(v.Length <= 200 && Email.IsMatch(v.Trim()), "Enter a valid email address."); return v.Trim(); }
    static string Norm(string? v) => Regex.Replace((v ?? "").ToLowerInvariant(), @"[^a-z0-9]", "");

    /// <summary>The default sales stages exist from the first use of a company, and an administrator may add, rename and re-weight them.</summary>
    void EnsureStages(IDbConnection db, IDbTransaction? tx = null)
    {
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunityStages WHERE Company=@Company", new { Company }, tx) > 0) return;
        var order = 0;
        foreach (var s in DefaultStages)
            db.Execute("IF NOT EXISTS(SELECT 1 FROM dbo.CrmOpportunityStages WHERE Company=@Company AND Name=@Name) INSERT dbo.CrmOpportunityStages(Company,Name,Probability,SortOrder,Color,IsWon,IsLost) VALUES(@Company,@Name,@Prob,@o,@Color,@Won,@Lost)",
                new { Company, s.Name, s.Prob, o = order++, s.Color, s.Won, s.Lost }, tx);
    }

    [HttpGet("lookups")]
    public IActionResult Lookups()
    {
        using var db = Open(); EnsureStages(db);
        return Ok_(new
        {
            stages = db.Query("SELECT Id id,Name name,Probability probability,SortOrder sortOrder,Color color,IsWon isWon,IsLost isLost FROM dbo.CrmOpportunityStages WHERE Company=@Company AND Active=1 ORDER BY SortOrder", new { Company }),
            people = db.Query("SELECT Username username,DisplayName displayName FROM dbo.Users WHERE IsActive=1 ORDER BY DisplayName"),
            leadStatuses = LeadStatuses, priorities = Priorities, activityTypes = ActivityTypes, me = Me,
            sources = db.Query<string>("SELECT DISTINCT LeadSource FROM dbo.CrmLeads WHERE Company=@Company AND LeadSource IS NOT NULL ORDER BY 1", new { Company }).Union(["Website", "Referral", "Cold Call", "Exhibition", "Campaign", "Walk-in", "Social Media"]).Distinct().OrderBy(x => x),
            industries = db.Query<string>("SELECT Industry FROM (SELECT Industry FROM dbo.CrmLeads WHERE Company=@Company UNION SELECT Industry FROM dbo.CrmAccounts WHERE Company=@Company) x WHERE Industry IS NOT NULL ORDER BY 1", new { Company }).Union(["Manufacturing", "Pharmaceuticals", "Food & Beverage", "Textiles", "Healthcare", "Retail", "Construction", "IT Services"]).Distinct().OrderBy(x => x),
            territories = db.Query<string>("SELECT DISTINCT Territory FROM (SELECT Territory FROM dbo.CrmLeads WHERE Company=@Company UNION SELECT Territory FROM dbo.CrmAccounts WHERE Company=@Company UNION SELECT Territory FROM dbo.CrmOpportunities WHERE Company=@Company) x WHERE Territory IS NOT NULL ORDER BY 1", new { Company })
        });
    }

    // ================= accounts =================
    public sealed record AccountInput(int Id, int Version, string Name, string? Industry, string? Territory, string? Website, string? Email, string? Phone, string? Address, string? City, string? State, string? Country, string? Pincode, string? SalespersonUser, string? Status);

    const string AccountColumns = @"a.Id id,a.AccountNo accountNo,a.CardCode cardCode,a.Name name,a.Industry industry,a.Territory territory,a.Website website,a.Email email,a.Phone phone,a.Address address,a.City city,a.State state,a.Country country,
        a.Pincode pincode,a.SalespersonUser salespersonUser,a.Status status,a.Version version,a.CreatedBy createdBy,a.CreatedAt createdAt";
    const string AccountStats = @",(SELECT COUNT(*) FROM dbo.CrmOpportunities o WHERE o.AccountId=a.Id AND o.Active=1) totalOpportunities,(SELECT COUNT(*) FROM dbo.CrmOpportunities o WHERE o.AccountId=a.Id AND o.Active=1 AND o.Status='Open') openOpportunities,
        (SELECT COUNT(*) FROM dbo.CrmOpportunities o WHERE o.AccountId=a.Id AND o.Active=1 AND o.Status='Won') wonOpportunities,(SELECT COUNT(*) FROM dbo.CrmOpportunities o WHERE o.AccountId=a.Id AND o.Active=1 AND o.Status='Lost') lostOpportunities,
        (SELECT ISNULL(SUM(q.Total),0) FROM dbo.CrmQuotations q WHERE q.AccountId=a.Id AND q.Active=1 AND q.Status NOT IN('Cancelled','Rejected')) quotationValue,
        (SELECT COUNT(*) FROM dbo.PrjProjects p WHERE p.Company=a.Company AND p.ArchivedAt IS NULL AND (p.CrmAccountId=a.Id OR (a.CardCode IS NOT NULL AND p.CustomerCode=a.CardCode))) projects,
        (SELECT TOP(1) c.ContactName FROM dbo.CrmContacts c WHERE c.AccountId=a.Id AND c.Active=1 ORDER BY c.IsPrimary DESC,c.Id) primaryContact";

    [HttpGet("accounts")]
    public async Task<IActionResult> Accounts([FromQuery] string? q, [FromQuery] string? status, [FromQuery] string? territory, [FromQuery] string? industry, [FromQuery] bool linked = false, [FromQuery] int page = 1, [FromQuery] int? pageSize = null, [FromQuery] bool export = false)
    {
        using var db = Open();
        var size = export ? 5000 : PageSize(pageSize);
        var where = @"a.Company=@Company AND a.Active=1 AND (@status IS NULL OR a.Status=@status) AND (@territory IS NULL OR a.Territory=@territory) AND (@industry IS NULL OR a.Industry=@industry) AND (@linked=0 OR a.CardCode IS NOT NULL)
            AND (@q IS NULL OR a.Name LIKE @like OR a.CardCode LIKE @like OR a.AccountNo LIKE @like OR a.Email LIKE @like OR a.Phone LIKE @like OR a.City LIKE @like)";
        var prm = new { Company, status = NullIfBlank(status), territory = NullIfBlank(territory), industry = NullIfBlank(industry), linked = linked ? 1 : 0, q = NullIfBlank(q), like = "%" + (q ?? "").Trim() + "%", skip = (Math.Max(page, 1) - 1) * size, size };
        var total = db.ExecuteScalar<int>($"SELECT COUNT(*) FROM dbo.CrmAccounts a WHERE {where}", prm);
        var rows = db.Query($"SELECT {AccountColumns}{AccountStats} FROM dbo.CrmAccounts a WHERE {where} ORDER BY a.Name OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY", prm).ToList();
        if (export)
        {
            if (!await Can("Export")) return Fail("You do not have permission to export.", 403);
            return Csv("accounts.csv", ["Account", "SAP code", "Name", "Industry", "Territory", "Email", "Phone", "City", "Salesperson", "Open opps", "Won", "Lost", "Quotation value"],
                rows.Select(r => new object?[] { r.accountNo, r.cardCode, r.name, r.industry, r.territory, r.email, r.phone, r.city, r.salespersonUser, r.openOpportunities, r.wonOpportunities, r.lostOpportunities, r.quotationValue }));
        }
        return Ok_(new { total, page, pageSize = size, items = rows });
    }

    /// <summary>Business Partners to link: customers from SAP (read only) with a flag when one is already an account, so a customer is never duplicated.</summary>
    [HttpGet("accounts/sap")]
    public IActionResult SapPartners([FromQuery] string? q)
    {
        var term = (q ?? "").Trim();
        if (term.Length < 2) return Ok_(new { items = Array.Empty<object>() });
        try
        {
            using var s = sap.CreateConnection();
            var partners = s.Query("SELECT TOP(25) CardCode cardCode,CardName name,Phone1 phone,E_Mail email,City city FROM OCRD WHERE CardType='C' AND frozenFor<>'Y' AND (CardName LIKE @like OR CardCode LIKE @like) ORDER BY CardName", new { like = "%" + term + "%" }).ToList();
            using var db = Open();
            var codes = partners.Select(p => (string)p.cardCode).ToArray();
            var linked = codes.Length == 0 ? new Dictionary<string, int>() : db.Query("SELECT CardCode,Id FROM dbo.CrmAccounts WHERE Company=@Company AND Active=1 AND CardCode IN @codes", new { Company, codes }).ToDictionary(x => (string)x.CardCode, x => (int)x.Id);
            return Ok_(new { items = partners.Select(p => new { p.cardCode, p.name, p.phone, p.email, p.city, accountId = linked.TryGetValue((string)p.cardCode, out var id) ? id : (int?)null }) });
        }
        catch { return Ok_(new { items = Array.Empty<object>(), note = "SAP customers are not available right now." }); }
    }

    void ValidateAccount(AccountInput i)
    {
        Text(i.Name, 200, "Account name", true); Text(i.Industry, 80, "Industry"); Text(i.Territory, 80, "Territory"); Text(i.Address, 300, "Address"); Text(i.City, 80, "City"); Text(i.State, 80, "State"); Text(i.Country, 80, "Country");
        Text(i.Website, 200, "Website"); Mail(i.Email); Mobile(i.Phone, "Phone"); Check(i.Pincode == null || i.Pincode.Length <= 15, "The pincode is too long.");
        Check(i.Status == null || i.Status is "Active" or "Inactive", "Choose a status.");
    }

    [HttpPost("accounts"), RequirePermission("AdvCrm.Create")]
    public Task<IActionResult> CreateAccount(AccountInput i, [FromQuery] bool confirmNew = false) => Tx((db, tx) =>
    {
        ValidateAccount(i);
        var n = Norm(i.Name);
        var similar = db.Query("SELECT Id,AccountNo,Name,CardCode FROM dbo.CrmAccounts WHERE Company=@Company AND Active=1", new { Company }, tx).Where(a => Norm((string)a.Name) == n).ToList();
        if (similar.Count > 0 && !confirmNew)
            return Task.FromResult(Fail($"An account named '{(string)similar[0].Name}' already exists ({(string)similar[0].AccountNo}). Open it instead, or confirm to create another.", 409));
        var no = NextNumber(db, tx, "CrmAccount", "ACC-");
        var id = db.QuerySingle<int>(@"INSERT dbo.CrmAccounts(Company,AccountNo,Name,Industry,Territory,Website,Email,Phone,Address,City,State,Country,Pincode,SalespersonUser,CreatedBy) OUTPUT inserted.Id
            VALUES(@Company,@no,@Name,@Industry,@Territory,@Website,@e,@p,@Address,@City,@State,@Country,@Pincode,@sp,@Me)",
            new { Company, no, i.Name, i.Industry, i.Territory, i.Website, e = Mail(i.Email), p = Mobile(i.Phone, "Phone"), i.Address, i.City, i.State, i.Country, i.Pincode, sp = NullIfBlank(i.SalespersonUser) ?? Me, Me }, tx);
        Log(db, tx, "Account", id, "Created", $"{no} {i.Name}", null, id);
        return Task.FromResult(Ok_(new { id, accountNo = no }));
    });

    public sealed record LinkInput(string CardCode);
    /// <summary>Makes an account from a SAP customer by reading it (name, contact details, default address, group and salesperson). SAP is never changed.</summary>
    [HttpPost("accounts/link"), RequirePermission("AdvCrm.Create")]
    public Task<IActionResult> LinkAccount(LinkInput l) => Tx((db, tx) =>
    {
        var code = Text(l.CardCode, 50, "SAP customer", true);
        var existing = db.QueryFirstOrDefault("SELECT Id,AccountNo FROM dbo.CrmAccounts WHERE Company=@Company AND CardCode=@code AND Active=1", new { Company, code }, tx);
        if (existing != null) return Task.FromResult(Ok_(new { id = (int)existing.Id, accountNo = (string)existing.AccountNo, existing = true }));
        dynamic? bp;
        try
        {
            using var s = sap.CreateConnection();
            bp = s.QueryFirstOrDefault(@"SELECT b.CardCode,b.CardName,b.Phone1,b.E_Mail,b.Website,g.GroupName,sp.SlpName,
                    (SELECT TOP(1) CONCAT(ISNULL(a.Street,''),' ',ISNULL(a.Block,'')) FROM CRD1 a WHERE a.CardCode=b.CardCode AND a.AdresType='B' ORDER BY a.LineNum) Address,
                    (SELECT TOP(1) a.City FROM CRD1 a WHERE a.CardCode=b.CardCode AND a.AdresType='B' ORDER BY a.LineNum) City,
                    (SELECT TOP(1) a.State FROM CRD1 a WHERE a.CardCode=b.CardCode AND a.AdresType='B' ORDER BY a.LineNum) State,
                    (SELECT TOP(1) a.ZipCode FROM CRD1 a WHERE a.CardCode=b.CardCode AND a.AdresType='B' ORDER BY a.LineNum) ZipCode,
                    (SELECT TOP(1) a.Country FROM CRD1 a WHERE a.CardCode=b.CardCode AND a.AdresType='B' ORDER BY a.LineNum) Country
                FROM OCRD b LEFT JOIN OCRG g ON g.GroupCode=b.GroupCode LEFT JOIN OSLP sp ON sp.SlpCode=b.SlpCode WHERE b.CardCode=@code AND b.CardType='C'", new { code });
        }
        catch { throw new WfRule("SAP customers are not available right now.", 503); }
        Check(bp != null, "That SAP customer was not found.", 404);
        var no = NextNumber(db, tx, "CrmAccount", "ACC-");
        var id = db.QuerySingle<int>(@"INSERT dbo.CrmAccounts(Company,AccountNo,CardCode,Name,Industry,Website,Email,Phone,Address,City,State,Country,Pincode,SalespersonUser,CreatedBy) OUTPUT inserted.Id
            VALUES(@Company,@no,@code,@name,@group,@web,@mail,@phone,@addr,@city,@state,@country,@zip,@Me,@Me)",
            new { Company, no, code, name = (string)bp!.CardName, group = (string?)bp.GroupName, web = (string?)bp.Website, mail = (string?)bp.E_Mail, phone = (string?)bp.Phone1, addr = ((string?)bp.Address)?.Trim(), city = (string?)bp.City, state = (string?)bp.State, country = (string?)bp.Country, zip = (string?)bp.ZipCode, Me }, tx);
        Log(db, tx, "Account", id, "LinkedToSap", $"{no} ← {code}", null, id);
        return Task.FromResult(Ok_(new { id, accountNo = no, existing = false }));
    });

    [HttpPut("accounts/{id:int}"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> UpdateAccount(int id, AccountInput i) => Tx((db, tx) =>
    {
        ValidateAccount(i);
        var a = db.QuerySingleOrDefault("SELECT Version FROM dbo.CrmAccounts WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(a != null, "Account not found.", 404);
        Check((int)a!.Version == i.Version, "This account was changed by someone else. Reload it and try again.", 409);
        db.Execute(@"UPDATE dbo.CrmAccounts SET Name=@Name,Industry=@Industry,Territory=@Territory,Website=@Website,Email=@e,Phone=@p,Address=@Address,City=@City,State=@State,Country=@Country,Pincode=@Pincode,SalespersonUser=@sp,Status=ISNULL(@Status,Status),
            Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, i.Name, i.Industry, i.Territory, i.Website, e = Mail(i.Email), p = Mobile(i.Phone, "Phone"), i.Address, i.City, i.State, i.Country, i.Pincode, sp = NullIfBlank(i.SalespersonUser), i.Status, Me }, tx);
        Log(db, tx, "Account", id, "Updated", i.Name, null, id);
        return Task.FromResult(Ok_(new { version = i.Version + 1 }));
    });

    [HttpDelete("accounts/{id:int}"), RequirePermission("AdvCrm.Delete")]
    public Task<IActionResult> ArchiveAccount(int id) => Tx((db, tx) =>
    {
        var a = db.QuerySingleOrDefault("SELECT Name FROM dbo.CrmAccounts WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(a != null, "Account not found.", 404);
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunities WHERE AccountId=@id AND Active=1 AND Status='Open'", new { id }, tx) == 0, "This account has open opportunities. Close or move them first.", 409);
        db.Execute("UPDATE dbo.CrmAccounts SET Active=0,Version=Version+1,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id, Me }, tx);
        Log(db, tx, "Account", id, "Archived", (string)a!.Name, null, id);
        return Task.FromResult(Ok_(new { }));
    });

    [HttpGet("accounts/{id:int}")]
    public async Task<IActionResult> AccountDetail(int id)
    {
        var all = await SeesAll();
        using var db = Open();
        var a = db.QuerySingleOrDefault($"SELECT {AccountColumns}{AccountStats} FROM dbo.CrmAccounts a WHERE a.Id=@id AND a.Company=@Company AND a.Active=1", new { id, Company });
        if (a == null) return Fail("Account not found.", 404);
        var prm = new { Company, Me, all = all ? 1 : 0, id };
        var contacts = db.Query("SELECT Id id,ContactNo contactNo,ContactName contactName,Designation designation,Department department,Email email,Mobile mobile,WhatsApp whatsApp,IsPrimary isPrimary,IsDecisionMaker isDecisionMaker,Status status FROM dbo.CrmContacts WHERE Company=@Company AND AccountId=@id AND Active=1 ORDER BY IsPrimary DESC,ContactName", prm);
        var leads = db.Query($"SELECT l.Id id,l.LeadNo leadNo,l.LeadName leadName,l.Status status,l.ExpectedRevenue expectedRevenue,l.SalespersonUser salespersonUser FROM dbo.CrmLeads l WHERE l.Company=@Company AND l.AccountId=@id AND l.Active=1 AND {LeadVisible} ORDER BY l.Id DESC", prm);
        var opps = db.Query($"SELECT o.Id id,o.OpportunityNo opportunityNo,o.Name name,s.Name stage,o.Status status,o.ExpectedRevenue expectedRevenue,o.Probability probability,o.WeightedRevenue weightedRevenue,o.ExpectedClosing expectedClosing,o.SalespersonUser salespersonUser FROM dbo.CrmOpportunities o JOIN dbo.CrmOpportunityStages s ON s.Id=o.StageId WHERE o.Company=@Company AND o.AccountId=@id AND o.Active=1 AND {OppVisible} ORDER BY o.Id DESC", prm);
        var quotes = db.Query($"SELECT q.Id id,q.QuotationNo quotationNo,q.QuoteDate quoteDate,q.Total total,q.Currency currency,q.Status status,q.SapDocNum sapDocNum FROM dbo.CrmQuotations q WHERE q.Company=@Company AND q.AccountId=@id AND q.Active=1 AND {QuoteVisible} ORDER BY q.Id DESC", prm);
        var acts = db.Query($"SELECT TOP(50) a.Id id,a.ActivityNo activityNo,a.ActivityType activityType,a.Subject subject,a.DueDate dueDate,a.Status status,a.AssignedTo assignedTo,a.Outcome outcome FROM dbo.CrmActivities a WHERE a.Company=@Company AND a.AccountId=@id AND a.Active=1 AND {ActVisible} ORDER BY a.DueDate DESC", prm);
        var projects = db.Query("SELECT p.Id id,p.ProjectNo projectNo,p.Name name,p.Status status,p.PlannedEnd plannedEnd FROM dbo.PrjProjects p WHERE p.Company=@Company AND p.ArchivedAt IS NULL AND (p.CrmAccountId=@id OR p.CustomerCode=(SELECT CardCode FROM dbo.CrmAccounts WHERE Id=@id)) ORDER BY p.Id DESC", prm);
        var notes = db.Query("SELECT Id id,Body body,CreatedBy createdBy,CreatedAt createdAt FROM dbo.CrmNotes WHERE Company=@Company AND EntityType='Account' AND EntityId=@id AND Active=1 ORDER BY Id DESC", prm);
        return Ok_(new { account = a, contacts, leads, opportunities = opps, quotations = quotes, activities = acts, projects, notes, canEdit = await Can("Edit") });
    }

    /// <summary>SAP documents of the linked Business Partner (read only): quotations, orders, invoices and the balance. Clearly marked as SAP, never as portal records.</summary>
    [HttpGet("accounts/{id:int}/sap")]
    public IActionResult AccountSap(int id)
    {
        using var db = Open();
        var code = db.QuerySingleOrDefault<string?>("SELECT CardCode FROM dbo.CrmAccounts WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company });
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmAccounts WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }) == 0) return Fail("Account not found.", 404);
        if (string.IsNullOrWhiteSpace(code)) return Ok_(new { linked = false, note = "This account is not linked to a SAP Business Partner yet." });
        try
        {
            using var s = sap.CreateConnection();
            var bp = s.QuerySingleOrDefault("SELECT CardCode cardCode,CardName cardName,Balance balance,Phone1 phone,E_Mail email,Currency currency FROM OCRD WHERE CardCode=@code", new { code });
            var quotes = s.Query("SELECT TOP(25) DocEntry docEntry,DocNum docNum,DocDate docDate,DocTotal docTotal,DocCur currency,DocStatus docStatus,CANCELED canceled FROM OQUT WHERE CardCode=@code ORDER BY DocEntry DESC", new { code });
            var orders = s.Query("SELECT TOP(25) DocEntry docEntry,DocNum docNum,DocDate docDate,DocTotal docTotal,DocCur currency,DocStatus docStatus,CANCELED canceled FROM ORDR WHERE CardCode=@code ORDER BY DocEntry DESC", new { code });
            var invoices = s.Query("SELECT TOP(25) DocEntry docEntry,DocNum docNum,DocDate docDate,DocTotal docTotal,PaidToDate paidToDate,DocCur currency,DocStatus docStatus,CANCELED canceled FROM OINV WHERE CardCode=@code ORDER BY DocEntry DESC", new { code });
            var contacts = s.Query("SELECT Name name,Tel1 phone,E_MailL email FROM OCPR WHERE CardCode=@code AND (Active IS NULL OR Active='Y') ORDER BY Name", new { code });
            return Ok_(new { linked = true, source = "SAP", partner = bp, quotations = quotes, orders, invoices, contacts });
        }
        catch { return Ok_(new { linked = true, note = "SAP documents are not available right now." }); }
    }

    [HttpGet("accounts/{id:int}/timeline")]
    public async Task<IActionResult> Timeline(int id)
    {
        var all = await SeesAll();
        using var db = Open();
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmAccounts WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }) == 0) return Fail("Account not found.", 404);
        var rows = db.Query(@"SELECT TOP(200) x.at,x.kind,x.title,x.detail,x.actor FROM (
                SELECT w.At at,w.EntityType kind,w.Action title,w.Detail detail,w.Actor actor FROM dbo.WfActivity w WHERE w.Company=@Company AND w.Module='Crm' AND w.AccountId=@id
                UNION ALL SELECT a.CreatedAt,'Activity',CONCAT(a.ActivityType,': ',a.Subject),CONCAT(a.Status,CASE WHEN a.Outcome IS NOT NULL THEN ' · '+a.Outcome ELSE '' END),a.AssignedTo FROM dbo.CrmActivities a WHERE a.Company=@Company AND a.AccountId=@id AND a.Active=1 AND (@all=1 OR a.AssignedTo=@Me OR a.CreatedBy=@Me)
                UNION ALL SELECT h.ChangedAt,'Opportunity',CONCAT(o.OpportunityNo,' → ',h.ToStage),h.Reason,h.ChangedBy FROM dbo.CrmOpportunityHistory h JOIN dbo.CrmOpportunities o ON o.Id=h.OpportunityId WHERE o.AccountId=@id AND o.Company=@Company AND (@all=1 OR o.SalespersonUser=@Me OR o.CreatedBy=@Me)
            ) x ORDER BY x.at DESC", new { Company, Me, all = all ? 1 : 0, id });
        return Ok_(rows);
    }

    // ================= contacts =================
    public sealed record ContactInput(int Id, int Version, int? AccountId, string FirstName, string? LastName, string? Designation, string? Department, string? Email, string? Mobile, string? AltNumber, string? WhatsApp, string? Address,
        bool IsDecisionMaker, bool IsPrimary, string? Notes, string? Status);

    const string ContactColumns = @"c.Id id,c.ContactNo contactNo,c.AccountId accountId,a.Name accountName,c.FirstName firstName,c.LastName lastName,c.ContactName contactName,c.Designation designation,c.Department department,c.Email email,c.Mobile mobile,c.AltNumber altNumber,
        c.WhatsApp whatsApp,c.Address address,c.IsDecisionMaker isDecisionMaker,c.IsPrimary isPrimary,c.Notes notes,c.Status status,c.Version version,c.CreatedBy createdBy,c.CreatedAt createdAt";

    [HttpGet("contacts")]
    public async Task<IActionResult> Contacts([FromQuery] string? q, [FromQuery] int? accountId, [FromQuery] int page = 1, [FromQuery] int? pageSize = null, [FromQuery] bool export = false)
    {
        using var db = Open();
        var size = export ? 5000 : PageSize(pageSize);
        var where = "c.Company=@Company AND c.Active=1 AND (@accountId IS NULL OR c.AccountId=@accountId) AND (@q IS NULL OR c.ContactName LIKE @like OR c.Email LIKE @like OR c.Mobile LIKE @like OR c.ContactNo LIKE @like OR a.Name LIKE @like)";
        var prm = new { Company, accountId, q = NullIfBlank(q), like = "%" + (q ?? "").Trim() + "%", skip = (Math.Max(page, 1) - 1) * size, size };
        var total = db.ExecuteScalar<int>($"SELECT COUNT(*) FROM dbo.CrmContacts c LEFT JOIN dbo.CrmAccounts a ON a.Id=c.AccountId WHERE {where}", prm);
        var rows = db.Query($"SELECT {ContactColumns} FROM dbo.CrmContacts c LEFT JOIN dbo.CrmAccounts a ON a.Id=c.AccountId WHERE {where} ORDER BY c.ContactName OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY", prm).ToList();
        if (export)
        {
            if (!await Can("Export")) return Fail("You do not have permission to export.", 403);
            return Csv("contacts.csv", ["Contact", "Name", "Account", "Designation", "Email", "Mobile", "WhatsApp", "Primary", "Decision maker"], rows.Select(r => new object?[] { r.contactNo, r.contactName, r.accountName, r.designation, r.email, r.mobile, r.whatsApp, r.isPrimary ? "Yes" : "", r.isDecisionMaker ? "Yes" : "" }));
        }
        return Ok_(new { total, page, pageSize = size, items = rows });
    }

    void ValidateContact(IDbConnection db, IDbTransaction tx, ContactInput i, int? selfId)
    {
        Text(i.FirstName, 80, "First name", true); Text(i.LastName, 80, "Last name"); Text(i.Designation, 80, "Designation"); Text(i.Department, 80, "Department"); Text(i.Address, 300, "Address"); Text(i.Notes, 1000, "Notes");
        Mail(i.Email); Mobile(i.Mobile, "Mobile"); Mobile(i.AltNumber, "Alternate number"); Mobile(i.WhatsApp, "WhatsApp number");
        Check(i.Status == null || i.Status is "Active" or "Inactive", "Choose a status.");
        if (i.AccountId != null) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmAccounts WHERE Id=@a AND Company=@Company AND Active=1", new { a = i.AccountId, Company }, tx) == 1, "The account was not found.");
    }

    [HttpPost("contacts"), RequirePermission("AdvCrm.Create")]
    public Task<IActionResult> CreateContact(ContactInput i) => Tx((db, tx) =>
    {
        ValidateContact(db, tx, i, null);
        var mobile = Mobile(i.Mobile, "Mobile"); var mail = Mail(i.Email);
        var dup = db.QueryFirstOrDefault("SELECT TOP(1) ContactNo,ContactName FROM dbo.CrmContacts WHERE Company=@Company AND Active=1 AND ISNULL(AccountId,0)=ISNULL(@a,0) AND ((@mobile IS NOT NULL AND Mobile=@mobile) OR (@mail IS NOT NULL AND Email=@mail))", new { Company, a = i.AccountId, mobile, mail }, tx);
        Check(dup == null, $"This person is already saved as {(string)dup!.ContactName} ({(string)dup.ContactNo}) on the same account.", 409);
        var no = NextNumber(db, tx, "CrmContact", "CON-");
        if (i.IsPrimary && i.AccountId != null) db.Execute("UPDATE dbo.CrmContacts SET IsPrimary=0 WHERE Company=@Company AND AccountId=@a", new { Company, a = i.AccountId }, tx);
        var name = $"{i.FirstName.Trim()} {i.LastName?.Trim()}".Trim();
        var first = i.AccountId != null && db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmContacts WHERE Company=@Company AND AccountId=@a AND Active=1", new { Company, a = i.AccountId }, tx) == 0;
        var id = db.QuerySingle<int>(@"INSERT dbo.CrmContacts(Company,ContactNo,AccountId,FirstName,LastName,ContactName,Designation,Department,Email,Mobile,AltNumber,WhatsApp,Address,IsDecisionMaker,IsPrimary,Notes,CreatedBy) OUTPUT inserted.Id
            VALUES(@Company,@no,@AccountId,@FirstName,@LastName,@name,@Designation,@Department,@mail,@mobile,@alt,@wa,@Address,@IsDecisionMaker,@primary,@Notes,@Me)",
            new { Company, no, i.AccountId, FirstName = i.FirstName.Trim(), LastName = NullIfBlank(i.LastName), name, i.Designation, i.Department, mail, mobile, alt = Mobile(i.AltNumber, "Alternate number"), wa = Mobile(i.WhatsApp, "WhatsApp number"), i.Address, i.IsDecisionMaker, primary = i.IsPrimary || first, i.Notes, Me }, tx);
        Log(db, tx, "Contact", id, "Created", $"{no} {name}", null, i.AccountId);
        return Task.FromResult(Ok_(new { id, contactNo = no }));
    });

    [HttpPut("contacts/{id:int}"), RequirePermission("AdvCrm.Edit")]
    public Task<IActionResult> UpdateContact(int id, ContactInput i) => Tx((db, tx) =>
    {
        var c = db.QuerySingleOrDefault("SELECT * FROM dbo.CrmContacts WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(c != null, "Contact not found.", 404);
        Check((int)c!.Version == i.Version, "This contact was changed by someone else. Reload it and try again.", 409);
        ValidateContact(db, tx, i, id);
        var mobile = Mobile(i.Mobile, "Mobile"); var mail = Mail(i.Email);
        var dup = db.QueryFirstOrDefault("SELECT TOP(1) ContactNo,ContactName FROM dbo.CrmContacts WHERE Company=@Company AND Active=1 AND Id<>@id AND ISNULL(AccountId,0)=ISNULL(@a,0) AND ((@mobile IS NOT NULL AND Mobile=@mobile) OR (@mail IS NOT NULL AND Email=@mail))", new { Company, id, a = i.AccountId, mobile, mail }, tx);
        Check(dup == null, $"This person is already saved as {(string)dup!.ContactName} ({(string)dup.ContactNo}) on the same account.", 409);
        if (i.IsPrimary && i.AccountId != null) db.Execute("UPDATE dbo.CrmContacts SET IsPrimary=0 WHERE Company=@Company AND AccountId=@a AND Id<>@id", new { Company, a = i.AccountId, id }, tx);
        var name = $"{i.FirstName.Trim()} {i.LastName?.Trim()}".Trim();
        db.Execute(@"UPDATE dbo.CrmContacts SET AccountId=@AccountId,FirstName=@FirstName,LastName=@LastName,ContactName=@name,Designation=@Designation,Department=@Department,Email=@mail,Mobile=@mobile,AltNumber=@alt,WhatsApp=@wa,Address=@Address,
            IsDecisionMaker=@IsDecisionMaker,IsPrimary=@IsPrimary,Notes=@Notes,Status=ISNULL(@Status,Status),Version=Version+1,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id",
            new { id, i.AccountId, FirstName = i.FirstName.Trim(), LastName = NullIfBlank(i.LastName), name, i.Designation, i.Department, mail, mobile, alt = Mobile(i.AltNumber, "Alternate number"), wa = Mobile(i.WhatsApp, "WhatsApp number"), i.Address, i.IsDecisionMaker, i.IsPrimary, i.Notes, i.Status }, tx);
        Log(db, tx, "Contact", id, "Updated", name, null, i.AccountId);
        return Task.FromResult(Ok_(new { version = i.Version + 1 }));
    });

    [HttpDelete("contacts/{id:int}"), RequirePermission("AdvCrm.Delete")]
    public Task<IActionResult> ArchiveContact(int id) => Tx((db, tx) =>
    {
        var c = db.QuerySingleOrDefault("SELECT ContactName,AccountId FROM dbo.CrmContacts WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(c != null, "Contact not found.", 404);
        db.Execute("UPDATE dbo.CrmContacts SET Active=0,IsPrimary=0,Version=Version+1,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id", new { id }, tx);
        Log(db, tx, "Contact", id, "Archived", (string)c!.ContactName, null, (int?)c.AccountId);
        return Task.FromResult(Ok_(new { }));
    });
}
