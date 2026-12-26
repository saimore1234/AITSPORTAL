using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Ppc.Execution;
using System.Data;

namespace SAPB1.Api.Controllers;

[Route("api/ppc/b135/trace")]
public sealed class Batch135TraceController(IPortalConnectionFactory portal) : PpcMasterControllerBase
{
    public record PathLine(string Tank,int Receipt,int Withdrawal,string Lot,string? Destination,
        int? SourceOrder,int? ReceivingOrder,decimal Kg,DateTimeOffset At,string? ReceiptRef,string? WithdrawalRef);

    // Preserve the plant ledger's lot totals. If the same label arrived on several orders,
    // split only that lot's share across the remaining receipts, never across future receipts.
    public static List<PathLine> Paths(string tank,List<B135Ledger.Ev> events,out List<string> errors)
    {
        var ledger=B135Ledger.Replay(events);
        errors=ledger.Errors;
        var refs=events.ToDictionary(x=>x.Id,x=>x.TransferRef);
        var receipts=new Dictionary<string,List<(int Id,int? Order,decimal Mass)>>();
        var result=new List<PathLine>();
        foreach(var step in ledger.Steps)
        {
            if(step.Kind is "Receipt" or "Opening")
            {
                if(!receipts.TryGetValue(step.Lot!,out var lots)) receipts[step.Lot!]=lots=new();
                lots.Add((step.EventId,step.WorkOrderId,step.Kg));
                continue;
            }
            foreach(var part in step.From)
            {
                var lots=receipts[part.Lot];
                decimal total=lots.Sum(x=>x.Mass), cumulative=0, allocated=0;
                for(int i=0;i<lots.Count;i++)
                {
                    var r=lots[i];
                    cumulative+=r.Mass;
                    decimal next=i==lots.Count-1?part.Kg:decimal.Round(part.Kg*cumulative/total,3,MidpointRounding.AwayFromZero);
                    var mass=next-allocated;
                    allocated=next;
                    if(mass<=0)continue;
                    lots[i]=(r.Id,r.Order,r.Mass-mass);
                    result.Add(new(tank,r.Id,step.EventId,part.Lot,step.Destination,r.Order,step.WorkOrderId,
                        mass,step.At,refs[r.Id],refs[step.EventId]));
                }
                lots.RemoveAll(x=>x.Mass==0);
            }
        }
        return result;
    }

    [HttpGet("{order:int}")]
    public IActionResult Get(int order)
    {
        using var db=portal.CreateConnection();
        var a=new {order,c=Company};
        if(db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcWorkOrders WHERE CompanyCode=@c AND Id=@order AND BomCode='TEST-AITS-135'",a)==0)return NotFound();
        var events=db.Query(@"SELECT t.Code,e.Id,e.EventTime,e.Kind,e.MassKg,e.Lot,e.WorkOrderId,e.Destination,e.TransferRef
            FROM PpcB135TankEvent e JOIN PpcB135Tank t ON e.TankId=t.Id AND t.CompanyCode=e.CompanyCode
            WHERE e.CompanyCode=@c AND e.Status='Active' AND e.Kind IN ('Opening','Receipt','Withdrawal')
            AND e.MassBasis IN ('Measured','Calibrated','Allocated')
            AND (e.WorkOrderId IS NULL OR EXISTS(SELECT 1 FROM PpcWorkOrders w WHERE w.CompanyCode=@c AND w.Id=e.WorkOrderId))
            AND EXISTS(SELECT 1 FROM PpcB135TankEvent f WHERE f.CompanyCode=@c AND f.TankId=t.Id AND f.WorkOrderId=@order AND f.Status='Active')",a);
        var paths=new List<PathLine>(); var issues=new List<string>();
        var pending=new List<object>();
        foreach(var group in events.GroupBy(x=>(string)x.Code))
        {
            var rows=group.Select(x=>new B135Ledger.Ev((int)x.Id,(DateTimeOffset)x.EventTime,(string)x.Kind,(decimal?)x.MassKg,null,
                (string?)x.Lot,(int?)x.WorkOrderId,(string?)x.Destination,(string?)x.TransferRef,"Active")).ToList();
            var trace=Paths(group.Key,rows,out var errors);
            if(errors.Count>0){issues.AddRange(errors.Select(e=>group.Key+" · "+e));continue;}
            paths.AddRange(trace.Where(p=>p.SourceOrder==order||p.ReceivingOrder==order));
            var used=trace.GroupBy(p=>p.Receipt).ToDictionary(p=>p.Key,p=>p.Sum(x=>x.Kg));
            foreach(var row in rows.Where(x=>x.WorkOrderId==order&&x.Kind!="Withdrawal")){
                var left=row.Mass.GetValueOrDefault()-used.GetValueOrDefault(row.Id);
                if(left>0)pending.Add(new {tank=group.Key,row.Lot,receipt=row.Id,kg=left});
            }
        }
        var links=db.Query(@"SELECT b.Id id,b.WorkOrderId sourceOrder,b.LinkedWorkOrderId receivingOrder,b.Stage stage,b.Category category,b.MassKg kg
          FROM PpcB135Balance b JOIN PpcWorkOrders w ON w.Id=b.WorkOrderId AND w.CompanyCode=b.CompanyCode
          JOIN PpcWorkOrders dest ON dest.Id=b.LinkedWorkOrderId AND dest.CompanyCode=b.CompanyCode
          WHERE b.CompanyCode=@c AND b.Status='Active' AND b.Direction='Recycle' AND (b.WorkOrderId=@order OR b.LinkedWorkOrderId=@order)",a);
        var genealogy=db.Query(@"SELECT Id id,InputItem inputItem,InputBatch inputBatch,OutputItem outputItem,OutputBatch outputBatch,
          Quantity quantity,Uom uom,JobCardId card,ReceiptId receipt FROM PpcBatchGenealogy
          WHERE CompanyCode=@c AND WorkOrderId=@order AND Status='Active' AND EventType<>'Reversal' ORDER BY Id",a);
        var qc=db.Query(@"SELECT Id id,SampleName sample,Stage stage,Status status,SpecRevision revision
          FROM PpcB135QcRequest WHERE CompanyCode=@c AND WorkOrderId=@order ORDER BY Id",a);
        var consumption=db.Query(@"SELECT m.Id id,m.ItemCode item,m.ItemName label,m.BatchNo lot,m.Quantity qty,m.Uom unit,m.JobCardId card,
            m.FromWarehouse warehouse FROM PpcMaterialMovements m
            WHERE m.CompanyCode=@c AND m.WorkOrderId=@order AND m.Status='Posted' AND m.MovementType='Consumption' ORDER BY m.Id",a);
        var time=db.Query(@"SELECT j.Id card,o.OperationName operation,o.WorkstationName equipment,
          o.HourRate machineRate,w.LabourRatePerHour labourRate,w.OverheadRatePerHour overheadRate,
          MIN(t.StartedAt) firstStartUtc,MAX(t.EndedAt) lastStopUtc,
          CAST(SUM(CASE WHEN t.Kind='Work' THEN DATEDIFF_BIG(SECOND,t.StartedAt,t.EndedAt) END)/3600.0*NULLIF(o.HourRate,0) AS decimal(19,2)) machineCost,
          CAST(SUM(CASE WHEN t.Kind='Work' THEN DATEDIFF_BIG(SECOND,t.StartedAt,t.EndedAt) END)/3600.0*w.LabourRatePerHour AS decimal(19,2)) labourCost,
          CAST(SUM(CASE WHEN t.Kind='Work' THEN DATEDIFF_BIG(SECOND,t.StartedAt,t.EndedAt) END)/3600.0*w.OverheadRatePerHour AS decimal(19,2)) overheadCost,
          SUM(CASE WHEN t.Kind='Work' THEN DATEDIFF_BIG(SECOND,t.StartedAt,t.EndedAt) ELSE 0 END) workSeconds,
          SUM(CASE WHEN t.Kind='Downtime' THEN DATEDIFF_BIG(SECOND,t.StartedAt,t.EndedAt) ELSE 0 END) downSeconds,
          COUNT(t.Id) entries,COUNT(t.Id)-COUNT(t.EndedAt) running
          FROM PpcJobCards j JOIN PpcWorkOrderOperations o ON j.OperationRowId=o.Id AND o.WorkOrderId=j.WorkOrderId
          LEFT JOIN PpcWorkstations w ON w.Id=o.WorkstationId AND w.CompanyCode=j.CompanyCode
          LEFT JOIN PpcJobCardTimeLogs t ON t.JobCardId=j.Id AND t.CompanyCode=j.CompanyCode
          WHERE j.CompanyCode=@c AND j.WorkOrderId=@order AND j.Status<>'Cancelled'
          GROUP BY j.Id,o.OperationName,o.Sequence,o.WorkstationName,o.HourRate,w.LabourRatePerHour,w.OverheadRatePerHour ORDER BY o.Sequence,j.Id",a);
        return Ok(new {paths=paths.OrderBy(x=>x.At),pending,issues,links,genealogy,qc,time,consumption});
    }
}
