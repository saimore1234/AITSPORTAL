using System.Data;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.Services.Field;

namespace SAPB1.Api.Controllers;

// Technicians and service tickets (db/047, 050). A ticket IS a corrective call (SvcVisits); it is routed to the region of its customer
// location, owned by that region's administrator until a technician is assigned. Messages are not sent from here: notification
// delivery is a separate, explicitly enabled step.
public sealed partial class FieldServiceController
{
    static readonly string[] Priorities = ["Critical", "High", "Medium", "Low"];

    // ---------------------------------------------------------------- technicians
    public record TechnicianInput(string Username, string DisplayName, string? Mobile, string? WhatsApp, bool Available, int MaxVisitsPerDay, bool Active,
        List<int> RegionIds, List<string> Skills, string? Email=null, string? Address=null, string? Country=null, string? Photo=null);

    [HttpGet("technicians")]
    [RequirePermission("Service.Masters")]
    public IActionResult Technicians()
    {
        using var db = delivery.Connect();
        var p = new { Company };
        var rows = db.Query(@"SELECT t.Username username,t.DisplayName displayName,t.Mobile mobile,t.WhatsApp whatsApp,t.Available available,t.MaxVisitsPerDay maxVisitsPerDay,
                t.Active active,t.Version version,t.ProfileEmail email,t.HomeAddress address,t.CountryIso country,t.ProfileImage photo,
                (SELECT COUNT(*) FROM dbo.SvcVisits v WHERE v.Company=t.Company AND v.Technician=t.Username AND v.State<>'Closed') openCalls
            FROM dbo.SvcTechnicians t WHERE t.Company=@Company ORDER BY t.DisplayName", p);
        var regions = db.Query("SELECT Username username,RegionId regionId FROM dbo.SvcTechnicianRegions WHERE Company=@Company", p);
        var skills = db.Query("SELECT Username username,Skill skill FROM dbo.SvcTechnicianSkills WHERE Company=@Company ORDER BY Skill", p);
        return OkData(new { technicians = rows, regions, skills });
    }

    [HttpPost("technicians"), RequirePermission("Service.Masters")]
    public Task<IActionResult> SaveTechnician(TechnicianInput t) => Write((db, tx) =>
    {
        var username = Field(t.Username, 128);
        using var dir = delivery.Local != null ? portal.CreateConnection() : null;
        Check((dir ?? db).ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.Users WHERE Username=@username AND IsActive=1", new { username }, dir == null ? tx : null) == 1,
            "A technician must be an active portal employee.");
        Check(t.MaxVisitsPerDay is >= 1 and <= 30, "Daily visit limit: 1–30.");
        string? Opt(string? v) => string.IsNullOrWhiteSpace(v) ? null : Phone(v);
        var p = new { Company, Me, username, DisplayName = Field(t.DisplayName, 120), Mobile = Opt(t.Mobile), WhatsApp = Opt(t.WhatsApp), t.Available, t.MaxVisitsPerDay, t.Active };
        var regionIds = (t.RegionIds ?? new()).Distinct().ToList();
        Check(regionIds.Count <= 100 && db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcRegions WHERE Company=@Company AND Id IN @regionIds", new { Company, regionIds }, tx) == regionIds.Count, "Choose regions from the list.");
        var skills = (t.Skills ?? new()).Select(s => Field(s, 60)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        Check(skills.Count <= 40, "Up to 40 skills.");
        Check(p.Mobile != null || !p.Active, "An active technician needs a registered mobile number.");
        Check(p.Mobile == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcTechnicians WITH (UPDLOCK,HOLDLOCK) WHERE Company=@Company AND Username<>@username AND Mobile=@Mobile",p,tx)==0,"This mobile number already belongs to a technician.");
        Check(string.IsNullOrWhiteSpace(t.Email) || System.Net.Mail.MailAddress.TryCreate(t.Email,out _),"Check the email address.");
        Check(t.Photo==null || (t.Photo.Length<180000 && t.Photo.StartsWith("data:image/jpeg;base64,/9j/") && t.Photo.Skip(23).All(ch=>char.IsAsciiLetterOrDigit(ch)||ch is '+' or '/' or '=')), "Choose a smaller JPEG photo.");
        var existed = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcTechnicians WHERE Company=@Company AND Username=@username", p, tx) == 1;
        if (!existed)
            db.Execute(@"INSERT dbo.SvcTechnicians(Company,Username,DisplayName,Mobile,WhatsApp,Available,MaxVisitsPerDay,Active,CreatedBy) VALUES(@Company,@username,@DisplayName,@Mobile,@WhatsApp,@Available,@MaxVisitsPerDay,@Active,@Me)", p, tx);
        else
        {
            Check(p.Active || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Technician=@username AND State NOT IN ('Closed','Planned')", p, tx) == 0,
                "Reassign this technician's open calls before deactivating them.");
            db.Execute(@"UPDATE dbo.SvcTechnicians SET DisplayName=@DisplayName,Mobile=@Mobile,WhatsApp=@WhatsApp,Available=@Available,MaxVisitsPerDay=@MaxVisitsPerDay,Active=@Active,
                UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Username=@username", p, tx);
        }
        db.Execute("UPDATE dbo.SvcTechnicians SET ProfileEmail=@email,HomeAddress=@address,CountryIso=@country,ProfileImage=@Photo WHERE Company=@Company AND Username=@username",
            new { Company,username,email=Field(t.Email,160,false),address=Field(t.Address,300,false),country=Field(t.Country,2,false),t.Photo },tx);
        db.Execute("DELETE FROM dbo.SvcTechnicianRegions WHERE Company=@Company AND Username=@username; DELETE FROM dbo.SvcTechnicianSkills WHERE Company=@Company AND Username=@username", p, tx);
        if (regionIds.Count > 0) db.Execute("INSERT dbo.SvcTechnicianRegions(Company,Username,RegionId) VALUES(@Company,@username,@r)", regionIds.Select(r => new { Company, username, r }), tx);
        if (skills.Count > 0) db.Execute("INSERT dbo.SvcTechnicianSkills(Company,Username,Skill) VALUES(@Company,@username,@s)", skills.Select(s => new { Company, username, s }), tx);
        Audit(db, tx, "Technician", username, existed ? "Updated" : "Created", $"{p.DisplayName}; {regionIds.Count} regions; {skills.Count} skills");
        return OkData(new { username });
    });

    // ---------------------------------------------------------------- tickets
    public record TicketInput(int CustomerId, string SiteCode, List<int> EquipmentIds, string Category, string? Subcategory, string Priority, string Description,
        DateTime? PreferredDate, string? ContactName, string? ContactPhone, string? Subject=null, string? Address=null, decimal? Latitude=null, decimal? Longitude=null, string? PreferredTime=null);

    [HttpPost("tickets"), RequirePermission("Service.Create")]
    public Task<IActionResult> CreateTicket(TicketInput t) => Write((db, tx) =>
    {
        var made = CreateTicketCore(db, tx, delivery, Company, Me, "Staff", t);
        return OkData(new { id = made.Id, number = made.Number, regionId = made.RegionId, region = made.Region, owner = made.Owner });
    });

    internal sealed record TicketMade(int Id, string Number, int? RegionId, string? Region, string? Owner);

    /// <summary>One ticket = one corrective call. Shared by staff entry and the customer portal; the caller supplies who is acting and (for customers) a customer id it already proved.</summary>
    internal static TicketMade CreateTicketCore(IDbConnection db, IDbTransaction tx, ServiceDelivery delivery, string Company, string Me, string raisedBy, TicketInput t)
    {
        var equipment = (t.EquipmentIds ?? new()).Distinct().ToList();
        Check(equipment.Count <= 20, "Select up to 20 equipment items.");
        Check(Priorities.Contains(t.Priority), "Choose a priority.");
        Check((t.Latitude==null && t.Longitude==null) || (t.Latitude is >= -90 and <= 90 && t.Longitude is >= -180 and <= 180),"Invalid location.");
        var description = Field(t.Description, 1000);
        Check(description.Length >= 5, "Describe the problem (at least 5 characters).");
        var category = Field(t.Category, 60);
        var preferred = t.PreferredDate?.Date;
        Check(t.PreferredTime==null || (preferred.HasValue && TimeOnly.TryParseExact(t.PreferredTime,"HH:mm",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out _)), "Choose a date and valid local time.");
        Check(preferred == null || (preferred >= DateTime.UtcNow.Date.AddDays(-1) && preferred <= DateTime.UtcNow.Date.AddYears(1)), "Choose a preferred date within the next year.");
        var site = db.QuerySingleOrDefault(@"SELECT c.Name customer,c.WhatsAppConsent consent,s.Site site,s.Code code,s.Contact contact,s.WhatsApp whatsApp,s.RegionId regionId FROM dbo.SvcCustomers c
            JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.Id WHERE c.Company=@Company AND c.Id=@CustomerId AND c.Active=1 AND s.Code=@code AND s.Active=1",
            new { Company, t.CustomerId, code = (t.SiteCode ?? "").Trim().ToUpperInvariant() }, tx);
        Check(site != null, "Select an active customer and one of its locations.");
        var assets = db.Query<Asset>("SELECT * FROM dbo.SvcAssets WHERE Company=@Company AND Id IN @equipment", new { Company, equipment }, tx).ToList();
        Check(assets.Count == equipment.Count && assets.All(a => a.Customer == (string)site!.customer && a.Code == (string)site.code), "Every equipment item must belong to the chosen customer location.");
        Check(assets.All(a => a.Active && a.Status == "Active"), "A decommissioned item cannot be serviced.");
        var open = db.QueryFirstOrDefault<string>(@"SELECT TOP(1) v.Number FROM dbo.SvcLines l JOIN dbo.SvcVisits v ON v.Company=l.Company AND v.Id=l.VisitId
            WHERE l.Company=@Company AND l.AssetId IN @equipment AND v.Kind='Corrective' AND v.State<>'Closed' ORDER BY v.Id", new { Company, equipment }, tx);
        Check(open == null, $"An open ticket ({open}) already exists for this equipment. Add the new details to it instead.");
        var contactPhone = string.IsNullOrWhiteSpace(t.ContactPhone) ? null : Phone(t.ContactPhone);
        int? regionId = (int?)site!.regionId;
        var region = regionId == null ? null : db.QuerySingleOrDefault(@"SELECT Id id,Name name,AdminUser adminUser,BackupAdminUser backupAdminUser FROM dbo.SvcRegions WHERE Company=@Company AND Id=@regionId AND Active=1", new { Company, regionId }, tx);
        string? owner = region == null ? null : ((string?)region.adminUser ?? (string?)region.backupAdminUser);
        var day = (preferred ?? DateTime.UtcNow.Date);
        var visit = db.QuerySingle<Visit>(@"DECLARE @n int=(SELECT ISNULL(MAX(TRY_CAST(RIGHT(Number,4) AS int)),0)+1 FROM dbo.SvcVisits WHERE Company=@Company AND Code=@code);
            INSERT dbo.SvcVisits(Company,Number,Customer,Site,Code,VisitDate,Kind,State,Reason,Description,Priority,Category,Subcategory,RaisedBy,RegionId,OwnerUser,RoutedAt,PreferredDate,ContactName,ContactPhone,CreatedBy,BranchCode)
            OUTPUT inserted.* VALUES(@Company,CONCAT('SR-',@code,'-',FORMAT(@n,'0000')),@customer,@site,@code,@day,'Corrective','Planned',LEFT(@description,400),@description,@Priority,@category,@Subcategory,@raisedBy,
              @regionId,@owner,CASE WHEN @regionId IS NOT NULL THEN SYSUTCDATETIME() END,@preferred,@ContactName,@contactPhone,@Me,NULL)",
            new { Company, Me, raisedBy, code = (string)site.code, customer = (string)site.customer, site = (string)site.site, day, description, t.Priority, category, Subcategory = NullIfEmpty(Field(t.Subcategory, 60, false)),
                  regionId = region == null ? (int?)null : (int)region.id, owner, preferred, ContactName = NullIfEmpty(Field(t.ContactName, 120, false)), contactPhone }, tx);
        db.Execute(@"UPDATE dbo.SvcVisits SET PreferredTime=@PreferredTime,RequestSubject=@subject,ServiceAddress=@address,RequestLatitude=@Latitude,RequestLongitude=@Longitude WHERE Company=@Company AND Id=@id",
            new { Company,id=visit.Id,t.PreferredTime,subject=NullIfEmpty(Field(t.Subject,120,false)),address=NullIfEmpty(Field(t.Address,300,false)),t.Latitude,t.Longitude },tx);
        // a machine may have several breakdown calls on one day (an earlier one closed); the line key is machine+day+frequency, so a repeat is numbered
        db.Execute(@"INSERT dbo.SvcLines(Company,VisitId,AssetId,VisitDate,Frequency)
            SELECT @Company,@id,@a,@day,CASE WHEN n=0 THEN 'Once' ELSE CONCAT('Once ',n+1) END FROM (SELECT COUNT(*) n FROM dbo.SvcLines WHERE Company=@Company AND AssetId=@a AND VisitDate=@day AND Frequency LIKE 'Once%') x",
            assets.Select(a => new { Company, id = visit.Id, a = a.Id, day }), tx);
        db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Registered',@Me,@d)", new { Company, id = visit.Id, Me, d = $"{t.Priority} · {category}" }, tx);
        db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Routed',@Me,@d)",
            new { Company, id = visit.Id, Me, d = region == null ? "No region covers this location: central unassigned queue" : $"{(string)region.name}" + (owner == null ? " (no administrator set: central queue)" : $" → {owner}") }, tx);
        db.Execute("INSERT dbo.SvcAudit(Company,EntityType,EntityId,Action,ChangedBy,Detail) VALUES(@Company,'Ticket',@id,'Created',@Me,@d)", new { Company, Me, id = visit.Id.ToString(), d = $"{visit.Number} {t.Priority} {category} by {raisedBy}" }, tx);
        // registration confirmation to the customer: only to a customer who asked for it (self-service) or consented; held unless an administrator switched messaging on
        var phone = (string?)site.whatsApp;
        if (phone != null && (raisedBy == "Customer" || (bool)site.consent))
        {
            var template = db.QuerySingleOrDefault<string>("SELECT Body FROM dbo.SvcMessageTemplates WHERE Company=@Company AND EventKey='Registered' AND Enabled=1", new { Company }, tx)
                ?? "Your service request {number} is registered. We will assign a technician shortly.";
            delivery.Enqueue(db, tx, Company, visit.Id, phone, "Customer", "Registered", template.Replace("{number}", visit.Number), null, null);
        }
        return new TicketMade(visit.Id, visit.Number, region == null ? null : (int)region.id, region == null ? null : (string)region.name, owner);
    }

    [HttpGet("tickets")]
    public async Task<IActionResult> Tickets([FromQuery] string queue = "incoming")
    {
        if (queue is not ("incoming" or "unassigned" or "all")) return Error("Unknown queue.");
        var rights = await RightsAsync();
        using var db = delivery.Connect();
        // masters see every region; a regional administrator sees the regions they run; everyone else sees nothing here
        var filter = queue switch
        {
            "unassigned" => "v.RegionId IS NULL AND v.State='Planned'",
            "all" => "v.State<>'Closed'",
            _ => "v.RegionId IS NOT NULL AND v.State='Planned'"
        };
        var scope = rights.Masters ? "1=1" : @"(v.RegionId IN (SELECT Id FROM dbo.SvcRegions WHERE Company=@Company AND (AdminUser=@Me OR BackupAdminUser=@Me OR EscalationUser=@Me)))";
        if (queue == "unassigned" && !rights.Masters) return OkData(Array.Empty<object>());
        var rows = db.Query($@"SELECT TOP(300) v.Id id,v.Kind kind,v.Number number,v.Customer customer,v.Site site,v.Code code,v.VisitDate visitDate,v.State state,v.Priority priority,v.Category category,v.Subcategory subcategory,
                v.RequestSubject subject,v.ServiceAddress serviceAddress,v.PreferredTime preferredTime,v.ContactPhone contactPhone,v.Description description,v.PreferredDate preferredDate,v.RaisedBy raisedBy,v.CreatedAt createdAt,v.RegionId regionId,r.Name region,v.OwnerUser owner,v.Technician technician,v.RejectedBy rejectedBy,v.RejectReason rejectReason,v.TechResponse techResponse,v.TravelStatus travelStatus,v.CustomerConfirmedAt customerConfirmedAt,s.due slaDueAt,CASE WHEN v.Kind='Corrective' AND v.State='Planned' AND s.due<SYSUTCDATETIME() THEN 1 ELSE 0 END slaBreached,v.Version version,
                (SELECT COUNT(*) FROM dbo.SvcLines l WHERE l.Company=v.Company AND l.VisitId=v.Id) equipmentCount,
                (SELECT STRING_AGG(a.Item+' · '+a.Serial,', ') FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId WHERE l.Company=v.Company AND l.VisitId=v.Id) equipment
            FROM dbo.SvcVisits v LEFT JOIN dbo.SvcRegions r ON r.Id=v.RegionId {SlaApply}
            WHERE v.Company=@Company AND (v.Kind='Corrective' OR (v.Kind='Preventive' AND v.VisitDate<=DATEADD(day,30,CAST(SYSUTCDATETIME() AS date)))) AND {filter} AND {scope} AND v.Active=1
            ORDER BY CASE v.Priority WHEN 'Critical' THEN 0 WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END,v.CreatedAt", new { Company, Me });
        return OkData(rows);
    }

    bool RunsRegion(IDbConnection db, int regionId, IDbTransaction? tx = null) => db.ExecuteScalar<int>(
        "SELECT COUNT(*) FROM dbo.SvcRegions WHERE Company=@Company AND Id=@regionId AND (AdminUser=@Me OR BackupAdminUser=@Me OR EscalationUser=@Me)", new { Company, regionId, Me }, tx) > 0;

    /// <summary>Technicians who can take this ticket, best first: they cover its region, are available, match a skill, and have the lightest day.</summary>
    [HttpGet("tickets/{id:int}/options")]
    public async Task<IActionResult> AssignmentOptions(int id)
    {
        var rights = await RightsAsync();
        using var db = delivery.Connect();
        var v = db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id });
        if (v == null) return NotFound();
        if (!rights.Masters && !(v.RegionId is int r ? RunsRegion(db, r) : (await RoleAccessResolver.ResolveAsync(HttpContext))?.Allows("Service",null,"Assign")==true)) return StatusCode(403, ApiFail("Only this region's administrator can assign this ticket."));
        var category = db.ExecuteScalar<string?>("SELECT Category FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id }) ?? "";
        var anyConfigured = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcTechnicians WHERE Company=@Company AND Active=1", new { Company }) > 0;
        var rows = db.Query(@"SELECT t.Username username,t.DisplayName displayName,t.Mobile mobile,t.Available available,t.MaxVisitsPerDay maxVisitsPerDay,
                (SELECT COUNT(*) FROM dbo.SvcVisits x WHERE x.Company=t.Company AND x.Technician=t.Username AND x.State<>'Closed' AND x.VisitDate=@day) callsThatDay,
                (SELECT COUNT(*) FROM dbo.SvcVisits x WHERE x.Company=t.Company AND x.Technician=t.Username AND x.State<>'Closed') openCalls,
                (SELECT STRING_AGG(s.Skill,', ') FROM dbo.SvcTechnicianSkills s WHERE s.Company=t.Company AND s.Username=t.Username) skills
            FROM dbo.SvcTechnicians t WHERE t.Company=@Company AND t.Active=1
              AND (@regionId IS NULL OR EXISTS(SELECT 1 FROM dbo.SvcTechnicianRegions tr WHERE tr.Company=t.Company AND tr.Username=t.Username AND tr.RegionId=@regionId))",
            new { Company, regionId = v.RegionId, day = v.VisitDate.Date }).ToList();
        var ranked = rows.Select(x =>
        {
            var skills = ((string?)x.skills ?? "").Split(", ", StringSplitOptions.RemoveEmptyEntries);
            bool skill = skills.Any(s => category.Contains(s, StringComparison.OrdinalIgnoreCase) || s.Contains(category, StringComparison.OrdinalIgnoreCase)) && category != "";
            bool free = (bool)x.available && (int)x.callsThatDay < (int)x.maxVisitsPerDay && x.mobile != null;
            return new { x.username, x.displayName, x.mobile, x.available, x.maxVisitsPerDay, x.callsThatDay, x.openCalls, skills = (string?)x.skills, skillMatch = skill, canTake = free };
        }).OrderByDescending(x => x.canTake).ThenByDescending(x => x.skillMatch).ThenBy(x => x.callsThatDay).ThenBy(x => x.openCalls).ToList();
        return OkData(new { configured = anyConfigured, recommended = ranked.FirstOrDefault(x => x.canTake)?.username, technicians = ranked });
    }
}
