using System.Data;
using System.Globalization;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers.Workspace;

/// <summary>The CRM dashboard, calendar, reports and settings. Every figure is calculated from the stored records of the signed-in company and visible to the caller.</summary>
public sealed partial class CrmController
{
    [HttpGet("dashboard")]
    public async Task<IActionResult> Dashboard()
    {
        var all = await SeesAll();
        using var db = Open(); EnsureStages(db);
        var prm = new { Company, Me, all = all ? 1 : 0 };
        var leads = db.QuerySingle($@"SELECT COUNT(*) total,SUM(CASE WHEN l.Status='New' THEN 1 ELSE 0 END) newLeads,SUM(CASE WHEN l.Status='Qualified' THEN 1 ELSE 0 END) qualified,SUM(CASE WHEN l.Status='Converted' THEN 1 ELSE 0 END) converted,
                SUM(CASE WHEN l.Status='Lost' THEN 1 ELSE 0 END) lost FROM dbo.CrmLeads l WHERE l.Company=@Company AND l.Active=1 AND {LeadVisible}", prm);
        var opp = db.QuerySingle($@"SELECT SUM(CASE WHEN o.Status='Open' THEN 1 ELSE 0 END) openCount,SUM(CASE WHEN o.Status='Won' THEN 1 ELSE 0 END) won,SUM(CASE WHEN o.Status='Lost' THEN 1 ELSE 0 END) lost,
                ISNULL(SUM(CASE WHEN o.Status='Open' THEN o.ExpectedRevenue END),0) pipeline,ISNULL(SUM(CASE WHEN o.Status='Open' THEN o.WeightedRevenue END),0) weighted,
                ISNULL(SUM(CASE WHEN o.Status='Won' THEN o.ExpectedRevenue END),0) wonValue,
                ISNULL(SUM(CASE WHEN o.Status='Open' AND o.ExpectedClosing>=DATEFROMPARTS(YEAR(SYSUTCDATETIME()),MONTH(SYSUTCDATETIME()),1) AND o.ExpectedClosing<DATEADD(month,1,DATEFROMPARTS(YEAR(SYSUTCDATETIME()),MONTH(SYSUTCDATETIME()),1)) THEN o.WeightedRevenue END),0) expectedThisMonth
            FROM dbo.CrmOpportunities o WHERE o.Company=@Company AND o.Active=1 AND {OppVisible}", prm);
        var act = db.QuerySingle($@"SELECT SUM(CASE WHEN a.Status='Planned' AND CAST(a.DueDate AS date)=CAST(SYSUTCDATETIME() AS date) THEN 1 ELSE 0 END) dueToday,SUM(CASE WHEN a.Status='Planned' AND a.DueDate<SYSUTCDATETIME() THEN 1 ELSE 0 END) overdue
            FROM dbo.CrmActivities a WHERE a.Company=@Company AND a.Active=1 AND {ActVisible}", prm);
        var totalLeads = (int)leads.total; var converted = (int)(leads.converted ?? 0);
        var closed = (int)(opp.won ?? 0) + (int)(opp.lost ?? 0);
        var sources = db.Query($"SELECT ISNULL(l.LeadSource,'Unknown') name,COUNT(*) value FROM dbo.CrmLeads l WHERE l.Company=@Company AND l.Active=1 AND {LeadVisible} GROUP BY l.LeadSource ORDER BY COUNT(*) DESC", prm);
        var stages = db.Query($@"SELECT s.Name name,s.Color color,s.SortOrder sortOrder,COUNT(o.Id) count,ISNULL(SUM(o.ExpectedRevenue),0) value,ISNULL(SUM(o.WeightedRevenue),0) weighted FROM dbo.CrmOpportunityStages s
            LEFT JOIN dbo.CrmOpportunities o ON o.StageId=s.Id AND o.Active=1 AND {OppVisible} WHERE s.Company=@Company AND s.Active=1 GROUP BY s.Name,s.Color,s.SortOrder ORDER BY s.SortOrder", prm);
        var forecast = db.Query($@"SELECT FORMAT(m.d,'MMM yy') month,ISNULL((SELECT SUM(o.ExpectedRevenue) FROM dbo.CrmOpportunities o WHERE o.Company=@Company AND o.Active=1 AND o.Status='Open' AND o.ExpectedClosing>=m.d AND o.ExpectedClosing<DATEADD(month,1,m.d) AND {OppVisible}),0) expected,
              ISNULL((SELECT SUM(o.WeightedRevenue) FROM dbo.CrmOpportunities o WHERE o.Company=@Company AND o.Active=1 AND o.Status='Open' AND o.ExpectedClosing>=m.d AND o.ExpectedClosing<DATEADD(month,1,m.d) AND {OppVisible}),0) weighted,
              ISNULL((SELECT SUM(o.ExpectedRevenue) FROM dbo.CrmOpportunities o WHERE o.Company=@Company AND o.Active=1 AND o.Status='Won' AND o.ClosedAt>=m.d AND o.ClosedAt<DATEADD(month,1,m.d) AND {OppVisible}),0) won
            FROM (SELECT DATEADD(month,n,DATEFROMPARTS(YEAR(SYSUTCDATETIME()),MONTH(SYSUTCDATETIME()),1)) d FROM (VALUES(-2),(-1),(0),(1),(2),(3),(4),(5)) v(n)) m ORDER BY m.d", prm);
        var people = db.Query($@"SELECT TOP(10) o.SalespersonUser username,ISNULL(u.DisplayName,o.SalespersonUser) displayName,SUM(CASE WHEN o.Status='Open' THEN 1 ELSE 0 END) openCount,SUM(CASE WHEN o.Status='Won' THEN 1 ELSE 0 END) won,
              SUM(CASE WHEN o.Status='Lost' THEN 1 ELSE 0 END) lost,ISNULL(SUM(CASE WHEN o.Status='Won' THEN o.ExpectedRevenue END),0) wonValue,ISNULL(SUM(CASE WHEN o.Status='Open' THEN o.WeightedRevenue END),0) weighted
            FROM dbo.CrmOpportunities o LEFT JOIN dbo.Users u ON u.Username=o.SalespersonUser WHERE o.Company=@Company AND o.Active=1 AND o.SalespersonUser IS NOT NULL AND {OppVisible} GROUP BY o.SalespersonUser,u.DisplayName ORDER BY ISNULL(SUM(CASE WHEN o.Status='Won' THEN o.ExpectedRevenue END),0) DESC", prm);
        var trend = db.Query($@"SELECT FORMAT(m.d,'MMM yy') month,ISNULL((SELECT COUNT(*) FROM dbo.CrmLeads l WHERE l.Company=@Company AND l.Active=1 AND l.CreatedAt>=m.d AND l.CreatedAt<DATEADD(month,1,m.d) AND {LeadVisible}),0) created,
              ISNULL((SELECT COUNT(*) FROM dbo.CrmLeads l WHERE l.Company=@Company AND l.Active=1 AND l.ConvertedAt>=m.d AND l.ConvertedAt<DATEADD(month,1,m.d) AND {LeadVisible}),0) converted
            FROM (SELECT DATEADD(month,-n,DATEFROMPARTS(YEAR(SYSUTCDATETIME()),MONTH(SYSUTCDATETIME()),1)) d FROM (VALUES(0),(1),(2),(3),(4),(5)) v(n)) m ORDER BY m.d", prm);
        var industry = db.Query($"SELECT TOP(8) ISNULL(o.Industry,'Unknown') name,COUNT(*) count,ISNULL(SUM(o.ExpectedRevenue),0) value FROM dbo.CrmOpportunities o WHERE o.Company=@Company AND o.Active=1 AND o.Status='Open' AND {OppVisible} GROUP BY o.Industry ORDER BY SUM(o.ExpectedRevenue) DESC", prm);
        var dueList = db.Query($@"SELECT TOP(8) a.Id id,a.ActivityNo activityNo,a.ActivityType activityType,a.Subject subject,a.DueDate dueDate,a.AssignedTo assignedTo,a.Status status,CAST(CASE WHEN a.DueDate<SYSUTCDATETIME() THEN 1 ELSE 0 END AS bit) overdue,l.LeadName leadName,ac.Name accountName
            FROM dbo.CrmActivities a LEFT JOIN dbo.CrmLeads l ON l.Id=a.LeadId LEFT JOIN dbo.CrmAccounts ac ON ac.Id=a.AccountId WHERE a.Company=@Company AND a.Active=1 AND a.Status='Planned' AND a.DueDate<DATEADD(day,2,CAST(SYSUTCDATETIME() AS date)) AND {ActVisible} ORDER BY a.DueDate", prm);
        return Ok_(new
        {
            kpis = new
            {
                totalLeads, newLeads = (int)(leads.newLeads ?? 0), qualifiedLeads = (int)(leads.qualified ?? 0), convertedLeads = converted, openOpportunities = (int)(opp.openCount ?? 0), wonOpportunities = (int)(opp.won ?? 0), lostOpportunities = (int)(opp.lost ?? 0),
                pipelineValue = (decimal)opp.pipeline, weightedPipeline = (decimal)opp.weighted, expectedRevenueThisMonth = (decimal)opp.expectedThisMonth, wonValue = (decimal)opp.wonValue, followUpsDueToday = (int)(act.dueToday ?? 0), overdueFollowUps = (int)(act.overdue ?? 0),
                leadConversionRate = totalLeads > 0 ? Math.Round(converted * 100.0 / totalLeads, 1) : (double?)null, winRate = closed > 0 ? Math.Round((int)(opp.won ?? 0) * 100.0 / closed, 1) : (double?)null
            },
            charts = new { leadSources = sources, pipelineFunnel = stages, monthlyForecast = forecast, salespersonPerformance = people, leadConversionTrend = trend, industryOpportunities = industry },
            dueActivities = dueList
        });
    }

    [HttpGet("calendar")]
    public async Task<IActionResult> CalendarData([FromQuery] DateTime from, [FromQuery] DateTime to, [FromQuery] bool mine = false)
    {
        Check(to >= from && (to - from).TotalDays <= 100, "Choose a period of up to 100 days.");
        var all = await SeesAll();
        using var db = Open();
        var prm = new { Company, Me, all = all ? 1 : 0, from = from.Date, to = to.Date.AddDays(1), mine = mine ? 1 : 0 };
        var acts = db.Query($@"SELECT a.Id id,a.ActivityNo activityNo,a.ActivityType activityType,a.Subject subject,a.StartDate startDate,a.DueDate dueDate,a.Status status,a.AssignedTo assignedTo,a.Priority priority,ac.Name accountName,l.LeadName leadName,
                CAST(CASE WHEN a.Status='Planned' AND a.DueDate<SYSUTCDATETIME() THEN 1 ELSE 0 END AS bit) overdue
            FROM dbo.CrmActivities a LEFT JOIN dbo.CrmAccounts ac ON ac.Id=a.AccountId LEFT JOIN dbo.CrmLeads l ON l.Id=a.LeadId WHERE a.Company=@Company AND a.Active=1 AND a.Status<>'Cancelled' AND {ActVisible} AND (@mine=0 OR a.AssignedTo=@Me) AND a.DueDate>=@from AND a.DueDate<@to", prm);
        var closings = db.Query($"SELECT o.Id id,o.OpportunityNo opportunityNo,o.Name name,o.ExpectedClosing expectedClosing,o.ExpectedRevenue expectedRevenue,a.Name accountName FROM dbo.CrmOpportunities o JOIN dbo.CrmAccounts a ON a.Id=o.AccountId WHERE o.Company=@Company AND o.Active=1 AND o.Status='Open' AND {OppVisible} AND (@mine=0 OR o.SalespersonUser=@Me) AND o.ExpectedClosing>=@from AND o.ExpectedClosing<@to", prm);
        var campaigns = db.Query("SELECT Id id,Name name,StartDate startDate,EndDate endDate,Status status FROM dbo.CrmCampaigns WHERE Company=@Company AND Active=1 AND Status IN('Planned','Active') AND ((StartDate>=@from AND StartDate<@to) OR (EndDate>=@from AND EndDate<@to))", prm);
        return Ok_(new { activities = acts, closings, campaigns });
    }

    static readonly string[] ReportKinds = ["leads-by-source", "lead-status", "pipeline-by-stage", "forecast", "salesperson", "conversion", "industry", "campaigns", "overdue-activities", "won-lost"];
    [HttpGet("reports/{kind}"), RequirePermission("AdvCrm.Export")]
    public async Task<IActionResult> Report(string kind, [FromQuery] DateTime? from, [FromQuery] DateTime? to, [FromQuery] bool export = false)
    {
        Check(ReportKinds.Contains(kind), "Unknown report.", 404);
        var all = await SeesAll();
        using var db = Open(); EnsureStages(db);
        var prm = new { Company, Me, all = all ? 1 : 0, from = from?.Date ?? DateTime.UtcNow.Date.AddMonths(-6), to = (to?.Date ?? DateTime.UtcNow.Date).AddDays(1) };
        string title; string[] cols; string sql;
        switch (kind)
        {
            case "leads-by-source": title = "Leads by source"; cols = ["Source", "Leads", "Qualified", "Converted", "Lost", "Conversion %", "Expected revenue"];
                sql = $"SELECT ISNULL(l.LeadSource,'Unknown') [Source],COUNT(*) [Leads],SUM(CASE WHEN l.Status='Qualified' THEN 1 ELSE 0 END) [Qualified],SUM(CASE WHEN l.Status='Converted' THEN 1 ELSE 0 END) [Converted],SUM(CASE WHEN l.Status='Lost' THEN 1 ELSE 0 END) [Lost],CAST(ROUND(SUM(CASE WHEN l.Status='Converted' THEN 1.0 ELSE 0 END)*100/COUNT(*),1) AS decimal(9,1)) [Conversion %],SUM(l.ExpectedRevenue) [Expected revenue] FROM dbo.CrmLeads l WHERE l.Company=@Company AND l.Active=1 AND {LeadVisible} AND l.CreatedAt>=@from AND l.CreatedAt<@to GROUP BY l.LeadSource ORDER BY COUNT(*) DESC"; break;
            case "lead-status": title = "Leads by status"; cols = ["Status", "Leads", "Expected revenue"];
                sql = $"SELECT l.Status [Status],COUNT(*) [Leads],SUM(l.ExpectedRevenue) [Expected revenue] FROM dbo.CrmLeads l WHERE l.Company=@Company AND l.Active=1 AND {LeadVisible} AND l.CreatedAt>=@from AND l.CreatedAt<@to GROUP BY l.Status ORDER BY COUNT(*) DESC"; break;
            case "pipeline-by-stage": title = "Pipeline by stage"; cols = ["Stage", "Probability %", "Opportunities", "Value", "Weighted value"];
                sql = $"SELECT s.Name [Stage],s.Probability [Probability %],COUNT(o.Id) [Opportunities],ISNULL(SUM(o.ExpectedRevenue),0) [Value],ISNULL(SUM(o.WeightedRevenue),0) [Weighted value] FROM dbo.CrmOpportunityStages s LEFT JOIN dbo.CrmOpportunities o ON o.StageId=s.Id AND o.Active=1 AND {OppVisible} WHERE s.Company=@Company AND s.Active=1 GROUP BY s.Name,s.Probability,s.SortOrder ORDER BY s.SortOrder"; break;
            case "forecast": title = "Monthly revenue forecast (open opportunities by expected closing)"; cols = ["Month", "Opportunities", "Expected revenue", "Weighted revenue"];
                sql = $"SELECT FORMAT(o.ExpectedClosing,'yyyy-MM') [Month],COUNT(*) [Opportunities],SUM(o.ExpectedRevenue) [Expected revenue],SUM(o.WeightedRevenue) [Weighted revenue] FROM dbo.CrmOpportunities o WHERE o.Company=@Company AND o.Active=1 AND o.Status='Open' AND o.ExpectedClosing IS NOT NULL AND {OppVisible} GROUP BY FORMAT(o.ExpectedClosing,'yyyy-MM') ORDER BY 1"; break;
            case "salesperson": title = "Salesperson performance"; cols = ["Salesperson", "Open", "Won", "Lost", "Win rate %", "Won value", "Weighted pipeline"];
                sql = $"SELECT ISNULL(u.DisplayName,o.SalespersonUser) [Salesperson],SUM(CASE WHEN o.Status='Open' THEN 1 ELSE 0 END) [Open],SUM(CASE WHEN o.Status='Won' THEN 1 ELSE 0 END) [Won],SUM(CASE WHEN o.Status='Lost' THEN 1 ELSE 0 END) [Lost],CASE WHEN SUM(CASE WHEN o.Status IN('Won','Lost') THEN 1 ELSE 0 END)>0 THEN CAST(ROUND(SUM(CASE WHEN o.Status='Won' THEN 1.0 ELSE 0 END)*100/SUM(CASE WHEN o.Status IN('Won','Lost') THEN 1 ELSE 0 END),1) AS decimal(9,1)) END [Win rate %],ISNULL(SUM(CASE WHEN o.Status='Won' THEN o.ExpectedRevenue END),0) [Won value],ISNULL(SUM(CASE WHEN o.Status='Open' THEN o.WeightedRevenue END),0) [Weighted pipeline] FROM dbo.CrmOpportunities o LEFT JOIN dbo.Users u ON u.Username=o.SalespersonUser WHERE o.Company=@Company AND o.Active=1 AND {OppVisible} AND o.CreatedAt>=@from AND o.CreatedAt<@to GROUP BY o.SalespersonUser,u.DisplayName ORDER BY 6 DESC"; break;
            case "conversion": title = "Lead conversion by month"; cols = ["Month", "Leads created", "Converted", "Conversion %"];
                sql = $"SELECT FORMAT(l.CreatedAt,'yyyy-MM') [Month],COUNT(*) [Leads created],SUM(CASE WHEN l.Status='Converted' THEN 1 ELSE 0 END) [Converted],CAST(ROUND(SUM(CASE WHEN l.Status='Converted' THEN 1.0 ELSE 0 END)*100/COUNT(*),1) AS decimal(9,1)) [Conversion %] FROM dbo.CrmLeads l WHERE l.Company=@Company AND l.Active=1 AND {LeadVisible} AND l.CreatedAt>=@from AND l.CreatedAt<@to GROUP BY FORMAT(l.CreatedAt,'yyyy-MM') ORDER BY 1"; break;
            case "industry": title = "Opportunities by industry"; cols = ["Industry", "Opportunities", "Open value", "Won value"];
                sql = $"SELECT ISNULL(o.Industry,'Unknown') [Industry],COUNT(*) [Opportunities],ISNULL(SUM(CASE WHEN o.Status='Open' THEN o.ExpectedRevenue END),0) [Open value],ISNULL(SUM(CASE WHEN o.Status='Won' THEN o.ExpectedRevenue END),0) [Won value] FROM dbo.CrmOpportunities o WHERE o.Company=@Company AND o.Active=1 AND {OppVisible} GROUP BY o.Industry ORDER BY COUNT(*) DESC"; break;
            case "campaigns": title = "Campaign results"; cols = ["Campaign", "Status", "Budget", "Cost", "Leads", "Converted", "Opportunities", "Won", "Won revenue", "Conversion %"];
                sql = @"SELECT c.Name [Campaign],c.Status [Status],c.Budget [Budget],c.ActualCost [Cost],x.leads [Leads],x.converted [Converted],x.opps [Opportunities],x.won [Won],x.wonRevenue [Won revenue],CASE WHEN x.leads>0 THEN CAST(ROUND(x.converted*100.0/x.leads,1) AS decimal(9,1)) END [Conversion %]
                    FROM dbo.CrmCampaigns c CROSS APPLY (SELECT (SELECT COUNT(*) FROM dbo.CrmLeads l WHERE l.CampaignId=c.Id AND l.Active=1) leads,(SELECT COUNT(*) FROM dbo.CrmLeads l WHERE l.CampaignId=c.Id AND l.Active=1 AND l.Status='Converted') converted,
                      (SELECT COUNT(*) FROM dbo.CrmOpportunities o WHERE o.CampaignId=c.Id AND o.Active=1) opps,(SELECT COUNT(*) FROM dbo.CrmOpportunities o WHERE o.CampaignId=c.Id AND o.Active=1 AND o.Status='Won') won,
                      (SELECT ISNULL(SUM(o.ExpectedRevenue),0) FROM dbo.CrmOpportunities o WHERE o.CampaignId=c.Id AND o.Active=1 AND o.Status='Won') wonRevenue) x WHERE c.Company=@Company AND c.Active=1 ORDER BY c.Id DESC"; break;
            case "overdue-activities": title = "Overdue activities and follow-ups"; cols = ["Activity", "Type", "Subject", "Assigned to", "Due", "Days late", "Lead", "Account"];
                sql = $"SELECT a.ActivityNo [Activity],a.ActivityType [Type],a.Subject [Subject],a.AssignedTo [Assigned to],a.DueDate [Due],DATEDIFF(day,a.DueDate,SYSUTCDATETIME()) [Days late],l.LeadName [Lead],ac.Name [Account] FROM dbo.CrmActivities a LEFT JOIN dbo.CrmLeads l ON l.Id=a.LeadId LEFT JOIN dbo.CrmAccounts ac ON ac.Id=a.AccountId WHERE a.Company=@Company AND a.Active=1 AND a.Status='Planned' AND a.DueDate<SYSUTCDATETIME() AND {ActVisible} ORDER BY a.DueDate"; break;
            default: title = "Won and lost deals"; cols = ["Opportunity", "Name", "Account", "Result", "Value", "Closed", "Reason", "Salesperson"];
                sql = $"SELECT o.OpportunityNo [Opportunity],o.Name [Name],a.Name [Account],o.Status [Result],o.ExpectedRevenue [Value],o.ClosedAt [Closed],o.ClosedReason [Reason],o.SalespersonUser [Salesperson] FROM dbo.CrmOpportunities o JOIN dbo.CrmAccounts a ON a.Id=o.AccountId WHERE o.Company=@Company AND o.Active=1 AND o.Status IN('Won','Lost') AND {OppVisible} AND o.ClosedAt>=@from AND o.ClosedAt<@to ORDER BY o.ClosedAt DESC"; break;
        }
        var rows = db.Query(sql, prm).Cast<IDictionary<string, object>>().ToList();
        if (export)
        {
            Check(await Can("Export"), "You do not have permission to export.", 403);
            return Csv($"crm-{kind}.csv", cols, rows.Select(r => cols.Select(c => r.TryGetValue(c, out var v) ? v : null).ToArray()));
        }
        return Ok_(new { title, columns = cols, rows = rows.Select(r => cols.Select(c => r.TryGetValue(c, out var v) ? v : null).ToArray()), from = prm.from, to = prm.to.AddDays(-1) });
    }

    // ================= settings and stages =================
    static readonly Dictionary<string, (string Default, string Help, string[]? Options)> SettingDefs = new()
    {
        ["ProbabilityFromStage"] = ("true", "Moving an opportunity sets its probability from the stage", ["true", "false"]),
        ["QuoteDiscountApprovalPct"] = ("10", "A quotation discount above this percentage needs approval", null),
    };
    [HttpGet("settings")]
    public IActionResult Settings()
    {
        using var db = Open(); EnsureStages(db);
        var saved = db.Query("SELECT SettingKey k,SettingValue v FROM dbo.WfSettings WHERE Company=@Company AND Module='Crm'", new { Company }).ToDictionary(x => (string)x.k, x => (string)x.v);
        var stages = db.Query("SELECT Id id,Name name,Probability probability,SortOrder sortOrder,Color color,IsWon isWon,IsLost isLost,Active active,(SELECT COUNT(*) FROM dbo.CrmOpportunities o WHERE o.StageId=s.Id AND o.Active=1) inUse FROM dbo.CrmOpportunityStages s WHERE Company=@Company ORDER BY SortOrder", new { Company });
        return Ok_(new { settings = SettingDefs.Select(d => new { key = d.Key, value = saved.TryGetValue(d.Key, out var v) ? v : d.Value.Default, help = d.Value.Help, options = d.Value.Options }), stages });
    }
    public sealed record SettingInput(string Key, string Value);
    [HttpPut("settings"), RequirePermission("AdvCrm.Configure")]
    public Task<IActionResult> SaveSetting(SettingInput s) => Tx((db, tx) =>
    {
        Check(SettingDefs.TryGetValue(s.Key ?? "", out var def), "Unknown setting.");
        var value = (s.Value ?? "").Trim();
        if (def.Options != null) Check(def.Options.Contains(value), "Choose one of the listed values.");
        else Check(decimal.TryParse(value, NumberStyles.Number, CultureInfo.InvariantCulture, out var n) && n is >= 0 and <= 100, "Enter a percentage between 0 and 100.");
        db.Execute(@"MERGE dbo.WfSettings AS t USING (SELECT @Company c,'Crm' m,@k k) s ON t.Company=s.c AND t.Module=s.m AND t.SettingKey=s.k WHEN MATCHED THEN UPDATE SET SettingValue=@v,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME()
            WHEN NOT MATCHED THEN INSERT(Company,Module,SettingKey,SettingValue,UpdatedBy) VALUES(@Company,'Crm',@k,@v,@Me);", new { Company, k = s.Key, v = value, Me }, tx);
        Log(db, tx, "Settings", 0, "SettingChanged", $"{s.Key} = {value}");
        return Task.FromResult(Ok_(new { }));
    });

    public sealed record StageInput(int Id, string Name, int Probability, string Color, bool IsWon, bool IsLost, int? SortOrder);
    void ValidateStage(StageInput s)
    {
        Text(s.Name, 40, "Stage name", true);
        Check(s.Probability is >= 0 and <= 100, "Probability must be between 0 and 100.");
        Check(System.Text.RegularExpressions.Regex.IsMatch(s.Color ?? "", "^#[0-9a-fA-F]{6}$"), "Choose a colour.");
        Check(!(s.IsWon && s.IsLost), "A stage cannot be both Won and Lost.");
        Check(!s.IsWon || s.Probability == 100, "A Won stage must have 100% probability.");
        Check(!s.IsLost || s.Probability == 0, "A Lost stage must have 0% probability.");
    }
    [HttpPost("stages"), RequirePermission("AdvCrm.Configure")]
    public Task<IActionResult> AddStage(StageInput s) => Tx((db, tx) =>
    {
        EnsureStages(db, tx); ValidateStage(s);
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunityStages WHERE Company=@Company AND Name=@n", new { Company, n = s.Name.Trim() }, tx) == 0, "A stage with this name already exists.", 409);
        // new open stages go before Won and Lost so those stay at the end of the pipeline
        var order = s.SortOrder ?? (s.IsWon || s.IsLost ? db.ExecuteScalar<int>("SELECT ISNULL(MAX(SortOrder),0)+1 FROM dbo.CrmOpportunityStages WHERE Company=@Company", new { Company }, tx)
            : db.ExecuteScalar<int>("SELECT ISNULL(MIN(SortOrder),1000) FROM dbo.CrmOpportunityStages WHERE Company=@Company AND Active=1 AND (IsWon=1 OR IsLost=1)", new { Company }, tx));
        if (!(s.IsWon || s.IsLost) && s.SortOrder == null) db.Execute("UPDATE dbo.CrmOpportunityStages SET SortOrder=SortOrder+1 WHERE Company=@Company AND SortOrder>=@order", new { Company, order }, tx);
        var id = db.QuerySingle<int>("INSERT dbo.CrmOpportunityStages(Company,Name,Probability,SortOrder,Color,IsWon,IsLost) OUTPUT inserted.Id VALUES(@Company,@n,@p,@order,@c,@w,@l)", new { Company, n = s.Name.Trim(), p = s.Probability, order, c = s.Color, w = s.IsWon, l = s.IsLost }, tx);
        Log(db, tx, "Settings", id, "StageAdded", s.Name);
        return Task.FromResult(Ok_(new { id }));
    });
    [HttpPut("stages/{id:int}"), RequirePermission("AdvCrm.Configure")]
    public Task<IActionResult> EditStage(int id, StageInput s) => Tx((db, tx) =>
    {
        ValidateStage(s);
        var st = db.QuerySingleOrDefault("SELECT IsWon,IsLost FROM dbo.CrmOpportunityStages WHERE Id=@id AND Company=@Company", new { id, Company }, tx);
        Check(st != null, "Stage not found.", 404);
        Check(((bool)st!.IsWon == s.IsWon && (bool)st.IsLost == s.IsLost) || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunities WHERE StageId=@id AND Active=1", new { id }, tx) == 0, "Opportunities are in this stage, so its Won / Lost meaning cannot change.", 409);
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunityStages WHERE Company=@Company AND Name=@n AND Id<>@id", new { Company, n = s.Name.Trim(), id }, tx) == 0, "A stage with this name already exists.", 409);
        db.Execute("UPDATE dbo.CrmOpportunityStages SET Name=@n,Probability=@p,Color=@c,IsWon=@w,IsLost=@l,SortOrder=ISNULL(@o,SortOrder) WHERE Id=@id", new { id, n = s.Name.Trim(), p = s.Probability, c = s.Color, w = s.IsWon, l = s.IsLost, o = s.SortOrder }, tx);
        Log(db, tx, "Settings", id, "StageChanged", $"{s.Name} {s.Probability}%");
        return Task.FromResult(Ok_(new { }));
    });
    [HttpDelete("stages/{id:int}"), RequirePermission("AdvCrm.Configure")]
    public Task<IActionResult> RemoveStage(int id) => Tx((db, tx) =>
    {
        var st = db.QuerySingleOrDefault("SELECT Name,IsWon,IsLost FROM dbo.CrmOpportunityStages WHERE Id=@id AND Company=@Company AND Active=1", new { id, Company }, tx);
        Check(st != null, "Stage not found.", 404);
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunities WHERE StageId=@id AND Active=1", new { id }, tx) == 0, "Opportunities are still in this stage. Move them first.", 409);
        if ((bool)st!.IsWon) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunityStages WHERE Company=@Company AND Active=1 AND IsWon=1 AND Id<>@id", new { Company, id }, tx) > 0, "Keep at least one Won stage.");
        if ((bool)st.IsLost) Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunityStages WHERE Company=@Company AND Active=1 AND IsLost=1 AND Id<>@id", new { Company, id }, tx) > 0, "Keep at least one Lost stage.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.CrmOpportunityStages WHERE Company=@Company AND Active=1 AND IsWon=0 AND IsLost=0 AND Id<>@id", new { Company, id }, tx) > 0 || (bool)st.IsWon || (bool)st.IsLost, "Keep at least one open stage.");
        db.Execute("UPDATE dbo.CrmOpportunityStages SET Active=0 WHERE Id=@id", new { id }, tx);
        Log(db, tx, "Settings", id, "StageRemoved", (string)st.Name);
        return Task.FromResult(Ok_(new { }));
    });
}
