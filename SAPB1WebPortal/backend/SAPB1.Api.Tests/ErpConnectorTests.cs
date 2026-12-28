using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Controllers.Admin;
using SAPB1.Api.Interfaces;
using Xunit;
using System.Text.Json;

public class ErpConnectorTests {
 sealed class Fake:HttpMessageHandler,IHttpClientFactory,ICompanyContext,IPortalConnectionFactory {
  public string CompanyCode{get;}="T"+Guid.NewGuid().ToString("N");
  public string Username=>"ConnectorTest";
  public HttpClient CreateClient(string name)=>new(this,false);
  public IDbConnection CreateConnection()=>new SqlConnection(Environment.GetEnvironmentVariable("AITS_ERP_TEST_DB"));
  protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct){
   Assert.Equal(HttpMethod.Get,request.Method);
   Assert.Equal("token test-key:test-secret",request.Headers.Authorization?.ToString());
   var url=request.RequestUri!;
   object payload=new{message="demo@example.invalid"};
   if(url.AbsolutePath.Contains("resource/Company"))payload=new{data=new{name="Sample"}};
   if(url.AbsolutePath.Contains("Order")){
    Assert.Contains("limit_start=25",url.Query);
    Assert.Contains("Sample",url.Query);
    payload=new{data=Enumerable.Range(0,26).Select(i=>new{name="SO"+i,hidden="private-field"})};
   }
   return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK){Content=new StringContent(JsonSerializer.Serialize(payload))});
  }
 }
 [Fact] public async Task VerifyIdentity(){
  var f=new Fake();
  var c=new ErpConnectorController(f,null!,f,new EphemeralDataProtectionProvider(),f);
  var input=new ErpConnectorController.Input("https://demo.invalid","demo@example.invalid","Sample","test-key","test-secret",true);
  Assert.IsType<BadRequestObjectResult>(await c.Test(input with{Origin="http://demo.invalid"},default));
  Assert.IsType<BadRequestObjectResult>(await c.Test(input with{LoginName="other"},default));
  Assert.IsType<OkObjectResult>(await c.Test(input,default));
  if(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("AITS_ERP_TEST_DB")))return;
  using var tx=new System.Transactions.TransactionScope(System.Transactions.TransactionScopeAsyncFlowOption.Enabled);
  Assert.IsType<OkObjectResult>(await c.Save(input,default));
  var view=JsonSerializer.Serialize(Assert.IsType<OkObjectResult>(c.Read()).Value);
  Assert.DoesNotContain("test-secret",view);
  Assert.DoesNotContain("test-key",view);
  var reuse=input with{ApiKey="",Secret=""};
  Assert.IsType<BadRequestObjectResult>(await c.Test(reuse with{Origin="https://other.invalid"},default));
  var rows=JsonSerializer.Serialize(Assert.IsType<OkObjectResult>(await c.Records("erpnext","Sales Order",1,default)).Value);
  Assert.Contains("SO24",rows);Assert.DoesNotContain("SO25",rows);Assert.DoesNotContain("private-field",rows);
  Assert.IsType<OkObjectResult>(c.Disable());
  Assert.IsType<BadRequestObjectResult>(await c.Records("erpnext","Customer",0,default));
 }
}
