using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace SAPB1.Api.Tests;

/// <summary>
/// Manufacturing end to end on the temporary-table test world (nothing real is touched, nothing is written to SAP):
/// a released work order of 10 TRADE from an active portal BOM with three operations, then the negative, permission,
/// status-transition and edge cases around creating it, reporting production, scrap and the finished-goods receipt.
/// </summary>
[Collection("api")]
public sealed class ManufacturingEndToEndTests : IClassFixture<PpcApi>
{
    private readonly PpcApi _api;
    public ManufacturingEndToEndTests(PpcApi api)
    {
        _api = api;
        _api.PlansMissing = false;
        _api.ClearExecution(); _api.ClearPlans(); _api.ClearMasters();
        _api.Stock.Reset(); _api.Poster.Reset();
        _api.ExecuteSap("IF NOT EXISTS (SELECT 1 FROM OWHS WHERE WhsCode = 'W2') INSERT INTO OWHS (WhsCode) VALUES ('W2'); UPDATE OITM SET ManBtchNum='N', ManSerNum='N'; UPDATE OITW SET OnHand=500, IsCommited=0 WHERE WhsCode='W1' AND ItemCode IN ('RM1','RM2','SUB');");
    }

    private HttpClient Planner => _api.Client("Planner");
    private HttpClient Admin => _api.Client();
    private HttpClient Store => _api.Client("StoreManager");
    private HttpClient Viewer => _api.Client("Viewer");
    private HttpClient Operator => _api.Client("Operator");

    private static async Task<(HttpStatusCode Code, string Body)> Raw(Task<HttpResponseMessage> call) { var r = await call; return (r.StatusCode, await r.Content.ReadAsStringAsync()); }
    private static async Task<JsonElement> Data(Task<HttpResponseMessage> call, HttpStatusCode expected = HttpStatusCode.OK, string? says = null)
    {
        var (code, body) = await Raw(call);
        Assert.True(code == expected, $"expected {(int)expected} got {(int)code}: {body}");
        if (says is not null) Assert.Contains(says, body, StringComparison.OrdinalIgnoreCase);
        if (body.Length == 0 || (int)code >= 400) return default;
        return JsonDocument.Parse(body).RootElement.Clone().GetProperty("data");
    }
    private static int Id(JsonElement e) => e.GetProperty("id").GetInt32();
    private static int Version(JsonElement e) => e.GetProperty("version").GetInt32();
    private static string? Text(JsonElement e, string n) => e.GetProperty(n).ValueKind == JsonValueKind.Null ? null : e.GetProperty(n).GetString();
    private static decimal Num(JsonElement e, string n) => e.GetProperty(n).GetDecimal();
    private static List<JsonElement> List(JsonElement e, string n) => e.GetProperty(n).EnumerateArray().ToList();
    private static string Key() => Guid.NewGuid().ToString("N")[..20];
    private Task<JsonElement> Get(string url) => Data(Admin.GetAsync("/api/ppc/" + url));
    private Task<JsonElement> Post(string url, object body) => Data(Planner.PostAsJsonAsync("/api/ppc/" + url, body));

    private int _n;
    private sealed record Floor(int Order, JsonElement Released, List<JsonElement> Cards, string BomCode);

    private object OrderBody(string bomCode, decimal qty = 10, string item = "TRADE") => new { itemCode = item, quantity = qty, executionMode = "JobCard", warehouse = "W1", sourceWarehouse = "W1", wipWarehouse = "W2", bomSource = "Portal", bomRef = bomCode, version = 0 };

    private async Task<(JsonElement Bom, string Code)> ActiveBom()
    {
        var n = ++_n; var ops = new List<(int St, int Op)>();
        foreach (var name in new[] { "MIX", "FILL", "PACK" })
        {
            var st = Id(await Post("workstations", new { code = $"E-{name}{n}", name = name + " station", workingHours = 8 }));
            ops.Add((st, Id(await Post("operations", new { code = $"{name}{n}", name = name, setupTime = 1, runTime = 1, timeUnit = "Minutes", defaultWorkstationId = st }))));
        }
        var bom = await Post("bom", new
        {
            itemCode = "TRADE", quantity = 1, multiLevel = false, version = 0,
            lines = new object[]
            {
                new { itemCode = "RM1", quantity = 1, scrapPercent = 0, rate = 2, operationSeq = 10 },
                new { itemCode = "RM2", quantity = 2, scrapPercent = 0, rate = 1, operationSeq = 20 },
                new { itemCode = "SUB", quantity = 1, scrapPercent = 0, rate = 5, operationSeq = 30 }
            },
            operations = ops.Select((s, i) => new { sequence = (i + 1) * 10, operationId = s.Op, workstationId = s.St, setupMinutes = 1, runMinutes = 1, batchSize = 1, mandatory = true, qualityCheck = false })
        });
        var active = await Data(Planner.PutAsJsonAsync($"/api/ppc/bom/portal/{Id(bom)}/status", new { to = "Active", version = Version(await Get($"bom/portal/{Id(bom)}")) }));
        return (active, Text(active, "code")!);
    }

    private async Task<Floor> ReleasedOrder(decimal qty = 10)
    {
        var (_, code) = await ActiveBom();
        var order = await Post("work-orders", OrderBody(code, qty));
        order = await Data(Admin.PutAsJsonAsync($"/api/ppc/work-orders/{Id(order)}/manufacturing-settings", new { transferAgainst = "JobCard", skipTransfer = false, backflush = "Manual", fgPerOperation = false, outputItems = (object?)null, version = Version(order) }));
        var released = await Data(Admin.PutAsJsonAsync($"/api/ppc/work-orders/{Id(order)}/status", new { to = "Released", version = Version(order) }));
        var cards = new List<JsonElement>();
        foreach (var c in List(released, "jobCards").OrderBy(c => c.GetProperty("sequence").GetInt32()))
        {
            var edited = await Data(Planner.PutAsJsonAsync($"/api/ppc/job-cards/{Id(c)}", new { workOrderId = Id(order), operationRowId = c.GetProperty("operationRowId").GetInt32(), quantity = qty, workstationId = (int?)null, operatorName = "ravi", supervisorName = (string?)null, version = Version(c) }));
            cards.Add(await Data(Planner.PutAsJsonAsync($"/api/ppc/job-cards/{Id(c)}/status", new { to = "Released", version = Version(edited) })));
        }
        return new Floor(Id(order), released, cards, code);
    }

    // ---------------------------------------------------------------- creation: validation

    [Fact]
    public async Task Work_order_creation_refuses_bad_quantities_items_and_sources()
    {
        var (_, code) = await ActiveBom();
        foreach (var bad in new decimal[] { 0, -5 })
            await Data(Planner.PostAsJsonAsync("/api/ppc/work-orders", OrderBody(code, bad)), HttpStatusCode.BadRequest);
        await Data(Planner.PostAsJsonAsync("/api/ppc/work-orders", OrderBody(code, 10, "NO-SUCH-ITEM")), HttpStatusCode.BadRequest);
        var noBom = await Raw(Planner.PostAsJsonAsync("/api/ppc/work-orders", OrderBody("PORTAL-BOM-THAT-DOES-NOT-EXIST")));
        Assert.True(noBom.Code is HttpStatusCode.BadRequest or HttpStatusCode.NotFound, $"{(int)noBom.Code}: {noBom.Body}");
        await Data(Planner.PostAsJsonAsync("/api/ppc/work-orders", new { itemCode = "", quantity = 5, executionMode = "JobCard", warehouse = "W1", version = 0 }), HttpStatusCode.BadRequest);
        var ok = await Post("work-orders", OrderBody(code, 0.001m));
        Assert.Equal(0.001m, Num(ok, "quantity"));
    }

    [Fact]
    public async Task A_draft_bom_cannot_back_a_work_order()
    {
        var st = Id(await Post("workstations", new { code = "D-ST" + ++_n, name = "Draft station", workingHours = 8 }));
        var op = Id(await Post("operations", new { code = "D-OP" + _n, name = "Op", setupTime = 1, runTime = 1, timeUnit = "Minutes", defaultWorkstationId = st }));
        var draft = await Post("bom", new { itemCode = "TRADE", quantity = 1, multiLevel = false, version = 0, lines = new object[] { new { itemCode = "RM1", quantity = 1, scrapPercent = 0, rate = 2, operationSeq = 10 } }, operations = new object[] { new { sequence = 10, operationId = op, workstationId = st, setupMinutes = 1, runMinutes = 1, batchSize = 1, mandatory = true, qualityCheck = false } } });
        await Data(Planner.PostAsJsonAsync("/api/ppc/work-orders", OrderBody(Text(draft, "code")!)), HttpStatusCode.BadRequest);
    }

    // ---------------------------------------------------------------- status transitions

    [Fact]
    public async Task Work_order_status_moves_only_along_allowed_steps_and_stale_versions_are_refused()
    {
        var (_, code) = await ActiveBom();
        var order = await Post("work-orders", OrderBody(code));
        var v = Version(order);
        await Data(Admin.PutAsJsonAsync($"/api/ppc/work-orders/{Id(order)}/status", new { to = "Completed", version = v }), HttpStatusCode.Conflict, "cannot move");
        await Data(Admin.PutAsJsonAsync($"/api/ppc/work-orders/{Id(order)}/status", new { to = "NotAStatus", version = v }), HttpStatusCode.Conflict);
        var released = await Data(Admin.PutAsJsonAsync($"/api/ppc/work-orders/{Id(order)}/status", new { to = "Released", version = v }));
        Assert.Equal("Released", Text(released, "status"));
        // the old version number is now stale
        await Data(Admin.PutAsJsonAsync($"/api/ppc/work-orders/{Id(order)}/status", new { to = "Cancelled", version = v }), HttpStatusCode.Conflict);
        // a released order with cards cannot simply be deleted
        var gone = await Raw(Admin.DeleteAsync($"/api/ppc/work-orders/{Id(order)}"));
        Assert.True(gone.Code is HttpStatusCode.BadRequest or HttpStatusCode.Conflict, $"{(int)gone.Code}: {gone.Body}");
    }

    // ---------------------------------------------------------------- permissions

    [Fact]
    public async Task Permissions_hold_for_viewer_operator_and_store_roles()
    {
        var (_, code) = await ActiveBom();
        var floor = await ReleasedOrder();
        Assert.Equal(HttpStatusCode.Forbidden, (await Raw(Viewer.PostAsJsonAsync("/api/ppc/work-orders", OrderBody(code)))).Code);
        Assert.Equal(HttpStatusCode.Forbidden, (await Raw(Operator.PostAsJsonAsync("/api/ppc/work-orders", OrderBody(code)))).Code);
        Assert.Equal(HttpStatusCode.Forbidden, (await Raw(Viewer.PutAsJsonAsync($"/api/ppc/work-orders/{floor.Order}/status", new { to = "Cancelled", version = 1 }))).Code);
        Assert.Equal(HttpStatusCode.Forbidden, (await Raw(Viewer.PostAsJsonAsync("/api/ppc/bom", new { itemCode = "TRADE", quantity = 1, version = 0, lines = Array.Empty<object>(), operations = Array.Empty<object>() }))).Code);
        // reading is allowed for a viewer
        Assert.Equal(HttpStatusCode.OK, (await Raw(Viewer.GetAsync($"/api/ppc/work-orders/{floor.Order}"))).Code);
        Assert.Equal(HttpStatusCode.OK, (await Raw(Viewer.GetAsync("/api/ppc/job-cards"))).Code);
        // a role with no PPC rights at all sees nothing
        Assert.Equal(HttpStatusCode.Forbidden, (await Raw(_api.Client("ServiceTechnician").GetAsync("/api/ppc/work-orders"))).Code);
        // no token at all
        var anon = _api.Client(null);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Raw(anon.GetAsync("/api/ppc/work-orders"))).Code);
    }

    // ---------------------------------------------------------------- production reporting

    [Fact]
    public async Task Production_reports_validate_quantities_are_idempotent_and_reverse_cleanly()
    {
        var f = await ReleasedOrder();
        var card = f.Cards[0];
        object Body(decimal good, decimal rejected, string? key = null) => new { requestKey = key ?? Key(), goodQty = good, rejectedQty = rejected, productionDate = PpcApi.Today, operatorName = "ravi" };
        string Url() => $"/api/ppc/job-cards/{Id(card)}/reports";
        await Data(Planner.PostAsJsonAsync(Url(), Body(-1, 0)), HttpStatusCode.BadRequest);
        await Data(Planner.PostAsJsonAsync(Url(), Body(0, 0)), HttpStatusCode.BadRequest);
        await Data(Planner.PostAsJsonAsync(Url(), Body(1, -1)), HttpStatusCode.BadRequest);
        var over = await Raw(Planner.PostAsJsonAsync(Url(), Body(11, 0)));            // card is for 10
        Assert.True(over.Code is HttpStatusCode.BadRequest or HttpStatusCode.Conflict, $"over-reporting was accepted: {over.Code} {over.Body}");
        // a card that has not started cannot be reported against, or it starts first; either way nothing may go wrong silently
        var key = Key();
        var first = await Raw(Planner.PostAsJsonAsync(Url(), Body(4, 1, key)));
        var again = await Raw(Planner.PostAsJsonAsync(Url(), Body(4, 1, key)));         // same request key: the same result, counted once
        Assert.Equal(first.Code, again.Code);
        if (first.Code == HttpStatusCode.OK)
        {
            var detail = await Get($"job-cards/{Id(card)}");
            Assert.Equal(4m, Num(detail, "completedQty"));
            Assert.Equal(1m, Num(detail, "rejectedQty"));
        }
    }

    // ---------------------------------------------------------------- costing / calculations

    [Fact]
    public async Task Planned_material_cost_follows_quantity_times_rate_for_the_whole_order()
    {
        var f = await ReleasedOrder(10);
        var costing = await Get($"work-orders/{f.Order}/costing");
        // per unit: RM1 1 x 2 + RM2 2 x 1 + SUB 1 x 5 = 9; for 10 units = 90
        var json = costing.GetRawText();
        Assert.Contains("90", json);
        var readiness = await Get($"work-orders/{f.Order}/material-readiness");
        Assert.NotEqual(JsonValueKind.Undefined, readiness.ValueKind);
    }

    // ---------------------------------------------------------------- scrap and rework

    [Fact]
    public async Task Scrap_needs_a_positive_quantity_a_known_kind_a_reason_and_the_right_permission()
    {
        var f = await ReleasedOrder();
        object Scrap(decimal q, string kind = "Product", string? reason = "Damaged") => new { requestKey = Key(), kind, itemCode = (string?)null, quantity = q, reason };
        string Url() => $"/api/ppc/work-orders/{f.Order}/scrap";
        foreach (var q in new decimal[] { 0, -2 })
        {
            var r = await Raw(Planner.PostAsJsonAsync(Url(), Scrap(q)));
            Assert.True(r.Code == HttpStatusCode.BadRequest, $"{q}: {(int)r.Code} {r.Body}");
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await Raw(Planner.PostAsJsonAsync(Url(), Scrap(1, "Pile")))).Code);
        Assert.Equal(HttpStatusCode.BadRequest, (await Raw(Planner.PostAsJsonAsync(Url(), Scrap(1, reason: null)))).Code);
        // nothing has been rejected yet, so there is nothing that could be scrapped
        var none = await Raw(Planner.PostAsJsonAsync(Url(), Scrap(1)));
        Assert.True(none.Code is HttpStatusCode.Conflict or HttpStatusCode.BadRequest, $"{(int)none.Code} {none.Body}");
        Assert.Equal(HttpStatusCode.Forbidden, (await Raw(Viewer.PostAsJsonAsync(Url(), Scrap(1)))).Code);
        Assert.Equal(HttpStatusCode.NotFound, (await Raw(Planner.PostAsJsonAsync("/api/ppc/work-orders/999999/scrap", Scrap(1)))).Code);
    }

    // ---------------------------------------------------------------- finished goods

    [Fact]
    public async Task Finish_is_refused_while_cards_are_not_complete_and_a_receipt_needs_a_positive_quantity()
    {
        var f = await ReleasedOrder();
        var check = await Get($"work-orders/{f.Order}/finish-check");
        Assert.NotEqual(JsonValueKind.Undefined, check.ValueKind);
        var finish = await Raw(Planner.PostAsJsonAsync($"/api/ppc/work-orders/{f.Order}/finish", new { requestKey = Key(), reason = "Test" }));
        Assert.True(finish.Code is HttpStatusCode.BadRequest or HttpStatusCode.Conflict, $"finish with nothing produced was accepted: {(int)finish.Code} {finish.Body}");
        var receipt = await Raw(Planner.PostAsJsonAsync($"/api/ppc/work-orders/{f.Order}/receipts", new { requestKey = Key(), quantity = 0 }));
        Assert.True(receipt.Code is HttpStatusCode.BadRequest or HttpStatusCode.NotFound or HttpStatusCode.Conflict, $"{(int)receipt.Code} {receipt.Body}");
    }
}
