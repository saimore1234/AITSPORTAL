using System.Data;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.DataProtection;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Services.Field;

public record ServiceMessage(string Company, int VisitId, string Channel, string Recipient, string Event, string Phone, string Text, string? Code, string? Attachment = null);
// The local demo test host supplies a sink. Production never exposes a message inbox.
public interface ITestMailbox { void Receive(ServiceMessage message); }

public sealed class ServiceDelivery(IPortalConnectionFactory portal, IDataProtectionProvider keys, IConfiguration config,
    IHttpClientFactory clients, IEnumerable<ITestMailbox> mailboxes, WhatsAppBridge bridge, ServiceReportBuilder reports, ILogger<ServiceDelivery> log)
{
    private readonly IDataProtector protector=keys.CreateProtector("Service.Outbox.v1");
    private readonly ITestMailbox? mailbox=mailboxes.SingleOrDefault();
    public LocalServiceStore? Local => mailbox as LocalServiceStore;
    public IDbConnection Connect() => Local?.Connect() ?? portal.CreateConnection();
    public bool Demo => mailbox!=null;
    // An explicit sandbox opt-in can route only the approved test number's OTP out of the demo.
    public bool Lab => Demo && Local==null && Environment.GetEnvironmentVariable("LOCAL_SERVICE_MODE")=="WhatsApp";
    public string Mode => Lab ? Environment.GetEnvironmentVariable("AITS_WA_MODE")??"SIMULATED" : Demo?"SIMULATED":"PROVIDER";
    public int Lifetime => Lab && int.TryParse(Environment.GetEnvironmentVariable("AITS_WA_MINUTES"),out var n)?Math.Clamp(n,1,15):5;
    public string Digest(string scope,string value) => Convert.ToHexString(System.Security.Cryptography.HMACSHA256.HashData(
        Encoding.UTF8.GetBytes(Environment.GetEnvironmentVariable("AITS_WA_SECRET")!),Encoding.UTF8.GetBytes(scope+":"+value)));
    public string Seal(string value)=>protector.Protect(value);
    public ServiceMessage Read(string value)=>JsonSerializer.Deserialize<ServiceMessage>(protector.Unprotect(value))!;
    public bool Sandbox => Local==null && Demo && string.Equals(Setting("SandboxEnabled"),"true",StringComparison.OrdinalIgnoreCase) && Ready &&
        !string.IsNullOrWhiteSpace(Setting("TestNumber")) && !string.IsNullOrWhiteSpace(Setting("WhatsAppFrom")) &&
        !string.IsNullOrWhiteSpace(Setting("OtpSid"));
    public bool AllowsCode(string phone) => !Sandbox || phone==Setting("TestNumber");
    private string? Setting(string key)=>config["ServiceMessages:"+key]?.Trim();
    private bool Ready => bridge.Configured || string.Equals(Setting("Enabled"),"true",StringComparison.OrdinalIgnoreCase) && !string.IsNullOrEmpty(Setting("AccountSid")) && !string.IsNullOrEmpty(Setting("AuthToken"));
    public string[] Channels => Demo ? ["SMS","WhatsApp"] : bridge.Configured ? ["WhatsApp"] : !Ready ? [] :
        new[]{"SMS","WhatsApp"}.Where(c=>!string.IsNullOrEmpty(Setting(c+"From")) &&
            (c=="SMS" || (!string.IsNullOrEmpty(Setting("UpdateSid")) && !string.IsNullOrEmpty(Setting("OtpSid"))))).ToArray();

    /// <summary>Queue one customer or technician message. With a dedupeKey the same logical message is queued at most once per channel, however often the caller runs; returns false when it already existed.</summary>
    public bool Enqueue(IDbConnection db,IDbTransaction tx,string company,int id,string phone,string recipient,string eventName,string text,string? code,string? smsPhone=null,string? dedupeKey=null,string? attachment=null)
    {
        if(dedupeKey!=null && db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcMessages WHERE Company=@company AND DedupeKey=@dedupeKey",new{company,dedupeKey},tx)>0) return false;
        // Production safety switch: nothing is queued for delivery unless an authorised administrator switched that kind of message on for this company.
        // A switched-off message is kept as a history row only (no text, no code), and is never sent later.
        if(!Demo)
        {
            var gate=db.QuerySingleOrDefault("SELECT AutoNotifications a,OtpDelivery o FROM dbo.SvcMessageSettings WHERE Company=@company",new{company},tx);
            bool allowed=gate!=null && ((code!=null||eventName=="Login")?(bool)gate.o:(bool)gate.a);
            if(!allowed)
            {
                db.Execute(@"INSERT dbo.SvcMessages(Company,VisitId,Channel,Recipient,Event,Status,ProtectedPayload,DedupeKey) VALUES(@company,@id,'WhatsApp',@recipient,@eventName,'Held',NULL,@dedupeKey)",
                    new{company,id,recipient,eventName,dedupeKey},tx);
                return true;
            }
        }
        if(eventName is "Verification" or "Rework" or "Closed")
            db.Execute(@"UPDATE dbo.SvcMessages SET Status='Superseded',ProtectedPayload=NULL
                WHERE Company=@company AND VisitId=@id AND Event='Verification' AND Status IN ('Queued','Waiting','Failed','Paused','Manual')",new {company,id},tx);
        if(Lab && recipient=="Customer"){
            var msg=new ServiceMessage(company,id,"WhatsApp",recipient,eventName,phone,text,code,attachment);
            db.Execute(@"INSERT dbo.SvcMessages(Company,VisitId,Channel,Recipient,Event,Status,ProtectedPayload,DedupeKey)
                VALUES(@company,@id,'WhatsApp',@recipient,@eventName,@status,@payload,@dedupeKey)",
                new {company,id,recipient,eventName,status=Mode=="SIMULATED"?"Queued":Mode=="MANUAL_WHATSAPP"?"Manual":"Waiting",
                    payload=Seal(JsonSerializer.Serialize(msg)),dedupeKey},tx);
            return true;
        }
        if(Lab && Mode!="SIMULATED") return true;
        foreach(var channel in new[]{"SMS","WhatsApp"})
        {
            if(code!=null && channel!="WhatsApp") continue;
            var enabled=Channels.Contains(channel);
            var msg=new ServiceMessage(company,id,channel,recipient,eventName,channel=="SMS"?smsPhone??phone:phone,text,code,attachment);
            db.Execute(@"INSERT dbo.SvcMessages(Company,VisitId,Channel,Recipient,Event,Status,ProtectedPayload,DedupeKey)
                VALUES(@company,@id,@channel,@recipient,@eventName,@status,@payload,@dedupeKey)",
                new {company,id,channel,recipient,eventName,status=enabled?"Queued":"Not configured",
                    payload=enabled?protector.Protect(JsonSerializer.Serialize(msg)):null,dedupeKey},tx);
        }
        return true;
    }

    private async Task<string> Deliver(ServiceMessage message,long id,DateTime created)
    {
        // WhatsApp through the local bridge (approved numbers only). In demo mode a number the bridge does not approve is shown in the test inbox instead.
        if(bridge.Configured && message.Channel=="WhatsApp")
        {
            var life=message.Code!=null?TimeSpan.FromMinutes(Lifetime):TimeSpan.FromMinutes(30);
            (string, byte[], string)? document=null;
            if(message.Attachment!=null)
            {
                // built when sent, so no file is ever stored in the queue; one that cannot be built is sent as text
                try
                {
                    using var rdb=Connect();
                    var (kind,arg)=message.Attachment.Split(':',2) is [var k,var a]?(k,a):(message.Attachment,"");
                    switch(kind)
                    {
                        case "report": { var pdf=reports.Build(rdb,message.Company,message.VisitId); if(pdf!=null) document=($"service-report-{message.VisitId}.pdf",pdf,"application/pdf"); break; }
                        case "invoice": { var pdf=ServicePayments.InvoicePdf(rdb,message.Company,message.VisitId); if(pdf!=null) document=($"service-invoice-{message.VisitId}.pdf",pdf,"application/pdf"); break; }
                        case "receipt": { var pdf=ServicePayments.ReceiptPdf(rdb,message.Company,long.Parse(arg)); if(pdf!=null) document=($"payment-receipt-{arg}.pdf",pdf,"application/pdf"); break; }
                        case "qr": { var png=ServicePayments.RequestQr(rdb,message.Company,long.Parse(arg)); if(png!=null) document=($"payment-qr-{arg}.png",png,"image/png"); break; }
                    }
                }
                catch(Exception e) { log.LogWarning(e,"Attachment could not be built for message {Id}",id); }
            }
            var answer=await bridge.Send($"{message.Company}:{id}",message.Phone,message.Text,false,life,document);
            if(answer=="Blocked" && mailbox!=null){ mailbox.Receive(message); return "Simulated"; }
            return answer switch { "Sent" => "Accepted", "Paused" or "Unavailable" or "Failed" => "Queued", _ => answer };
        }
        if(mailbox!=null && !(Sandbox && message.Code!=null)) { mailbox.Receive(message); return "Simulated"; }
        if (Sandbox && !AllowsCode(message.Phone)) return "Blocked";
        if(!Channels.Contains(message.Channel)) return "Not configured";
        var sid=Setting("AccountSid")!;
        var wa=message.Channel=="WhatsApp";
        var prefix=wa?"whatsapp:":"";
        var fields=new Dictionary<string,string>{
            ["To"]=prefix+message.Phone,["From"]=prefix+Setting(message.Channel+"From")
        };
        if(wa)
        {
            fields["ContentSid"]=Setting(message.Code==null?"UpdateSid":"OtpSid")!;
            fields["ContentVariables"]=JsonSerializer.Serialize(Sandbox ? new Dictionary<string,string>{{"1","Service"},{"2",message.Code!}}
                : new Dictionary<string,string>{{"1",message.Code??message.Text}});
        }
        else fields["Body"]=message.Text;
        using var req=new HttpRequestMessage(HttpMethod.Post,
            $"https://api.twilio.com/2010-04-01/Accounts/{Uri.EscapeDataString(sid)}/Messages.json");
        req.Headers.Authorization=new AuthenticationHeaderValue("Basic",Convert.ToBase64String(Encoding.ASCII.GetBytes(sid+":"+Setting("AuthToken"))));
        req.Content=new FormUrlEncodedContent(fields);
        using var client=clients.CreateClient("ServiceDelivery");
        client.Timeout=TimeSpan.FromSeconds(12);
        using var response=await client.SendAsync(req);
        if(response.IsSuccessStatusCode) return "Accepted";
        return (int)response.StatusCode==429?"Queued":"Failed";
    }

    public async Task Process(string? company)
    {
        if((Lab && Mode!="SIMULATED")||(!Demo && !Ready)) return;
        try
        {
            using var db=Connect();
            if(bridge.Configured)
                try
                {
                    await bridge.Allow(await db.QueryAsync<string>("SELECT DISTINCT Phone FROM dbo.SvcWhatsAppRecipients WHERE Active=1"));
                    // The bridge forgets its approved list and its automatic-sending flag whenever it restarts or reconnects: restate both from the saved switches,
                    // so a code or notification is never left "Paused" just because the bridge was restarted.
                    await bridge.Toggle(await db.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM dbo.SvcMessageSettings WHERE AutoNotifications=1 OR OtpDelivery=1")>0);
                }
                catch { /* the bridge keeps its last list */ }
            // A worker may stop after claiming a message. Never resend an uncertain delivery.
            await db.ExecuteAsync(@"UPDATE dbo.SvcMessages SET Status='Unconfirmed',ProtectedPayload=NULL
                WHERE Status='Sending' AND RetryAt<=SYSUTCDATETIME() AND (@company IS NULL OR Company=@company)",new {company});
            for(int i=0;i<20;i++)
            {
                var row=await db.QuerySingleOrDefaultAsync<Row>(@"
                    ;WITH pending AS (SELECT TOP(1) * FROM dbo.SvcMessages WITH(UPDLOCK,READPAST,ROWLOCK)
                      WHERE Status='Queued' AND RetryAt<=SYSUTCDATETIME() AND (@company IS NULL OR Company=@company) ORDER BY Id)
                    UPDATE pending SET Status='Sending',Attempts=Attempts+1,RetryAt=DATEADD(second,120,SYSUTCDATETIME())
                    OUTPUT inserted.Id,inserted.ProtectedPayload,inserted.Attempts,inserted.CreatedAt",new {company});
                if(row==null) return;
                string status;
                try
                {
                    var message=JsonSerializer.Deserialize<ServiceMessage>(protector.Unprotect(row.ProtectedPayload))!;
                    if(message.Channel=="WhatsApp" && message.Recipient=="Customer" && !Lab)
                    {
                        var number=await db.QuerySingleOrDefaultAsync<string>("SELECT Number FROM dbo.SvcVisits WHERE Company=@Company AND Id=@VisitId",new { message.Company, message.VisitId });
                        message=message with { Text=ServiceWhatsAppCopy.Format(message.Event,number,message.Text,message.Code,Lifetime,Setting("DisplayName")) };
                    }
                    status=message.Code!=null && row.CreatedAt.AddMinutes(Lifetime)<=DateTime.UtcNow?"Expired":await Deliver(message,row.Id,row.CreatedAt);
                    if(status=="Queued" && row.Attempts>=3) status="Failed";
                }
                catch { status="Unconfirmed"; }
                await db.ExecuteAsync(@"UPDATE dbo.SvcMessages SET Status=@status,RetryAt=DATEADD(second,30,SYSUTCDATETIME()),
                    ProtectedPayload=CASE WHEN @status='Queued' OR (@lab=1 AND Event NOT IN ('Verification','Login')) THEN ProtectedPayload ELSE NULL END WHERE Id=@Id AND Status='Sending'",
                    new {status,row.Id,lab=Lab});
            }
        }
        catch(Exception ex) { log.LogError("Service dispatch failed ({Kind})",ex.GetType().Name); }
    }
    private sealed class Row
    {
        public long Id {get;set;}
        public string ProtectedPayload {get;set;}="";
        public int Attempts {get;set;}
        public DateTime CreatedAt {get;set;}
    }
}

public sealed class ServiceDispatcher(IServiceScopeFactory scopes) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer=new PeriodicTimer(TimeSpan.FromSeconds(10));
        while(await timer.WaitForNextTickAsync(stoppingToken))
        {
            using var scope=scopes.CreateScope();
            await scope.ServiceProvider.GetRequiredService<ServiceDelivery>().Process(null);
        }
    }
}
