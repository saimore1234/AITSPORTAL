using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.AspNetCore.TestHost;
using Dapper;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using SkiaSharp;
using Xunit;
using SAPB1.Api.Tests;

// Regions and routing, service items, equipment and protected attachments (migrations 046-049) through the real API,
// over made-up portal tables. No messages are sent and nothing touches SAP.
[Collection("WhatsApp demo only")]
public class ServiceMastersTests
{
    static async Task BeforePhoto(HttpClient tech,int id)
    {
        var lines=(await Data(await tech.GetAsync($"/api/service/{id}"))).GetProperty("lines").EnumerateArray().ToArray();
        foreach(var line in lines)
        {
            using var form=Upload("Ticket",id.ToString(),"BeforeService","before.jpg",Image("jpeg"));
            form.Add(new StringContent(line.GetProperty("id").GetInt32().ToString()),"equipmentId");
            await Data(await tech.PostAsync("/api/service/attachments",form));
        }
    }

    static object Site(string code, string city, string state, string postal, string phone) => new
    {
        site = "Site " + code, code, contact = "Contact " + code, address = "Road " + code, phone, whatsApp = phone, email = (string?)null,
        city, region = state, country = "India", postalCode = postal
    };

    static async Task<JsonElement> Data(HttpResponseMessage r)
    {
        var text = await r.Content.ReadAsStringAsync();
        Assert.True(r.IsSuccessStatusCode, text);
        return JsonDocument.Parse(text).RootElement.GetProperty("data");
    }

    static object Customer(string name, params object[] sites) => new
    {
        id = 0, version = 0, name, category = "Company", billingAddress = "Bill", gstin = "", pan = "", terms = "", active = true, sites, whatsAppConsent = false
    };

    static object Region(string code, string name, int id, int version, params object[] areas) => new
    {
        id, version, code, name, branchCode = (string?)null, adminUser = "administrator-user", backupAdminUser = (string?)null, escalationUser = (string?)null,
        workStart = "09:00", workEnd = "18:00", weeklyOff = "Sun", active = true, areas
    };
    static object Area(string? state, string? city, string? postal) => new { country = "India", state, district = (string?)null, city, postalCode = postal, priority = 100 };

    static async Task<int?> SiteRegion(HttpClient c, string code)
    {
        var d = await Data(await c.GetAsync("/api/service"));
        foreach (var s in d.GetProperty("sites").EnumerateArray())
            if (s.GetProperty("code").GetString() == code)
                return s.GetProperty("regionId").ValueKind == JsonValueKind.Null ? null : s.GetProperty("regionId").GetInt32();
        throw new Xunit.Sdk.XunitException("site not found " + code);
    }

    [Fact]
    public async Task SitesAreRoutedToTheMostSpecificRegionAndAnAreaHasOneOwner()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var admin = world.Client();
        var state = (await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("MHW", "Maharashtra", 0, 0, Area("Maharashtra", null, null))))).GetProperty("id").GetInt32();
        var pune = (await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("PUNE", "Pune", 0, 0, Area("Maharashtra", "Pune", null))))).GetProperty("id").GetInt32();

        await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Routing Co",
            Site("PUN", "Pune", "Maharashtra", "411001", "+919800000001"), Site("NAG", "Nagpur", "Maharashtra", "440001", "+919800000002"), Site("DEL", "Delhi", "Delhi", "110001", "+919800000003"))));
        Assert.Equal(pune, await SiteRegion(admin, "PUN"));        // city beats state
        Assert.Equal(state, await SiteRegion(admin, "NAG"));       // only the state covers Nagpur
        Assert.Null(await SiteRegion(admin, "DEL"));               // not covered: goes to the unassigned queue

        // a PIN code area is more specific than the city
        var pin = (await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("P411", "Pune 411001", 0, 0, Area("Maharashtra", "Pune", "411001"))))).GetProperty("id").GetInt32();
        Assert.Equal(pin, await SiteRegion(admin, "PUN"));

        // the same area cannot belong to two active regions
        var dup = await admin.PostAsJsonAsync("/api/service/regions", Region("OTHER", "Other", 0, 0, Area("Maharashtra", "Pune", null)));
        Assert.Equal(HttpStatusCode.BadRequest, dup.StatusCode);
        Assert.Contains("already assigned", await dup.Content.ReadAsStringAsync());

        // resolve endpoint shows the routing before saving
        var r = await Data(await admin.GetAsync("/api/service/regions/resolve?country=India&state=Maharashtra&city=Pune&postalCode=411001"));
        Assert.Equal(pin, r.GetProperty("id").GetInt32());
        var none = await Data(await admin.GetAsync("/api/service/regions/resolve?country=India&state=Goa"));
        Assert.Equal(JsonValueKind.Null, none.GetProperty("id").ValueKind);

        // the service coordinator may not change region masters
        using var desk = world.Client("ServiceCoordinator");
        Assert.Equal(HttpStatusCode.Forbidden, (await desk.PostAsJsonAsync("/api/service/regions", Region("X1", "X", 0, 0, Area("Kerala", null, null)))).StatusCode);
        Assert.True(world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcAudit WHERE EntityType='Region' AND Action='Created'") >= 3);
    }

    [Fact]
    public async Task ItemsAndEquipmentKeepTheirRulesAndAudit()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var admin = world.Client();
        var cust = await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Equip Co", Site("MAIN", "Pune", "Maharashtra", "411001", "+919800000011"))));
        var customerId = cust.GetProperty("id").GetInt32();
        Assert.Equal("C-000001", world.ScalarPortal<string>("SELECT CustomerCode FROM dbo.SvcCustomers WHERE Id=" + customerId));
        Assert.Equal(0, world.ScalarPortal<int>("SELECT CAST(WhatsAppConsent AS int) FROM dbo.SvcCustomers WHERE Id=" + customerId));   // consent is never assumed

        object Item(string name, bool serviceable = true) => new
        {
            id = 0, version = 0, name, sapItemCode = (string?)null, itemGroup = "RO", category = "Purifier", brand = "Aqua", manufacturer = "Aqua Ltd", model = "M1", description = "d",
            specifications = "s", capacity = "12 L", uom = "Nos", tracksSerial = true, tracksBatch = false, warrantyMonths = 12, amcMonths = 12, pmFrequency = "Quarterly",
            installRequired = true, serviceable, isSparePart = false, purchaseCost = 100m, sellingPrice = 150m, serviceCharge = 20m, hsnSac = "8421", taxPercent = 18m,
            checklistTemplate = "Check filter\nCheck pump", active = true
        };
        var itemId = (await Data(await admin.PostAsJsonAsync("/api/service/items", Item("RO Pure")))).GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/items", Item("ro pure"))).StatusCode);   // same name and model

        object Equip(string serial, int item) => new
        {
            customerId, siteCode = "MAIN", itemId = item, serial, subLocation = "Kitchen", invoiceRef = "INV-1", salesOrderRef = (string?)null,
            manufactureDate = "2026-01-01", purchaseDate = "2026-02-01", installDate = "2026-03-15", commissionDate = (string?)null, warrantyStart = (string?)null, warrantyEnd = (string?)null,
            installedBy = "tech", latitude = (double?)null, longitude = (double?)null, condition = "New"
        };
        var eq = await Data(await admin.PostAsJsonAsync("/api/service/equipment", Equip("sn-1001", itemId)));
        const string batch = "/api/service/equipment/batch";
        Assert.Equal(HttpStatusCode.BadRequest,(await admin.PostAsJsonAsync(batch,new[]{Equip("batch1",itemId),Equip("SN-1001",itemId)})).StatusCode);
        var saved=await Data(await admin.PostAsJsonAsync(batch,new[]{Equip("batch1",itemId),Equip("batch2",itemId)}));
        Assert.Equal(2,saved.GetProperty("records").GetArrayLength());
        var equipmentId = eq.GetProperty("id").GetInt32();
        Assert.Matches("^EQ-[0-9]{6}$", eq.GetProperty("code").GetString()!);
        // the item's standard 12-month warranty counts from installation: 15 Mar 2026 .. 14 Mar 2027
        Assert.Equal("2027-03-14", world.ScalarPortal<DateTime>("SELECT WarrantyEnd FROM dbo.SvcAssets WHERE Id=" + equipmentId).ToString("yyyy-MM-dd"));
        Assert.Equal(32, world.ScalarPortal<string>("SELECT QrToken FROM dbo.SvcAssets WHERE Id=" + equipmentId).Length);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/equipment", Equip("SN-1001", itemId))).StatusCode);   // serial is case-insensitive unique
        var notServiceable = (await Data(await admin.PostAsJsonAsync("/api/service/items", Item("Plain box", false)))).GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/equipment", Equip("SN-2", notServiceable))).StatusCode);

        // QR scan returns the same record, only to a signed-in person who may see it
        var token = world.ScalarPortal<string>("SELECT QrToken FROM dbo.SvcAssets WHERE Id=" + equipmentId);
        Assert.Equal(equipmentId, (await Data(await admin.GetAsync("/api/service/equipment/by-qr/" + token))).GetProperty("asset").GetProperty("id").GetInt32());
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync("/api/service/equipment/by-qr/" + new string('0', 32))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync("/api/service/equipment/by-qr/not-a-token")).StatusCode);
        using var tech = world.Client("ServiceTechnician");
        Assert.Equal(HttpStatusCode.Forbidden, (await tech.GetAsync("/api/service/equipment/" + equipmentId)).StatusCode);     // not on any of their calls
        using var anonymous = world.Client(null);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/service/equipment/by-qr/" + token)).StatusCode);

        // desk staff register equipment but do not own the item master; technicians do neither
        using var desk = world.Client("ServiceCoordinator");
        Assert.Equal(HttpStatusCode.Forbidden, (await desk.PostAsJsonAsync("/api/service/items", Item("Desk item"))).StatusCode);
        Assert.True((await desk.PostAsJsonAsync("/api/service/equipment", Equip("SN-3", itemId))).IsSuccessStatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await tech.PostAsJsonAsync("/api/service/equipment", Equip("SN-4", itemId))).StatusCode);

        // decommissioning keeps the row and its history
        var change = await admin.PostAsJsonAsync($"/api/service/equipment/{equipmentId}/change", new { version = 1, action = "Decommission", reason = "Scrapped" });
        await Data(change);
        Assert.Equal("Decommissioned", world.ScalarPortal<string>("SELECT Status FROM dbo.SvcAssets WHERE Id=" + equipmentId));
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcAudit WHERE EntityType='Asset' AND Action='Decommissioned' AND EntityId='" + equipmentId + "'"));
    }

    [Fact]
    public async Task ATicketIsRoutedToItsRegionAdministratorAndAssignedOnlyToACoveringTechnician()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var admin = world.Client();
        var pune = (await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("PUNE", "Pune", 0, 0, Area("Maharashtra", "Pune", null))))).GetProperty("id").GetInt32();
        var cust = await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Ticket Co",
            Site("PUN", "Pune", "Maharashtra", "411001", "+919800000021"), Site("DEL", "Delhi", "Delhi", "110001", "+919800000022"))));
        var customerId = cust.GetProperty("id").GetInt32();
        var itemId = (await Data(await admin.PostAsJsonAsync("/api/service/items", new
        {
            id = 0, version = 0, name = "Boiler", sapItemCode = (string?)null, itemGroup = "G", category = "Boiler", brand = "B", manufacturer = "B", model = "B1", description = "d", specifications = "s",
            capacity = "1", uom = "Nos", tracksSerial = true, tracksBatch = false, warrantyMonths = 12, amcMonths = 12, pmFrequency = "Quarterly", installRequired = false, serviceable = true,
            isSparePart = false, purchaseCost = 1m, sellingPrice = 2m, serviceCharge = 1m, hsnSac = "8421", taxPercent = 18m, checklistTemplate = "", active = true
        }))).GetProperty("id").GetInt32();
        async Task<int> Machine(string site, string serial) => (await Data(await admin.PostAsJsonAsync("/api/service/equipment", new
        {
            customerId, siteCode = site, itemId, serial, subLocation = "", invoiceRef = "", salesOrderRef = (string?)null, manufactureDate = (string?)null, purchaseDate = (string?)null,
            installDate = "2026-03-15", commissionDate = (string?)null, warrantyStart = (string?)null, warrantyEnd = (string?)null, installedBy = "", latitude = (double?)null, longitude = (double?)null, condition = "New"
        }))).GetProperty("id").GetInt32();
        var punMachine = await Machine("PUN", "P-1");
        var delMachine = await Machine("DEL", "D-1");
        object Ticket(string site, int machine, string priority = "High", string text = "Pump is leaking badly") => new
        {
            customerId, siteCode = site, equipmentIds = new[] { machine }, category = "Boiler", subcategory = (string?)null, priority, description = text, preferredDate = (string?)null, contactName = "Ravi", contactPhone = (string?)null
        };

        // the region's own administrator receives it
        var made = await Data(await admin.PostAsJsonAsync("/api/service/tickets", Ticket("PUN", punMachine)));
        var id = made.GetProperty("id").GetInt32();
        Assert.Equal(pune, made.GetProperty("regionId").GetInt32());
        Assert.Equal("administrator-user", made.GetProperty("owner").GetString());
        Assert.Equal(1, (await Data(await admin.GetAsync("/api/service/tickets?queue=incoming"))).GetArrayLength());
        // a duplicate open ticket for the same machine is refused; a location no region covers goes to the central queue
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/tickets", Ticket("PUN", punMachine))).StatusCode);
        var central = await Data(await admin.PostAsJsonAsync("/api/service/tickets", Ticket("DEL", delMachine, "Low")));
        Assert.Equal(JsonValueKind.Null, central.GetProperty("regionId").ValueKind);
        Assert.Equal(1, (await Data(await admin.GetAsync("/api/service/tickets?queue=unassigned"))).GetArrayLength());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/tickets", Ticket("PUN", punMachine, "Urgent"))).StatusCode);
        // the technician screen cannot create tickets
        using var tech = world.Client("ServiceTechnician");
        Assert.Equal(HttpStatusCode.Forbidden, (await tech.PostAsJsonAsync("/api/service/tickets", Ticket("PUN", punMachine))).StatusCode);

        // no technician covers Pune yet → assignment is refused once any technician is configured
        await Data(await admin.PostAsJsonAsync("/api/service/technicians", new { username = "operator-user", displayName = "Operator", mobile = "+919811111111", whatsApp = (string?)null,
            available = true, maxVisitsPerDay = 5, active = true, regionIds = new int[0], skills = new[] { "Boiler" } }));
        var visit = await Data(await admin.GetAsync("/api/service"));
        var version = visit.GetProperty("calls").EnumerateArray().First(v => v.GetProperty("id").GetInt32() == id).GetProperty("version").GetInt32();
        var refused = await admin.PostAsJsonAsync($"/api/service/{id}/action", new { action = "Assign", version, technician = "operator-user", mobile = "+919811111111" });
        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Contains("does not cover", await refused.Content.ReadAsStringAsync());
        await Data(await admin.PostAsJsonAsync("/api/service/technicians", new { username = "operator-user", displayName = "Operator", mobile = "+919811111111", whatsApp = (string?)null,
            available = true, maxVisitsPerDay = 5, active = true, regionIds = new[] { pune }, skills = new[] { "Boiler" } }));
        var options = await Data(await admin.GetAsync($"/api/service/tickets/{id}/options"));
        Assert.Equal("operator-user", options.GetProperty("recommended").GetString());
        Assert.True(options.GetProperty("technicians")[0].GetProperty("skillMatch").GetBoolean());
        await Data(await admin.PostAsJsonAsync($"/api/service/{id}/action", new { action = "Assign", version, technician = "operator-user", mobile = "+919811111111" }));
        Assert.Equal("Assigned", world.ScalarPortal<string>("SELECT State FROM dbo.SvcVisits WHERE Id=" + id));
        Assert.Equal(0, (await Data(await admin.GetAsync("/api/service/tickets?queue=incoming"))).GetArrayLength());
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcHistory WHERE VisitId=" + id + " AND Event='Routed'"));
    }

    static HttpRequestMessage Req(HttpMethod m, string url, string? token, HttpContent? body = null)
    {
        var r = new HttpRequestMessage(m, url) { Content = body };
        if (token != null) r.Headers.Add("X-Customer-Session", token);
        return r;
    }

    [Fact]
    public async Task EndToEnd_CustomerOtpTicketRegionalAdminTechnicianInspectionAndClosure_WithIsolation()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var admin = world.Client();
        world.ExecutePortal("IF NOT EXISTS(SELECT 1 FROM dbo.Users WHERE Username='servicecoordinator-user') INSERT dbo.Users VALUES ('servicecoordinator-user','Mumbai administrator',1); IF NOT EXISTS(SELECT 1 FROM dbo.Users WHERE Username='operator-user') INSERT dbo.Users VALUES ('operator-user','Field operator',1)");
        var pune = (await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("PUNE", "Pune", 0, 0, Area("Maharashtra", "Pune", null))))).GetProperty("id").GetInt32();
        var mumbaiBody = new { id = 0, version = 0, code = "MUM", name = "Mumbai", branchCode = (string?)null, adminUser = "servicecoordinator-user", backupAdminUser = (string?)null, escalationUser = (string?)null,
            workStart = "09:00", workEnd = "18:00", weeklyOff = "Sun", active = true, areas = new[] { Area("Maharashtra", "Mumbai", null) } };
        await Data(await admin.PostAsJsonAsync("/api/service/regions", mumbaiBody));
        var a = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Alpha Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000031"))))).GetProperty("id").GetInt32();
        var b = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Beta Foods", Site("MUM", "Mumbai", "Maharashtra", "400001", "+919800000032"))))).GetProperty("id").GetInt32();
        var itemId = (await Data(await admin.PostAsJsonAsync("/api/service/items", new
        {
            id = 0, version = 0, name = "Chiller", sapItemCode = (string?)null, itemGroup = "G", category = "Chiller", brand = "B", manufacturer = "B", model = "C1", description = "d", specifications = "s",
            capacity = "1", uom = "Nos", tracksSerial = true, tracksBatch = false, warrantyMonths = 12, amcMonths = 12, pmFrequency = "Quarterly", installRequired = false, serviceable = true,
            isSparePart = false, purchaseCost = 1m, sellingPrice = 2m, serviceCharge = 1m, hsnSac = "8418", taxPercent = 18m, checklistTemplate = "Check gas\nCheck compressor", active = true
        }))).GetProperty("id").GetInt32();
        async Task<int> Machine(int customerId, string site, string serial) => (await Data(await admin.PostAsJsonAsync("/api/service/equipment", new
        {
            customerId, siteCode = site, itemId, serial, subLocation = "", invoiceRef = "", salesOrderRef = (string?)null, manufactureDate = (string?)null, purchaseDate = (string?)null,
            installDate = "2026-03-15", commissionDate = (string?)null, warrantyStart = (string?)null, warrantyEnd = (string?)null, installedBy = "", latitude = (double?)null, longitude = (double?)null, condition = "New"
        }))).GetProperty("id").GetInt32();
        var machineA = await Machine(a, "PUN", "A-1");
        var machineB = await Machine(b, "MUM", "B-1");
        await Data(await admin.PostAsJsonAsync("/api/service/technicians", new { username = "operator-user", displayName = "Operator", mobile = "+919811111112", whatsApp = (string?)null,
            available = true, maxVisitsPerDay = 5, active = true, regionIds = new[] { pune }, skills = new[] { "Chiller" } }));

        // ---- customer sign-in: the code reaches only the registered number, is stored only as a digest, and a wrong or other-company attempt gets nothing
        using var anon = world.Client(null);
        async Task<string> SignIn(string company, string mobile, string? wrongFirst = null)
        {
            var before = world.Phones.Inbox.Count;
            var asked = await anon.PostAsJsonAsync("/api/customer-portal/otp/request", new { company, mobile });
            Assert.True(asked.IsSuccessStatusCode, await asked.Content.ReadAsStringAsync());
            var sent = world.Phones.Inbox.Skip(before).FirstOrDefault(m => m.Event == "Login");
            if (sent == null) return "";
            Assert.Equal(mobile, sent.Phone);
            if (wrongFirst != null) Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PostAsJsonAsync("/api/customer-portal/otp/verify", new { company, mobile, code = wrongFirst == sent.Code ? "000001" : wrongFirst })).StatusCode);
            var ok = await Data(await anon.PostAsJsonAsync("/api/customer-portal/otp/verify", new { company, mobile, code = sent.Code }));
            return ok.GetProperty("token").GetString()!;
        }
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/customer-portal/me")).StatusCode);
        var unknown = await SignIn("AOPL", "+919899999999");                       // not registered: same answer, no message
        Assert.Equal("", unknown);
        var tokenA = await SignIn("AOPL", "+919800000031", "123456");
        Assert.NotEqual("", tokenA);
        var tooSoon = await anon.PostAsJsonAsync("/api/customer-portal/otp/request", new { company = "AOPL", mobile = "+919800000031" });
        Assert.Equal((HttpStatusCode)429, tooSoon.StatusCode);
        Assert.Equal("", await SignIn("OTHERCO", "+919800000032"));                  // another company's code never matches this company's customers
        var tokenB = await SignIn("AOPL", "+919800000032");
        Assert.Equal(0, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcCustomerOtps WHERE Digest LIKE '%[^0-9A-F]%' OR LEN(Digest)<>64"));

        // ---- each customer sees only their own account
        var meA = await Data(await anon.SendAsync(Req(HttpMethod.Get, "/api/customer-portal/me", tokenA)));
        Assert.Equal("Alpha Foods", meA.GetProperty("customer").GetString());
        Assert.Equal(new[] { "A-1" }, meA.GetProperty("equipment").EnumerateArray().Select(e => e.GetProperty("serial").GetString()!).ToArray());
        // a customer cannot raise a ticket for somebody else's machine, whatever ids they send
        object Body(int customerId, string site, int machine) => new { customerId, siteCode = site, equipmentIds = new[] { machine }, category = "Breakdown", subcategory = (string?)null, priority = "High",
            description = "Compressor not starting at all", preferredDate = (string?)null, contactName = (string?)null, contactPhone = (string?)null };
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.SendAsync(Req(HttpMethod.Post, "/api/customer-portal/tickets", tokenA, JsonContent.Create(Body(b, "MUM", machineB))))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.SendAsync(Req(HttpMethod.Post, "/api/customer-portal/tickets", tokenA, JsonContent.Create(Body(a, "PUN", machineB))))).StatusCode);
        var made = await Data(await anon.SendAsync(Req(HttpMethod.Post, "/api/customer-portal/tickets", tokenA, JsonContent.Create(Body(b, "PUN", machineA)))));   // customerId sent is ignored: the session decides
        var ticketId = made.GetProperty("id").GetInt32();
        Assert.Equal("Alpha Foods", world.ScalarPortal<string>("SELECT Customer FROM dbo.SvcVisits WHERE Id=" + ticketId));
        Assert.Equal("Customer", world.ScalarPortal<string>("SELECT RaisedBy FROM dbo.SvcVisits WHERE Id=" + ticketId));
        // complaint photograph: the owner opens it, another customer cannot
        var photo = new MultipartFormDataContent(); var f = new ByteArrayContent(Image("jpeg")); f.Headers.ContentType = new("image/jpeg"); photo.Add(f, "files", "leak.jpg");
        await Data(await anon.SendAsync(Req(HttpMethod.Post, $"/api/customer-portal/tickets/{ticketId}/photos", tokenA, photo)));
        var attachmentId = world.ScalarPortal<long>("SELECT TOP 1 Id FROM dbo.SvcAttachments WHERE Category='Complaint' AND EntityId='" + ticketId + "'");
        Assert.Equal(HttpStatusCode.OK, (await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/attachments/{attachmentId}/thumb", tokenA))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/attachments/{attachmentId}/thumb", tokenB))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Post, $"/api/customer-portal/tickets/{ticketId}/photos", tokenB, new MultipartFormDataContent { { new ByteArrayContent(Image("jpeg")), "files", "x.jpg" } }))).StatusCode);
        var meB = await Data(await anon.SendAsync(Req(HttpMethod.Get, "/api/customer-portal/me", tokenB)));
        Assert.Equal(0, meB.GetProperty("tickets").GetArrayLength());
        // the mobile app reads the work record of its own ticket only (photos by category, never the complaint photos as work evidence)
        var workA = await Data(await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{ticketId}/work", tokenA)));
        Assert.Equal(0, workA.GetProperty("photos").EnumerateArray().Count(p => p.GetProperty("category").GetString() is "BeforeService" or "AfterService"));
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{ticketId}/work", tokenB))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync($"/api/customer-portal/tickets/{ticketId}/work")).StatusCode);

        // ---- the Pune administrator receives it; the Mumbai administrator neither sees nor assigns it
        Assert.Equal(1, (await Data(await admin.GetAsync("/api/service/tickets?queue=incoming"))).GetArrayLength());
        using var mumbai = world.Client("ServiceCoordinator");
        Assert.Equal(0, (await Data(await mumbai.GetAsync("/api/service/tickets?queue=incoming"))).GetArrayLength());
        var calls = (await Data(await admin.GetAsync("/api/service"))).GetProperty("calls");
        int Version() => (calls.EnumerateArray().First(c => c.GetProperty("id").GetInt32() == ticketId)).GetProperty("version").GetInt32();
        var denied = await mumbai.PostAsJsonAsync($"/api/service/{ticketId}/action", new { action = "Assign", version = Version(), technician = "operator-user", mobile = "+919811111112" });
        Assert.Equal(HttpStatusCode.BadRequest, denied.StatusCode);
        Assert.Contains("region's administrator", await denied.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.Forbidden, (await mumbai.GetAsync($"/api/service/tickets/{ticketId}/options")).StatusCode);

        // ---- technician: sees only their own ticket; the closing steps need an inspection record and before/after photographs
        using var tech = world.Client("Operator");
        Assert.Equal(HttpStatusCode.NotFound, (await tech.GetAsync($"/api/service/{ticketId}/inspection")).StatusCode);          // not assigned yet
        await Data(await admin.PostAsJsonAsync($"/api/service/{ticketId}/action", new { action = "Assign", version = Version(), technician = "operator-user", mobile = "+919811111112" }));
        async Task<int> Ver() => (await Data(await admin.GetAsync("/api/service"))).GetProperty("calls").EnumerateArray().First(c => c.GetProperty("id").GetInt32() == ticketId).GetProperty("version").GetInt32();
        async Task Act(object body) { var r = await tech.PostAsJsonAsync($"/api/service/{ticketId}/action", body); await Data(r); }
        Assert.Equal(HttpStatusCode.BadRequest,(await tech.PostAsJsonAsync($"/api/service/{ticketId}/action",new { action="Check in",version=await Ver(),latitude=18.52,longitude=73.85 })).StatusCode);
        await Act(new {action="Accept",version=await Ver()});
        Assert.Equal(HttpStatusCode.BadRequest,(await tech.PostAsJsonAsync($"/api/service/{ticketId}/action",new { action="Check in",version=await Ver(),latitude=18.52,longitude=73.85 })).StatusCode);
        await BeforePhoto(tech,ticketId);
        await Act(new { action = "Check in", version = await Ver(), latitude = 18.52, longitude = 73.85 });
        var otherTicket = await Data(await admin.PostAsJsonAsync("/api/service/tickets", Body(b, "MUM", machineB)));
        Assert.Equal(HttpStatusCode.NotFound, (await tech.GetAsync($"/api/service/{otherTicket.GetProperty("id").GetInt32()}/inspection")).StatusCode);   // someone else's call
        var insp = await Data(await tech.GetAsync($"/api/service/{ticketId}/inspection"));
        Assert.Contains("Check gas", insp.GetProperty("lines")[0].GetProperty("template").GetString());
        var save = await tech.PostAsJsonAsync($"/api/service/{ticketId}/inspection", new { assetId = machineA, observed = "Gas leak at joint", rootCause = "Worn gasket", workPerformed = "Replaced gasket and refilled gas", result = "Serviced",
            followUp = (string?)null, checklist = new[] { new { item = "Check gas", result = "Pass", note = (string?)null } }, version = 0 });
        await Data(save);
        await Act(new { action = "Inspection", version = await Ver(), assetId = machineA, outcome = "Serviced", notes = "done", followUp = (string?)null });
        var early = await tech.PostAsJsonAsync($"/api/service/{ticketId}/action", new { action = "Check out", version = await Ver(), latitude = 18.52, longitude = 73.85 });
        Assert.Equal(HttpStatusCode.BadRequest, early.StatusCode);
        Assert.Contains("before photograph", await early.Content.ReadAsStringAsync());
        foreach (var category in new[] { "AfterService" })
        {
            var form = Upload("Ticket", ticketId.ToString(), category, category + ".jpg", Image("jpeg"));
            form.Add(new StringContent(machineA.ToString()), "equipmentId");
            await Data(await tech.PostAsync("/api/service/attachments", form));
        }
        await Act(new { action = "Check out", version = await Ver(), remarks="Verified repair", latitude = 18.52, longitude = 73.85 });
        var otp = world.Phones.Inbox.Last(m => m.Event == "Verification" && m.Code != null).Code!;
        Assert.Equal(HttpStatusCode.BadRequest, (await tech.PostAsJsonAsync($"/api/service/{ticketId}/action", new { action = "Verify", version = await Ver(), otp = otp == "000000" ? "111111" : "000000" })).StatusCode);
        await Act(new { action = "Verify", version = await Ver(), otp });
        Assert.Equal("Closed", world.ScalarPortal<string>("SELECT State FROM dbo.SvcVisits WHERE Id=" + ticketId));
        var meDone = await Data(await anon.SendAsync(Req(HttpMethod.Get, "/api/customer-portal/me", tokenA)));
        Assert.Equal("Closed", meDone.GetProperty("tickets")[0].GetProperty("state").GetString());
        // the closing code is never in history, audit or the admin message list
        Assert.Equal(0, world.ScalarPortal<int>($"SELECT COUNT(*) FROM dbo.SvcHistory WHERE Details LIKE '%{otp}%'"));
        Assert.Equal(0, world.ScalarPortal<int>($"SELECT COUNT(*) FROM dbo.SvcAudit WHERE Detail LIKE '%{otp}%'"));

        // ---- closing updates the machine's service history; the customer rates once and downloads the report; nobody else can
        Assert.NotNull(world.ScalarPortal<DateTime?>("SELECT LastServiceAt FROM dbo.SvcAssets WHERE Id=" + machineA));
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.SendAsync(Req(HttpMethod.Post, $"/api/customer-portal/tickets/{ticketId}/feedback", tokenA, JsonContent.Create(new { rating = 9, comment = "x" })))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Post, $"/api/customer-portal/tickets/{ticketId}/feedback", tokenB, JsonContent.Create(new { rating = 5, comment = "x" })))).StatusCode);
        await Data(await anon.SendAsync(Req(HttpMethod.Post, $"/api/customer-portal/tickets/{ticketId}/feedback", tokenA, JsonContent.Create(new { rating = 4, comment = "Quick and tidy" }))));
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.SendAsync(Req(HttpMethod.Post, $"/api/customer-portal/tickets/{ticketId}/feedback", tokenA, JsonContent.Create(new { rating = 1, comment = "again" })))).StatusCode);
        var pdfOwn = await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{ticketId}/report.pdf", tokenA));
        Assert.True(pdfOwn.StatusCode == HttpStatusCode.OK, pdfOwn.StatusCode + " " + await pdfOwn.Content.ReadAsStringAsync());
        var bytes = await pdfOwn.Content.ReadAsByteArrayAsync();
        Assert.Equal("%PDF", System.Text.Encoding.ASCII.GetString(bytes, 0, 4));
        Assert.True(bytes.Length > 3000);
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{ticketId}/report.pdf", tokenB))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync($"/api/customer-portal/tickets/{ticketId}/report.pdf")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync($"/api/service/{ticketId}/report.pdf")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await tech.GetAsync($"/api/service/{ticketId}/report.pdf")).StatusCode);                  // the technician who did the work
        Assert.Equal(HttpStatusCode.NotFound, (await mumbai.GetAsync($"/api/service/{ticketId}/report.pdf")).StatusCode);          // another region's administrator
        Assert.Equal(1, (await Data(await admin.GetAsync("/api/service/overview"))).GetProperty("satisfaction").GetProperty("responses").GetInt32());
        var general = await Data(await anon.SendAsync(Req(HttpMethod.Post, "/api/customer-portal/tickets", tokenA,
            JsonContent.Create(new { customerId=b,siteCode="PUN",equipmentIds=Array.Empty<int>(),category="Service",priority="Medium",
              subject="General visit",description="Site assessment",address="North gate",latitude=18.52,longitude=73.85,contactPhone="+919800000032" }))));
        var generalId=general.GetProperty("id").GetInt32();
        Assert.Equal(1,world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Customer='Alpha Foods' AND RequestSubject='General visit' AND ServiceAddress='North gate' AND RequestLatitude=18.52 AND RequestLongitude=73.85 AND ClosurePhone='+919800000031' AND Id="+generalId));
    }
    [Fact]
    public async Task TechnicianAcceptRejectTravel_CustomerConfirmAndRescheduleRequest_AndAmcAgreementPdf()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var admin = world.Client();
        var pune = (await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("PUNE", "Pune", 0, 0, Area("Maharashtra", "Pune", null))))).GetProperty("id").GetInt32();
        var a = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Alpha Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000031"))))).GetProperty("id").GetInt32();
        var b = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Beta Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000032"))))).GetProperty("id").GetInt32();
        var itemId = (await Data(await admin.PostAsJsonAsync("/api/service/items", new
        {
            id = 0, version = 0, name = "Chiller", sapItemCode = (string?)null, itemGroup = "G", category = "Chiller", brand = "B", manufacturer = "B", model = "C1", description = "d", specifications = "s",
            capacity = "1", uom = "Nos", tracksSerial = true, tracksBatch = false, warrantyMonths = 12, amcMonths = 12, pmFrequency = "Quarterly", installRequired = false, serviceable = true,
            isSparePart = false, purchaseCost = 1m, sellingPrice = 2m, serviceCharge = 1m, hsnSac = "8418", taxPercent = 18m, checklistTemplate = "Check gas", active = true
        }))).GetProperty("id").GetInt32();
        async Task<int> Machine(int customerId, string serial) => (await Data(await admin.PostAsJsonAsync("/api/service/equipment", new
        {
            customerId, siteCode = "PUN", itemId, serial, subLocation = "", invoiceRef = "", salesOrderRef = (string?)null, manufactureDate = (string?)null, purchaseDate = (string?)null,
            installDate = "2026-03-15", commissionDate = (string?)null, warrantyStart = (string?)null, warrantyEnd = (string?)null, installedBy = "", latitude = (double?)null, longitude = (double?)null, condition = "New"
        }))).GetProperty("id").GetInt32();
        var machineA = await Machine(a, "A-1"); var machineA2 = await Machine(a, "A-2"); await Machine(b, "B-1");
        await Data(await admin.PostAsJsonAsync("/api/service/technicians", new { username = "operator-user", displayName = "Operator", mobile = "+919811111112", whatsApp = (string?)null,
            available = true, maxVisitsPerDay = 5, active = true, regionIds = new[] { pune }, skills = new[] { "Chiller" } }));
        using var tech = world.Client("Operator");
        using var anon = world.Client(null);
        async Task<string> SignIn(string mobile)
        {
            var before = world.Phones.Inbox.Count;
            Assert.True((await anon.PostAsJsonAsync("/api/customer-portal/otp/request", new { company = "AOPL", mobile })).IsSuccessStatusCode);
            var sent = world.Phones.Inbox.Skip(before).First(m => m.Event == "Login");
            return (await Data(await anon.PostAsJsonAsync("/api/customer-portal/otp/verify", new { company = "AOPL", mobile, code = sent.Code }))).GetProperty("token").GetString()!;
        }
        var tokenA = await SignIn("+919800000031"); var tokenB = await SignIn("+919800000032");
        object Body(int machine) => new { customerId = a, siteCode = "PUN", equipmentIds = new[] { machine }, category = "Breakdown", subcategory = (string?)null, priority = "High",
            description = "Compressor not starting at all", preferredDate = (string?)null, contactName = (string?)null, contactPhone = (string?)null };
        async Task<int> Ticket(int machine) => (await Data(await anon.SendAsync(Req(HttpMethod.Post, "/api/customer-portal/tickets", tokenA, JsonContent.Create(Body(machine)))))).GetProperty("id").GetInt32();
        var t1 = await Ticket(machineA);
        string Col(int id, string col) => world.ScalarPortal<string?>($"SELECT CAST({col} AS nvarchar(100)) FROM dbo.SvcVisits WHERE Id={id}") ?? "";
        int Ver(int id) => world.ScalarPortal<int>("SELECT Version FROM dbo.SvcVisits WHERE Id=" + id);
        Task<HttpResponseMessage> Do(HttpClient who, int id, string action, string? notes = null) =>
            who.PostAsJsonAsync($"/api/service/{id}/action", new { action, version = Ver(id), notes, technician = "operator-user", mobile = "+919811111112", latitude = 18.52, longitude = 73.85 });

        // ---- technician response and travel
        await Data(await Do(admin, t1, "Assign"));
        Assert.Equal(HttpStatusCode.Forbidden, (await Do(admin, t1, "Accept")).StatusCode);                 // only the assigned technician answers
        Assert.Equal(HttpStatusCode.BadRequest, (await Do(tech, t1, "Arrived")).StatusCode);               // cannot arrive before setting off
        await Data(await Do(tech, t1, "Accept"));
        Assert.Equal("Accepted", Col(t1, "TechResponse"));
        Assert.Equal(HttpStatusCode.BadRequest, (await Do(tech, t1, "Accept")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Do(tech, t1, "Reject")).StatusCode);                // a reason is required
        await Data(await Do(tech, t1, "Reject", "Vehicle breakdown"));
        Assert.Equal("Planned", Col(t1, "State"));
        Assert.Equal("", Col(t1, "Technician"));
        Assert.Equal("operator-user", Col(t1, "RejectedBy"));
        Assert.Equal(1, world.ScalarPortal<int>($"SELECT COUNT(*) FROM dbo.SvcHistory WHERE VisitId={t1} AND Event='Reject' AND Details='Vehicle breakdown'"));
        var queued = (await Data(await admin.GetAsync("/api/service/tickets?queue=incoming"))).EnumerateArray().First(x => x.GetProperty("id").GetInt32() == t1);
        Assert.Equal("Vehicle breakdown", queued.GetProperty("rejectReason").GetString());
        await Data(await Do(admin, t1, "Assign"));                                                         // the administrator picks again; response and travel start clean
        Assert.Equal("", Col(t1, "TechResponse"));
        await Data(await Do(tech, t1, "Accept"));
        await Data(await Do(tech, t1, "Start travel"));
        Assert.Equal("OnTheWay", Col(t1, "TravelStatus"));
        Assert.Equal(HttpStatusCode.BadRequest, (await Do(tech, t1, "Reject", "Changed my mind")).StatusCode);   // too late once travelling
        await Data(await Do(tech, t1, "Arrived"));
        Assert.Equal("Arrived", Col(t1, "TravelStatus"));
        await BeforePhoto(tech,t1);
        await Data(await Do(tech, t1, "Check in"));
        Assert.Equal("In progress", Col(t1, "State"));
        Assert.Equal("Accepted", Col(t1, "TechResponse"));
        var tickets = (await Data(await anon.SendAsync(Req(HttpMethod.Get, "/api/customer-portal/me", tokenA)))).GetProperty("tickets");
        Assert.Equal("Arrived", tickets.EnumerateArray().First(x => x.GetProperty("id").GetInt32() == t1).GetProperty("travelStatus").GetString());

        // ---- customer confirms and asks to reschedule
        var t2 = await Ticket(machineA2);
        string Url(int id, string what) => $"/api/customer-portal/tickets/{id}/{what}";
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Post, Url(t2, "confirm"), tokenB))).StatusCode);   // not their visit
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Post, Url(t2, "reschedule"), tokenB, JsonContent.Create(new { date = DateTime.UtcNow.Date.AddDays(5), reason = "other" })))).StatusCode);
        await Data(await anon.SendAsync(Req(HttpMethod.Post, Url(t2, "confirm"), tokenA)));
        Assert.NotEqual("", Col(t2, "CustomerConfirmedAt"));
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.SendAsync(Req(HttpMethod.Post, Url(t2, "confirm"), tokenA))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.SendAsync(Req(HttpMethod.Post, Url(t1, "reschedule"), tokenA, JsonContent.Create(new { date = DateTime.UtcNow.Date.AddDays(5), reason = "started already" })))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.SendAsync(Req(HttpMethod.Post, Url(t2, "reschedule"), tokenA, JsonContent.Create(new { date = DateTime.UtcNow.Date.AddDays(-1), reason = "past" })))).StatusCode);
        var sunday = DateTime.UtcNow.Date.AddDays(2); while (sunday.DayOfWeek != DayOfWeek.Sunday) sunday = sunday.AddDays(1);
        var weekday = sunday.AddDays(2);
        await Data(await anon.SendAsync(Req(HttpMethod.Post, Url(t2, "reschedule"), tokenA, JsonContent.Create(new { date = sunday, reason = "We are closed that week" }))));
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.SendAsync(Req(HttpMethod.Post, Url(t2, "reschedule"), tokenA, JsonContent.Create(new { date = weekday, reason = "second try" })))).StatusCode);   // one open request at a time
        Assert.Equal(HttpStatusCode.Forbidden, (await tech.GetAsync("/api/service/reschedule-requests")).StatusCode);
        var open = await Data(await admin.GetAsync("/api/service/reschedule-requests"));
        Assert.Equal(1, open.GetArrayLength());
        var requestId = open[0].GetProperty("id").GetInt32();
        var weeklyOff = await admin.PostAsJsonAsync($"/api/service/reschedule-requests/{requestId}/decision", new { action = "Approve", note = (string?)null });
        Assert.Equal(HttpStatusCode.BadRequest, weeklyOff.StatusCode);                                      // a customer cannot push a visit onto the weekly off
        Assert.Contains("weekly off", await weeklyOff.Content.ReadAsStringAsync());
        Assert.Equal("Requested", world.ScalarPortal<string>("SELECT Status FROM dbo.SvcRescheduleRequests WHERE Id=" + requestId));
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync($"/api/service/reschedule-requests/{requestId}/decision", new { action = "Decline", note = "" })).StatusCode);   // a decline needs a reason
        await Data(await admin.PostAsJsonAsync($"/api/service/reschedule-requests/{requestId}/decision", new { action = "Decline", note = "Please pick a working day" }));
        Assert.Equal("Declined", world.ScalarPortal<string>("SELECT Status FROM dbo.SvcRescheduleRequests WHERE Id=" + requestId));
        await Data(await anon.SendAsync(Req(HttpMethod.Post, Url(t2, "reschedule"), tokenA, JsonContent.Create(new { date = weekday, reason = "Working day instead" }))));
        var second = (await Data(await admin.GetAsync("/api/service/reschedule-requests")))[0].GetProperty("id").GetInt32();
        Assert.Equal(1, (await Data(await admin.GetAsync("/api/service/overview"))).GetProperty("rescheduleRequests").GetInt32());
        await Data(await admin.PostAsJsonAsync($"/api/service/reschedule-requests/{second}/decision", new { action = "Approve", note = (string?)null }));
        Assert.Equal(weekday.ToString("yyyy-MM-dd"), world.ScalarPortal<DateTime>("SELECT VisitDate FROM dbo.SvcVisits WHERE Id=" + t2).ToString("yyyy-MM-dd"));
        Assert.Equal("", Col(t2, "CustomerConfirmedAt"));                                                   // the new date needs confirming again
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync($"/api/service/reschedule-requests/{second}/decision", new { action = "Approve", note = (string?)null })).StatusCode);   // decided once

        // ---- AMC agreement PDF
        var start = DateTime.UtcNow.Date.AddDays(1);
        var amcId = (await Data(await admin.PostAsJsonAsync("/api/service/amc", new
        {
            id = 0, version = 0, customerId = a, siteCode = "PUN", contractType = "Comprehensive", startDate = start, endDate = start.AddYears(1).AddDays(-1), frequency = "Quarterly", includedVisits = (int?)null,
            firstVisitDate = (DateTime?)null, amount = 10000m, taxPercent = 18m, paymentTerms = "Annual advance", paymentStatus = "Unpaid", slaResponseHours = 24, terms = "Access only on weekdays",
            equipment = new[] { machineA, machineA2 }.Select(m => new { assetId = m, coverage = "Comprehensive", frequency = (string?)null, includedSpares = "Filters", excludedSpares = "Compressor" }).ToArray()
        }))).GetProperty("id").GetInt32();
        var draft = await admin.GetAsync($"/api/service/amc/{amcId}/agreement.pdf");
        Assert.Equal(HttpStatusCode.OK, draft.StatusCode);
        var bytes = await draft.Content.ReadAsByteArrayAsync();
        Assert.Equal("%PDF", System.Text.Encoding.ASCII.GetString(bytes, 0, 4));
        Assert.True(bytes.Length > 2500);
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/contracts/{amcId}/agreement.pdf", tokenA))).StatusCode);   // the customer sees it only once approved
        Assert.Equal(HttpStatusCode.Forbidden, (await tech.GetAsync($"/api/service/amc/{amcId}/agreement.pdf")).StatusCode);
        int V() => world.ScalarPortal<int>("SELECT Version FROM dbo.SvcAmcContracts WHERE Id=" + amcId);
        foreach (var action in new[] { "Submit", "Approve" }) await Data(await admin.PostAsJsonAsync($"/api/service/amc/{amcId}/action", new { version = V(), action, note = (string?)null }));
        var own = await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/contracts/{amcId}/agreement.pdf", tokenA));
        Assert.Equal(HttpStatusCode.OK, own.StatusCode);
        Assert.Equal("%PDF", System.Text.Encoding.ASCII.GetString(await own.Content.ReadAsByteArrayAsync(), 0, 4));
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/contracts/{amcId}/agreement.pdf", tokenB))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync($"/api/customer-portal/contracts/{amcId}/agreement.pdf")).StatusCode);
        var me = await Data(await anon.SendAsync(Req(HttpMethod.Get, "/api/customer-portal/me", tokenA)));
        Assert.Equal(amcId, me.GetProperty("contracts")[0].GetProperty("id").GetInt32());

        // ---- contract and equipment pages: own records only, with cover, spares and history
        var cd = await Data(await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/contracts/{amcId}", tokenA)));
        Assert.Equal(2, cd.GetProperty("machines").GetArrayLength());
        Assert.Equal("Filters", cd.GetProperty("machines")[0].GetProperty("includedSpares").GetString());
        Assert.Equal("Compressor", cd.GetProperty("machines")[0].GetProperty("excludedSpares").GetString());
        Assert.Equal("Active", cd.GetProperty("status").GetString());
        Assert.Equal("Not due yet", cd.GetProperty("renewal").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/contracts/{amcId}", tokenB))).StatusCode);
        var ed = await Data(await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/equipment/{machineA}", tokenA)));
        Assert.Equal("A-1", ed.GetProperty("serial").GetString());
        Assert.Equal(cd.GetProperty("amcNumber").GetString(), ed.GetProperty("cover").GetProperty("amcNumber").GetString());
        Assert.Equal(0, ed.GetProperty("history").GetArrayLength());
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/equipment/{machineA}", tokenB))).StatusCode);
        world.ExecutePortal($"UPDATE dbo.SvcVisits SET State='Closed',ClosedAt=SYSUTCDATETIME() WHERE Id={t1}");
        Assert.Equal(1, (await Data(await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/equipment/{machineA}", tokenA)))).GetProperty("history").GetArrayLength());
    }


    [Fact]
    public async Task AmcContract_IsApprovedThenGeneratesGroupedRoutedVisits_WithoutDuplicates_AndRespectsAccess()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var admin = world.Client();
        await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("PUNE", "Pune", 0, 0, Area("Maharashtra", "Pune", null))));
        var a = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Alpha Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000031"))))).GetProperty("id").GetInt32();
        var itemId = (await Data(await admin.PostAsJsonAsync("/api/service/items", new
        {
            id = 0, version = 0, name = "Chiller", sapItemCode = (string?)null, itemGroup = "G", category = "Chiller", brand = "B", manufacturer = "B", model = "C1", description = "d", specifications = "s",
            capacity = "1", uom = "Nos", tracksSerial = true, tracksBatch = false, warrantyMonths = 12, amcMonths = 12, pmFrequency = "Quarterly", installRequired = false, serviceable = true,
            isSparePart = false, purchaseCost = 1m, sellingPrice = 2m, serviceCharge = 1m, hsnSac = "8418", taxPercent = 18m, checklistTemplate = "Check gas", active = true
        }))).GetProperty("id").GetInt32();
        async Task<int> Machine(string serial) => (await Data(await admin.PostAsJsonAsync("/api/service/equipment", new
        {
            customerId = a, siteCode = "PUN", itemId, serial, subLocation = "", invoiceRef = "", salesOrderRef = (string?)null, manufactureDate = (string?)null, purchaseDate = (string?)null,
            installDate = "2026-03-15", commissionDate = (string?)null, warrantyStart = (string?)null, warrantyEnd = (string?)null, installedBy = "", latitude = (double?)null, longitude = (double?)null, condition = "New"
        }))).GetProperty("id").GetInt32();
        var m1 = await Machine("M-1"); var m2 = await Machine("M-2");
        var start = DateTime.UtcNow.Date.AddDays(1);
        object Contract(int id, int version, params int[] machines) => new
        {
            id, version, customerId = a, siteCode = "PUN", contractType = "Comprehensive", startDate = start, endDate = start.AddYears(1).AddDays(-1), frequency = "Quarterly", includedVisits = (int?)null,
            firstVisitDate = (DateTime?)null, amount = 10000m, taxPercent = 18m, paymentTerms = "Annual advance", paymentStatus = "Unpaid", slaResponseHours = 24, terms = "Standard",
            equipment = machines.Select(m => new { assetId = m, coverage = "Comprehensive", frequency = (string?)null, includedSpares = "Filters", excludedSpares = "Compressor" }).ToArray()
        };
        var amcId = (await Data(await admin.PostAsJsonAsync("/api/service/amc", Contract(0, 0, m1, m2)))).GetProperty("id").GetInt32();
        var detail = await Data(await admin.GetAsync($"/api/service/amc/{amcId}"));
        Assert.Equal("AMC-000001", detail.GetProperty("contract").GetProperty("amcNumber").GetString());
        Assert.Equal(11800m, detail.GetProperty("contract").GetProperty("total").GetDecimal());
        Assert.Equal(2, detail.GetProperty("equipment").GetArrayLength());
        // an unapproved contract generates nothing
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync($"/api/service/amc/{amcId}/generate-schedule", null)).StatusCode);
        int V() => Data(admin.GetAsync($"/api/service/amc/{amcId}").Result).Result.GetProperty("contract").GetProperty("version").GetInt32();
        async Task Act(string action, string? note = null) => await Data(await admin.PostAsJsonAsync($"/api/service/amc/{amcId}/action", new { version = V(), action, note }));
        await Act("Submit");
        // a second contract cannot cover the same machine over the same period
        var clash = await admin.PostAsJsonAsync("/api/service/amc", Contract(0, 0, m2));
        Assert.Equal(HttpStatusCode.BadRequest, clash.StatusCode);
        Assert.Contains("already covered", await clash.Content.ReadAsStringAsync());
        await Act("Reject", "Check the amount");
        Assert.Equal("Draft", world.ScalarPortal<string>("SELECT Status FROM dbo.SvcAmcContracts WHERE Id=" + amcId));
        world.ExecutePortal("UPDATE dbo.SvcCustomers SET WhatsAppConsent=1 WHERE Id=" + a);
        await Act("Submit"); await Act("Approve");
        Assert.Equal(4,world.ScalarPortal<int>("SELECT COUNT(DISTINCT VisitId) FROM dbo.SvcMessages WHERE Event='Scheduled' AND Recipient='Customer'"));
        Assert.Equal(0,world.ScalarPortal<int>("SELECT COUNT(*) FROM (SELECT VisitId,Channel FROM dbo.SvcMessages WHERE Event='Scheduled' GROUP BY VisitId,Channel HAVING COUNT(*)>1) d"));
        var preview = await Data(await admin.GetAsync($"/api/service/amc/{amcId}/schedule-preview"));
        Assert.Equal(4, preview.GetProperty("visits").GetInt32());           // quarterly, both machines on the same site and day → one visit each quarter
        Assert.Equal(8, preview.GetProperty("machineServices").GetInt32());
        Assert.True(preview.GetProperty("generated").GetBoolean());
        Assert.Equal(4, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Kind='Preventive' AND AmcId=" + amcId));
        Assert.Equal(8, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcLines WHERE AmcId=" + amcId));
        Assert.Equal(4, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE AmcId=" + amcId + " AND RegionId IS NOT NULL AND OwnerUser='administrator-user'"));
        Assert.Equal(0, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE AmcId=" + amcId + " AND DATENAME(weekday,VisitDate)='Sunday'"));
        Assert.Equal("Active", world.ScalarPortal<string>("SELECT Status FROM dbo.SvcAmcContracts WHERE Id=" + amcId));
        // generating again is refused and creates nothing
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync($"/api/service/amc/{amcId}/generate-schedule", null)).StatusCode);
        Assert.Equal(4, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE AmcId=" + amcId));
        // the regional queue shows the visit due soon
        var due = (await Data(await admin.GetAsync("/api/service/amc/" + amcId))).GetProperty("visits")[0];
        // reschedule: a working day inside the contract moves the visit and its machine lines together
        var visitId = due.GetProperty("id").GetInt32();
        var moved = start.AddDays(3); while (moved.DayOfWeek == DayOfWeek.Sunday || world.ScalarPortal<int>($"SELECT COUNT(*) FROM dbo.SvcVisits WHERE Code='PUN' AND Kind='Preventive' AND VisitDate='{moved:yyyy-MM-dd}'") > 0) moved = moved.AddDays(1);
        await Data(await admin.PostAsJsonAsync($"/api/service/{visitId}/reschedule", new { version = due.GetProperty("version").GetInt32(), date = moved, reason = "Customer request" }));
        Assert.Equal(2, world.ScalarPortal<int>($"SELECT COUNT(*) FROM dbo.SvcLines WHERE VisitId={visitId} AND VisitDate='{moved:yyyy-MM-dd}'"));
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync($"/api/service/{visitId}/reschedule", new { version = 0, date = start.AddYears(3), reason = "x" })).StatusCode);
        // overview numbers come from the records
        var kpi = await Data(await admin.GetAsync("/api/service/overview"));
        Assert.Equal(1, kpi.GetProperty("activeContracts").GetInt32());
        Assert.Equal(4, kpi.GetProperty("upcomingVisits").GetInt32() + kpi.GetProperty("overdueVisits").GetInt32() + kpi.GetProperty("laterVisits").GetInt32());
        // technicians and signed-out callers cannot see contracts
        using var tech = world.Client("ServiceTechnician");
        Assert.Equal(HttpStatusCode.Forbidden, (await tech.GetAsync("/api/service/amc")).StatusCode);
        using var anon = world.Client(null);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/service/amc")).StatusCode);
        // cancelling removes visits nobody started and keeps the record
        await Act("Cancel", "Customer left");
        Assert.Equal(0, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE AmcId=" + amcId));
        Assert.Equal("Cancelled", world.ScalarPortal<string>("SELECT Status FROM dbo.SvcAmcContracts WHERE Id=" + amcId));
    }

    [Fact]
    public async Task WhatsAppRecipientsAreApprovedByAnAuthorisedAdministratorOnly_AndNothingIsSentWithoutTheBridge()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var admin = world.Client();
        using var desk = world.Client("ServiceCoordinator");
        var body = new { phone = "+919800000099", label = "My test phone" };
        Assert.Equal(HttpStatusCode.Forbidden, (await desk.PostAsJsonAsync("/api/service/messaging/whatsapp/recipients", body)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/messaging/whatsapp/recipients", new { phone = "98000", label = "" })).StatusCode);
        var added = await Data(await admin.PostAsJsonAsync("/api/service/messaging/whatsapp/recipients", body));
        Assert.Equal("•••• 0099", added.GetProperty("recipients")[0].GetProperty("phone").GetString());
        Assert.False(added.GetProperty("configured").GetBoolean());                       // the bridge is off in tests
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/messaging/whatsapp/test", new { phone = "+919800000099" })).StatusCode);
        var id = added.GetProperty("recipients")[0].GetProperty("id").GetInt32();
        await Data(await admin.DeleteAsync("/api/service/messaging/whatsapp/recipients/" + id));
        Assert.Equal(0, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcWhatsAppRecipients WHERE Active=1"));
        Assert.Equal(HttpStatusCode.Forbidden, (await desk.PostAsJsonAsync("/api/service/messaging", new { autoNotifications = true, otpDelivery = true, version = 0 })).StatusCode);
    }

    static byte[] Image(string format)
    {
        using var bitmap = new SKBitmap(1800, 1200);
        bitmap.Erase(SKColors.SteelBlue);
        using var image = SKImage.FromBitmap(bitmap);
        using var data = image.Encode(format == "png" ? SKEncodedImageFormat.Png : SKEncodedImageFormat.Jpeg, 90);
        return data.ToArray();
    }

    static MultipartFormDataContent Upload(string type, string id, string category, string fileName, byte[] bytes, string contentType = "image/jpeg")
    {
        var form = new MultipartFormDataContent
        {
            { new StringContent(type), "entityType" }, { new StringContent(id), "entityId" }, { new StringContent(category), "category" }
        };
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue(contentType);
        form.Add(file, "files", fileName);
        return form;
    }

    [Fact]
    public async Task AttachmentsAreValidatedReEncodedAndOnlyServedToPeopleWhoMaySeeThem()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var admin = world.Client();
        var customerId = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Photo Co", Site("PH", "Pune", "Maharashtra", "411001", "+919800000021"))))).GetProperty("id").GetInt32();
        var itemId = (await Data(await admin.PostAsJsonAsync("/api/service/items", new
        {
            id = 0, version = 0, name = "Photo item", uom = "Nos", tracksSerial = true, tracksBatch = false, warrantyMonths = 12, amcMonths = 12, pmFrequency = "None",
            installRequired = false, serviceable = true, isSparePart = false, active = true
        }))).GetProperty("id").GetInt32();

        // a real photograph is accepted, shrunk and given a thumbnail
        var ok = await Data(await admin.PostAsync("/api/service/attachments", Upload("Item", itemId.ToString(), "Photo", "../../evil name.jpg", Image("jpg"))));
        var attachmentId = ok[0].GetProperty("id").GetInt64();
        Assert.True(ok[0].GetProperty("hasThumb").GetBoolean());
        Assert.Equal(attachmentId, world.ScalarPortal<long>("SELECT PhotoAttachmentId FROM dbo.SvcItems WHERE Id=" + itemId));   // the first photo becomes the item's photo
        var row = world.OpenPortalDb().QuerySingle("SELECT RelativePath,StorageName,ThumbName,ContentType,Width,Height,OriginalName FROM dbo.SvcAttachments WHERE Id=" + attachmentId);
        Assert.DoesNotContain("..", (string)row.RelativePath);
        Assert.Equal("../../evil name.jpg".Replace("../../", ""), (string)row.OriginalName);                  // only the file name part is kept
        Assert.True((int)row.Width <= 2000 && (int)row.Height <= 2000);
        var stored = Path.Combine(world.StorageRoot, ((string)row.RelativePath).Replace('/', Path.DirectorySeparatorChar), (string)row.StorageName);
        Assert.True(File.Exists(stored));
        Assert.StartsWith(world.StorageRoot, Path.GetFullPath(stored));
        Assert.True(File.Exists(Path.Combine(Path.GetDirectoryName(stored)!, (string)row.ThumbName)));

        // downloads: the item photo is reference material; signed-out requests are refused
        using var tech = world.Client("ServiceTechnician");
        var file = await tech.GetAsync($"/api/service/attachments/{attachmentId}/file");
        Assert.Equal(HttpStatusCode.OK, file.StatusCode);
        Assert.Equal("image/jpeg", file.Content.Headers.ContentType!.MediaType);
        Assert.Equal("nosniff", file.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal(HttpStatusCode.OK, (await tech.GetAsync($"/api/service/attachments/{attachmentId}/thumb")).StatusCode);
        using var anonymous = world.Client(null);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync($"/api/service/attachments/{attachmentId}/file")).StatusCode);

        // refused: not an image, a PDF where a photo is expected, an empty file, an unknown record type, a technician uploading to a customer
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync("/api/service/attachments", Upload("Item", itemId.ToString(), "Photo", "photo.jpg", "<script>alert(1)</script>"u8.ToArray()))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync("/api/service/attachments", Upload("Item", itemId.ToString(), "Photo", "doc.jpg", "%PDF-1.4\n"u8.ToArray(), "application/pdf"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync("/api/service/attachments", Upload("Item", itemId.ToString(), "Photo", "empty.jpg", Array.Empty<byte>()))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync("/api/service/attachments", Upload("Spaceship", "1", "Photo", "p.jpg", Image("jpg")))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await tech.PostAsync("/api/service/attachments", Upload("Customer", customerId.ToString(), "Logo", "logo.png", Image("png"), "image/png"))).StatusCode);
        // a PDF manual is accepted as a document
        var pdf = await Data(await admin.PostAsync("/api/service/attachments", Upload("Item", itemId.ToString(), "Manual", "manual.pdf", "%PDF-1.4\n%%EOF"u8.ToArray(), "application/pdf")));
        Assert.Equal("application/pdf", world.ScalarPortal<string>("SELECT ContentType FROM dbo.SvcAttachments WHERE Id=" + pdf[0].GetProperty("id").GetInt64()));

        // a customer's files are not visible to a technician who has no call there; a removed file is gone
        var logo = await Data(await admin.PostAsync("/api/service/attachments", Upload("Customer", customerId.ToString(), "Logo", "logo.png", Image("png"), "image/png")));
        var logoId = logo[0].GetProperty("id").GetInt64();
        Assert.Equal(HttpStatusCode.NotFound, (await tech.GetAsync($"/api/service/attachments/{logoId}/file")).StatusCode);
        await Data(await admin.DeleteAsync($"/api/service/attachments/{logoId}"));
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/service/attachments/{logoId}/file")).StatusCode);
        Assert.Equal(0, world.ScalarPortal<int>("SELECT CAST(Active AS int) FROM dbo.SvcAttachments WHERE Id=" + logoId));
    }

    // ---- automation, holidays, tracking, dashboard and sign-in hardening (db/057) ----

    static object ConsentingCustomer(string name, params object[] sites) => new
    {
        id = 0, version = 0, name, category = "Company", billingAddress = "Bill", gstin = "", pan = "", terms = "", active = true, sites, whatsAppConsent = true
    };

    static async Task<int> ChillerItem(HttpClient admin) => (await Data(await admin.PostAsJsonAsync("/api/service/items", new
    {
        id = 0, version = 0, name = "Chiller", sapItemCode = (string?)null, itemGroup = "G", category = "Chiller", brand = "B", manufacturer = "B", model = "C1", description = "d", specifications = "s",
        capacity = "1", uom = "Nos", tracksSerial = true, tracksBatch = false, warrantyMonths = 12, amcMonths = 12, pmFrequency = "Quarterly", installRequired = false, serviceable = true,
        isSparePart = false, purchaseCost = 1m, sellingPrice = 2m, serviceCharge = 1m, hsnSac = "8418", taxPercent = 18m, checklistTemplate = "Check gas", active = true
    }))).GetProperty("id").GetInt32();

    static async Task<int> MachineFor(HttpClient admin, int customerId, int itemId, string serial) => (await Data(await admin.PostAsJsonAsync("/api/service/equipment", new
    {
        customerId, siteCode = "PUN", itemId, serial, subLocation = "", invoiceRef = "", salesOrderRef = (string?)null, manufactureDate = (string?)null, purchaseDate = (string?)null,
        installDate = "2026-03-15", commissionDate = (string?)null, warrantyStart = (string?)null, warrantyEnd = (string?)null, installedBy = "", latitude = (double?)null, longitude = (double?)null, condition = "New"
    }))).GetProperty("id").GetInt32();

    [Fact]
    public async Task Reminders_AreQueuedOnceAndOnlyForConsentingCustomers_AndHolidaysBlockVisits()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var admin = world.Client();
        await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("PUNE", "Pune", 0, 0, Area("Maharashtra", "Pune", null))));
        var a = (await Data(await admin.PostAsJsonAsync("/api/service/customers", ConsentingCustomer("Alpha Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000031"))))).GetProperty("id").GetInt32();
        var b = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Beta Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000032"))))).GetProperty("id").GetInt32();
        var item = await ChillerItem(admin);
        var ma1 = await MachineFor(admin, a, item, "A-1"); var ma2 = await MachineFor(admin, a, item, "A-2"); var mb = await MachineFor(admin, b, item, "B-1");
        var tomorrow = DateTime.UtcNow.Date.AddDays(1);
        object Body(int customerId, int machine) => new { customerId, siteCode = "PUN", equipmentIds = new[] { machine }, category = "Breakdown", subcategory = (string?)null, priority = "High",
            description = "Compressor not starting at all", preferredDate = tomorrow.ToString("yyyy-MM-dd"), contactName = (string?)null, contactPhone = (string?)null };
        var ta = (await Data(await admin.PostAsJsonAsync("/api/service/tickets", Body(a, ma1)))).GetProperty("id").GetInt32();
        await Data(await admin.PostAsJsonAsync("/api/service/tickets", Body(b, mb)));
        int Count(string ev, string channel) => world.Phones.Inbox.Count(m => m.Event == ev && m.Channel == channel);

        // a visit tomorrow: only the consenting customer is reminded, and a second run adds nothing
        var first = await Data(await admin.PostAsync("/api/service/reminders/run", null));
        Assert.Equal(1, first.GetProperty("visitReminders").GetInt32());
        Assert.Equal(1, Count("VisitReminder", "WhatsApp"));
        Assert.All(world.Phones.Inbox.Where(m => m.Event == "VisitReminder"), m => Assert.Equal("+919800000031", m.Phone));
        var again = await Data(await admin.PostAsync("/api/service/reminders/run", null));
        Assert.Equal(0, again.GetProperty("visitReminders").GetInt32());
        Assert.Equal(1, Count("VisitReminder", "WhatsApp"));
        Assert.Equal(1, world.ScalarPortal<int>($"SELECT COUNT(*) FROM dbo.SvcMessages WHERE Channel='WhatsApp' AND DedupeKey='VR:{ta}:{tomorrow:yyyyMMdd}'"));

        // feedback is requested once after closure, never twice
        world.ExecutePortal($"UPDATE dbo.SvcVisits SET State='Closed',ClosedAt=SYSUTCDATETIME() WHERE Id={ta}");
        Assert.Equal(1, (await Data(await admin.PostAsync("/api/service/reminders/run", null))).GetProperty("feedbackRequests").GetInt32());
        Assert.Equal(0, (await Data(await admin.PostAsync("/api/service/reminders/run", null))).GetProperty("feedbackRequests").GetInt32());
        Assert.Equal(1, Count("FeedbackRequest", "WhatsApp"));

        // an AMC ending within a week is reminded once, and the renewal time is recorded
        var start = DateTime.UtcNow.Date.AddDays(1);
        var amc = (await Data(await admin.PostAsJsonAsync("/api/service/amc", new
        {
            id = 0, version = 0, customerId = a, siteCode = "PUN", contractType = "Comprehensive", startDate = start, endDate = start.AddYears(1).AddDays(-1), frequency = "Quarterly", includedVisits = (int?)null,
            firstVisitDate = (DateTime?)null, amount = 1000m, taxPercent = 18m, paymentTerms = "Advance", paymentStatus = "Unpaid", slaResponseHours = 24, terms = "Standard",
            equipment = new[] { new { assetId = ma1, coverage = "Comprehensive", frequency = (string?)null, includedSpares = "", excludedSpares = "" } }
        }))).GetProperty("id").GetInt32();
        world.ExecutePortal($"UPDATE dbo.SvcAmcContracts SET Status='Active',StartDate=DATEADD(day,-300,CAST(SYSUTCDATETIME() AS date)),EndDate=DATEADD(day,5,CAST(SYSUTCDATETIME() AS date)) WHERE Id={amc}");
        Assert.Equal(1, (await Data(await admin.PostAsync("/api/service/reminders/run", null))).GetProperty("amcReminders").GetInt32());
        Assert.Equal(0, (await Data(await admin.PostAsync("/api/service/reminders/run", null))).GetProperty("amcReminders").GetInt32());
        Assert.Equal(1, Count("AmcRenewal", "WhatsApp"));
        Assert.NotNull(world.ScalarPortal<DateTime?>("SELECT RenewalReminderAt FROM dbo.SvcAmcContracts WHERE Id=" + amc));

        // holidays: only service masters add them, a duplicate is refused, and a visit cannot be moved onto one
        var holiday = tomorrow.AddDays(3); while (holiday.DayOfWeek != DayOfWeek.Wednesday) holiday = holiday.AddDays(1);
        using var tech = world.Client("Operator");
        Assert.Equal(HttpStatusCode.Forbidden, (await tech.PostAsJsonAsync("/api/service/holidays", new { regionId = 0, date = holiday, name = "Founders day" })).StatusCode);
        var holidayId = (await Data(await admin.PostAsJsonAsync("/api/service/holidays", new { regionId = 0, date = holiday, name = "Founders day" }))).GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/holidays", new { regionId = 0, date = holiday, name = "Again" })).StatusCode);
        var tb = world.ScalarPortal<int>("SELECT TOP 1 Id FROM dbo.SvcVisits WHERE Customer='Beta Foods'");
        var blocked = await admin.PostAsJsonAsync($"/api/service/{tb}/reschedule", new { version = world.ScalarPortal<int>("SELECT Version FROM dbo.SvcVisits WHERE Id=" + tb), date = holiday, reason = "Customer asked" });
        Assert.Equal(HttpStatusCode.BadRequest, blocked.StatusCode);
        Assert.Contains("holiday", await blocked.Content.ReadAsStringAsync());
        // a contract's schedule skips the holiday
        var amc2 = (await Data(await admin.PostAsJsonAsync("/api/service/amc", new
        {
            id = 0, version = 0, customerId = a, siteCode = "PUN", contractType = "Comprehensive", startDate = holiday, endDate = holiday.AddYears(1).AddDays(-1), frequency = "Quarterly", includedVisits = (int?)null,
            firstVisitDate = (DateTime?)null, amount = 1000m, taxPercent = 18m, paymentTerms = "Advance", paymentStatus = "Unpaid", slaResponseHours = 24, terms = "Standard",
            equipment = new[] { new { assetId = ma2, coverage = "Comprehensive", frequency = (string?)null, includedSpares = "", excludedSpares = "" } }
        }))).GetProperty("id").GetInt32();
        var preview = await Data(await admin.GetAsync($"/api/service/amc/{amc2}/schedule-preview"));
        Assert.DoesNotContain(preview.GetProperty("days").EnumerateArray(), d => d.GetProperty("date").GetDateTime().Date == holiday);
        Assert.Equal(holiday.AddDays(1), preview.GetProperty("days")[0].GetProperty("date").GetDateTime().Date);
        await Data(await admin.DeleteAsync($"/api/service/holidays/{holidayId}"));
        Assert.Equal(holiday, (await Data(await admin.GetAsync($"/api/service/amc/{amc2}/schedule-preview"))).GetProperty("days")[0].GetProperty("date").GetDateTime().Date);
        Assert.True(world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcAudit WHERE EntityType='Holiday'") >= 2);
    }

    [Fact]
    public async Task NotificationRetry_StopsAfterThreeAttempts_AndTheSameKeyIsNeverQueuedTwice()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var paused = world.Factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
        {
            s.RemoveAll<SAPB1.Api.Services.Field.WhatsAppBridge>();
            s.AddSingleton<SAPB1.Api.Services.Field.WhatsAppBridge>(new PausedBridge());
        }));
        using var scope = paused.Services.CreateScope();
        var d = scope.ServiceProvider.GetRequiredService<SAPB1.Api.Services.Field.ServiceDelivery>();
        using (var db = d.Connect())
        {
            db.Open();
            using var tx = db.BeginTransaction();
            Assert.True(d.Enqueue(db, tx, "AOPL", 0, "+919800000031", "Customer", "VisitReminder", "Reminder", null, null, "VR:1:20270101"));
            Assert.False(d.Enqueue(db, tx, "AOPL", 0, "+919800000031", "Customer", "VisitReminder", "Reminder", null, null, "VR:1:20270101"));   // same key: nothing more is queued
            tx.Commit();
        }
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcMessages WHERE Channel='WhatsApp' AND DedupeKey='VR:1:20270101'"));
        string Status() => world.ScalarPortal<string>("SELECT Status FROM dbo.SvcMessages WHERE Channel='WhatsApp' AND DedupeKey='VR:1:20270101'");
        int Attempts() => world.ScalarPortal<int>("SELECT Attempts FROM dbo.SvcMessages WHERE Channel='WhatsApp' AND DedupeKey='VR:1:20270101'");
        await d.Process("AOPL");
        Assert.Equal(("Queued", 1), (Status(), Attempts()));                 // the bridge was paused: kept for another try, not lost
        await d.Process("AOPL");
        Assert.Equal(1, Attempts());                                         // not retried before its retry time
        world.ExecutePortal("UPDATE dbo.SvcMessages SET RetryAt=DATEADD(second,-1,SYSUTCDATETIME()) WHERE DedupeKey='VR:1:20270101'");
        await d.Process("AOPL");
        Assert.Equal(("Queued", 2), (Status(), Attempts()));
        world.ExecutePortal("UPDATE dbo.SvcMessages SET RetryAt=DATEADD(second,-1,SYSUTCDATETIME()) WHERE DedupeKey='VR:1:20270101'");
        await d.Process("AOPL");
        Assert.Equal(("Failed", 3), (Status(), Attempts()));                 // gives up after three attempts and shows Failed
        world.ExecutePortal("UPDATE dbo.SvcMessages SET RetryAt=DATEADD(second,-1,SYSUTCDATETIME()) WHERE DedupeKey='VR:1:20270101'");
        await d.Process("AOPL");
        Assert.Equal(3, Attempts());                                         // a failed message is never resent on its own
        using (var db = d.Connect())
        {
            db.Open();
            using var tx = db.BeginTransaction();
            Assert.False(d.Enqueue(db, tx, "AOPL", 0, "+919800000031", "Customer", "VisitReminder", "Reminder", null, null, "VR:1:20270101"));   // and the key still blocks a duplicate
            tx.Commit();
        }
    }

    sealed class PausedBridge : SAPB1.Api.Services.Field.WhatsAppBridge
    {
        public PausedBridge() : base(null!, null!, null!) { }
        public override bool Configured => true;
        public override Task<System.Text.Json.JsonElement?> Allow(IEnumerable<string> phones) => Task.FromResult<System.Text.Json.JsonElement?>(null);
        public override Task<string> Send(string id, string phone, string text, bool test, TimeSpan life, (string Name, byte[] Data, string Mime)? document = null) => Task.FromResult("Paused");
    }

    [Fact]
    public async Task CustomerTrackingDashboardAndSignInHardening_UseOnlyRealRecords()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var admin = world.Client();
        var pune = (await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("PUNE", "Pune", 0, 0, Area("Maharashtra", "Pune", null))))).GetProperty("id").GetInt32();
        var a = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Alpha Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000031"))))).GetProperty("id").GetInt32();
        var b = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Beta Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000032"))))).GetProperty("id").GetInt32();
        var item = await ChillerItem(admin);
        var m1 = await MachineFor(admin, a, item, "A-1"); var m2 = await MachineFor(admin, a, item, "A-2"); var m3 = await MachineFor(admin, a, item, "A-3");
        await MachineFor(admin, b, item, "B-1");
        await Data(await admin.PostAsJsonAsync("/api/service/technicians", new { username = "operator-user", displayName = "Operator", mobile = "+919811111112", whatsApp = (string?)null,
            available = true, maxVisitsPerDay = 5, active = true, regionIds = new[] { pune }, skills = new[] { "Chiller" } }));
        using var tech = world.Client("Operator");
        using var anon = world.Client(null);

        async Task<string> SignIn(string mobile)
        {
            var before = world.Phones.Inbox.Count;
            Assert.True((await anon.PostAsJsonAsync("/api/customer-portal/otp/request", new { company = "AOPL", mobile })).IsSuccessStatusCode);
            var sent = world.Phones.Inbox.Skip(before).First(m => m.Event == "Login");
            return (await Data(await anon.PostAsJsonAsync("/api/customer-portal/otp/verify", new { company = "AOPL", mobile, code = sent.Code }))).GetProperty("token").GetString()!;
        }
        var tokenA = await SignIn("+919800000031"); var tokenB = await SignIn("+919800000032");
        Task<HttpResponseMessage> Get(string url, string? token) => anon.SendAsync(Req(HttpMethod.Get, url, token));
        async Task<int> Raise(int machine, string? preferred = null) => (await Data(await anon.SendAsync(Req(HttpMethod.Post, "/api/customer-portal/tickets", tokenA, JsonContent.Create(new
        {
            customerId = 0, siteCode = "PUN", equipmentIds = new[] { machine }, category = "Breakdown", subcategory = (string?)null, priority = "High", description = "Compressor not starting at all",
            preferredDate = preferred, preferredTime = preferred == null ? null : "14:30", contactName = (string?)null, contactPhone = (string?)null
        }))))).GetProperty("id").GetInt32();
        int Ver(int id) => world.ScalarPortal<int>("SELECT Version FROM dbo.SvcVisits WHERE Id=" + id);
        Task<HttpResponseMessage> Do(HttpClient who, int id, string action) =>
            who.PostAsJsonAsync($"/api/service/{id}/action", new { action, version = Ver(id), notes = (string?)null, technician = "operator-user", mobile = "+919811111112", latitude = 18.52, longitude = 73.85 });
        string[] Status(JsonElement detail) => detail.GetProperty("timeline").EnumerateArray().Select(s => s.GetProperty("status").GetString()!).ToArray();

        // ---- a new call: only "registered" is done; nobody else can open it; no position ever appears
        var t1 = await Raise(m1);
        Assert.Equal(HttpStatusCode.NotFound, (await Get($"/api/customer-portal/tickets/{t1}", tokenB)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Get($"/api/customer-portal/tickets/{t1}", null)).StatusCode);
        var fresh = await Data(await Get($"/api/customer-portal/tickets/{t1}", tokenA));
        Assert.Equal(new[] { "done", "current", "pending", "pending", "pending", "pending", "pending", "pending", "pending", "pending" }, Status(fresh));
        Assert.Equal(JsonValueKind.Null, fresh.GetProperty("technician").ValueKind);
        Assert.Equal("A-1", fresh.GetProperty("equipment")[0].GetProperty("serial").GetString());

        // ---- a technician who checks in without reporting travel: those steps are shown as skipped, not invented
        await Data(await Do(admin, t1, "Assign"));
        Assert.Equal(JsonValueKind.Null, (await Data(await Get($"/api/customer-portal/tickets/{t1}", tokenA))).GetProperty("technician").GetProperty("phone").ValueKind);   // name only before travel
        await Data(await Do(tech,t1,"Accept"));
        await BeforePhoto(tech,t1);
        await Data(await Do(tech, t1, "Check in"));
        var inProgress = await Data(await Get($"/api/customer-portal/tickets/{t1}", tokenA));
        Assert.Equal(new[] { "done", "done", "done", "skipped", "skipped", "done", "current", "pending", "pending", "pending" }, Status(inProgress));
        var raw = await (await Get($"/api/customer-portal/tickets/{t1}", tokenA)).Content.ReadAsStringAsync();
        Assert.DoesNotContain("latitude", raw, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("longitude", raw, StringComparison.OrdinalIgnoreCase);

        // ---- a call with full travel reporting; the technician's number appears only once they are on the way
        var t2 = await Raise(m2);
        await Data(await Do(admin, t2, "Assign"));
        await Data(await Do(tech, t2, "Accept"));
        Assert.Equal(JsonValueKind.Null, (await Data(await Get($"/api/customer-portal/tickets/{t2}", tokenA))).GetProperty("technician").GetProperty("phone").ValueKind);
        await Data(await Do(tech, t2, "Start travel"));
        var onWay = await Data(await Get($"/api/customer-portal/tickets/{t2}", tokenA));
        Assert.Equal("+919811111112", onWay.GetProperty("technician").GetProperty("phone").GetString());
        Assert.Equal(new[] { "done", "done", "done", "done", "current", "pending", "pending", "pending", "pending", "pending" }, Status(onWay));
        Assert.Equal("Your technician is on the way.", onWay.GetProperty("next").GetString());
        await Data(await Do(tech, t2, "Arrived"));
        Assert.Equal("done", Status(await Data(await Get($"/api/customer-portal/tickets/{t2}", tokenA)))[4]);

        // ---- the dashboard numbers equal the database; the activity feed carries no notes or positions
        var t3 = await Raise(m3, DateTime.UtcNow.Date.AddDays(2).ToString("yyyy-MM-dd"));
        Assert.Equal("14:30",world.ScalarPortal<string>("SELECT PreferredTime FROM dbo.SvcVisits WHERE Id=" + t3));
        var me = await Data(await Get("/api/customer-portal/me", tokenA));
        var health = me.GetProperty("health");
        Assert.Equal(world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE Customer='Alpha Foods' AND Kind='Corrective' AND State<>'Closed'"), health.GetProperty("openCalls").GetInt32());
        Assert.Equal(3, health.GetProperty("openCalls").GetInt32());
        Assert.Equal(3, health.GetProperty("uncovered").GetInt32());
        var attention = me.GetProperty("attention").EnumerateArray().ToList();
        Assert.Contains(attention, x => x.GetProperty("kind").GetString() == "confirm" && x.GetProperty("id").GetInt32() == t3);
        await Data(await anon.SendAsync(Req(HttpMethod.Post, $"/api/customer-portal/tickets/{t3}/confirm", tokenA)));
        Assert.DoesNotContain((await Data(await Get("/api/customer-portal/me", tokenA))).GetProperty("attention").EnumerateArray(), x => x.GetProperty("kind").GetString() == "confirm" && x.GetProperty("id").GetInt32() == t3);
        var feed = (await Data(await Get("/api/customer-portal/me", tokenA))).GetProperty("activity");
        Assert.True(feed.GetArrayLength() > 0);
        Assert.All(feed.EnumerateArray(), e => { Assert.False(e.TryGetProperty("details", out _)); Assert.False(e.TryGetProperty("latitude", out _)); });
        Assert.Equal(0, (await Data(await Get("/api/customer-portal/me", tokenB))).GetProperty("activity").GetArrayLength());   // another customer's feed is empty
        Assert.True(world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcAudit WHERE EntityType='Ticket' AND Action='Confirmed' AND ChangedBy LIKE 'customer:%'") >= 1);

        // ---- sign-in: five wrong guesses lock a code; an expired code fails; too many wrong guesses across codes slow the number down
        string Newest() => world.ScalarPortal<string>("SELECT TOP 1 CAST(Id AS varchar(20)) FROM dbo.SvcCustomerOtps WHERE Mobile='+919800000031' ORDER BY Id DESC");
        void Age() => world.ExecutePortal("UPDATE dbo.SvcCustomerOtps SET Issued=DATEADD(minute,-5,Issued) WHERE Mobile='+919800000031'");
        async Task<string> Request()
        {
            Age();
            var before = world.Phones.Inbox.Count;
            Assert.True((await anon.PostAsJsonAsync("/api/customer-portal/otp/request", new { company = "AOPL", mobile = "+919800000031" })).IsSuccessStatusCode);
            return world.Phones.Inbox.Skip(before).First(m => m.Event == "Login").Code!;
        }
        Task<HttpResponseMessage> Verify(string code) => anon.PostAsJsonAsync("/api/customer-portal/otp/verify", new { company = "AOPL", mobile = "+919800000031", code });
        var good = await Request();
        for (int i = 0; i < 5; i++) Assert.Equal(HttpStatusCode.Unauthorized, (await Verify(good == "000000" ? "111111" : "000000")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Verify(good)).StatusCode);                    // locked after five wrong guesses, even with the right code
        good = await Request();
        world.ExecutePortal($"UPDATE dbo.SvcCustomerOtps SET Expires=DATEADD(minute,-1,SYSUTCDATETIME()) WHERE Id={Newest()}");
        Assert.Equal(HttpStatusCode.Unauthorized, (await Verify(good)).StatusCode);                    // expired
        world.ExecutePortal($"UPDATE dbo.SvcCustomerOtps SET Expires=DATEADD(minute,5,SYSUTCDATETIME()),Failures=5 WHERE Id={Newest()}");
        Assert.Equal((HttpStatusCode)429, (await Verify(good)).StatusCode);                            // ten wrong guesses in fifteen minutes: slowed down
        Assert.Equal(0, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcCustomerOtps WHERE Digest NOT LIKE '[0-9A-F]%'"));   // only digests are stored
    }

    sealed class FakePush : SAPB1.Api.Services.Field.IPushSender
    {
        public readonly List<SAPB1.Api.Services.Field.PushMessage> Sent = new();
        public readonly HashSet<string> Unregistered = new();
        public Task<IReadOnlyList<SAPB1.Api.Services.Field.PushOutcome>> Send(IReadOnlyList<SAPB1.Api.Services.Field.PushMessage> messages, CancellationToken ct = default)
        {
            Sent.AddRange(messages);
            return Task.FromResult<IReadOnlyList<SAPB1.Api.Services.Field.PushOutcome>>(messages.Select(m => Unregistered.Contains(m.To)
                ? new SAPB1.Api.Services.Field.PushOutcome(false, "DeviceNotRegistered") : new SAPB1.Api.Services.Field.PushOutcome(true, null)).ToList());
        }
    }

    // The mobile app's server side: the notification inbox, read state, device registration and push. A fake push provider is used: nothing leaves the machine.
    [Fact]
    public async Task MobileInboxDevicesAndPush_AreScopedPerPerson_PushOnlyNewEvents_AndNeverRepeat()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        using var admin = world.Client();
        var pune = (await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("PUNE", "Pune", 0, 0, Area("Maharashtra", "Pune", null))))).GetProperty("id").GetInt32();
        var a = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Alpha Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000041"))))).GetProperty("id").GetInt32();
        var b = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Beta Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000042"))))).GetProperty("id").GetInt32();
        var item = await ChillerItem(admin);
        var m1 = await MachineFor(admin, a, item, "MA-1"); await MachineFor(admin, b, item, "MB-1");
        await Data(await admin.PostAsJsonAsync("/api/service/technicians", new { username = "operator-user", displayName = "Operator", mobile = "+919811111112", whatsApp = (string?)null,
            available = true, maxVisitsPerDay = 5, active = true, regionIds = new[] { pune }, skills = new[] { "Chiller" } }));
        using var tech = world.Client("Operator");
        using var anon = world.Client(null);
        var fake = new FakePush();
        using var host = world.Factory.WithWebHostBuilder(bld => bld.ConfigureTestServices(s => { s.RemoveAll<SAPB1.Api.Services.Field.IPushSender>(); s.AddSingleton<SAPB1.Api.Services.Field.IPushSender>(fake); }));
        async Task<int> Pushes() { using var scope = host.Services.CreateScope(); return await scope.ServiceProvider.GetRequiredService<SAPB1.Api.Services.Field.PushDispatcher>().Run("AOPL"); }

        async Task<string> SignIn(string mobile)
        {
            var before = world.Phones.Inbox.Count;
            Assert.True((await anon.PostAsJsonAsync("/api/customer-portal/otp/request", new { company = "AOPL", mobile })).IsSuccessStatusCode);
            var sent = world.Phones.Inbox.Skip(before).First(m => m.Event == "Login");
            return (await Data(await anon.PostAsJsonAsync("/api/customer-portal/otp/verify", new { company = "AOPL", mobile, code = sent.Code }))).GetProperty("token").GetString()!;
        }
        var tokenA = await SignIn("+919800000041"); var tokenB = await SignIn("+919800000042");
        Task<HttpResponseMessage> Send(HttpMethod m, string url, string? token, object? body = null) => anon.SendAsync(Req(m, url, token, body == null ? null : JsonContent.Create(body)));
        const string TokA = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaa01]", TokB = "ExponentPushToken[bbbbbbbbbbbbbbbbbbbb02]", TokT = "ExponentPushToken[tttttttttttttttttttt03]";

        // device registration: a malformed token or platform is refused; nobody anonymous can register
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Post, "/api/customer-portal/devices", tokenA, new { token = "not-a-token", platform = "android" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Post, "/api/customer-portal/devices", tokenA, new { token = TokA, platform = "windows" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Send(HttpMethod.Post, "/api/customer-portal/devices", null, new { token = TokA, platform = "android" })).StatusCode);
        Assert.True((await Send(HttpMethod.Post, "/api/customer-portal/devices", tokenA, new { token = TokA, platform = "android" })).IsSuccessStatusCode);
        Assert.True((await Send(HttpMethod.Post, "/api/customer-portal/devices", tokenB, new { token = TokB, platform = "ios" })).IsSuccessStatusCode);
        Assert.True((await tech.PostAsJsonAsync("/api/service/devices", new { token = TokT, platform = "android" })).IsSuccessStatusCode);
        Assert.Equal(0, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcDevices WHERE ProtectedToken LIKE '%ExponentPushToken%'"));        // tokens are stored protected, never plain
        Assert.Equal(3, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcDevices WHERE Revoked=0"));

        // the first run only sets the cursor: nothing recorded before now is pushed
        Assert.Equal(0, await Pushes());
        Assert.Empty(fake.Sent);

        // customer A raises a ticket: A's own action is not pushed back to A; B hears nothing
        var t1 = (await Data(await Send(HttpMethod.Post, "/api/customer-portal/tickets", tokenA, new
        {
            customerId = 0, siteCode = "PUN", equipmentIds = new[] { m1 }, category = "Breakdown", subcategory = (string?)null, priority = "High", description = "Compressor not starting at all",
            preferredDate = (string?)null, contactName = (string?)null, contactPhone = (string?)null }))).GetProperty("id").GetInt32();
        await Pushes();
        Assert.DoesNotContain(fake.Sent, m => m.To == TokA || m.To == TokB);

        // staff assigns the technician: A and the technician are told, in plain words, once each
        int Ver(int id) => world.ScalarPortal<int>("SELECT Version FROM dbo.SvcVisits WHERE Id=" + id);
        await Data(await admin.PostAsJsonAsync($"/api/service/{t1}/action", new { action = "Assign", version = Ver(t1), technician = "operator-user", mobile = "+919811111112" }));
        Assert.Equal(2, await Pushes());
        var number = world.ScalarPortal<string>("SELECT Number FROM dbo.SvcVisits WHERE Id=" + t1);
        Assert.Contains(fake.Sent, m => m.To == TokA && m.Body == $"{number} · Technician assigned");
        Assert.Contains(fake.Sent, m => m.To == TokT && m.Body == $"{number} · Visit assigned");
        Assert.DoesNotContain(fake.Sent, m => m.To == TokB);
        Assert.All(fake.Sent, m => Assert.DoesNotMatch(@"\b\d{6}\b", m.Body));      // never a code
        Assert.Equal(0, await Pushes());                                              // the same event is never pushed twice
        Assert.Equal(2, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcPushLog WHERE Status='Sent'"));

        // inbox: each person sees only their own events; read marks cannot be set on someone else's events
        var inboxA = await Data(await Send(HttpMethod.Get, "/api/customer-portal/notifications", tokenA));
        Assert.Contains(inboxA.GetProperty("items").EnumerateArray(), i => i.GetProperty("title").GetString() == "Technician assigned");
        Assert.True(inboxA.GetProperty("unread").GetInt32() >= 2);
        var inboxB = await Data(await Send(HttpMethod.Get, "/api/customer-portal/notifications", tokenB));
        Assert.Empty(inboxB.GetProperty("items").EnumerateArray());
        var idsOfA = inboxA.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetInt64()).ToArray();
        Assert.Equal(0, (await Data(await Send(HttpMethod.Post, "/api/customer-portal/notifications/read", tokenB, new { ids = idsOfA, all = false }))).GetProperty("marked").GetInt32());
        Assert.Equal(inboxA.GetProperty("unread").GetInt32(), (await Data(await Send(HttpMethod.Get, "/api/customer-portal/notifications", tokenA))).GetProperty("unread").GetInt32());
        await Send(HttpMethod.Post, "/api/customer-portal/notifications/read", tokenA, new { ids = new[] { idsOfA[0] }, all = false });
        Assert.Equal(inboxA.GetProperty("unread").GetInt32() - 1, (await Data(await Send(HttpMethod.Get, "/api/customer-portal/notifications", tokenA))).GetProperty("unread").GetInt32());
        await Send(HttpMethod.Post, "/api/customer-portal/notifications/read", tokenA, new { all = true });
        Assert.Equal(0, (await Data(await Send(HttpMethod.Get, "/api/customer-portal/notifications", tokenA))).GetProperty("unread").GetInt32());
        var staffInbox = await Data(await tech.GetAsync("/api/service/notifications"));
        Assert.Contains(staffInbox.GetProperty("items").EnumerateArray(), i => i.GetProperty("title").GetString() == "Visit assigned");
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/service/notifications")).StatusCode);

        // a token belongs to one person at a time; revoking stops pushes; a provider "not registered" answer revokes the device by itself
        Assert.True((await Send(HttpMethod.Post, "/api/customer-portal/devices/revoke", tokenA, new { token = TokA, platform = "android" })).IsSuccessStatusCode);
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcDevices WHERE Revoked=1"));
        fake.Unregistered.Add(TokT);
        await Data(await tech.PostAsJsonAsync($"/api/service/{t1}/action", new { action = "Accept", version = Ver(t1) }));
        fake.Sent.Clear();
        await Pushes();
        Assert.DoesNotContain(fake.Sent, m => m.To == TokA);                          // revoked: not pushed
        Assert.True(world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcDevices WHERE Revoked=1") >= 1);
        Assert.Equal(0, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcAudit WHERE Detail LIKE '%ExponentPushToken%'"));   // tokens are never written to the audit trail
    }
    [Fact]
    public async Task SpareParts_PortalAndSapSources_FullFlow_NoDoubleDeduction_Coverage_History_Reports()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        world.AddExplorerColumns();
        using var admin = world.Client();
        world.ExecutePortal("IF NOT EXISTS(SELECT 1 FROM dbo.Users WHERE Username='operator-user') INSERT dbo.Users VALUES ('operator-user','Field operator',1)");
        var pune = (await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("PUNE", "Pune", 0, 0, Area("Maharashtra", "Pune", null))))).GetProperty("id").GetInt32();
        var a = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Alpha Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000031"))))).GetProperty("id").GetInt32();
        async Task<int> NewItem(string name, bool spare) => (await Data(await admin.PostAsJsonAsync("/api/service/items", new
        {
            id = 0, version = 0, name, sapItemCode = (string?)null, itemGroup = "G", category = spare ? "Spare" : "Chiller", brand = "B", manufacturer = "B", model = "M1", description = "d", specifications = "s",
            capacity = "1", uom = "Nos", tracksSerial = true, tracksBatch = false, warrantyMonths = 12, amcMonths = 12, pmFrequency = "Quarterly", installRequired = false, serviceable = true,
            isSparePart = spare, purchaseCost = 1m, sellingPrice = 50m, serviceCharge = 1m, hsnSac = "8418", taxPercent = 18m, checklistTemplate = "Check gas", active = true
        }))).GetProperty("id").GetInt32();
        var chiller = await NewItem("Chiller", false);
        var gasket = await NewItem("Gasket Kit", true);
        var hose = await NewItem("Hose Pipe", false);                 // NOT flagged as a spare: a portal item is selectable in Service the moment it exists
        var machine = (await Data(await admin.PostAsJsonAsync("/api/service/equipment", new
        {
            customerId = a, siteCode = "PUN", itemId = chiller, serial = "A-1", subLocation = "", invoiceRef = "", salesOrderRef = (string?)null, manufactureDate = (string?)null, purchaseDate = (string?)null,
            installDate = "2020-03-15", commissionDate = (string?)null, warrantyStart = "2020-03-15", warrantyEnd = "2021-03-15", installedBy = "", latitude = (double?)null, longitude = (double?)null, condition = "New"
        }))).GetProperty("id").GetInt32();
        await Data(await admin.PostAsJsonAsync("/api/service/technicians", new { username = "operator-user", displayName = "Operator", mobile = "+919811111112", whatsApp = (string?)null,
            available = true, maxVisitsPerDay = 5, active = true, regionIds = new[] { pune }, skills = new[] { "Chiller" } }));
        var gasketCode = world.ScalarPortal<string>("SELECT ItemCode FROM dbo.SvcItems WHERE Id=" + gasket);
        var hoseCode = world.ScalarPortal<string>("SELECT ItemCode FROM dbo.SvcItems WHERE Id=" + hose);
        // SAP (read only): an item that has the SAME code as the portal gasket, and one that exists only in SAP
        world.ExecuteSap($"INSERT INTO OITM (ItemCode,ItemName,InvntryUom) VALUES ('{gasketCode}','SAP gasket (same code)','Nos'),('SAP-BELT','SAP drive belt','Nos'); INSERT INTO OITW (ItemCode,WhsCode,OnHand,IsCommited,MinStock) VALUES ('{gasketCode}','W1',25,5,0),('SAP-BELT','W1',3,0,0); UPDATE OWHS SET WhsName='Main store' WHERE WhsCode='W1'");

        using var tech = world.Client("Operator");
        var created = await Data(await admin.PostAsJsonAsync("/api/service/tickets", new { customerId = a, siteCode = "PUN", equipmentIds = new[] { machine }, category = "Breakdown", subcategory = (string?)null, priority = "High",
            description = "Chiller leaking at the joint", preferredDate = (string?)null, contactName = (string?)null, contactPhone = (string?)null }));
        var id = created.GetProperty("id").GetInt32();

        // ---- 1. a portal item appears in Add Spare Part without any extra step, with source, code, description, warehouse and stock
        var found = (await Data(await tech.GetAsync("/api/service/spares?q=Hose"))).GetProperty("items").EnumerateArray().ToList();
        var hoseRow = Assert.Single(found, r => r.GetProperty("itemId").ValueKind != JsonValueKind.Null && r.GetProperty("itemId").GetInt32() == hose);
        Assert.Equal("Portal", hoseRow.GetProperty("source").GetString());
        Assert.Equal(hoseCode, hoseRow.GetProperty("itemCode").GetString());
        Assert.Equal("SVC", hoseRow.GetProperty("warehouse").GetString());
        Assert.Equal(0m, hoseRow.GetProperty("stock").GetDecimal());

        // ---- 2. only the Service masters role may receive portal stock; the same submission sent twice is stored once
        var receipt = new { itemId = gasket, warehouse = "SVC", quantity = 10m, unitCost = 20m, note = "Opening stock", requestKey = "rcv-gasket-0001" };
        Assert.Equal(HttpStatusCode.Forbidden, (await tech.PostAsJsonAsync("/api/service/stock/receipts", receipt)).StatusCode);
        Assert.Equal(10m, (await Data(await admin.PostAsJsonAsync("/api/service/stock/receipts", receipt))).GetProperty("balance").GetDecimal());
        var again = await Data(await admin.PostAsJsonAsync("/api/service/stock/receipts", receipt));
        Assert.True(again.GetProperty("duplicate").GetBoolean());
        Assert.Equal(10m, again.GetProperty("balance").GetDecimal());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/stock/receipts", new { itemId = gasket, warehouse = "SVC", quantity = -1m, unitCost = (decimal?)null, note = "x", requestKey = "rcv-gasket-bad1" })).StatusCode);
        await Data(await admin.PostAsJsonAsync("/api/service/stock/receipts", new { itemId = hose, warehouse = "SVC", quantity = 5m, unitCost = (decimal?)null, note = "Opening", requestKey = "rcv-hose-0001" }));

        // ---- 3. the visit has to be started on site before any part is recorded
        var version = (await Data(await admin.GetAsync("/api/service"))).GetProperty("calls").EnumerateArray().First(c => c.GetProperty("id").GetInt32() == id).GetProperty("version").GetInt32();
        await Data(await admin.PostAsJsonAsync($"/api/service/{id}/action", new { action = "Assign", version, technician = "operator-user", mobile = "+919811111112" }));
        async Task<int> Ver() => (await Data(await admin.GetAsync("/api/service"))).GetProperty("calls").EnumerateArray().First(c => c.GetProperty("id").GetInt32() == id).GetProperty("version").GetInt32();
        async Task Act(string action, object? extra = null)
        {
            var body = new Dictionary<string, object?> { ["action"] = action, ["version"] = await Ver() };
            if (extra != null) foreach (var p in extra.GetType().GetProperties()) body[p.Name] = p.GetValue(extra);
            await Data(await tech.PostAsJsonAsync($"/api/service/{id}/action", body));
        }
        object Part(string source, int? itemId, string? sap, decimal qty, string key, string? oldS, string? newS, bool? issue = null, string? wh = "SVC") =>
            new { source, itemId, sapItemCode = sap, warehouse = wh, quantity = qty, assetId = machine, oldSerial = oldS, newSerial = newS, reason = "Worn out at the joint", requestKey = key, issue };
        Assert.Equal(HttpStatusCode.BadRequest, (await tech.PostAsJsonAsync($"/api/service/{id}/parts", Part("Portal", gasket, null, 1, "part-early-0001", null, null))).StatusCode);
        await Act("Accept");
        await BeforePhoto(tech,id);
        await Act("Check in", new { latitude = 18.52, longitude = 73.85 });

        // ---- 4. record the replacement; nothing leaves stock until it is issued
        var rec = await Data(await tech.PostAsJsonAsync($"/api/service/{id}/parts", Part("Portal", gasket, null, 2, "part-gasket-0001", "G-OLD", "G-NEW", issue: false)));
        var partId = rec.GetProperty("part").GetProperty("id").GetInt64();
        Assert.Equal("Recorded", rec.GetProperty("part").GetProperty("state").GetString());
        Assert.Equal("Chargeable", rec.GetProperty("part").GetProperty("coverage").GetString());   // no AMC, no warranty: the customer pays
        Assert.Equal(10m, world.ScalarPortal<decimal>($"SELECT SUM(Quantity) FROM dbo.SvcStockMovements WHERE ItemId={gasket}"));
        Assert.Equal(HttpStatusCode.BadRequest, (await tech.PostAsJsonAsync($"/api/service/{id}/parts", Part("Portal", gasket, null, 1, "part-serial-0001", "ONLY-OLD", null))).StatusCode);   // both serials or neither
        var dup = await Data(await tech.PostAsJsonAsync($"/api/service/{id}/parts", Part("Portal", gasket, null, 2, "part-gasket-0001", "G-OLD", "G-NEW", issue: false)));
        Assert.True(dup.GetProperty("duplicate").GetBoolean());
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisitParts WHERE Source='Portal'"));

        // checkout is refused while a recorded portal part has not been issued (or cancelled)
        await Data(await tech.PostAsJsonAsync($"/api/service/{id}/inspection", new { assetId = machine, observed = "Leak", rootCause = "Worn gasket", workPerformed = "Replaced gasket", result = "Serviced", followUp = (string?)null,
            checklist = new[] { new { item = "Check gas", result = "Pass", note = (string?)null } }, version = 0 }));
        foreach (var category in new[] { "AfterService" })
        {
            var form = Upload("Ticket", id.ToString(), category, category + ".jpg", Image("jpeg"));
            form.Add(new StringContent(machine.ToString()), "equipmentId");
            await Data(await tech.PostAsync("/api/service/attachments", form));
        }
        var blocked = await tech.PostAsJsonAsync($"/api/service/{id}/action", new { action = "Check out", version = await Ver(), latitude = 18.52, longitude = 73.85 });
        Assert.Equal(HttpStatusCode.BadRequest, blocked.StatusCode);
        Assert.Contains("Issue or cancel every recorded spare part", await blocked.Content.ReadAsStringAsync());

        // ---- 5. issue: stock drops once, a repeat with the same key or a new key never deducts again
        var issued = await Data(await tech.PostAsJsonAsync($"/api/service/{id}/parts/{partId}/issue", new { requestKey = "issue-gasket-0001" }));
        Assert.Equal("Issued", issued.GetProperty("part").GetProperty("state").GetString());
        decimal Stock() => world.ScalarPortal<decimal>($"SELECT SUM(Quantity) FROM dbo.SvcStockMovements WHERE ItemId={gasket}");
        Assert.Equal(8m, Stock());
        Assert.True((await Data(await tech.PostAsJsonAsync($"/api/service/{id}/parts/{partId}/issue", new { requestKey = "issue-gasket-0001" }))).GetProperty("duplicate").GetBoolean());
        Assert.Equal(HttpStatusCode.BadRequest, (await tech.PostAsJsonAsync($"/api/service/{id}/parts/{partId}/issue", new { requestKey = "issue-gasket-0002" })).StatusCode);
        Assert.Equal(8m, Stock());
        Assert.Equal(1, world.ScalarPortal<int>($"SELECT COUNT(*) FROM dbo.SvcStockMovements WHERE PartId={partId} AND MovementType='Issue'"));
        // more than is on hand: refused as a whole (no part row, no movement)
        Assert.Equal(HttpStatusCode.BadRequest, (await tech.PostAsJsonAsync($"/api/service/{id}/parts", Part("Portal", gasket, null, 50, "part-gasket-0002", null, null))).StatusCode);
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisitParts WHERE Source='Portal'"));
        Assert.Equal(8m, Stock());

        // ---- 6. return: stock goes back once; more than was issued is refused
        var back = await Data(await tech.PostAsJsonAsync($"/api/service/{id}/parts/{partId}/return", new { quantity = 1m, requestKey = "ret-gasket-0001" }));
        Assert.Equal("Partly returned", back.GetProperty("part").GetProperty("state").GetString());
        Assert.Equal(9m, Stock());
        Assert.True((await Data(await tech.PostAsJsonAsync($"/api/service/{id}/parts/{partId}/return", new { quantity = 1m, requestKey = "ret-gasket-0001" }))).GetProperty("duplicate").GetBoolean());
        Assert.Equal(9m, Stock());
        Assert.Equal(HttpStatusCode.BadRequest, (await tech.PostAsJsonAsync($"/api/service/{id}/parts/{partId}/return", new { quantity = 5m, requestKey = "ret-gasket-0002" })).StatusCode);

        // ---- 7. SAP item with the same code is a different item; SAP is only read, never changed
        var both = (await Data(await tech.GetAsync($"/api/service/spares?q={Uri.EscapeDataString(gasketCode)}"))).GetProperty("items").EnumerateArray().ToList();
        var portalRow = Assert.Single(both, r => r.GetProperty("source").GetString() == "Portal");
        var sapRow = Assert.Single(both, r => r.GetProperty("source").GetString() == "SAP");
        Assert.Equal(gasketCode, sapRow.GetProperty("itemCode").GetString());
        Assert.Equal("W1", sapRow.GetProperty("warehouse").GetString());
        Assert.Equal(25m, sapRow.GetProperty("stock").GetDecimal());
        Assert.Equal(9m, portalRow.GetProperty("stock").GetDecimal());
        Assert.NotEqual(JsonValueKind.Null, portalRow.GetProperty("itemId").ValueKind);
        Assert.Equal(JsonValueKind.Null, sapRow.GetProperty("itemId").ValueKind);
        var sapPart = await Data(await tech.PostAsJsonAsync($"/api/service/{id}/parts", Part("SAP", null, gasketCode, 1, "part-sap-0001", "S-OLD", "S-NEW", wh: "W1")));
        Assert.Equal("SAP", sapPart.GetProperty("part").GetProperty("source").GetString());
        Assert.Equal(JsonValueKind.Null, sapPart.GetProperty("part").GetProperty("itemId").ValueKind);
        Assert.Equal("SAP gasket (same code)", sapPart.GetProperty("part").GetProperty("description").GetString());   // the name comes from SAP, never from the request
        Assert.Equal(9m, Stock());                                                                                      // portal stock untouched by a SAP part
        Assert.Equal(0, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcStockMovements WHERE PartId IN (SELECT Id FROM dbo.SvcVisitParts WHERE Source='SAP')"));
        var sapAfter = (await Data(await tech.GetAsync($"/api/service/spares?q={Uri.EscapeDataString(gasketCode)}"))).GetProperty("items").EnumerateArray().First(r => r.GetProperty("source").GetString() == "SAP");
        Assert.Equal(25m, sapAfter.GetProperty("stock").GetDecimal());                                                  // SAP stock unchanged
        Assert.Equal(HttpStatusCode.BadRequest, (await tech.PostAsJsonAsync($"/api/service/{id}/parts", Part("SAP", null, "NO-SUCH-ITEM", 1, "part-sap-0002", null, null, wh: "W1"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await tech.PostAsJsonAsync($"/api/service/{id}/parts/{sapPart.GetProperty("part").GetProperty("id").GetInt64()}/issue", new { requestKey = "issue-sap-00001" })).StatusCode);   // nothing to issue from portal stock
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisitParts WHERE Source='SAP' AND SapItemCode IS NOT NULL AND ItemId IS NULL"));
        // the database refuses a row that names both sources
        Assert.ThrowsAny<Exception>(() => world.ExecutePortal($"UPDATE dbo.SvcVisitParts SET ItemId={gasket} WHERE Source='SAP'"));

        // ---- 7b. warranty covers a part; a recorded part that was never issued can be cancelled (an issued one has to be returned)
        world.ExecutePortal($"UPDATE dbo.SvcAssets SET WarrantyStart='20200101',WarrantyEnd='20991231' WHERE Id={machine}");
        var warr = await Data(await tech.PostAsJsonAsync($"/api/service/{id}/parts", Part("Portal", hose, null, 1, "part-hose-warr", null, null, issue: false)));
        Assert.Equal("Warranty", warr.GetProperty("part").GetProperty("coverage").GetString());
        Assert.False(warr.GetProperty("part").GetProperty("chargeable").GetBoolean());
        Assert.Equal("Cancelled", (await Data(await tech.PostAsync($"/api/service/{id}/parts/{warr.GetProperty("part").GetProperty("id").GetInt64()}/cancel", null))).GetProperty("part").GetProperty("state").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await tech.PostAsync($"/api/service/{id}/parts/{partId}/cancel", null)).StatusCode);   // issued from portal stock: return it instead
        world.ExecutePortal($"UPDATE dbo.SvcAssets SET WarrantyEnd='20210315' WHERE Id={machine}");

        // ---- 8. AMC coverage decides covered or chargeable; the contract's exclusion list wins
        world.ExecutePortal($@"INSERT dbo.SvcAmcContracts(Company,AmcNumber,CustomerId,SiteCode,ContractType,Status,StartDate,EndDate,Frequency,CreatedBy) VALUES('AOPL','AMC-T1',{a},'PUN','Comprehensive','Active','20200101','20991231','Quarterly','test');
            INSERT dbo.SvcAmcEquipment(Company,AmcId,AssetId,Coverage) SELECT 'AOPL',Id,{machine},'Comprehensive' FROM dbo.SvcAmcContracts WHERE AmcNumber='AMC-T1'");
        var covered = await Data(await tech.PostAsJsonAsync($"/api/service/{id}/parts", Part("Portal", hose, null, 1, "part-hose-0001", null, null)));
        Assert.Equal("AMC", covered.GetProperty("part").GetProperty("coverage").GetString());
        Assert.False(covered.GetProperty("part").GetProperty("chargeable").GetBoolean());
        world.ExecutePortal($"UPDATE dbo.SvcAmcEquipment SET ExcludedSpares='{hoseCode}' WHERE AssetId={machine}");
        var excluded = await Data(await tech.PostAsJsonAsync($"/api/service/{id}/parts", Part("Portal", hose, null, 1, "part-hose-0002", null, null)));
        Assert.Equal("Chargeable", excluded.GetProperty("part").GetProperty("coverage").GetString());
        Assert.Contains("Excluded", excluded.GetProperty("part").GetProperty("coverageNote").GetString());
        Assert.Equal(3m, world.ScalarPortal<decimal>($"SELECT SUM(Quantity) FROM dbo.SvcStockMovements WHERE ItemId={hose}"));   // 5 received, 2 issued

        // ---- 9. close the ticket
        await Act("Check out", new { remarks="Replaced parts",latitude = 18.52, longitude = 73.85 });
        var otp = world.Phones.Inbox.Last(m => m.Event == "Verification" && m.Code != null).Code!;
        await Act("Verify", new { otp });
        Assert.Equal("Closed", world.ScalarPortal<string>("SELECT State FROM dbo.SvcVisits WHERE Id=" + id));
        Assert.Equal(HttpStatusCode.BadRequest, (await tech.PostAsJsonAsync($"/api/service/{id}/parts", Part("Portal", gasket, null, 1, "part-late-00001", null, null))).StatusCode);   // a closed ticket's parts are fixed
        Assert.Equal(HttpStatusCode.BadRequest, (await tech.PostAsJsonAsync($"/api/service/{id}/parts/{partId}/return", new { quantity = 1m, requestKey = "ret-late-000001" })).StatusCode);

        // ---- 10. the customer's view: this ticket's parts and the replacement history, only their own
        using var anon = world.Client(null);
        async Task<string> SignIn(string mobile)
        {
            var before = world.Phones.Inbox.Count;
            await Data(await anon.PostAsJsonAsync("/api/customer-portal/otp/request", new { company = "AOPL", mobile }));
            var code = world.Phones.Inbox.Skip(before).First(m => m.Event == "Login").Code;
            return (await Data(await anon.PostAsJsonAsync("/api/customer-portal/otp/verify", new { company = "AOPL", mobile, code }))).GetProperty("token").GetString()!;
        }
        var token = await SignIn("+919800000031");
        var work = await Data(await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{id}/work", token)));
        var fitted = work.GetProperty("parts").EnumerateArray().ToList();
        Assert.Equal(4, fitted.Count);                                   // gasket (net 1), SAP gasket, two hose pipes
        var g = fitted.First(p => p.GetProperty("serial").GetString() == "A-1" && p.GetProperty("oldSerial").GetString() == "G-OLD");
        Assert.Equal("G-NEW", g.GetProperty("newSerial").GetString());
        Assert.Equal(1m, g.GetProperty("quantity").GetDecimal());        // 2 issued, 1 returned
        Assert.True(g.GetProperty("chargeable").GetBoolean());
        Assert.Equal(50m, g.GetProperty("amount").GetDecimal());         // 1 x selling price 50
        var history = await Data(await anon.SendAsync(Req(HttpMethod.Get, "/api/customer-portal/replacements", token)));
        Assert.Equal(4, history.GetArrayLength());
        var report = await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{id}/report.pdf", token));
        Assert.Equal(HttpStatusCode.OK, report.StatusCode);
        Assert.Equal("%PDF", System.Text.Encoding.ASCII.GetString(await report.Content.ReadAsByteArrayAsync(), 0, 4));
        // another customer sees none of it
        var b = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Beta Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000032"))))).GetProperty("id").GetInt32();
        var tokenB = await SignIn("+919800000032");
        Assert.Equal(0, (await Data(await anon.SendAsync(Req(HttpMethod.Get, "/api/customer-portal/replacements", tokenB)))).GetArrayLength());
        Assert.Equal(HttpStatusCode.NotFound, (await anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{id}/work", tokenB))).StatusCode);

        // ---- 11. reports: usage and stock, portal and SAP kept apart; the technician cannot read company-wide reports
        var usage = await Data(await admin.GetAsync("/api/service/reports/spares?from=2020-01-01&to=2099-12-31"));
        var lines = usage.GetProperty("summary").EnumerateArray().Where(s => s.GetProperty("itemCode").GetString() == gasketCode).ToList();
        Assert.Equal(2, lines.Count);                                                                                   // same code, two sources, two lines
        Assert.Equal(new[] { "Portal", "SAP" }, lines.Select(s => s.GetProperty("source").GetString()!).OrderBy(x => x).ToArray());
        Assert.Equal(1m, lines.First(s => s.GetProperty("source").GetString() == "Portal").GetProperty("net").GetDecimal());
        Assert.Equal(4m, usage.GetProperty("totals").GetProperty("net").GetDecimal());                                  // 1 + 1 + 1 + 1: no line counted twice
        Assert.Equal(1m, usage.GetProperty("totals").GetProperty("coveredQty").GetDecimal());                           // only the first hose pipe
        Assert.Equal(HttpStatusCode.Forbidden, (await tech.GetAsync("/api/service/reports/spares")).StatusCode);
        var stock = (await Data(await admin.GetAsync($"/api/service/stock?q={Uri.EscapeDataString("Gasket")}"))).GetProperty("rows").EnumerateArray().First(r => r.GetProperty("itemId").GetInt32() == gasket);
        Assert.Equal(9m, stock.GetProperty("stock").GetDecimal());
        Assert.Equal(10m, stock.GetProperty("received").GetDecimal());
        Assert.Equal(2m, stock.GetProperty("issued").GetDecimal());
        Assert.Equal(1m, stock.GetProperty("returned").GetDecimal());
        var moves = (await Data(await admin.GetAsync($"/api/service/stock/movements?itemId={gasket}"))).EnumerateArray().Select(m => m.GetProperty("type").GetString()).OrderBy(x => x).ToArray();
        Assert.Equal(new[] { "Issue", "Receipt", "Return" }, moves);
        var repl = await Data(await admin.GetAsync($"/api/service/customers/{a}/replacements"));
        Assert.Equal(4, repl.GetArrayLength());
        Assert.Equal(HttpStatusCode.Forbidden, (await tech.GetAsync($"/api/service/customers/{a}/replacements")).StatusCode);
        Assert.Equal(0, world.ScalarPortal<int>("SELECT COUNT(*) FROM (SELECT ItemId,Warehouse FROM dbo.SvcStockMovements GROUP BY ItemId,Warehouse HAVING SUM(Quantity)<0) x"));
        _ = b;
    }
    [Fact]
    public async Task ServiceOrders_PortalCreate_And_RealSapOrdersAreReadOnly_Lookup_Idempotent_Permissions()
    {
        using var world = new PpcApi();
        world.InitServiceDemo();
        world.AddExplorerColumns();
        using var admin = world.Client();
        world.ExecutePortal("IF NOT EXISTS(SELECT 1 FROM dbo.Users WHERE Username='operator-user') INSERT dbo.Users VALUES ('operator-user','Field operator',1)");
        var pune = (await Data(await admin.PostAsJsonAsync("/api/service/regions", Region("PUNE", "Pune", 0, 0, Area("Maharashtra", "Pune", null))))).GetProperty("id").GetInt32();
        var a = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Order Foods", Site("PUN", "Pune", "Maharashtra", "411001", "+919800000041"))))).GetProperty("id").GetInt32();
        var b = (await Data(await admin.PostAsJsonAsync("/api/service/customers", Customer("Other Foods", Site("MUM", "Pune", "Maharashtra", "411002", "+919800000042"))))).GetProperty("id").GetInt32();
        async Task<int> NewItem(string name) => (await Data(await admin.PostAsJsonAsync("/api/service/items", new
        {
            id = 0, version = 0, name, sapItemCode = (string?)null, itemGroup = "G", category = "Chiller", brand = "B", manufacturer = "B", model = "M1", description = "d", specifications = "s",
            capacity = "1", uom = "Nos", tracksSerial = true, tracksBatch = false, warrantyMonths = 12, amcMonths = 12, pmFrequency = "Quarterly", installRequired = false, serviceable = true,
            isSparePart = false, purchaseCost = 1m, sellingPrice = 500m, serviceCharge = 1m, hsnSac = "8418", taxPercent = 18m, checklistTemplate = "Check", active = true
        }))).GetProperty("id").GetInt32();
        var chiller = await NewItem("Chiller");
        var pump = await NewItem("Pump");
        // the real SAP orders: this customer has an open one (matched by exact name) and a cancelled one; another customer has one that must never show
        world.ExecuteSap("ALTER TABLE ORDR ADD NumAtCard NVARCHAR(100) NULL, DocTotal DECIMAL(19,2) NULL");
        world.ExecuteSap("ALTER TABLE RDR1 ADD Dscription NVARCHAR(200) NULL, unitMsr NVARCHAR(20) NULL, Price DECIMAL(19,6) NULL");
        world.ExecuteSap("INSERT INTO ORDR(DocEntry,DocNum,DocDate,CardCode,CardName,CANCELED,DocStatus,NumAtCard,DocTotal) VALUES (50,900,GETDATE(),'CX1','Order Foods','N','O','PO-77',1500), (51,901,GETDATE(),'CX1','Order Foods','Y','O',NULL,10), (52,902,GETDATE(),'CX2','Other Foods','N','O',NULL,10), (53,903,GETDATE(),'CX9','Nobody Ltd','N','O',NULL,10)");
        var chillerCode = world.ScalarPortal<string>($"SELECT ItemCode FROM dbo.SvcItems WHERE Id={chiller}");
        world.ExecuteSap($"INSERT INTO RDR1(DocEntry,LineNum,ItemCode,Quantity,Dscription,unitMsr,Price,LineStatus) VALUES (50,0,'{chillerCode}',2,'SAP chiller',N'Nos',500,'O'), (50,1,'NOSUCH',1,'Unmapped',N'Nos',10,'O'), (52,0,'FG',1,'x',N'Nos',1,'O')");

        // portal order: created once, numbered, idempotent; a technician cannot create one; bad input is refused
        object Body(int customer, string key, params object[] lines) => new { customerId = customer, orderDate = "2026-12-21", customerPo = "PO-1", note = "n", lines, requestKey = key };
        var made = await Data(await admin.PostAsJsonAsync("/api/service/orders", Body(a, "order-key-0001", new { itemId = chiller, quantity = 2m, unitPrice = 500m }, new { itemId = pump, quantity = 1m, unitPrice = 90m })));
        Assert.Equal("SO-000001", made.GetProperty("number").GetString());
        var again = await Data(await admin.PostAsJsonAsync("/api/service/orders", Body(a, "order-key-0001", new { itemId = chiller, quantity = 2m, unitPrice = 500m })));
        Assert.True(again.GetProperty("duplicate").GetBoolean());
        Assert.Equal(1, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcSalesOrders"));
        var second = await Data(await admin.PostAsJsonAsync("/api/service/orders", Body(a, "order-key-0002", new { itemId = pump, quantity = 3m, unitPrice = 90m })));
        Assert.Equal("SO-000002", second.GetProperty("number").GetString());
        using (var tech = world.Client("Operator")) Assert.Equal(HttpStatusCode.Forbidden, (await tech.PostAsJsonAsync("/api/service/orders", Body(a, "order-key-0003", new { itemId = pump, quantity = 1m, unitPrice = 1m }))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/orders", Body(a, "order-key-0004", new { itemId = pump, quantity = 0m, unitPrice = 1m }))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/orders", Body(a, "order-key-0005", new { itemId = 99999, quantity = 1m, unitPrice = 1m }))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/service/orders", Body(88888, "order-key-0006", new { itemId = pump, quantity = 1m, unitPrice = 1m }))).StatusCode);

        // lookup: the customer's portal orders AND real SAP orders, source always labelled; no cancelled SAP order, nothing of another customer
        var look = await Data(await admin.GetAsync($"/api/service/orders/lookup?customerId={a}"));
        var rows = look.GetProperty("orders").EnumerateArray().ToList();
        Assert.Equal(3, rows.Count);
        Assert.Equal(2, rows.Count(r => r.GetProperty("source").GetString() == "Portal"));
        var sap = rows.Single(r => r.GetProperty("source").GetString() == "SAP");
        Assert.Equal("SAP-900", sap.GetProperty("orderRef").GetString());
        Assert.Equal("Open", sap.GetProperty("status").GetString());
        Assert.Equal(1, (await Data(await admin.GetAsync($"/api/service/orders/lookup?customerId={b}"))).GetProperty("orders").GetArrayLength());   // other customer: only its own SAP order, none of the first customer's
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync("/api/service/orders/lookup?customerId=77777")).StatusCode);

        // lines: portal lines carry their Service item; SAP lines are matched to a Service item by code when one exists
        var pl = await Data(await admin.GetAsync($"/api/service/orders/Portal/{made.GetProperty("id").GetInt32()}"));
        Assert.Equal(2, pl.GetProperty("lines").GetArrayLength());
        var sl = await Data(await admin.GetAsync("/api/service/orders/SAP/50"));
        var lines = sl.GetProperty("lines").EnumerateArray().ToList();
        Assert.Equal(2, lines.Count);
        Assert.Equal(chiller, lines.Single(l => l.GetProperty("itemCode").GetString() == chillerCode).GetProperty("serviceItemId").GetInt32());
        Assert.Equal(JsonValueKind.Null, lines.Single(l => l.GetProperty("itemCode").GetString() == "NOSUCH").GetProperty("serviceItemId").ValueKind);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync("/api/service/orders/SAP/53")).StatusCode);   // a SAP order of someone who is not a Service customer is not exposed
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.GetAsync("/api/service/orders/Other/1")).StatusCode);

        // nothing in SAP was written; cancelling frees an unused order and an order with machines cannot be cancelled
        Assert.Equal(4, world.ScalarSap<int>("SELECT COUNT(*) FROM ORDR WHERE DocNum>=900"));   // only the four rows this test inserted: the portal wrote nothing
        Assert.Equal("Cancelled", (await Data(await admin.PostAsync($"/api/service/orders/{second.GetProperty("id").GetInt32()}/cancel", null))).GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync($"/api/service/orders/{second.GetProperty("id").GetInt32()}/cancel", null)).StatusCode);
        _ = pune;
    }
}
