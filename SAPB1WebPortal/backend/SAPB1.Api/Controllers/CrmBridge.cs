using Dapper;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Caching.Memory;
using SAPB1.Api.Auth;
using System.Text.Json;
using System.Net.Http.Json;
using System.Data;
namespace SAPB1.Api.Controllers;

public sealed partial class CrmController
{
    static readonly Dictionary<string,string> Types=new(){
        ["lead"]="Lead",["opportunity"]="Opportunity",["customer"]="Customer",["contact"]="Contact",["prospect"]="Prospect",
        ["territory"]="Territory",["group"]="Customer Group",["campaign"]="Campaign",["stage"]="Sales Stage",["source"]="Lead Source",
        ["appointment"]="Appointment",["contract"]="Contract",["emailGroup"]="Email Group",["schedule"]="Maintenance Schedule",
        ["visit"]="Maintenance Visit",["warranty"]="Warranty Claim",["owner"]="Sales Person",["newsletter"]="Newsletter"
    };
    sealed record Remote(string Origin,string LoginName,string ExternalCompany,string ProtectedToken){
        public string Destination=>Origin+" / "+ExternalCompany;
    }
    Remote? Site(IDbConnection db)=>db.QuerySingleOrDefault<Remote>("SELECT Origin,LoginName,ExternalCompany,ProtectedToken FROM PortalErpNext WHERE Company=@Company AND Enabled=1",new{Company});
    sealed record Field(string Key,string Label,string Type,string Options,string Default,bool Required,string Section,string Table);
    sealed class Rejected(string message):Exception(message);
    static string Prop(JsonElement x,string name)=>x.TryGetProperty(name,out var p)?p.ToString():"";
    async Task<JsonElement> Call(Remote site,HttpMethod method,string path,object? body=null){
        using var client=HttpContext.RequestServices.GetRequiredService<IHttpClientFactory>().CreateClient("PortalErpNext");
        using var req=new HttpRequestMessage(method,site.Origin+"/api/"+path);
        var protector=HttpContext.RequestServices.GetRequiredService<IDataProtectionProvider>().CreateProtector("Portal.ErpNext.v1",Company,site.Origin,site.LoginName);
        req.Headers.Authorization=new("token",protector.Unprotect(site.ProtectedToken));
        if(body!=null)req.Content=JsonContent.Create(body);
        using var res=await client.SendAsync(req);
        if(!res.IsSuccessStatusCode){
            if((int)res.StatusCode is 400 or 401 or 403 or 404 or 409 or 417 or 422){
                string reason=(int)res.StatusCode switch{403=>"Check the API user's document permissions.",401=>"Check ERPNext credentials.",409=>"Check for an existing record.",_=>"Check required fields, links and naming series."};
                throw new Rejected($"ERPNext {(int)res.StatusCode}. "+reason);
            }
            throw new HttpRequestException();
        }
        return await res.Content.ReadFromJsonAsync<JsonElement>();
    }
    async Task<List<Field>> Schema(Remote site,string type){
        var cache=HttpContext.RequestServices.GetRequiredService<IMemoryCache>();
        var key=("crm-meta",Company,site.Destination,site.LoginName,type);
        if(cache.TryGetValue(key,out List<Field>? cached)&&cached!=null)return cached;
        var json=await Call(site,HttpMethod.Get,"method/frappe.desk.form.load.getdoctype?with_parent=1&doctype="+Uri.EscapeDataString(type));
        var docs=json.GetProperty("docs").EnumerateArray().ToList();
        var fields=new List<Field>();
        void Read(string dt,string table){
            var doc=docs.FirstOrDefault(x=>Prop(x,"name")==dt);
            if(doc.ValueKind!=JsonValueKind.Object)return;
            string section="Details";
            foreach(var f in doc.GetProperty("fields").EnumerateArray()){
                string k=Prop(f,"fieldname"),t=Prop(f,"fieldtype"),label=Prop(f,"label"),opts=Prop(f,"options");
                if(t is "Section Break" or "Tab Break"){if(label!="")section=label;continue;}
                if(k==""||k.StartsWith('_')||k is "name" or "doctype" or "docstatus" or "owner" or "modified" or "creation" or "amended_from" or "parent" or "parenttype" or "parentfield" ||Prop(f,"hidden")=="1"||Prop(f,"read_only")=="1"||Prop(f,"permlevel") is not ("" or "0"))continue;
                if(t is "Table" or "Table MultiSelect"){
                    if(table!="")continue;
                    Read(opts,k);
                    if(!fields.Any(a=>a.Table==k))continue;
                }else if(t is not ("Data" or "Link" or "Dynamic Link" or "Select" or "Date" or "Datetime" or "Time" or "Check" or "Text" or "Small Text" or "Long Text" or "Text Editor" or "Int" or "Float" or "Percent" or "Currency" or "Phone" or "Duration" or "Autocomplete" or "Rating" or "HTML Editor" or "Color"))continue;
                fields.Add(new(k,label!=""?label:k,t,opts,Prop(f,"default"),Prop(f,"reqd")=="1",section,table));
            }
        }
        Read(type,"");
        if(fields.Count==0)throw new Rejected("No editable fields returned.");
        return cache.Set(key,fields,TimeSpan.FromMinutes(10));
    }
    [HttpGet("schema/{kind}"),ResponseCache(NoStore=true)]
    public async Task<IActionResult> SchemaFor(string kind,int id=0){
        using var db=portal.CreateConnection();
        var files=db.Query("SELECT f.Id id,f.FileName filename FROM CrmFiles f JOIN CrmRecords c ON c.Id=f.RecordId WHERE c.Company=@Company AND c.Archived=0 AND c.Id=@id",new{Company,id});
        var state=db.QuerySingleOrDefault("SELECT s.RemoteName remoteName,s.State state,s.Info info,s.SyncedRevision syncedRevision FROM CrmPush s JOIN CrmRecords c ON c.Id=s.RecordId WHERE c.Company=@Company AND c.Archived=0 AND c.Id=@id",new{Company,id});
        var site=Site(db);
        if(site==null||!Types.TryGetValue(kind,out var type))return Ok(new{files,state});
        try{return Ok(new{files,state,type,site.Destination,site.ExternalCompany,fields=await Schema(site,type)});}
        catch{return Ok(new{files,state,error="ERPNext fields unavailable. You can still save in the portal."});}
    }
    [HttpPost("{id:int}/file"),RequirePermission("CRM.Edit"),RequestSizeLimit(6000000)]
    public async Task<IActionResult> AddFile(int id,IFormFile file){
        if(file.Length is <1 or >5242880||file.FileName.Length>190||Path.GetExtension(file.FileName).ToLowerInvariant() is not (".pdf" or ".png" or ".jpg" or ".jpeg" or ".xlsx" or ".docx" or ".csv"))return BadRequest("Choose a PDF, photo, XLSX, DOCX or CSV up to 5 MB.");
        using var db=portal.CreateConnection();
        using var stream=new MemoryStream();
        await file.CopyToAsync(stream);
        var added=db.Execute("INSERT CrmFiles(RecordId,FileName,Content,UploadedBy) SELECT Id,@filename,@content,@Username FROM CrmRecords WHERE Id=@id AND Company=@Company AND Archived=0",new{Company,id,filename=Path.GetFileName(file.FileName),content=stream.ToArray(),context.Username});
        return added==1?Ok():NotFound();
    }
    [HttpGet("file/{fileId:int}"),ResponseCache(NoStore=true)]
    public IActionResult GetFile(int fileId){
        using var db=portal.CreateConnection();
        var f=db.QuerySingleOrDefault("SELECT f.FileName,f.Content FROM CrmFiles f JOIN CrmRecords c ON c.Id=f.RecordId WHERE c.Company=@Company AND c.Archived=0 AND f.Id=@fileId",new{Company,fileId});
        return f==null?NotFound():File((byte[])f.Content,"application/octet-stream",(string)f.FileName);
    }
    static Dictionary<string,object> Clean(List<Field> fields,JsonElement obj,string table=""){
        var payload=new Dictionary<string,object>();
        foreach(var f in fields.Where(f=>f.Table==table)){
            if(!obj.TryGetProperty(f.Key,out var v))continue;
            if(f.Type is "Table" or "Table MultiSelect"){
                if(v.ValueKind!=JsonValueKind.Array||v.GetArrayLength()>100)throw new Rejected("Check table rows.");
                payload[f.Key]=v.EnumerateArray().Select(x=>Clean(fields,x,f.Key)).ToArray();
            }else{
                if(v.ValueKind!=JsonValueKind.String)throw new Rejected("Invalid field value.");
                string text=v.GetString()!;
                if(text.Length>8000)throw new Rejected("Shorten "+f.Label);
                payload[f.Key]=f.Type=="Check"?(object)(text=="1"?1:0):f.Type=="Datetime"?text.Replace('T',' '):text;
            }
        }
        return payload;
    }
    async Task<string> Push(int id,string kind,int revision,string raw,string destination){
        using var db=portal.CreateConnection();
        var site=Site(db);
        if(site==null||site.Destination!=destination||!Types.TryGetValue(kind,out var type))return "Portal saved. Check the ERPNext destination before retrying.";
        Dictionary<string,object> payload;
        try{
            var fields=await Schema(site,type);
            using var doc=JsonDocument.Parse(raw);
            payload=Clean(fields,doc.RootElement);
            if(site.ExternalCompany!=""&&fields.Any(z=>z.Table==""&&z.Key=="company"&&z.Type=="Link"&&z.Options=="Company"))payload["company"]=site.ExternalCompany;
            if(payload.Count==0)throw new Rejected("No ERPNext data.");
        }catch{return "Saved locally. Check ERPNext fields and retry.";}
        // Module switches (Administration → ERPNext): CRM create/update must be on, and the company must be in Read and Write mode.
        var gate=db.QuerySingleOrDefault("SELECT e.Mode mode,COALESCE(m.CanCreate,0) c,COALESCE(m.CanUpdate,0) u,(SELECT COUNT(*) FROM CrmPush p WHERE p.RecordId=@id AND p.RemoteName IS NOT NULL) linked FROM PortalErpNext e LEFT JOIN PortalErpModule m ON m.Company=e.Company AND m.Module='CRM' WHERE e.Company=@Company",new{Company,id});
        if(gate==null||(string)gate.mode!="ReadWrite"||!((int)gate.linked>0?(int)gate.u==1:(int)gate.c==1))return "Saved in the portal. ERPNext sync for CRM is switched off in ERPNext configuration.";
        string? remote;
        db.Open();
        using(var tx=db.BeginTransaction(IsolationLevel.Serializable)){
            var p=new{Company,id,revision,site.Destination};
            if(db.ExecuteScalar<int>("SELECT COUNT(*) FROM CrmRecords WITH(UPDLOCK) WHERE Id=@id AND Revision=@revision AND Company=@Company AND Archived=0",p,tx)!=1)return "Record changed. Refresh.";
            var prev=db.QuerySingleOrDefault("SELECT * FROM CrmPush WITH(UPDLOCK) WHERE RecordId=@id",p,tx);
            if(prev!=null&&(prev.Destination!=site.Destination||prev.State is "Sending" or "Uncertain"))return "Check the previous ERPNext delivery before retrying.";
            remote=prev==null?null:(string?)prev.RemoteName;
            db.Execute(prev==null?"INSERT CrmPush(RecordId,Destination,State) VALUES(@id,@Destination,'Sending')":"UPDATE CrmPush SET State='Sending',Updated=SYSUTCDATETIME() WHERE RecordId=@id",p,tx);
            tx.Commit();
        }
        string state="Synced",info;
        try{
            var path="resource/"+Uri.EscapeDataString(type)+(remote==null?"":"/"+Uri.EscapeDataString(remote));
            var response=await Call(site,remote==null?HttpMethod.Post:HttpMethod.Put,path,payload);
            remote=response.GetProperty("data").GetProperty("name").GetString()??throw new JsonException();
            info="ERPNext · "+remote;
        }catch(Rejected e){state="Rejected";info=e.Message;}
        catch{state="Uncertain";info="Delivery unconfirmed. Check ERPNext before creating another record.";}
        db.Execute("UPDATE CrmPush SET RemoteName=@remote,State=@state,Info=@info,SyncedRevision=CASE WHEN @state='Synced' THEN @revision ELSE SyncedRevision END,Updated=SYSUTCDATETIME() WHERE RecordId=@id",new{remote,state,info,revision,id});
        return info;
    }
}
