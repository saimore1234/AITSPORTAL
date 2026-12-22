using System.Data;
using System.Globalization;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Controllers;

[ApiController, Authorize, RequirePermission("ProjectRecords.View"), Route("api/classic-projects")]
public sealed class ProjectController(IPortalConnectionFactory portal, ICompanyContext context) : ControllerBase
{
    public record Form(string States, string Fields);
    // A trailing ! marks a required field. Links store immutable company-local IDs.
    private static readonly Dictionary<string, Form> Forms = new()
    {
        ["project"] = new("Open|On hold|Completed|Cancelled", "customer manager type template start! due! budget"),
        ["task"] = new("Open|In progress|Blocked|Completed|Cancelled", "project! assignee priority start due! completed"),
        ["template"] = new("", "tasks!"),
        ["type"] = new("", "description"),
        ["update"] = new("", "project! date! author! progress! details!"),
        ["time"] = new("Draft|Submitted|Billed", "project! task date! employee! hours! rate! cost! billing! billable!"),
        ["activity"] = new("", "description"),
        ["rate"] = new("", "activity! employee cost! billing!"),
        ["stock"] = new("Issue|Return", "project! date! item! warehouse! quantity! unit! price! reference"),
        ["settings"] = new("", "currency! priority! manager billable!"),
    };
    private string Company => !string.IsNullOrWhiteSpace(context.CompanyCode)
        ? context.CompanyCode : throw new UnauthorizedAccessException();
    public record Input(string Kind, int Revision, Dictionary<string,string> Fields);
    private const string ReadSql = """
        SELECT Id, Kind, Payload, Revision, CreatedAt, ModifiedAt, ModifiedBy
        FROM dbo.ProjectRecords WHERE Company=@Company AND Archived=0 ORDER BY Id DESC
        """;

    [HttpGet, ResponseCache(NoStore=true)]
    public async Task<IActionResult> List()
    {
        using var db = portal.CreateConnection();
        var rows = await db.QueryAsync(ReadSql, new { Company });
        return Ok(new { forms = Forms, rows = rows.Select(r => new {
            id=(int)r.Id, kind=(string)r.Kind, revision=(int)r.Revision,
            createdAt=DateTime.SpecifyKind((DateTime)r.CreatedAt, DateTimeKind.Utc),
            modifiedAt=DateTime.SpecifyKind((DateTime)r.ModifiedAt, DateTimeKind.Utc),
            modifiedBy=(string)r.ModifiedBy,
            fields=JsonSerializer.Deserialize<Dictionary<string,string>>((string)r.Payload)
        }) });
    }

    [HttpPost, RequirePermission("ProjectRecords.Create")]
    public Task<IActionResult> Create(Input input) => Save(0,input);

    [HttpPut("{id:int:min(1)}"), RequirePermission("ProjectRecords.Edit")]
    public Task<IActionResult> Update(int id, Input input) => Save(id,input);

    private static bool Linked(Dictionary<string,string> fields, int id) =>
        fields.Any(p => Forms.ContainsKey(p.Key) && p.Value == id.ToString());

    private async Task<IActionResult> Save(int id, Input input)
    {
        if (!Forms.TryGetValue(input.Kind, out var form)) return BadRequest("Unknown record type.");
        var keys = form.Fields.Split(' ');
        var f = input.Fields.ToDictionary(p => p.Key, p => p.Value?.Trim() ?? "");
        string Get(string k) => f.GetValueOrDefault(k, "");
        if (Get("name").Length is < 1 or > 180 || keys.Any(k => k.EndsWith('!') && Get(k.TrimEnd('!')) == ""))
            return BadRequest("Complete the required fields.");
        if (!form.States.Split('|').Contains(Get("status"))) return BadRequest("Invalid status.");
        if (f.Any(p => p.Value.Length > 8000 || (p.Key is not ("name" or "status" or "notes") &&
            !keys.Contains(p.Key) && !keys.Contains(p.Key+"!")))) return BadRequest("Invalid field or length.");
        foreach (var k in new[]{"budget","hours","progress","quantity","price","billing","cost"})
            if (Get(k)!="" && (!decimal.TryParse(Get(k), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var n)
                || n<0 || n>999999999 || decimal.Round(n,2)!=n || k=="progress" && n>100
                || k=="hours" && (n==0 || n>24) || k=="quantity" && n==0))
                return BadRequest("Invalid number for " + k);
        foreach (var k in new[]{"start","due","date","completed"})
            if (Get(k)!="" && !DateOnly.TryParseExact(Get(k),"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out _))
                return BadRequest("Invalid date.");
        if (string.CompareOrdinal(Get("start"),Get("due"))>0 ||
            Get("completed")!="" && string.CompareOrdinal(Get("start"),Get("completed"))>0)
            return BadRequest("Check the start, due and completion dates.");
        if (input.Kind=="task" && (Get("status")=="Completed") != (Get("completed")!=""))
            return BadRequest("Provide a completion date only for completed tasks.");
        if (Get("currency")!="" && !new[]{"INR","USD","EUR","GBP","AED"}.Contains(Get("currency")) ||
            Get("priority")!="" && !new[]{"Low","Medium","High","Urgent"}.Contains(Get("priority")) ||
            Get("billable")!="" && Get("billable") is not ("Yes" or "No"))
            return BadRequest("Invalid project option.");
        var tasks = Get("tasks").Split('\n',StringSplitOptions.RemoveEmptyEntries|StringSplitOptions.TrimEntries);
        if(tasks.Length>100 || tasks.Any(t=>t.Length>180))return BadRequest("Use up to 100 tasks of 180 characters each.");
        using var db = portal.CreateConnection();
        if (db.State!=ConnectionState.Open) db.Open();
        using var tx = db.BeginTransaction(IsolationLevel.Serializable);
        var company = Company;
        var rows = await db.QueryAsync(ReadSql,new {Company=company},tx);
        var existing = rows.Select(r => new {Id=(int)r.Id,Kind=(string)r.Kind,
            Fields=JsonSerializer.Deserialize<Dictionary<string,string>>((string)r.Payload)!}).ToList();
        foreach (var p in f.Where(p=>p.Value!="" && Forms.ContainsKey(p.Key)))
            if (!existing.Any(r=>r.Kind==p.Key && r.Id.ToString()==p.Value))
                return BadRequest("Linked record no longer available. Refresh and try again.");
        var peers = existing.Where(r=>r.Kind==input.Kind && r.Id!=id);
        if (input.Kind is "settings" && peers.Any() ||
            input.Kind is "template" or "activity" or "type" && peers.Any(r=>string.Equals(r.Fields["name"],Get("name"),StringComparison.OrdinalIgnoreCase)))
            return Conflict("This entry already exists.");
        if (input.Kind=="time" && Get("task")!="" && !existing.Any(r=>r.Id.ToString()==Get("task") && r.Fields["project"]==Get("project")) ||
            input.Kind=="task" && existing.Any(r=>r.Kind=="time" && r.Fields.GetValueOrDefault("task")==id.ToString() && r.Fields["project"]!=Get("project")))
            return Conflict("Timesheets must match the task project.");
        if(input.Kind=="project" && id!=0 && existing.FirstOrDefault(r=>r.Id==id)?.Fields.GetValueOrDefault("template","")!=Get("template"))
            return Conflict("Templates apply only when creating a project.");
        if(input.Kind=="time" && Get("status")=="Billed" && Get("billable")!="Yes")
            return BadRequest("Non-billable time cannot be billed.");
        var args = new {Company=company, input.Kind, input.Revision, Payload=JsonSerializer.Serialize(f), id, context.Username};
        if (id==0)
        {
            id = await db.ExecuteScalarAsync<int>("INSERT dbo.ProjectRecords(Company,Kind,Payload,ModifiedBy) OUTPUT inserted.Id VALUES(@Company,@Kind,@Payload,@Username)",args,tx);
            if(input.Kind=="project" && Get("template")!="")
            {
                var template=existing.Single(r=>r.Id.ToString()==Get("template"));
                foreach (var task in template.Fields["tasks"].Split('\n',StringSplitOptions.RemoveEmptyEntries|StringSplitOptions.TrimEntries))
                {
                    var payload=JsonSerializer.Serialize(new { name=task, project=id.ToString(),status="Open",start=Get("start"),due=Get("due") });
                    await db.ExecuteAsync("INSERT dbo.ProjectRecords(Company,Kind,Payload,ModifiedBy) VALUES(@Company,'task',@payload,@Username)",
                        new {Company=company,payload,context.Username},tx);
                }
            }
        }
        else if (await db.ExecuteAsync("""
            UPDATE dbo.ProjectRecords SET Payload=@Payload, ModifiedBy=@Username, ModifiedAt=SYSUTCDATETIME(), Revision=Revision+1
            WHERE Company=@Company AND Id=@id AND Kind=@Kind AND Revision=@Revision AND Archived=0
            """,args,tx)!=1) return Conflict("Record changed. Refresh before editing.");
        tx.Commit();
        return Ok(new { id });
    }

    [HttpDelete("{id:int:min(1)}"),RequirePermission("ProjectRecords.Delete")]
    public async Task<IActionResult> Archive(int id,[FromQuery] int revision)
    {
        using var db=portal.CreateConnection();
        if(db.State!=ConnectionState.Open) db.Open();
        using var tx=db.BeginTransaction(IsolationLevel.Serializable);
        var rows=await db.QueryAsync<string>("SELECT Payload FROM dbo.ProjectRecords WHERE Company=@Company AND Archived=0",new {Company},tx);
        if(rows.Any(s=>Linked(JsonSerializer.Deserialize<Dictionary<string,string>>(s)!,id)))
            return Conflict("Remove links to this record before archiving.");
        if(await db.ExecuteAsync("""
            UPDATE dbo.ProjectRecords SET Archived=1, Revision=Revision+1, ModifiedBy=@Username, ModifiedAt=SYSUTCDATETIME()
            WHERE Company=@Company AND Id=@id AND Revision=@revision AND Archived=0
            """,new {Company,id,revision,context.Username},tx)!=1) return Conflict("Refresh before archiving.");
        tx.Commit();
        return NoContent();
    }
}
