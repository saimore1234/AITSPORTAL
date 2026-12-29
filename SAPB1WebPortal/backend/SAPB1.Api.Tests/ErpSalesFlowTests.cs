using System.Data;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Web;
using Dapper;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Caching.Memory;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Erp;
using Xunit;

/// <summary>
/// Sales and Purchase workflows from portal drafts to ERPNext documents, against a stateful FAKE ERPNext
/// (customers, items, row ids, parent-of-child queries, native mapping). Needs AITS_ERP_TEST_DB like the other ERP tests.
/// </summary>
public class ErpSalesFlowTests
{
    static string Db => Environment.GetEnvironmentVariable("AITS_ERP_TEST_DB") ?? "";
    static bool Enabled => !string.IsNullOrEmpty(Db);

    sealed class Ctx(string company) : ICompanyContext, IPortalConnectionFactory
    {
        public string CompanyCode => company; public string Username => "ErpTest";
        public IDbConnection CreateConnection() => new SqlConnection(Db);
    }

    sealed class Fake : HttpMessageHandler, IHttpClientFactory
    {
        public readonly Dictionary<string, Dictionary<string, Dictionary<string, object?>>> Store = new();
        public int Posts, Puts; int seq;
        public List<string> Calls = new();
        static readonly Dictionary<string, string> Prefix = new()
        {
            ["Quotation"] = "QTN-", ["Sales Order"] = "SAL-ORD-", ["Delivery Note"] = "MAT-DN-", ["Sales Invoice"] = "ACC-SINV-",
            ["Material Request"] = "MAT-MR-", ["Purchase Order"] = "PUR-ORD-", ["Purchase Receipt"] = "MAT-PRE-", ["Purchase Invoice"] = "ACC-PINV-", ["Supplier Quotation"] = "PUR-SQTN-"
        };
        public HttpClient CreateClient(string name) => new(this, false);
        public Fake()
        {
            Store["Customer"] = new() { ["CUST-001"] = new() { ["name"] = "CUST-001", ["customer_name"] = "K.N.S Products" } };
            Store["Supplier"] = new() { ["SUP-001"] = new() { ["name"] = "SUP-001", ["supplier_name"] = "Acme Supplies" } };
            Store["Item"] = new() { ["FG0202314"] = new() { ["name"] = "FG0202314" }, ["FG0202315"] = new() { ["name"] = "FG0202315" } };
        }
        static object? N(JsonElement e) => e.ValueKind switch { JsonValueKind.String => e.GetString(), JsonValueKind.Number => e.TryGetInt64(out var l) ? l : e.GetDouble(), JsonValueKind.True => true, JsonValueKind.False => false, JsonValueKind.Null => null, _ => e.GetRawText() };
        static HttpResponseMessage J(HttpStatusCode c, object o) => new(c) { Content = JsonContent.Create(o) };

        static object F(string key, string type, string label, bool reqd = false, string options = "") => new { fieldname = key, fieldtype = type, label, reqd = reqd ? 1 : 0, options };
        static object Meta(string dt)
        {
            if (dt == "Customer") return new { docs = new object[] { new { name = "Customer", fields = new[] { F("customer_name", "Data", "Customer Name", true), F("customer_group", "Link", "Group", false, "Customer Group"), F("territory", "Link", "Territory", false, "Territory"), F("customer_type", "Select", "Type", false, "Company\nIndividual") } } } };
            if (dt == "Supplier") return new { docs = new object[] { new { name = "Supplier", fields = new[] { F("supplier_name", "Data", "Supplier Name", true), F("supplier_group", "Link", "Group", false, "Supplier Group"), F("supplier_type", "Select", "Type", false, "Company\nIndividual") } } } };
            if (dt == "Item") return new { docs = new object[] { new { name = "Item", fields = new[] { F("item_code", "Data", "Item Code", true) } } } };
            bool sales = dt is "Quotation" or "Sales Order" or "Delivery Note" or "Sales Invoice";
            var party = dt == "Quotation" ? "party_name" : sales ? "customer" : dt == "Material Request" ? "" : "supplier";
            var head = new List<object> { F("company", "Link", "Company", true, "Company"), F("currency", "Link", "Currency", false, "Currency"),
                F("transaction_date", "Date", "Date"), F("posting_date", "Date", "Posting Date"), F("delivery_date", "Date", "Delivery Date"), F("due_date", "Date", "Due"),
                F("valid_till", "Date", "Valid Till"), F("schedule_date", "Date", "Required By"), F("po_no", "Data", "PO No"), F("remarks", "Small Text", "Remarks"),
                F("additional_discount_percentage", "Percent", "Addl Discount"), F("is_return", "Check", "Is Return"), F("return_against", "Link", "Return Against", false, dt),
                F("material_request_type", "Select", "Type", false, "Purchase\nTransfer"), F("quotation_to", "Select", "Quotation To", false, "Customer\nLead"),
                F("supplier_delivery_note", "Data", "Supplier DN"), F("bill_no", "Data", "Bill No"), F("bill_date", "Date", "Bill Date"), F("project", "Link", "Project", false, "Project"),
                F("items", "Table", "Items", true, dt + " Item") };
            if (party != "") head.Add(F(party, "Link", "Party", true, sales ? "Customer" : "Supplier"));
            var rowFields = new List<object> { F("item_code", "Link", "Item", true, "Item"), F("qty", "Float", "Qty", true), F("rate", "Currency", "Rate"), F("discount_percentage", "Percent", "Disc"),
                F("warehouse", "Link", "Warehouse", false, "Warehouse"), F("delivery_date", "Date", "Delivery"), F("schedule_date", "Date", "Required By"), F("custom_batch", "Data", "Batch") };
            foreach (var l in new[] { "prevdoc_docname", "quotation_item", "against_sales_order", "so_detail", "sales_order", "delivery_note", "dn_detail", "sales_invoice_item",
                "material_request", "material_request_item", "supplier_quotation", "supplier_quotation_item", "purchase_order", "purchase_order_item", "po_detail", "purchase_receipt", "pr_detail", "purchase_invoice_item" })
                rowFields.Add(F(l, "Data", l));
            return new { docs = new object[] { new { name = dt, is_submittable = 1, title_field = party, fields = head }, new { name = dt + " Item", fields = rowFields } } };
        }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            var u = req.RequestUri!; Calls.Add(req.Method + " " + u.PathAndQuery);
            var path = u.AbsolutePath;
            if (path.EndsWith("getdoctype")) return J(HttpStatusCode.OK, Meta(HttpUtility.ParseQueryString(u.Query)["doctype"]!));
            if (path.EndsWith("frappe.client.submit"))
            {
                var body = await req.Content!.ReadFromJsonAsync<JsonElement>(ct);
                var d = JsonSerializer.Deserialize<Dictionary<string, object?>>(body.GetProperty("doc").GetString()!)!;
                var dt = d["doctype"]?.ToString() ?? Store.First(kv => kv.Value.ContainsKey(d["name"]!.ToString()!)).Key;
                Store[dt][d["name"]!.ToString()!]["docstatus"] = 1;
                return J(HttpStatusCode.OK, new { message = Store[dt][d["name"]!.ToString()!] });
            }
            var tail = path.Split("/api/resource/")[^1].Split('/');
            var type = Uri.UnescapeDataString(tail[0]);
            var q = HttpUtility.ParseQueryString(u.Query);
            if (req.Method == HttpMethod.Get && tail.Length == 1)
            {
                var parent = q["parent"];
                var filters = q["filters"] == null ? [] : JsonSerializer.Deserialize<List<JsonElement>>(q["filters"]!)!.Select(x => x.EnumerateArray().Select(y => y.ToString()).ToArray()).ToList();
                if (parent != null)                                              // child-table query: Delivery Note Item where against_sales_order = X
                {
                    var f = filters[0];
                    var hits = Store.GetValueOrDefault(parent, new()).Values.Where(d => d.TryGetValue("items", out var it) && ((List<Dictionary<string, object?>>)it!).Any(r => r.TryGetValue(f[0], out var v) && v?.ToString() == f[2])).Select(d => new { parent = d["name"] });
                    return J(HttpStatusCode.OK, new { data = hits });
                }
                bool Match(Dictionary<string, object?> d) => filters.All(f => f[1] switch
                {
                    "=" => d.TryGetValue(f[0], out var v) && v?.ToString() == f[2],
                    "in" => d.TryGetValue(f[0], out var v2) && (f[2].StartsWith('[') ? JsonSerializer.Deserialize<string[]>(f[2])! : f[2].Split(',')).Contains(v2?.ToString()),
                    "like" => d.TryGetValue(f[0], out var v3) && (v3?.ToString() ?? "").Contains(f[2].Trim('%')),
                    _ => true
                });
                return J(HttpStatusCode.OK, new { data = Store.GetValueOrDefault(type, new()).Values.Where(Match).Select(d => d.ToDictionary(k => k.Key, k => k.Value is List<Dictionary<string, object?>> ? null : k.Value)) });
            }
            if (req.Method == HttpMethod.Get)
            {
                var n = Uri.UnescapeDataString(tail[1]);
                return Store.GetValueOrDefault(type, new()).TryGetValue(n, out var d) ? J(HttpStatusCode.OK, new { data = d }) : J(HttpStatusCode.NotFound, new { exc_type = "DoesNotExistError" });
            }
            var payload = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(await req.Content!.ReadAsStringAsync(ct))!;
            Dictionary<string, object?> ToDoc(Dictionary<string, JsonElement> p, Dictionary<string, object?>? baseDoc)
            {
                var doc = baseDoc ?? new();
                foreach (var kv in p)
                    doc[kv.Key] = kv.Value.ValueKind == JsonValueKind.Array
                        ? kv.Value.EnumerateArray().Select((row, i) =>
                        {
                            var r = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(row.GetRawText())!.ToDictionary(k => k.Key, k => N(k.Value));
                            if (!r.ContainsKey("name")) r["name"] = "ROW-" + (++seq);
                            return r;
                        }).ToList()
                        : N(kv.Value);
                doc["modified"] = DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss.ffffff");
                return doc;
            }
            if (req.Method == HttpMethod.Post)
            {
                Posts++;
                var d = ToDoc(payload, null);
                var name = (Prefix.GetValueOrDefault(type, "DOC-")) + (++seq).ToString("0000");
                d["name"] = name; d["docstatus"] = 0; d["doctype"] = type;
                if (!Store.ContainsKey(type)) Store[type] = new();
                Store[type][name] = d;
                return J(HttpStatusCode.OK, new { data = d });
            }
            Puts++;
            var nm = Uri.UnescapeDataString(tail[1]);
            return J(HttpStatusCode.OK, new { data = ToDoc(payload, Store[type][nm]) });
        }
    }

    sealed class World : IDisposable
    {
        public readonly string Company = "S" + Guid.NewGuid().ToString("N")[..20];
        public readonly Fake Erp = new();
        public readonly ErpNextGateway Gw; public readonly ErpSyncEngine Engine; public readonly ErpDraftService Drafts; public readonly ErpGraphService Graph;
        public World(bool create = true)
        {
            var ctx = new Ctx(Company); var keys = new EphemeralDataProtectionProvider();
            Gw = new ErpNextGateway(ctx, ctx, keys, Erp, new MemoryCache(new MemoryCacheOptions()));
            Engine = new ErpSyncEngine(ctx, Gw); Drafts = new ErpDraftService(ctx, ctx, Gw, Engine, new ErpMasterProvisioner(null!, Gw, Engine, new Microsoft.Extensions.Configuration.ConfigurationBuilder().Build())); Graph = new ErpGraphService(ctx, ctx, Gw);
            using var db = ctx.CreateConnection();
            var origin = "https://erp.example.invalid";
            db.Execute(@"INSERT PortalErpNext(Company,Origin,LoginName,ExternalCompany,ProtectedToken,Enabled,UpdatedBy,Mode) VALUES(@Company,@origin,'api@example.invalid','Demo Co',@token,1,'test','ReadWrite');
INSERT PortalErpModule(Company,Module,CanRead,CanCreate,CanUpdate,CanSubmit,UpdatedBy) VALUES(@Company,'Sales',1,@create,@create,0,'test'),(@Company,'Purchasing',1,@create,@create,0,'test')",
                new { Company, origin, create, token = keys.CreateProtector("Portal.ErpNext.v1", Company, origin, "api@example.invalid").Protect("K:S") });
        }
        public int Draft(string area, string kind, object payload)
        {
            using var db = new SqlConnection(Db);
            return db.ExecuteScalar<int>("INSERT PortalDocumentDrafts(Company,Area,Kind,CreatedBy,RequestKey,Payload) OUTPUT INSERTED.Id VALUES(@Company,@area,@kind,'ErpTest',@k,@p)",
                new { Company, area, kind, k = Guid.NewGuid().ToString("N"), p = JsonSerializer.Serialize(payload) });
        }
        public void Dispose()
        {
            using var db = new SqlConnection(Db);
            db.Execute("DELETE PortalErpSyncLog WHERE Company=@Company; DELETE PortalErpSync WHERE Company=@Company; DELETE PortalErpModule WHERE Company=@Company; DELETE PortalErpNext WHERE Company=@Company; DELETE PortalDocumentDrafts WHERE Company=@Company", new { Company });
        }
    }

    static object Line(string item, double qty, double price = 100) => new { itemCode = item, quantity = qty, unitPrice = price, warehouseCode = "WH1", taxCode = "GST18" };
    static object Doc(object[] lines, int? src = null, string? srcKind = null, string party = "C00777", string name = "K.N.S Products", object? extra = null)
    {
        var d = new Dictionary<string, object?> { ["cardCode"] = party, ["cardName"] = name, ["docDate"] = "2026-12-24", ["dueDate"] = "2026-12-30", ["docCurrency"] = "INR", ["lines"] = lines };
        if (src != null) { d["portalSourceId"] = src; d["portalSourceKind"] = srcKind; }
        return d;
    }
    static Dictionary<string, object?> Row(Fake f, string dt, string name, int i = 0) => ((List<Dictionary<string, object?>>)f.Store[dt][name]["items"]!)[i];

    [Theory]
    [InlineData("sales")]
    [InlineData("purchase")]
    public void CompanyDraftReadIsIsolatedAndDoesNotExpandDefaultAccess(string area)
    {
        if (!Enabled) return;
        using var w = new World();
        using var other = new World();
        var parent = w.Draft(area, "orders", new { });
        var child = w.Draft(area, "invoices", new { portalSourceId = parent });
        var foreign = other.Draft(area, "invoices", new { portalSourceId = parent });
        using var db = new SqlConnection(Db);
        db.Execute("UPDATE PortalDocumentDrafts SET CreatedBy='Colleague' WHERE Company=@Company AND Id=@child", new { w.Company, child });
        Assert.Null(w.Drafts.Load(child));
        Assert.Single(w.Graph.ForDraft(parent).Nodes);
        Assert.Equal("Colleague", w.Drafts.Load(child, true)!.CreatedBy);
        Assert.Equal(2, w.Graph.ForDraft(child, true).Nodes.Count);
        Assert.Null(w.Drafts.Load(foreign, true));
        Assert.Throws<ErpRejected>(() => w.Graph.ForDraft(foreign, true));
    }

    [Fact]
    public async Task SalesChainWithPartialDeliveryInvoiceAndCreditNote()
    {
        if (!Enabled) return;
        using var w = new World();
        var q = w.Draft("sales", "quotations", Doc([Line("FG0202314", 5), Line("FG0202315", 2)]));
        var rq = await w.Drafts.Send(q, false, new HashSet<string>(), default);
        Assert.Equal("Synced", rq.State); Assert.StartsWith("QTN-", rq.ErpName); Assert.Equal("Draft", rq.RemoteStatus);
        var qd = w.Erp.Store["Quotation"][rq.ErpName!];
        Assert.Equal("CUST-001", qd["party_name"]); Assert.Equal("Customer", qd["quotation_to"]);        // portal code resolved to the ERPNext customer
        Assert.Equal("Demo Co", qd["company"]); Assert.Equal(0, Convert.ToInt32(qd["docstatus"]));

        var o = w.Draft("sales", "orders", Doc([Line("FG0202314", 5), Line("FG0202315", 2)], q, "quotations"));
        var ro = await w.Drafts.Send(o, false, new HashSet<string>(), default);
        Assert.Equal("Synced", ro.State);
        Assert.Equal(rq.ErpName, Row(w.Erp, "Sales Order", ro.ErpName!)["prevdoc_docname"]);
        Assert.Equal(Row(w.Erp, "Quotation", rq.ErpName!)["name"], Row(w.Erp, "Sales Order", ro.ErpName!)["quotation_item"]);

        var dn = w.Draft("sales", "deliveries", Doc([Line("FG0202314", 3)], o, "orders"));          // partial: 3 of 5
        var rd = await w.Drafts.Send(dn, false, new HashSet<string>(), default);
        Assert.Equal("Synced", rd.State);
        var drow = Row(w.Erp, "Delivery Note", rd.ErpName!);
        Assert.Equal(ro.ErpName, drow["against_sales_order"]); Assert.Equal(Row(w.Erp, "Sales Order", ro.ErpName!)["name"], drow["so_detail"]);
        Assert.Equal(3.0, Convert.ToDouble(drow["qty"]));

        var inv = w.Draft("sales", "invoices", Doc([Line("FG0202314", 3)], dn, "deliveries"));
        var ri = await w.Drafts.Send(inv, false, new HashSet<string>(), default);
        Assert.Equal("Synced", ri.State);
        Assert.Equal(rd.ErpName, Row(w.Erp, "Sales Invoice", ri.ErpName!)["delivery_note"]);
        Assert.Equal(drow["name"], Row(w.Erp, "Sales Invoice", ri.ErpName!)["dn_detail"]);

        var cn = w.Draft("sales", "credit-memos", Doc([Line("FG0202314", 1)], inv, "invoices"));
        var rc = await w.Drafts.Send(cn, false, new HashSet<string>(), default);
        var crow = Row(w.Erp, "Sales Invoice", rc.ErpName!);
        Assert.Equal(-1.0, Convert.ToDouble(crow["qty"])); Assert.Equal(1, Convert.ToInt32(w.Erp.Store["Sales Invoice"][rc.ErpName!]["is_return"]));
        Assert.Equal(ri.ErpName, w.Erp.Store["Sales Invoice"][rc.ErpName!]["return_against"]);

        Assert.All(new[] { "Quotation", "Sales Order", "Delivery Note", "Sales Invoice" }, dt => Assert.All(w.Erp.Store[dt].Values, d => Assert.Equal(0, Convert.ToInt32(d["docstatus"]))));   // nothing submitted
        Assert.Equal(5, w.Erp.Posts);

        // sending the same draft again must not create another document
        Assert.Equal("Synced", (await w.Drafts.Send(inv, false, new HashSet<string>(), default)).State); Assert.Equal(5, w.Erp.Posts);

        // relationship map from stored references (portal side)
        var g = w.Graph.ForDraft(dn);
        Assert.Equal(5, g.Nodes.Count); Assert.Equal(4, g.Edges.Count); Assert.Single(g.Nodes, n => n.Current);
        Assert.All(g.Nodes, n => Assert.Equal("Synced", n.Sync));
        // ... and from ERPNext rows (upwards and downwards)
        var eg = await w.Graph.ForErp("Delivery Note", rd.ErpName!, default);
        Assert.Contains(eg.Nodes, n => n.Number == rq.ErpName); Assert.Contains(eg.Nodes, n => n.Number == ro.ErpName);
        Assert.Contains(eg.Nodes, n => n.Number == ri.ErpName);
        Assert.Contains(eg.Edges, e => e.From == "Sales Order|" + ro.ErpName && e.To == "Delivery Note|" + rd.ErpName);
        Assert.Contains(eg.Edges, e => e.From == "Delivery Note|" + rd.ErpName && e.To == "Sales Invoice|" + ri.ErpName);
    }

    [Fact]
    public async Task MissingCustomerOrItemBlocksSendWithClearMessage()
    {
        if (!Enabled) return;
        using var w = new World();
        var id = w.Draft("sales", "orders", Doc([Line("NOPE-1", 1)], party: "C999", name: "Unknown Co"));
        var r = await w.Drafts.Send(id, false, new HashSet<string>(), default);
        Assert.Equal("Blocked", r.State);
        Assert.Contains("create permission", r.Message);
        Assert.Equal(0, w.Erp.Posts);
    }

    [Fact]
    public async Task SourceNotSyncedWarnsInsteadOfSilentlyUnlinking()
    {
        if (!Enabled) return;
        using var w = new World();
        var q = w.Draft("sales", "quotations", Doc([Line("FG0202314", 1)]));
        var o = w.Draft("sales", "orders", Doc([Line("FG0202314", 1)], q, "quotations"));
        var p = await w.Drafts.Preview(o, default);
        Assert.Empty(p.Issues); Assert.Contains(p.Warnings, x => x.Contains("has not been sent to ERPNext"));
    }

    [Fact]
    public async Task PurchaseChainRequestToInvoice()
    {
        if (!Enabled) return;
        using var w = new World();
        var mr = w.Draft("purchase", "requests", Doc([Line("FG0202314", 10)], party: "V100", name: "Acme Supplies"));
        var rm = await w.Drafts.Send(mr, false, new HashSet<string>(), default);
        Assert.Equal("Synced", rm.State); Assert.Equal("Purchase", w.Erp.Store["Material Request"][rm.ErpName!]["material_request_type"]);
        var po = w.Draft("purchase", "orders", Doc([Line("FG0202314", 10)], mr, "requests", "V100", "Acme Supplies"));
        var rp = await w.Drafts.Send(po, false, new HashSet<string>(), default);
        Assert.Equal("Synced", rp.State); Assert.Equal("SUP-001", w.Erp.Store["Purchase Order"][rp.ErpName!]["supplier"]);
        Assert.Equal(rm.ErpName, Row(w.Erp, "Purchase Order", rp.ErpName!)["material_request"]);
        var gr = w.Draft("purchase", "grpo", Doc([Line("FG0202314", 6)], po, "orders", "V100", "Acme Supplies"));     // partial receipt
        var rg = await w.Drafts.Send(gr, false, new HashSet<string>(), default);
        Assert.Equal(rp.ErpName, Row(w.Erp, "Purchase Receipt", rg.ErpName!)["purchase_order"]);
        Assert.Equal(6.0, Convert.ToDouble(Row(w.Erp, "Purchase Receipt", rg.ErpName!)["qty"]));
        var pi = w.Draft("purchase", "invoices", Doc([Line("FG0202314", 6)], gr, "grpo", "V100", "Acme Supplies"));
        var rv = await w.Drafts.Send(pi, false, new HashSet<string>(), default);
        Assert.Equal(rg.ErpName, Row(w.Erp, "Purchase Invoice", rv.ErpName!)["purchase_receipt"]);
        var g = w.Graph.ForDraft(po);
        Assert.Equal(4, g.Nodes.Count);
    }

    [Fact]
    public async Task SwitchesOffKeepEverythingInThePortal()
    {
        if (!Enabled) return;
        using var w = new World(create: false);
        var q = w.Draft("sales", "quotations", Doc([Line("FG0202314", 1)]));
        var r = await w.Drafts.Send(q, false, new HashSet<string>(), default);
        Assert.Equal("Blocked", r.State); Assert.Equal(0, w.Erp.Posts);
    }

    [Fact]
    public async Task SavedLocallyThenSyncedAndAdoptedDocumentsCanBeEdited()
    {
        if (!Enabled) return;
        using var w = new World();
        var fields = JsonSerializer.SerializeToElement(new { customer = "CUST-001", transaction_date = "2026-12-24", delivery_date = "2026-12-30", items = new[] { new { item_code = "FG0202314", qty = 2, rate = 50 } } });
        var local = w.Engine.SaveLocal("erp:Sales Order", "new-1", "Sales Order", fields, 1);
        Assert.Equal("PortalOnly", local.State); Assert.Equal(0, w.Erp.Posts);                       // portal draft only
        var sent = await w.Engine.Push(new("erp:Sales Order", "new-1", "Sales Order", fields, 1, false), default);
        Assert.Equal("Synced", sent.State); Assert.Equal(1, w.Erp.Posts);

        // a document that already exists in ERPNext: adopt, then update in place
        var existing = JsonSerializer.SerializeToElement(new Dictionary<string, object?> { ["customer"] = "CUST-001", ["transaction_date"] = "2026-12-01", ["items"] = new[] { new { item_code = "FG0202314", qty = 1 } } });
        var created = await w.Gw.Create(w.Gw.Site()!, "Sales Order", existing, default);
        var name = created.GetProperty("name").GetString()!;
        var ad = await w.Engine.Adopt("Sales Order", name, default);
        Assert.Equal("Synced", ad.State);
        var edit = JsonSerializer.SerializeToElement(new { customer = "CUST-001", transaction_date = "2026-12-01", delivery_date = "2027-01-10", items = new[] { new { item_code = "FG0202314", qty = 4 } } });
        var up = await w.Engine.Push(new("erp:Sales Order", name, "Sales Order", edit, 2, false), default);
        Assert.Equal("Synced", up.State); Assert.Equal(name, up.ErpName); Assert.Equal(1, w.Erp.Puts);
        Assert.Equal(2027, DateTime.Parse(w.Erp.Store["Sales Order"][name]["delivery_date"]!.ToString()!).Year);
        Assert.Equal(2, w.Erp.Store["Sales Order"].Count);                                            // updated in place, no duplicate
    }

    [Fact]
    public async Task NativeMappingReturnsReviewableDocumentAndPartyMasterIsCreatedOnce()
    {
        if (!Enabled) return;
        Assert.Contains(ErpNextGateway.RulesFrom("Sales Order"), r => r.Target == "Delivery Note");
        Assert.Contains(ErpNextGateway.RulesFrom("Sales Invoice"), r => r.Target == "Payment Entry" && r.ArgStyle == "dt_dn");
        Assert.Contains(ErpNextGateway.RulesFrom("Purchase Order"), r => r.Target == "Purchase Receipt");
        using var w = new World();
        var body = JsonSerializer.SerializeToElement(new { customer_name = "New Buyer Ltd", customer_group = "Commercial", customer_type = "Company" });
        var a = await w.Engine.Push(new("customer-master", "C100", "Customer", body, 1, false), default);
        var b = await w.Engine.Push(new("customer-master", "C100", "Customer", body, 1, false), default);
        Assert.Equal("Synced", a.State); Assert.Equal(a.ErpName, b.ErpName); Assert.Equal(1, w.Erp.Posts);
    }
}
