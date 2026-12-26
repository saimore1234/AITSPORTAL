using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.Interfaces;
using System.Text.Json;

namespace SAPB1.Api.Controllers;

[Route("api/ppc/batch135/{order:int}")]
public sealed class Batch135Controller(IPortalConnectionFactory portal) : PpcMasterControllerBase
{
    const string Scope = @" FROM dbo.PpcBatch135Log l JOIN dbo.PpcWorkOrders w ON w.Id=l.WorkOrderId
        WHERE w.CompanyCode=@company AND l.CompanyCode=@company AND w.Id=@order AND w.BomCode='TEST-AITS-135' ";
    [HttpGet]
    public IActionResult List(int order)
    {
        using var db=portal.CreateConnection();
        return Ok(db.Query("SELECT l.Id id,l.JobCardId card,l.EventTime atTime,l.Actor actor,l.Kind kind,l.Detail detail,l.FileType evidence,l.RecordedAt recordedAt"+Scope+" ORDER BY l.Id", new {company=Company,order}));
    }

    [HttpGet("{id:int}/file")]
    public IActionResult Evidence(int order,int id)
    {
        using var db=portal.CreateConnection();
        var bytes=db.QuerySingleOrDefault<byte[]>("SELECT l.Evidence"+Scope+" AND l.Id=@id",new {company=Company,order,id});
        Response.Headers.CacheControl="private, no-store";
        return bytes is null ? NotFound() : File(bytes,"application/octet-stream","QC-"+id);
    }

    public record Entry(int Card,Guid Key,int Version,DateTimeOffset At,string Kind,string Reference,
        string Lot,string Notes,Dictionary<string,string> Values,decimal Qty,decimal Rate,string Category,int? TemplateId=null);

    [HttpPost, RequirePermission("PPC.Edit"), RequestSizeLimit(9000000)]
    public IActionResult Append(int order,[FromBody] Entry e)
    {
        if(e.Key==Guid.Empty || e.Card<=0 || string.IsNullOrWhiteSpace(e.Reference) || string.IsNullOrWhiteSpace(e.Lot)
           || e.Kind is not ("Interval" or "QC" or "Receipt" or "Withdrawal" or "Cost" or "Released kg")
           || e.Values==null || e.Values.Count>100 || e.Qty<0 || e.Rate<0 || e.Qty>100000000 || e.Rate>100000000
           || e.At==default || e.At>DateTimeOffset.UtcNow.AddMinutes(5)) return BadRequest("Check the reference, lot, time and quantities.");
        if(e.Kind is "Receipt" or "Withdrawal" or "Released kg" && e.Qty<=0) return BadRequest("Enter a positive mass.");
        if(e.Kind=="Cost" && (e.Qty<=0 || e.Category is not ("Materials" or "Labour" or "Equipment" or "Utilities" or "Overhead" or "Credit"))) return BadRequest("Invalid cost line.");
        string? mime=null;
        byte[]? bytes=null;
        e=e with{Values=new(e.Values)};
        if(e.Values.Remove("_file",out var raw)){
            if(e.Kind!="QC" || !raw.Contains(','))return BadRequest("Invalid attachment.");
            try { bytes=Convert.FromBase64String(raw[(raw.IndexOf(',')+1)..]); } catch(FormatException){return BadRequest("Invalid file.");}
            mime=bytes.AsSpan().StartsWith("%PDF-"u8)?"pdf":bytes.AsSpan().StartsWith(new byte[]{255,216,255})?"jpg":bytes.AsSpan().StartsWith(new byte[]{137,80,78,71,13,10,26,10})?"png":null;
            if(mime==null || bytes.Length>6000000)return BadRequest("Use a PDF, JPEG or PNG up to 6 MB.");
        }
        if(e.Kind is "QC" or "Interval" && !e.Values.Any(x=>!string.IsNullOrWhiteSpace(x.Value)))return BadRequest("Enter readings or QC results.");
        if(e.Kind=="Interval" && !e.TemplateId.HasValue)return BadRequest("Select an active template.");
        if(e.TemplateId.HasValue){
            using var lookup=portal.CreateConnection();
            var tpl=lookup.QuerySingleOrDefault<(string Code,int Version,string Kind,string Fields)>(
                "SELECT Code,Version,Kind,Fields FROM PpcB135Template WHERE Id=@TemplateId AND CompanyCode=@company AND Status='Active'",new {e.TemplateId,company=Company});
            if(tpl.Code==null || e.Kind is not ("Interval" or "QC") || (e.Kind=="QC")!=(tpl.Kind=="QC"))
                return BadRequest("Template unavailable. Reopen the card.");
            var fields=JsonSerializer.Deserialize<List<Batch135PlantController.TemplateField>>(tpl.Fields,new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
            if(e.Values.Keys.Any(k=>!fields.Any(f=>f.Key==k)))return BadRequest("Unknown log field.");
            var snapshot=new Dictionary<string,string>();
            foreach(var field in fields){
                if(!e.Values.TryGetValue(field.Key,out var value)||string.IsNullOrWhiteSpace(value)){
                    if(field.Required)return BadRequest($"Enter {field.Label}.");
                    continue;
                }
                if(field.Type=="number" && !decimal.TryParse(value,System.Globalization.NumberStyles.Float,System.Globalization.CultureInfo.InvariantCulture,out _)
                  || field.Type=="time" && !TimeOnly.TryParseExact(value,"HH:mm",out _)
                  || field.Type=="check" && value is not ("Yes" or "No"))return BadRequest($"Check {field.Label}.");
                var label=field.Label+(string.IsNullOrWhiteSpace(field.Unit)?"":" ("+field.Unit+")");
                if(!snapshot.TryAdd(label,value))snapshot[label+" ["+field.Key+"]"]=value;
            }
            e=e with { Category=tpl.Code+" v"+tpl.Version,Values=snapshot };
        }
        string detail=JsonSerializer.Serialize(e,new JsonSerializerOptions(JsonSerializerDefaults.Web));
        if(detail.Length>24000)return BadRequest("Entry is too long.");
        using var db=portal.CreateConnection();db.Open();
        using var tx=db.BeginTransaction();
        var args=new {company=Company,order,e.Card,e.At,e.Kind,e.Key,actor=Me,detail,bytes,mime};
        if(db.ExecuteScalar<int>(@"SELECT COUNT(*) FROM PpcWorkOrders w WITH(UPDLOCK,HOLDLOCK) JOIN PpcJobCards c ON c.WorkOrderId=w.Id
          WHERE w.CompanyCode=@company AND c.CompanyCode=@company AND w.Id=@order AND c.Id=@Card AND w.BomCode='TEST-AITS-135'
          AND w.Status='Draft' AND c.Status='Draft'",args,tx)!=1)return NotFound();
        var previous=db.QuerySingleOrDefault<(string Actor,string Detail,byte[]? Evidence)>(
            "SELECT l.Actor,l.Detail,l.Evidence"+Scope+" AND l.RequestId=@Key",args,tx);
        if(previous.Detail!=null){
            var original=JsonSerializer.Deserialize<Entry>(previous.Detail,new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
            var replay=JsonSerializer.Serialize(e with{Version=original.Version},new JsonSerializerOptions(JsonSerializerDefaults.Web));
            if(previous.Actor!=Me || previous.Detail!=replay || !(previous.Evidence??Array.Empty<byte>()).SequenceEqual(bytes??Array.Empty<byte>()))
                return Conflict("This save already recorded different data. Check batch history before starting a new entry.");
            return Ok();
        }
        if(db.ExecuteScalar<int>("SELECT ISNULL(MAX(l.Id),0)"+Scope,args,tx)!=e.Version)return Conflict("Log changed. Refresh and check existing entries.");
        if(e.Kind is "Receipt" or "Withdrawal"){
            var last=db.ExecuteScalar<DateTimeOffset?>("SELECT MAX(l.EventTime)"+Scope+" AND l.Kind IN ('Receipt','Withdrawal')",args,tx);
            if(last>e.At)return BadRequest("Enter tank movements in chronological order.");
            var stock=db.ExecuteScalar<decimal>("SELECT ISNULL(SUM(CASE WHEN l.Kind='Receipt' THEN 1 ELSE -1 END * CAST(JSON_VALUE(l.Detail,'$.qty') AS decimal(19,6))),0)"+Scope+" AND l.Kind IN ('Receipt','Withdrawal')",args,tx);
            if(decimal.Round(e.Qty,6)!=e.Qty || (e.Kind=="Withdrawal" && e.Qty>stock))return BadRequest("Check tank balance and mass precision.");
        }
        db.Execute(@"INSERT PpcBatch135Log(CompanyCode,WorkOrderId,JobCardId,RequestId,EventTime,Actor,Kind,Detail,FileType,Evidence)
              VALUES(@company,@order,@Card,@Key,@At,@actor,@Kind,@detail,@mime,@bytes)",args,tx);
        tx.Commit(); return Ok();
    }
}

