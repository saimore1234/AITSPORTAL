using System.Data;
using System.Reflection;
using System.Security.Claims;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using SAPB1.Api.Auth;
using SAPB1.Api.Controllers;
using SAPB1.Api.Interfaces;
using Xunit;

/// <summary>Demo-database tests for Batch 135 quality records (e-signature, deviation, olfactory, downtime CAPA, tanks).
/// Gated by AITS_BATCH135_TEST (demo DB connection string). Users are QUnitA/B/C; every row they create is deleted afterwards.</summary>
public class Batch135QualityTests
{
    sealed class Ctx(string company, string user, string cs) : ICompanyContext, IPortalConnectionFactory
    {
        public string CompanyCode => company; public string Username => user;
        public IDbConnection CreateConnection() => new SqlConnection(cs);
    }
    public class FakeAdmin : DispatchProxy
    {
        public Dictionary<string, PortalUserRecord> Users = new();
        protected override object? Invoke(MethodInfo? m, object?[]? a)
        {
            if (m!.Name == "GetUserByUsernameAsync") return Task.FromResult(Users.GetValueOrDefault((string)a![0]!));
            throw new NotSupportedException(m.Name);
        }
    }
    const string Pw = "QUnit-Pass-1";
    static T Make<T>(string company, string user, string cs, FakeAdmin admin, Func<Ctx, T> f) where T : ControllerBase
    {
        var c = f(new Ctx(company, user, cs));
        c.ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext {
            RequestServices = new ServiceCollection().AddSingleton<ICompanyContext>(new Ctx(company, user, cs)).BuildServiceProvider(),
            User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Name, user) }, "test")) } };
        return c;
    }
    static int Status(IActionResult r) => r switch { ObjectResult o => o.StatusCode ?? 200, StatusCodeResult s => s.StatusCode, _ => 200 };

    [Fact]
    public void Every_write_endpoint_requires_ppc_edit_and_every_read_is_authorised()
    {
        foreach (var t in new[] { typeof(Batch135QualityController), typeof(Batch135PlantController) })
        {
            Assert.NotNull(t.BaseType); // PpcMasterControllerBase carries [Authorize] [BlockRestricted] [RequirePermission("PPC.View")]
            Assert.Contains(t.BaseType!.GetCustomAttributes(true), a => a is Microsoft.AspNetCore.Authorization.AuthorizeAttribute);
            Assert.Contains(t.BaseType.GetCustomAttributes(true), a => a is RequirePermissionAttribute);
            foreach (var m in t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly))
            {
                if (m.GetCustomAttributes(typeof(HttpPostAttribute), true).Length == 0) continue;
                Assert.True(m.GetCustomAttributes(typeof(RequirePermissionAttribute), true).Length > 0, $"{t.Name}.{m.Name} is a POST without RequirePermission");
            }
        }
    }

    [Fact]
    public async Task Quality_records_enforce_two_person_rules()
    {
        var cs = Environment.GetEnvironmentVariable("AITS_BATCH135_TEST");
        if (string.IsNullOrEmpty(cs)) return;
        using var db = new SqlConnection(cs); db.Open();
        Assert.Equal("SapB1Portal_ServiceDemo", db.Database);
        var wo = db.QuerySingle<int>("SELECT TOP 1 Id FROM PpcWorkOrders WHERE CompanyCode='AOPL' AND BomCode='TEST-AITS-135' ORDER BY Id");
        var card = db.QuerySingle<int>("SELECT TOP 1 Id FROM PpcJobCards WHERE WorkOrderId=@wo ORDER BY Id", new { wo });
        var admin = DispatchProxy.Create<IAdminService, FakeAdmin>(); var fake = (FakeAdmin)(object)admin;
        foreach (var u in new[] { "QUnitA", "QUnitB", "QUnitC" }) fake.Users[u] = new PortalUserRecord { Username = u, IsActive = true, PasswordHash = PasswordHasher.HashPassword(Pw) };
        var tracker = new LoginAttemptTracker(new ConfigurationBuilder().Build());
        Batch135QualityController Q(string user, string company = "AOPL") => Make(company, user, cs, fake, c => new Batch135QualityController(c, admin, tracker));
        Batch135PlantController P(string user) => Make("AOPL", user, cs, fake, c => new Batch135PlantController(c));
        var a = Q("QUnitA"); var b = Q("QUnitB"); var cc = Q("QUnitC"); var other = Q("QUnitA", "OTHER");
        int extraLog = 0, timeLog = 0;
        try
        {
            // ---- deviations
            var id = (int)(((dynamic)((OkObjectResult)a.RaiseDeviation(wo, new(card, "Temperature", "Major", "Pot temperature above printed range", "92", "max ? (not approved)", null, null))).Value!).id);
            Assert.IsType<NotFoundResult>(other.RaiseDeviation(wo, new(null, "Time", "Minor", "x", null, null, null, null)));
            Assert.IsType<BadRequestObjectResult>(a.RaiseDeviation(wo, new(null, "Nonsense", "Minor", "x", null, null, null, null)));
            Assert.Equal(403, Status(a.DecideDeviation(wo, id, new(true, null))));
            Assert.IsType<NotFoundResult>(other.Deviations(wo));   // another company cannot see this order
            Assert.IsType<OkResult>(b.DecideDeviation(wo, id, new(true, "continue under QA watch")));
            Assert.IsType<ConflictObjectResult>(b.CloseDeviation(wo, id));           // needs root cause and CAPA
            Assert.IsType<OkResult>(b.DeviationCapa(wo, id, new("Steam valve", "Replace trap", "Maint", false)));
            Assert.Equal(403, Status(a.CloseDeviation(wo, id)));                     // raiser cannot close
            Assert.IsType<OkResult>(b.CloseDeviation(wo, id));
            // ---- olfactory
            var o = (int)(((dynamic)((OkObjectResult)a.Evaluate(wo, new(card, "Dist-2 F3", null, "REF-1", "Sweet, clean", "Pass"))).Value!).id);
            Assert.Equal(403, Status(a.PanelDecide(wo, o, new(true, null))));
            Assert.IsType<ConflictObjectResult>(a.Freeze(wo, o));                    // not panel-approved
            Assert.IsType<OkResult>(b.PanelDecide(wo, o, new(true, "matches reference")));
            Assert.IsType<OkResult>(a.Freeze(wo, o));
            var f = (int)(((dynamic)((OkObjectResult)a.Evaluate(wo, new(null, "Dist-2 F4", null, null, "Harsh", "Fail"))).Value!).id);
            Assert.IsType<ConflictObjectResult>(b.PanelDecide(wo, f, new(true, null))); // a Fail cannot be approved
            // ---- downtime
            timeLog = db.ExecuteScalar<int>("INSERT PpcJobCardTimeLogs(CompanyCode,JobCardId,Kind,OperatorName,StartedAt,EndedAt,Reason) OUTPUT INSERTED.Id VALUES('AOPL',@card,'Downtime','QUnit',DATEADD(HOUR,-3,SYSUTCDATETIME()),DATEADD(HOUR,-2,SYSUTCDATETIME()),'QUNIT')", new { card });
            Assert.IsType<BadRequestObjectResult>(a.Classify(wo, timeLog, new("Mechanical", null, null, null, null)));
            Assert.IsType<BadRequestObjectResult>(a.Classify(wo, timeLog, new("Bogus", null, null, null, null)));
            Assert.IsType<OkObjectResult>(a.Classify(wo, timeLog, new("Mechanical", "Pump seal", "Replace seal", "Maint", DateOnly.FromDateTime(DateTime.Today.AddDays(7)))));
            Assert.Equal(403, Status(a.CloseDowntime(wo, timeLog, new("checked"))));
            Assert.IsType<OkResult>(b.CloseDowntime(wo, timeLog, new("ran 24 h without leak")));
            // ---- e-signature
            Assert.IsType<BadRequestObjectResult>(await a.Sign(wo, new(card, "Operator", "wrong", null)));
            Assert.IsType<ConflictObjectResult>(await a.Sign(wo, new(card, "Supervisor", Pw, null)));   // operator first
            Assert.IsType<OkObjectResult>(await a.Sign(wo, new(card, "Operator", Pw, null)));
            Assert.IsType<ConflictObjectResult>(await b.Sign(wo, new(card, "Operator", Pw, null)));     // role already signed
            Assert.IsType<ConflictObjectResult>(await a.Sign(wo, new(card, "Supervisor", Pw, null)));   // same person
            Assert.IsType<OkObjectResult>(await b.Sign(wo, new(card, "Supervisor", Pw, null)));
            Assert.IsType<ConflictObjectResult>(await cc.Sign(wo, new(null, "QA", Pw, null)));          // other cards unsigned
            Assert.IsType<NotFoundResult>(await other.Sign(wo, new(card, "Operator", Pw, null)));
            var json = JsonSerializer.Serialize(((OkObjectResult)a.Signoffs(wo)).Value); Assert.DoesNotContain("\"stale\":true", json);
            extraLog = db.ExecuteScalar<int>("INSERT PpcJobCardTimeLogs(CompanyCode,JobCardId,Kind,OperatorName,StartedAt,EndedAt,Reason) OUTPUT INSERTED.Id VALUES('AOPL',@card,'Work','QUnit',DATEADD(HOUR,-1,SYSUTCDATETIME()),SYSUTCDATETIME(),'QUNIT')", new { card });
            json = JsonSerializer.Serialize(((OkObjectResult)a.Signoffs(wo)).Value); Assert.Contains("\"stale\":true", json);   // a record changed after signing
            Assert.Equal(403, Status(b.Revoke(wo, db.QuerySingle<int>("SELECT Id FROM PpcB135Signoff WHERE WorkOrderId=@wo AND Role='Operator' AND Status='Active' AND SignedBy='QUnitA'", new { wo }), new("x"))));
            Assert.IsType<OkObjectResult>(a.Revoke(wo, db.QuerySingle<int>("SELECT Id FROM PpcB135Signoff WHERE WorkOrderId=@wo AND Role='Operator' AND Status='Active' AND SignedBy='QUnitA'", new { wo }), new("re-read after change")));
            Assert.Equal(0, db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Signoff WHERE WorkOrderId=@wo AND Status='Active' AND SignedBy LIKE 'QUnit%'", new { wo })); // supervisor revoked with it
            // ---- handover
            Assert.IsType<BadRequestObjectResult>(a.StartHandover(wo, new("Z", null)));
            var hid = (int)(((dynamic)((OkObjectResult)a.StartHandover(wo, new("A", "unit test"))).Value!).id);
            Assert.IsType<ConflictObjectResult>(a.StartHandover(wo, new("B", null)));          // previous one not acknowledged
            Assert.Equal(403, Status(a.Acknowledge(wo, hid, new(null))));                      // outgoing cannot acknowledge
            Assert.IsType<NotFoundResult>(other.Handovers(wo));
            Assert.IsType<OkResult>(b.Acknowledge(wo, hid, new("read")));
            Assert.IsType<ConflictObjectResult>(b.Acknowledge(wo, hid, new(null)));
            // ---- tanks
            var p = P("QUnitA");
            Assert.IsType<OkObjectResult>(a.AddTank(new("QU-T1", "unit tank", "Intermediate", 1000, null)));
            Assert.IsType<ConflictObjectResult>(a.AddTank(new("qu-t1", "dup", "Intermediate", null, null)));
            Assert.IsType<BadRequestObjectResult>(a.AddTank(new("QU-T2", "x", "Weird", null, null)));
            var t0 = DateTimeOffset.UtcNow.AddHours(-5);
            Assert.IsType<OkObjectResult>(p.AddTankEvent("QU-T1", new(null, t0, "Opening", 800, null, "L1", null, null, null, null, null, null, false)));
            Assert.IsType<BadRequestObjectResult>(p.AddTankEvent("QU-T1", new(null, t0.AddHours(1), "Receipt", 300, null, "L2", null, null, null, null, null, null, false))); // over capacity
            Assert.IsType<ConflictObjectResult>(a.SetActive("QU-T1", new(false)));    // still holds 800 kg
            Assert.Equal(1, db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Tank WHERE Code='QU-T1' AND CompanyCode='AOPL'"));
            Assert.Equal(0, db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Tank WHERE Code='QU-T1' AND CompanyCode='OTHER'"));
        }
        finally
        {
            db.Execute("DELETE FROM PpcB135DowntimeClass WHERE TimeLogId IN(SELECT Id FROM PpcJobCardTimeLogs WHERE Reason='QUNIT')");
            db.Execute("DELETE FROM PpcJobCardTimeLogs WHERE Reason='QUNIT'");
            db.Execute("DELETE FROM PpcB135Signoff WHERE SignedBy LIKE 'QUnit%'");
            db.Execute("DELETE FROM PpcB135Deviation WHERE RaisedBy LIKE 'QUnit%'");
            db.Execute("DELETE FROM PpcB135Olfactory WHERE EvaluatedBy LIKE 'QUnit%'");
            db.Execute("DELETE FROM PpcB135TankEvent WHERE TankId IN(SELECT Id FROM PpcB135Tank WHERE Code='QU-T1')");
            db.Execute("DELETE FROM PpcB135Tank WHERE Code='QU-T1'");
            db.Execute("DELETE FROM PpcB135Handover WHERE FromUser LIKE 'QUnit%'");
            db.Execute("DELETE FROM PpcB135Audit WHERE Actor LIKE 'QUnit%'");
        }
    }
}
