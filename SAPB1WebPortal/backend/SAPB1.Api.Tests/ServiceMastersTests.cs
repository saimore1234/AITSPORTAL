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
        foreach (var category in new[] { "BeforeService", "AfterService" })
        {
            var form = Upload("Ticket", ticketId.ToString(), category, category + ".jpg", Image("jpeg"));
            form.Add(new StringContent(machineA.ToString()), "equipmentId");
            await Data(await tech.PostAsync("/api/service/attachments", form));
        }
        await Act(new { action = "Check out", version = await Ver(), latitude = 18.52, longitude = 73.85 });
        await Act(new { action = "Request OTP", version = await Ver() });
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
        await Act("Submit"); await Act("Approve");
        var preview = await Data(await admin.GetAsync($"/api/service/amc/{amcId}/schedule-preview"));
        Assert.Equal(4, preview.GetProperty("visits").GetInt32());           // quarterly, both machines on the same site and day → one visit each quarter
        Assert.Equal(8, preview.GetProperty("machineServices").GetInt32());
        Assert.Equal(0, world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisits WHERE AmcId=" + amcId));   // a preview writes nothing
        var made = await Data(await admin.PostAsync($"/api/service/amc/{amcId}/generate-schedule", null));
        Assert.Equal(4, made.GetProperty("visits").GetInt32());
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
}
