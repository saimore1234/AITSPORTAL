using System.Data;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers;

// AMC contracts and automatic preventive maintenance (db/055). A contract covers several machines at one customer location. Once approved, its preventive visits are
// generated into the existing call table (Kind 'Preventive'), routed to the location's regional administrator, and then follow the same assignment, inspection and
// customer-OTP closure as any other call.
public sealed partial class FieldServiceController
{
    static readonly string[] AmcTypes = ["Comprehensive", "NonComprehensive", "LabourOnly", "Paid"];
    static readonly string[] AmcFrequencies = ["Monthly", "Quarterly", "HalfYearly", "Yearly"];
    static int Months(string f) => f switch { "Monthly" => 1, "Quarterly" => 3, "HalfYearly" => 6, "Yearly" => 12, _ => throw new Rule("Choose a frequency.") };
    static string LineFrequency(string f) => f == "HalfYearly" ? "Half yearly" : f;

    public record AmcEquipmentInput(int AssetId, string Coverage, string? Frequency, string? IncludedSpares, string? ExcludedSpares);
    public record AmcInput(int Id, int Version, int CustomerId, string SiteCode, string ContractType, DateTime StartDate, DateTime EndDate, string Frequency, int? IncludedVisits,
        DateTime? FirstVisitDate, decimal Amount, decimal TaxPercent, string? PaymentTerms, string PaymentStatus, int? SlaResponseHours, string? Terms, List<AmcEquipmentInput> Equipment);
    public record AmcAction(int Version, string Action, string? Note);
    public record RescheduleInput(int Version, DateTime Date, string Reason);

    sealed class AmcRow
    {
        public int Id { get; set; } public string AmcNumber { get; set; } = ""; public int CustomerId { get; set; } public string SiteCode { get; set; } = ""; public int? RegionId { get; set; }
        public string ContractType { get; set; } = ""; public string Status { get; set; } = ""; public DateTime StartDate { get; set; } public DateTime EndDate { get; set; }
        public string Frequency { get; set; } = ""; public int? IncludedVisits { get; set; } public DateTime? FirstVisitDate { get; set; } public int Version { get; set; }
        public DateTime? ScheduleGeneratedAt { get; set; } public string CreatedBy { get; set; } = ""; public int? RenewedFromId { get; set; }
    }

    /// <summary>Contracts whose end date has passed stop being live. Cheap and idempotent, so every read and write may call it.</summary>
    void ExpireDue(IDbConnection db, IDbTransaction? tx = null) =>
        db.Execute("UPDATE dbo.SvcAmcContracts SET Status='Expired',UpdatedAt=SYSUTCDATETIME(),UpdatedBy='system' WHERE Company=@Company AND Status IN ('Approved','Active','Suspended') AND EndDate<CAST(SYSUTCDATETIME() AS date)", new { Company }, tx);

    /// <summary>Who may see which contracts: service heads and approvers see all, desk and regional staff see their regions' contracts and their own, technicians none.</summary>
    async Task<(bool Denied, bool All)> AmcScopeAsync()
    {
        var a = await RoleAccessResolver.ResolveAsync(HttpContext);
        bool Has(string x) => a?.Allows("Service", null, x) == true;
        if (Has("Masters") || Has("Approve")) return (false, true);
        if (Has("Create") || Has("Assign")) return (false, false);
        return (true, false);
    }

    const string ScopeSql = " AND (@all=1 OR c.CreatedBy=@Me OR c.RegionId IN (SELECT Id FROM dbo.SvcRegions WHERE Company=@Company AND (AdminUser=@Me OR BackupAdminUser=@Me OR EscalationUser=@Me)))";

    [HttpGet("amc")]
    public async Task<IActionResult> AmcList([FromQuery] string? status = null)
    {
        var (denied, all) = await AmcScopeAsync();
        if (denied) return Forbid();
        using var db = delivery.Connect();
        ExpireDue(db);
        var rows = db.Query($@"SELECT c.Id id,c.AmcNumber amcNumber,cu.Name customer,s.Site site,c.SiteCode siteCode,r.Name region,c.ContractType contractType,c.Status status,c.StartDate startDate,c.EndDate endDate,
                c.Frequency frequency,c.Total total,c.PaymentStatus paymentStatus,c.Version version,
                (SELECT COUNT(*) FROM dbo.SvcAmcEquipment e WHERE e.Company=c.Company AND e.AmcId=c.Id AND e.Active=1) equipmentCount,
                DATEDIFF(day,CAST(SYSUTCDATETIME() AS date),c.EndDate) daysLeft,c.RenewalReminderAt renewalReminderAt
            FROM dbo.SvcAmcContracts c JOIN dbo.SvcCustomers cu ON cu.Company=c.Company AND cu.Id=c.CustomerId
            LEFT JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.CustomerId AND s.Code=c.SiteCode LEFT JOIN dbo.SvcRegions r ON r.Id=c.RegionId
            WHERE c.Company=@Company AND (@status IS NULL OR c.Status=@status){ScopeSql} ORDER BY c.Id DESC", new { Company, Me, all = all ? 1 : 0, status });
        return OkData(rows);
    }

    [HttpGet("amc/{id:int}")]
    public async Task<IActionResult> AmcDetail(int id)
    {
        var (denied, all) = await AmcScopeAsync();
        if (denied) return Forbid();
        using var db = delivery.Connect();
        ExpireDue(db);
        var c = db.QuerySingleOrDefault($@"SELECT c.Id id,c.AmcNumber amcNumber,c.CustomerId customerId,cu.Name customerName,c.SiteCode siteCode,s.Site siteName,c.RegionId regionId,r.Name regionName,c.ContractType contractType,
                c.Status status,c.StartDate startDate,c.EndDate endDate,c.Frequency frequency,c.IncludedVisits includedVisits,c.FirstVisitDate firstVisitDate,c.Amount amount,c.TaxPercent taxPercent,c.TaxAmount taxAmount,c.Total total,
                c.PaymentTerms paymentTerms,c.PaymentStatus paymentStatus,c.SlaResponseHours slaResponseHours,c.Terms terms,c.SubmittedBy submittedBy,c.ApprovedBy approvedBy,c.ApprovedAt approvedAt,c.DecisionNote decisionNote,
                c.ScheduleGeneratedAt scheduleGeneratedAt,c.RenewedFromId renewedFromId,c.RenewalReminderAt renewalReminderAt,c.CreatedBy createdBy,c.Version version
            FROM dbo.SvcAmcContracts c JOIN dbo.SvcCustomers cu ON cu.Company=c.Company AND cu.Id=c.CustomerId
            LEFT JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.CustomerId AND s.Code=c.SiteCode LEFT JOIN dbo.SvcRegions r ON r.Id=c.RegionId
            WHERE c.Company=@Company AND c.Id=@id{ScopeSql}", new { Company, Me, id, all = all ? 1 : 0 });
        if (c == null) return NotFound();
        var equipment = db.Query(@"SELECT e.AssetId assetId,a.EquipmentCode equipmentCode,a.Item item,a.Serial serial,e.Coverage coverage,e.Frequency frequency,e.IncludedSpares includedSpares,e.ExcludedSpares excludedSpares
            FROM dbo.SvcAmcEquipment e JOIN dbo.SvcAssets a ON a.Company=e.Company AND a.Id=e.AssetId WHERE e.Company=@Company AND e.AmcId=@id AND e.Active=1 ORDER BY e.Id", new { Company, id });
        var visits = db.Query(@"SELECT v.Id id,v.Number number,v.VisitDate visitDate,v.State state,v.Technician technician,v.Version version,
                CASE WHEN v.State IN ('Planned','Assigned') AND v.VisitDate<CAST(SYSUTCDATETIME() AS date) THEN 1 ELSE 0 END overdue,
                (SELECT STRING_AGG(a.Serial,', ') FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId WHERE l.Company=v.Company AND l.VisitId=v.Id AND l.AmcId=@id) serials
            FROM dbo.SvcVisits v WHERE v.Company=@Company AND v.AmcId=@id ORDER BY v.VisitDate", new { Company, id });
        var history = db.Query("SELECT TOP(50) Action action,ChangedBy changedBy,ChangedAt changedAt,Detail detail FROM dbo.SvcAudit WHERE Company=@Company AND EntityType='Amc' AND EntityId=@sid ORDER BY Id DESC", new { Company, sid = id.ToString() });
        return OkData(new { contract = c, equipment, visits, history });
    }

    /// <summary>A machine may be in only one live contract at a time (pending, approved, active or suspended) over overlapping dates.</summary>
    void CheckNoOverlap(IDbConnection db, IDbTransaction tx, int amcId, DateTime start, DateTime end, IEnumerable<int> assets)
    {
        var clash = db.QueryFirstOrDefault<string>(@"SELECT TOP(1) CONCAT(a.Serial,' is already covered by ',c.AmcNumber) FROM dbo.SvcAmcEquipment e JOIN dbo.SvcAmcContracts c ON c.Company=e.Company AND c.Id=e.AmcId
            JOIN dbo.SvcAssets a ON a.Company=e.Company AND a.Id=e.AssetId WHERE e.Company=@Company AND e.Active=1 AND e.AssetId IN @assets AND c.Id<>@amcId AND c.Status IN ('PendingApproval','Approved','Active','Suspended')
              AND c.StartDate<=@end AND c.EndDate>=@start", new { Company, assets = assets.ToArray(), amcId, start = start.Date, end = end.Date }, tx);
        Check(clash == null, clash == null ? "" : clash + " in that period.");
    }

    [HttpPost("amc"), RequirePermission("Service.Create")]
    public Task<IActionResult> SaveAmc(AmcInput input) => Write((db, tx) =>
    {
        Check(AmcTypes.Contains(input.ContractType) && AmcFrequencies.Contains(input.Frequency), "Choose the contract type and frequency.");
        Check(input.EndDate.Date >= input.StartDate.Date && input.EndDate.Date <= input.StartDate.Date.AddYears(10), "The end date must be after the start date, within 10 years.");
        Check(input.FirstVisitDate == null || (input.FirstVisitDate.Value.Date >= input.StartDate.Date && input.FirstVisitDate.Value.Date <= input.EndDate.Date), "The first visit must fall inside the contract.");
        Check(input.Amount is >= 0 and <= 100_000_000 && input.TaxPercent is >= 0 and <= 40, "Check the amount and tax percentage.");
        Check(input.IncludedVisits is null or (>= 1 and <= 520), "Included visits: 1 to 520.");
        Check(input.SlaResponseHours is null or (>= 1 and <= 720), "Response time: 1 to 720 hours.");
        Check(new[] { "Unpaid", "Partial", "Paid" }.Contains(input.PaymentStatus), "Choose the payment status.");
        var equipment = (input.Equipment ?? new()).GroupBy(e => e.AssetId).Select(g => g.First()).ToList();
        Check(equipment.Count is >= 1 and <= 100, "Add 1 to 100 machines.");
        foreach (var e in equipment) Check(AmcTypes.Contains(e.Coverage) && (e.Frequency == null || AmcFrequencies.Contains(e.Frequency)), "Check each machine's coverage and frequency.");
        var site = db.QuerySingleOrDefault(@"SELECT c.Name customer,s.Code code,s.RegionId regionId,s.BranchCode branchCode FROM dbo.SvcCustomers c JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.Id
            WHERE c.Company=@Company AND c.Id=@CustomerId AND c.Active=1 AND s.Code=@code AND s.Active=1", new { Company, input.CustomerId, code = (input.SiteCode ?? "").Trim().ToUpperInvariant() }, tx);
        Check(site != null, "Select an active customer and one of its locations.");
        var ids = equipment.Select(e => e.AssetId).ToArray();
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcAssets WHERE Company=@Company AND Id IN @ids AND Customer=@customer AND Code=@code AND Active=1 AND Status='Active'",
            new { Company, ids, customer = (string)site!.customer, code = (string)site.code }, tx) == ids.Length, "Every machine must be active equipment of this customer location.");
        var tax = Math.Round(input.Amount * input.TaxPercent / 100m, 2);
        var common = new
        {
            Company, Me, input.CustomerId, code = (string)site.code, regionId = (int?)site.regionId, branch = (string?)site.branchCode, input.ContractType, start = input.StartDate.Date, end = input.EndDate.Date,
            input.Frequency, input.IncludedVisits, first = input.FirstVisitDate?.Date, input.Amount, input.TaxPercent, tax, total = input.Amount + tax, terms = NullIfEmpty(Field(input.PaymentTerms, 200, false)),
            input.PaymentStatus, input.SlaResponseHours, conditions = NullIfEmpty(Field(input.Terms, 1000, false))
        };
        int id = input.Id;
        if (id == 0)
        {
            CheckNoOverlap(db, tx, 0, input.StartDate, input.EndDate, ids);
            var number = NextCode(db, tx, "SvcAmcContracts", "AmcNumber", "AMC-");
            id = db.QuerySingle<int>(@"INSERT dbo.SvcAmcContracts(Company,AmcNumber,CustomerId,SiteCode,RegionId,BranchCode,ContractType,StartDate,EndDate,Frequency,IncludedVisits,FirstVisitDate,Amount,TaxPercent,TaxAmount,Total,PaymentTerms,PaymentStatus,SlaResponseHours,Terms,CreatedBy)
                OUTPUT inserted.Id VALUES(@Company,@number,@CustomerId,@code,@regionId,@branch,@ContractType,@start,@end,@Frequency,@IncludedVisits,@first,@Amount,@TaxPercent,@tax,@total,@terms,@PaymentStatus,@SlaResponseHours,@conditions,@Me)",
                new { common.Company, number, common.CustomerId, common.code, common.regionId, common.branch, common.ContractType, common.start, common.end, common.Frequency, common.IncludedVisits, common.first, common.Amount,
                      common.TaxPercent, common.tax, common.total, common.terms, common.PaymentStatus, common.SlaResponseHours, common.conditions, common.Me }, tx);
            Audit(db, tx, "Amc", id, "Created", number);
        }
        else
        {
            var cur = db.QuerySingleOrDefault<AmcRow>("SELECT * FROM dbo.SvcAmcContracts WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
            Check(cur != null, "Contract not found.");
            Check(cur!.Status == "Draft", "Only a draft contract can be edited. Suspend, cancel or renew an approved one.");
            CheckNoOverlap(db, tx, id, input.StartDate, input.EndDate, ids);
            Check(db.Execute(@"UPDATE dbo.SvcAmcContracts SET CustomerId=@CustomerId,SiteCode=@code,RegionId=@regionId,BranchCode=@branch,ContractType=@ContractType,StartDate=@start,EndDate=@end,Frequency=@Frequency,
                IncludedVisits=@IncludedVisits,FirstVisitDate=@first,Amount=@Amount,TaxPercent=@TaxPercent,TaxAmount=@tax,Total=@total,PaymentTerms=@terms,PaymentStatus=@PaymentStatus,SlaResponseHours=@SlaResponseHours,Terms=@conditions,
                UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Id=@id AND Version=@version",
                new { common.Company, id, version = input.Version, common.CustomerId, common.code, common.regionId, common.branch, common.ContractType, common.start, common.end, common.Frequency, common.IncludedVisits, common.first,
                      common.Amount, common.TaxPercent, common.tax, common.total, common.terms, common.PaymentStatus, common.SlaResponseHours, common.conditions, common.Me }, tx) == 1, "The contract changed. Refresh it before saving.");
            db.Execute("DELETE FROM dbo.SvcAmcEquipment WHERE Company=@Company AND AmcId=@id", new { Company, id }, tx);
            Audit(db, tx, "Amc", id, "Edited");
        }
        db.Execute(@"INSERT dbo.SvcAmcEquipment(Company,AmcId,AssetId,Coverage,Frequency,IncludedSpares,ExcludedSpares) VALUES(@Company,@id,@AssetId,@Coverage,@Frequency,@inc,@exc)",
            equipment.Select(e => new { Company, id, e.AssetId, e.Coverage, e.Frequency, inc = NullIfEmpty(Field(e.IncludedSpares, 400, false)), exc = NullIfEmpty(Field(e.ExcludedSpares, 400, false)) }), tx);
        return OkData(new { id });
    });

    [HttpPost("amc/{id:int}/action")]
    public async Task<IActionResult> AmcAct(int id, AmcAction input)
    {
        var a = await RoleAccessResolver.ResolveAsync(HttpContext);
        bool Has(string x) => a?.Allows("Service", null, x) == true;
        var decide = input.Action is "Approve" or "Reject" or "Suspend" or "Resume" or "Cancel" or "Payment";
        if (decide ? !Has("Approve") : !Has("Create")) return Forbid();
        return await Write((db, tx) =>
        {
            ExpireDue(db, tx);
            var c = db.QuerySingleOrDefault<AmcRow>("SELECT * FROM dbo.SvcAmcContracts WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
            if (c == null) return NotFound();
            Check(c.Version == input.Version, "The contract changed. Refresh it before continuing.");
            var note = NullIfEmpty(Field(input.Note, 300, input.Action is "Reject" or "Cancel" or "Suspend"));
            var eq = db.Query<int>("SELECT AssetId FROM dbo.SvcAmcEquipment WHERE Company=@Company AND AmcId=@id AND Active=1", new { Company, id }, tx).ToList();
            string status = c.Status;
            switch (input.Action)
            {
                case "Submit":
                    Check(c.Status == "Draft", "Only a draft can be submitted.");
                    Check(eq.Count > 0, "Add machines first.");
                    CheckNoOverlap(db, tx, id, c.StartDate, c.EndDate, eq);
                    status = "PendingApproval"; break;
                case "Reject":
                    Check(c.Status == "PendingApproval", "Only a contract waiting for approval can be rejected.");
                    status = "Draft"; break;
                case "Approve":
                    Check(c.Status == "PendingApproval", "Only a contract waiting for approval can be approved.");
                    CheckNoOverlap(db, tx, id, c.StartDate, c.EndDate, eq);
                    status = "Approved";
                    if (c.RenewedFromId is int old) db.Execute("UPDATE dbo.SvcAmcContracts SET Status='Renewed',UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Id=@old AND Status IN ('Active','Expired','Approved','Suspended')", new { Company, Me, old }, tx);
                    break;
                case "Suspend":
                    Check(c.Status is "Active" or "Approved", "Only an approved or active contract can be suspended.");
                    status = "Suspended"; break;
                case "Resume":
                    Check(c.Status == "Suspended", "Only a suspended contract can be resumed.");
                    Check(c.EndDate.Date >= DateTime.UtcNow.Date, "The contract has ended; renew it instead.");
                    status = c.ScheduleGeneratedAt == null ? "Approved" : "Active"; break;
                case "Cancel":
                    Check(c.Status is "Draft" or "PendingApproval" or "Approved" or "Active" or "Suspended", "This contract cannot be cancelled.");
                    status = "Cancelled";
                    // visits nobody has started on are removed; assigned or running ones stay for the administrator to settle
                    var gone = db.Query<int>("SELECT Id FROM dbo.SvcVisits WHERE Company=@Company AND AmcId=@id AND State='Planned'", new { Company, id }, tx).ToList();
                    if (gone.Count > 0)
                        db.Execute(@"DELETE FROM dbo.SvcLines WHERE Company=@Company AND VisitId IN @gone AND AmcId=@id;
                            DELETE h FROM dbo.SvcHistory h WHERE h.Company=@Company AND h.VisitId IN @gone;
                            DELETE FROM dbo.SvcVisits WHERE Company=@Company AND Id IN @gone", new { Company, gone, id }, tx);
                    break;
                case "Payment":
                    Check(input.Note is "Unpaid" or "Partial" or "Paid", "Use Unpaid, Partial or Paid.");
                    db.Execute("UPDATE dbo.SvcAmcContracts SET PaymentStatus=@s,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Id=@id", new { Company, Me, id, s = input.Note }, tx);
                    Audit(db, tx, "Amc", id, "Payment", input.Note);
                    return OkData(new { id, status });
                case "Renew":
                    Check(c.Status is "Active" or "Approved" or "Expired" or "Suspended", "Only a running or expired contract can be renewed.");
                    Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcAmcContracts WHERE Company=@Company AND RenewedFromId=@id AND Status<>'Cancelled'", new { Company, id }, tx) == 0, "A renewal already exists.");
                    var days = (c.EndDate.Date - c.StartDate.Date).Days;
                    var newStart = c.EndDate.Date.AddDays(1);
                    var number = NextCode(db, tx, "SvcAmcContracts", "AmcNumber", "AMC-");
                    var newId = db.QuerySingle<int>(@"INSERT dbo.SvcAmcContracts(Company,AmcNumber,CustomerId,SiteCode,RegionId,BranchCode,ContractType,StartDate,EndDate,Frequency,IncludedVisits,Amount,TaxPercent,TaxAmount,Total,PaymentTerms,PaymentStatus,SlaResponseHours,Terms,RenewedFromId,CreatedBy)
                        OUTPUT inserted.Id SELECT Company,@number,CustomerId,SiteCode,RegionId,BranchCode,ContractType,@newStart,DATEADD(day,@days,@newStart),Frequency,IncludedVisits,Amount,TaxPercent,TaxAmount,Total,PaymentTerms,'Unpaid',SlaResponseHours,Terms,@id,@Me
                        FROM dbo.SvcAmcContracts WHERE Company=@Company AND Id=@id", new { Company, number, newStart, days, id, Me }, tx);
                    db.Execute("INSERT dbo.SvcAmcEquipment(Company,AmcId,AssetId,Coverage,Frequency,IncludedSpares,ExcludedSpares) SELECT Company,@newId,AssetId,Coverage,Frequency,IncludedSpares,ExcludedSpares FROM dbo.SvcAmcEquipment WHERE Company=@Company AND AmcId=@id AND Active=1", new { Company, newId, id }, tx);
                    Audit(db, tx, "Amc", id, "RenewalCreated", number);
                    Audit(db, tx, "Amc", newId, "Created", $"renewal of {c.AmcNumber}");
                    return OkData(new { id = newId, number });
                case "Remind":
                    Check(c.Status is "Active" or "Approved", "Reminders are for running contracts.");
                    var who = db.QuerySingleOrDefault(@"SELECT cu.WhatsAppConsent consent,COALESCE(s.WhatsApp,cu.WhatsApp) phone FROM dbo.SvcAmcContracts c JOIN dbo.SvcCustomers cu ON cu.Company=c.Company AND cu.Id=c.CustomerId
                        LEFT JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.CustomerId AND s.Code=c.SiteCode WHERE c.Company=@Company AND c.Id=@id", new { Company, id }, tx);
                    Check(who != null && (bool)who.consent && who.phone != null, "This customer has not consented to WhatsApp messages (or has no number).");
                    delivery.Enqueue(db, tx, Company, 0, (string)who!.phone, "Customer", "AmcRenewal", $"Your AMC {c.AmcNumber} ends on {c.EndDate:dd MMM yyyy}. Please contact us to renew.", null, null);
                    db.Execute("UPDATE dbo.SvcAmcContracts SET RenewalReminderAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
                    Audit(db, tx, "Amc", id, "ReminderQueued");
                    return OkData(new { id, status });
                default: throw new Rule("Unknown action.");
            }
            var decision = input.Action is "Approve" or "Reject" ? 1 : 0;
            db.Execute(@"UPDATE dbo.SvcAmcContracts SET Status=@status,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1,
                SubmittedBy=CASE WHEN @a='Submit' THEN @Me ELSE SubmittedBy END,SubmittedAt=CASE WHEN @a='Submit' THEN SYSUTCDATETIME() ELSE SubmittedAt END,
                ApprovedBy=CASE WHEN @a='Approve' THEN @Me ELSE ApprovedBy END,ApprovedAt=CASE WHEN @a='Approve' THEN SYSUTCDATETIME() ELSE ApprovedAt END,
                DecisionNote=CASE WHEN @decision=1 THEN @note ELSE DecisionNote END WHERE Company=@Company AND Id=@id", new { Company, Me, id, status, a = input.Action, decision, note }, tx);
            Audit(db, tx, "Amc", id, input.Action, note);
            return OkData(new { id, status });
        });
    }

    sealed record Planned(int AssetId, string Serial, DateTime Date, string Frequency);

    List<Planned> BuildSchedule(IDbConnection db, IDbTransaction? tx, AmcRow c)
    {
        var region = c.RegionId == null ? null : db.QuerySingleOrDefault<string?>("SELECT WeeklyOff FROM dbo.SvcRegions WHERE Company=@Company AND Id=@r", new { Company, r = c.RegionId }, tx);
        var off = (region ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToHashSet(StringComparer.OrdinalIgnoreCase);
        bool Off(DateTime x) => off.Contains(x.DayOfWeek.ToString()[..3]);
        DateTime Working(DateTime d)
        {
            var x = d; for (int i = 0; i < 7 && Off(x); i++) x = x.AddDays(1);
            if (x > c.EndDate.Date) { x = d; for (int i = 0; i < 7 && Off(x); i++) x = x.AddDays(-1); }
            return x < c.StartDate.Date ? d : x;
        }
        var lines = db.Query(@"SELECT e.AssetId,a.Serial,e.Frequency FROM dbo.SvcAmcEquipment e JOIN dbo.SvcAssets a ON a.Company=e.Company AND a.Id=e.AssetId WHERE e.Company=@Company AND e.AmcId=@Id AND e.Active=1 ORDER BY e.Id", new { Company, c.Id }, tx);
        var list = new List<Planned>();
        foreach (var l in lines)
        {
            string freq = (string?)l.Frequency ?? c.Frequency;
            int step = Months(freq), n = 0;
            var first = (c.FirstVisitDate ?? c.StartDate).Date;
            for (var d = first; d <= c.EndDate.Date && (c.IncludedVisits == null || n < c.IncludedVisits); n++, d = first.AddMonths(step * n))
            {
                var day = Working(d);
                if (day >= c.StartDate.Date && day <= c.EndDate.Date) list.Add(new Planned((int)l.AssetId, (string)l.Serial, day, LineFrequency(freq)));
            }
        }
        return list;
    }

    [HttpGet("amc/{id:int}/schedule-preview")]
    public async Task<IActionResult> SchedulePreview(int id)
    {
        var (denied, all) = await AmcScopeAsync();
        if (denied) return Forbid();
        using var db = delivery.Connect();
        var c = db.QuerySingleOrDefault<AmcRow>($"SELECT c.* FROM dbo.SvcAmcContracts c WHERE c.Company=@Company AND c.Id=@id{ScopeSql}", new { Company, Me, id, all = all ? 1 : 0 });
        if (c == null) return NotFound();
        var plan = BuildSchedule(db, null, c);
        var days = plan.GroupBy(x => x.Date).OrderBy(g => g.Key).Select(g => new { date = g.Key, serials = g.Select(x => x.Serial).ToArray() }).ToList();
        return OkData(new { generated = c.ScheduleGeneratedAt != null, visits = days.Count, machineServices = plan.Count, days });
    }

    [HttpPost("amc/{id:int}/generate-schedule"), RequirePermission("Service.Approve")]
    public Task<IActionResult> GenerateSchedule(int id) => Write((db, tx) =>
    {
        ExpireDue(db, tx);
        var c = db.QuerySingleOrDefault<AmcRow>("SELECT * FROM dbo.SvcAmcContracts WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
        if (c == null) return NotFound();
        Check(c.Status == "Approved", "Only an approved contract can generate its schedule.");
        Check(c.ScheduleGeneratedAt == null, "The schedule was already generated for this contract.");
        var plan = BuildSchedule(db, tx, c);
        Check(plan.Count > 0, "The contract dates produce no visits.");
        var site = db.QuerySingle(@"SELECT cu.Name customer,s.Site site,s.Code code FROM dbo.SvcCustomers cu JOIN dbo.SvcSites s ON s.Company=cu.Company AND s.CustomerId=cu.Id
            WHERE cu.Company=@Company AND cu.Id=@CustomerId AND s.Code=@SiteCode", new { Company, c.CustomerId, c.SiteCode }, tx);
        var region = c.RegionId == null ? null : db.QuerySingleOrDefault("SELECT AdminUser adminUser,BackupAdminUser backupAdminUser FROM dbo.SvcRegions WHERE Company=@Company AND Id=@r AND Active=1", new { Company, r = c.RegionId }, tx);
        string? owner = region == null ? null : ((string?)region.adminUser ?? (string?)region.backupAdminUser);
        int created = 0, attached = 0;
        foreach (var day in plan.GroupBy(x => x.Date).OrderBy(g => g.Key))
        {
            var reason = $"Scheduled maintenance under {c.AmcNumber}";
            var p = new { Company, Me, customer = (string)site.customer, site = (string)site.site, code = (string)site.code, day = day.Key, id, regionId = c.RegionId, owner, reason };
            var visit = db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Customer=@customer AND Code=@code AND VisitDate=@day AND Kind='Preventive'", p, tx);
            if (visit != null) Check(visit.State == "Planned", $"{visit.Number} on {day.Key:dd MMM yyyy} has already started. Choose another first-visit date.");
            visit ??= db.QuerySingle<Visit>(@"DECLARE @n int=(SELECT ISNULL(MAX(TRY_CAST(RIGHT(Number,4) AS int)),0)+1 FROM dbo.SvcVisits WHERE Company=@Company AND Code=@code);
                INSERT dbo.SvcVisits(Company,Number,Customer,Site,Code,VisitDate,Kind,State,Reason,Description,Priority,Category,RaisedBy,RegionId,OwnerUser,RoutedAt,AmcId,CreatedBy)
                OUTPUT inserted.* VALUES(@Company,CONCAT('SR-',@code,'-',FORMAT(@n,'0000')),@customer,@site,@code,@day,'Preventive','Planned',LEFT(@reason,400),@reason,'Medium','Preventive maintenance','AMC',@regionId,@owner,
                  CASE WHEN @regionId IS NOT NULL THEN SYSUTCDATETIME() END,@id,@Me)", p, tx);
            foreach (var l in day)
            {
                Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcLines WHERE Company=@Company AND AssetId=@AssetId AND VisitDate=@d AND Frequency=@Frequency", new { Company, l.AssetId, d = day.Key, l.Frequency }, tx) == 0,
                    $"{l.Serial} already has a visit on {day.Key:dd MMM yyyy}.");
                db.Execute("INSERT dbo.SvcLines(Company,VisitId,AssetId,VisitDate,Frequency,AmcId) VALUES(@Company,@vid,@AssetId,@d,@Frequency,@id)", new { Company, vid = visit.Id, l.AssetId, d = day.Key, l.Frequency, id }, tx);
                attached++;
            }
            db.Execute("UPDATE dbo.SvcVisits SET Version=Version+1 WHERE Company=@Company AND Id=@vid; INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@vid,'Scheduled',@Me,@d)",
                new { Company, vid = visit.Id, Me, d = c.AmcNumber }, tx);
            created++;
        }
        db.Execute("UPDATE dbo.SvcAmcContracts SET Status='Active',ScheduleGeneratedAt=SYSUTCDATETIME(),UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Id=@id", new { Company, Me, id }, tx);
        Audit(db, tx, "Amc", id, "ScheduleGenerated", $"{created} visits, {attached} machine services");
        return OkData(new { visits = created, machineServices = attached });
    });

    /// <summary>Move a not-yet-started visit to another working day inside its contract. Only that visit's own administrator (or a service master) may.</summary>
    [HttpPost("{id:int}/reschedule")]
    public async Task<IActionResult> RescheduleVisit(int id, RescheduleInput input)
    {
        var a = await RoleAccessResolver.ResolveAsync(HttpContext);
        if (a?.Allows("Service", null, "Assign") != true) return Forbid();
        var masters = a.Allows("Service", null, "Masters");
        return await Write((db, tx) =>
        {
            var v = db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
            if (v == null) return NotFound();
            Check(masters || (v.RegionId is int r && RunsRegion(db, r, tx)), "Only this region's administrator can reschedule this visit.");
            Check(v.State is "Planned" or "Assigned", "Only a visit that has not started can be moved.");
            Check(v.Version == input.Version, "The visit changed. Refresh it before continuing.");
            var reason = Field(input.Reason, 300);
            var day = input.Date.Date;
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
            db.Execute("UPDATE dbo.SvcLines SET VisitDate=@day WHERE Company=@Company AND VisitId=@id; UPDATE dbo.SvcVisits SET VisitDate=@day,Version=Version+1 WHERE Company=@Company AND Id=@id; INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Reschedule',@Me,@d)",
                new { Company, id, day, Me, d = $"{v.VisitDate:dd MMM yyyy} → {day:dd MMM yyyy}: {reason}" }, tx);
            return OkData(new { id });
        });
    }
}
