using System.Data;
using System.Security.Claims;
using Dapper;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using SAPB1.Api.Controllers;
using SAPB1.Api.Interfaces;
using Xunit;

/// <summary>Demo-database tests for the Batch 135 plant extension. Skipped unless AITS_BATCH135_TEST names the demo database.
/// Every row they create is tagged and deleted afterwards; the temporary tank TEST-UT never touches ST-17.</summary>
public class Batch135PlantTests
{
    sealed class Ctx(string company, string user, string cs) : ICompanyContext, IPortalConnectionFactory
    {
        public string CompanyCode => company; public string Username => user;
        public IDbConnection CreateConnection() => new SqlConnection(cs);
    }
    static Batch135PlantController As(string company, string user, string cs)
    {
        var ctx = new Ctx(company, user, cs);
        return new Batch135PlantController(ctx) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext {
            RequestServices = new ServiceCollection().AddSingleton<ICompanyContext>(ctx).BuildServiceProvider(),
            User = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Name, user) }, "test")) } } };
    }
    static void Ok(IActionResult r) => Assert.IsType<OkObjectResult>(r is OkResult ? new OkObjectResult(null) : r);

    [Fact]
    public void Tank_ledger_two_person_controls_qc_and_balance()
    {
        var cs = Environment.GetEnvironmentVariable("AITS_BATCH135_TEST");
        if (string.IsNullOrEmpty(cs)) return;
        using var db = new SqlConnection(cs); db.Open();
        Assert.Equal("SapB1Portal_ServiceDemo", db.Database);
        var wo = db.QuerySingle<int>("SELECT Id FROM PpcWorkOrders WHERE CompanyCode='AOPL' AND BomCode='TEST-AITS-135'");
        var a = As("AOPL", "PlantUnitA", cs); var b = As("AOPL", "PlantUnitB", cs); var other = As("OTHER", "PlantUnitX", cs);
        var t0 = DateTimeOffset.UtcNow.AddHours(-10);
        try
        {
            db.Execute("INSERT PpcB135Tank(CompanyCode,Code,Name) VALUES('AOPL','TEST-UT','unit test tank')");
            Batch135PlantController.TankEventIn Ev(int h, string kind, decimal? kg, string? lot = null, string? dest = null, string? xfer = null, string? basis = null, decimal? level = null) =>
                new(null, t0.AddHours(h), kind, kg, level, lot, null, dest, xfer, null, basis, null, false);
            // receipts, a withdrawal, then a duplicate transfer reference and a negative balance
            Assert.IsType<OkObjectResult>(a.AddTankEvent("TEST-UT", Ev(0, "Opening", 1000, "A")));
            Assert.IsType<OkObjectResult>(a.AddTankEvent("TEST-UT", Ev(1, "Receipt", 3000, "B", xfer: "TK-1")));
            Assert.IsType<ConflictObjectResult>(a.AddTankEvent("TEST-UT", Ev(2, "Receipt", 5, "C", xfer: "TK-1")));
            Assert.IsType<OkObjectResult>(a.AddTankEvent("TEST-UT", Ev(3, "Withdrawal", 2000, dest: "DS-04")));
            Assert.IsType<BadRequestObjectResult>(a.AddTankEvent("TEST-UT", Ev(4, "Withdrawal", 2001, dest: "DS-05")));
            // inserting an EARLIER withdrawal that would starve the later one is refused
            Assert.IsType<BadRequestObjectResult>(a.AddTankEvent("TEST-UT", Ev(2, "Withdrawal", 2500, dest: "DS-05")));
            var tank = Assert.IsType<OkObjectResult>(a.Tank("TEST-UT"));
            Assert.Contains("\"Balance\":2000", System.Text.Json.JsonSerializer.Serialize(tank.Value));
            // company isolation
            Assert.IsType<NotFoundResult>(other.Tank("TEST-UT"));
            // voiding the receipt that the withdrawal depends on is refused
            var rid = db.QuerySingle<int>("SELECT Id FROM PpcB135TankEvent WHERE TransferRef='TK-1' AND Status<>'Voided'");
            Assert.IsType<ConflictObjectResult>(a.VoidEvent("TEST-UT", rid, new("test")));
            // calibration: author cannot approve; another user can; calibrated quantity then works
            var cal = Assert.IsType<OkObjectResult>(a.AddCalibration("TEST-UT", new("Linear", 27.72m, null, "unit test certificate")));
            var calId = (int)cal.Value!.GetType().GetProperty("id")!.GetValue(cal.Value)!;
            Assert.IsType<BadRequestObjectResult>(a.ApproveCalibration("TEST-UT", calId));
            Assert.IsType<OkResult>(b.ApproveCalibration("TEST-UT", calId));
            Assert.IsType<OkObjectResult>(a.AddTankEvent("TEST-UT", Ev(5, "Receipt", null, "C", basis: "Calibrated", level: 10)));
            Assert.Equal(277.2m, db.QuerySingle<decimal>("SELECT MassKg FROM PpcB135TankEvent WHERE Lot='C' AND TankId=(SELECT Id FROM PpcB135Tank WHERE Code='TEST-UT')"));
            // QC: results need a spec revision, the author cannot approve, another user can
            var q = Assert.IsType<OkObjectResult>(a.QcCreate(wo, new(Guid.NewGuid(), null, "PlantUnit sample", "x", "GC", t0, "A", "test")));
            var qid = (int)q.Value!.GetType().GetProperty("id")!.GetValue(q.Value)!;
            Assert.IsType<NotFoundResult>(other.QcCreate(wo, new(Guid.NewGuid(), null, "x", null, null, null, null, null)));
            Assert.IsType<BadRequestObjectResult>(a.QcSetResult(wo, qid, new(new() { ["GC"] = "98" }, null, null, null)));
            Assert.IsType<OkResult>(a.QcSetResult(wo, qid, new(new() { ["GC"] = "98" }, "SPEC-TEST", null, "data:application/pdf;base64," + Convert.ToBase64String("%PDF-1"u8.ToArray()))));
            Assert.IsType<BadRequestObjectResult>(a.QcDecide(wo, qid, new(true, null)));
            Assert.IsType<OkResult>(b.QcDecide(wo, qid, new(true, "ok")));
            Assert.Equal("Approved", db.QuerySingle<string>("SELECT Status FROM PpcB135QcRequest WHERE Id=@qid", new { qid }));
            Assert.IsType<FileContentResult>(a.QcFile(wo, qid));
            Assert.IsType<NotFoundResult>(other.QcFile(wo, qid));
            Assert.IsType<ConflictObjectResult>(b.QcDecide(wo, qid, new(false, null)));
            // balance: measured rows close a stage within tolerance
            foreach (var (dir, cat, kg) in new[] { ("Input", "feed", 1000m), ("Output", "pure", 900m), ("Loss", "residue", 60m), ("Loss", "vapour", 40m) })
                Assert.IsType<OkObjectResult>(a.AddBalance(wo, new(Guid.NewGuid(), "UT stage", dir, cat, kg, "Measured", "unit test", null, false)));
            var bal = System.Text.Json.JsonSerializer.Serialize(Assert.IsType<OkObjectResult>(a.Balance(wo, 2m)).Value);
            Assert.Contains("\"closed\":true", bal);
            Assert.IsType<OkObjectResult>(a.AddBalance(wo, new(Guid.NewGuid(), "UT stage", "Loss", "extra", 50, "Measured", null, null, false)));
            Assert.Contains("\"closed\":false", System.Text.Json.JsonSerializer.Serialize(Assert.IsType<OkObjectResult>(a.Balance(wo, 2m)).Value));
        }
        finally
        {
            db.Execute("DELETE FROM PpcB135TankEvent WHERE TankId IN(SELECT Id FROM PpcB135Tank WHERE Code='TEST-UT')");
            db.Execute("DELETE FROM PpcB135TankCalibration WHERE TankId IN(SELECT Id FROM PpcB135Tank WHERE Code='TEST-UT')");
            db.Execute("DELETE FROM PpcB135Tank WHERE Code='TEST-UT'");
            db.Execute("DELETE FROM PpcB135QcRequest WHERE SampleName='PlantUnit sample'");
            db.Execute("DELETE FROM PpcB135Balance WHERE Stage='UT stage'");
            db.Execute("DELETE FROM PpcB135Audit WHERE Actor LIKE 'PlantUnit%'");
        }
    }
}
