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
/// Engine tests against a stateful FAKE ERPNext (no network, no real ERPNext). They prove the portal-side guarantees:
/// permission gating, mandatory validation, duplicate prevention, lost-response reconciliation, conflict handling and company isolation.
/// They do NOT prove behaviour of a specific real ERPNext version; that needs a sandbox site.
/// Requires AITS_ERP_TEST_DB (the approved portal database with db/ErpIntegration.sql applied). Each test uses a throw-away company code and cleans up.
/// </summary>
public class ErpIntegrationTests
{
    static string Db => Environment.GetEnvironmentVariable("AITS_ERP_TEST_DB") ?? "";

    sealed class Ctx(string company) : ICompanyContext, IPortalConnectionFactory
    {
        public string CompanyCode => company;
        public string Username => "ErpTest";
        public IDbConnection CreateConnection() => new SqlConnection(Db);
    }

    sealed class Fake : HttpMessageHandler, IHttpClientFactory
    {
        public readonly Dictionary<string, JsonElement> Docs = new();
        public int Posts, Puts, Gets, Submits, Seq;
        public string? FailNextCreate;                 // "reject" | "lost" (created, answer lost) | "timeout" (never created)
        public Task? Gate;                             // holds creates open to simulate a slow request
        public string Auth = "";
        public List<string> Urls = new();
        public HttpClient CreateClient(string name) => new(this, false);
        static string Now() => DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss.ffffff");
        static JsonElement J(object o) => JsonSerializer.SerializeToElement(o);

        public void ExternalEdit(string name, string field, string value)
        {
            var d = JsonSerializer.Deserialize<Dictionary<string, object?>>(Docs[name].GetRawText())!;
            d[field] = value; d["modified"] = Now();
            Docs[name] = J(d);
        }
        public void ExternalChildField(string name, string field, string value)
        {
            var d = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(Docs[name].GetRawText())!;
            var rows = JsonSerializer.Deserialize<List<Dictionary<string, object?>>>(d["items"].GetRawText())!;
            rows[0][field] = value;
            var dd = JsonSerializer.Deserialize<Dictionary<string, object?>>(Docs[name].GetRawText())!;
            dd["items"] = rows; dd["modified"] = Now();
            Docs[name] = J(dd);
        }
        public void ExternalSubmit(string name) => ExternalEdit(name, "docstatus", "1");

        static HttpResponseMessage Json(HttpStatusCode c, object o) => new(c) { Content = JsonContent.Create(o) };

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            Auth = req.Headers.Authorization?.ToString() ?? "";
            var u = req.RequestUri!; var path = u.AbsolutePath; Urls.Add(u.PathAndQuery);
            if (path.EndsWith("get_logged_user")) return Json(HttpStatusCode.OK, new { message = "api@example.invalid" });
            if (path.EndsWith("get_versions")) return Json(HttpStatusCode.OK, new { message = new { erpnext = new { version = "15.12.0" }, frappe = new { version = "15.20.1" } } });
            if (path.EndsWith("getdoctype"))
            {
                Gets++;
                return Json(HttpStatusCode.OK, new
                {
                    docs = new object[]
                    {
                        new { name = "Sales Order", is_submittable = 1, title_field = "customer", autoname = "naming_series:", fields = new object[]
                        {
                            new { fieldname = "naming_series", fieldtype = "Select", label = "Series", options = "SAL-ORD-.YYYY.-", reqd = 1, @default = "SAL-ORD-.YYYY.-" },
                            new { fieldname = "customer", fieldtype = "Link", label = "Customer", options = "Customer", reqd = 1 },
                            new { fieldname = "company", fieldtype = "Link", label = "Company", options = "Company", reqd = 1 },
                            new { fieldname = "transaction_date", fieldtype = "Date", label = "Date", reqd = 1 },
                            new { fieldname = "delivery_date", fieldtype = "Date", label = "Delivery Date" },
                            new { fieldname = "status", fieldtype = "Select", label = "Status", options = "Draft\nTo Deliver", read_only = 1 },
                            new { fieldname = "remarks", fieldtype = "Small Text", label = "Remarks" },
                            new { fieldname = "attachment", fieldtype = "Attach", label = "Attachment" },
                            new { fieldname = "items", fieldtype = "Table", label = "Items", options = "Sales Order Item", reqd = 1 },
                            new { fieldname = "grand_total", fieldtype = "Currency", label = "Grand Total", read_only = 1 },
                            new { fieldname = "internal_note", fieldtype = "Data", label = "Internal", permlevel = 1 },
                        } },
                        new { name = "Sales Order Item", fields = new object[]
                        {
                            new { fieldname = "item_code", fieldtype = "Link", label = "Item", options = "Item", reqd = 1 },
                            new { fieldname = "qty", fieldtype = "Float", label = "Qty", reqd = 1 },
                            new { fieldname = "rate", fieldtype = "Currency", label = "Rate" },
                            new { fieldname = "custom_batch", fieldtype = "Data", label = "Batch", is_custom_field = 1 },
                        } }
                    }
                });
            }
            if (path.EndsWith("frappe.client.submit"))
            {
                Submits++;
                var body = await req.Content!.ReadFromJsonAsync<JsonElement>(ct);
                var doc = JsonSerializer.Deserialize<Dictionary<string, object?>>(body.GetProperty("doc").GetString()!)!;
                var nm = doc["name"]!.ToString()!;
                ExternalSubmit(nm);
                return Json(HttpStatusCode.OK, new { message = Docs[nm] });
            }
            var segs = path.Split("/api/resource/")[^1].Split('/');
            var dt = Uri.UnescapeDataString(segs[0]);
            if (req.Method == HttpMethod.Get && segs.Length == 1)
            {
                var q = HttpUtility.ParseQueryString(u.Query);
                var filters = q["filters"] == null ? [] : JsonSerializer.Deserialize<List<string[]>>(q["filters"]!)!;
                var hits = Docs.Values.Where(d => filters.All(f => f[1] == "like"
                    ? d.TryGetProperty(f[0], out var v) && v.ToString().Contains(f[2].Trim('%'))
                    : true)).Select(d => new { name = d.GetProperty("name").GetString(), modified = d.GetProperty("modified").GetString(), docstatus = d.GetProperty("docstatus").GetInt32() }).ToList();
                return Json(HttpStatusCode.OK, new { data = hits });
            }
            if (req.Method == HttpMethod.Get)
            {
                var nm = Uri.UnescapeDataString(segs[1]);
                return Docs.TryGetValue(nm, out var d) ? Json(HttpStatusCode.OK, new { data = d }) : Json(HttpStatusCode.NotFound, new { exc_type = "DoesNotExistError" });
            }
            if (req.Method == HttpMethod.Post)
            {
                Posts++;
                if (Gate != null) await Gate;
                if (FailNextCreate == "timeout") { FailNextCreate = null; throw new TaskCanceledException(); }
                if (FailNextCreate == "reject")
                {
                    FailNextCreate = null;
                    return Json((HttpStatusCode)417, new
                    {
                        _server_messages = JsonSerializer.Serialize(new[] { JsonSerializer.Serialize(new { message = "<b>Customer</b> C-9 not found" }) }),
                        exception = "frappe.exceptions.ValidationError: Customer C-9 not found\nTraceback (most recent call last):\n  File \"/home/frappe/secret.py\""
                    });
                }
                var d = JsonSerializer.Deserialize<Dictionary<string, object?>>(await req.Content!.ReadAsStringAsync(ct))!;
                var name = "SO-" + (++Seq).ToString("0000");
                d["name"] = name; d["modified"] = Now(); d["docstatus"] = 0; d["status"] = "Draft";
                Docs[name] = J(d);
                if (FailNextCreate == "lost") { FailNextCreate = null; throw new HttpRequestException(); }
                return Json(HttpStatusCode.OK, new { data = Docs[name] });
            }
            if (req.Method == HttpMethod.Put)
            {
                Puts++;
                var nm = Uri.UnescapeDataString(segs[1]);
                var cur = JsonSerializer.Deserialize<Dictionary<string, object?>>(Docs[nm].GetRawText())!;
                foreach (var kv in JsonSerializer.Deserialize<Dictionary<string, object?>>(await req.Content!.ReadAsStringAsync(ct))!) cur[kv.Key] = kv.Value;
                cur["modified"] = Now();
                Docs[nm] = J(cur);
                return Json(HttpStatusCode.OK, new { data = Docs[nm] });
            }
            return Json(HttpStatusCode.NotFound, new { });
        }
    }

    sealed class World : IDisposable
    {
        public readonly string Company = "T" + Guid.NewGuid().ToString("N")[..20];
        public readonly Fake Erp = new();
        public readonly ErpNextGateway Gw;
        public readonly ErpSyncEngine Engine;
        public readonly IDataProtectionProvider Keys = new EphemeralDataProtectionProvider();
        public World(string mode = "ReadWrite", bool create = true, bool update = true, bool submit = false, string erpCompany = "Demo Co")
        {
            var ctx = new Ctx(Company);
            Gw = new ErpNextGateway(ctx, ctx, Keys, Erp, new MemoryCache(new MemoryCacheOptions()));
            Engine = new ErpSyncEngine(ctx, Gw);
            using var db = ctx.CreateConnection();
            var origin = "https://erp.example.invalid";
            db.Execute(@"INSERT PortalErpNext(Company,Origin,LoginName,ExternalCompany,ProtectedToken,Enabled,UpdatedBy,Mode) VALUES(@Company,@origin,'api@example.invalid',@erpCompany,@token,1,'test',@mode);
INSERT PortalErpModule(Company,Module,CanRead,CanCreate,CanUpdate,CanSubmit,UpdatedBy) VALUES(@Company,'Sales',1,@create,@update,@submit,'test')",
                new { Company, origin, erpCompany, mode, create, update, submit, token = Keys.CreateProtector("Portal.ErpNext.v1", Company, origin, "api@example.invalid").Protect("KEY123:SECRET456") });
        }
        public void Dispose()
        {
            using var db = new SqlConnection(Db);
            db.Execute("DELETE PortalErpSyncLog WHERE Company=@Company; DELETE PortalErpSync WHERE Company=@Company; DELETE PortalErpModule WHERE Company=@Company; DELETE PortalErpNext WHERE Company=@Company", new { Company });
        }
        public int Count(string sql) { using var db = new SqlConnection(Db); return db.ExecuteScalar<int>(sql, new { Company }); }
    }

    static JsonElement Order(string customer = "C-1", string item = "IT-1", double qty = 2, string? remarks = "first", object? extra = null)
    {
        var d = new Dictionary<string, object?>
        {
            ["customer"] = customer, ["transaction_date"] = "2026-12-24", ["delivery_date"] = "2026-12-30", ["remarks"] = remarks,
            ["company"] = "SOME OTHER COMPANY", ["docstatus"] = 1, ["grand_total"] = 999999, ["internal_note"] = "x",
            ["items"] = new[] { new Dictionary<string, object?> { ["item_code"] = item, ["qty"] = qty, ["rate"] = 100 } }
        };
        return JsonSerializer.SerializeToElement(d);
    }

    static PushRequest Req(JsonElement f, int rev = 1, string id = "D1", bool submit = false) => new("sales-orders", id, "Sales Order", f, rev, submit);
    static bool Enabled => !string.IsNullOrEmpty(Db);

    [Fact]
    public async Task PortalOnlyAndDisabledSwitchesNeverReachErpNext()
    {
        if (!Enabled) return;
        using (var w = new World(mode: "PortalOnly"))
        {
            var r = await w.Engine.Push(Req(Order()), default);
            Assert.Equal("Blocked", r.State); Assert.Contains("Portal only", r.Message);
            Assert.Equal(0, w.Erp.Posts + w.Erp.Gets);
        }
        using (var w = new World(mode: "ReadOnly"))
        {
            Assert.Equal("Blocked", (await w.Engine.Push(Req(Order()), default)).State);
            Assert.Equal(0, w.Erp.Posts);
        }
        using (var w = new World(create: false))
        {
            var r = await w.Engine.Push(Req(Order()), default);
            Assert.Equal("Blocked", r.State); Assert.Contains("Create", r.Message);
            Assert.Equal(0, w.Erp.Posts);
        }
        using (var w = new World(submit: false))
        {
            var r = await w.Engine.Push(Req(Order(), submit: true), default);
            Assert.Equal("Blocked", r.State); Assert.Equal(0, w.Erp.Posts);
        }
    }

    [Fact]
    public async Task CreatesDraftOnlyWithMappedCompanyAndNoRestrictedFields()
    {
        if (!Enabled) return;
        using var w = new World();
        var r = await w.Engine.Push(Req(Order()), default);
        Assert.Equal("Synced", r.State); Assert.Equal("Draft", r.RemoteStatus);
        var doc = w.Erp.Docs[r.ErpName!];
        Assert.Equal(0, doc.GetProperty("docstatus").GetInt32());                  // never submitted by Save
        Assert.Equal("Demo Co", doc.GetProperty("company").GetString());           // company forced to the mapped company
        Assert.False(doc.TryGetProperty("internal_note", out _));                  // permlevel>0 never sent
        Assert.Contains("AITS-REF:", doc.GetProperty("remarks").GetString());      // reconciliation marker
        Assert.StartsWith("first", doc.GetProperty("remarks").GetString());
        Assert.Equal("token KEY123:SECRET456", w.Erp.Auth);
        Assert.Equal(1, w.Count("SELECT COUNT(*) FROM PortalErpSync WHERE Company=@Company AND State='Synced'"));
        Assert.True(w.Count("SELECT COUNT(*) FROM PortalErpSyncLog WHERE Company=@Company AND Action='create' AND Outcome='ok'") == 1);
    }

    [Fact]
    public async Task MandatoryAndTypeErrorsAreCaughtBeforeAnyCall()
    {
        if (!Enabled) return;
        using var w = new World();
        var bad = JsonSerializer.SerializeToElement(new { transaction_date = "24/12/2026", items = new[] { new { item_code = "A", qty = "many" } } });
        var r = await w.Engine.Push(Req(bad), default);
        Assert.Equal("Invalid", r.State);
        Assert.Contains(r.Issues!, i => i.Contains("Customer is required"));
        Assert.Contains(r.Issues!, i => i.Contains("Date: use a date"));
        Assert.Contains(r.Issues!, i => i.Contains("Qty: enter a number"));
        Assert.Equal(0, w.Erp.Posts);
        Assert.Equal(0, w.Count("SELECT COUNT(*) FROM PortalErpSync WHERE Company=@Company"));
    }

    [Fact]
    public async Task SecondSaveDoesNotCreateAgainAndConcurrentSavesCreateOnce()
    {
        if (!Enabled) return;
        using var w = new World();
        var first = await w.Engine.Push(Req(Order()), default);
        var again = await w.Engine.Push(Req(Order()), default);
        Assert.Equal("Synced", again.State); Assert.Equal(first.ErpName, again.ErpName);
        Assert.Equal(1, w.Erp.Posts);

        // double-click while the first request is still in flight
        var gate = new TaskCompletionSource();
        w.Erp.Gate = gate.Task;
        var a = w.Engine.Push(Req(Order(), id: "D2"), default);
        await Task.Delay(300);
        var b = await w.Engine.Push(Req(Order(), id: "D2"), default);
        Assert.Equal("InProgress", b.State);
        gate.SetResult();
        Assert.Equal("Synced", (await a).State);
        Assert.Equal(2, w.Erp.Posts);                                              // D1 + D2 once each
        Assert.Equal(2, w.Erp.Docs.Count);
        Assert.Equal(2, w.Count("SELECT COUNT(*) FROM PortalErpSync WHERE Company=@Company"));
    }

    [Fact]
    public async Task LostResponseIsReconciledInsteadOfCreatingAgain()
    {
        if (!Enabled) return;
        using var w = new World();
        w.Erp.FailNextCreate = "lost";                                             // ERPNext created it, the answer never arrived
        var r = await w.Engine.Push(Req(Order()), default);
        Assert.Equal("Unconfirmed", r.State);
        Assert.Single(w.Erp.Docs);

        var retry = await w.Engine.Push(Req(Order(), rev: 2), default);            // user clicks Save again
        Assert.Equal("Synced", retry.State);
        Assert.Single(w.Erp.Docs);                                                  // still exactly one document
        Assert.Equal(1, w.Erp.Posts);
        Assert.Equal(w.Erp.Docs.Keys.Single(), retry.ErpName);
    }

    [Fact]
    public async Task TimeoutBeforeCreateIsSafeToRetryAfterReconcile()
    {
        if (!Enabled) return;
        using var w = new World();
        w.Erp.FailNextCreate = "timeout";                                          // never reached ERPNext
        var r = await w.Engine.Push(Req(Order()), default);
        Assert.Equal("Unconfirmed", r.State);
        var rec = await w.Engine.Reconcile(r.SyncId!.Value, default);
        Assert.Equal("Failed", rec.State); Assert.Contains("safe to send again", rec.Message);
        var again = await w.Engine.Retry(r.SyncId.Value, false, default);
        Assert.Equal("Synced", again.State);
        Assert.Single(w.Erp.Docs); Assert.Equal(2, w.Erp.Posts);
    }

    [Fact]
    public async Task ErpNextValidationMessageIsShownSafely()
    {
        if (!Enabled) return;
        using var w = new World();
        w.Erp.FailNextCreate = "reject";
        var r = await w.Engine.Push(Req(Order()), default);
        Assert.Equal("Failed", r.State);
        Assert.Contains("Customer C-9 not found", r.Message);
        Assert.DoesNotContain("Traceback", r.Message); Assert.DoesNotContain("secret.py", r.Message); Assert.DoesNotContain("<b>", r.Message);
        Assert.DoesNotContain("SECRET456", r.Message);
        Assert.Equal(1, w.Count("SELECT RetryCount FROM PortalErpSync WHERE Company=@Company"));
        var ok = await w.Engine.Retry(r.SyncId!.Value, false, default);
        Assert.Equal("Synced", ok.State);
    }

    [Fact]
    public async Task UpdateKeepsCustomFieldsAndStopsOnConflict()
    {
        if (!Enabled) return;
        using var w = new World();
        var created = await w.Engine.Push(Req(Order()), default);
        w.Erp.ExternalChildField(created.ErpName!, "custom_batch", "B-77");        // an ERPNext user filled a custom column

        // someone edits remarks in ERPNext after our sync → portal must not overwrite blindly
        var conflict = await w.Engine.Push(Req(Order(qty: 5), rev: 2), default);
        Assert.Equal("Conflict", conflict.State); Assert.Equal(0, w.Erp.Puts);

        var kept = await w.Engine.Resolve(conflict.SyncId!.Value, "portal", default);
        Assert.Equal("Synced", kept.State); Assert.Equal(1, w.Erp.Puts);
        var row = w.Erp.Docs[created.ErpName!].GetProperty("items")[0];
        Assert.Equal(5, row.GetProperty("qty").GetDouble());                       // portal value applied
        Assert.Equal("B-77", row.GetProperty("custom_batch").GetString());         // custom column preserved

        // next plain update goes through (no new conflict)
        var next = await w.Engine.Push(Req(Order(qty: 6), rev: 3), default);
        Assert.Equal("Synced", next.State); Assert.Equal(2, w.Erp.Puts);
    }

    [Fact]
    public async Task KeepRemoteResolvesConflictWithoutWriting()
    {
        if (!Enabled) return;
        using var w = new World();
        var created = await w.Engine.Push(Req(Order()), default);
        w.Erp.ExternalEdit(created.ErpName!, "delivery_date", "2027-01-15");
        var c = await w.Engine.Push(Req(Order(), rev: 2), default);
        Assert.Equal("Conflict", c.State);
        var r = await w.Engine.Resolve(c.SyncId!.Value, "remote", default);
        Assert.Equal("Synced", r.State); Assert.Equal(0, w.Erp.Puts);
    }

    [Fact]
    public async Task SubmittedErpNextDocumentIsNeverEdited()
    {
        if (!Enabled) return;
        using var w = new World();
        var created = await w.Engine.Push(Req(Order()), default);
        w.Erp.ExternalSubmit(created.ErpName!);
        var r = await w.Engine.Push(Req(Order(qty: 9), rev: 2), default);
        Assert.Equal("Failed", r.State); Assert.Equal("Submitted", r.RemoteStatus); Assert.Equal(0, w.Erp.Puts);
    }

    [Fact]
    public async Task SubmitHappensOnlyWhenExplicitlyRequestedAndPermitted()
    {
        if (!Enabled) return;
        using var w = new World(submit: true);
        var draft = await w.Engine.Push(Req(Order(), id: "A"), default);
        Assert.Equal("Draft", draft.RemoteStatus); Assert.Equal(0, w.Erp.Submits);
        var sub = await w.Engine.Push(Req(Order(), id: "B", submit: true), default);
        Assert.Equal("Submitted", sub.RemoteStatus); Assert.Equal(1, w.Erp.Submits);
    }

    [Fact]
    public async Task CompaniesAreIsolatedAndCannotLinkOrReadEachOther()
    {
        if (!Enabled) return;
        using var a = new World(); using var b = new World();
        var ra = await a.Engine.Push(Req(Order(), id: "SAME"), default);
        var rb = await b.Engine.Push(Req(Order(), id: "SAME"), default);
        Assert.Equal("Synced", ra.State); Assert.Equal("Synced", rb.State);
        Assert.NotEqual(ra.SyncId, rb.SyncId);
        // company B cannot operate on company A's sync row
        var cross = await b.Engine.Reconcile(ra.SyncId!.Value, default);
        Assert.Equal("Blocked", cross.State);
        // a document that belongs to another ERPNext company is refused on read
        a.Erp.ExternalEdit(ra.ErpName!, "company", "Not Ours Ltd");
        var site = a.Gw.Site()!; var meta = await a.Gw.Meta(site, "Sales Order", default);
        await Assert.ThrowsAsync<ErpRejected>(() => a.Gw.Get(site, meta, ra.ErpName!, default));
    }

    [Fact]
    public async Task MetadataReportListsUnsupportedAndRestrictedFields()
    {
        if (!Enabled) return;
        using var w = new World();
        var meta = await w.Gw.Meta(w.Gw.Site()!, "Sales Order", default);
        Assert.True(meta.Submittable); Assert.Equal("remarks", meta.MarkerField);
        Assert.Contains(meta.Unsupported, u => u.Contains("attachment (Attach)"));
        Assert.Contains(meta.Fields, f => f.Key == "custom_batch" && f.Table == "items" && f.Custom);
        Assert.Contains("SAL-ORD-.YYYY.-", meta.NamingSeries);
        var before = w.Erp.Gets; await w.Gw.Meta(w.Gw.Site()!, "Sales Order", default);
        Assert.Equal(before, w.Erp.Gets);                                          // cached
        w.Gw.RefreshMetadata(); await w.Gw.Meta(w.Gw.Site()!, "Sales Order", default);
        Assert.Equal(before + 1, w.Erp.Gets);                                      // refresh works
    }

    [Fact]
    public async Task ListRejectsUnknownFiltersAndPaginates()
    {
        if (!Enabled) return;
        using var w = new World();
        await w.Engine.Push(Req(Order(), id: "L1"), default);
        var site = w.Gw.Site()!; var meta = await w.Gw.Meta(site, "Sales Order", default);
        await Assert.ThrowsAsync<ErpInvalid>(() => w.Gw.List(site, meta, null, [["password", "=", "x"]], null, null, null, 0, 25, default));
        await Assert.ThrowsAsync<ErpInvalid>(() => w.Gw.List(site, meta, null, [["customer", "; DROP", "x"]], null, null, null, 0, 25, default));
        var page = await w.Gw.List(site, meta, ["name", "customer"], [["customer", "like", "C-"]], "C-", null, "name desc", 0, 25, default);
        Assert.Contains(w.Erp.Urls, u => u.Contains("company") && u.Contains("Demo%20Co"));   // company filter always applied
        Assert.False(page.More);
    }

    [Fact]
    public void ErrorExplanationStripsInternals()
    {
        var body = JsonSerializer.Serialize(new { exception = "frappe.exceptions.MandatoryError: [Quotation, QTN-1]: customer\nTraceback ... /home/frappe/x.py" });
        var msg = ErpNextGateway.Explain(body, 417);
        Assert.Contains("[Quotation, QTN-1]: customer", msg); Assert.DoesNotContain("/home/frappe", msg); Assert.DoesNotContain("Traceback", msg);
        Assert.Equal("ERPNext rejected the API credentials.", ErpNextGateway.Explain("not json", 401));
        Assert.StartsWith("ERPNext had a server error.", ErpNextGateway.Explain("<html>boom</html>", 502));
    }

    [Fact]
    public void PolicyMatrix()
    {
        var site = (string mode, bool on) => new ErpSite("https://x", "u", "C", "t", on, mode);
        var all = new ModuleFlags(true, true, true, true);
        Assert.False(ErpPolicy.Allows(site("PortalOnly", true), all, ErpAction.Read));
        Assert.False(ErpPolicy.Allows(site("Sap", true), all, ErpAction.Read));
        Assert.True(ErpPolicy.Allows(site("ReadOnly", true), all, ErpAction.Read));
        Assert.False(ErpPolicy.Allows(site("ReadOnly", true), all, ErpAction.Create));
        Assert.True(ErpPolicy.Allows(site("ReadWrite", true), all, ErpAction.Submit));
        Assert.False(ErpPolicy.Allows(site("ReadWrite", false), all, ErpAction.Read));
        Assert.False(ErpPolicy.Allows(site("ReadWrite", true), ModuleFlags.None, ErpAction.Read));
        Assert.Null(ErpModules.ModuleOf("User")); Assert.Null(ErpModules.ModuleOf("DocType")); Assert.Equal("Sales", ErpModules.ModuleOf("sales order"));
    }
}
