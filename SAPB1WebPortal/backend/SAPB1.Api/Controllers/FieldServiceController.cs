using System.Data;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Field;

namespace SAPB1.Api.Controllers;

// Not [BlockRestricted]: that rule refuses every role except Administrator/Manager (it protects salesperson data), which would lock out Service Technician. Service has its own
// rules: each action needs its permission, and anyone without Assign/Create/Masters sees only the visits assigned to them.
[ApiController, Authorize, RequirePermission("Service.View"), Route("api/service")]
public sealed partial class FieldServiceController(IPortalConnectionFactory portal, ICompanyContext context,
    IDataProtectionProvider protection, ServiceDelivery delivery, WhatsAppBridge bridge, SAPB1.Api.Services.Field.ServiceReportBuilder reports,
    SAPB1.Api.Interfaces.ICompanyConnectionFactory sap, SAPB1.Api.Services.Field.ServiceBillingService billing, SAPB1.Api.Services.Field.ServicePayments pay) : ControllerBase
{
    private string Company => !string.IsNullOrWhiteSpace(context.CompanyCode) ? context.CompanyCode : throw new UnauthorizedAccessException();
    private string Me => context.Username;
    [HttpGet("local-inbox"),RequirePermission("Service.Assign"),ResponseCache(NoStore=true)]
    public IActionResult LocalInbox([FromQuery]string to) =>
        delivery.Local is {} store ? OkData(store.Read(Company,to)) : NotFound();
    private static IActionResult OkData(object data) => new OkObjectResult(ApiResponse<object>.Ok(data));
    private static IActionResult Error(string message) => new BadRequestObjectResult(ApiResponse<object>.Fail(message));
    internal static void Check(bool ok, string message) { if (!ok) throw new Rule(message); }
    internal sealed class Rule(string message) : Exception(message);
    internal static string Field(string? text, int limit, bool required = true)
    {
        var value = text?.Trim() ?? "";
        Check((!required || value.Length > 0) && value.Length <= limit, $"Please enter {(required ? "1" : "0")}–{limit} characters.");
        return value;
    }
    internal static string Phone(string? number)
    {
        // People type or paste numbers as "+91 97730 11832" or "+91-97730-11832": drop the separators, then the strict check below still applies.
        var value = Field(Regex.Replace(number ?? "", @"[\s\-().]", ""),16);
        Check(Regex.IsMatch(value, @"^\+[1-9][0-9]{7,14}$"),"Use an international mobile number with + and country code.");
        return value;
    }
    // One transaction per company protects numbering, grouping, stock balance and OTP attempts.
    private async Task<IActionResult> Write(Func<IDbConnection,IDbTransaction,IActionResult> change)
    {
        using var db = delivery.Connect();
        db.Open();
        using var tx = db.BeginTransaction();
        try
        {
            int locked = db.QuerySingle<int>(@"DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource=@resource,
                @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=5000; SELECT @n;",
                new { resource="Service/"+Company.ToUpperInvariant() },tx);
            Check(locked>=0,"Another change is in progress. Please retry.");
            var result = change(db,tx);
            tx.Commit();
            await delivery.Process(Company);
            return result;
        }
        catch(Rule ex) { return Error(ex.Message); }
    }

    public class Asset
    {
        public int Id {get;set;}
        public string Customer {get;set;} = "";
        public string Mobile {get;set;} = "";
        public string OrderNo {get;set;} = "";
        public string Site {get;set;} = "";
        public string Code {get;set;} = "";
        public string Address {get;set;} = "";
        public string SubLocation {get;set;} = "";
        public string Serial {get;set;} = "";
        public string Item {get;set;} = "";
        public string Model {get;set;} = "";
        public string? ItemGroup {get;set;}
        public string? AssetType {get;set;}
        public string? Capacity {get;set;}
        public string? Description {get;set;}
        public string Coverage {get;set;} = "";
        public DateTime Starts {get;set;}
        public DateTime Ends {get;set;}
        // equipment lifecycle (db/049)
        public string? EquipmentCode {get;set;}
        public int? ItemId {get;set;}
        public string? Brand {get;set;}
        public DateTime? ManufactureDate {get;set;}
        public DateTime? PurchaseDate {get;set;}
        public DateTime? InstallDate {get;set;}
        public DateTime? CommissionDate {get;set;}
        public string? InvoiceRef {get;set;}
        public DateTime? WarrantyStart {get;set;}
        public DateTime? WarrantyEnd {get;set;}
        public DateTime? AmcStart {get;set;}
        public DateTime? AmcEnd {get;set;}
        public string? InstalledBy {get;set;}
        public decimal? Latitude {get;set;}
        public decimal? Longitude {get;set;}
        public string? Condition {get;set;}
        public string? Status {get;set;}
        public string? QrToken {get;set;}
        public int? RegionId {get;set;}
        public bool Active {get;set;} = true;
    }
    internal class Visit
    {
        public int Id {get;set;}
        public string Number {get;set;} = "";
        public string State {get;set;} = "";
        public string? Technician {get;set;}
        public string? TechPhone {get;set;}
        public string? Challenge {get;set;}
        public int Failures {get;set;}
        public DateTime? Issued {get;set;}
        public int Version {get;set;}
        public DateTime VisitDate {get;set;}
        public int? RegionId {get;set;}
        public string? TechResponse {get;set;}
        public string? TravelStatus {get;set;}
        public string? RaisedBy {get;set;}
        public int? AmcId {get;set;}
    }

    [HttpGet]
    public async Task<IActionResult> Dashboard()
    {
        using var db = delivery.Connect();
        var access = await RoleAccessResolver.ResolveAsync(HttpContext);
        var create = access?.Allows("Service",null,"Create") == true;
        var assign = access?.Allows("Service",null,"Assign") == true;
        var edit = access?.Allows("Service",null,"Edit") == true;
        var masters = access?.Allows("Service",null,"Masters") == true;
        var approve = access?.Allows("Service",null,"Approve") == true;
        var p = new { Company, Me, all = assign || create || masters };
        // the 046-049 migrations add the customer, region, item, attachment and equipment columns this page reads
        if (db.ExecuteScalar<int?>("SELECT COL_LENGTH('dbo.SvcAssets','QrToken')") == null || db.ExecuteScalar<int?>("SELECT COL_LENGTH('dbo.SvcCustomers','CustomerCode')") == null)
            return Error("The Service database needs migrations 046 to 049. Ask the database administrator to run them (see SERVICE_IMPLEMENTATION_STATUS.md).");
        var customers=db.Query(@"SELECT c.Id id,c.Name name,c.Category category,c.Active active,c.Version version,
            c.CustomerCode customerCode,
            CASE WHEN @all=1 THEN c.BillingAddress END billingAddress,CASE WHEN @all=1 THEN c.Gstin END gstin,
            CASE WHEN @all=1 THEN c.Pan END pan,CASE WHEN @all=1 THEN c.Terms END terms,
            CASE WHEN @all=1 THEN c.SapCardCode END sapCardCode,CASE WHEN @all=1 THEN c.CustomerGroup END customerGroup,
            CASE WHEN @all=1 THEN c.PrimaryContact END primaryContact,CASE WHEN @all=1 THEN c.Mobile END mobile,
            CASE WHEN @all=1 THEN c.WhatsApp END whatsApp,CASE WHEN @all=1 THEN c.AltMobile END altMobile,
            CASE WHEN @all=1 THEN c.Email END email,CASE WHEN @all=1 THEN c.ShippingAddress END shippingAddress,
            c.WhatsAppConsent whatsAppConsent,c.WhatsAppConsentAt whatsAppConsentAt,c.PortalAccess portalAccess,
            c.BranchCode branchCode,c.LogoAttachmentId logoAttachmentId FROM dbo.SvcCustomers c
            WHERE c.Company=@Company AND (@all=1 OR EXISTS(SELECT 1 FROM dbo.SvcVisits v WHERE v.Company=c.Company AND v.Customer=c.Name AND v.Technician=@Me)) ORDER BY c.Name",p);
        var sites=db.Query(@"SELECT s.CustomerId customerId,s.Code code,s.Site site,s.Address address,s.Contact contact,s.Phone phone,s.WhatsApp whatsApp,s.Email email,s.City city,s.Region region,s.Country country,s.PostalCode postalCode,
            s.District district,s.Latitude latitude,s.Longitude longitude,s.MapUrl mapUrl,s.RegionId regionId,s.Active active
            FROM dbo.SvcSites s JOIN dbo.SvcCustomers c ON c.Id=s.CustomerId AND s.Company=c.Company
            WHERE s.Company=@Company AND (@all=1 OR EXISTS(SELECT 1 FROM dbo.SvcVisits v WHERE v.Company=c.Company AND v.Customer=c.Name AND v.Code=s.Code AND v.Technician=@Me))
            ORDER BY s.Site",p);
        var assets=db.Query<Asset>(@"SELECT a.* FROM dbo.SvcAssets a WHERE a.Company=@Company AND
            (@all=1 OR EXISTS(SELECT 1 FROM dbo.SvcLines l JOIN dbo.SvcVisits v ON v.Company=l.Company AND v.Id=l.VisitId
                WHERE l.Company=a.Company AND l.AssetId=a.Id AND v.Technician=@Me))
            ORDER BY a.Customer,a.OrderNo,a.Serial",p).ToList();
        if (!p.all) foreach (var a in assets) a.QrToken = null;   // the QR token opens an equipment record; only service administrators see it
        using var directory = delivery.Local!=null ? portal.CreateConnection() : null;
        var staff = assign ? (directory??db).Query<string>("SELECT Username FROM dbo.Users WHERE IsActive=1 ORDER BY Username").ToList() : [];
        if(delivery.Demo && delivery.Local==null) staff=staff.Where(x=>x is "administrator-user" or "operator-user").ToList();
        var calls = db.Query(@"SELECT Id id, Number number, Customer customer, Code code, Site site, VisitDate visitDate, State state,
            Kind kind, Reason reason, Technician technician, Version version, CheckIn checkIn, CheckOut checkOut, ClosedAt closedAt,
            Priority priority,Description description,RequestSubject subject,ServiceAddress serviceAddress,RequestLatitude latitude,RequestLongitude longitude,ContactName contactName,ContactPhone contactPhone,AssignedAt assignedAt,ServiceRemarks remarks,
            TechResponse techResponse, TravelStatus travelStatus, CustomerConfirmedAt customerConfirmedAt, PreferredTime preferredTime, PreferredDate preferredDate,RejectedBy rejectedBy,CreatedAt createdAt,
            (SELECT MAX(h.Recorded) FROM dbo.SvcHistory h WHERE h.Company=v.Company AND h.VisitId=v.Id) latestActivity,
            (SELECT STRING_AGG(CONVERT(nvarchar(max),CONCAT(a.Item,' ',i.ItemCode,' / ',a.Serial)),', ') FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId LEFT JOIN dbo.SvcItems i ON i.Company=a.Company AND i.Id=a.ItemId WHERE l.Company=v.Company AND l.VisitId=v.Id) equipment
            FROM dbo.SvcVisits v WHERE Company=@Company AND (@all=1 OR Technician=@Me) ORDER BY VisitDate,Id",p);
        var declined = db.Query(@"SELECT v.Number number,h.Recorded recorded,h.Details reason FROM dbo.SvcHistory h JOIN dbo.SvcVisits v ON v.Id=h.VisitId AND v.Company=h.Company WHERE h.Company=@Company AND h.Actor=@Me AND h.Event='Reject' ORDER BY h.Id DESC",p);
        var profile=db.QueryFirstOrDefault("SELECT DisplayName name,Mobile phone,Available available FROM dbo.SvcTechnicians WHERE Company=@Company AND Username=@Me",p);
        return OkData(new { profile, declined,customers,sites,assets, staff, calls, create, assign, edit, masters, approve, me=Me, storage=delivery.Local!=null?"Portal test":delivery.Demo?Environment.GetEnvironmentVariable("LOCAL_SERVICE_MODE"):null, mode=delivery.Mode, demo=delivery.Demo, sandbox=delivery.Sandbox, channels=delivery.Channels });
    }

    [HttpGet("{id:int}")]
    public async Task<IActionResult> Detail(int id)
    {
        using var db = delivery.Connect();
        var access = await RoleAccessResolver.ResolveAsync(HttpContext);
        var p = new { Company, id, Me, all = access?.Allows("Service",null,"Assign")==true || access?.Allows("Service",null,"Create")==true };
        if(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id AND (@all=1 OR Technician=@Me)",p)==0) return NotFound();
        var lines = db.Query(@"SELECT a.Id id,a.Serial serial,a.Model model,a.Item item,a.Address address,a.SubLocation subLocation,
            a.Coverage coverage,a.Starts starts,a.Ends ends,a.ItemGroup itemGroup,a.AssetType assetType,a.Capacity capacity,
            RIGHT(a.Mobile,4) mobileSuffix,a.Description description,a.OrderNo orderNo,l.Frequency frequency,l.Outcome outcome,l.Notes notes,l.FollowUp followUp
            FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId
            WHERE l.Company=@Company AND l.VisitId=@id ORDER BY a.Serial",p);
        var history = db.Query(@"SELECT Event eventName,Actor actor,Recorded recorded,Latitude latitude, Longitude longitude,
            Item item,Quantity quantity,Details details FROM dbo.SvcHistory WHERE Company=@Company AND VisitId=@id ORDER BY Id DESC",p);
        var messages=db.Query(@"SELECT Event eventName,Channel channel,Recipient recipient,Status status,CreatedAt createdAt
            FROM dbo.SvcMessages WHERE Company=@Company AND VisitId=@id ORDER BY Id DESC",p);
        return OkData(new { lines, history, messages });
    }

    [HttpPost("assets"),RequirePermission("Service.Create")]
    public Task<IActionResult> AddAsset(Asset a) => Write((db,tx) => {
        var p=new { Company, Me, Customer=Field(a.Customer,120), Mobile=Phone(a.Mobile), OrderNo=Field(a.OrderNo,60),
            Site=Field(a.Site,100), Code=Field(a.Code,10).ToUpperInvariant(), Address=Field(a.Address,200),
            SubLocation=Field(a.SubLocation,120,false), Serial=Field(a.Serial,80), Item=Field(a.Item,80), Model=Field(a.Model,100),
            ItemGroup=Field(a.ItemGroup,80,false), AssetType=Field(a.AssetType,80,false), Capacity=Field(a.Capacity,60,false),
            Description=Field(a.Description,300,false), a.Coverage, Starts=a.Starts.Date, Ends=a.Ends.Date };
        Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcCustomers c JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.Id
            WHERE c.Company=@Company AND c.Name=@Customer AND c.Active=1 AND s.Site=@Site AND s.Code=@Code AND s.WhatsApp=@Mobile",p,tx)==1,
            "Select an active service customer and registered site. Refresh if the contact changed.");
        Check(p.Starts.Year>=2000 && p.Ends>=p.Starts && p.Ends.Year<2200 && a.Coverage is "AMC" or "Warranty","Check coverage and dates.");
        Check(Regex.IsMatch(p.Code,"^[A-Z0-9]{2,10}$"),"Site code must be 2–10 letters or numbers.");
        Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcAssets WHERE Company=@Company AND
            (Serial=@Serial OR (OrderNo=@OrderNo AND Customer<>@Customer) OR
             (Customer=@Customer AND ((Code=@Code AND (Site<>@Site OR Mobile<>@Mobile)) OR (Site=@Site AND Code<>@Code))))",p,tx)==0,
             "Duplicate serial or conflicting order, site or registered contact.");
        var id=db.QuerySingle<int>(@"INSERT dbo.SvcAssets(Company,Customer,Mobile,OrderNo,Site,Code,Address,SubLocation,Serial,Item,Model,ItemGroup,AssetType,Capacity,Description,Coverage,Starts,Ends,CreatedBy)
            OUTPUT inserted.Id VALUES(@Company,@Customer,@Mobile,@OrderNo,@Site,@Code,@Address,@SubLocation,@Serial,@Item,@Model,@ItemGroup,@AssetType,@Capacity,@Description,@Coverage,@Starts,@Ends,@Me)",p,tx);
        return OkData(new { id });
    });

    public record PlanLine(int AssetId,DateTime Start,DateTime End,string Frequency,int Count);
    public record Plan(string Customer,string OrderNo,List<PlanLine> Lines,bool Preview=false,string? Fault=null);
    private record Due(Asset Asset,DateTime Day,string Frequency);

    [HttpPost("schedule"),RequirePermission("Service.Create")]
    public Task<IActionResult> Schedule(Plan request) => Write((db,tx) => OkData(ScheduleCore(db,tx,Company,Me,request,delivery)));
    [NonAction]
    public static List<object> ScheduleCore(IDbConnection db, IDbTransaction tx,string Company,string Me,Plan request, ServiceDelivery delivery) {
        Check(request.Lines is { Count: >0 and <=100 } && request.Lines.All(x=>x!=null) &&
            request.Lines.Select(x=>x.AssetId).Distinct().Count()==request.Lines.Count,"Select up to 100 distinct assets.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcCustomers WHERE Company=@Company AND Name=@Customer AND Active=1",new {Company,request.Customer},tx)==1,
            "Choose an active service customer.");
        var assets=db.Query<Asset>(@"SELECT * FROM dbo.SvcAssets WHERE Company=@Company AND Customer=@Customer AND OrderNo=@OrderNo",
            new {Company,request.Customer,request.OrderNo},tx).ToDictionary(x=>x.Id);
        var due=new List<Due>();
        var fault=request.Fault==null ? null : Field(request.Fault,400);
        var kind=fault==null ? "Preventive" : "Corrective";
        foreach(var line in request.Lines)
        {
            var a=assets.GetValueOrDefault(line.AssetId) ?? throw new Rule("Asset is outside the selected customer order.");
            Check(line.Count is >=1 and <=104 && line.Start.Year is >=2000 and <2200 && line.End.Date>=line.Start.Date,"Invalid visit dates or count.");
            var months=line.Frequency switch { "Weekly"=>0,"Monthly"=>1,"Quarterly"=>3,"Half yearly"=>6,"Yearly"=>12,_=>throw new Rule("Invalid frequency.") };
            for(int i=0;i<(fault==null?line.Count:1);i++)
            {
                var day=months==0 ? line.Start.Date.AddDays(7*i) : line.Start.Date.AddMonths(months*i);
                Check(fault!=null || (day>=a.Starts && day<=a.Ends && day<=line.End.Date),
                    $"{a.Serial}: {day:dd MMM yyyy} falls outside the plan or coverage.");
                due.Add(new(a,day,fault==null?line.Frequency:"Once"));
            }
        }
        Check(due.Count<=500,"Limit each batch to 500 asset services.");
        var result=new List<object>();
        foreach(var group in due.GroupBy(x=>new {x.Asset.Code,x.Day}).OrderBy(g=>g.Key.Day))
        {
            var a=group.First().Asset;
            var p=new {Company,a.Customer,a.Site,a.Code,group.Key.Day,kind,fault};
            var current=db.QuerySingleOrDefault<Visit>(@"SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Customer=@Customer
                 AND Code=@Code AND VisitDate=@Day AND Kind=@kind",p,tx);
            var ids=group.Select(x=>x.Asset.Id).ToArray();
            if(current!=null)
            {
                Check(fault==null && current.State=="Planned","This site already has a call for this date. Open the existing service number.");
                Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcLines WHERE Company=@Company AND VisitId=@Id AND AssetId IN @ids",new {Company,current.Id,ids},tx)==0,
                    $"Already scheduled under {current.Number}.");
            }
            if(!request.Preview)
            {
                var fresh=current==null;
                current ??= db.QuerySingle<Visit>(@"DECLARE @n int=(SELECT COUNT(*)+1 FROM dbo.SvcVisits WHERE Company=@Company AND Code=@Code);
                    INSERT dbo.SvcVisits(Company,Number,Customer,Site,Code,VisitDate,Kind,State,Reason)
                    OUTPUT inserted.* VALUES(@Company,CONCAT('SR-',@Code,'-',FORMAT(@n,'0000')),@Customer,@Site,@Code,@Day,@kind,'Planned',@fault)",p,tx);
                db.Execute("INSERT dbo.SvcLines(Company,VisitId,AssetId,VisitDate,Frequency) VALUES(@Company,@Id,@AssetId,@Day,@Frequency)",
                    group.Select(x=>new {Company,current.Id,AssetId=x.Asset.Id,x.Day,x.Frequency}),tx);
                db.Execute(@"UPDATE dbo.SvcVisits SET Version=Version+1 WHERE Company=@Company AND Id=@Id;
                    INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@Id,'Scheduled',@Me,@orderNo)",new {Company,current.Id,Me,request.OrderNo},tx);
                if(fresh && delivery.Lab)delivery.Enqueue(db,tx,Company,current.Id,a.Mobile,"Customer",fault==null?"Preventive":"Registered",$"{a.Customer} · {a.Model} · {fault??"Planned maintenance"} · {DateTime.UtcNow:dd MMM yyyy HH:mm} UTC",null);
            }
            result.Add(new { id=current?.Id,number=current?.Number,a.Site,date=group.Key.Day,serials=group.Select(x=>x.Asset.Serial) });
        }
        return result;
    }

    public record Operation(int Version,string Action,string? Technician=null,string? Mobile=null,
        int AssetId=0,string? Outcome=null,string? Notes=null,string? FollowUp=null,string? Item=null,
        int Quantity=0,double? Latitude=null,double? Longitude=null,string? Otp=null,DateTime? VisitDate=null,string? Remarks=null);

    [HttpPost("{id:int}/action")]
    public async Task<IActionResult> Act(int id, Operation input)
    {
        var access=await RoleAccessResolver.ResolveAsync(HttpContext);
        bool assigning=input.Action=="Assign" || (delivery.Lab && input.Action=="Reschedule");
        if(access?.Allows("Service",null,assigning?"Assign":"Edit")!=true) return Forbid();
        var outcome=await Write((db,tx)=>{
            var p=new {Company,id};
            var v=db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id",p,tx);
            if(v==null || (!assigning && !string.Equals(v.Technician,Me,StringComparison.OrdinalIgnoreCase))) return Forbid();
            Check(input.Version==v.Version,"The visit changed. Refresh it before continuing.");
            var customer=db.QuerySingle<string>(@"SELECT COALESCE(v.ClosurePhone,NULLIF(s.WhatsApp,''),NULLIF(c.WhatsApp,''),s.Phone)
                FROM dbo.SvcVisits v JOIN dbo.SvcCustomers c ON c.Company=v.Company AND c.Name=v.Customer
                JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.Id AND s.Code=v.Code WHERE v.Company=@Company AND v.Id=@id",p,tx);
            var sms=db.QuerySingle<string>(@"SELECT s.Phone FROM dbo.SvcVisits v JOIN dbo.SvcCustomers c ON c.Company=v.Company AND c.Name=v.Customer
                JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.Id AND s.Code=v.Code WHERE v.Company=@Company AND v.Id=@id",p,tx);
            // informational messages go only to a customer who consented or raised the call themselves; a closing code always goes to the customer who must give it
            var mayMessage=db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcVisits v JOIN dbo.SvcCustomers cu ON cu.Company=v.Company AND cu.Name=v.Customer
                WHERE v.Company=@Company AND v.Id=@id AND (cu.WhatsAppConsent=1 OR v.RaisedBy='Customer')",p,tx)>0;
            void Send(string recipient,string eventName,string text,string? code=null,string? attachment=null) {
                if(recipient=="Customer" && code==null && !mayMessage) return;
                delivery.Enqueue(db,tx,Company,id,recipient=="Customer"?customer:v.TechPhone!,recipient,eventName,text,code,recipient=="Customer"?sms:null,attachment!=null?$"REPORT:{id}":null,attachment);
            }
            void Both(string eventName,string text)
            {
                Send("Customer",eventName,text);
                Send("Technician",eventName,text);
            }
            void Require(params string[] allowed) => Check(allowed.Contains(v.State),"Action unavailable at this stage.");
            string? details=null;
            string? item=null;
            int? quantity=null;
            var now=DateTime.UtcNow;
            var protector=protection.CreateProtector($"Service.Closure.{Company}.{id}");
            void Position()
            {
                Check((input.Latitude is >= -90 and <=90 && input.Longitude is >= -180 and <=180) ||
                      (input.Latitude==null && input.Longitude==null && !string.IsNullOrWhiteSpace(input.Notes)),
                      "Allow location access or enter a reason.");
                details=Field(input.Notes,500,false);
            }
            switch(input.Action)
            {
                case "Assign":
                    Require("Planned","Assigned");
                    var name=Field(input.Technician,128);
                    // a ticket in a region is assigned by that region's administrator (or a service master); the technician must cover the region
                    if(v.RegionId is int regionId)
                    {
                        Check(access?.Allows("Service",null,"Masters")==true || RunsRegion(db,regionId,tx),"Only this region's administrator can assign this ticket.");
                        if(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcTechnicians WHERE Company=@Company AND Active=1",p,tx)>0)
                            Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcTechnicianRegions tr JOIN dbo.SvcTechnicians t ON t.Company=tr.Company AND t.Username=tr.Username AND t.Active=1
                                WHERE tr.Company=@Company AND tr.Username=@name AND tr.RegionId=@regionId",new{Company,name,regionId},tx)==1,"This technician does not cover the ticket's region.");
                    }
                    Check(delivery.Local!=null || !delivery.Demo || name is "administrator-user" or "operator-user","Choose a demo technician.");
                    using (var staffDb = delivery.Local!=null ? portal.CreateConnection() : null)
                    Check((staffDb??db).ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.Users WHERE IsActive=1 AND Username=@name",new {name},staffDb==null?tx:null)==1,"Choose an active portal employee.");
                    Check(!string.Equals(v.Technician,name,StringComparison.OrdinalIgnoreCase),"Technician already assigned.");
                    if(v.Technician!=null && v.Technician!=name) Send("Technician","Reassigned",$"{v.Number} has been reassigned.");
                    // Use the registered contact, never a phone submitted by the dispatcher.
                    var registered=db.QuerySingleOrDefault<string>(@"SELECT COALESCE(NULLIF(WhatsApp,''),Mobile) FROM dbo.SvcTechnicians WITH(UPDLOCK,HOLDLOCK)
                        WHERE Company=@Company AND Username=@name AND Active=1 AND Available=1 AND Mobile IS NOT NULL",new{Company,name},tx);
                    Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcTechnicians t JOIN dbo.SvcVisits v ON t.Company=v.Company AND v.Id=@id
                        WHERE t.Company=@Company AND t.Username=@name AND t.MaxVisitsPerDay>(SELECT COUNT(*) FROM dbo.SvcVisits other WHERE other.Company=@Company AND other.Technician=@name AND other.Id<>@id AND other.VisitDate=v.VisitDate AND other.State<>'Closed')",new{Company,name,id},tx)>0,"Choose a registered technician with capacity on this date.");
                    Check(registered!=null,"Choose a registered, active and available technician.");
                    v.TechPhone=Phone(registered);
                    Check(v.TechPhone!=customer && v.TechPhone!=sms,"The technician cannot be the customer contact.");
                    
                    v.Technician=name;
                    v.State="Assigned";
                    db.Execute(@"UPDATE dbo.SvcStandbyCase SET Status='Assigned',UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND VisitId=@id;
                        UPDATE dbo.SvcStandbyOffer SET Status='Expired' WHERE Company=@Company AND VisitId=@id AND Status IN ('Offered','Awaiting approval')",p,tx);
                    details=name;
                    db.Execute("UPDATE dbo.SvcVisits SET AssignedAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@id",p,tx);
                    // a new assignee starts with no response and no travel
                    db.Execute("UPDATE dbo.SvcVisits SET TechResponse=NULL,TechRespondedAt=NULL,TravelStatus=NULL,TravelAt=NULL WHERE Company=@Company AND Id=@id",p,tx);
                    Send("Customer","Assigned",$"{v.Number} · {v.VisitDate:dd MMM yyyy} · Technician {name} assigned.");
                    var info=db.QuerySingle(@"SELECT Customer,Site,ServiceAddress,RequestSubject,Description,Priority,ContactPhone,PreferredDate,PreferredTime,
                        (SELECT STRING_AGG(CONVERT(nvarchar(max),CONCAT(a.Item,' ',i.ItemCode,' / ',a.Serial)),', ') FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId LEFT JOIN dbo.SvcItems i ON i.Company=a.Company AND i.Id=a.ItemId WHERE l.Company=v.Company AND l.VisitId=v.Id) Machines FROM dbo.SvcVisits v WHERE Company=@Company AND Id=@id",p,tx);
                    Send("Technician","Assigned",$"{v.Number} · {info.Priority} · {info.Customer} · {info.ServiceAddress ?? info.Site}\n{info.Machines ?? "General service"}\n{info.RequestSubject} · {info.Description}\nVisit {v.VisitDate:dd MMM yyyy} · Preferred {info.PreferredDate:dd MMM yyyy} {info.PreferredTime} · {info.ContactPhone ?? customer}");
                    break;
                case "Reschedule" when delivery.Lab:
                    Require("Assigned","Planned");
                    var next=input.VisitDate?.Date??throw new Rule("Choose a new date.");
                    Check(next>=DateTime.Today&&next!=v.VisitDate.Date&&next<=DateTime.Today.AddYears(1),"Choose another date within one year.");
                    details=Field(input.Notes,300);
                    Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcVisits old JOIN dbo.SvcVisits other ON other.Company=old.Company AND other.Customer=old.Customer AND other.Code=old.Code AND other.Kind=old.Kind
                         WHERE old.Id=@id AND old.Company=@Company AND other.VisitDate=@next",new{id,Company,next},tx)==0,"A call already exists for this date.");
                    Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON l.AssetId=a.Id AND a.Company=l.Company
                         WHERE l.Company=@Company AND VisitId=@id AND Frequency<>'Once' AND (@next<a.Starts OR @next>a.Ends)",new{id,Company,next},tx)==0,"Outside maintenance coverage.");
                    db.Execute("UPDATE dbo.SvcVisits SET VisitDate=@next WHERE Id=@id AND Company=@Company; UPDATE dbo.SvcLines SET VisitDate=@next WHERE VisitId=@id AND Company=@Company",new{Company,id,next},tx);
                    Send("Customer","Rescheduled",$"Visit changed to {next:dd MMM yyyy}. Reason: {details}");
                    break;
                case "Dispatch" when delivery.Lab:
                    Require("Assigned");
                    Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcHistory WHERE Company=@Company AND VisitId=@id AND Event='Dispatch'
                        AND Id>(SELECT MAX(Id) FROM dbo.SvcHistory WHERE Company=@Company AND VisitId=@id AND Event IN ('Assign','Reschedule'))",p,tx)==0,"Already dispatched.");
                    Send("Customer","Dispatched","Your technician is on the way.");
                    break;
                case "Accept":
                    Require("Assigned");
                    Check(v.TechResponse==null,"You have already accepted this call.");
                    db.Execute("UPDATE dbo.SvcVisits SET TechResponse='Accepted',TechRespondedAt=SYSUTCDATETIME(),RejectedBy=NULL,RejectReason=NULL,RejectedAt=NULL WHERE Company=@Company AND Id=@id",p,tx);
                    var technicianName=db.QueryFirstOrDefault<string>("SELECT DisplayName FROM dbo.SvcTechnicians WHERE Company=@Company AND Username=@Me",new {Company,Me},tx);
                    Send("Customer","Accepted",$"{v.Number} accepted by technician {technicianName ?? Me}. Visit scheduled for {v.VisitDate:dd MMM yyyy}.");
                    break;
                case "Reject":
                    // the call goes back to the regional queue so the administrator can pick someone else; the reason is kept on the call and in its history
                    Require("Assigned");
                    Check(v.TravelStatus==null,"You cannot decline a call after starting travel. Ask the administrator to reassign it.");
                    details=Field(input.Notes,300);
                    BeginStandby(db,tx,v,"Technician declined: "+details[..Math.Min(details.Length,275)]);
                    db.Execute("UPDATE dbo.SvcVisits SET TechResponse=NULL,TechRespondedAt=NULL,TravelStatus=NULL,TravelAt=NULL,RejectedBy=@Me,RejectReason=@details,RejectedAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@id",new{Company,id,Me,details},tx);
                    v.State="Planned";
                    v.Technician=null;
                    v.TechPhone=null;
                    break;
                case "Start travel":
                    Require("Assigned");
                    Check(v.TechResponse=="Accepted","Accept the assignment before travelling.");
                    Check(v.TravelStatus==null,"Travel has already started.");
                    db.Execute("UPDATE dbo.SvcVisits SET TechResponse=COALESCE(TechResponse,'Accepted'),TechRespondedAt=COALESCE(TechRespondedAt,SYSUTCDATETIME()),TravelStatus='OnTheWay',TravelAt=SYSUTCDATETIME(),RejectedBy=NULL,RejectReason=NULL,RejectedAt=NULL WHERE Company=@Company AND Id=@id",p,tx);
                    Send("Customer","Dispatched",$"{v.Number} · Your technician is on the way.");
                    break;
                case "Arrived":
                    Require("Assigned");
                    Check(v.TravelStatus=="OnTheWay","Start travel first.");
                    db.Execute("UPDATE dbo.SvcVisits SET TravelStatus='Arrived',TravelAt=SYSUTCDATETIME() WHERE Company=@Company AND Id=@id",p,tx);
                    Send("Customer","Arrived",$"{v.Number} · Your technician has arrived.");
                    break;
                case "Check in":
                    Require("Assigned");
                    Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcStandbyCase WHERE Company=@Company AND VisitId=@id AND Status='Finding replacement'",p,tx)==0,
                        "Replacement is in progress. Contact dispatch before checking in.");
                    Check(v.TechResponse=="Accepted","Accept the assignment first.");
                    Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcAttachments a JOIN dbo.SvcVisits v ON v.Company=a.Company AND v.Id=a.TicketId
                        WHERE a.Company=@Company AND v.Id=@id AND a.EntityType='Ticket' AND a.Category='BeforeService' AND a.Active=1 AND a.UploadedBy=@Me AND (v.AssignedAt IS NULL OR a.UploadedAt>=v.AssignedAt)",new{Company,id,Me},tx)>0,"Upload a before photograph before check-in.");
                    Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcLines l JOIN dbo.SvcVisits v ON l.VisitId=v.Id AND v.Company=l.Company
                        WHERE l.Company=@Company AND l.VisitId=@id AND NOT EXISTS (SELECT 1 FROM dbo.SvcAttachments a
                          WHERE a.Company=l.Company AND a.TicketId=l.VisitId AND a.EquipmentId=l.AssetId AND a.Active=1 AND a.Category='BeforeService'
                          AND a.UploadedBy=@Me AND (v.AssignedAt IS NULL OR a.UploadedAt>=v.AssignedAt))",new{Company,id,Me},tx)==0,
                        "Upload a before photograph for each equipment item.");
                    Position();
                    db.Execute("UPDATE dbo.SvcVisits SET TechResponse=COALESCE(TechResponse,'Accepted'),TechRespondedAt=COALESCE(TechRespondedAt,SYSUTCDATETIME()) WHERE Company=@Company AND Id=@id",p,tx);
                    v.State="In progress";
                    Send("Customer","Started",$"{v.Number} · Your technician has checked in.");
                    break;
                case "Inspection":
                    Require("In progress");
                    Check(input.Outcome is "Serviced" or "Follow-up" or "Pending","Select an inspection outcome.");
                    var notes=Field(input.Notes,500);
                    var follow=Field(input.FollowUp,400,input.Outcome=="Follow-up");
                    Check(db.Execute(@"UPDATE dbo.SvcLines SET Outcome=@Outcome,Notes=@notes,FollowUp=@follow
                        WHERE Company=@Company AND VisitId=@id AND AssetId=@AssetId",new {Company,id,input.Outcome,notes,follow,input.AssetId},tx)==1,
                        "This asset is not part of the visit.");
                    if(delivery.Lab)Send("Customer",input.Outcome=="Serviced"?"Inspection":"Pending",$"{input.Outcome}: {notes} {follow}");
                    details=$"Asset {input.AssetId} · {input.Outcome}";
                    break;
                case "Issue":
                case "Return":
                    Require("In progress");
                    item=Field(input.Item,100);
                    Check(input.Quantity is >=1 and <=10000,"Enter a positive whole number up to 10,000.");
                    quantity=input.Action=="Issue"?input.Quantity:-input.Quantity;
                    Check(db.ExecuteScalar<long>(@"SELECT COALESCE(SUM(CAST(Quantity AS bigint)),0) FROM dbo.SvcHistory
                        WHERE Company=@Company AND VisitId=@id AND Item=@item",new {Company,id,item},tx)+quantity>=0,
                        "Return cannot exceed this visit's net issues.");
                    break;
                case "Check out":
                    Require("In progress");
                    Position();
                    Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcLines WHERE Company=@Company AND VisitId=@id AND Outcome<>'Serviced'",p,tx)==0,
                        "Resolve every pending inspection and follow-up first.");
                    foreach(var partId in db.Query<long>("SELECT Id FROM dbo.SvcVisitParts WHERE Company=@Company AND VisitId=@id AND Source='Portal' AND Status='Active' AND IssuedQty=0",p,tx).ToList())
                        IssuePortal(db,tx,partId,"checkout:"+partId);
                    // tickets raised through the new flow also need the item-level record: inspection details plus before and after photographs per equipment line
                    if(v.RaisedBy!=null)
                        Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcLines l WHERE l.Company=@Company AND l.VisitId=@id AND (
                            NOT EXISTS(SELECT 1 FROM dbo.SvcInspections i WHERE i.Company=l.Company AND i.VisitId=l.VisitId AND i.AssetId=l.AssetId AND i.Result<>'Pending' AND i.WorkPerformed IS NOT NULL)
                            OR NOT EXISTS(SELECT 1 FROM dbo.SvcAttachments a WHERE a.Company=l.Company AND a.EntityType='Ticket' AND a.EntityId=CAST(l.VisitId AS varchar(20)) AND a.EquipmentId=l.AssetId AND a.Category='BeforeService' AND a.Active=1)
                            OR NOT EXISTS(SELECT 1 FROM dbo.SvcAttachments a WHERE a.Company=l.Company AND a.EntityType='Ticket' AND a.EntityId=CAST(l.VisitId AS varchar(20)) AND a.EquipmentId=l.AssetId AND a.Category='AfterService' AND a.Active=1))",p,tx)==0,
                            "Every equipment item needs an inspection record, a before photograph and an after photograph before checkout.");
                    Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcAttachments a JOIN dbo.SvcVisits v ON v.Company=a.Company AND v.Id=a.TicketId
                        WHERE a.Company=@Company AND v.Id=@id AND a.EntityType='Ticket' AND a.Category='AfterService' AND a.Active=1 AND a.UploadedBy=@Me AND a.UploadedAt>=v.CheckIn AND NOT EXISTS (SELECT 1 FROM dbo.SvcHistory h WHERE h.Company=v.Company AND h.VisitId=v.Id AND h.Event='Rework' AND h.Recorded>a.UploadedAt)",new{Company,id,Me},tx)>0,"Upload an after photograph before checkout.");
                    var remarks=NullIfEmpty(Field(input.Remarks,500,false));
                    db.Execute("UPDATE dbo.SvcVisits SET ServiceRemarks=@remarks WHERE Company=@Company AND Id=@id",new{Company,id,remarks},tx);
                    v.State="Work completed";
                    Send("Customer","Completed",$"{v.Number} · Please review the completed work before approving closure.");
                    goto case "Request OTP";
                case "Request OTP":
                    Check(!delivery.Lab||delivery.Mode!="MANUAL_WHATSAPP","Manual mode cannot issue a secure OTP. Use the connected provider.");
                    Require("Work completed","Awaiting OTP");
                    Check(delivery.Demo || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcMessageSettings WHERE Company=@Company AND OtpDelivery=1",p,tx)==1,"Enable sign-in and closure codes in Service Messaging before checkout.");
                    Check(delivery.Channels.Contains("WhatsApp"),"Connect a WhatsApp sender first.");
                    Check(delivery.AllowsCode(customer),"This registered number is not the authorized sandbox phone.");
                    Check(v.Issued==null || v.Issued.Value.AddMinutes(1)<=now,"Wait 60 seconds before requesting another code.");
                    Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcHistory WHERE Company=@Company AND VisitId=@id
                        AND Event IN ('Request OTP','Check out') AND Recorded>DATEADD(hour,-1,SYSUTCDATETIME())",new{Company,id,lab=delivery.Lab},tx)<5,"Hourly OTP request limit reached.");
                    var otp=RandomNumberGenerator.GetInt32(1000000).ToString("D6");
                    v.Challenge=delivery.Lab?delivery.Digest($"{Company}:{id}",otp):protector.Protect(otp);
                    v.Issued=now;
                    v.Failures=0;
                    v.State="Awaiting OTP";
                    billing.Estimate(db,tx,Company,id,Me);   // the payable amount is fixed before the customer is asked for the code
                    Send("Customer","Verification",$"{v.Number} · Completion code {otp}. Valid for {delivery.Lifetime} minutes. Share only after satisfactory service.",otp);
                    break;
                case "Verify":
                    Require("Awaiting OTP");
                    Check(v.Failures<5 && v.Issued?.AddMinutes(delivery.Lifetime)>now && v.Challenge!=null,"Code expired or locked. Request another.");
                    if(!CryptographicOperations.FixedTimeEquals(System.Text.Encoding.UTF8.GetBytes(delivery.Lab?v.Challenge!:protector.Unprotect(v.Challenge!)),
                        System.Text.Encoding.UTF8.GetBytes(delivery.Lab?delivery.Digest($"{Company}:{id}",input.Otp??""):input.Otp??"")))
                    {
                        db.Execute("UPDATE dbo.SvcVisits SET Failures=Failures+1 WHERE Company=@Company AND Id=@id",p,tx);
                        return Error("Incorrect code. "+(4-v.Failures)+" attempts remaining.");
                    }
                    v.Challenge=null;
                    v.State="Closed";
                    // equipment service history: the machines serviced on this call now carry the closing time
                    db.Execute("UPDATE a SET LastServiceAt=SYSUTCDATETIME() FROM dbo.SvcAssets a JOIN dbo.SvcLines l ON l.Company=a.Company AND l.AssetId=a.Id WHERE l.Company=@Company AND l.VisitId=@id AND l.Outcome='Serviced'",p,tx);
                    if(delivery.Lab)Send("Customer","Verified","Customer approval confirmed.");
                    Both("Closed",$"{v.Number} · Service closed after customer verification.");
                    Send("Customer","Report",$"{v.Number} · Service report",null,"report");
                    break;
                case "Rework":
                    Require("Work completed","Awaiting OTP");
                    details=Field(input.Notes,500);
                    v.Challenge=null;
                    v.State="In progress";
                    db.Execute("UPDATE dbo.SvcLines SET Outcome='Pending' WHERE Company=@Company AND VisitId=@id",p,tx);
                    Both("Rework",$"{v.Number} · Rework requested. The call remains open.");
                    break;
                default: throw new Rule("Unknown action.");
            }
            db.Execute(@"UPDATE dbo.SvcVisits SET State=@State,Technician=@Technician,TechPhone=@TechPhone,
                CheckIn=CASE WHEN @action='Check in' THEN SYSUTCDATETIME() ELSE CheckIn END,
                CheckOut=CASE WHEN @action='Check out' THEN SYSUTCDATETIME() WHEN @action='Rework' THEN NULL ELSE CheckOut END,
                ClosedAt=CASE WHEN @action='Verify' THEN SYSUTCDATETIME() ELSE ClosedAt END,
                Challenge=@Challenge,Issued=@Issued,Failures=@Failures,Version=Version+1 WHERE Company=@Company AND Id=@id;
                INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details,Latitude,Longitude,Item,Quantity)
                VALUES(@Company,@id,@action,@Me,@details,@lat,@lng,@item,@quantity)",
                new {Company,id,v.State,v.Technician,v.TechPhone,v.Challenge,v.Issued,v.Failures,input.Action,Me,details,
                    lat=input.Action is "Check in" or "Check out"?input.Latitude:null,
                    lng=input.Action is "Check in" or "Check out"?input.Longitude:null,item,quantity},tx);
            return OkData(new { id,v.State });
        });
        // billing follows the verified closure; a billing problem never reopens the call
        if(input.Action=="Verify" && outcome is OkObjectResult) await billing.AfterClosureAsync(Company,id,Me);
        return outcome;
    }
}
