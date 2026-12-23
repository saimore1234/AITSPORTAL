using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using SkiaSharp;
using Xunit;
using SAPB1.Api.Services.SapWrites;

namespace SAPB1.Api.Tests;

/// <summary>
/// Service billing and payment end to end, over made-up portal tables and a fake invoice service (nothing reaches SAP, no message leaves the machine):
/// coverage per machine, the invoice handed to the existing A/R Invoice service exactly once, approval and failure handling, signed payment confirmation,
/// duplicate and partial payments, and the audit trail.
/// </summary>
[Collection("WhatsApp demo only")]
public class ServiceBillingTests
{
    const string Secret = "unit-test-webhook-secret-0123456789";

    sealed class FakeDocs : IDocumentCreateService
    {
        public int Calls, Fail; public string Status = "Created";
        public readonly Dictionary<string, WriteResultDto> ByKey = new();
        public readonly List<CreateDocumentDto> Created = new();
        public Task<WriteResultDto> CreateAsync(string module, string kind, CreateDocumentDto dto, string? key, CancellationToken ct = default)
        {
            lock (this)
            {
                Calls++;
                if (Assert_(module, kind) && Fail > 0) { Fail--; throw new WriteValidationException("SAP refused the invoice."); }
                if (key != null && ByKey.TryGetValue(key, out var done)) return Task.FromResult(done);
                Created.Add(dto);
                var r = new WriteResultDto { Kind = kind, Key = key ?? "", DocEntry = 1000 + Created.Count, DocNum = 7000 + Created.Count, Status = Status, Company = "AOPL" };
                if (key != null) ByKey[key] = r;
                return Task.FromResult(r);
            }
        }
        static bool Assert_(string module, string kind) { Assert.Equal("sales", module); Assert.Equal("invoices", kind); return true; }
        public Task<CopyFromDto> GetCopyFromAsync(string module, string kind, string baseKind, int baseEntry, CancellationToken ct = default) => throw new NotSupportedException();
    }

    sealed class Lab : IDisposable
    {
        public PpcApi World = new(); public FakeDocs Docs = new(); public WebApplicationFactory<Program> Host = null!;
        public HttpClient Admin = null!, Tech = null!, Anon = null!; public int Pune, Item, Spare, Customer; public string Site = "PUN"; int n;
        public void Dispose() { Admin.Dispose(); Tech.Dispose(); Anon.Dispose(); Host.Dispose(); World.Dispose(); }

        public HttpClient As(string role) { var c = Host.CreateClient(); c.DefaultRequestHeaders.Authorization = World.Client(role).DefaultRequestHeaders.Authorization; return c; }

        public async Task Start(bool realDocs = false)
        {
            World.InitServiceDemo(); World.AddExplorerColumns();
            World.ExecutePortal("IF NOT EXISTS(SELECT 1 FROM dbo.Users WHERE Username='operator-user') INSERT dbo.Users VALUES ('operator-user','Field operator',1)");
            World.ExecutePortal("IF NOT EXISTS(SELECT 1 FROM dbo.Users WHERE Username='administrator-user') INSERT dbo.Users VALUES ('administrator-user','Admin',1)");
            Host = World.Factory.WithWebHostBuilder(b =>
            {
                b.UseSetting("ServicePayments:WebhookSecret", Secret);
                if (!realDocs) b.ConfigureTestServices(s => { s.RemoveAll<IDocumentCreateService>(); s.AddSingleton<IDocumentCreateService>(Docs); });
            });
            Admin = As("Administrator"); Tech = As("Operator"); Anon = Host.CreateClient();
            Pune = (await Data(await Admin.PostAsJsonAsync("/api/service/regions", new { id = 0, version = 0, code = "PUNE", name = "Pune", branchCode = (string?)null, adminUser = "administrator-user", backupAdminUser = (string?)null, escalationUser = (string?)null,
                workStart = "09:00", workEnd = "18:00", weeklyOff = "Sun", active = true, areas = new object[] { new { country = "India", state = "Maharashtra", district = (string?)null, city = "Pune", postalCode = (string?)null, priority = 100 } } }))).GetProperty("id").GetInt32();
            Item = await NewItem("Chiller", false, 100m);
            Spare = await NewItem("Hose Pipe", true, 1m);
            await Data(await Admin.PostAsJsonAsync("/api/service/technicians", new { username = "operator-user", displayName = "Operator", mobile = "+919811111112", whatsApp = (string?)null, available = true, maxVisitsPerDay = 9, active = true, regionIds = new[] { Pune }, skills = new[] { "Chiller" } }));
            var code = World.ScalarPortal<string>("SELECT ItemCode FROM dbo.SvcItems WHERE Id=" + Spare);
            await Data(await Admin.PostAsJsonAsync("/api/service/stock/receipts", new { itemId = Spare, warehouse = "SVC", quantity = 200m, unitCost = 20m, note = "Opening", requestKey = "rcv-spare-open01" }));
            World.ExecutePortal($"UPDATE dbo.SvcItems SET SapItemCode='SAP-'+ItemCode WHERE Id={Item}");   // the machine's own item is a SAP item; the spare is portal stock (no SAP code of its own)
        }

        public async Task Settings(string mode = "Test", bool enabled = true, string modes = "Test", decimal? visit = null, decimal? tax = null, string? upi = null)
        {
            var r = await Admin.PutAsJsonAsync("/api/service/billing/settings", new
            {
                enabled, mode, currency = "INR", defaultTaxPercent = tax, defaultTaxCode = (string?)null, visitChargeItemCode = visit == null ? null : "VISIT", visitCharge = visit, labourItemCode = (string?)null, labourRatePerHour = (decimal?)null,
                serviceItemCode = (string?)null, spareItemCode = "SAP-SPARES", warehouse = "W1", paymentModes = modes, upiVpa = upi, upiPayee = upi == null ? null : "AITS Service", paymentLinkBase = "https://pay.example.test", paymentLinkHours = 48
            });
            Assert.True(r.IsSuccessStatusCode, await r.Content.ReadAsStringAsync());
        }

        async Task<int> NewItem(string name, bool spare, decimal serviceCharge) => (await Data(await Admin.PostAsJsonAsync("/api/service/items", new
        {
            id = 0, version = 0, name, sapItemCode = (string?)null, itemGroup = "G", category = spare ? "Spare" : "Chiller", brand = "B", manufacturer = "B", model = "M1", description = "d", specifications = "s",
            capacity = "1", uom = "Nos", tracksSerial = true, tracksBatch = false, warrantyMonths = 12, amcMonths = 12, pmFrequency = "Quarterly", installRequired = false, serviceable = true,
            isSparePart = spare, purchaseCost = 1m, sellingPrice = 50m, serviceCharge, hsnSac = "8418", taxPercent = 18m, checklistTemplate = "Check gas", active = true
        }))).GetProperty("id").GetInt32();

        /// <summary>A customer with one site and the given machines. coverage: none | amc | amc-excl-spare | amc-expired | warranty.</summary>
        public async Task<(int customer, int[] machines)> Customer_(string name, string[] coverage, string mobile, bool linkedToSap = true)
        {
            n++;
            var site = "S" + n;
            var cust = (await Data(await Admin.PostAsJsonAsync("/api/service/customers", new { id = 0, version = 0, name, category = "Company", billingAddress = "Bill", gstin = "", pan = "", terms = "", active = true,
                sites = new[] { new { site = "Site " + site, code = site, contact = "C", address = "Road", phone = mobile, whatsApp = mobile, email = (string?)null, city = "Pune", region = "Maharashtra", country = "India", postalCode = "411001" } }, whatsAppConsent = true }))).GetProperty("id").GetInt32();
            if (linkedToSap) World.ExecutePortal($"UPDATE dbo.SvcCustomers SET SapCardCode='C-{n:D5}' WHERE Id={cust}");
            Site = site; Customer = cust;
            var machines = new List<int>();
            for (int i = 0; i < coverage.Length; i++)
            {
                var m = (await Data(await Admin.PostAsJsonAsync("/api/service/equipment", new { customerId = cust, siteCode = site, itemId = Item, serial = $"{name[..2]}-{n}-{i}", subLocation = "", invoiceRef = "", salesOrderRef = (string?)null, manufactureDate = (string?)null,
                    purchaseDate = (string?)null, installDate = "2020-03-15", commissionDate = (string?)null, warrantyStart = "2020-03-15", warrantyEnd = "2021-03-15", installedBy = "", latitude = (double?)null, longitude = (double?)null, condition = "New" }))).GetProperty("id").GetInt32();
                machines.Add(m);
                switch (coverage[i])
                {
                    case "warranty": World.ExecutePortal($"UPDATE dbo.SvcAssets SET WarrantyStart='20200101',WarrantyEnd='20991231' WHERE Id={m}"); break;
                    case "amc": case "amc-excl-spare": case "amc-expired":
                        var end = coverage[i] == "amc-expired" ? "20210101" : "20991231"; var status = coverage[i] == "amc-expired" ? "Expired" : "Active"; var excl = coverage[i] == "amc-excl-spare" ? "'" + World.ScalarPortal<string>("SELECT ItemCode FROM dbo.SvcItems WHERE Id=" + Spare) + "'" : "NULL";
                        World.ExecutePortal($@"INSERT dbo.SvcAmcContracts(Company,AmcNumber,CustomerId,SiteCode,ContractType,Status,StartDate,EndDate,Frequency,CreatedBy) VALUES('AOPL','AMC-{n}-{i}',{cust},'{site}','Comprehensive','{status}','20200101','{end}','Quarterly','t');
                            INSERT dbo.SvcAmcEquipment(Company,AmcId,AssetId,Coverage,ExcludedSpares,Active) SELECT 'AOPL',Id,{m},'Comprehensive',{excl},1 FROM dbo.SvcAmcContracts WHERE AmcNumber='AMC-{n}-{i}'");
                        break;
                }
            }
            return (cust, machines.ToArray());
        }

        public async Task<int> Ticket(int cust, int[] machines, string kind = "Breakdown")
        {
            var created = await Data(await Admin.PostAsJsonAsync("/api/service/tickets", new { customerId = cust, siteCode = Site, equipmentIds = machines, category = kind, subcategory = (string?)null, priority = "High", description = "Not cooling properly", preferredDate = (string?)null, contactName = (string?)null, contactPhone = (string?)null }));
            return created.GetProperty("id").GetInt32();
        }

        public async Task<int> Ver(int id) => (await Data(await Admin.GetAsync("/api/service"))).GetProperty("calls").EnumerateArray().First(c => c.GetProperty("id").GetInt32() == id).GetProperty("version").GetInt32();
        public async Task<HttpResponseMessage> Try(HttpClient who, int id, string action, object? extra = null)
        {
            var body = new Dictionary<string, object?> { ["action"] = action, ["version"] = await Ver(id) };
            if (extra != null) foreach (var p in extra.GetType().GetProperties()) body[p.Name] = p.GetValue(extra);
            return await who.PostAsJsonAsync($"/api/service/{id}/action", body);
        }
        public async Task Act(int id, string action, object? extra = null) => await Data(await Try(Tech, id, action, extra));

        /// <summary>Work the call to the point just before the closing code is requested. parts: quantity of the spare fitted on the first machine (0 = none).</summary>
        public async Task Work(int id, int[] machines, decimal parts = 0)
        {
            var v = await Ver(id);
            await Data(await Admin.PostAsJsonAsync($"/api/service/{id}/action", new { action = "Assign", version = v, technician = "operator-user", mobile = "+919811111112" }));
            await Act(id, "Accept");
            var lines = (await Data(await Tech.GetAsync($"/api/service/{id}"))).GetProperty("lines").EnumerateArray().ToArray();
            foreach (var line in lines) await Photo(id, line.GetProperty("id").GetInt32(), "BeforeService");
            await Act(id, "Check in", new { latitude = 18.52, longitude = 73.85 });
            if (parts > 0)
                await Data(await Tech.PostAsJsonAsync($"/api/service/{id}/parts", new { source = "Portal", itemId = Spare, sapItemCode = (string?)null, warehouse = "SVC", quantity = parts, assetId = machines[0], oldSerial = (string?)null, newSerial = (string?)null,
                    reason = "Worn out", requestKey = "part-" + id + "-0001", issue = true }));
            foreach (var m in machines)
            {
                await Data(await Tech.PostAsJsonAsync($"/api/service/{id}/inspection", new { assetId = m, observed = "Fault", rootCause = "Wear", workPerformed = "Repaired", result = "Serviced", followUp = (string?)null, checklist = new[] { new { item = "Check gas", result = "Pass", note = (string?)null } }, version = 0 }));
                await Photo(id, m, "AfterService");
            }
            await Act(id, "Check out", new { latitude = 18.52, longitude = 73.85 });
        }

        async Task Photo(int id, int machine, string category)
        {
            using var bmp = new SKBitmap(1200, 800); bmp.Erase(SKColors.SteelBlue); using var img = SKImage.FromBitmap(bmp); using var data = img.Encode(SKEncodedImageFormat.Jpeg, 90);
            using var form = new MultipartFormDataContent { { new StringContent("Ticket"), "entityType" }, { new StringContent(id.ToString()), "entityId" }, { new StringContent(category), "category" } };
            var file = new ByteArrayContent(data.ToArray()); file.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("image/jpeg"); form.Add(file, "files", category + ".jpg");
            form.Add(new StringContent(machine.ToString()), "equipmentId");
            await Data(await Tech.PostAsync("/api/service/attachments", form));
        }

        /// <summary>Request the code, then verify it. Returns the HTTP status of the verification.</summary>
        public async Task<HttpResponseMessage> Close(int id, bool verifyTwice = false)
        {
            var otp = World.Phones.Inbox.Last(m => m.Event == "Verification" && m.Code != null && m.Text.Contains("")).Code!;   // check-out already issued the code
            var first = await Try(Tech, id, "Verify", new { otp });
            if (verifyTwice) await Try(Tech, id, "Verify", new { otp });
            return first;
        }

        public async Task<JsonElement> Billing(int id) => await Data(await Admin.GetAsync($"/api/service/{id}/billing"));
        public decimal Scalar(string sql) => World.ScalarPortal<decimal>(sql);

        public async Task<HttpResponseMessage> Notify(string token, string txn, decimal amount, string reference, string status = "captured", string currency = "INR", string? signWith = null)
        {
            var body = JsonSerializer.Serialize(new { token, txnId = txn, amount, currency, reference, status });
            var sig = Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(signWith ?? Secret), Encoding.UTF8.GetBytes(body))).ToLowerInvariant();
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/service-payments/webhook/Test") { Content = new StringContent(body, Encoding.UTF8, "application/json") };
            req.Headers.Add("X-Signature", sig);
            return await Anon.SendAsync(req);
        }
    }

    static async Task<JsonElement> Data(HttpResponseMessage r)
    {
        var text = await r.Content.ReadAsStringAsync();
        Assert.True(r.IsSuccessStatusCode, text);
        return JsonDocument.Parse(text).RootElement.GetProperty("data");
    }

    // ------------------------------------------------------------------ A-F: charges and coverage

    [Fact]
    public async Task Coverage_decides_what_is_billed_for_every_machine_and_line()
    {
        using var lab = new Lab(); await lab.Start(); await lab.Settings("Test", tax: null, visit: null);

        // A. fully covered by a comprehensive AMC: nothing to pay, no invoice, and the call still closes
        var (ca, ma) = await lab.Customer_("Alpha", ["amc"], "+919800000041");
        var ta = await lab.Ticket(ca, ma); await lab.Work(ta, ma, parts: 1);
        var estA = await Data(await lab.Tech.PostAsync($"/api/service/{ta}/billing/estimate", null));
        Assert.Equal("NoPaymentRequired", estA.GetProperty("status").GetString());
        Assert.Equal(0m, estA.GetProperty("total").GetDecimal());
        Assert.True((await lab.Close(ta)).IsSuccessStatusCode);
        Assert.Equal("Closed", lab.World.ScalarPortal<string>("SELECT State FROM dbo.SvcVisits WHERE Id=" + ta));
        var a = await lab.Billing(ta);
        Assert.Equal("NoPaymentRequired", a.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, a.GetProperty("invoice").ValueKind);
        Assert.Equal(0, lab.Docs.Calls);
        Assert.Equal(0m, lab.Scalar("SELECT COUNT(*) FROM dbo.SvcBilling WHERE InvoiceRef IS NOT NULL"));

        // E. warranty: no charge either
        var (ce, me) = await lab.Customer_("Echo", ["warranty"], "+919800000042");
        var te = await lab.Ticket(ce, me); await lab.Work(te, me, parts: 1); await lab.Close(te);
        Assert.Equal("NoPaymentRequired", (await lab.Billing(te)).GetProperty("status").GetString());

        // D / C. no AMC, and an expired AMC: the whole call is billed (service 100 + 2 spares at 50 = 200, plus 18% = 236)
        foreach (var (name, cov, mobile) in new[] { ("Delta", "none", "+919800000043"), ("Charlie", "amc-expired", "+919800000044") })
        {
            var (c, m) = await lab.Customer_(name, [cov], mobile);
            var t = await lab.Ticket(c, m); await lab.Work(t, m, parts: 2);
            var est = await Data(await lab.Tech.PostAsync($"/api/service/{t}/billing/estimate", null));
            Assert.Equal(236m, est.GetProperty("total").GetDecimal());        // shown before the code is asked for
            await lab.Close(t);
            var b = await lab.Billing(t);
            Assert.Equal("Invoiced", b.GetProperty("status").GetString());
            Assert.Equal(236m, b.GetProperty("invoice").GetProperty("total").GetDecimal());
            Assert.Equal(236m, b.GetProperty("outstanding").GetDecimal());
            Assert.Equal("Unpaid", b.GetProperty("paymentStatus").GetString());
            Assert.Equal(1, (int)lab.Scalar($"SELECT COUNT(*) FROM dbo.PortalDocumentDrafts WHERE CreatedBy='service-billing' AND RequestKey='SVCINV-{t}' AND Kind='invoices' AND Payload LIKE '%TEST-INV-%'"));   // the invoice shows in Sales > A/R Invoices > portal drafts
            Assert.StartsWith("TEST-INV-", b.GetProperty("invoice").GetProperty("reference").GetString());   // simulated: never a real invoice number
        }

        // B. active AMC that EXCLUDES the spare: the service is covered, only the excluded spare is invoiced (2 x 50 + 18% = 118)
        var (cb, mb) = await lab.Customer_("Bravo", ["amc-excl-spare"], "+919800000045");
        var tb = await lab.Ticket(cb, mb); await lab.Work(tb, mb, parts: 2); await lab.Close(tb);
        var bb = await lab.Billing(tb);
        Assert.Equal(118m, bb.GetProperty("invoice").GetProperty("total").GetDecimal());
        Assert.Equal(100m, bb.GetProperty("covered").GetDecimal());                                       // the service charge that the AMC waived
        var lines = bb.GetProperty("lines").EnumerateArray().ToList();
        Assert.True(lines.First(l => l.GetProperty("kind").GetString() == "Service").GetProperty("covered").GetBoolean());
        Assert.False(lines.First(l => l.GetProperty("kind").GetString() == "Part").GetProperty("covered").GetBoolean());

        // F. several machines, different cover: AMC, warranty and nothing. Only the uncovered machine's service is billed (100 + 18%)
        var (cf, mf) = await lab.Customer_("Foxtrot", ["amc", "warranty", "none"], "+919800000046");
        var tf = await lab.Ticket(cf, mf); await lab.Work(tf, mf); await lab.Close(tf);
        var f = await lab.Billing(tf);
        Assert.Equal(118m, f.GetProperty("invoice").GetProperty("total").GetDecimal());
        var service = f.GetProperty("lines").EnumerateArray().Where(l => l.GetProperty("kind").GetString() == "Service").ToList();
        Assert.Equal(3, service.Count);
        Assert.Equal(new[] { "AMC", "Chargeable", "Warranty" }, service.Select(l => l.GetProperty("coverage").GetString()!).OrderBy(x => x).ToArray());
        Assert.Equal(1, service.Count(l => !l.GetProperty("covered").GetBoolean()));
    }

    [Fact]
    public async Task Missing_price_tax_or_sap_link_is_flagged_for_review_and_never_charged()
    {
        using var lab = new Lab(); await lab.Start(); await lab.Settings("Test");
        // an item with no service charge and no tax percent: ambiguous, so nobody is charged automatically
        lab.World.ExecutePortal($"UPDATE dbo.SvcItems SET ServiceCharge=NULL WHERE Id={lab.Item}");
        var (c, m) = await lab.Customer_("Gamma", ["none"], "+919800000051");
        var t = await lab.Ticket(c, m); await lab.Work(t, m);
        await lab.Close(t);
        var b = await lab.Billing(t);
        Assert.Equal("ReviewRequired", b.GetProperty("status").GetString());
        Assert.Contains("No price", b.GetProperty("review").GetString());
        Assert.Equal(JsonValueKind.Null, b.GetProperty("invoice").ValueKind);
        Assert.Equal("Closed", lab.World.ScalarPortal<string>("SELECT State FROM dbo.SvcVisits WHERE Id=" + t));   // a billing problem never reopens the call
        Assert.Equal(0, lab.Docs.Calls);
        // payment cannot be started on it
        Assert.Equal(HttpStatusCode.Conflict, (await lab.Tech.PostAsJsonAsync($"/api/service/{t}/billing/pay", new { mode = "Test" })).StatusCode);
        // after the price is fixed an authorised person recalculates and the invoice is created
        lab.World.ExecutePortal($"UPDATE dbo.SvcItems SET ServiceCharge=100 WHERE Id={lab.Item}");
        Assert.Equal(HttpStatusCode.Forbidden, (await lab.Tech.PostAsync($"/api/service/{t}/billing/recalculate", null)).StatusCode);
        var again = await Data(await lab.Admin.PostAsync($"/api/service/{t}/billing/recalculate", null));
        Assert.Equal("Invoiced", again.GetProperty("status").GetString());

        // live mode: a customer that is not linked to a SAP business partner is reviewed, not invoiced
        await lab.Settings("Live", modes: "UpiQr", upi: "merchant@bank");
        var (c2, m2) = await lab.Customer_("Hotel", ["none"], "+919800000052", linkedToSap: false);
        var t2 = await lab.Ticket(c2, m2); await lab.Work(t2, m2); await lab.Close(t2);
        var b2 = await lab.Billing(t2);
        Assert.Equal("ReviewRequired", b2.GetProperty("status").GetString());
        Assert.Contains("SAP business partner", b2.GetProperty("review").GetString());
    }

    // ------------------------------------------------------------------ I, L, M: the invoice handed to the existing service

    [Fact]
    public async Task One_billing_event_creates_one_invoice_through_the_existing_service_even_when_repeated()
    {
        using var lab = new Lab(); await lab.Start(); await lab.Settings("Live", modes: "UpiQr", upi: "merchant@bank");
        var (c, m) = await lab.Customer_("India", ["none"], "+919800000061");
        var t = await lab.Ticket(c, m); await lab.Work(t, m, parts: 2);

        // I. the closing code submitted twice, then a manual retry: one invoice
        Assert.True((await lab.Close(t, verifyTwice: true)).IsSuccessStatusCode);
        Assert.Equal(1, lab.Docs.Created.Count);
        var b = await lab.Billing(t);
        Assert.Equal("Invoiced", b.GetProperty("status").GetString());
        Assert.Equal(7001, b.GetProperty("invoice").GetProperty("docNum").GetInt32());                   // the number comes from the existing service, not from us
        Assert.Equal(1001, b.GetProperty("invoice").GetProperty("docEntry").GetInt32());
        await Data(await lab.Admin.PostAsync($"/api/service/{t}/billing/invoice/retry", null));
        Assert.Equal(1, lab.Docs.Created.Count);
        var dto = lab.Docs.Created[0];
        Assert.Equal("C-00001", dto.CardCode);
        Assert.Contains("Service call", dto.Remarks);
        Assert.Equal(2, dto.Lines.Count);                                                                // service charge + spare
        Assert.All(dto.Lines, l => Assert.StartsWith("SAP-", l.ItemCode));
        Assert.Contains(dto.Lines, l => l.ItemCode == "SAP-SPARES");                                      // portal spares ride on the configured spares item
        Assert.Contains(dto.Lines, l => l.Quantity == 2m && l.UnitPrice == 50m);
        Assert.Contains("stock already issued", string.Join(" ", dto.Lines.Select(l => l.Description)));  // the invoice line is not a second stock deduction
        Assert.Equal(1m, lab.Scalar($"SELECT COUNT(*) FROM dbo.SvcStockMovements WHERE ItemId={lab.Spare} AND Quantity<0"));   // portal stock left once, when the part was issued
        // both directions of the document link
        var link = await Data(await lab.Admin.GetAsync("/api/service/billing/by-invoice/1001"));
        Assert.True(link.GetProperty("found").GetBoolean()); Assert.Equal(t, link.GetProperty("id").GetInt32());
        Assert.False((await Data(await lab.Admin.GetAsync("/api/service/billing/by-invoice/4242"))).GetProperty("found").GetBoolean());
    }

    [Fact]
    public async Task Approval_pending_blocks_collection_and_a_failed_invoice_can_be_retried()
    {
        using var lab = new Lab(); await lab.Start(); await lab.Settings("Live", modes: "UpiQr", upi: "merchant@bank");

        // L. the invoice goes to approval: shown as pending, and no money can be collected until it is final
        lab.Docs.Status = "Pending approval";
        var (c, m) = await lab.Customer_("Juliet", ["none"], "+919800000071");
        var t = await lab.Ticket(c, m); await lab.Work(t, m); await lab.Close(t);
        Assert.Equal("PendingApproval", (await lab.Billing(t)).GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await lab.Tech.PostAsJsonAsync($"/api/service/{t}/billing/pay", new { mode = "UpiQr" })).StatusCode);

        // M. the invoice service refuses once, the call stays closed, and a controlled retry succeeds exactly once
        lab.Docs.Status = "Created"; lab.Docs.Fail = 1;
        var (c2, m2) = await lab.Customer_("Kilo", ["none"], "+919800000072");
        var t2 = await lab.Ticket(c2, m2); await lab.Work(t2, m2); await lab.Close(t2);
        var failed = await lab.Billing(t2);
        Assert.Equal("Failed", failed.GetProperty("status").GetString());
        Assert.Contains("refused", failed.GetProperty("error").GetString());
        Assert.Equal("Closed", lab.World.ScalarPortal<string>("SELECT State FROM dbo.SvcVisits WHERE Id=" + t2));
        Assert.Equal(HttpStatusCode.Forbidden, (await lab.Tech.PostAsync($"/api/service/{t2}/billing/invoice/retry", null)).StatusCode);   // only an authorised person retries
        var retried = await Data(await lab.Admin.PostAsync($"/api/service/{t2}/billing/invoice/retry", null));
        Assert.Equal("Invoiced", retried.GetProperty("status").GetString());
        Assert.Equal(1, lab.Docs.Created.Count(d => d.CardCode == "C-00002"));
        Assert.True(lab.Scalar($"SELECT COUNT(*) FROM dbo.SvcBillingAudit WHERE VisitId={t2} AND Event='Invoiced'") == 1);

        // with SAP posting switched off (the real service) the prepared invoice is held, never lost
        using var held = new Lab(); await held.Start(realDocs: true); await held.Settings("Live", modes: "UpiQr", upi: "merchant@bank");
        var (c3, m3) = await held.Customer_("Lima", ["none"], "+919800000073");
        var t3 = await held.Ticket(c3, m3); await held.Work(t3, m3); await held.Close(t3);
        var h = await held.Billing(t3);
        Assert.Equal("InvoicePending", h.GetProperty("status").GetString());
        Assert.Contains("switched off", h.GetProperty("error").GetString(), StringComparison.OrdinalIgnoreCase);
        Assert.NotEqual(0, held.World.ScalarPortal<int>($"SELECT LEN(InvoiceDraft) FROM dbo.SvcBilling WHERE VisitId={t3}"));
    }

    // ------------------------------------------------------------------ G, H, J, K, N: payment

    [Fact]
    public async Task Payment_is_confirmed_only_by_a_signed_matching_notification_once_and_never_beyond_the_balance()
    {
        using var lab = new Lab(); await lab.Start(); await lab.Settings("Test", modes: "Test");
        var (c, m) = await lab.Customer_("Mike", ["none"], "+919800000081");
        var t = await lab.Ticket(c, m); await lab.Work(t, m, parts: 2); await lab.Close(t);
        var invoice = (await lab.Billing(t)).GetProperty("invoice").GetProperty("reference").GetString()!;

        // initiating: the balance is the invoice's, a unique token and QR exist, and the WhatsApp text, QR image and invoice are queued once each
        var before = lab.World.Phones.Inbox.Count;
        var p = await Data(await lab.Tech.PostAsJsonAsync($"/api/service/{t}/billing/pay", new { mode = "Test" }));
        Assert.Equal(236m, p.GetProperty("amount").GetDecimal());
        var token = p.GetProperty("token").GetString()!;
        Assert.Equal(32, token.Length);
        Assert.StartsWith("https://pay.example.test/pay/", p.GetProperty("link").GetString());
        var sent = lab.World.Phones.Inbox.Skip(before).ToList();
        Assert.Contains(sent, s => s.Event == "PaymentRequest" && s.Attachment!.StartsWith("qr:") && s.Text.Contains("236.00") && s.Text.Contains(invoice) && s.Text.Contains(token));
        Assert.Contains(sent, s => s.Event == "PaymentInvoice" && s.Attachment == $"invoice:{t}");
        var qr = await lab.Tech.GetAsync($"/api/service/{t}/billing/qr.png");
        Assert.Equal("image/png", qr.Content.Headers.ContentType!.MediaType);
        Assert.Equal(new byte[] { 0x89, 0x50, 0x4E, 0x47 }, (await qr.Content.ReadAsByteArrayAsync()).Take(4).ToArray());
        var pdf = await lab.Tech.GetAsync($"/api/service/{t}/billing/invoice.pdf");
        Assert.Equal("%PDF", Encoding.ASCII.GetString((await pdf.Content.ReadAsByteArrayAsync()).Take(4).ToArray()));

        // the notification must be signed, must name this invoice, this currency and a sane amount
        Assert.Equal(HttpStatusCode.Unauthorized, (await lab.Notify(token, "T-1", 236m, invoice, signWith: "another-secret-another-secret-12")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await lab.Notify(token, "T-1", 236m, "SOMEONE-ELSE")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await lab.Notify(token, "T-1", 236m, invoice, currency: "USD")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await lab.Notify(token, "T-1", 300m, invoice)).StatusCode);        // more than the balance
        Assert.Equal(0m, (await lab.Billing(t)).GetProperty("received").GetDecimal());

        // H. a failed attempt leaves the invoice unpaid and can be retried with a new request
        Assert.True((await lab.Notify(token, "T-FAIL", 236m, invoice, status: "failed")).IsSuccessStatusCode);
        Assert.Equal("Unpaid", (await lab.Billing(t)).GetProperty("paymentStatus").GetString());
        var retry = await Data(await lab.Tech.PostAsJsonAsync($"/api/service/{t}/billing/pay", new { mode = "Test" }));
        token = retry.GetProperty("token").GetString()!;

        // K. a part payment: balance drops, status Partly paid, the same request can still be used
        Assert.True((await lab.Notify(token, "T-PART", 100m, invoice)).IsSuccessStatusCode);
        var part = await lab.Billing(t);
        Assert.Equal("PartlyPaid", part.GetProperty("paymentStatus").GetString());
        Assert.Equal(136m, part.GetProperty("outstanding").GetDecimal());

        // J. the same gateway transaction delivered twice is processed once
        Assert.Equal("Duplicate", (await Data(await lab.Notify(token, "T-PART", 100m, invoice))).GetProperty("result").GetString());
        Assert.Equal(100m, (await lab.Billing(t)).GetProperty("received").GetDecimal());
        Assert.Equal(1m, lab.Scalar("SELECT COUNT(*) FROM dbo.SvcPayments WHERE TxnId='T-PART'"));

        // G. the rest: Paid, a receipt exists, the simulated incoming payment is referenced, and a receipt message is queued
        var inbox = lab.World.Phones.Inbox.Count;
        Assert.True((await lab.Notify(token, "T-REST", 136m, invoice)).IsSuccessStatusCode);
        var paid = await lab.Billing(t);
        Assert.Equal("Paid", paid.GetProperty("paymentStatus").GetString());
        Assert.Equal(0m, paid.GetProperty("outstanding").GetDecimal());
        var pay = paid.GetProperty("payments").EnumerateArray().First(x => x.GetProperty("txnId").GetString() == "T-REST");
        Assert.StartsWith("RCP-", pay.GetProperty("receiptNo").GetString());
        Assert.StartsWith("TEST-RCT-", pay.GetProperty("incomingPayment").GetString());
        Assert.Contains(lab.World.Phones.Inbox.Skip(inbox), s => s.Event == "PaymentReceipt" && s.Attachment!.StartsWith("receipt:"));
        var rec = await lab.Tech.GetAsync($"/api/service/billing/receipts/{pay.GetProperty("id").GetInt64()}.pdf");
        Assert.Equal("%PDF", Encoding.ASCII.GetString((await rec.Content.ReadAsByteArrayAsync()).Take(4).ToArray()));
        // nothing more can be collected, and a late duplicate is harmless
        Assert.Equal(HttpStatusCode.Conflict, (await lab.Tech.PostAsJsonAsync($"/api/service/{t}/billing/pay", new { mode = "Test" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await lab.Notify(token, "T-LATE", 10m, invoice)).StatusCode);
        Assert.Equal(236m, (await lab.Billing(t)).GetProperty("received").GetDecimal());
        Assert.True(lab.Scalar($"SELECT COUNT(*) FROM dbo.SvcBillingAudit WHERE VisitId={t} AND Event IN ('PaymentVerified','PaymentInitiated','PaymentFailed')") >= 5);
    }

    [Fact]
    public async Task Cash_and_direct_upi_wait_for_a_different_person_in_accounts_and_the_customer_sees_only_their_own()
    {
        using var lab = new Lab(); await lab.Start(); await lab.Settings("Live", modes: "UpiQr,Cash", upi: "merchant@bank");
        var (c, m) = await lab.Customer_("November", ["none"], "+919800000091");
        var t = await lab.Ticket(c, m); await lab.Work(t, m); await lab.Close(t);
        // the UPI QR carries the configured company UPI id and the exact balance; nothing is hard-coded
        var p = await Data(await lab.Tech.PostAsJsonAsync($"/api/service/{t}/billing/pay", new { mode = "UpiQr" }));
        Assert.Equal(118m, p.GetProperty("amount").GetDecimal());
        Assert.StartsWith("upi://pay?pa=merchant%40bank", p.GetProperty("upiUri").GetString());
        Assert.Contains("am=118.00", p.GetProperty("upiUri").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await lab.Tech.PostAsJsonAsync($"/api/service/{t}/billing/pay", new { mode = "Test" })).StatusCode);   // test payments are off in live mode
        Assert.Equal(HttpStatusCode.Conflict, (await lab.Tech.PostAsJsonAsync($"/api/service/{t}/billing/pay", new { mode = "Gateway" })).StatusCode);   // no gateway connected
        Assert.Equal(HttpStatusCode.Forbidden, (await lab.Anon.PostAsync($"/api/service-payments/test-pay/{p.GetProperty("token").GetString()}", null)).StatusCode);   // the test shortcut never settles a real request

        // a recorded UTR or cash receipt is NOT money received
        var rec = await Data(await lab.Tech.PostAsJsonAsync($"/api/service/{t}/billing/payments/record", new { mode = "UpiQr", amount = 118m, reference = "UTR123456789" }));
        Assert.Equal("AwaitingVerification", rec.GetProperty("status").GetString());
        var b = await lab.Billing(t);
        Assert.Equal(0m, b.GetProperty("received").GetDecimal());
        Assert.Equal("AwaitingVerification", b.GetProperty("paymentStatus").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await lab.Tech.PostAsJsonAsync($"/api/service/{t}/billing/payments/record", new { mode = "UpiQr", amount = 118m, reference = "UTR123456789" })).StatusCode);   // same reference twice
        Assert.Equal(HttpStatusCode.BadRequest, (await lab.Tech.PostAsJsonAsync($"/api/service/{t}/billing/payments/record", new { mode = "Cash", amount = 500m, reference = "CASH-1" })).StatusCode);          // more than the balance
        var pid = rec.GetProperty("id").GetInt64();
        Assert.Equal(HttpStatusCode.Forbidden, (await lab.Tech.PostAsync($"/api/service/billing/payments/{pid}/verify", null)).StatusCode);                 // the technician cannot verify
        // the person who recorded it cannot verify it either
        using var recorder = lab.As("Administrator");
        var recordedByAdmin = await Data(await recorder.PostAsJsonAsync($"/api/service/{t}/billing/payments/record", new { mode = "Cash", amount = 18m, reference = "CASH-ADM" }));
        Assert.Equal(HttpStatusCode.Forbidden, (await recorder.PostAsync($"/api/service/billing/payments/{recordedByAdmin.GetProperty("id").GetInt64()}/verify", null)).StatusCode);
        using var accounts = lab.As("ServiceAccounts");
        Assert.Equal("Rejected", (await Data(await accounts.PostAsync($"/api/service/billing/payments/{recordedByAdmin.GetProperty("id").GetInt64()}/reject", null))).GetProperty("status").GetString());
        Assert.Equal("Verified", (await Data(await accounts.PostAsync($"/api/service/billing/payments/{pid}/verify", null))).GetProperty("status").GetString());
        var after = await lab.Billing(t);
        Assert.Equal(118m, after.GetProperty("received").GetDecimal());
        Assert.Equal("Paid", after.GetProperty("paymentStatus").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await accounts.PostAsync($"/api/service/billing/payments/{pid}/verify", null)).StatusCode);       // decided once
    }

    [Fact]
    public async Task Customer_sees_payment_status_independently_of_service_status_and_cannot_see_others()
    {
        using var lab = new Lab(); await lab.Start(); await lab.Settings("Test", modes: "Test");
        var (c, m) = await lab.Customer_("Oscar", ["none"], "+919800000101");
        var t = await lab.Ticket(c, m); await lab.Work(t, m); await lab.Close(t);
        var (c2, m2) = await lab.Customer_("Papa", ["none"], "+919800000102");
        var t2 = await lab.Ticket(c2, m2); await lab.Work(t2, m2); await lab.Close(t2);

        async Task<string> SignIn(string mobile)
        {
            var before = lab.World.Phones.Inbox.Count;
            await Data(await lab.Anon.PostAsJsonAsync("/api/customer-portal/otp/request", new { company = "AOPL", mobile }));
            var code = lab.World.Phones.Inbox.Skip(before).First(x => x.Event == "Login").Code;
            return (await Data(await lab.Anon.PostAsJsonAsync("/api/customer-portal/otp/verify", new { company = "AOPL", mobile, code }))).GetProperty("token").GetString()!;
        }
        HttpRequestMessage Req(HttpMethod method, string url, string token) { var r = new HttpRequestMessage(method, url); r.Headers.Add("X-Customer-Session", token); return r; }
        var token = await SignIn("+919800000101");
        var view = await Data(await lab.Anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{t}/billing", token)));
        Assert.Equal(118m, view.GetProperty("outstanding").GetDecimal());
        Assert.Equal("Unpaid", view.GetProperty("paymentStatus").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await lab.Anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{t2}/billing", token))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await lab.Anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{t2}/invoice.pdf", token))).StatusCode);
        var pdf = await lab.Anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{t}/invoice.pdf", token));
        Assert.Equal("%PDF", Encoding.ASCII.GetString((await pdf.Content.ReadAsByteArrayAsync()).Take(4).ToArray()));
        var now = await Data(await lab.Anon.SendAsync(Req(HttpMethod.Post, $"/api/customer-portal/tickets/{t}/pay", token)));
        Assert.Equal(118m, now.GetProperty("amount").GetDecimal());
        Assert.False(now.GetProperty("messageQueued").GetBoolean());                                    // the customer is already here: no WhatsApp is sent
        // test mode: the pay page's simulated payment settles it
        var link = await Data(await lab.Anon.GetAsync($"/api/service-payments/link/{now.GetProperty("token").GetString()}"));
        Assert.True(link.GetProperty("testable").GetBoolean());
        Assert.True((await lab.Anon.PostAsync($"/api/service-payments/test-pay/{now.GetProperty("token").GetString()}", null)).IsSuccessStatusCode);
        var after = await Data(await lab.Anon.SendAsync(Req(HttpMethod.Get, $"/api/customer-portal/tickets/{t}/billing", token)));
        Assert.Equal("Paid", after.GetProperty("paymentStatus").GetString());
        Assert.Equal("Closed", lab.World.ScalarPortal<string>("SELECT State FROM dbo.SvcVisits WHERE Id=" + t));   // service status is untouched by payment
        // KPIs from real rows
        var kpi = (await Data(await lab.Admin.GetAsync("/api/service/billing/summary"))).GetProperty("kpi");
        Assert.Equal(2, kpi.GetProperty("invoices").GetInt32());
        Assert.Equal(236m, kpi.GetProperty("billed").GetDecimal());
        Assert.Equal(118m, kpi.GetProperty("received").GetDecimal());
        Assert.Equal(118m, kpi.GetProperty("outstanding").GetDecimal());
    }

    // ------------------------------------------------------------------ N: delivery failure and resend, and safety switches

    [Fact]
    public async Task Billing_stays_off_until_enabled_and_a_failed_whatsapp_can_be_resent_without_duplicating_the_request()
    {
        using var lab = new Lab(); await lab.Start();
        // billing not enabled: nothing changes for existing customers
        var (c, m) = await lab.Customer_("Quebec", ["none"], "+919800000111");
        var t = await lab.Ticket(c, m); await lab.Work(t, m); await lab.Close(t);
        Assert.False((await lab.Billing(t)).GetProperty("enabled").GetBoolean());
        Assert.Equal(0m, lab.Scalar("SELECT COUNT(*) FROM dbo.SvcBilling"));
        Assert.Equal(HttpStatusCode.Forbidden, (await lab.Tech.PutAsJsonAsync("/api/service/billing/settings", new { enabled = true })).StatusCode);

        await lab.Settings("Test", modes: "Test");
        var (c2, m2) = await lab.Customer_("Romeo", ["none"], "+919800000112");
        var t2 = await lab.Ticket(c2, m2); await lab.Work(t2, m2); await lab.Close(t2);
        var first = await Data(await lab.Tech.PostAsJsonAsync($"/api/service/{t2}/billing/pay", new { mode = "Test" }));
        // the same message queued twice carries the same de-duplication key, so there is one of each; the resend is a new request with a new link
        Assert.Equal(1m, lab.Scalar($"SELECT COUNT(*) FROM dbo.SvcMessages WHERE VisitId={t2} AND Event='PaymentRequest' AND Channel='WhatsApp'"));
        var resend = await Data(await lab.Tech.PostAsync($"/api/service/{t2}/billing/resend", null));
        Assert.NotEqual(first.GetProperty("token").GetString(), resend.GetProperty("token").GetString());
        Assert.Equal(2m, lab.Scalar($"SELECT COUNT(*) FROM dbo.SvcMessages WHERE VisitId={t2} AND Event='PaymentRequest' AND Channel='WhatsApp'"));
        Assert.Equal(1m, lab.Scalar($"SELECT COUNT(*) FROM dbo.SvcPaymentRequests WHERE VisitId={t2} AND Status IN ('Created','Sent')"));   // the old link was cancelled
        Assert.Equal(HttpStatusCode.Conflict, (await lab.Notify(first.GetProperty("token").GetString()!, "OLD-1", 118m, "TEST-INV-" + t2.ToString("D6"))).StatusCode);
        // no webhook without a configured secret
        using var bare = lab.World.Factory.CreateClient();
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await bare.PostAsync("/api/service-payments/webhook/Test", new StringContent("{}"))).StatusCode);
    }
}
