using Dapper;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using SAPB1.Api.Auth;
using SAPB1.Api.Interfaces;
namespace SAPB1.Api.Controllers;

[ApiController,Authorize,Route("api/portal-documents"),ResponseCache(NoStore=true)]
public sealed class PortalDocumentsController(IPortalConnectionFactory portal,ICompanyContext context):ControllerBase
{
    private string Company => !string.IsNullOrWhiteSpace(context.CompanyCode) ? context.CompanyCode : throw new UnauthorizedAccessException();
    public record Input(string Kind,string RequestKey,JsonElement Document);

    [HttpPost("sales"),RequirePermission("Sales.Create")]
    public Task<IActionResult> Sales(Input input)=>Save("sales",input);
    [HttpPost("purchase"),RequirePermission("Purchase.Create")]
    public Task<IActionResult> Purchase(Input input)=>Save("purchase",input);
    [HttpGet("sales"),RequirePermission("Sales.View")]
    public Task<IActionResult> SalesList()=>List("sales");
    [HttpGet("purchase"),RequirePermission("Purchase.View")]
    public Task<IActionResult> PurchaseList()=>List("purchase");

    private async Task<IActionResult> List(string area)
    {
        using var db=portal.CreateConnection();
        return Ok(await db.QueryAsync("""
            SELECT Id id,CreatedBy createdBy,Kind kind,Payload payload,CreatedAt createdAt
            FROM dbo.PortalDocumentDrafts WHERE Company=@Company AND Area=@area AND (@admin=1 OR CreatedBy=@Username OR (CreatedBy='service-billing' AND Kind='invoices')) ORDER BY Id DESC
            """,new {Company,area,context.Username,admin=User.IsInRole(SAPB1.Api.Models.Roles.Admin)}));
    }
    private async Task<IActionResult> Save(string area,Input input)
    {
        if(input.Kind is not ("quotations" or "orders" or "invoices" or "credit-memos")
            && !(area=="sales" && input.Kind=="deliveries")
            && !(area=="purchase" && input.Kind is "requests" or "grpo")) return BadRequest("Unknown document.");
        var doc=input.Document;
        if(string.IsNullOrWhiteSpace(input.RequestKey)||input.RequestKey.Length>80||doc.ValueKind!=JsonValueKind.Object||
            !doc.TryGetProperty("lines",out var lines)||lines.ValueKind!=JsonValueKind.Array||lines.GetArrayLength() is <1 or >1000)
            return BadRequest("Invalid draft.");
        foreach(var line in lines.EnumerateArray())
            if(line.ValueKind!=JsonValueKind.Object||!line.TryGetProperty("itemCode",out var item)||item.ValueKind!=JsonValueKind.String||
               string.IsNullOrWhiteSpace(item.GetString())||!line.TryGetProperty("quantity",out var qty)||qty.ValueKind!=JsonValueKind.Number||
               !qty.TryGetDecimal(out var value)||value<=0)return BadRequest("Check item codes and quantities.");
        using var db=portal.CreateConnection();
        db.Open();
        using var tx=db.BeginTransaction();
        var args=new {Company,area,context.Username,input.Kind,input.RequestKey,Payload=doc.GetRawText()};
        var id=await db.ExecuteScalarAsync<int>("""
          DECLARE @id int;
          SELECT @id=Id FROM dbo.PortalDocumentDrafts WITH(UPDLOCK,HOLDLOCK)
          WHERE Company=@Company AND Area=@area AND CreatedBy=@Username AND RequestKey=@RequestKey;
          IF @id IS NULL
          BEGIN
            INSERT dbo.PortalDocumentDrafts(Company,Area,CreatedBy,Kind,RequestKey,Payload)
            VALUES(@Company,@area,@Username,@Kind,@RequestKey,@Payload);
            SET @id=SCOPE_IDENTITY();
          END
          ELSE IF EXISTS(SELECT 1 FROM dbo.PortalDocumentDrafts WHERE Id=@id AND (Kind<>@Kind OR CAST(Payload AS varbinary(max))<>CAST(@Payload AS varbinary(max))))
            SET @id=0;
          SELECT @id;
          """,args,tx);
        if(id==0)return Conflict("Draft already saved. Open a new form for another document.");
        tx.Commit();
        return Ok(new {docNum=id,docEntry=id,company=Company,status="Draft"});
    }
}
