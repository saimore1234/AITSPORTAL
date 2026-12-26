using System.Data;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Http;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using SAPB1.Api.Controllers;
using SAPB1.Api.Interfaces;
using Xunit;
using System.Security.Claims;

public class Batch135Tests {
 sealed class Ctx(string company,string connection) : ICompanyContext,IPortalConnectionFactory {
  public string CompanyCode=>company;
  public string Username=>"Batch135DemoTest";
  public IDbConnection CreateConnection()=>new SqlConnection(connection);
 }
 [Fact]
 public async Task DemoLedgerAndEvidence(){
  var cs=Environment.GetEnvironmentVariable("AITS_BATCH135_TEST");
  if(string.IsNullOrEmpty(cs))return;
  using var db=new SqlConnection(cs);
  db.Open();
  Assert.Equal("SapB1Portal_ServiceDemo",db.Database);

  Batch135Controller As(string company){
   var ctx=new Ctx(company,cs);
   return new Batch135Controller(ctx){ ControllerContext=new ControllerContext{HttpContext=new DefaultHttpContext{
    RequestServices=new ServiceCollection().AddSingleton<ICompanyContext>(ctx).BuildServiceProvider(),
    User=new ClaimsPrincipal(new ClaimsIdentity(new[]{new Claim(ClaimTypes.Name,ctx.Username)},"demo"))}}};
  }
  var c=As("AOPL");var other=As("OTHER");
  var testKey=Guid.NewGuid();
  var testActor="B135-"+testKey.ToString("N")[..10];
  var ctxDemo=new Ctx("AOPL",cs);
  var factory=new Batch135OrdersController(ctxDemo){ControllerContext=As("AOPL").ControllerContext};
  factory.HttpContext.User=new ClaimsPrincipal(new ClaimsIdentity(new[]{new Claim(ClaimTypes.Name,testActor)},"demo"));
  var otherFactory=new Batch135OrdersController(ctxDemo){ControllerContext=As("OTHER").ControllerContext};
  var request=new Batch135OrdersController.RequestData(1450m,testKey);
  Assert.IsType<NotFoundResult>(otherFactory.Create(request));
  Assert.IsType<OkObjectResult>(factory.Preview(1450m));
  int Create()=>Assert.IsType<Batch135OrdersController.Created>(Assert.IsType<OkObjectResult>(factory.Create(request)).Value).OrderId;
  var wo=Create();
  try{
  Assert.Equal(wo,Create());
  Assert.IsType<ConflictObjectResult>(factory.Create(request with{Quantity=1300}));
  Assert.Equal(12,db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcJobCards WHERE WorkOrderId=@wo AND Status='Draft'",new{wo}));
  Assert.Equal(1750m,db.ExecuteScalar<decimal>("SELECT RequiredQty FROM PpcWorkOrderMaterials WHERE WorkOrderId=@wo AND ItemCode='TEST135-1'",new{wo}));
  var ids=(wo:wo,card:db.ExecuteScalar<int>("SELECT MIN(Id) FROM PpcJobCards WHERE WorkOrderId=@wo",new{wo}));
  int Version()=>db.ExecuteScalar<int>("SELECT ISNULL(MAX(Id),0) FROM PpcBatch135Log WHERE WorkOrderId=@wo",new {ids.wo});
  var e=new Batch135Controller.Entry(ids.card,Guid.NewGuid(),0,DateTimeOffset.UtcNow,"Receipt","test","135","",new(),10,0,"Transfer");
   Assert.IsType<NotFoundResult>(other.Append(ids.wo,e));
   Assert.IsType<OkResult>(c.Append(ids.wo,e));
   int v=Version();Assert.True(v>0);Assert.IsType<ConflictObjectResult>(c.Append(wo,e with{Qty=999}));
   Assert.IsType<OkResult>(c.Append(ids.wo,e));Assert.Equal(v,Version());
   Assert.IsType<ConflictObjectResult>(c.Append(ids.wo,e with{Key=Guid.NewGuid()}));
   Assert.IsType<BadRequestObjectResult>(c.Append(ids.wo,e with{Key=Guid.NewGuid(),Version=v,Kind="Withdrawal",Qty=11}));
   Assert.IsType<OkResult>(c.Append(ids.wo,e with{Key=Guid.NewGuid(),Version=v,Kind="Withdrawal",Qty=4}));
   var template=db.ExecuteScalar<int>("SELECT TOP 1 Id FROM PpcB135Template WHERE CompanyCode='AOPL' AND Code='DS-FRACTION' AND Status='Active' ORDER BY Version DESC");
   var interval=e with{Key=Guid.NewGuid(),Version=Version(),Kind="Interval",Qty=0,TemplateId=template,Values=new(){["top"]="invalid"}};
   Assert.IsType<BadRequestObjectResult>(c.Append(ids.wo,interval));
   interval.Values["time"]="10:30";
   Assert.IsType<BadRequestObjectResult>(c.Append(ids.wo,interval));
   interval.Values["top"]="0";interval.Values["fractionNo"]="1";
   Assert.IsType<OkResult>(c.Append(ids.wo,interval));
   Assert.Contains("DS-FRACTION v",db.ExecuteScalar<string>("SELECT Detail FROM PpcBatch135Log WHERE Id=@id",new{id=Version()})!);
   var file="%PDF-test"u8.ToArray();
   Assert.IsType<OkResult>(c.Append(ids.wo,e with{Key=Guid.NewGuid(),Version=Version(),Kind="QC",Values=new(){["Sample ID"]="S",["Result"]="review",["_file"]="data:application/pdf;base64,"+Convert.ToBase64String(file)}}));
   Assert.Equal(file,Assert.IsType<FileContentResult>(c.Evidence(ids.wo,Version())).FileContents);
   Assert.IsType<NotFoundResult>(other.Evidence(ids.wo,Version()));
   var plant=new Batch135PlantController(ctxDemo){ControllerContext=c.ControllerContext};
   var materials=new SAPB1.Api.Services.Ppc.Execution.MaterialService(ctxDemo,null!,TimeProvider.System,null!,null!);
   System.Text.Json.JsonElement Data(IActionResult action)=>System.Text.Json.JsonSerializer.SerializeToElement(Assert.IsType<OkObjectResult>(action).Value);
   Assert.Equal(12,Data(plant.Intervals(wo)).GetProperty("cards").GetArrayLength());
   Assert.False(Data(await plant.Costing(wo,materials)).GetProperty("complete").GetBoolean());
   var cards=db.Query<int>("SELECT j.Id FROM PpcJobCards j JOIN PpcWorkOrderOperations o ON o.Id=j.OperationRowId WHERE j.WorkOrderId=@wo ORDER BY o.Sequence",new{wo}).ToArray();
   var sheets=db.Query<(int Id,string Code,string Kind,string Fields)>("SELECT Id,Code,Kind,Fields FROM PpcB135Template WHERE CompanyCode='AOPL' AND Status='Active' ORDER BY Code").ToList();
   Assert.Contains(sheets,s=>s.Kind=="QC");
   void Record(int index,int id,string kind,string json){
     var values=System.Text.Json.JsonSerializer.Deserialize<List<Batch135PlantController.TemplateField>>(json,new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))!.ToDictionary(f=>f.Key,f=>f.Type switch{"number"=>"1","time"=>"10:15","check"=>"Yes",_=>"TEST ONLY"});
     Assert.IsType<OkResult>(c.Append(wo,e with{Card=cards[index],Key=Guid.NewGuid(),Version=Version(),Kind=kind=="QC"?"QC":"Interval",TemplateId=id,Values=values,Qty=0}));
   }
   var used=new HashSet<int>();
   for(int i=0;i<12;i++){
     var code=(i+1) switch{6=>"FFE03-HOURLY",9 or 10=>"C0910-HOURLY",7 or 11 or 12=>"DS-FRACTION",_=>"BATCHSHEET-39"};
     var s=sheets.Single(t=>t.Code==code);
     Record(i,s.Id,s.Kind,s.Fields);used.Add(s.Id);
   }
   foreach(var s in sheets.Where(s=>!used.Contains(s.Id)))Record(0,s.Id,s.Kind,s.Fields);
   foreach(var cat in new[]{"Materials","Equipment","Labour","Overhead","Utilities","Credit"})
     Assert.IsType<OkResult>(c.Append(wo,e with{Key=Guid.NewGuid(),Version=Version(),Kind="Cost",Category=cat,Qty=2,Rate=100}));
   Assert.Equal(System.Text.Json.JsonValueKind.Null,Data(await plant.Costing(wo,materials)).GetProperty("perKg").ValueKind);
   Assert.IsType<OkResult>(c.Append(wo,e with{Key=Guid.NewGuid(),Version=Version(),Kind="Released kg",Qty=100}));
   var cost=Data(await plant.Costing(wo,materials));
   Assert.Equal(800m,cost.GetProperty("total").GetDecimal());
   Assert.Equal(8m,cost.GetProperty("perKg").GetDecimal());
   var intervals=Data(plant.Intervals(wo)).GetProperty("cards").EnumerateArray().ToArray();
   Assert.Equal("FFE03-HOURLY",intervals.Single(r=>r.GetProperty("card").GetInt32()==cards[5]).GetProperty("sheetCode").GetString());
   db.Execute("UPDATE PpcWorkOrderOperations SET Sequence=106 WHERE WorkOrderId=@wo AND Sequence=6",new{wo});
   var moved=Data(plant.Intervals(wo)).GetProperty("cards").EnumerateArray().Single(r=>r.GetProperty("card").GetInt32()==cards[5]);
   Assert.Equal(106,moved.GetProperty("Seq").GetInt32());
   Assert.Equal("FFE03-HOURLY",moved.GetProperty("sheetCode").GetString());
   Assert.Equal("On time",moved.GetProperty("State").GetString());
   Assert.Equal(6,intervals.Count(r=>r.GetProperty("State").GetString()=="On time"));
   var logs=Data(plant.Bmr(wo)).GetProperty("log").EnumerateArray().ToArray();
   Assert.Equal(12,logs.Select(x=>x.GetProperty("jobCard").GetInt32()).Distinct().Count());
   foreach(var sheet in sheets)Assert.Contains(logs,l=>l.GetProperty("detail").GetString()!.Contains(sheet.Code+" v"));

  }finally{
    db.Execute(@"SET XACT_ABORT ON; BEGIN TRAN;
      IF EXISTS(SELECT 1 FROM PpcWorkOrders WHERE Id=@wo AND RequestKey=@key AND CreatedBy=@testActor AND CompanyCode='AOPL' AND Status='Draft') BEGIN
        DELETE FROM PpcBatch135Log WHERE WorkOrderId=@wo AND Actor='Batch135DemoTest';
        DELETE FROM PpcJobCards WHERE WorkOrderId=@wo AND CreatedBy=@testActor;
        DELETE FROM PpcWorkOrders WHERE Id=@wo;
      END; COMMIT;",new{wo,key="B135-"+testKey.ToString("N"),testActor});
  }
 }
}





