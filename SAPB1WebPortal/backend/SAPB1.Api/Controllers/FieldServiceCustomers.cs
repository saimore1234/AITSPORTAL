using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using System.Data;
using System.Text.RegularExpressions;

namespace SAPB1.Api.Controllers;

public sealed partial class FieldServiceController
{
    // New trailing members are optional so older clients and tests keep working.
    public record SiteInput(string Site,string Code,string Contact,string Address,string Phone,string WhatsApp,string? Email,string? City=null,string? Region=null,string? Country=null,string? PostalCode=null,
        string? District=null,double? Latitude=null,double? Longitude=null,string? MapUrl=null);
    public record CustomerInput(int Id,int Version,string Name,string Category,string? BillingAddress,string? Gstin,
        string? Pan,string? Terms,bool Active,List<SiteInput> Sites,string? SapCardCode=null,string? CustomerGroup=null,string? PrimaryContact=null,
        string? Mobile=null,string? WhatsApp=null,string? AltMobile=null,string? Email=null,string? ShippingAddress=null,bool WhatsAppConsent=false,string? BranchCode=null);

    // The most specific active area wins: PIN code, then city, district, state, country. Equal specificity falls back to Priority.
    // The site's "Region" column holds the state/province text (db/045); the service region is SvcSites.RegionId.
    const string PickRegion = @"(SELECT TOP(1) a.RegionId FROM dbo.SvcRegionAreas a JOIN dbo.SvcRegions r ON r.Id=a.RegionId AND r.Active=1
        WHERE a.Company=@Company AND a.Active=1 AND a.Country=s.Country AND (a.State IS NULL OR a.State=s.Region) AND (a.District IS NULL OR a.District=s.District)
          AND (a.City IS NULL OR a.City=s.City) AND (a.PostalCode IS NULL OR a.PostalCode=s.PostalCode)
        ORDER BY CASE WHEN a.PostalCode IS NOT NULL THEN 16 ELSE 0 END+CASE WHEN a.City IS NOT NULL THEN 8 ELSE 0 END
                +CASE WHEN a.District IS NOT NULL THEN 4 ELSE 0 END+CASE WHEN a.State IS NOT NULL THEN 2 ELSE 0 END DESC,a.Priority,a.Id)";

    // Called inside Write(), which holds the company lock, so MAX+1 cannot collide.
    private string NextCode(IDbConnection db, IDbTransaction tx, string table, string column, string prefix, int digits=6) =>
        prefix + db.ExecuteScalar<int>($@"SELECT ISNULL(MAX(TRY_CAST(SUBSTRING({column},{prefix.Length+1},20) AS int)),0)+1 FROM dbo.{table}
            WHERE Company=@Company AND {column} LIKE @like",new {Company,like=prefix+"%"},tx).ToString().PadLeft(digits,'0');

    private void Audit(IDbConnection db, IDbTransaction? tx, string type, object id, string action, string? detail=null) =>
        db.Execute("INSERT dbo.SvcAudit(Company,EntityType,EntityId,Action,ChangedBy,Detail) VALUES(@Company,@type,@id,@action,@Me,@detail)",
            new {Company,Me,type,id=id.ToString(),action,detail=detail?.Length>1000?detail[..1000]:detail},tx);

    [HttpPost("customers"), RequirePermission("Service.Create")]
    public async Task<IActionResult> SaveCustomer(CustomerInput input)
    {
        if(input.Id!=0 && (await RoleAccessResolver.ResolveAsync(HttpContext))?.Allows("Service",null,"Edit")!=true)
            return Forbid();
        return await Write((db,tx)=>{
            Check(input.Sites is {Count:>0 and <=50} && input.Sites.All(x=>x!=null),"Provide 1–50 sites.");
            var mobile=string.IsNullOrWhiteSpace(input.Mobile)?null:Phone(input.Mobile);
            var whatsapp=string.IsNullOrWhiteSpace(input.WhatsApp)?null:Phone(input.WhatsApp);
            var alt=string.IsNullOrWhiteSpace(input.AltMobile)?null:Phone(input.AltMobile);
            var p=new {Company,Me,input.Id,input.Version,Name=Field(input.Name,120),input.Active,
                Category=Field(input.Category,20),BillingAddress=Field(input.BillingAddress,240,false),
                Gstin=Field(input.Gstin,15,false).ToUpperInvariant(),Pan=Field(input.Pan,10,false).ToUpperInvariant(),
                Terms=Field(input.Terms,120,false),SapCardCode=Field(input.SapCardCode,15,false),CustomerGroup=Field(input.CustomerGroup,60,false),
                PrimaryContact=Field(input.PrimaryContact,120,false),Mobile=mobile,WhatsApp=whatsapp,AltMobile=alt,Email=Field(input.Email,160,false),
                ShippingAddress=Field(input.ShippingAddress,240,false),input.WhatsAppConsent,BranchCode=Field(input.BranchCode,20,false)};
            Check(p.Category is "Company" or "Individual","Select a customer type.");
            Check((p.Gstin==""||Regex.IsMatch(p.Gstin,"^[A-Z0-9]{15}$")) &&
                (p.Pan==""||Regex.IsMatch(p.Pan,"^[A-Z]{5}[0-9]{4}[A-Z]$")),"Check GSTIN and PAN format.");
            Check(p.Email==""||new System.ComponentModel.DataAnnotations.EmailAddressAttribute().IsValid(p.Email),"Invalid customer email.");
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcCustomers WHERE Company=@Company AND Id<>@Id AND Name=@Name",p,tx)==0,
                "This customer already exists.");
            var sites=input.Sites.Select(s=>new SiteInput(Field(s.Site,100),Field(s.Code,10).ToUpperInvariant(),Field(s.Contact,120),
                Field(s.Address,240),Phone(s.Phone),Phone(s.WhatsApp),Field(s.Email,160,false),Field(s.City,100,false),Field(s.Region,100,false),Field(s.Country,100,false),Field(s.PostalCode,20,false),
                Field(s.District,100,false),s.Latitude,s.Longitude,Field(s.MapUrl,400,false))).ToList();
            Check(sites.Select(x=>x.Code).Distinct().Count()==sites.Count &&
                  sites.Select(x=>x.Site).Distinct(StringComparer.OrdinalIgnoreCase).Count()==sites.Count,"Use a unique site name and code per location.");
            foreach(var s in sites)
            {
                Check(Regex.IsMatch(s.Code,"^[A-Z0-9]{2,10}$"),"Site code must contain 2–10 letters or digits.");
                Check(string.IsNullOrEmpty(s.Email)||new System.ComponentModel.DataAnnotations.EmailAddressAttribute().IsValid(s.Email),"Invalid contact email.");
                Check((s.Latitude==null)==(s.Longitude==null) && (s.Latitude is null or >=-90 and <=90) && (s.Longitude is null or >=-180 and <=180),"Give both latitude and longitude, within range.");
                Check(string.IsNullOrEmpty(s.MapUrl)||s.MapUrl.StartsWith("https://",StringComparison.OrdinalIgnoreCase),"The map link must start with https://");
                Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcSites WHERE Company=@Company AND CustomerId<>@Id
                    AND (WhatsApp IN (@Phone,@WhatsApp) OR Phone IN (@Phone,@WhatsApp))",new {Company,p.Id,s.Phone,s.WhatsApp},tx)==0,
                    "A contact number belongs to another service customer.");
            }
            int id=p.Id;
            bool? hadConsent=null;
            if(id==0)
            {
                var code=NextCode(db,tx,"SvcCustomers","CustomerCode","C-");
                id=db.QuerySingle<int>(@"INSERT dbo.SvcCustomers(Company,Name,Category,BillingAddress,Gstin,Pan,Terms,Active,ChangedBy,CreatedBy,CustomerCode,SapCardCode,CustomerGroup,
                        PrimaryContact,Mobile,WhatsApp,AltMobile,Email,ShippingAddress,WhatsAppConsent,WhatsAppConsentAt,WhatsAppConsentBy,BranchCode)
                    OUTPUT inserted.Id VALUES(@Company,@Name,@Category,@BillingAddress,@Gstin,@Pan,@Terms,@Active,@Me,@Me,@code,NULLIF(@SapCardCode,''),NULLIF(@CustomerGroup,''),
                        NULLIF(@PrimaryContact,''),@Mobile,@WhatsApp,@AltMobile,NULLIF(@Email,''),NULLIF(@ShippingAddress,''),@WhatsAppConsent,
                        CASE WHEN @WhatsAppConsent=1 THEN SYSUTCDATETIME() END,CASE WHEN @WhatsAppConsent=1 THEN @Me END,NULLIF(@BranchCode,''))",
                    new {p.Company,p.Name,p.Category,p.BillingAddress,p.Gstin,p.Pan,p.Terms,p.Active,Me,code,
                        p.SapCardCode,p.CustomerGroup,p.PrimaryContact,p.Mobile,p.WhatsApp,p.AltMobile,p.Email,p.ShippingAddress,p.WhatsAppConsent,p.BranchCode},tx);
                Audit(db,tx,"Customer",id,"Created",$"{code} {p.Name}");
            }
            else
            {
                var old=db.QuerySingleOrDefault<string>("SELECT Name FROM dbo.SvcCustomers WHERE Company=@Company AND Id=@Id AND Version=@Version",p,tx);
                Check(old!=null,"Customer changed. Refresh before editing.");
                var existing=db.Query<string>("SELECT Code FROM dbo.SvcSites WHERE Company=@Company AND CustomerId=@Id",p,tx);
                Check(existing.All(code=>sites.Any(s=>s.Code==code)),"Keep existing site codes and locations.");
                Check(p.Active || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Customer=@old AND State<>'Closed'",new {Company,old},tx)==0,
                    "Complete open visits before deactivating this customer.");
                hadConsent=db.ExecuteScalar<bool>("SELECT WhatsAppConsent FROM dbo.SvcCustomers WHERE Company=@Company AND Id=@Id",p,tx);
                db.Execute(@"UPDATE dbo.SvcCustomers SET Name=@Name,Category=@Category,BillingAddress=@BillingAddress,
                    Gstin=@Gstin,Pan=@Pan,Terms=@Terms,Active=@Active,Version=Version+1,ChangedBy=@Me,ChangedAt=SYSUTCDATETIME(),
                    SapCardCode=NULLIF(@SapCardCode,''),CustomerGroup=NULLIF(@CustomerGroup,''),PrimaryContact=NULLIF(@PrimaryContact,''),Mobile=@Mobile,WhatsApp=@WhatsApp,
                    AltMobile=@AltMobile,Email=NULLIF(@Email,''),ShippingAddress=NULLIF(@ShippingAddress,''),BranchCode=NULLIF(@BranchCode,''),
                    WhatsAppConsentAt=CASE WHEN @WhatsAppConsent=1 AND WhatsAppConsent=0 THEN SYSUTCDATETIME() WHEN @WhatsAppConsent=0 THEN NULL ELSE WhatsAppConsentAt END,
                    WhatsAppConsentBy=CASE WHEN @WhatsAppConsent=1 AND WhatsAppConsent=0 THEN @Me WHEN @WhatsAppConsent=0 THEN NULL ELSE WhatsAppConsentBy END,
                    WhatsAppConsent=@WhatsAppConsent
                    WHERE Company=@Company AND Id=@Id;
                    UPDATE dbo.SvcAssets SET Customer=@Name WHERE Company=@Company AND Customer=@old;
                    UPDATE dbo.SvcVisits SET Customer=@Name,Version=Version+1 WHERE Company=@Company AND Customer=@old",
                    new {Company,id,p.Name,p.Category,p.BillingAddress,p.Gstin,p.Pan,p.Terms,p.Active,Me,old,p.SapCardCode,p.CustomerGroup,p.PrimaryContact,p.Mobile,p.WhatsApp,
                        p.AltMobile,p.Email,p.ShippingAddress,p.BranchCode,p.WhatsAppConsent},tx);
                Audit(db,tx,"Customer",id,p.Active?"Updated":"Deactivated",p.Name+(hadConsent!=null&&hadConsent!=p.WhatsAppConsent?$"; WhatsApp consent {(p.WhatsAppConsent?"given":"withdrawn")}":""));
            }
            foreach(var s in sites)
            {
                var args=new {Company,Me,id,p.Name,s.Site,s.Code,s.Contact,s.Address,s.Phone,s.WhatsApp,s.Email,s.City,s.Region,s.Country,s.PostalCode,s.District,s.Latitude,s.Longitude,s.MapUrl,p.BranchCode};
                Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@Company AND Customer=@Name AND Code=@Code
                    AND State NOT IN ('Closed','Planned') AND EXISTS(SELECT 1 FROM dbo.SvcAssets WHERE Company=@Company AND Customer=@Name AND Code=@Code AND Mobile<>@WhatsApp)",args,tx)==0,
                    "The WhatsApp contact is locked during an assigned visit.");
                Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcSites WHERE Company=@Company AND CustomerId=@id AND Site=@Site AND Code<>@Code",args,tx)==0,
                    "Another location already uses that name.");
                db.Execute(@"UPDATE dbo.SvcSites SET Site=@Site,Contact=@Contact,Address=@Address,Phone=@Phone,WhatsApp=@WhatsApp,Email=@Email,City=@City,Region=@Region,Country=@Country,PostalCode=@PostalCode,
                        District=@District,Latitude=@Latitude,Longitude=@Longitude,MapUrl=@MapUrl,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1
                    WHERE Company=@Company AND CustomerId=@id AND Code=@Code;
                    IF @@ROWCOUNT=0 INSERT dbo.SvcSites(Company,CustomerId,Site,Code,Contact,Address,Phone,WhatsApp,Email,City,Region,Country,PostalCode,District,Latitude,Longitude,MapUrl,CreatedBy,BranchCode)
                    VALUES(@Company,@id,@Site,@Code,@Contact,@Address,@Phone,@WhatsApp,@Email,@City,@Region,@Country,@PostalCode,@District,@Latitude,@Longitude,@MapUrl,@Me,NULLIF(@BranchCode,''));
                    UPDATE dbo.SvcAssets SET Site=@Site,Mobile=@WhatsApp WHERE Company=@Company AND Customer=@Name AND Code=@Code;
                    UPDATE dbo.SvcVisits SET Site=@Site WHERE Company=@Company AND Customer=@Name AND Code=@Code;",args,tx);
            }
            // route every location of this customer to its service region, then carry that to the equipment at those locations
            db.Execute($@"UPDATE s SET RegionId={PickRegion} FROM dbo.SvcSites s WHERE s.Company=@Company AND s.CustomerId=@id;
                UPDATE a SET RegionId=s.RegionId FROM dbo.SvcAssets a JOIN dbo.SvcSites s ON s.Company=a.Company AND s.Code=a.Code AND s.CustomerId=@id
                  WHERE a.Company=@Company AND a.Customer=@Name",new {Company,id,p.Name},tx);
            if(delivery.Lab && input.Id==0 && p.WhatsAppConsent) foreach(var number in sites.Select(x=>x.WhatsApp).Distinct())
                delivery.Enqueue(db,tx,Company,0,number,"Customer","Welcome",$"Welcome {p.Name}. Your customer reference is C-{id}. Register equipment to request service.",null);
            return OkData(new {id});
        });
    }
}
