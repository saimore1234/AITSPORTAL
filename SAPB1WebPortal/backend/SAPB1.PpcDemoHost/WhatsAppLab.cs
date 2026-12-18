using Dapper;
using System.Net.Http.Json;
using System.Text.Json;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using SAPB1.Api.Services.Field;
using Controller = SAPB1.Api.Controllers.FieldServiceController;

// Only constructed by the isolated loopback host. The production API never exposes these endpoints.
sealed class WhatsAppLab
{
    const string Company="AOPL";
    readonly string connection=@"Server=(localdb)\MSSQLLocalDB;Database=AquilaServiceWhatsApp;Integrated Security=true;TrustServerCertificate=true";
    readonly ServiceDelivery delivery;
    readonly HttpClient client=new(new HttpClientHandler{AllowAutoRedirect=false,UseProxy=false}){BaseAddress=new Uri("http://127.0.0.1:5279/"),Timeout=TimeSpan.FromSeconds(25)};
    readonly string[] allowed=(Environment.GetEnvironmentVariable("AITS_WA_ALLOW")??"").Split(',',StringSplitOptions.RemoveEmptyEntries);
    public readonly string Name=Environment.GetEnvironmentVariable("AITS_WA_COMPANY")??"AITS Portal";
    readonly string run=Guid.NewGuid().ToString("N");
    readonly SemaphoreSlim gate=new(1);
    readonly Dictionary<string,(string Hash,DateTime Created,int Attempts)> pins=new();
    readonly Dictionary<string,(string Number,DateTime Until,int Customer)> sessions=new();
    readonly Dictionary<string,string> templates=new();
    readonly string config=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"AITS-WhatsApp","templates.json");
    public string Mode=>delivery.Mode;
    public WhatsAppLab(ServiceDelivery d)
    {
        delivery=d;
        if(Mode=="SIMULATED")connection=connection.Replace("AquilaServiceWhatsApp;","AquilaServiceWhatsAppSimulation;");
        if(!d.Lab || string.IsNullOrEmpty(Environment.GetEnvironmentVariable("AITS_WA_SECRET")))throw new InvalidOperationException();
        client.DefaultRequestHeaders.Authorization=new("Bearer",Environment.GetEnvironmentVariable("AITS_WA_SECRET"));
        foreach(var e in "Welcome Registered Assigned Preventive Rescheduled Dispatched Started Inspection Pending Completed Verification Verified Closed Rework Reminder Renewal Feedback Login Test".Split(' '))
            templates[e]="*{{CompanyName}}* · "+e+"\n{{TicketNumber}} {{CurrentStatus}}\n{{Message}}\n{{NextAction}}";
        templates["Verification"]="*{{CompanyName}}* · {{TicketNumber}}\nCompletion code *{{OTP}}*. Valid for {{Minutes}} minutes.\nShare only after checking the completed work.";
        templates["Login"]="*{{CompanyName}}*\nSign-in code *{{OTP}}*. Valid for {{Minutes}} minutes. Never share this code.";
        if(File.Exists(config))foreach(var pair in JsonSerializer.Deserialize<Dictionary<string,string>>(File.ReadAllText(config))!)
            if(templates.ContainsKey(pair.Key))templates[pair.Key]=pair.Value;
        using var db=Open();
        // No historical catch-up, including unsent codes from a previous lab run.
        db.Execute(@"UPDATE dbo.SvcMessages SET Status='Superseded',ProtectedPayload=NULL WHERE Status IN ('Waiting','Sending','Failed','Paused','Queued','Manual');
        IF OBJECT_ID('dbo.SvcLabMeta') IS NULL CREATE TABLE dbo.SvcLabMeta(Id bigint PRIMARY KEY, RunId varchar(40), Body nvarchar(max), Suffix varchar(4), Label nvarchar(160))");
    }
    SqlConnection Open(){var db=new SqlConnection(connection);db.Open();return db;}
    async Task<JsonElement> Node(string command,object payload)
    {
        using var response=await client.PostAsJsonAsync(command,payload);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }
    static string Str(JsonElement input,string key)=>input.TryGetProperty(key,out var x)?x.ToString().Trim():"";
    static void Require(bool ok){if(!ok)throw new InvalidOperationException();}
    static string Mask(string s)=>Regex.Replace(Regex.Replace(s,@"\+?\d[\d -]{7,}\d","[number]"),@"(?<!\d)\d{6}(?!\d)","[private]");
    readonly DateTime started=DateTime.UtcNow;
    DateTime nextScan=DateTime.MinValue;
    void Reminders(SqlConnection db)
    {
        if(DateTime.UtcNow<nextScan||Mode=="MANUAL_WHATSAPP")return;
        nextScan=DateTime.UtcNow.AddMinutes(1);
        int days=int.TryParse(Environment.GetEnvironmentVariable("AITS_AMC_DAYS"),out var n)?Math.Clamp(n,1,120):30;
        using var tx=db.BeginTransaction();
        var upcoming=db.Query(@"SELECT DISTINCT v.Id,a.Mobile,v.VisitDate,v.Number FROM dbo.SvcVisits v JOIN dbo.SvcLines l ON v.Id=l.VisitId
            JOIN dbo.SvcAssets a ON a.Id=l.AssetId WHERE v.Company='AOPL' AND v.Kind='Preventive' AND v.State IN ('Assigned','Planned')
            AND v.VisitDate=@tomorrow AND EXISTS(SELECT 1 FROM dbo.SvcHistory WHERE VisitId=v.Id AND Event='Scheduled' AND Recorded>=@started)
            AND NOT EXISTS(SELECT 1 FROM dbo.SvcMessages WHERE VisitId=v.Id AND Event='Reminder')",
            new{tomorrow=DateTime.Today.AddDays(1),started},tx);
        foreach(var visit in upcoming)
            delivery.Enqueue(db,tx,Company,(int)visit.Id,(string)visit.Mobile,"Customer","Reminder","Your preventive visit is tomorrow. Please arrange access.",null);
        var expiring=db.Query(@"SELECT Id,Mobile,Model,Ends FROM dbo.SvcAssets WHERE Company='AOPL' AND Coverage='AMC' AND CreatedAt>=@started AND Ends=@date
            AND NOT EXISTS(SELECT 1 FROM dbo.SvcMessages WHERE VisitId=-dbo.SvcAssets.Id AND Event='Renewal')",new{started,date=DateTime.Today.AddDays(days)},tx);
        foreach(var a in expiring)
            delivery.Enqueue(db,tx,Company,-(int)a.Id,(string)a.Mobile,"Customer","Renewal",$"{a.Model} AMC expires {a.Ends:dd MMM yyyy}. Contact the service team to renew.",null);
        tx.Commit();
    }
    public async Task Run(CancellationToken token)
    {
        while(!token.IsCancellationRequested){
            try{
                using var db=Open();
                Reminders(db);
                if(Mode=="SIMULATED")await delivery.Process(Company);
                var rows=db.Query(@"SELECT TOP 20 m.*,v.Number,v.Customer,v.State,v.Technician,v.TechPhone,v.Reason,v.VisitDate,
                  (SELECT STRING_AGG(a.Model,', ') FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Id=l.AssetId WHERE l.VisitId=v.Id) Equipment,
                  (SELECT STRING_AGG(l.Notes,'; ') FROM dbo.SvcLines l WHERE l.VisitId=v.Id) Work
                  FROM dbo.SvcMessages m LEFT JOIN dbo.SvcVisits v ON v.Id=m.VisitId
                  WHERE m.Company='AOPL' AND m.Recipient='Customer' AND m.Channel='WhatsApp' AND m.ProtectedPayload IS NOT NULL AND
                  ((m.Status='Waiting' AND m.RetryAt<=SYSUTCDATETIME()) OR (m.Status IN ('Manual','Simulated') AND NOT EXISTS (SELECT 1 FROM dbo.SvcLabMeta WHERE Id=m.Id))) ORDER BY m.Id").ToList();
                foreach(var row in rows)await Process(db,row);
            }catch(Exception ex){Console.WriteLine("Demo outbox temporarily unavailable: "+ex.GetType().Name);}
            await Task.Delay(1500,token);
        }
    }
    async Task Process(SqlConnection db,dynamic r)
    {
        long id=r.Id;
        ServiceMessage m=delivery.Read((string)r.ProtectedPayload);
        bool sensitive=m.Code!=null;
        var deadline=DateTime.SpecifyKind((DateTime)r.CreatedAt,DateTimeKind.Utc).AddMinutes(sensitive?delivery.Lifetime:120);
        string action=m.Event switch{
          "Registered" or "Preventive"=>"Next: await technician assignment.",
          "Assigned" or "Dispatched" or "Rescheduled"=>$"Visit: {r.VisitDate:dd MMM yyyy}. Contact: {r.TechPhone}. Please arrange access.",
          "Started"=>"The technician has arrived. Please provide access.",
          "Pending" or "Rework"=>"Follow-up needed. Our team will contact you.",
          "Closed"=>$"Completed {r.CreatedAt:dd MMM yyyy HH:mm} UTC. {r.Work} Please rate your visit in My service.",
          "Completed"=>"Check the work before sharing your completion code.",
          _=>""
        };
        var fields=new Dictionary<string,string>{
          ["CompanyName"]=Name,["TicketNumber"]=r.Number??"",["CustomerName"]=r.Customer??"",["EquipmentName"]=r.Equipment??"",
          ["Complaint"]=r.Reason??"",["TechnicianName"]=r.Technician??"",["TechnicianPhone"]=r.TechPhone??"",
          ["CurrentStatus"]=r.State??"",["NextAction"]=action,["VisitDate"]=r.VisitDate?.ToString("dd MMM yyyy")??"",
          ["VisitTime"]="",["TrackingLink"]="",["Message"]=sensitive?"":m.Event=="Started"?m.Text+" "+((DateTime)r.CreatedAt).ToString("HH:mm")+" UTC":m.Text,["OTP"]=m.Code??"",["Minutes"]=delivery.Lifetime.ToString()
        };
        string format;
        lock(templates)format=templates.GetValueOrDefault(m.Event,"{{CompanyName}} · {{TicketNumber}}\n{{Message}}");
        var body=Regex.Replace(format,@"\{\{(\w+)\}\}",x=>fields.GetValueOrDefault(x.Groups[1].Value,""));
        var suffix=m.Phone[^4..];
        string label=r.Customer??"";
        db.Execute(@"IF NOT EXISTS(SELECT 1 FROM dbo.SvcLabMeta WHERE Id=@id) INSERT dbo.SvcLabMeta VALUES(@id,@run,@preview,@suffix,@label)",
            new{id,run,preview=sensitive?"[Private code]":Mask(body),suffix,label});
        if(r.Status!="Waiting")return;
        if(m.VisitId>0&&db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM dbo.SvcVisits v JOIN dbo.SvcCustomers c ON c.Name=v.Customer AND c.Company=v.Company
            JOIN dbo.SvcSites s ON s.Company=v.Company AND s.CustomerId=c.Id AND s.Code=v.Code WHERE v.Id=@visit AND c.Active=1 AND s.WhatsApp=@phone",new{visit=m.VisitId,phone=m.Phone})!=1){
            db.Execute("UPDATE dbo.SvcMessages SET Status='Blocked',ProtectedPayload=NULL WHERE Id=@id",new{id});return;
        }
        if(db.Execute("UPDATE dbo.SvcMessages SET Status='Sending',Attempts=Attempts+1 WHERE Id=@id AND Status='Waiting'",new{id})!=1)return;
        string status="Unconfirmed";
        try{
            if(deadline<=DateTime.UtcNow)status="Expired";
            else if(!allowed.Contains(m.Phone))status="Blocked";
            else if(Mode=="WHATSAPP_WEB"){
                var result=await Node("send",new{id="lab-"+id,phone=m.Phone,text=body,deadline=new DateTimeOffset(deadline).ToUnixTimeMilliseconds(),test=m.Event=="Test"});
                status=Str(result,"status");
            }
        }catch(HttpRequestException){status="Failed";}catch{status="Unconfirmed";}
        if(status=="Failed" && r.Attempts<2)status="Waiting";
        db.Execute(@"UPDATE dbo.SvcMessages SET Status=@status,RetryAt=DATEADD(second,15,SYSUTCDATETIME()),
          ProtectedPayload=CASE WHEN @status IN ('Failed','Waiting','Paused') THEN ProtectedPayload ELSE NULL END WHERE Id=@id AND Status='Sending'",new{id,status});
    }
    public async Task<object> Handle(string command,JsonElement input,string session,bool admin)
    {
        using var db=Open();
        var phone=Str(input,"phone");
        long.TryParse(Str(input,"id"),out var id);
        bool valid=Regex.IsMatch(phone,@"^\+[1-9]\d{7,14}$")&&(Mode=="SIMULATED"||allowed.Contains(phone));
        async Task Queue(string kind,string text,string? code=null){
            using var tx=db.BeginTransaction();
            delivery.Enqueue(db,tx,Company,0,phone,"Customer",kind,text,code);
            tx.Commit();
            if(Mode=="SIMULATED")await delivery.Process(Company);
        }
        if(admin){
            switch(command){
                case "status":case "connect":case "disconnect":case "toggle":
                    return await Node(command,new{enabled=Str(input,"enabled")=="True"});
                case "test":
                    Require(valid && Mode!="MANUAL_WHATSAPP");
                    Require(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcMessages WHERE Event='Test' AND CreatedAt>DATEADD(second,-30,SYSUTCDATETIME())")==0);
                    await Queue("Test","WhatsApp connection test. No action is required.");break;
                case "history":
                    lock(templates)return new{templates=new Dictionary<string,string>(templates),mode=Mode,rows=db.Query(@"SELECT TOP 500 m.Id,m.VisitId,m.CreatedAt,m.Status,m.Event,v.Number,v.Customer,t.Body,t.Suffix,
                        CASE WHEN t.RunId=@run AND m.Event NOT IN ('Verification','Login') AND m.Status IN ('Manual','Failed','Paused') THEN 1 ELSE 0 END CanOpen
                        FROM dbo.SvcMessages m LEFT JOIN dbo.SvcVisits v ON v.Id=m.VisitId LEFT JOIN dbo.SvcLabMeta t ON t.Id=m.Id
                        WHERE m.Company='AOPL' AND m.Channel='WhatsApp' AND m.Recipient='Customer' ORDER BY m.Id DESC",new{run})};
                case "template":
                    var key=Str(input,"key");var text=Str(input,"text");
                    lock(templates){
                        Require(templates.ContainsKey(key)&&text.Length is >3 and <1400&&((key is "Login" or "Verification")==text.Contains("{{OTP}}")));
                        templates[key]=text;File.WriteAllText(config,JsonSerializer.Serialize(templates));
                    }
                    break;
                case "retry":
                    Require(Mode=="WHATSAPP_WEB");
                    Require(db.Execute(@"UPDATE m SET Status='Waiting',RetryAt=SYSUTCDATETIME() FROM dbo.SvcMessages m JOIN dbo.SvcLabMeta t ON m.Id=t.Id
                    WHERE t.RunId=@run AND m.Id=@id AND m.Status IN ('Failed','Paused') AND m.ProtectedPayload IS NOT NULL AND m.Event NOT IN ('Login','Verification')",new{id,run})==1);break;
                case "manual":
                    using(var tx=db.BeginTransaction()){
                        var row=db.QuerySingle(@"SELECT m.ProtectedPayload,t.Body FROM dbo.SvcMessages m WITH(UPDLOCK) JOIN dbo.SvcLabMeta t ON m.Id=t.Id
                         WHERE m.Id=@id AND t.RunId=@run AND m.Status IN ('Manual','Paused','Failed') AND m.Event NOT IN ('Verification','Login') AND m.CreatedAt>DATEADD(hour,-2,SYSUTCDATETIME())",new{id,run},tx);
                        ServiceMessage msg=delivery.Read((string)row.ProtectedPayload);
                        Require(msg.Code==null&&allowed.Contains(msg.Phone));
                        db.Execute("UPDATE dbo.SvcMessages SET Status='Manual opened',ProtectedPayload=NULL WHERE Id=@id",new{id},tx);
                        tx.Commit();
                        return new{url="https://wa.me/"+msg.Phone[1..]+"?text="+Uri.EscapeDataString((string)row.Body)};
                    }
                default:throw new InvalidOperationException();
            }
            return new{ok=true};
        }
        await gate.WaitAsync();
        try{
            int Owner(string mobile)=>db.QuerySingleOrDefault<int>(@"SELECT DISTINCT c.Id FROM dbo.SvcCustomers c JOIN dbo.SvcSites s ON c.Id=s.CustomerId AND c.Company=s.Company
                WHERE c.Company='AOPL' AND c.Active=1 AND s.WhatsApp=@mobile",new{mobile});
            var now=DateTime.UtcNow;
            if(command=="request"){
                if(pins.Count>5000)throw new InvalidOperationException();
                if(valid&&Mode!="MANUAL_WHATSAPP"&&Owner(phone)>0&&(!pins.TryGetValue(phone,out var last)||last.Created.AddMinutes(1)<=now)){
                    var otp=RandomNumberGenerator.GetInt32(1000000).ToString("D6");
                    pins[phone]=(delivery.Digest("login:"+phone,otp),now,0);
                    await Queue("Login","Customer sign-in code "+otp+". Never share this login code.",otp);
                }
                return new{ok=true};
            }
            if(command=="verify"){
                Require(pins.TryGetValue(phone,out var pin)&&pin.Created.AddMinutes(delivery.Lifetime)>now&&pin.Attempts<5);
                pins[phone]=(pin.Hash,pin.Created,pin.Attempts+1);
                Require(CryptographicOperations.FixedTimeEquals(Convert.FromHexString(pin.Hash),Convert.FromHexString(delivery.Digest("login:"+phone,Str(input,"code")))));
                pins.Remove(phone);
                var ticket=Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
                sessions[ticket]=(phone,now.AddMinutes(30),Owner(phone));
                return new{ticket};
            }
            Require(sessions.TryGetValue(session,out var login)&&login.Until>now&&login.Customer>0&&Owner(login.Number)==login.Customer);
            phone=login.Number;
            if(command=="logout"){sessions.Remove(session);return new{ok=true};}
            var p=new{phone,id};
            var assets=db.Query<Controller.Asset>("SELECT * FROM dbo.SvcAssets WHERE Company='AOPL' AND Mobile=@phone",p).ToArray();
            const string owned=@" FROM dbo.SvcVisits v JOIN dbo.SvcCustomers c ON c.Name=v.Customer AND c.Company=v.Company
              JOIN dbo.SvcSites s ON s.CustomerId=c.Id AND s.Company=c.Company AND s.Code=v.Code
              WHERE v.Company='AOPL' AND s.WhatsApp=@phone ";
            if(command=="mine"){
                var visits=db.Query(@"SELECT v.Id,v.Number,v.Customer,v.Kind,v.Reason,v.VisitDate,v.State,v.Technician,v.TechPhone,v.CheckIn,v.CheckOut,v.ClosedAt"+owned+" ORDER BY v.Id DESC",p);
                var events=db.Query(@"SELECT VisitId,Event,Recorded,CASE WHEN Event='Feedback' THEN Details END Feedback FROM dbo.SvcHistory WHERE Event IN ('Scheduled','Assign','Dispatch','Reschedule','Check in','Inspection','Check out','Verify','Rework','Feedback') AND VisitId IN (SELECT v.Id"+owned+") ORDER BY Id",p);
                var lines=db.Query(@"SELECT VisitId,Model,Serial,Notes,Outcome FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON l.AssetId=a.Id WHERE VisitId IN (SELECT v.Id"+owned+")",p);
                return new{assets=assets.Select(a=>new{a.Id,a.Model,a.Serial,a.Site}),visits,events,lines};
            }
            using var write=db.BeginTransaction();
            Require(db.ExecuteScalar<int>("DECLARE @i int; EXEC @i=sys.sp_getapplock @Resource='Service/AOPL',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000; SELECT @i",transaction:write)>=0);
            if(command=="create"){
                var a=assets.Single(x=>x.Id==id);
                Require(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcAssets WHERE Company='AOPL' AND Id=@id AND Mobile=@phone",p,write)==1);
                var day=DateTime.ParseExact(Str(input,"date"),"yyyy-MM-dd",null);
                Require(day>=DateTime.Today&&day<=DateTime.Today.AddYears(1));
                var issue=Str(input,"description");Require(issue.Length is >2 and <=340);
                var result=Controller.ScheduleCore(db,write,Company,"Customer",new(a.Customer,a.OrderNo,[new(a.Id,day,day,"Weekly",1)],false,Str(input,"category")+": "+issue),delivery);
                write.Commit();if(Mode=="SIMULATED")await delivery.Process(Company);return result;
            }
            Require(command=="feedback"&&db.ExecuteScalar<int>("SELECT COUNT(*)"+owned+" AND v.Id=@id AND v.State='Closed' AND NOT EXISTS (SELECT 1 FROM dbo.SvcHistory WHERE VisitId=v.Id AND Event='Feedback')",p,write)==1);
            var rating=int.Parse(Str(input,"rating"));var notes=Str(input,"notes");Require(rating is >=1 and <=5&&notes.Length<=350);
            db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES('AOPL',@id,'Feedback','Customer',@detail)",new{id,detail=$"{rating}/5 · {notes}"},write);
            write.Commit();return new{ok=true};
        }finally{gate.Release();}
    }
}
