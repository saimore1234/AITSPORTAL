using Dapper;
using Microsoft.AspNetCore.Mvc;

namespace SAPB1.Api.Controllers;

public sealed partial class FieldServiceController
{
    public record ServiceLineInput(int ItemId,decimal Quantity,string RequestKey);

    [HttpGet("{id:int}/service-lines")]
    public async Task<IActionResult> ServiceLines(int id)
    {
        var rights=await RightsAsync();
        using var db=delivery.Connect();
        var v=db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id",new{Company,id});
        if(v==null||!CanWorkTicket(v,rights.All))return NotFound();
        return OkData(db.Query(@"SELECT l.Id id,l.ItemId itemId,i.ItemCode itemCode,i.Name name,i.Uom uom,l.Quantity quantity,l.CreatedBy technician
            FROM dbo.SvcVisitServices l JOIN dbo.SvcItems i ON i.Company=l.Company AND i.Id=l.ItemId
            WHERE l.Company=@Company AND l.VisitId=@id ORDER BY l.Id",new{Company,id}));
    }

    [HttpPost("{id:int}/service-lines")]
    public async Task<IActionResult> AddServiceLine(int id,ServiceLineInput input)
    {
        var rights=await RightsAsync();
        if(!rights.Edit&&!rights.All)return Forbid();
        return await Write((db,tx)=>{
            var v=db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id",new{Company,id},tx);
            if(v==null||!CanWorkTicket(v,rights.All))return NotFound();
            var key=Key(input.RequestKey);
            var old=db.QuerySingleOrDefault("SELECT Id,VisitId FROM dbo.SvcVisitServices WHERE Company=@Company AND RequestKey=@key",new{Company,key},tx);
            if(old!=null){
                Check((int)old.VisitId==id,"Request key belongs to another visit.");
                return OkData(new{id=(long)old.Id});
            }
            Check(v.State=="In progress","Check in before recording services.");
            var qty=Qty(input.Quantity);
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcItems WHERE Company=@Company AND Id=@item AND Active=1 AND IsNonStockService=1 AND IsSparePart=0",
                new{Company,item=input.ItemId},tx)==1,"Choose an active non-stock service item.");
            var line=db.QuerySingle<long>(@"INSERT dbo.SvcVisitServices(Company,VisitId,ItemId,Quantity,RequestKey,CreatedBy)
                OUTPUT inserted.Id VALUES(@Company,@id,@item,@qty,@key,@Me)",new{Company,id,item=input.ItemId,qty,key,Me},tx);
            db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Service recorded',@Me,@note)",
                new{Company,id,Me,note=$"Item {input.ItemId} × {qty}"},tx);
            return OkData(new{id=line});
        });
    }
}
