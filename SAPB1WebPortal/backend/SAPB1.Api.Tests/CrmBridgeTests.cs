using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Data.SqlClient;
using SAPB1.Api.Controllers;
using SAPB1.Api.Interfaces;
using Dapper;
using Xunit;
using System.Data;
using System.Net.Http.Json;
using System.Text.Json;
public class CrmBridgeTests{
 sealed class Mock:HttpMessageHandler,IHttpClientFactory,ICompanyContext,IPortalConnectionFactory{
  public string CompanyCode{get;}="Z"+Guid.NewGuid().ToString("N");
  public string Username=>"CrmDemoTest";
  public IDbConnection CreateConnection()=>new SqlConnection(Environment.GetEnvironmentVariable("AITS_ERP_TEST_DB"));
  public HttpClient CreateClient(string name)=>new(this,false);
  public int posts,puts;public bool timeout;
  protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct){
   if(request.Method==HttpMethod.Get)return new(System.Net.HttpStatusCode.OK){Content=JsonContent.Create(new{docs=new[]{new{name="Lead",fields=new[]{new{fieldname="first_name",fieldtype="Data",label="First name",reqd=1}}}}})};
   if(request.Method==HttpMethod.Post)posts++;else if(request.Method==HttpMethod.Put&&request.RequestUri!.AbsolutePath.EndsWith("/DEMO-1"))puts++;
   if(timeout)throw new TaskCanceledException();
   var values=await request.Content!.ReadFromJsonAsync<Dictionary<string,string>>();
   Assert.Single(values!);Assert.Equal("Anita",values!["first_name"]);
   return new(System.Net.HttpStatusCode.OK){Content=JsonContent.Create(new{data=new{name="DEMO-1"}})};
  }
 }
 [Fact]public async Task CheckSync(){
 if(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("AITS_ERP_TEST_DB")))return;
 using var tx=new System.Transactions.TransactionScope(System.Transactions.TransactionScopeAsyncFlowOption.Enabled);
 var m=new Mock();var keys=new EphemeralDataProtectionProvider();
 var svc=new ServiceCollection().AddMemoryCache().AddSingleton<IDataProtectionProvider>(keys).AddSingleton<IHttpClientFactory>(m).BuildServiceProvider();
 using var db=m.CreateConnection();
 var origin="https://demo.invalid";
 db.Execute("INSERT PortalErpNext(Company,Origin,LoginName,ExternalCompany,ProtectedToken,Enabled,UpdatedBy,Mode) VALUES(@CompanyCode,@origin,'Test','Demo',@token,1,@Username,'ReadWrite');INSERT PortalErpModule(Company,Module,CanRead,CanCreate,CanUpdate,CanSubmit,UpdatedBy) VALUES(@CompanyCode,'CRM',1,1,1,0,@Username)",new{m.CompanyCode,origin,m.Username,token=keys.CreateProtector("Portal.ErpNext.v1",m.CompanyCode,origin,"Test").Protect("test:demo")});
 var controller=new CrmController(m,m,null!){ControllerContext=new ControllerContext{HttpContext=new DefaultHttpContext{RequestServices=svc}}};
 var input=new CrmController.Input("lead",0,new(){["name"]="Anita",["status"]="Open",["tags"]="test",["erpFields"]="{}"},origin+" / Demo",JsonSerializer.Serialize(new{first_name="Anita",docstatus=1}));
 var created=Assert.IsType<OkObjectResult>(await controller.Create(input));
 var id=JsonSerializer.SerializeToElement(created.Value).GetProperty("id").GetInt32();
 Assert.True(m.posts==1,JsonSerializer.Serialize(created.Value));
 Assert.IsType<OkObjectResult>(await controller.Update(id,input with{Revision=1}));
 Assert.Equal(1,m.puts);
 Assert.True(m.posts==1,JsonSerializer.Serialize(created.Value));
 m.timeout=true;
 await controller.Update(id,input with{Revision=2});


 Assert.Equal("Uncertain",db.ExecuteScalar<string>("SELECT State FROM CrmPush WHERE RecordId=@id",new{id}));
 await controller.Update(id,input with{Revision=3});
 Assert.Equal(2,m.puts);
 // module switches off -> the record is still saved in the portal but nothing is sent to ERPNext
 db.Execute("UPDATE PortalErpModule SET CanCreate=0,CanUpdate=0 WHERE Company=@CompanyCode",new{m.CompanyCode});
 var sent=m.posts+m.puts;
 Assert.IsType<OkObjectResult>(await controller.Create(input));
 Assert.Equal(sent,m.posts+m.puts);
 }
}
