using System.Data;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers;

// Regions, service items and installed equipment (db/047, 049). All business data is in the portal database; SAP is never written.
public sealed partial class FieldServiceController
{
    static readonly string[] Days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    static readonly string[] Frequencies = ["None", "Weekly", "Monthly", "Quarterly", "Half yearly", "Yearly"];

    // ---------------------------------------------------------------- regions
    public record AreaInput(string Country, string? State, string? District, string? City, string? PostalCode, int Priority = 100);
    public record RegionInput(int Id, int Version, string Code, string Name, string? BranchCode, string? AdminUser, string? BackupAdminUser,
        string? EscalationUser, string WorkStart, string WorkEnd, string WeeklyOff, bool Active, List<AreaInput> Areas);

    [HttpGet("regions")]
    public IActionResult Regions()
    {
        using var db = delivery.Connect();
        var p = new { Company };
        var regions = db.Query(@"SELECT Id id,Code code,Name name,BranchCode branchCode,AdminUser adminUser,BackupAdminUser backupAdminUser,EscalationUser escalationUser,
                CONVERT(varchar(5),WorkStart,108) workStart,CONVERT(varchar(5),WorkEnd,108) workEnd,WeeklyOff weeklyOff,Active active,Version version
            FROM dbo.SvcRegions WHERE Company=@Company ORDER BY Name", p);
        var areas = db.Query(@"SELECT RegionId regionId,Country country,State state,District district,City city,PostalCode postalCode,Priority priority
            FROM dbo.SvcRegionAreas WHERE Company=@Company AND Active=1 ORDER BY RegionId,Country,State,City,PostalCode", p);
        var technicians = db.Query(@"SELECT tr.RegionId regionId,t.Username username,t.DisplayName displayName FROM dbo.SvcTechnicianRegions tr
            JOIN dbo.SvcTechnicians t ON t.Company=tr.Company AND t.Username=tr.Username AND t.Active=1 WHERE tr.Company=@Company", p);
        var unrouted = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcSites WHERE Company=@Company AND Active=1 AND RegionId IS NULL", p);
        return OkData(new { regions, areas, technicians, unrouted });
    }

    [HttpPost("regions"), RequirePermission("Service.Masters")]
    public Task<IActionResult> SaveRegion(RegionInput input) => Write((db, tx) =>
    {
        var code = Field(input.Code, 20).ToUpperInvariant();
        Check(Regex.IsMatch(code, "^[A-Z0-9_-]{2,20}$"), "Region code: 2–20 letters, digits, - or _.");
        TimeSpan start = default, end = default;
        Check(TimeSpan.TryParseExact(input.WorkStart, "hh\\:mm", CultureInfo.InvariantCulture, out start) &&
              TimeSpan.TryParseExact(input.WorkEnd, "hh\\:mm", CultureInfo.InvariantCulture, out end) && end > start, "Working hours: the end must be after the start (HH:mm).");
        var off = (input.WeeklyOff ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Distinct().ToArray();
        Check(off.All(d => Days.Contains(d)) && off.Length < 7, "Weekly off days must be from Mon..Sun, and not every day.");
        Check(input.Areas is { Count: <= 500 } && input.Areas.All(a => a != null), "Up to 500 areas per region.");
        var areas = input.Areas.Select(a => new AreaInput(Field(a.Country, 100), NullIfEmpty(Field(a.State, 100, false)), NullIfEmpty(Field(a.District, 100, false)),
            NullIfEmpty(Field(a.City, 100, false)), NullIfEmpty(Field(a.PostalCode, 20, false)), a.Priority)).ToList();
        foreach (var a in areas)
        {
            Check(a.Priority is >= 1 and <= 1000, "Priority must be 1–1000.");
            Check((a.City == null || a.State != null) && (a.PostalCode == null || a.City != null || a.State != null), "An area needs a state before a city, and a state or city before a PIN code.");
        }
        Check(areas.Select(a => (a.Country + "|" + a.State + "|" + a.District + "|" + a.City + "|" + a.PostalCode).ToLowerInvariant()).Distinct().Count() == areas.Count, "The same area is listed twice.");
        // the people must exist as active portal users
        using var dir = delivery.Local != null ? portal.CreateConnection() : null;
        foreach (var user in new[] { input.AdminUser, input.BackupAdminUser, input.EscalationUser }.Where(x => !string.IsNullOrWhiteSpace(x)))
            Check((dir ?? db).ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.Users WHERE Username=@user AND IsActive=1", new { user = user!.Trim() }, dir == null ? tx : null) == 1, $"'{user}' is not an active portal user.");
        var p = new
        {
            Company, Me, input.Id, input.Version, Code = code, Name = Field(input.Name, 100), BranchCode = NullIfEmpty(Field(input.BranchCode, 20, false)),
            AdminUser = NullIfEmpty(Field(input.AdminUser, 128, false)), BackupAdminUser = NullIfEmpty(Field(input.BackupAdminUser, 128, false)),
            EscalationUser = NullIfEmpty(Field(input.EscalationUser, 128, false)), Start = start, End = end, WeeklyOff = string.Join(",", off), input.Active
        };
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcRegions WHERE Company=@Company AND Id<>@Id AND Code=@Code", p, tx) == 0, "That region code is already used.");
        int id = p.Id;
        if (id == 0)
        {
            id = db.QuerySingle<int>(@"INSERT dbo.SvcRegions(Company,Code,Name,BranchCode,AdminUser,BackupAdminUser,EscalationUser,WorkStart,WorkEnd,WeeklyOff,Active,CreatedBy)
                OUTPUT inserted.Id VALUES(@Company,@Code,@Name,@BranchCode,@AdminUser,@BackupAdminUser,@EscalationUser,@Start,@End,@WeeklyOff,@Active,@Me)", p, tx);
            Audit(db, tx, "Region", id, "Created", $"{code} {p.Name}");
        }
        else
        {
            Check(db.Execute(@"UPDATE dbo.SvcRegions SET Code=@Code,Name=@Name,BranchCode=@BranchCode,AdminUser=@AdminUser,BackupAdminUser=@BackupAdminUser,EscalationUser=@EscalationUser,
                WorkStart=@Start,WorkEnd=@End,WeeklyOff=@WeeklyOff,Active=@Active,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1
                WHERE Company=@Company AND Id=@Id AND Version=@Version", p, tx) == 1, "Region changed. Refresh before editing.");
            Audit(db, tx, "Region", id, p.Active ? "Updated" : "Deactivated", $"{code} {p.Name}");
        }
        // an area may belong to only one active region: report who holds it instead of a database error
        foreach (var a in areas)
        {
            var holder = db.QuerySingleOrDefault<string>(@"SELECT TOP(1) r.Name FROM dbo.SvcRegionAreas x JOIN dbo.SvcRegions r ON r.Id=x.RegionId
                WHERE x.Company=@Company AND x.Active=1 AND x.RegionId<>@id AND x.AreaKey=LOWER(CONCAT(@Country,'|',ISNULL(@State,''),'|',ISNULL(@District,''),'|',ISNULL(@City,''),'|',ISNULL(@PostalCode,'')))",
                new { Company, id, a.Country, a.State, a.District, a.City, a.PostalCode }, tx);
            Check(holder == null, $"{Describe(a)} is already assigned to region '{holder}'.");
        }
        db.Execute("UPDATE dbo.SvcRegionAreas SET Active=0 WHERE Company=@Company AND RegionId=@id AND Active=1", new { Company, id }, tx);
        db.Execute(@"INSERT dbo.SvcRegionAreas(Company,RegionId,Country,State,District,City,PostalCode,Priority,CreatedBy) VALUES(@Company,@id,@Country,@State,@District,@City,@PostalCode,@Priority,@Me)",
            areas.Select(a => new { Company, id, a.Country, a.State, a.District, a.City, a.PostalCode, a.Priority, Me }), tx);
        // re-route every location: places newly covered get a region, places no longer covered lose it (they reach the unassigned queue)
        var site = new { Company };
        db.Execute($"UPDATE s SET RegionId={PickRegion} FROM dbo.SvcSites s WHERE s.Company=@Company", site, tx);
        db.Execute(@"UPDATE a SET RegionId=s.RegionId FROM dbo.SvcAssets a JOIN dbo.SvcCustomers c ON c.Company=a.Company AND c.Name=a.Customer
            JOIN dbo.SvcSites s ON s.Company=a.Company AND s.CustomerId=c.Id AND s.Code=a.Code WHERE a.Company=@Company", site, tx);
        return OkData(new { id });
    });

    static string Describe(AreaInput a) => string.Join(", ", new[] { a.PostalCode, a.City, a.District, a.State, a.Country }.Where(x => !string.IsNullOrEmpty(x)));
    static string? NullIfEmpty(string? s) => string.IsNullOrWhiteSpace(s) ? null : s;

    /// <summary>Which region would take a place? Used by the form to show the routing before saving.</summary>
    [HttpGet("regions/resolve")]
    public IActionResult ResolveRegion([FromQuery] string? country, [FromQuery] string? state, [FromQuery] string? district, [FromQuery] string? city, [FromQuery] string? postalCode)
    {
        using var db = delivery.Connect();
        var row = db.QuerySingleOrDefault(@"SELECT r.Id id,r.Name name,r.AdminUser adminUser FROM dbo.SvcRegions r WHERE r.Company=@Company AND r.Id=
            (SELECT TOP(1) a.RegionId FROM dbo.SvcRegionAreas a JOIN dbo.SvcRegions rr ON rr.Id=a.RegionId AND rr.Active=1
              WHERE a.Company=@Company AND a.Active=1 AND a.Country=@country AND (a.State IS NULL OR a.State=@state) AND (a.District IS NULL OR a.District=@district)
                AND (a.City IS NULL OR a.City=@city) AND (a.PostalCode IS NULL OR a.PostalCode=@postalCode)
              ORDER BY CASE WHEN a.PostalCode IS NOT NULL THEN 16 ELSE 0 END+CASE WHEN a.City IS NOT NULL THEN 8 ELSE 0 END+CASE WHEN a.District IS NOT NULL THEN 4 ELSE 0 END
                +CASE WHEN a.State IS NOT NULL THEN 2 ELSE 0 END DESC,a.Priority,a.Id)", new { Company, country, state, district, city, postalCode });
        return OkData(row ?? new { id = (int?)null, name = (string?)null, adminUser = (string?)null });
    }

    // ---------------------------------------------------------------- service items
    public record ItemInput(int Id, int Version, string Name, string? SapItemCode, string? ItemGroup, string? Category, string? Brand, string? Manufacturer, string? Model,
        string? Description, string? Specifications, string? Capacity, string Uom, bool TracksSerial, bool TracksBatch, int WarrantyMonths, int AmcMonths, string PmFrequency,
        bool InstallRequired, bool Serviceable, bool IsSparePart, decimal? PurchaseCost, decimal? SellingPrice, decimal? ServiceCharge, string? HsnSac, decimal? TaxPercent,
        string? ChecklistTemplate, bool Active, List<int>? SpareItemIds = null, string? BranchCode = null, bool IsNonStockService = false);

    [HttpGet("items")]
    public IActionResult Items([FromQuery] string? q = null, [FromQuery] bool activeOnly = true, [FromQuery] bool? spare = null)
    {
        using var db = delivery.Connect();
        var like = string.IsNullOrWhiteSpace(q) ? null : "%" + q.Trim().Replace("[", "[[]").Replace("%", "[%]").Replace("_", "[_]") + "%";
        var rows = db.Query(@"SELECT TOP(100) i.Id id,i.ItemCode itemCode,i.SapItemCode sapItemCode,i.Name name,i.ItemGroup itemGroup,i.Category category,i.Brand brand,i.Manufacturer manufacturer,
                i.Model model,i.Description description,i.Specifications specifications,i.Capacity capacity,i.Uom uom,i.TracksSerial tracksSerial,i.TracksBatch tracksBatch,
                i.WarrantyMonths warrantyMonths,i.AmcMonths amcMonths,i.PmFrequency pmFrequency,i.InstallRequired installRequired,i.Serviceable serviceable,i.IsSparePart isSparePart,i.IsNonStockService isNonStockService,
                i.PurchaseCost purchaseCost,i.SellingPrice sellingPrice,i.ServiceCharge serviceCharge,i.HsnSac hsnSac,i.TaxPercent taxPercent,i.PhotoAttachmentId photoAttachmentId,
                i.ManualAttachmentId manualAttachmentId,i.InstallManualAttachmentId installManualAttachmentId,i.ChecklistTemplate checklistTemplate,i.Active active,i.Version version
            FROM dbo.SvcItems i WHERE i.Company=@Company AND (@activeOnly=0 OR i.Active=1) AND (@spare IS NULL OR i.IsSparePart=@spare)
              AND (@like IS NULL OR i.Name LIKE @like OR i.ItemCode LIKE @like OR i.SapItemCode LIKE @like OR i.Model LIKE @like OR i.Brand LIKE @like)
            ORDER BY i.Name", new { Company, like, activeOnly, spare });
        var spares = db.Query("SELECT ItemId itemId,SpareItemId spareItemId FROM dbo.SvcItemSpares WHERE Company=@Company", new { Company });
        return OkData(new { items = rows, spares });
    }

    [HttpPost("items"), RequirePermission("Service.Masters")]
    public Task<IActionResult> SaveItem(ItemInput i) => Write((db, tx) =>
    {
        Check(Frequencies.Contains(i.PmFrequency), "Choose a preventive maintenance frequency.");
        Check(!i.IsNonStockService || !i.IsSparePart && !i.TracksSerial && !i.TracksBatch,"Non-stock services cannot be spare parts or tracked stock.");
        Check(i.WarrantyMonths is >= 0 and <= 240 && i.AmcMonths is >= 0 and <= 240, "Warranty and AMC periods: 0–240 months.");
        Check(new[] { i.PurchaseCost, i.SellingPrice, i.ServiceCharge }.All(x => x == null || x >= 0), "Amounts cannot be negative.");
        Check(i.TaxPercent == null || i.TaxPercent is >= 0 and <= 100, "Tax must be between 0 and 100.");
        var hsn = Field(i.HsnSac, 12, false).ToUpperInvariant();
        Check(hsn == "" || Regex.IsMatch(hsn, "^[0-9]{4,12}$"), "HSN/SAC is 4–12 digits.");
        var sap = NullIfEmpty(Field(i.SapItemCode, 50, false));
        var p = new
        {
            Company, Me, i.Id, i.Version, Name = Field(i.Name, 160), SapItemCode = sap, ItemGroup = NullIfEmpty(Field(i.ItemGroup, 80, false)), Category = NullIfEmpty(Field(i.Category, 80, false)),
            Brand = NullIfEmpty(Field(i.Brand, 80, false)), Manufacturer = NullIfEmpty(Field(i.Manufacturer, 120, false)), Model = NullIfEmpty(Field(i.Model, 100, false)),
            Description = NullIfEmpty(Field(i.Description, 500, false)), Specifications = NullIfEmpty(Field(i.Specifications, 1500, false)), Capacity = NullIfEmpty(Field(i.Capacity, 60, false)),
            Uom = Field(i.Uom, 20), i.TracksSerial, i.TracksBatch, i.WarrantyMonths, i.AmcMonths, i.PmFrequency, i.InstallRequired, i.Serviceable, i.IsSparePart,
            i.IsNonStockService, i.PurchaseCost, i.SellingPrice, i.ServiceCharge, HsnSac = NullIfEmpty(hsn), i.TaxPercent, ChecklistTemplate = NullIfEmpty(Field(i.ChecklistTemplate, 2000, false)),
            i.Active, BranchCode = NullIfEmpty(Field(i.BranchCode, 20, false))
        };
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcItems WHERE Company=@Company AND Id<>@Id AND LOWER(Name)=LOWER(@Name) AND ISNULL(Model,'')=ISNULL(@Model,'')", p, tx) == 0,
            "An item with this name and model already exists.");
        Check(sap == null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcItems WHERE Company=@Company AND Id<>@Id AND SapItemCode=@SapItemCode", p, tx) == 0,
            "This SAP item is already set up for service.");
        int id = p.Id;
        if (id == 0)
        {
            var code = NextCode(db, tx, "SvcItems", "ItemCode", "IT-");
            id = db.QuerySingle<int>(@"INSERT dbo.SvcItems(Company,ItemCode,SapItemCode,Name,ItemGroup,Category,Brand,Manufacturer,Model,Description,Specifications,Capacity,Uom,TracksSerial,TracksBatch,
                    WarrantyMonths,AmcMonths,PmFrequency,InstallRequired,Serviceable,IsSparePart,IsNonStockService,PurchaseCost,SellingPrice,ServiceCharge,HsnSac,TaxPercent,ChecklistTemplate,BranchCode,Active,CreatedBy)
                OUTPUT inserted.Id VALUES(@Company,@code,@SapItemCode,@Name,@ItemGroup,@Category,@Brand,@Manufacturer,@Model,@Description,@Specifications,@Capacity,@Uom,@TracksSerial,@TracksBatch,
                    @WarrantyMonths,@AmcMonths,@PmFrequency,@InstallRequired,@Serviceable,@IsSparePart,@IsNonStockService,@PurchaseCost,@SellingPrice,@ServiceCharge,@HsnSac,@TaxPercent,@ChecklistTemplate,@BranchCode,@Active,@Me)",
                new { p.Company, code, p.SapItemCode, p.Name, p.ItemGroup, p.Category, p.Brand, p.Manufacturer, p.Model, p.Description, p.Specifications, p.Capacity, p.Uom, p.TracksSerial, p.TracksBatch,
                    p.WarrantyMonths, p.AmcMonths, p.PmFrequency, p.InstallRequired, p.Serviceable, p.IsSparePart, p.IsNonStockService, p.PurchaseCost, p.SellingPrice, p.ServiceCharge, p.HsnSac, p.TaxPercent,
                    p.ChecklistTemplate, p.BranchCode, p.Active, Me }, tx);
            Audit(db, tx, "Item", id, "Created", $"{code} {p.Name}");
        }
        else
        {
            Check(db.Execute(@"UPDATE dbo.SvcItems SET SapItemCode=@SapItemCode,Name=@Name,ItemGroup=@ItemGroup,Category=@Category,Brand=@Brand,Manufacturer=@Manufacturer,Model=@Model,
                    Description=@Description,Specifications=@Specifications,Capacity=@Capacity,Uom=@Uom,TracksSerial=@TracksSerial,TracksBatch=@TracksBatch,WarrantyMonths=@WarrantyMonths,
                    AmcMonths=@AmcMonths,PmFrequency=@PmFrequency,InstallRequired=@InstallRequired,Serviceable=@Serviceable,IsSparePart=@IsSparePart,IsNonStockService=@IsNonStockService,PurchaseCost=@PurchaseCost,
                    SellingPrice=@SellingPrice,ServiceCharge=@ServiceCharge,HsnSac=@HsnSac,TaxPercent=@TaxPercent,ChecklistTemplate=@ChecklistTemplate,BranchCode=@BranchCode,Active=@Active,
                    UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Id=@Id AND Version=@Version", p, tx) == 1, "Item changed. Refresh before editing.");
            Audit(db, tx, "Item", id, p.Active ? "Updated" : "Deactivated", p.Name);
        }
        var spares = (i.SpareItemIds ?? new()).Distinct().Where(x => x != id).ToList();
        Check(spares.Count <= 200 && db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcItems WHERE Company=@Company AND Id IN @spares", new { Company, spares }, tx) == spares.Count, "Choose spare parts from the item list.");
        db.Execute("DELETE FROM dbo.SvcItemSpares WHERE Company=@Company AND ItemId=@id", new { Company, id }, tx);
        if (spares.Count > 0) db.Execute("INSERT dbo.SvcItemSpares(Company,ItemId,SpareItemId) VALUES(@Company,@id,@s)", spares.Select(s => new { Company, id, s }), tx);
        return OkData(new { id });
    });

    // ---------------------------------------------------------------- equipment
    public record EquipmentInput(int CustomerId, string SiteCode, int ItemId, string Serial, string? SubLocation, string? InvoiceRef, string? SalesOrderRef,
        DateTime? ManufactureDate, DateTime? PurchaseDate, DateTime? InstallDate, DateTime? CommissionDate, DateTime? WarrantyStart, DateTime? WarrantyEnd,
        string? InstalledBy, double? Latitude, double? Longitude, string? Condition);

    [HttpPost("equipment"), RequirePermission("Service.Create")]
    public Task<IActionResult> RegisterEquipment(EquipmentInput e) => Write((db, tx) =>
    {
        var created=RegisterOne(db,tx,e);
        return OkData(new {id=created.Id,code=created.Code});
    });

    [HttpPost("equipment/batch"), RequirePermission("Service.Create")]
    public Task<IActionResult> RegisterBatch(List<EquipmentInput> items) => Write((db,tx) =>
    {
        Check(items.Count is >0 and <=50 && items.All(x=>x!=null),"Choose between 1 and 50 machines.");
        Check(items.All(x=>x.CustomerId==items[0].CustomerId && x.SiteCode==items[0].SiteCode),"Choose a single customer location.");
        Check(items.Select(x=>Field(x.Serial,80)).Distinct(StringComparer.OrdinalIgnoreCase).Count()==items.Count,"Each serial number must be unique.");
        var records=items.Select(x=>RegisterOne(db,tx,x)).Select(x=>new{id=x.Id,code=x.Code}).ToList();
        return OkData(new {records});
    });

    private (int Id,string Code) RegisterOne(IDbConnection db, IDbTransaction tx, EquipmentInput e)
    {
        var serial = Field(e.Serial, 80).ToUpperInvariant();
        var site = db.QuerySingleOrDefault(@"SELECT c.Name customer,s.Site site,s.Code code,s.Address address,s.WhatsApp mobile,s.RegionId regionId,s.Latitude lat,s.Longitude lng
            FROM dbo.SvcCustomers c JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.Id
            WHERE c.Company=@Company AND c.Id=@CustomerId AND c.Active=1 AND s.Code=@SiteCode AND s.Active=1", new { Company, e.CustomerId, SiteCode = e.SiteCode?.Trim().ToUpperInvariant() }, tx);
        Check(site != null, "Select an active customer and one of its locations.");
        var item = db.QuerySingleOrDefault(@"SELECT Id id,Name name,Model model,Brand brand,ItemGroup itemGroup,Category category,Capacity capacity,Description description,WarrantyMonths warrantyMonths,
                AmcMonths amcMonths,Serviceable serviceable,TracksSerial tracksSerial FROM dbo.SvcItems WHERE Company=@Company AND Id=@ItemId AND Active=1", new { Company, e.ItemId }, tx);
        Check(item != null, "Select an active service item.");
        Check((bool)item!.serviceable, "This item is not marked serviceable.");
        Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcAssets WHERE Company=@Company AND Serial=@serial", new { Company, serial }, tx) == 0, "This serial number is already registered.");
        var condition = string.IsNullOrWhiteSpace(e.Condition) ? "Good" : e.Condition;
        Check(condition is "New" or "Good" or "Fair" or "Poor" or "Faulty", "Check the equipment condition.");
        Check((e.Latitude == null) == (e.Longitude == null) && (e.Latitude is null or >= -90 and <= 90) && (e.Longitude is null or >= -180 and <= 180), "Give both latitude and longitude, within range.");
        DateTime? Day(DateTime? d) { if (d != null) Check(d.Value.Year is >= 1990 and < 2200, "Check the dates."); return d?.Date; }
        var install = Day(e.InstallDate); var manufacture = Day(e.ManufactureDate); var purchase = Day(e.PurchaseDate); var commission = Day(e.CommissionDate);
        var wStart = Day(e.WarrantyStart) ?? install; DateTime? wEnd = Day(e.WarrantyEnd);
        int months = (int)item.warrantyMonths;
        if (wEnd == null && wStart != null && months > 0) wEnd = wStart.Value.AddMonths(months).AddDays(-1);   // the item's standard warranty
        Check(wStart == null || wEnd == null || wEnd >= wStart, "Warranty end cannot be before its start.");
        Check(install == null || manufacture == null || install >= manufacture, "Installation cannot be before manufacture.");
        // the older asset table needs a coverage window; with no warranty the equipment is registered as "None" and gets no automatic visits
        var coverage = wStart != null && wEnd != null ? "Warranty" : "None";
        var starts = (coverage == "Warranty" ? wStart : install ?? DateTime.UtcNow.Date)!.Value;
        var ends = coverage == "Warranty" ? wEnd!.Value : starts;
        var code = NextCode(db, tx, "SvcAssets", "EquipmentCode", "EQ-");
        var qr = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
        var order = Field(e.SalesOrderRef, 60, false);
        if (order == "") order = Field(e.InvoiceRef, 60, false);
        if (order == "") order = "NA";
        var id = db.QuerySingle<int>(@"INSERT dbo.SvcAssets(Company,Customer,Mobile,OrderNo,Site,Code,Address,SubLocation,Serial,Item,Model,ItemGroup,AssetType,Capacity,Description,Coverage,Starts,Ends,CreatedBy,
                EquipmentCode,ItemId,Brand,ManufactureDate,PurchaseDate,InstallDate,CommissionDate,InvoiceRef,WarrantyStart,WarrantyEnd,InstalledBy,Latitude,Longitude,Condition,QrToken,RegionId)
            OUTPUT inserted.Id VALUES(@Company,@customer,@mobile,@order,@site,@code,@address,@SubLocation,@serial,@itemName,ISNULL(@model,@itemName),@itemGroup,@category,@capacity,@description,@coverage,@starts,@ends,@Me,
                @eq,@ItemId,@brand,@manufacture,@purchase,@install,@commission,NULLIF(@InvoiceRef,''),@wStart,@wEnd,NULLIF(@InstalledBy,''),@Latitude,@Longitude,@condition,@qr,@regionId)",
            new
            {
                Company, Me, customer = (string)site!.customer, mobile = (string)site.mobile, order, site = (string)site.site, code = (string)site.code, address = (string)site.address,
                SubLocation = Field(e.SubLocation, 120, false), serial, itemName = (string)item.name, model = (string?)item.model, itemGroup = (string?)item.itemGroup, category = (string?)item.category,
                capacity = (string?)item.capacity, description = (string?)item.description, coverage, starts, ends, eq = code, e.ItemId, brand = (string?)item.brand, manufacture, purchase, install, commission,
                InvoiceRef = Field(e.InvoiceRef, 60, false), wStart, wEnd, InstalledBy = Field(e.InstalledBy, 128, false), Latitude = e.Latitude ?? (double?)site.lat, Longitude = e.Longitude ?? (double?)site.lng,
                condition, qr, regionId = (int?)site.regionId
            }, tx);
        Audit(db, tx, "Asset", id, "Registered", $"{code} {item.name} serial {serial}");
        return (id, code);
    }

    [HttpGet("equipment/{id:int}")]
    public async Task<IActionResult> EquipmentDetail(int id)
    {
        var rights = await RightsAsync();
        using var db = delivery.Connect();
        if (!Reachable(db, rights, "Equipment", id.ToString(), false, out var denied)) return denied!.StartsWith("You do not") ? StatusCode(403, ApiFail(denied)) : Error(denied!);
        var p = new { Company, id };
        var asset = db.QuerySingle(@"SELECT a.Id id,a.EquipmentCode equipmentCode,a.Customer customer,a.Site site,a.Code siteCode,a.SubLocation subLocation,a.Serial serial,a.Item item,a.Model model,a.Brand brand,
                a.ItemId itemId,a.InstallDate installDate,a.CommissionDate commissionDate,a.PurchaseDate purchaseDate,a.ManufactureDate manufactureDate,a.InvoiceRef invoiceRef,a.OrderNo orderNo,
                a.WarrantyStart warrantyStart,a.WarrantyEnd warrantyEnd,a.AmcStart amcStart,a.AmcEnd amcEnd,a.InstalledBy installedBy,a.Latitude latitude,a.Longitude longitude,a.Condition condition,
                a.Status status,a.RegionId regionId,r.Name regionName,CASE WHEN @all=1 THEN a.QrToken END qrToken,a.Version version
            FROM dbo.SvcAssets a LEFT JOIN dbo.SvcRegions r ON r.Id=a.RegionId WHERE a.Company=@Company AND a.Id=@id", new { Company, id, all = rights.All });
        var history = db.Query("SELECT TOP(100) Action action,ChangedBy changedBy,ChangedAt changedAt,Detail detail FROM dbo.SvcAudit WHERE Company=@Company AND EntityType='Asset' AND EntityId=CAST(@id AS nvarchar(60)) ORDER BY Id DESC", p);
        var tickets = db.Query(@"SELECT v.Id id,v.Number number,v.Kind kind,v.State state,v.VisitDate visitDate FROM dbo.SvcLines l JOIN dbo.SvcVisits v ON v.Company=l.Company AND v.Id=l.VisitId
            WHERE l.Company=@Company AND l.AssetId=@id AND (@all=1 OR v.Technician=@Me) ORDER BY v.VisitDate DESC", new { Company, id, Me, all = rights.All });
        return OkData(new { asset, history, tickets });
    }

    public record EquipmentChange(int Version, string Action, string? Reason, int? NewSiteCode = null, string? SiteCode = null, string? Condition = null,
        DateTime? WarrantyStart = null, DateTime? WarrantyEnd = null, double? Latitude = null, double? Longitude = null);

    /// <summary>Lifecycle changes with a recorded reason: Update (condition, warranty, GPS), Transfer (to another location of the same customer), Decommission.</summary>
    [HttpPost("equipment/{id:int}/change"), RequirePermission("Service.Create")]
    public Task<IActionResult> ChangeEquipment(int id, EquipmentChange c) => Write((db, tx) =>
    {
        var a = db.QuerySingleOrDefault<Asset>("SELECT * FROM dbo.SvcAssets WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
        Check(a != null && a.Status != "Decommissioned", "Equipment not found or already decommissioned.");
        var version = db.ExecuteScalar<int>("SELECT Version FROM dbo.SvcAssets WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
        Check(version == c.Version, "Equipment changed. Refresh before editing.");
        var reason = Field(c.Reason, 300, c.Action != "Update");
        var p = new { Company, Me, id, reason };
        switch (c.Action)
        {
            case "Update":
                Check(c.Condition is null or "New" or "Good" or "Fair" or "Poor" or "Faulty", "Check the equipment condition.");
                Check((c.Latitude == null) == (c.Longitude == null), "Give both latitude and longitude.");
                Check(c.WarrantyStart == null || c.WarrantyEnd == null || c.WarrantyEnd >= c.WarrantyStart, "Warranty end cannot be before its start.");
                db.Execute(@"UPDATE dbo.SvcAssets SET Condition=ISNULL(@Condition,Condition),WarrantyStart=ISNULL(@ws,WarrantyStart),WarrantyEnd=ISNULL(@we,WarrantyEnd),
                    Latitude=ISNULL(@Latitude,Latitude),Longitude=ISNULL(@Longitude,Longitude),UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Id=@id",
                    new { Company, Me, id, c.Condition, ws = c.WarrantyStart?.Date, we = c.WarrantyEnd?.Date, c.Latitude, c.Longitude }, tx);
                Audit(db, tx, "Asset", id, "Updated", reason == "" ? null : reason);
                break;
            case "Transfer":
                var target = db.QuerySingleOrDefault(@"SELECT s.Site site,s.Code code,s.Address address,s.WhatsApp mobile,s.RegionId regionId FROM dbo.SvcCustomers c
                    JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.Id WHERE c.Company=@Company AND c.Name=@customer AND s.Code=@code AND s.Active=1",
                    new { Company, customer = a!.Customer, code = (c.SiteCode ?? "").Trim().ToUpperInvariant() }, tx);
                Check(target != null && (string)target.code != a.Code, "Choose a different location of the same customer.");
                Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcLines l JOIN dbo.SvcVisits v ON v.Company=l.Company AND v.Id=l.VisitId
                    WHERE l.Company=@Company AND l.AssetId=@id AND v.State<>'Closed'", p, tx) == 0, "Close or reschedule this equipment's open visits before transferring it.");
                db.Execute(@"UPDATE dbo.SvcAssets SET Site=@site,Code=@code,Address=@address,Mobile=@mobile,RegionId=@regionId,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Id=@id",
                    new { Company, Me, id, site = (string)target!.site, code = (string)target.code, address = (string)target.address, mobile = (string)target.mobile, regionId = (int?)target.regionId }, tx);
                Audit(db, tx, "Asset", id, "Transferred", $"{a.Site} → {target.site}: {reason}");
                break;
            case "Decommission":
                Check(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcLines l JOIN dbo.SvcVisits v ON v.Company=l.Company AND v.Id=l.VisitId
                    WHERE l.Company=@Company AND l.AssetId=@id AND v.State<>'Closed'", p, tx) == 0, "Close or cancel this equipment's open visits first.");
                db.Execute("UPDATE dbo.SvcAssets SET Status='Decommissioned',Active=0,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Id=@id", p, tx);
                Audit(db, tx, "Asset", id, "Decommissioned", reason);
                break;
            default: throw new Rule("Unknown action.");
        }
        return OkData(new { id });
    });

    /// <summary>QR scan. The token is unguessable (128 random bits) but is still only a pointer: the caller must be signed in and allowed to see that equipment.</summary>
    [HttpGet("equipment/by-qr/{token}")]
    public async Task<IActionResult> EquipmentByQr(string token)
    {
        if (!Regex.IsMatch(token ?? "", "^[0-9a-f]{32}$")) return NotFound();
        using var db = delivery.Connect();
        var id = db.QuerySingleOrDefault<int?>("SELECT Id FROM dbo.SvcAssets WHERE Company=@Company AND QrToken=@token", new { Company, token });
        if (id == null) return NotFound();
        return await EquipmentDetail(id.Value);
    }
}
