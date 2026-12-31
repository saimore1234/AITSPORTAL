using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Dapper;
using SkiaSharp;
using Xunit;

namespace SAPB1.Api.Tests;

[Collection("WhatsApp demo only")]
public class ServiceStandbyTests
{
    static async Task<JsonElement> Data(HttpResponseMessage r)
    {
        var text=await r.Content.ReadAsStringAsync();
        Assert.True(r.IsSuccessStatusCode,text);
        return JsonDocument.Parse(text).RootElement.GetProperty("data");
    }
    static async Task Photo(HttpClient client,int visit,int asset,string category)
    {
        using var bmp=new SKBitmap(32,32);
        bmp.Erase(SKColors.Blue);
        using var img=SKImage.FromBitmap(bmp);
        using var bytes=img.Encode(SKEncodedImageFormat.Jpeg,90);
        using var f=new MultipartFormDataContent();
        f.Add(new StringContent("Ticket"),"entityType");f.Add(new StringContent(visit.ToString()),"entityId");
        f.Add(new StringContent(category),"category");f.Add(new StringContent(asset.ToString()),"equipmentId");
        var file=new ByteArrayContent(bytes.ToArray());
        file.Headers.ContentType=new("image/jpeg");f.Add(file,"files","photo.jpg");
        await Data(await client.PostAsync("/api/service/attachments",f));
    }

    [Fact]
    public async Task ReplacementAndStockAreSerializedAndTraceable()
    {
        using var world=new PpcApi();world.InitServiceDemo();
        using var admin=world.Client();using var original=world.Client("Operator");using var second=world.Client("ServiceTechnician");
        using(var db=world.OpenPortalDb()) db.Execute("INSERT dbo.Users VALUES ('servicetechnician-user','Second',1)");
        async Task<int> Id(Task<HttpResponseMessage> r)=>(await Data(await r)).GetProperty("id").GetInt32();
        var region=await Id(admin.PostAsJsonAsync("/api/service/regions",new{id=0,version=0,code="PUN",name="Pune",
          adminUser="administrator-user",workStart="09:00",workEnd="18:00",weeklyOff="Sun",active=true,
          areas=new[]{new{country="India",state="Maharashtra",city="Pune",priority=100}}}));
        var customer=await Id(admin.PostAsJsonAsync("/api/service/customers",new{id=0,version=0,name="Test Co",category="Company",
          billingAddress="Bill",active=true,whatsAppConsent=true,sites=new[]{new{code="PUN",site="Site PUN",contact="Contact",
          address="Road",phone="+919800000021",whatsApp="+919800000021",city="Pune",region="Maharashtra",country="India",postalCode="411001"}}}));
        async Task<int> Item(string name,bool spare=false,bool service=false)=>await Id(admin.PostAsJsonAsync("/api/service/items",
          new{id=0,version=0,name,uom="Nos",tracksSerial=false,tracksBatch=false,warrantyMonths=0,amcMonths=0,pmFrequency="None",
            installRequired=false,serviceable=!spare,isSparePart=spare,isNonStockService=service,active=true}));
        var equipment=await Item("Boiler");var part=await Item("Filter",true);var service=await Item("Inspection fee",service:true);
        var asset=await Id(admin.PostAsJsonAsync("/api/service/equipment",new{customerId=customer,siteCode="PUN",itemId=equipment,
          serial="B-001",installDate="2026-03-15",condition="New"}));
        long phone=919811111110;
        foreach(var user in new[]{"operator-user","administrator-user","servicetechnician-user"})
            await Data(await admin.PostAsJsonAsync("/api/service/technicians",new{username=user,displayName=user,mobile="+"+(++phone),
              available=true,maxVisitsPerDay=6,active=true,regionIds=new[]{region},skills=new[]{"Boiler"}}));
        var visit=await Id(admin.PostAsJsonAsync("/api/service/tickets",new{customerId=customer,siteCode="PUN",equipmentIds=new[]{asset},
          category="Boiler",priority="High",description="Boiler needs repair",preferredDate=(string?)null}));
        int Version()=>world.ScalarPortal<int>("SELECT Version FROM dbo.SvcVisits WHERE Id="+visit);
        async Task Act(HttpClient c,string action,object? extra=null)
        {
            var body=JsonSerializer.SerializeToElement(extra??new{});
            var dict=body.EnumerateObject().ToDictionary(p=>p.Name,p=> (object?)p.Value);
            dict["action"]=action;dict["version"]=Version();
            await Data(await c.PostAsJsonAsync($"/api/service/{visit}/action",dict));
        }
        await Act(admin,"Assign",new{technician="operator-user"});
        var start=DateTime.UtcNow.AddHours(1);var end=start.AddHours(2);
        async Task Change(HttpClient c,string action,object? extra=null)
        {
            var body=JsonSerializer.SerializeToElement(extra??new{});
            var dict=body.EnumerateObject().ToDictionary(p=>p.Name,p=>(object?)p.Value);
            dict["action"]=action;dict["visitId"]=visit;
            await Data(await c.PostAsJsonAsync("/api/service/standby-change",dict));
        }
        await Change(admin,"Window",new{windowStart=start,windowEnd=end});
        await Act(original,"Reject",new{notes="Unable to attend"});
        Assert.Equal("Finding replacement",world.ScalarPortal<string>("SELECT Status FROM dbo.SvcStandbyCase WHERE VisitId="+visit));
        Assert.Contains(world.Phones.Inbox,m=>m.Event=="Finding replacement");
        await Change(admin,"Offer",new{username="administrator-user",eta=end.AddMinutes(30)});
        var lateId=world.ScalarPortal<long>("SELECT MAX(Id) FROM dbo.SvcStandbyOffer WHERE VisitId="+visit);
        await Change(admin,"Accept",new{offerId=lateId});
        Assert.Equal("Awaiting approval",world.ScalarPortal<string>("SELECT Status FROM dbo.SvcStandbyOffer WHERE Id="+lateId));
        using var customerClient=world.Client(null);
        Assert.Equal(HttpStatusCode.Unauthorized,(await customerClient.PostAsJsonAsync("/api/customer-portal/standby/"+lateId,new{decision="Approve"})).StatusCode);
        await Data(await customerClient.PostAsJsonAsync("/api/customer-portal/otp/request",new{company="AOPL",mobile="+919800000021"}));
        var loginCode=world.Phones.Inbox.Last(m=>m.Event=="Login").Code!;
        var login=await Data(await customerClient.PostAsJsonAsync("/api/customer-portal/otp/verify",new{company="AOPL",mobile="+919800000021",code=loginCode}));
        customerClient.DefaultRequestHeaders.Add("X-Customer-Session",login.GetProperty("token").GetString());
        await Data(await customerClient.PostAsJsonAsync("/api/customer-portal/standby/"+lateId,new{decision="Approve"}));
        Assert.Equal("Customer approved",world.ScalarPortal<string>("SELECT Status FROM dbo.SvcStandbyOffer WHERE Id="+lateId));
        await Change(admin,"Approve later",new{offerId=lateId});
        Assert.Equal("administrator-user",world.ScalarPortal<string>("SELECT Technician FROM dbo.SvcVisits WHERE Id="+visit));
        await Act(admin,"Assign",new{technician="operator-user"});
        await Act(original,"Reject",new{notes="Coverage changed again"});
        await Change(admin,"Offer",new{username="administrator-user",eta=start.AddMinutes(10)});
        await Change(admin,"Offer",new{username="servicetechnician-user",eta=start.AddMinutes(15)});
        long Offer(string user)=>world.ScalarPortal<long>("SELECT Id FROM dbo.SvcStandbyOffer WHERE Username='"+user+"' AND VisitId="+visit);
        async Task<HttpResponseMessage> Accept(HttpClient c,long offer)=>await c.PostAsJsonAsync("/api/service/standby-change",new{action="Accept",visitId=visit,offerId=offer});
        var results=await Task.WhenAll(Accept(admin,Offer("administrator-user")),Accept(second,Offer("servicetechnician-user")));
        Assert.Single(results.Where(r=>r.IsSuccessStatusCode));
        Assert.Equal(1,world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcStandbyOffer WHERE VisitId="+visit+" AND Status='Accepted' AND Id>"+lateId));
        var winner=world.ScalarPortal<string>("SELECT Technician FROM dbo.SvcVisits WHERE Id="+visit);
        var worker=winner=="administrator-user"?admin:second;
        await Photo(worker,visit,asset,"BeforeService");
        await Act(worker,"Check in",new{latitude=18.52,longitude=73.85});
        await Data(await admin.PostAsJsonAsync("/api/service/stock/receipts",new{itemId=part,warehouse="VAN01",quantity=2,requestKey="receipt001"}));
        object Part(decimal qty,string key)=>new{source="Portal",itemId=part,warehouse="VAN01",quantity=qty,assetId=asset,
          reason="Filter replacement",requestKey=key,issue=false};
        var tooMuch=(await Data(await worker.PostAsJsonAsync($"/api/service/{visit}/parts",Part(3,"partbad001")))).GetProperty("part").GetProperty("id").GetInt64();
        Assert.Equal(HttpStatusCode.BadRequest,(await worker.PostAsJsonAsync($"/api/service/{visit}/parts/{tooMuch}/issue",new{requestKey="issuebad001"})).StatusCode);
        await Data(await worker.PostAsJsonAsync($"/api/service/{visit}/parts/{tooMuch}/cancel",new{}));
        await Data(await worker.PostAsJsonAsync($"/api/service/{visit}/parts",Part(2,"partgood001")));
        await Data(await worker.PostAsJsonAsync($"/api/service/{visit}/service-lines",new{itemId=service,quantity=1,requestKey="service001"}));
        await Data(await worker.PostAsJsonAsync($"/api/service/{visit}/inspection",new{assetId=asset,observed="Blocked",
          rootCause="Dirty filter",workPerformed="Replaced filter",result="Serviced",checklist=Array.Empty<object>()}));
        await Act(worker,"Inspection",new{assetId=asset,outcome="Serviced",notes="Done"});
        await Photo(worker,visit,asset,"AfterService");
        await Act(worker,"Check out",new{latitude=18.52,longitude=73.85});
        var otp=world.Phones.Inbox.Last(m=>m.Event=="Verification").Code!;
        await Act(worker,"Verify",new{otp});
        Assert.Equal("Closed",world.ScalarPortal<string>("SELECT State FROM dbo.SvcVisits WHERE Id="+visit));
        Assert.Equal(-2m,world.ScalarPortal<decimal>("SELECT SUM(Quantity) FROM dbo.SvcStockMovements WHERE VisitId="+visit+" AND MovementType='Issue' AND Warehouse='VAN01'"));
        Assert.Equal(1,world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcStockMovements WHERE VisitId="+visit));
        Assert.Equal(1,world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcVisitServices WHERE VisitId="+visit));
        Assert.Equal(HttpStatusCode.BadRequest,(await worker.PostAsJsonAsync($"/api/service/{visit}/action",new{action="Check out",version=Version(),latitude=18.52,longitude=73.85})).StatusCode);
        Assert.Equal(1,world.ScalarPortal<int>("SELECT COUNT(*) FROM dbo.SvcStockMovements WHERE VisitId="+visit));
    }
}



