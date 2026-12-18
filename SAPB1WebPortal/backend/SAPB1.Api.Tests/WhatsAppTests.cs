using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using Xunit;
using SAPB1.Api.Tests;

[CollectionDefinition("WhatsApp demo only",DisableParallelization=true)]
public class LabEnvironment {}

[Collection("WhatsApp demo only")]
public class WhatsAppTests
{
    [Fact]
    public async Task AutoCheckoutLocksExpiredOrRepeatedCodes()
    {
        string[] keys=["LOCAL_SERVICE_MODE","AITS_WA_MODE","AITS_WA_SECRET","AITS_WA_MINUTES"];
        var prior=keys.Select(Environment.GetEnvironmentVariable).ToArray();
        try{
            Environment.SetEnvironmentVariable(keys[0],null);
            using var world=new PpcApi();
            world.InitServiceDemo();
            Environment.SetEnvironmentVariable(keys[0],"WhatsApp");
            Environment.SetEnvironmentVariable(keys[1],"WHATSAPP_WEB");
            Environment.SetEnvironmentVariable(keys[2],Convert.ToHexString(RandomNumberGenerator.GetBytes(32)));
            Environment.SetEnvironmentVariable(keys[3],"5");
            using var staff=world.Client();
            world.ExecutePortal(@"INSERT dbo.SvcVisits(Company,Number,Customer,Site,Code,VisitDate,Kind,State,Technician)
                VALUES('AOPL','SR-NER-0001','Sample Housing Society','Nerul','NER',GETDATE(),'Corrective','In progress','administrator-user');
                INSERT dbo.SvcLines(Company,VisitId,AssetId,VisitDate,Frequency,Outcome)
                SELECT TOP 1 'AOPL',1,Id,GETDATE(),'Once','Serviced' FROM dbo.SvcAssets");
            async Task Attempt(object body,HttpStatusCode expected){
                var res=await staff.PostAsJsonAsync("/api/service/1/action",body);
                Assert.Equal(expected,res.StatusCode);
            }
            await Attempt(new{action="Check out",version=1,notes="Desktop demo"},HttpStatusCode.OK);
            Assert.Empty(world.Phones.Inbox);
            Assert.Equal(1,world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcMessages WHERE Event='Verification' AND Status='Waiting'"));
            var hash=world.ScalarPortal<string>("SELECT Challenge FROM dbo.SvcVisits");
            Assert.Equal(64,hash.Length);
            world.ExecutePortal("UPDATE dbo.SvcVisits SET Issued=DATEADD(minute,-6,SYSUTCDATETIME())");
            await Attempt(new{action="Verify",version=2,otp="invalid"},HttpStatusCode.BadRequest);
            Assert.Equal(0,world.ScalarPortal<int>("SELECT Failures FROM dbo.SvcVisits"));
            await Attempt(new{action="Request OTP",version=2},HttpStatusCode.OK);
            Assert.Equal(1,world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcMessages WHERE Event='Verification' AND Status='Superseded'"));
            for(int i=0;i<6;i++)await Attempt(new{action="Verify",version=3,otp="invalid"},HttpStatusCode.BadRequest);
            Assert.Equal(5,world.ScalarPortal<int>("SELECT Failures FROM dbo.SvcVisits"));
            Assert.Equal("Awaiting OTP",world.ScalarPortal<string>("SELECT State FROM dbo.SvcVisits"));
        }finally{for(int i=0;i<keys.Length;i++)Environment.SetEnvironmentVariable(keys[i],prior[i]);}
    }
}
