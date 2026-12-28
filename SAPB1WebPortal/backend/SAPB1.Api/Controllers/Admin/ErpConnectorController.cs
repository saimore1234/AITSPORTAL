using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Controllers.Admin;

[ApiController,Authorize,AdminArea,Route("api/admin/erp"),ResponseCache(NoStore=true)]
public sealed class ErpConnectorController(IPortalConnectionFactory portal,ICompanyConnectionFactory sap,ICompanyContext context,IDataProtectionProvider keys,IHttpClientFactory clients) : ControllerBase
{
    string Company => !string.IsNullOrWhiteSpace(context.CompanyCode)?context.CompanyCode:throw new UnauthorizedAccessException();
    public record Input(string Origin,string LoginName,string ExternalCompany,string ApiKey,string Secret,bool Enabled);
    sealed class Settings {
        public string Origin {get;set;}="";
        public string LoginName {get;set;}="";
        public string ExternalCompany {get;set;}="";
        public string ProtectedToken {get;set;}="";
        public bool Enabled {get;set;}
    }
    Settings? Load(){
        using var db=portal.CreateConnection();
        return db.QuerySingleOrDefault<Settings>("SELECT Origin,LoginName,ExternalCompany,ProtectedToken,Enabled FROM dbo.PortalErpNext WHERE Company=@Company",new{Company});
    }
    IDataProtector Protector(Settings s)=>keys.CreateProtector("Portal.ErpNext.v1",Company,s.Origin,s.LoginName);
    IActionResult Result(object data)=>Ok(ApiResponse<object>.Ok(data));
    sealed class ProblemException(string msg):Exception(msg);
    async Task<IActionResult> Guard(Func<Task<object>> work){
        try{return Result(await work());}
        catch(Exception ex){
            var message=ex switch {
                ProblemException => ex.Message,
                OperationCanceledException => "Connection timed out. Check the server and retry.",
                System.Security.Cryptography.CryptographicException => "Enter both credentials again.",
                HttpRequestException => "Cannot reach ERPNext. Check HTTPS, DNS, certificate and approved network access.",
                JsonException => "Expected a Frappe JSON response. Check the site URL.",
                _ => "Could not load integration data. Check the company configuration and database access."
            };
            return BadRequest(ApiResponse<object>.Fail(message));
        }
    }
    [HttpGet,RequirePermission("ServerConfiguration.View")]
    public IActionResult Read(){
        var s=Load();
        return Result(new{Company,configured=s!=null,origin=s?.Origin,loginName=s?.LoginName,externalCompany=s?.ExternalCompany,enabled=s?.Enabled??false});
    }
    [HttpPost("disable"),RequirePermission("ServerConfiguration.Edit")]
    public IActionResult Disable(){
        using var db=portal.CreateConnection();
        db.Execute("UPDATE dbo.PortalErpNext SET Enabled=0,UpdatedAt=SYSUTCDATETIME(),UpdatedBy=@Username WHERE Company=@Company",new{Company,context.Username});
        return Result(new{enabled=false});
    }
    [HttpPost("test"),RequirePermission("ServerConfiguration.TestConnection")]
    public Task<IActionResult> Test(Input input,CancellationToken ct)=>Configure(input,false,ct);
    [HttpPost("save"),RequirePermission("ServerConfiguration.Edit")]
    public Task<IActionResult> Save(Input input,CancellationToken ct)=>Configure(input,true,ct);
    Task<IActionResult> Configure(Input input,bool save,CancellationToken ct)=>Guard(async ()=>{
        if(!Uri.TryCreate(input.Origin.Trim(),UriKind.Absolute,out var u)||u.Scheme!="https"||u.UserInfo!=""||u.AbsolutePath!="/"||u.Query!=""||u.Fragment!=""||u.Authority.Length>490)
            throw new ProblemException("Enter the HTTPS site address only, without /app, credentials or query parameters.");
        var s=new Settings{Origin=u.GetLeftPart(UriPartial.Authority),LoginName=input.LoginName.Trim(),ExternalCompany=input.ExternalCompany.Trim(),Enabled=input.Enabled};
        if(s.LoginName.Length is 0 or >200||s.ExternalCompany.Length>200)throw new ProblemException("Enter the ERPNext user and check the company name.");
        if(input.ApiKey==""&&input.Secret==""){
            var old=Load();
            if(old==null||old.Origin!=s.Origin||old.LoginName!=s.LoginName)throw new ProblemException("Enter both API key and secret for this site and user.");
            s.ProtectedToken=old.ProtectedToken;
        }else{
            if(new[]{input.ApiKey,input.Secret}.Any(v=>v.Length is 0 or >512 || v.Any(c=>c<=32||c>=127||c==':')))throw new ProblemException("Enter both API credentials without spaces.");
            s.ProtectedToken=Protector(s).Protect(input.ApiKey+":"+input.Secret);
        }
        var who=await Get(s,"method/frappe.auth.get_logged_user","message",ct);
        if(who.ValueKind!=JsonValueKind.String||string.Equals(who.GetString(),"Guest",StringComparison.OrdinalIgnoreCase)||!string.Equals(who.GetString(),s.LoginName,StringComparison.OrdinalIgnoreCase))
            throw new ProblemException("The API token does not match this ERPNext user.");
        if(s.ExternalCompany!=""){
            var co=await Get(s,"resource/Company/"+Uri.EscapeDataString(s.ExternalCompany),"data",ct);
            if(!co.TryGetProperty("name",out var name)||name.GetString()!=s.ExternalCompany)throw new ProblemException("Check the ERPNext company name.");
        }
        if(save){
            using var db=portal.CreateConnection();
            db.Execute(@"SET XACT_ABORT ON; BEGIN TRAN;
UPDATE dbo.PortalErpNext WITH(UPDLOCK,SERIALIZABLE) SET Origin=@Origin,LoginName=@LoginName,ExternalCompany=@ExternalCompany,ProtectedToken=@ProtectedToken,Enabled=@Enabled,UpdatedBy=@Username,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company;
IF @@ROWCOUNT=0 INSERT dbo.PortalErpNext(Company,Origin,LoginName,ExternalCompany,ProtectedToken,Enabled,UpdatedBy) VALUES(@Company,@Origin,@LoginName,@ExternalCompany,@ProtectedToken,@Enabled,@Username);
COMMIT;",new{Company,s.Origin,s.LoginName,s.ExternalCompany,s.ProtectedToken,s.Enabled,context.Username});
        }
        return new{user=s.LoginName,s.Origin,s.Enabled};
    });
    async Task<JsonElement> Get(Settings s,string path,string property,CancellationToken ct){
        using var client=clients.CreateClient("PortalErpNext");
        using var req=new HttpRequestMessage(HttpMethod.Get,s.Origin+"/api/"+path);
        req.Headers.Authorization=new("token",Protector(s).Unprotect(s.ProtectedToken));
        req.Headers.Accept.ParseAdd("application/json");
        using var res=await client.SendAsync(req,ct);
        if(!res.IsSuccessStatusCode)throw new ProblemException((int)res.StatusCode switch{
            401=>"ERPNext rejected the API credentials.",403=>"The API user lacks permission for this resource.",404=>"Site, company or document type not found.",429=>"ERPNext is busy. Retry shortly.",_=>"ERPNext did not accept the request. Check the site and permissions."
        });
        using var doc=JsonDocument.Parse(await res.Content.ReadAsByteArrayAsync(ct));
        if(!doc.RootElement.TryGetProperty(property,out var value))throw new ProblemException("Unexpected ERPNext response.");
        return value.Clone();
    }
    static readonly Dictionary<string,(string Fields,string Sql)> Maps=new(){
        ["Customer"]=("name,customer_name,customer_group,territory","SELECT CardCode code,CardName name,Currency currency FROM OCRD WHERE CardType='C' ORDER BY CardCode"),
        ["Supplier"]=("name,supplier_name,supplier_group","SELECT CardCode code,CardName name,Currency currency FROM OCRD WHERE CardType='S' ORDER BY CardCode"),
        ["Item"]=("name,item_name,item_group,stock_uom","SELECT ItemCode code,ItemName name,InvntryUom unit,OnHand stock FROM OITM ORDER BY ItemCode"),
        ["Warehouse"]=("name,warehouse_name,company","SELECT WhsCode code,WhsName name FROM OWHS ORDER BY WhsCode")
    };
    static ErpConnectorController(){
        foreach(var (kind,table) in new[]{("Quotation","OQUT"),("Sales Order","ORDR"),("Delivery Note","ODLN"),("Sales Invoice","OINV"),("Purchase Order","OPOR"),("Purchase Receipt","OPDN"),("Purchase Invoice","OPCH")}){
            var party=kind.StartsWith("Purchase")?"supplier":kind=="Quotation"?"party_name":"customer";
            Maps[kind]=($"name,{party},status,grand_total,currency,company",$"SELECT DocNum number,CardName party,DocDate date,DocStatus status,DocTotal total,DocCur currency FROM {table} ORDER BY DocEntry DESC");
        }
    }
    [HttpGet("records"),RequirePermission("ServerConfiguration.TestConnection")]
    public Task<IActionResult> Records(string source,string kind,int page,CancellationToken ct)=>Guard(async ()=>{
        if(!Maps.TryGetValue(kind,out var map)||page<0||page>10000)throw new ProblemException("Select a valid resource and page.");
        int start=page*25;
        if(source=="sap"){
            using var db=sap.CreateConnection();
            var rows=(await db.QueryAsync(new CommandDefinition(map.Sql+" OFFSET @start ROWS FETCH NEXT 26 ROWS ONLY",new{start},commandTimeout:15,cancellationToken:ct))).ToList();
            return new{rows=rows.Take(25),more=rows.Count>25};
        }
        var s=Load();
        if(source!="erpnext"||s?.Enabled!=true)throw new ProblemException("Enable ERPNext before fetching data.");
        string Encode(object v)=>Uri.EscapeDataString(JsonSerializer.Serialize(v));
        var path="resource/"+Uri.EscapeDataString(kind)+"?fields="+Encode(map.Fields.Split(','))+"&limit_start="+start+"&limit_page_length=26&order_by=name%20asc";
        if(map.Fields.EndsWith(",company")&&s.ExternalCompany!="")path+="&filters="+Encode(new[]{new[]{"company","=",s.ExternalCompany}});
        var result=await Get(s,path,"data",ct);
        var records=result.EnumerateArray().Take(26).Select(row=>map.Fields.Split(',').ToDictionary(f=>f,f=>row.TryGetProperty(f,out var val)?val.ToString():"")).ToList();
        return new{rows=records.Take(25),more=records.Count>25};
    });
    public static HttpMessageHandler Handler(IConfiguration config)=>new SocketsHttpHandler{
        AllowAutoRedirect=false,UseCookies=false,UseProxy=false,PooledConnectionLifetime=TimeSpan.FromMinutes(2),
        ConnectCallback=async (ctx,ct)=>{
            var ep=ctx.DnsEndPoint;
            var approved=config.GetSection("ErpNext:PrivateHosts").Get<string[]>()??[];
            foreach(var ip in await Dns.GetHostAddressesAsync(ep.Host,ct)){
                if(ip.AddressFamily!=AddressFamily.InterNetwork)continue;
                var b=ip.GetAddressBytes();
                if(b[0] is 0 or 127 or >=224||b[0]==169&&b[1]==254)continue;
                if((b[0]==10||b[0]==192&&b[1]==168||b[0]==172&&b[1] is >=16 and <=31||b[0]==100&&b[1] is >=64 and <=127)&&!approved.Contains(ep.Host,StringComparer.OrdinalIgnoreCase))continue;
                var socket=new Socket(AddressFamily.InterNetwork,SocketType.Stream,ProtocolType.Tcp);
                try{await socket.ConnectAsync(ip,ep.Port,ct);return new NetworkStream(socket,true);}
                catch(SocketException){socket.Dispose();}
                catch{socket.Dispose();throw;}
            }
            throw new HttpRequestException();
        }};
}

