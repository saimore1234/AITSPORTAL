using SAPB1.Api.Controllers;
using SAPB1.Api.Services.Ppc.Execution;
using Xunit;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using SAPB1.Api.Interfaces;
using Microsoft.Data.SqlClient;
using System.Data;
using System.Text.Json;

public class Batch135TraceTests
{
    static B135Ledger.Ev Ev(int id,string kind,decimal kg,int order,string lot="134+135",string status="Active")=>
        new(id,DateTimeOffset.UnixEpoch.AddSeconds(id),kind,kg,null,lot,order,"CII","T"+id,status);

    [Fact] public void SameLabelDifferentOrders()
    {
        var p=Batch135TraceController.Paths("ST-17",new(){
            Ev(1,"Opening",25,1),Ev(2,"Receipt",75,2),Ev(3,"Withdrawal",40,3),
            Ev(4,"Receipt",200,4),Ev(5,"Receipt",50,5,status:"Unverified"),Ev(6,"Withdrawal",260,6)
        },out var err);
        Assert.Empty(err);
        Assert.Equal(300,p.Sum(x=>x.Kg));
        Assert.Equal(10,p.Single(x=>x.SourceOrder==1&&x.ReceivingOrder==3).Kg);
        Assert.Equal(30,p.Single(x=>x.SourceOrder==2&&x.ReceivingOrder==3).Kg);
        Assert.DoesNotContain(p,x=>x.SourceOrder==4&&x.ReceivingOrder==3||x.SourceOrder==5);
        Assert.All(p,x=>Assert.Equal("134+135",x.Lot));
    }

    [Fact] public void ManyTinyLotsConserveMass()
    {
        var rows=Enumerable.Range(1,17).Select(i=>Ev(i,"Receipt",.001m,i,i.ToString())).ToList();
        rows.Add(Ev(18,"Withdrawal",.010m,18));
        rows.Add(Ev(19,"Withdrawal",.007m,19));
        var p=Batch135TraceController.Paths("ST-17",rows,out var err);
        Assert.Empty(err);
        Assert.Equal(.010m,p.Where(x=>x.Withdrawal==18).Sum(x=>x.Kg));
        Assert.Equal(.007m,p.Where(x=>x.Withdrawal==19).Sum(x=>x.Kg));
        Assert.Equal(17,p.Select(x=>x.Receipt).Distinct().Count());
    }

    sealed class Context(string company,string cs):ICompanyContext,IPortalConnectionFactory
    {
        public string CompanyCode=>company;
        public string Username=>"TraceCheck";
        public IDbConnection CreateConnection()=>new SqlConnection(cs);
    }

    [Fact] public void ReadDemoOnly()
    {
        var cs=Environment.GetEnvironmentVariable("AITS_BATCH135_TEST");
        if(string.IsNullOrWhiteSpace(cs))return;
        Assert.Equal("SapB1Portal_ServiceDemo",new SqlConnectionStringBuilder(cs).InitialCatalog);
        IActionResult Read(string company){
            var ctx=new Context(company,cs);
            using var sp=new ServiceCollection().AddSingleton<ICompanyContext>(ctx).BuildServiceProvider();
            return new Batch135TraceController(ctx){ControllerContext=new ControllerContext{
                HttpContext=new DefaultHttpContext{RequestServices=sp}}}.Get(2);
        }
        Assert.IsType<NotFoundResult>(Read("OTHER"));
        var result=Assert.IsType<OkObjectResult>(Read("AOPL"));
        var json=JsonSerializer.SerializeToElement(result.Value);
        Assert.Equal(12,json.GetProperty("time").GetArrayLength());
    }
}
