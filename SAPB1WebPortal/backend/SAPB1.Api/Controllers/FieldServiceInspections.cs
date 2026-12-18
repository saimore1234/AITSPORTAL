using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers;

// Item-level inspection (db/053): one record per equipment line of a ticket, written by the assigned technician while the call is in progress.
public sealed partial class FieldServiceController
{
    public record ChecklistLine(string Item, string Result, string? Note);
    public record InspectionInput(int AssetId, string? Observed, string? RootCause, string WorkPerformed, string Result, string? FollowUp, List<ChecklistLine>? Checklist, int Version);

    bool CanWorkTicket(Visit v, bool all) => all || string.Equals(v.Technician, Me, StringComparison.OrdinalIgnoreCase);

    [HttpGet("{id:int}/inspection")]
    public async Task<IActionResult> Inspection(int id)
    {
        var rights = await RightsAsync();
        using var db = delivery.Connect();
        var v = db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id });
        if (v == null || !CanWorkTicket(v, rights.All)) return NotFound();
        var lines = db.Query(@"SELECT a.Id assetId,a.EquipmentCode equipmentCode,a.Item item,a.Serial serial,l.Outcome outcome,l.FollowUp followUp,it.ChecklistTemplate template,it.PhotoAttachmentId itemPhoto,
                i.Observed observed,i.RootCause rootCause,i.WorkPerformed workPerformed,i.Checklist checklist,i.Result result,i.Version version,
                (SELECT COUNT(*) FROM dbo.SvcAttachments x WHERE x.Company=l.Company AND x.EntityType='Ticket' AND x.EntityId=@sid AND x.EquipmentId=l.AssetId AND x.Category='BeforeService' AND x.Active=1) beforePhotos,
                (SELECT COUNT(*) FROM dbo.SvcAttachments x WHERE x.Company=l.Company AND x.EntityType='Ticket' AND x.EntityId=@sid AND x.EquipmentId=l.AssetId AND x.Category='AfterService' AND x.Active=1) afterPhotos
            FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId
            LEFT JOIN dbo.SvcItems it ON it.Company=a.Company AND it.Id=a.ItemId
            LEFT JOIN dbo.SvcInspections i ON i.Company=l.Company AND i.VisitId=l.VisitId AND i.AssetId=l.AssetId
            WHERE l.Company=@Company AND l.VisitId=@id ORDER BY a.Id", new { Company, id, sid = id.ToString() });
        return OkData(new { number = v.Number, state = v.State, canEdit = v.State == "In progress", lines });
    }

    [HttpPost("{id:int}/inspection")]
    public async Task<IActionResult> SaveInspection(int id, InspectionInput input)
    {
        var rights = await RightsAsync();
        if (!rights.Edit && !rights.All) return Forbid();
        return await Write((db, tx) =>
        {
            var v = db.QuerySingleOrDefault<Visit>("SELECT * FROM dbo.SvcVisits WHERE Company=@Company AND Id=@id", new { Company, id }, tx);
            if (v == null || !CanWorkTicket(v, rights.All)) return NotFound();
            Check(v.State == "In progress", "Check in at the site before recording the inspection.");
            Check(input.Result is "Serviced" or "Follow-up" or "Pending", "Choose Serviced, Follow-up or Pending.");
            var work = Field(input.WorkPerformed, 1000);
            var follow = Field(input.FollowUp, 400, input.Result == "Follow-up");
            var observed = Field(input.Observed, 1000, false);
            var root = Field(input.RootCause, 500, false);
            var list = (input.Checklist ?? new()).Take(60).Select(c => new ChecklistLine(Field(c.Item, 200), c.Result is "Pass" or "Fail" or "NA" ? c.Result : throw new Rule("Checklist results are Pass, Fail or NA."), NullIfEmpty(Field(c.Note, 300, false)))).ToList();
            Check(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcLines WHERE Company=@Company AND VisitId=@id AND AssetId=@AssetId", new { Company, id, input.AssetId }, tx) == 1, "This equipment is not part of the ticket.");
            var p = new { Company, id, input.AssetId, observed, root, work, json = JsonSerializer.Serialize(list), input.Result, Me, input.Version, follow };
            var exists = db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcInspections WHERE Company=@Company AND VisitId=@id AND AssetId=@AssetId", p, tx) == 1;
            if (!exists)
                db.Execute(@"INSERT dbo.SvcInspections(Company,VisitId,AssetId,Observed,RootCause,WorkPerformed,Checklist,Result,RecordedBy,RecordedAt)
                    VALUES(@Company,@id,@AssetId,@observed,@root,@work,@json,@Result,@Me,SYSUTCDATETIME())", p, tx);
            else
                Check(db.Execute(@"UPDATE dbo.SvcInspections SET Observed=@observed,RootCause=@root,WorkPerformed=@work,Checklist=@json,Result=@Result,RecordedBy=@Me,RecordedAt=SYSUTCDATETIME(),Version=Version+1
                    WHERE Company=@Company AND VisitId=@id AND AssetId=@AssetId AND Version=@Version", p, tx) == 1, "This inspection changed. Refresh it before saving.");
            // keep the call's per-line outcome (used by checkout and the customer's view) in step with the detailed record
            db.Execute("UPDATE dbo.SvcLines SET Outcome=@Result,Notes=LEFT(@work,500),FollowUp=CASE WHEN @Result='Follow-up' THEN @follow ELSE NULL END WHERE Company=@Company AND VisitId=@id AND AssetId=@AssetId", p, tx);
            db.Execute("INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Details) VALUES(@Company,@id,'Inspection',@Me,@d)", new { Company, id, Me, d = $"Asset {input.AssetId} · {input.Result}" }, tx);
            return OkData(new { id });
        });
    }
}
