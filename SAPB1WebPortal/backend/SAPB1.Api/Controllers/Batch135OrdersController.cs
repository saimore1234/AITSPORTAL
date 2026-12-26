using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.Interfaces;
using System.Data;

namespace SAPB1.Api.Controllers;

[Route("api/ppc/b135/demo-orders")]
public sealed class Batch135OrdersController(IPortalConnectionFactory portal) : PpcMasterControllerBase
{
    public record RequestData(decimal Quantity,Guid Key);
    public record Created(int OrderId);
    const string Code="TEST-AITS-135";
    const string BomSql=@"SELECT Id,Quantity FROM dbo.PpcBoms
        WHERE CompanyCode=@company AND BomCode=@code AND ItemCode=@code
        AND VersionNo=1 AND Status='Draft' AND Uom='KG' AND CreatedBy=@code";
    static bool Valid(decimal qty)=>qty>=0.001m && qty<=100000m && decimal.Round(qty,3)==qty;
    bool Demo(IDbConnection db)=>Company=="AOPL" && db.Database.Equals("SapB1Portal_ServiceDemo",StringComparison.OrdinalIgnoreCase);

    [HttpGet("preview")]
    public IActionResult Preview([FromQuery]decimal quantity)
    {
        if(!Valid(quantity))return BadRequest("Enter 0.001 to 100000 kg with up to three decimal places.");
        using var db=portal.CreateConnection();db.Open();
        if(!Demo(db))return NotFound();
        var bom=db.QuerySingleOrDefault<(int Id,decimal Quantity)>(BomSql,new {company=Company,code=Code});
        if(bom.Id==0)return NotFound("Demo BOM unavailable.");
        var lines=db.Query<(string Code,string Label,decimal Qty,string Unit)>(
            "SELECT ItemCode,ItemName,Quantity,Uom FROM PpcBomItems WHERE BomId=@id ORDER BY LineNumber",new {bom.Id});
        var steps=db.Query<string>("SELECT OperationName FROM PpcBomOperations WHERE BomId=@id ORDER BY Sequence",new {bom.Id});
        return Ok(new {quantity,steps,materials=lines.Select(l=>new {l.Code,l.Label,l.Unit,qty=decimal.Round(l.Qty*quantity/bom.Quantity,6,MidpointRounding.AwayFromZero)})});
    }

    [HttpPost,RequirePermission("PPC.Create")]
    public IActionResult Create([FromBody] RequestData input)
    {
        if(!Valid(input.Quantity)||input.Key==Guid.Empty)return BadRequest("Check quantity and request ID.");
        using var db=portal.CreateConnection();db.Open();
        if(!Demo(db))return NotFound();
        using var tx=db.BeginTransaction(IsolationLevel.Serializable);
        var company=Company;
        var key="B135-"+input.Key.ToString("N");
        var args=new {company,code=Code,key,actor=Me,qty=input.Quantity};
        var existing=db.QuerySingleOrDefault<(int Id,string Bom,decimal Qty,string Owner)>(
            "SELECT Id,BomCode,Quantity,CreatedBy FROM PpcWorkOrders WITH(UPDLOCK,HOLDLOCK) WHERE CompanyCode=@company AND RequestKey=@key",args,tx);
        if(existing.Id!=0)return existing.Bom==Code&&existing.Qty==input.Quantity&&existing.Owner==Me?Ok(new Created(existing.Id)):Conflict("Request already used.");
        var bom=db.QuerySingleOrDefault<(int Id,decimal Quantity)>(BomSql,args,tx);
        if(bom.Id==0)return NotFound("Demo BOM unavailable.");
        var id=db.ExecuteScalar<int>(@"INSERT PpcWorkOrders(CompanyCode,ItemCode,ItemName,Warehouse,Quantity,ExecutionMode,BomCode,BomSource,BomRef,BomVersion,Status,Remarks,CreatedBy,CreatedAt,UpdatedBy,UpdatedAt,RequestKey)
        OUTPUT INSERTED.Id VALUES(@company,@code,'TEST Strawberry Aldehyde #135','TEST135',@qty,'JobCard',@code,'Portal',@code,1,'Draft','Portal demo only. No release or stock posting.',@actor,SYSUTCDATETIME(),@actor,SYSUTCDATETIME(),@key)",args,tx);
        var a=new {id,bom=bom.Id,qty=input.Quantity,company,actor=Me};
        var materials=db.Query<(string Code,string Label,string Unit,decimal Qty,int Seq)>("SELECT ItemCode,ItemName,Uom,Quantity,OperationSeq FROM PpcBomItems WHERE BomId=@bom ORDER BY LineNumber",a,tx).ToList();
        if(materials.Count!=5 || materials.Any(m=>!m.Code.StartsWith("TEST135-")||m.Qty<=0))return Conflict("Reference materials changed. Review the demo BOM.");
        foreach(var m in materials)
            db.Execute(@"INSERT PpcWorkOrderMaterials(WorkOrderId,ItemCode,ItemName,Uom,Warehouse,PerUnit,RequiredQty,ScrapPercent,Rate,OperationSeq)
              VALUES(@id,@Code,@Label,@Unit,'TEST135',@unitQty,@required,0,0,@Seq)",new {id,m.Code,m.Label,m.Unit,unitQty=m.Qty/bom.Quantity,required=m.Qty*input.Quantity/bom.Quantity,m.Seq},tx);
        var count=db.Execute(@"INSERT PpcWorkOrderOperations(WorkOrderId,Sequence,OperationId,OperationCode,OperationName,WorkstationId,WorkstationName,SetupMinutes,RunMinutes,Mandatory,QualityCheck)
          SELECT @id,b.Sequence,b.OperationId,b.OperationCode,b.OperationName,b.WorkstationId,b.WorkstationName,b.SetupMinutes,b.RunMinutes,b.Mandatory,b.QualityCheck
          FROM PpcBomOperations b JOIN PpcOperations o ON o.Id=b.OperationId AND o.CompanyCode=@company
          JOIN PpcWorkstations w ON w.Id=b.WorkstationId AND w.CompanyCode=@company
          WHERE b.BomId=@bom AND o.Code LIKE 'T135-%' AND w.Code=o.Code",a,tx);
        if(count!=12)return Conflict("Review demo routing before creating cards.");
        db.Execute(@"INSERT PpcJobCards(CompanyCode,WorkOrderId,OperationRowId,Quantity,WorkstationId,Status,CreatedBy,CreatedAt,UpdatedBy,UpdatedAt)
          SELECT @company,@id,Id,@qty,WorkstationId,'Draft',@actor,SYSUTCDATETIME(),@actor,SYSUTCDATETIME() FROM PpcWorkOrderOperations WHERE WorkOrderId=@id",a,tx);
        tx.Commit();
        return Ok(new Created(id));
    }
}
