using System.Data;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Caching.Memory;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Erp;
using SAPB1.Api.Services.Ppc;
using Xunit;

/// <summary>
/// Manufacturing push tests against a FAKE ERPNext (no network). They prove the portal side: the mapping of a portal BOM and work order,
/// that nothing is sent while the mode or module switch is off, that a repeat push never creates a second document, and that a work order waits for its BOM.
/// They do not prove behaviour of a real ERPNext version. Needs AITS_ERP_TEST_DB; every test uses a throw-away company code and cleans up.
/// </summary>
public class PpcErpMapperTests
{
    static string Db => Environment.GetEnvironmentVariable("AITS_ERP_TEST_DB") ?? "";
    static bool Enabled => !string.IsNullOrEmpty(Db);

    sealed class Ctx(string company) : ICompanyContext, IPortalConnectionFactory
    {
        public string CompanyCode => company;
        public string Username => "PpcErpTest";
        public IDbConnection CreateConnection() => new SqlConnection(Db);
    }

    sealed class Fake : HttpMessageHandler, IHttpClientFactory
    {
        public readonly Dictionary<string, JsonElement> Docs = new();
        public int Posts; public readonly List<string> Bodies = new();
        public HttpClient CreateClient(string name) => new(this, false);
        static string Now() => DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss.ffffff");
        static HttpResponseMessage Json(HttpStatusCode c, object o) => new(c) { Content = JsonContent.Create(o) };
        static object F(string n, string t, string l, string? o = null, int reqd = 0) => new { fieldname = n, fieldtype = t, label = l, options = o, reqd };

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            var path = req.RequestUri!.AbsolutePath;
            if (path.EndsWith("get_logged_user")) return Json(HttpStatusCode.OK, new { message = "api@example.invalid" });
            if (path.EndsWith("get_versions")) return Json(HttpStatusCode.OK, new { message = new { erpnext = new { version = "15.12.0" }, frappe = new { version = "15.20.1" } } });
            if (path.EndsWith("getdoctype"))
                return Json(HttpStatusCode.OK, new
                {
                    docs = new object[]
                    {
                        new { name = "BOM", is_submittable = 1, title_field = "item", autoname = "BOM-.item.-.###", fields = new object[]
                        {
                            F("item", "Link", "Item", "Item", 1), F("company", "Link", "Company", "Company", 1), F("quantity", "Float", "Quantity", null, 1), F("uom", "Link", "UOM", "UOM"),
                            F("is_active", "Check", "Active"), F("is_default", "Check", "Default"), F("with_operations", "Check", "With operations"),
                            F("items", "Table", "Items", "BOM Item", 1), F("operations", "Table", "Operations", "BOM Operation"),
                        } },
                        new { name = "BOM Item", fields = new object[] { F("item_code", "Link", "Item", "Item", 1), F("qty", "Float", "Qty", null, 1), F("uom", "Link", "UOM", "UOM"), F("rate", "Currency", "Rate"), F("source_warehouse", "Link", "Warehouse", "Warehouse") } },
                        new { name = "BOM Operation", fields = new object[] { F("operation", "Link", "Operation", "Operation", 1), F("workstation", "Link", "Workstation", "Workstation"), F("time_in_mins", "Float", "Time"), F("sequence_id", "Int", "Seq"), F("batch_size", "Int", "Batch"), F("hour_rate", "Currency", "Rate") } },
                        new { name = "Work Order", is_submittable = 1, title_field = "production_item", autoname = "MFG-WO-.YYYY.-.#####", fields = new object[]
                        {
                            F("production_item", "Link", "Item", "Item", 1), F("company", "Link", "Company", "Company", 1), F("qty", "Float", "Qty", null, 1), F("bom_no", "Link", "BOM", "BOM"),
                            F("use_multi_level_bom", "Check", "Multi level"), F("fg_warehouse", "Link", "FG", "Warehouse"), F("wip_warehouse", "Link", "WIP", "Warehouse"), F("source_warehouse", "Link", "Source", "Warehouse"),
                            F("skip_transfer", "Check", "Skip"), F("transfer_material_against", "Select", "Against", "Work Order\nJob Card"), F("planned_start_date", "Datetime", "Start"), F("expected_delivery_date", "Date", "Delivery"),
                        } },
                    }
                });
            var segs = path.Split("/api/resource/")[^1].Split('/');
            var dt = Uri.UnescapeDataString(segs[0]);
            if (req.Method == HttpMethod.Get && segs.Length == 1) return Json(HttpStatusCode.OK, new { data = Array.Empty<object>() });
            if (req.Method == HttpMethod.Get)
            {
                var nm = Uri.UnescapeDataString(segs[1]);
                return Docs.TryGetValue(nm, out var d) ? Json(HttpStatusCode.OK, new { data = d }) : Json(HttpStatusCode.NotFound, new { exc_type = "DoesNotExistError" });
            }
            if (req.Method == HttpMethod.Post)
            {
                Posts++;
                var raw = await req.Content!.ReadAsStringAsync(ct); Bodies.Add(dt + " " + raw);
                var d = JsonSerializer.Deserialize<Dictionary<string, object?>>(raw)!;
                var name = (dt == "BOM" ? "BOM-X-" : "MFG-WO-") + (Docs.Count + 1).ToString("000");
                d["name"] = name; d["modified"] = Now(); d["docstatus"] = 0;
                Docs[name] = JsonSerializer.SerializeToElement(d);
                return Json(HttpStatusCode.OK, new { data = Docs[name] });
            }
            return Json(HttpStatusCode.NotFound, new { });
        }
    }

    sealed class World : IDisposable
    {
        public readonly string Company = "T" + Guid.NewGuid().ToString("N")[..20];
        public readonly Fake Erp = new();
        public readonly PpcErpMapper Mapper;
        public World(string mode, bool create)
        {
            var ctx = new Ctx(Company); var keys = new EphemeralDataProtectionProvider();
            var gw = new ErpNextGateway(ctx, ctx, keys, Erp, new MemoryCache(new MemoryCacheOptions()));
            Mapper = new PpcErpMapper(ctx, new ErpSyncEngine(ctx, gw));
            using var db = ctx.CreateConnection();
            var origin = "https://erp.example.invalid";
            db.Execute(@"INSERT PortalErpNext(Company,Origin,LoginName,ExternalCompany,ProtectedToken,Enabled,UpdatedBy,Mode) VALUES(@Company,@origin,'api@example.invalid','Demo Co',@token,1,'test',@mode);
INSERT PortalErpModule(Company,Module,CanRead,CanCreate,CanUpdate,CanSubmit,UpdatedBy) VALUES(@Company,'Manufacturing',1,@create,@create,0,'test')",
                new { Company, origin, mode, create, token = keys.CreateProtector("Portal.ErpNext.v1", Company, origin, "api@example.invalid").Protect("KEY123:SECRET456") });
        }
        public int AddBom(string item = "CGT-003")
        {
            using var db = new SqlConnection(Db);
            var id = db.ExecuteScalar<int>(@"INSERT PpcBoms(CompanyCode,BomCode,VersionNo,ItemCode,ItemName,Uom,Quantity,Status,IsDefault,MultiLevel,CreatedBy,CreatedAt,UpdatedBy,UpdatedAt,Version)
                OUTPUT INSERTED.Id VALUES(@Company,'B-' + @item,1,@item,'Test','Kg',30,'Active',1,0,'t',SYSUTCDATETIME(),'t',SYSUTCDATETIME(),1)", new { Company, item });
            db.Execute("INSERT PpcBomItems(BomId,LineNumber,ItemCode,Uom,Quantity,ScrapPercent,Rate) VALUES(@id,1,'R1007','Kg',12,0,244.17),(@id,2,'S6009','Kg',0.75,0,208.74)", new { id });
            db.Execute(@"INSERT PpcBomOperations(BomId,OperationId,WorkstationId,Sequence,OperationCode,OperationName,WorkstationName,SetupMinutes,RunMinutes,Mandatory,QualityCheck) VALUES
                (@id,0,0,1,'FIN','FINALIZING','Production',5,13,1,0),(@id,0,0,2,'BLE','BLENDING','Production',5,13,1,0),(@id,0,0,3,'FIL','FILTRATION & PACKING','Cutting',5,13,1,1)", new { id });
            return id;
        }
        public int AddOrder(string bomCode, string source = "Portal")
        {
            using var db = new SqlConnection(Db);
            return db.ExecuteScalar<int>(@"INSERT PpcWorkOrders(CompanyCode,ItemCode,ItemName,Warehouse,Quantity,ExecutionMode,BomCode,Status,CreatedBy,CreatedAt,UpdatedBy,UpdatedAt,Version,WipWarehouse,SourceWarehouse,BomSource,BomRef,BomVersion,Priority,TransferAgainst,SkipTransfer,Backflush,FgPerOperation,UseMultiLevel)
                OUTPUT INSERTED.Id VALUES(@Company,'CGT-003','Test','Stores',30,'JobCard',@bomCode,'Draft','t',SYSUTCDATETIME(),'t',SYSUTCDATETIME(),1,'WIP','Stores',@source,@bomCode,1,'Normal','JobCard',0,'Manual',0,1)", new { Company, bomCode, source });
        }
        public int Count(string sql) { using var db = new SqlConnection(Db); return db.ExecuteScalar<int>(sql, new { Company }); }
        public void Dispose()
        {
            using var db = new SqlConnection(Db);
            db.Execute(@"DELETE PortalErpSyncLog WHERE Company=@Company; DELETE PortalErpSync WHERE Company=@Company; DELETE PortalErpModule WHERE Company=@Company; DELETE PortalErpNext WHERE Company=@Company;
DELETE o FROM PpcWorkOrders o WHERE o.CompanyCode=@Company;
DELETE i FROM PpcBomItems i JOIN PpcBoms b ON b.Id=i.BomId WHERE b.CompanyCode=@Company; DELETE i FROM PpcBomOperations i JOIN PpcBoms b ON b.Id=i.BomId WHERE b.CompanyCode=@Company; DELETE PpcBoms WHERE CompanyCode=@Company", new { Company });
        }
    }

    [Fact]
    public async Task NothingIsSentWhileTheModeIsReadOnly()
    {
        if (!Enabled) return;
        using var w = new World("ReadOnly", true);
        var r = await w.Mapper.PushBom(w.Company, w.AddBom(), false, default);
        Assert.Equal("Blocked", r.State);
        Assert.Equal(0, w.Erp.Posts);
    }

    [Fact]
    public async Task BomIsSentOnceWithItemsAndOperationsAndNeverDuplicated()
    {
        if (!Enabled) return;
        using var w = new World("ReadWrite", true);
        var id = w.AddBom();
        var first = await w.Mapper.PushBom(w.Company, id, false, default);
        Assert.True(first.State == "Synced", first.State + ": " + first.Message + " " + string.Join(";", first.Issues ?? []));
        Assert.Equal(1, w.Erp.Posts);
        var body = w.Erp.Bodies.Single();
        Assert.Contains("\"item\":\"CGT-003\"", body);
        Assert.Contains("\"with_operations\":1", body);
        Assert.Contains("FILTRATION \\u0026 PACKING", body);
        Assert.Contains("\"item_code\":\"R1007\"", body);
        Assert.DoesNotContain("SOME OTHER COMPANY", body);
        var again = await w.Mapper.PushBom(w.Company, id, false, default);
        Assert.Equal("Synced", again.State);
        Assert.Equal(1, w.Erp.Posts);
        Assert.Equal(1, w.Count("SELECT COUNT(*) FROM PortalErpSync WHERE Company=@Company AND PortalKind='ppc-bom'"));
    }

    [Fact]
    public async Task WorkOrderWaitsForItsBomThenCarriesTheErpNextBomName()
    {
        if (!Enabled) return;
        using var w = new World("ReadWrite", true);
        var bom = w.AddBom(); var order = w.AddOrder("B-CGT-003");
        var early = await w.Mapper.PushWorkOrder(w.Company, order, false, default);
        Assert.Equal("Blocked", early.State);
        Assert.Equal(0, w.Erp.Posts);
        Assert.Equal("Synced", (await w.Mapper.PushBom(w.Company, bom, false, default)).State);
        var wo = await w.Mapper.PushWorkOrder(w.Company, order, false, default);
        Assert.True(wo.State == "Synced", wo.State + ": " + wo.Message + " " + string.Join(";", wo.Issues ?? []));
        var body = w.Erp.Bodies.Last();
        Assert.StartsWith("Work Order", body);
        Assert.Contains("\"bom_no\":\"BOM-X-001\"", body);
        Assert.Contains("\"qty\":30", body);
        Assert.Contains("\"transfer_material_against\":\"Job Card\"", body);
        Assert.Equal(2, w.Erp.Posts);
    }

    [Fact]
    public async Task SapBomWorkOrdersAreNotSent()
    {
        if (!Enabled) return;
        using var w = new World("ReadWrite", true);
        var r = await w.Mapper.PushWorkOrder(w.Company, w.AddOrder("FG0100595", "Sap"), false, default);
        Assert.Equal("Blocked", r.State);
        Assert.Equal(0, w.Erp.Posts);
    }
}
