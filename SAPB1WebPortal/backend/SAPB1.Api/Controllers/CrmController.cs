using System.Data;
using System.Globalization;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Controllers;

[ApiController, Authorize, RequirePermission("CRM.View"), Route("api/crm")]
public sealed partial class CrmController(IPortalConnectionFactory portal, ICompanyContext context,
    ICompanyConnectionFactory sap) : ControllerBase
{
    public record Form(string States, string Fields);
    // A trailing ! marks a required field. Links store immutable company-local IDs.
    private static readonly Dictionary<string, Form> Forms = new()
    {
        ["lead"] = new("Open|Contacted|Qualified|Lost", "organization email phone owner territory source campaign value followUp"),
        ["opportunity"] = new("Open|Proposal|Negotiation|Won|Lost", "lead prospect customer owner stage territory campaign value probability closeDate response followUp"),
        ["customer"] = new("Active|Inactive", "code email phone territory group owner opportunity lastContact address"),
        ["contract"] = new("Draft|Active|Expired|Cancelled", "customer! start! end! value owner terms"),
        ["appointment"] = new("Scheduled|Completed|Cancelled", "lead opportunity customer contact startTime! endTime location owner"),
        ["newsletter"] = new("Draft|Ready|Published", "emailGroup campaign date body!"),
        ["communication"] = new("Planned|Logged", "channel direction lead opportunity prospect customer contact date! followUp owner body!"),
        ["territory"] = new("", "region"),
        ["group"] = new("", "description"),
        ["contact"] = new("", "customer prospect lead email phone designation"),
        ["prospect"] = new("New|Engaged|Converted|Lost", "organization contact email phone territory owner followUp"),
        ["owner"] = new("Active|Inactive", "email phone territory"),
        ["stage"] = new("", "probability"),
        ["source"] = new("", "description"),
        ["campaign"] = new("Planned|Active|Completed|Cancelled", "start end owner budget"),
        ["emailCampaign"] = new("Draft|Scheduled|Completed|Cancelled", "campaign emailGroup! newsletter start end body"),
        ["sms"] = new("Draft|Prepared|Cancelled", "customer phone! date body!"),
        ["smsLog"] = new("Sent|Delivered|Failed", "sms! phone! date! reference"),
        ["emailGroup"] = new("", "members!"),
        ["crmSettings"] = new("", "currency! inactiveDays! defaultOwner"),
        ["smsSettings"] = new("", "provider sender prefix"),
        ["schedule"] = new("Scheduled|Completed|Cancelled", "customer! equipment! serial date! frequency owner"),
        ["visit"] = new("Planned|Completed|Cancelled", "schedule customer! equipment date! owner outcome followUp"),
        ["warranty"] = new("Open|Approved|Rejected|Resolved", "customer! equipment! serial! date! owner value outcome"),
    };
    private string Company => !string.IsNullOrWhiteSpace(context.CompanyCode)
        ? context.CompanyCode : throw new UnauthorizedAccessException();
    public record Input(string Kind, int Revision, Dictionary<string,string> Fields,string? Destination=null,string? RemotePayload=null);
    private const string ReadSql = """
        SELECT Id, Kind, Payload, Revision, CreatedAt, ModifiedAt, ModifiedBy, (SELECT RemoteName FROM dbo.CrmPush p JOIN dbo.PortalErpNext e ON e.Company=@Company AND e.Enabled=1 WHERE p.RecordId=CrmRecords.Id AND p.Destination=CONCAT(e.Origin,' / ',e.ExternalCompany)) ErpName
        FROM dbo.CrmRecords WHERE Company=@Company AND Archived=0 ORDER BY Id DESC
        """;

    [HttpGet, ResponseCache(NoStore=true)]
    public async Task<IActionResult> List()
    {
        using var db = portal.CreateConnection();
        var rows = await db.QueryAsync(ReadSql, new { Company });
        return Ok(new { forms = Forms, rows = rows.Select(r => new {
            erpName=(string?)r.ErpName,id=(int)r.Id, kind=(string)r.Kind, revision=(int)r.Revision,
            createdAt=DateTime.SpecifyKind((DateTime)r.CreatedAt, DateTimeKind.Utc),
            modifiedAt=DateTime.SpecifyKind((DateTime)r.ModifiedAt, DateTimeKind.Utc),
            modifiedBy=(string)r.ModifiedBy,
            fields=JsonSerializer.Deserialize<Dictionary<string,string>>((string)r.Payload)
        }) });
    }

    [HttpGet("customers"), RequirePermission("Customers.View")]
    public async Task<IActionResult> Customers([FromQuery] string search = "")
    {
        using var db = sap.CreateConnection();
        return Ok(await db.QueryAsync("""
            SELECT TOP 50 CardCode AS code, CardName AS name FROM OCRD
            WHERE CardType='C' AND (CardName LIKE @q OR CardCode LIKE @q) ORDER BY CardName
            """, new { q = "%" + search + "%" }));
    }

    [HttpPost, RequirePermission("CRM.Create")]
    public Task<IActionResult> Create(Input input) => Save(0,input);

    [HttpPut("{id:int:min(1)}"), RequirePermission("CRM.Edit")]
    public Task<IActionResult> Update(int id, Input input) => Save(id,input);

    private static string Target(string key) => key switch
    {
        "defaultOwner" => "owner", "emailGroup" => "emailGroup", _ => key
    };
    private static bool Linked(Dictionary<string,string> fields, int id) =>
        fields.Any(p => Forms.ContainsKey(Target(p.Key)) && p.Value == id.ToString());

    private async Task<IActionResult> Save(int id, Input input)
    {
        if (!Forms.TryGetValue(input.Kind, out var form)) return BadRequest("Unknown record type.");
        var keys = form.Fields.Split(' ');
        var f = input.Fields.ToDictionary(p => p.Key, p => p.Value?.Trim() ?? "");
        string Get(string k) => f.GetValueOrDefault(k, "");
        if (Get("name").Length is < 1 or > 180 || keys.Any(k => k.EndsWith('!') && Get(k.TrimEnd('!')) == ""))
            return BadRequest("Complete the required fields.");
        if (!form.States.Split('|').Contains(Get("status"))) return BadRequest("Invalid status.");
        if (f.Any(p => p.Value.Length > (p.Key=="erpFields"?200000:8000) || (p.Key is not ("name" or "status" or "notes" or "assignee" or "tags" or "erpFields") &&
            !keys.Contains(p.Key) && !keys.Contains(p.Key+"!")))) return BadRequest("Invalid field or length.");
        foreach (var k in new[]{"value","budget","probability","inactiveDays"})
            if (Get(k) != "" && (!decimal.TryParse(Get(k), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount)
                || amount < 0 || amount > 99999999999999 || k=="probability" && amount>100 ||
                k=="inactiveDays" && (amount<1 || amount>36500 || amount!=decimal.Truncate(amount))))
                return BadRequest("Invalid number for " + k);
        foreach (var k in new[]{"date","start","end","followUp","lastContact","closeDate","response","startTime","endTime"})
            if (Get(k)!="" && !DateTime.TryParseExact(Get(k), k is "startTime" or "endTime" or "response" ? "yyyy-MM-dd'T'HH:mm" : "yyyy-MM-dd",
                CultureInfo.InvariantCulture, DateTimeStyles.None, out _)) return BadRequest("Invalid date.");
        if (Get("end")!="" && string.CompareOrdinal(Get("start"),Get("end"))>0 ||
            Get("endTime")!="" && string.CompareOrdinal(Get("startTime"),Get("endTime"))>0)
            return BadRequest("End must follow start.");
        if (input.Kind=="crmSettings" && !new[]{"INR","USD","EUR","GBP","AED"}.Contains(Get("currency")))
            return BadRequest("Invalid currency.");

        using var db = portal.CreateConnection();
        if (db.State!=ConnectionState.Open) db.Open();
        using var tx = db.BeginTransaction(IsolationLevel.Serializable);
        var company = Company;
        var rows = await db.QueryAsync(ReadSql,new {Company=company},tx);
        var existing = rows.Select(r => new {Id=(int)r.Id,Kind=(string)r.Kind,
            Fields=JsonSerializer.Deserialize<Dictionary<string,string>>((string)r.Payload)!}).ToList();
        foreach (var p in f.Where(p=>p.Value!="" && Forms.ContainsKey(Target(p.Key))))
            if (!existing.Any(r=>r.Kind==Target(p.Key) && r.Id.ToString()==p.Value))
                return BadRequest("Linked record no longer available. Refresh and try again.");
        var peers = existing.Where(r=>r.Kind==input.Kind && r.Id!=id);
        if (input.Kind.EndsWith("Settings") && peers.Any() ||
            input.Kind is "owner" or "territory" or "stage" or "source" or "group" && peers.Any(r=>string.Equals(r.Fields["name"],Get("name"),StringComparison.OrdinalIgnoreCase)) ||
            input.Kind=="customer" && Get("code")!="" && peers.Any(r=>string.Equals(r.Fields.GetValueOrDefault("code"),Get("code"),StringComparison.OrdinalIgnoreCase)))
            return Conflict("This entry already exists.");
        var args = new {Company=company, input.Kind, input.Revision, Payload=JsonSerializer.Serialize(f), id, context.Username};
        if (id==0)
            id = await db.ExecuteScalarAsync<int>("INSERT dbo.CrmRecords(Company,Kind,Payload,ModifiedBy) OUTPUT inserted.Id VALUES(@Company,@Kind,@Payload,@Username)",args,tx);
        else if (await db.ExecuteAsync("""
            UPDATE dbo.CrmRecords SET Payload=@Payload, ModifiedBy=@Username, ModifiedAt=SYSUTCDATETIME(), Revision=Revision+1
            WHERE Company=@Company AND Id=@id AND Kind=@Kind AND Revision=@Revision AND Archived=0
            """,args,tx)!=1) return Conflict("Record changed. Refresh before editing.");
        tx.Commit();
        db.Close();string? sync=null;
        if(!string.IsNullOrWhiteSpace(input.Destination)){
            try{sync=await Push(id,input.Kind,input.Revision+1,input.RemotePayload??"{}",input.Destination);}
            catch{sync="Portal saved. Check ERPNext delivery status before retrying.";}
        }
        return Ok(new {id,sync});
    }

    [HttpDelete("{id:int:min(1)}"),RequirePermission("CRM.Delete")]
    public async Task<IActionResult> Archive(int id,[FromQuery] int revision)
    {
        using var db=portal.CreateConnection();
        if(db.State!=ConnectionState.Open) db.Open();
        using var tx=db.BeginTransaction(IsolationLevel.Serializable);
        var rows=await db.QueryAsync<string>("SELECT Payload FROM dbo.CrmRecords WHERE Company=@Company AND Archived=0",new {Company},tx);
        if(rows.Any(s=>Linked(JsonSerializer.Deserialize<Dictionary<string,string>>(s)!,id)))
            return Conflict("Remove links to this record before archiving.");
        if(await db.ExecuteAsync("""
            UPDATE dbo.CrmRecords SET Archived=1, Revision=Revision+1, ModifiedBy=@Username, ModifiedAt=SYSUTCDATETIME()
            WHERE Company=@Company AND Id=@id AND Revision=@revision AND Archived=0
            """,new {Company,id,revision,context.Username},tx)!=1) return Conflict("Refresh before archiving.");
        tx.Commit();
        return NoContent();
    }
}
