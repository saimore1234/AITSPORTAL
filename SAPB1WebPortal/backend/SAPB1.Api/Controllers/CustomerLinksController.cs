using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers;

[ApiController, Authorize, RequireErpAccess, Route("api/erp/customer-links"), ResponseCache(NoStore=true)]
public sealed class CustomerLinksController(ErpNextGateway gw) : ControllerBase
{
    public sealed record LinkInput(string Customer, string Kind, Dictionary<string,string>? Fields, string? Name, string? PartyType = null);
    IActionResult Fail(string message,int status=400) => StatusCode(status,ApiResponse<object>.Fail(message));
    static string Party(string? type) => type ?? "Customer";
    static bool ValidParty(string type) => type is "Customer" or "Supplier";
    async Task<bool> Can(ErpAction action,string type="Customer") {
        var module=type=="Supplier"?"Purchasing":"Sales";
        return ValidParty(type) && await ErpAccess.Can(HttpContext,module,action) &&
            ErpPolicy.Allows(gw.Site(),gw.Flags(module),action);
    }
    static string S(JsonElement e,string k) => e.TryGetProperty(k,out var v)?v.ToString():"";
    static string Enc(object o)=>Uri.EscapeDataString(JsonSerializer.Serialize(o));
    static bool Valid(string? s)=>!string.IsNullOrWhiteSpace(s)&&s.Length<=140&&!s.Any(char.IsControl);
    async Task<IActionResult> Run(Func<Task<IActionResult>> f){
        try{return await f();}
        catch(ErpRejected e){return Fail(e.Message,e.Status==404?404:400);}
        catch(ErpUncertain e){return Fail(e.Message+" Refresh before retrying a create.",502);}
        catch(System.Security.Cryptography.CryptographicException){return Fail("Re-enter ERPNext credentials.");}
    }
    async Task Verify(ErpSite site,string customer,string type,CancellationToken ct){
        var meta=await gw.Meta(site,type,ct);
        await gw.Get(site,meta,customer,ct);
    }
    async Task<string[]> Names(ErpSite site,string customer,string kind,string type,CancellationToken ct){
        var filters=new[]{new[]{"Dynamic Link","link_doctype","=",type},new[]{"Dynamic Link","link_name","=",customer}};
        var r=await gw.Send(site,HttpMethod.Get,$"resource/{kind}?fields={Enc(new[]{"name"})}&filters={Enc(filters)}&limit_page_length=100",null,ct);
        return r.GetProperty("data").EnumerateArray().Select(x=>S(x,"name")).ToArray();
    }
    async Task<JsonElement> Details(ErpSite site,string customer,string kind,string type,CancellationToken ct){
        var meta=await gw.Meta(site,kind,ct);
        string[] wanted=kind=="Address"
            ? ["name","address_title","address_type","address_line1","address_line2","city","state","country","pincode","gstin","email_id","phone"]
            : ["name","first_name","last_name","email_id","mobile_no","phone","designation","department"];
        var keys=wanted.Where(k=>k=="name"||meta.Fields.Any(f=>f.Table==""&&f.Key==k)).ToArray();
        var filters=new[]{new[]{"Dynamic Link","link_doctype","=",type},new[]{"Dynamic Link","link_name","=",customer}};
        var r=await gw.Send(site,HttpMethod.Get,$"resource/{kind}?fields={Enc(keys)}&filters={Enc(filters)}&limit_page_length=100",null,ct);
        return r.GetProperty("data");
    }
    [HttpGet]
    public Task<IActionResult> List(string customer,CancellationToken ct,string? partyType=null)=>Run(async()=>{
        var type=Party(partyType);
        if(!ValidParty(type)||!Valid(customer))return Fail("Invalid customer.");
        if(!await Can(ErpAction.Read,type))return Fail("Access denied.",403);
        var site=gw.Site()!;await Verify(site,customer,type,ct);
        var a=await Details(site,customer,"Address",type,ct);
        var c=await Details(site,customer,"Contact",type,ct);
        return Ok(ApiResponse<object>.Ok(new{addresses=a.EnumerateArray().Select(x=>S(x,"name")).ToArray(),
            contacts=c.EnumerateArray().Select(x=>S(x,"name")).ToArray(),addressDetails=a,contactDetails=c}));
    });
    static readonly string[] IndiaStates = ["Andaman and Nicobar Islands","Andhra Pradesh","Arunachal Pradesh","Assam","Bihar","Chandigarh","Chhattisgarh","Dadra and Nagar Haveli and Daman and Diu","Delhi","Goa","Gujarat","Haryana","Himachal Pradesh","Jammu and Kashmir","Jharkhand","Karnataka","Kerala","Ladakh","Lakshadweep","Madhya Pradesh","Maharashtra","Manipur","Meghalaya","Mizoram","Nagaland","Odisha","Puducherry","Punjab","Rajasthan","Sikkim","Tamil Nadu","Telangana","Tripura","Uttar Pradesh","Uttarakhand","West Bengal"];
    async Task<Dictionary<string,string[]>> AddressChoices(ErpSite site,CancellationToken ct){
        var meta=await gw.Meta(site,"Address",ct);
        var result=new Dictionary<string,string[]>();
        foreach(var key in new[]{"address_type","state","country"}){
            var f=meta.Fields.FirstOrDefault(x=>x.Table==""&&x.Key==key);
            if(f?.Type=="Select") result[key]=f.Options.Split('\n',StringSplitOptions.RemoveEmptyEntries|StringSplitOptions.TrimEntries);
            else if(f?.Type=="Link" && f.Options is ("Country" or "State")){
                var r=await gw.Send(site,HttpMethod.Get,$"resource/{f.Options}?fields={Enc(new[]{"name"})}&limit_page_length=500&order_by=name%20asc",null,ct);
                result[key]=r.GetProperty("data").EnumerateArray().Select(x=>S(x,"name")).ToArray();
            }
        }
        return result;
    }
    [HttpGet("address-options")]
    public Task<IActionResult> Options(CancellationToken ct,string? partyType=null)=>Run(async()=>{
        var type=Party(partyType);
        if(!await Can(ErpAction.Read,type)||!await Can(ErpAction.Create,type))return Fail("Access denied.",403);
        var choices=await AddressChoices(gw.Site()!,ct); choices.TryAdd("indiaStates",IndiaStates); return Ok(ApiResponse<object>.Ok(choices));
    });
    [HttpPost]
    public Task<IActionResult> Create([FromBody] LinkInput input,CancellationToken ct)=>Run(async()=>{
        var type=Party(input.PartyType);
        if(!ValidParty(type)||!Valid(input.Customer)||input.Kind is not ("Address" or "Contact")||input.Fields==null)return Fail("Invalid linked record.");
        if(!await Can(ErpAction.Read,type)||!await Can(string.IsNullOrEmpty(input.Name)?ErpAction.Create:ErpAction.Update,type))return Fail("Access denied.",403);
        var site=gw.Site()!;await Verify(site,input.Customer,type,ct);
        var allowed=input.Kind=="Address"
            ? new[]{"address_title","address_type","address_line1","address_line2","city","state","country","pincode","email_id","phone","gstin"}
            : new[]{"first_name","last_name","designation","department","email_id","phone","mobile_no"};
        var fields=new Dictionary<string,object?>();
        foreach(var (key,value) in input.Fields){
            if(!allowed.Contains(key)||value.Length>300)return Fail("Invalid field.");
            if(!string.IsNullOrWhiteSpace(value))fields[key]=value.Trim();
        }
        var required=input.Kind=="Address"?new[]{"address_title","address_line1","city","country"}:new[]{"first_name"};
        if(required.Any(k=>!fields.ContainsKey(k)))return Fail("Complete the required fields.");
        if(input.Kind=="Address" && (!fields.TryGetValue("address_type",out var addressType) || addressType is not ("Billing" or "Shipping" or "Office" or "Personal" or "Plant" or "Postal" or "Subsidiary" or "Shop" or "Warehouse" or "Other")))
            return Fail("Choose an address type.");
        if(input.Kind=="Address"){
            if(fields.ContainsKey("gstin")){
                var meta=await gw.Meta(site,"Address",ct);
                if(!meta.Fields.Any(f=>f.Table==""&&f.Key=="gstin"))fields.Remove("gstin");
            }
            var choices=await AddressChoices(site,ct);
            if(!choices.ContainsKey("state") && fields.TryGetValue("country",out var country) && string.Equals(country?.ToString(),"India",StringComparison.OrdinalIgnoreCase) && fields.TryGetValue("state",out var state)){
                var match=IndiaStates.FirstOrDefault(s=>string.Equals(s,state?.ToString(),StringComparison.OrdinalIgnoreCase));
                if(match!=null)fields["state"]=match;
            }
            foreach(var (key,options) in choices){
                if(!fields.TryGetValue(key,out var raw))continue;
                var match=options.FirstOrDefault(o=>string.Equals(o,raw?.ToString(),StringComparison.OrdinalIgnoreCase));
                if(match==null)return Fail("Choose a valid "+key+" from the available options.");
                fields[key]=match;
            }
        }
        if(input.Kind=="Contact"){
            if(fields.Remove("email_id",out var email))fields["email_ids"]=new[]{new{email_id=email,is_primary=1}};
            var phones=new List<object>();
            if(fields.Remove("phone",out var phone))phones.Add(new{phone,is_primary_phone=1});
            if(fields.Remove("mobile_no",out var mobile))phones.Add(new{phone=mobile,is_primary_mobile_no=1});
            if(phones.Count>0)fields["phone_nos"]=phones;
        }
        JsonElement created;
        if(!string.IsNullOrEmpty(input.Name)){
            if(!Valid(input.Name)||!await Can(ErpAction.Update,type))return Fail("Access denied.",403);
            if(!(await Names(site,input.Customer,input.Kind,type,ct)).Contains(input.Name,StringComparer.Ordinal))
                return Fail("Choose a record linked to this party.");
            var existing=await gw.Raw(site,input.Kind,input.Name,ct);
            if(input.Kind=="Contact"){
                foreach(var key in new[]{"email_ids","phone_nos"}){
                    if(!fields.TryGetValue(key,out var incoming))continue;
                    var merged=new List<object>();
                    if(existing.TryGetProperty(key,out var rows)&&rows.ValueKind==JsonValueKind.Array)
                        foreach(var row in rows.EnumerateArray()){
                            var primary=key=="email_ids"?S(row,"is_primary")=="1":S(row,"is_primary_phone")=="1"||S(row,"is_primary_mobile_no")=="1";
                            if(!primary)merged.Add(row.Clone());
                        }
                    foreach(var row in (System.Collections.IEnumerable)incoming!)merged.Add(row);
                    fields[key]=merged;
                }
            }
            created=await gw.Update(site,input.Kind,input.Name!,fields,ct);
        } else {
            fields["doctype"]=input.Kind;
            fields["links"]=new[]{new{link_doctype=type,link_name=input.Customer}};
            created=await gw.Create(site,input.Kind,fields,ct);
        }
        return Ok(ApiResponse<object>.Ok(new{name=S(created,"name")}));
    });
    [HttpPost("primary")]
    public Task<IActionResult> Primary([FromBody] LinkInput input,CancellationToken ct)=>Run(async()=>{
        var type=Party(input.PartyType);
        if(!ValidParty(type)||!Valid(input.Customer)||!Valid(input.Name)||input.Kind is not ("Address" or "Contact"))return Fail("Invalid selection.");
        if(!await Can(ErpAction.Read,type)||!await Can(ErpAction.Update,type))return Fail("Access denied.",403);
        var site=gw.Site()!;await Verify(site,input.Customer,type,ct);
        if(!(await Names(site,input.Customer,input.Kind,type,ct)).Contains(input.Name!,StringComparer.Ordinal))
            return Fail("Choose a record linked to this customer.");
        var key=(type=="Supplier"?"supplier":"customer")+(input.Kind=="Address"?"_primary_address":"_primary_contact");
        var meta=await gw.Meta(site,type,ct);
        if(!meta.Fields.Any(f=>f.Table==""&&f.Key==key))return Fail("This primary field is unavailable in ERPNext.");
        await gw.Update(site,type,input.Customer!,new Dictionary<string,string?>{[key]=input.Name},ct);
        return Ok(ApiResponse<object>.Ok(new{name=input.Name}));
    });
}


