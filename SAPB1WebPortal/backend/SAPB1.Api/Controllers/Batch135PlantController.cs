using System.Data;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Ppc.Execution;

namespace SAPB1.Api.Controllers;

/// <summary>
/// Batch 135 plant extension (portal demo records only): scan transcription register with review status, versioned log templates
/// with configurable intervals, QC sample requests with approval, company-wide tank ledger with calibration and traceability,
/// mass balance with recovery / recycle / loss, release holds, costing from the existing PPC engine, BMR data and the DPR / factory / target reports.
/// Nothing here posts to SAP or ERPNext, sends messages, or releases production.
/// </summary>
[Route("api/ppc/b135")]
public sealed class Batch135PlantController(IPortalConnectionFactory portal) : PpcMasterControllerBase
{
    static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
    static readonly string[] Roles = { "Production", "QC", "Reviewer" };

    void Audit(System.Data.IDbConnection db, System.Data.IDbTransaction? tx, string entity, int? id, string action, string? detail) =>
        db.Execute("INSERT PpcB135Audit(CompanyCode,Entity,EntityId,Action,Actor,Detail) VALUES(@c,@entity,@id,@action,@me,@detail)", new { c = Company, entity, id, action, me = Me, detail }, tx);
    bool OwnsOrder(System.Data.IDbConnection db, int order, System.Data.IDbTransaction? tx = null) =>
        db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcWorkOrders WHERE Id=@order AND CompanyCode=@c", new { order, c = Company }, tx) == 1;

    // ============================================================ transcription register
    [HttpGet("pages")]
    public IActionResult Pages()
    {
        using var db = portal.CreateConnection();
        return Ok(db.Query("SELECT Id id,SourceFile sourceFile,PageNo page,Form form,Kind kind,Confidence confidence,DuplicateOf duplicateOf,Status status,ImportedBy importedBy,ImportedAt importedAt,ReviewedBy reviewedBy,ReviewedAt reviewedAt,ReviewNote reviewNote FROM PpcB135SourcePage WHERE CompanyCode=@c ORDER BY SourceFile,PageNo", new { c = Company }));
    }

    [HttpGet("pages/{id:int}")]
    public IActionResult PageDetail(int id)
    {
        using var db = portal.CreateConnection();
        var row = db.QuerySingleOrDefault("SELECT Id id,SourceFile sourceFile,PageNo page,Form form,Kind kind,Status status,Content content,ReviewedBy reviewedBy,ReviewNote reviewNote FROM PpcB135SourcePage WHERE Id=@id AND CompanyCode=@c", new { id, c = Company });
        return row is null ? NotFound() : Ok(row);
    }

    public record PageIn(string SourceFile, int Page, string? Form, string? Kind, string? Confidence, string? DuplicateOf, JsonElement Content);
    [HttpPost("pages/import"), RequirePermission("PPC.Edit")]
    public IActionResult ImportPages([FromBody] List<PageIn> pages)
    {
        if (pages is not { Count: > 0 and <= 100 }) return BadRequest("Send 1 to 100 pages.");
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction();
        int added = 0, updated = 0, kept = 0;
        foreach (var p in pages)
        {
            if (string.IsNullOrWhiteSpace(p.SourceFile) || p.Page <= 0 || p.Content.ValueKind != JsonValueKind.Object) return BadRequest("Each page needs a source file, a page number and content.");
            var status = db.ExecuteScalar<string?>("SELECT Status FROM PpcB135SourcePage WHERE CompanyCode=@c AND SourceFile=@f AND PageNo=@n", new { c = Company, f = p.SourceFile, n = p.Page }, tx);
            if (status == "Verified") { kept++; continue; }                   // a verified page is never overwritten by a re-import
            var args = new { c = Company, f = p.SourceFile, n = p.Page, p.Form, p.Kind, p.Confidence, p.DuplicateOf, content = p.Content.GetRawText(), me = Me };
            if (status is null) { db.Execute("INSERT PpcB135SourcePage(CompanyCode,SourceFile,PageNo,Form,Kind,Confidence,DuplicateOf,Content,ImportedBy) VALUES(@c,@f,@n,@Form,@Kind,@Confidence,@DuplicateOf,@content,@me)", args, tx); added++; }
            else { db.Execute("UPDATE PpcB135SourcePage SET Form=@Form,Kind=@Kind,Confidence=@Confidence,DuplicateOf=@DuplicateOf,Content=@content,ImportedBy=@me,ImportedAt=SYSUTCDATETIME(),Status='Unverified' WHERE CompanyCode=@c AND SourceFile=@f AND PageNo=@n", args, tx); updated++; }
        }
        Audit(db, tx, "SourcePage", null, "import", $"{added} added, {updated} updated, {kept} verified pages kept");
        tx.Commit(); return Ok(new { added, updated, keptVerified = kept });
    }

    public record Review(string Status, string? Note);
    [HttpPost("pages/{id:int}/review"), RequirePermission("PPC.Edit")]
    public IActionResult ReviewPage(int id, [FromBody] Review r)
    {
        if (r.Status is not ("Verified" or "Rejected" or "Unverified")) return BadRequest("Use Verified, Rejected or Unverified.");
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction();
        var by = db.ExecuteScalar<string?>("SELECT ImportedBy FROM PpcB135SourcePage WHERE Id=@id AND CompanyCode=@c", new { id, c = Company }, tx);
        if (by is null) return NotFound();
        if (r.Status == "Verified" && string.Equals(by, Me, StringComparison.OrdinalIgnoreCase)) return BadRequest("A page must be verified by someone other than the person who imported it.");
        db.Execute("UPDATE PpcB135SourcePage SET Status=@s,ReviewedBy=@me,ReviewedAt=SYSUTCDATETIME(),ReviewNote=@n WHERE Id=@id AND CompanyCode=@c", new { s = r.Status, me = Me, n = r.Note, id, c = Company }, tx);
        Audit(db, tx, "SourcePage", id, "review:" + r.Status, r.Note); tx.Commit(); return Ok();
    }

    // ============================================================ versioned log templates and interval status
    [HttpGet("templates")]
    public IActionResult Templates([FromQuery] string? status = null)
    {
        using var db = portal.CreateConnection();
        return Ok(db.Query("SELECT Id id,Code code,Version version,Title title,FormRef formRef,SourcePages sourcePages,Kind kind,IntervalMinutes intervalMinutes,Fields fields,Status status,CreatedBy createdBy,CreatedAt createdAt FROM PpcB135Template WHERE CompanyCode=@c AND (@status IS NULL OR Status=@status) ORDER BY Code,Version DESC", new { c = Company, status }));
    }

    public record TemplateIn(string Code, string Title, string? FormRef, string? SourcePages, string Kind, int? IntervalMinutes, List<TemplateField> Fields);
    public record TemplateField(string Key, string Label, string? Unit, string Type, bool Required);
    [HttpPost("templates"), RequirePermission("PPC.Edit")]
    public IActionResult NewTemplate([FromBody] TemplateIn t)
    {
        if (string.IsNullOrWhiteSpace(t.Code) || string.IsNullOrWhiteSpace(t.Title) || t.Fields is not { Count: > 0 and <= 80 } || t.Kind is not ("Interval" or "Sheet" or "QC" or "Checklist")) return BadRequest("Check the code, title, kind and fields.");
        if (t.IntervalMinutes is { } m && (m < 5 || m > 1440)) return BadRequest("Interval must be 5 to 1440 minutes.");
        if (t.Fields.Select(f => f.Key).Distinct(StringComparer.OrdinalIgnoreCase).Count() != t.Fields.Count || t.Fields.Any(f => string.IsNullOrWhiteSpace(f.Key) || f.Type is not ("number" or "text" or "time" or "check"))) return BadRequest("Field keys must be unique and types number, text, time or check.");
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction();
        var next = db.ExecuteScalar<int>("SELECT ISNULL(MAX(Version),0)+1 FROM PpcB135Template WITH(UPDLOCK,HOLDLOCK) WHERE CompanyCode=@c AND Code=@code", new { c = Company, code = t.Code }, tx);
        var id = db.ExecuteScalar<int>("INSERT PpcB135Template(CompanyCode,Code,Version,Title,FormRef,SourcePages,Kind,IntervalMinutes,Fields,Status,CreatedBy) OUTPUT INSERTED.Id VALUES(@c,@code,@next,@Title,@FormRef,@SourcePages,@Kind,@IntervalMinutes,@fields,'Draft',@me)",
            new { c = Company, code = t.Code, next, t.Title, t.FormRef, t.SourcePages, t.Kind, t.IntervalMinutes, fields = JsonSerializer.Serialize(t.Fields, Web), me = Me }, tx);
        Audit(db, tx, "Template", id, "create", $"{t.Code} v{next}"); tx.Commit(); return Ok(new { id, version = next });
    }

    [HttpPost("templates/{id:int}/activate"), RequirePermission("PPC.Edit")]
    public IActionResult Activate(int id)
    {
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction();
        var code = db.ExecuteScalar<string?>("SELECT Code FROM PpcB135Template WHERE Id=@id AND CompanyCode=@c", new { id, c = Company }, tx);
        if (code is null) return NotFound();
        db.Execute("UPDATE PpcB135Template SET Status='Retired' WHERE CompanyCode=@c AND Code=@code AND Status='Active'", new { c = Company, code }, tx);
        db.Execute("UPDATE PpcB135Template SET Status='Active' WHERE Id=@id", new { id }, tx);
        Audit(db, tx, "Template", id, "activate", code); tx.Commit(); return Ok();
    }

    /// <summary>Which interval templates are due or overdue for each job card, from the last interval entry in the batch log.</summary>
    public record IntervalRow(int Order, int Card, string Number, string Operation, int Seq, string CardStatus, int? IntervalMinutes, DateTimeOffset? LastRecordedAt, DateTimeOffset? DueAt, string State, bool Running, bool Alert, string? SheetCode);

    /// <summary>Interval coverage per job card. A card raises an alert only while it is running (InProgress) and its current-version
    /// interval entry is overdue, or it has none since it started. Draft, paused and finished cards never alert.</summary>
    internal static List<IntervalRow> IntervalRows(IDbConnection db, string company, int? order, DateTimeOffset at)
    {
        var a = new { order, c = company };
        var cards = db.Query<(int Order, int Id, string Number, string Op, int Seq, string Status, DateTime? Started, string? Sheet)>(@"SELECT c.WorkOrderId,c.Id,'JC-'+RIGHT('000000'+CAST(c.Id AS varchar(10)),6),o.OperationName,o.Sequence,c.Status,c.ActualStart,m.TemplateCode FROM PpcJobCards c JOIN PpcWorkOrderOperations o ON o.Id=c.OperationRowId AND o.WorkOrderId=c.WorkOrderId
            JOIN PpcWorkOrders w ON w.Id=c.WorkOrderId AND w.CompanyCode=c.CompanyCode
            LEFT JOIN dbo.PpcB135OperationSheet m ON m.CompanyCode=w.CompanyCode AND m.BomCode=w.BomCode AND m.BomVersion=w.BomVersion AND m.OperationCode=o.OperationCode
            WHERE c.CompanyCode=@c AND (@order IS NULL OR c.WorkOrderId=@order) AND c.Status<>'Cancelled' ORDER BY c.WorkOrderId,o.Sequence", a).ToList();
        var last = db.Query<(int Card, int Template, DateTimeOffset At)>("SELECT JobCardId,TRY_CAST(JSON_VALUE(Detail,'$.templateId') AS int),MAX(EventTime) FROM PpcBatch135Log WHERE CompanyCode=@c AND (@order IS NULL OR WorkOrderId=@order) AND Kind='Interval' AND JSON_VALUE(Detail,'$.templateId') IS NOT NULL GROUP BY JobCardId,TRY_CAST(JSON_VALUE(Detail,'$.templateId') AS int)", a).ToDictionary(x => (x.Card, x.Template), x => x.At);
        var tpl = db.Query<(int Id, string Code, int Version, string Title, int Minutes)>("SELECT Id,Code,Version,Title,IntervalMinutes FROM PpcB135Template WHERE CompanyCode=@c AND Status='Active' AND Kind='Interval' AND IntervalMinutes IS NOT NULL", a).ToList();
        return cards.Select(c =>
        {
            var code = c.Sheet;
            var active = tpl.OrderByDescending(t => t.Version).FirstOrDefault(t => t.Code == code);
            var minutes = active.Minutes; var running = c.Status == "InProgress";
            last.TryGetValue((c.Id, active.Id), out var l);
            DateTimeOffset? start = c.Started is { } st ? new DateTimeOffset(DateTime.SpecifyKind(st, DateTimeKind.Utc)) : null;
            DateTimeOffset? due = minutes == 0 ? null : l != default ? l.AddMinutes(minutes) : running && start is { } s0 ? s0.AddMinutes(minutes) : null;
            var state = minutes == 0 ? "No interval configured" : l == default ? "Never recorded" : at - l > TimeSpan.FromMinutes(minutes) ? "Overdue" : "On time";
            var alert = running && minutes > 0 && due is { } d && at > d;
            return new IntervalRow(c.Order, c.Id, c.Number, c.Op, c.Seq, c.Status, minutes == 0 ? null : minutes, l == default ? null : l, due, state, running, alert, code);
        }).ToList();
    }

    [HttpGet("intervals/{order:int}")]
    public IActionResult Intervals(int order, [FromQuery] DateTimeOffset? now = null)
    {
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        var at = now ?? DateTimeOffset.UtcNow;
        var tpl = db.Query<(string Code, int Version, string Title, int Minutes)>("SELECT Code,Version,Title,IntervalMinutes FROM PpcB135Template WHERE CompanyCode=@c AND Status='Active' AND Kind='Interval' AND IntervalMinutes IS NOT NULL", new { c = Company });
        var rows = IntervalRows(db, Company, order, at);
        return Ok(new
        {
            templates = tpl.Select(t => new { t.Code, t.Version, t.Title, intervalMinutes = t.Minutes }),
            cards = rows.Select(r => new { card = r.Card, r.Number, operation = r.Operation, r.Seq, sheetCode = r.SheetCode, cardStatus = r.CardStatus, r.IntervalMinutes, lastRecordedAt = r.LastRecordedAt, dueAt = r.DueAt, r.State, r.Running, r.Alert })
        });
    }

    /// <summary>Missed-interval alerts across every work order of the company (in-app only; no message is sent).</summary>
    [HttpGet("alerts")]
    public IActionResult Alerts([FromQuery] DateTimeOffset? now = null)
    {
        using var db = portal.CreateConnection();
        var at = now ?? DateTimeOffset.UtcNow;
        var rows = IntervalRows(db, Company, null, at).Where(r => r.Alert).ToList();
        var openDev = db.Query("SELECT WorkOrderId workOrderId,COUNT(*) n FROM PpcB135Deviation WHERE CompanyCode=@c AND Status='Open' GROUP BY WorkOrderId", new { c = Company }).ToList();
        var handovers = db.Query("SELECT WorkOrderId workOrderId,Id id,Shift shift,FromUser fromUser,FromAt fromAt FROM PpcB135Handover WHERE CompanyCode=@c AND AckAt IS NULL ORDER BY Id", new { c = Company }).ToList();
        return Ok(new { at, missedIntervals = rows.Select(r => new { workOrderId = r.Order, card = r.Card, r.Number, operation = r.Operation, r.IntervalMinutes, dueAt = r.DueAt, minutesLate = r.DueAt is { } d ? (int)Math.Round((at - d).TotalMinutes) : 0 }), deviationsAwaitingQa = openDev, handoversAwaitingAcknowledgement = handovers, note = "Shown in the portal only. Nothing is sent by WhatsApp, email or any external service." });
    }

    // ============================================================ QC sample requests
    [HttpGet("qc/{order:int}")]
    public IActionResult QcList(int order)
    {
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        return Ok(db.Query("SELECT Id id,JobCardId jobCard,SampleName sampleName,Stage stage,Analysis analysis,DrawnAt drawnAt,DrawnBy drawnBy,ReceivedAt receivedAt,ReceivedBy receivedBy,Status status,Results results,SpecRevision specRevision,Disposition disposition,SourceRef sourceRef,FileType fileType,RequestedBy requestedBy,RequestedAt requestedAt,ResultedBy resultedBy,ApprovedBy approvedBy,ApprovedAt approvedAt FROM PpcB135QcRequest WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id", new { order, c = Company }));
    }

    public record QcRequest(Guid Key, int? Card, string SampleName, string? Stage, string? Analysis, DateTimeOffset? DrawnAt, string? DrawnBy, string? SourceRef);
    [HttpPost("qc/{order:int}"), RequirePermission("PPC.Edit")]
    public IActionResult QcCreate(int order, [FromBody] QcRequest r)
    {
        if (r.Key == Guid.Empty || string.IsNullOrWhiteSpace(r.SampleName) || r.SampleName.Length > 200) return BadRequest("Enter a sample name.");
        if (r.DrawnAt > DateTimeOffset.UtcNow.AddMinutes(5)) return BadRequest("The draw time cannot be in the future.");
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction();
        if (!OwnsOrder(db, order, tx)) return NotFound();
        if (r.Card is { } c && db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcJobCards WHERE Id=@c AND WorkOrderId=@order AND CompanyCode=@co", new { c, order, co = Company }, tx) != 1) return BadRequest("That job card is not on this work order.");
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135QcRequest WHERE CompanyCode=@c AND RequestKey=@k", new { c = Company, k = r.Key }, tx) > 0) return Ok();
        var id = db.ExecuteScalar<int>("INSERT PpcB135QcRequest(CompanyCode,WorkOrderId,JobCardId,RequestKey,SampleName,Stage,Analysis,DrawnAt,DrawnBy,SourceRef,RequestedBy) OUTPUT INSERTED.Id VALUES(@c,@order,@Card,@Key,@SampleName,@Stage,@Analysis,@DrawnAt,@DrawnBy,@SourceRef,@me)", new { c = Company, order, r.Card, r.Key, r.SampleName, r.Stage, r.Analysis, r.DrawnAt, r.DrawnBy, r.SourceRef, me = Me }, tx);
        Audit(db, tx, "Qc", id, "request", r.SampleName); tx.Commit(); return Ok(new { id });
    }

    [HttpPost("qc/{order:int}/{id:int}/receive"), RequirePermission("PPC.Edit")]
    public IActionResult QcReceive(int order, int id, [FromBody] Dictionary<string, string>? body)
    {
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction();
        var n = db.Execute("UPDATE PpcB135QcRequest SET Status='Received',ReceivedAt=SYSDATETIMEOFFSET(),ReceivedBy=@me WHERE Id=@id AND WorkOrderId=@order AND CompanyCode=@c AND Status='Requested'", new { id, order, c = Company, me = Me }, tx);
        if (n != 1) return Conflict("The request is not waiting to be received.");
        Audit(db, tx, "Qc", id, "receive", null); tx.Commit(); return Ok();
    }

    public record QcResult(Dictionary<string, string> Values, string? SpecRevision, string? Disposition, string? File);
    [HttpPost("qc/{order:int}/{id:int}/result"), RequirePermission("PPC.Edit"), RequestSizeLimit(9000000)]
    public IActionResult QcSetResult(int order, int id, [FromBody] QcResult r)
    {
        if (r.Values is not { Count: > 0 and <= 60 } || r.Values.Values.All(string.IsNullOrWhiteSpace)) return BadRequest("Enter at least one result.");
        if (string.IsNullOrWhiteSpace(r.SpecRevision)) return BadRequest("Name the specification revision the results are judged against. Approved specifications are not invented here.");
        string? mime = null; byte[]? bytes = null;
        if (!string.IsNullOrEmpty(r.File))
        {
            var comma = r.File.IndexOf(','); if (comma < 0) return BadRequest("Invalid attachment.");
            try { bytes = Convert.FromBase64String(r.File[(comma + 1)..]); } catch (FormatException) { return BadRequest("Invalid attachment."); }
            mime = bytes.AsSpan().StartsWith("%PDF-"u8) ? "pdf" : bytes.AsSpan().StartsWith(new byte[] { 255, 216, 255 }) ? "jpg" : bytes.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) ? "png" : null;
            if (mime is null || bytes.Length > 6_000_000) return BadRequest("Use a PDF, JPEG or PNG up to 6 MB.");
        }
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction();
        var n = db.Execute("UPDATE PpcB135QcRequest SET Status='Resulted',Results=@res,SpecRevision=@spec,Disposition=@disp,ResultedBy=@me,FileType=ISNULL(@mime,FileType),Evidence=ISNULL(@bytes,Evidence) WHERE Id=@id AND WorkOrderId=@order AND CompanyCode=@c AND Status IN('Requested','Received','Resulted')",
            new { res = JsonSerializer.Serialize(r.Values, Web), spec = r.SpecRevision, disp = r.Disposition, me = Me, mime, bytes, id, order, c = Company }, tx);
        if (n != 1) return Conflict("The request is already approved or rejected.");
        Audit(db, tx, "Qc", id, "result", r.SpecRevision); tx.Commit(); return Ok();
    }

    public record Decision(bool Approve, string? Note);
    [HttpPost("qc/{order:int}/{id:int}/decide"), RequirePermission("PPC.Edit")]
    public IActionResult QcDecide(int order, int id, [FromBody] Decision d)
    {
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction();
        var row = db.QuerySingleOrDefault<(string Status, string? ResultedBy)>("SELECT Status,ResultedBy FROM PpcB135QcRequest WHERE Id=@id AND WorkOrderId=@order AND CompanyCode=@c", new { id, order, c = Company }, tx);
        if (row.Status is null) return NotFound();
        if (row.Status != "Resulted") return Conflict("Only a request with results can be approved or rejected.");
        if (d.Approve && string.Equals(row.ResultedBy, Me, StringComparison.OrdinalIgnoreCase)) return BadRequest("Results must be approved by someone other than the person who entered them.");
        db.Execute("UPDATE PpcB135QcRequest SET Status=@s,ApprovedBy=@me,ApprovedAt=SYSUTCDATETIME(),Disposition=ISNULL(@n,Disposition) WHERE Id=@id", new { s = d.Approve ? "Approved" : "Rejected", me = Me, n = d.Note, id }, tx);
        Audit(db, tx, "Qc", id, d.Approve ? "approve" : "reject", d.Note); tx.Commit(); return Ok();
    }

    [HttpGet("qc/{order:int}/{id:int}/file")]
    public IActionResult QcFile(int order, int id)
    {
        using var db = portal.CreateConnection();
        var f = db.QuerySingleOrDefault<(byte[]? Evidence, string? FileType)>("SELECT Evidence,FileType FROM PpcB135QcRequest WHERE Id=@id AND WorkOrderId=@order AND CompanyCode=@c", new { id, order, c = Company });
        Response.Headers.CacheControl = "private, no-store";
        return f.Evidence is null ? NotFound() : File(f.Evidence, "application/octet-stream", $"QC-{id}.{f.FileType}");
    }

    // ============================================================ tank ledger, calibration, traceability
    (int Id, decimal? KgPerCm, List<(decimal, decimal)>? Table, int? Version)? TankOf(System.Data.IDbConnection db, string code, System.Data.IDbTransaction? tx = null)
    {
        var id = db.ExecuteScalar<int?>("SELECT Id FROM PpcB135Tank WHERE CompanyCode=@c AND Code=@code", new { c = Company, code }, tx);
        if (id is null) return null;
        var cal = db.QuerySingleOrDefault<(int Version, decimal? KgPerCm, string? Points)>("SELECT TOP 1 Version,KgPerCm,Points FROM PpcB135TankCalibration WHERE TankId=@id AND Status='Approved' ORDER BY Version DESC", new { id }, tx);
        List<(decimal, decimal)>? table = null;
        if (cal.Points is { Length: > 0 }) table = JsonSerializer.Deserialize<List<PointIn>>(cal.Points, Web)!.Select(p => (p.Cm, p.Kg)).ToList();
        return (id.Value, cal.Version == 0 ? null : cal.KgPerCm, table, cal.Version == 0 ? null : cal.Version);
    }
    public record PointIn(decimal Cm, decimal Kg);
    static B135Ledger.Ev ToEv(dynamic r) => new((int)r.Id, (DateTimeOffset)r.EventTime, (string)r.Kind, (decimal?)r.MassKg, (decimal?)r.LevelCm, (string?)r.Lot, (int?)r.WorkOrderId, (string?)r.Destination, (string?)r.TransferRef, (string)r.Status);
    List<B135Ledger.Ev> LoadEvents(System.Data.IDbConnection db, int tank, System.Data.IDbTransaction? tx = null) =>
        db.Query("SELECT Id,EventTime,Kind,MassKg,LevelCm,Lot,WorkOrderId,Destination,TransferRef,Status FROM PpcB135TankEvent WHERE TankId=@tank AND CompanyCode=@c", new { tank, c = Company }, tx).Select(r => (B135Ledger.Ev)ToEv(r)).ToList();

    [HttpGet("tanks")]
    public IActionResult Tanks()
    {
        using var db = portal.CreateConnection();
        return Ok(db.Query("SELECT t.Code code,t.Name name,t.Notes notes,t.Kind kind,t.CapacityKg capacityKg,t.Active active,(SELECT COUNT(*) FROM PpcB135TankEvent e WHERE e.TankId=t.Id AND e.Status<>'Voided') events,(SELECT MAX(Version) FROM PpcB135TankCalibration k WHERE k.TankId=t.Id AND k.Status='Approved') calibrationVersion FROM PpcB135Tank t WHERE t.CompanyCode=@c ORDER BY t.Code", new { c = Company }));
    }

    [HttpGet("tanks/{code}")]
    public IActionResult Tank(string code)
    {
        using var db = portal.CreateConnection();
        var t = TankOf(db, code); if (t is null) return NotFound();
        var result = B135Ledger.Replay(LoadEvents(db, t.Value.Id), t.Value.KgPerCm, t.Value.Table);
        var events = db.Query("SELECT Id id,EventTime eventTime,Kind kind,MassKg massKg,LevelCm levelCm,MassBasis massBasis,Lot lot,WorkOrderId workOrderId,Destination destination,TransferRef transferRef,SourceRef sourceRef,Status status,Notes notes,CreatedBy createdBy FROM PpcB135TankEvent WHERE TankId=@id AND CompanyCode=@c ORDER BY EventTime,Id", new { id = t.Value.Id, c = Company });
        var calibrations = db.Query("SELECT Id id,Version version,Method method,KgPerCm kgPerCm,Points points,Source source,Status status,CreatedBy createdBy,ApprovedBy approvedBy,ApprovedAt approvedAt FROM PpcB135TankCalibration WHERE TankId=@id ORDER BY Version DESC", new { id = t.Value.Id });
        return Ok(new { code, calibrationVersion = t.Value.Version, ledger = result, events, calibrations, note = "Book balance counts only Active events with a measured or calibrated mass. Reference and Unverified rows (for example handwritten figures from scans) never change it. Withdrawal splits are Allocated, not measured." });
    }

    [HttpGet("tanks/{code}/trace")]
    public IActionResult TankTrace(string code, [FromQuery] string subject)
    {
        using var db = portal.CreateConnection();
        var t = TankOf(db, code); if (t is null) return NotFound();
        if (string.IsNullOrWhiteSpace(subject)) return BadRequest("Give a lot or destination.");
        return Ok(B135Ledger.TraceOf(B135Ledger.Replay(LoadEvents(db, t.Value.Id), t.Value.KgPerCm, t.Value.Table), subject));
    }

    public record TankEventIn(Guid? Key, DateTimeOffset At, string Kind, decimal? MassKg, decimal? LevelCm, string? Lot, int? WorkOrderId, string? Destination, string? TransferRef, string? SourceRef, string? MassBasis, string? Notes, bool Unverified);
    [HttpPost("tanks/{code}/events"), RequirePermission("PPC.Edit")]
    public IActionResult AddTankEvent(string code, [FromBody] TankEventIn e)
    {
        if (e.Kind is not ("Opening" or "Receipt" or "Withdrawal" or "Level" or "Reference")) return BadRequest("Kind must be Opening, Receipt, Withdrawal, Level or Reference.");
        if (e.At == default || e.At > DateTimeOffset.UtcNow.AddMinutes(5)) return BadRequest("Check the event time.");
        if (e.Kind == "Level" ? e.LevelCm is not > 0 : e.Kind != "Reference" && e.MassBasis != "Calibrated" && e.MassKg is not > 0) return BadRequest(e.Kind == "Level" ? "Enter a level in cm." : "Enter a positive mass in kg.");
        if (e.MassKg is { } mk && decimal.Round(mk, 3) != mk) return BadRequest("Mass has at most three decimals.");
        var basis = e.MassBasis ?? (e.Kind is "Reference" ? "Reference" : "Measured");
        if (basis is not ("Measured" or "Calibrated" or "Reference" or "Unknown")) return BadRequest("Basis must be Measured, Calibrated, Reference or Unknown.");
        if (e.Kind is "Opening" or "Receipt" && string.IsNullOrWhiteSpace(e.Lot)) return BadRequest("Name the lot or campaign so the mixture can be traced. Use one label such as \"134+135\" when the split is not known.");
        if (e.Kind == "Withdrawal" && string.IsNullOrWhiteSpace(e.Destination)) return BadRequest("Name the destination (batch, vessel or work order).");
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction(IsolationLevel.Serializable);
        var t = TankOf(db, code, tx); if (t is null) return NotFound();
        if (e.WorkOrderId is { } w && !OwnsOrder(db, w, tx)) return BadRequest("Unknown work order.");
        var mass = e.MassKg;
        if (basis == "Calibrated")
        {
            if (e.LevelCm is not > 0) return BadRequest("A calibrated quantity needs the level reading.");
            if (t.Value.Version is null) return BadRequest("No approved calibration exists for this tank, so a calibrated quantity cannot be derived.");
            mass = B135Ledger.Calibrate(e.LevelCm.Value, t.Value.KgPerCm, t.Value.Table);
            if (mass is null) return BadRequest("The level is outside the approved calibration range.");
        }
        if (!string.IsNullOrWhiteSpace(e.TransferRef) && db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135TankEvent WHERE CompanyCode=@c AND TankId=@tank AND TransferRef=@r AND Status<>'Voided'", new { c = Company, tank = t.Value.Id, r = e.TransferRef }, tx) > 0)
            return Conflict("That transfer reference is already recorded for this tank.");
        var status = e.Unverified || basis is "Reference" or "Unknown" ? "Unverified" : "Active";
        var existing = LoadEvents(db, t.Value.Id, tx).ToList();
        var candidate = new B135Ledger.Ev(0, e.At, e.Kind, mass, e.LevelCm, e.Lot, e.WorkOrderId, e.Destination, e.TransferRef, status);
        var check = B135Ledger.Replay(existing.Append(candidate), t.Value.KgPerCm, t.Value.Table);
        var before = B135Ledger.Replay(existing, t.Value.KgPerCm, t.Value.Table);
        var fresh = check.Errors.Except(before.Errors).ToList();
        if (fresh.Count > 0) return BadRequest(fresh[0] + " Entries are replayed in time order, so an earlier entry that makes a later withdrawal negative is refused.");
        var cap = db.ExecuteScalar<decimal?>("SELECT CapacityKg FROM PpcB135Tank WHERE Id=@id AND Active=1", new { id = t.Value.Id }, tx);
        if (cap is null && db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Tank WHERE Id=@id AND Active=0", new { id = t.Value.Id }, tx) == 1) return Conflict("This tank is switched off.");
        if (cap is { } cp && e.Kind != "Level" && status == "Active" && check.Balance > cp) return BadRequest($"That would hold {check.Balance:0.###} kg, more than the tank capacity of {cp:0.###} kg.");
        var id = db.ExecuteScalar<int>(@"INSERT PpcB135TankEvent(CompanyCode,TankId,EventTime,Kind,MassKg,LevelCm,MassBasis,Lot,WorkOrderId,Destination,TransferRef,SourceRef,Status,Notes,CreatedBy)
            OUTPUT INSERTED.Id VALUES(@c,@tank,@At,@Kind,@mass,@LevelCm,@basis,@Lot,@WorkOrderId,@Destination,@TransferRef,@SourceRef,@status,@Notes,@me)",
            new { c = Company, tank = t.Value.Id, e.At, e.Kind, mass, e.LevelCm, basis, e.Lot, e.WorkOrderId, e.Destination, e.TransferRef, e.SourceRef, status, e.Notes, me = Me }, tx);
        Audit(db, tx, "TankEvent", id, "add:" + e.Kind, $"{code} {mass} kg {e.Lot}{e.Destination}"); tx.Commit(); return Ok(new { id, status });
    }

    public record VoidIn(string Reason);
    [HttpPost("tanks/{code}/events/{id:int}/void"), RequirePermission("PPC.Edit")]
    public IActionResult VoidEvent(string code, int id, [FromBody] VoidIn v)
    {
        if (string.IsNullOrWhiteSpace(v.Reason)) return BadRequest("Give a reason.");
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction(IsolationLevel.Serializable);
        var t = TankOf(db, code, tx); if (t is null) return NotFound();
        var rest = LoadEvents(db, t.Value.Id, tx).Where(x => x.Id != id).ToList();
        var after = B135Ledger.Replay(rest, t.Value.KgPerCm, t.Value.Table);
        var before = B135Ledger.Replay(LoadEvents(db, t.Value.Id, tx), t.Value.KgPerCm, t.Value.Table);
        if (after.Errors.Except(before.Errors).Any()) return Conflict("Voiding this entry would make a later withdrawal exceed the tank contents. Void the later entry first.");
        if (db.Execute("UPDATE PpcB135TankEvent SET Status='Voided',Notes=LEFT(ISNULL(Notes+' | ','')+@r,400) WHERE Id=@id AND TankId=@tank AND CompanyCode=@c AND Status<>'Voided'", new { id, tank = t.Value.Id, c = Company, r = "Voided: " + v.Reason }, tx) != 1) return NotFound();
        Audit(db, tx, "TankEvent", id, "void", v.Reason); tx.Commit(); return Ok();
    }

    public record CalibrationIn(string Method, decimal? KgPerCm, List<PointIn>? Points, string Source);
    [HttpPost("tanks/{code}/calibration"), RequirePermission("PPC.Edit")]
    public IActionResult AddCalibration(string code, [FromBody] CalibrationIn k)
    {
        if (string.IsNullOrWhiteSpace(k.Source)) return BadRequest("Name the calibration document or certificate. A calibration is never guessed from batch sheets.");
        if (k.Method == "Linear" ? k.KgPerCm is not > 0 : k.Method != "Table" || k.Points is not { Count: >= 2 } || k.Points.Select(p => p.Cm).Distinct().Count() != k.Points.Count || k.Points.Any(p => p.Cm < 0 || p.Kg < 0)) return BadRequest("Linear needs kg per cm; Table needs at least two distinct level points.");
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction();
        var t = TankOf(db, code, tx); if (t is null) return NotFound();
        var v = db.ExecuteScalar<int>("SELECT ISNULL(MAX(Version),0)+1 FROM PpcB135TankCalibration WITH(UPDLOCK,HOLDLOCK) WHERE TankId=@id", new { id = t.Value.Id }, tx);
        var id = db.ExecuteScalar<int>("INSERT PpcB135TankCalibration(TankId,Version,Method,KgPerCm,Points,Source,CreatedBy) OUTPUT INSERTED.Id VALUES(@tank,@v,@Method,@KgPerCm,@pts,@Source,@me)", new { tank = t.Value.Id, v, k.Method, k.KgPerCm, pts = k.Points is null ? null : JsonSerializer.Serialize(k.Points, Web), k.Source, me = Me }, tx);
        Audit(db, tx, "Calibration", id, "draft", $"{code} v{v}"); tx.Commit(); return Ok(new { id, version = v });
    }

    [HttpPost("tanks/{code}/calibration/{id:int}/approve"), RequirePermission("PPC.Edit")]
    public IActionResult ApproveCalibration(string code, int id)
    {
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction();
        var t = TankOf(db, code, tx); if (t is null) return NotFound();
        var by = db.ExecuteScalar<string?>("SELECT CreatedBy FROM PpcB135TankCalibration WHERE Id=@id AND TankId=@tank AND Status='Draft'", new { id, tank = t.Value.Id }, tx);
        if (by is null) return Conflict("Only a draft calibration can be approved.");
        if (string.Equals(by, Me, StringComparison.OrdinalIgnoreCase)) return BadRequest("A calibration must be approved by someone other than its author.");
        db.Execute("UPDATE PpcB135TankCalibration SET Status='Retired' WHERE TankId=@tank AND Status='Approved'", new { tank = t.Value.Id }, tx);
        db.Execute("UPDATE PpcB135TankCalibration SET Status='Approved',ApprovedBy=@me,ApprovedAt=SYSUTCDATETIME() WHERE Id=@id", new { me = Me, id }, tx);
        Audit(db, tx, "Calibration", id, "approve", code); tx.Commit(); return Ok();
    }

    // ============================================================ mass balance (recovery, recycle, loss)
    [HttpGet("balance/{order:int}")]
    public IActionResult Balance(int order, [FromQuery] decimal tolerancePct = 2m)
    {
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        var rows = db.Query("SELECT Id id,Stage stage,Direction direction,Category category,MassKg massKg,Basis basis,SourceRef sourceRef,LinkedWorkOrderId linkedWorkOrderId,Status status,CreatedBy createdBy FROM PpcB135Balance WHERE WorkOrderId=@order AND CompanyCode=@c AND Status<>'Voided' ORDER BY Stage,Id", new { order, c = Company }).ToList();
        var stages = rows.GroupBy(r => (string)r.stage).Select(g =>
        {
            decimal Sum(string d) => g.Where(r => r.direction == d && r.status == "Active").Sum(r => (decimal)r.massKg);
            decimal Unv(string d) => g.Where(r => r.direction == d && r.status == "Unverified").Sum(r => (decimal)r.massKg);
            var input = Sum("Input"); var outs = Sum("Output"); var loss = Sum("Loss"); var recycle = Sum("Recycle");
            var diff = input - (outs + loss + recycle);
            return new { stage = g.Key, inputKg = input, outputKg = outs, lossKg = loss, recycleKg = recycle, unverifiedKg = Unv("Input") + Unv("Output") + Unv("Loss") + Unv("Recycle"), unaccountedKg = diff, closed = input > 0 && Math.Abs(diff) <= input * tolerancePct / 100m, tolerancePct };
        }).ToList();
        var recycleLinks = rows.Where(r => r.direction == "Recycle" && r.linkedWorkOrderId != null).Select(r => new { r.id, r.category, r.massKg, to = r.linkedWorkOrderId });
        return Ok(new { rows, stages, recycleLinks, note = "Only Active rows count. Unverified rows (for example handwritten sheet totals) are shown but are not used to close a stage. Stage totals do not add up across stages because one stage output is the next stage input." });
    }

    public record BalanceIn(Guid Key, string Stage, string Direction, string Category, decimal MassKg, string? Basis, string? SourceRef, int? LinkedWorkOrderId, bool Unverified);
    [HttpPost("balance/{order:int}"), RequirePermission("PPC.Edit")]
    public IActionResult AddBalance(int order, [FromBody] BalanceIn b)
    {
        if (b.Key == Guid.Empty || string.IsNullOrWhiteSpace(b.Stage) || string.IsNullOrWhiteSpace(b.Category) || b.Direction is not ("Input" or "Output" or "Loss" or "Recycle") || b.MassKg < 0 || b.MassKg > 100_000_000 || decimal.Round(b.MassKg, 3) != b.MassKg) return BadRequest("Check the stage, direction, category and mass.");
        var basis = b.Basis ?? "Reference"; if (basis is not ("Measured" or "Allocated" or "Reference" or "Derived")) return BadRequest("Basis must be Measured, Allocated, Reference or Derived.");
        if (b.Direction == "Recycle" && b.LinkedWorkOrderId is null) return BadRequest("A recycle or recovery row must name the work order that receives it, so the material stays traceable.");
        using var db = portal.CreateConnection(); db.Open(); using var tx = db.BeginTransaction();
        if (!OwnsOrder(db, order, tx)) return NotFound();
        if (b.LinkedWorkOrderId is { } l && (l == order || !OwnsOrder(db, l, tx))) return BadRequest("Link a different work order of this company.");
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Balance WHERE CompanyCode=@c AND RequestKey=@k", new { c = Company, k = b.Key }, tx) > 0) return Ok();
        var status = b.Unverified || basis == "Reference" ? "Unverified" : "Active";
        var id = db.ExecuteScalar<int>("INSERT PpcB135Balance(CompanyCode,WorkOrderId,Stage,Direction,Category,MassKg,Basis,SourceRef,LinkedWorkOrderId,RequestKey,Status,CreatedBy) OUTPUT INSERTED.Id VALUES(@c,@order,@Stage,@Direction,@Category,@MassKg,@basis,@SourceRef,@LinkedWorkOrderId,@Key,@status,@me)", new { c = Company, order, b.Stage, b.Direction, b.Category, b.MassKg, basis, b.SourceRef, b.LinkedWorkOrderId, b.Key, status, me = Me }, tx);
        Audit(db, tx, "Balance", id, "add", $"{b.Stage} {b.Direction} {b.Category} {b.MassKg}"); tx.Commit(); return Ok(new { id, status });
    }

    // ============================================================ release hold, costing, BMR
    [HttpGet("release/{order:int}")]
    public IActionResult Release(int order)
    {
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        var blockers = new List<string> { "Production release is switched off in this demonstration." };
        var qc = db.Query<string>("SELECT Status FROM PpcB135QcRequest WHERE WorkOrderId=@order AND CompanyCode=@c", new { order, c = Company }).ToList();
        if (qc.Count == 0) blockers.Add("No QC sample request exists for this work order.");
        else if (qc.Any(s => s is not "Approved")) blockers.Add($"{qc.Count(s => s is not "Approved")} QC request(s) are not approved.");
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135SourcePage WHERE CompanyCode=@c AND Status='Unverified' AND DuplicateOf IS NULL", new { c = Company }) > 0) blockers.Add("Transcribed source pages are still unverified.");
        var bal = db.Query<(int N, int Active)>("SELECT COUNT(*),SUM(CASE WHEN Status='Active' THEN 1 ELSE 0 END) FROM PpcB135Balance WHERE WorkOrderId=@order AND CompanyCode=@c AND Status<>'Voided'", new { order, c = Company }).Single();
        if (bal.N == 0 || bal.Active == 0) blockers.Add("No verified mass balance has been recorded.");
        var a2 = new { order, c = Company };
        var openDev = db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Deviation WHERE WorkOrderId=@order AND CompanyCode=@c AND Status<>'Closed'", a2);
        if (openDev > 0) blockers.Add($"{openDev} process deviation(s) are not closed.");
        var cards = db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcJobCards WHERE WorkOrderId=@order AND CompanyCode=@c AND Status<>'Cancelled'", a2);
        var sigCards = db.ExecuteScalar<int>("SELECT COUNT(DISTINCT JobCardId) FROM PpcB135Signoff WHERE WorkOrderId=@order AND CompanyCode=@c AND Status='Active' AND Role='Supervisor'", a2);
        if (cards > 0 && sigCards < cards) blockers.Add($"{cards - sigCards} job card(s) lack an operator-and-supervisor e-signature.");
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Signoff WHERE WorkOrderId=@order AND CompanyCode=@c AND Status='Active' AND Role='QA'", a2) == 0) blockers.Add("QA has not signed the batch record.");
        var olf = db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Olfactory WHERE WorkOrderId=@order AND CompanyCode=@c", a2);
        var olfOk = db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Olfactory WHERE WorkOrderId=@order AND CompanyCode=@c AND Status='Approved' AND FrozenAt IS NOT NULL", a2);
        if (olf == 0) blockers.Add("No olfactory evaluation recorded."); else if (olfOk == 0) blockers.Add("No olfactory evaluation is panel-approved and frozen.");
        var dtOpen = db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcJobCardTimeLogs t JOIN PpcJobCards j ON j.Id=t.JobCardId LEFT JOIN PpcB135DowntimeClass d ON d.TimeLogId=t.Id WHERE j.WorkOrderId=@order AND j.CompanyCode=@c AND t.Kind='Downtime' AND (d.Id IS NULL OR d.Status='CapaOpen')", a2);
        if (dtOpen > 0) blockers.Add($"{dtOpen} downtime record(s) are unclassified or have an open CAPA.");
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Handover WHERE WorkOrderId=@order AND CompanyCode=@c AND AckAt IS NULL", a2) > 0) blockers.Add("A shift handover has not been acknowledged.");
        var late = IntervalRows(db, Company, order, DateTimeOffset.UtcNow).Count(r => r.Alert);
        if (late > 0) blockers.Add($"{late} running job card(s) have a missed interval reading.");
        return Ok(new { releaseAllowed = false, blockers, note = "External ERP posting, messaging and release stay disabled for the demonstration." });
    }

    [HttpGet("costing/{order:int}")]
    public async Task<IActionResult> Costing(int order, [FromServices] MaterialService materials)
    {
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        var ppc = await materials.CostingAsync(Company, order);
        var manual = db.Query<(string Detail, string Kind)>("SELECT Detail,Kind FROM PpcBatch135Log WHERE WorkOrderId=@order AND CompanyCode=@c AND Kind IN('Cost','Released kg')", new { order, c = Company })
            .Select(x => (Kind: x.Kind, Doc: JsonSerializer.Deserialize<JsonElement>(x.Detail))).ToList();
        decimal releasedKg = manual.Where(x => x.Kind == "Released kg").Sum(x => x.Doc.GetProperty("qty").GetDecimal());
        var manualByCat = manual.Where(x => x.Kind == "Cost").GroupBy(x => x.Doc.GetProperty("category").GetString() ?? "").ToDictionary(g => g.Key, g => g.Sum(x => x.Doc.GetProperty("qty").GetDecimal() * x.Doc.GetProperty("rate").GetDecimal() * (x.Doc.GetProperty("category").GetString() == "Credit" ? -1 : 1)));
        var lines = new List<object>(); var missing = new List<string>(); var warnings = new List<string>(); decimal total = 0; bool complete = true;
        foreach (var c in ppc.Categories ?? new())
        {
            var name = c.Name switch { "Machine" => "Equipment", "Material" => "Materials", var n => n };
            var manualAmt = manualByCat.GetValueOrDefault(name);
            decimal? use = c.Actual; string source = "PPC actuals";
            if (c.Actual is null || (c.Actual == 0 && manualAmt != 0)) { use = manualByCat.ContainsKey(name) ? manualAmt : null; source = use is null ? "missing" : "manual allocation"; }
            else if (manualAmt != 0) warnings.Add($"{name}: both PPC actuals ({c.Actual:0.##}) and a manual allocation ({manualAmt:0.##}) exist; only the PPC actual is counted to avoid double counting.");
            if (use is null) { complete = false; missing.Add($"{name}: " + (c.Missing.Count > 0 ? "rate missing for " + string.Join(", ", c.Missing.Take(5)) : "no actual consumption/time and no manual allocation")); } else total += use.Value;
            lines.Add(new { category = name, planned = c.Planned, ppcActual = c.Actual, manualAllocation = manualByCat.ContainsKey(name) ? manualAmt : (decimal?)null, counted = use, source });
        }
        foreach (var k in new[] { "Utilities", "Credit" }.Where(manualByCat.ContainsKey))
        { total += manualByCat[k]; lines.Add(new { category = k, planned = (decimal?)null, ppcActual = (decimal?)null, manualAllocation = (decimal?)manualByCat[k], counted = (decimal?)manualByCat[k], source = "manual allocation" }); }
        if (!manualByCat.ContainsKey("Utilities")) { complete = false; missing.Add("Utilities: no allocation entered."); }
        if (releasedKg <= 0) { complete = false; missing.Add("Released kg: none recorded, so no cost per kg."); }
        var time = db.Query("SELECT t.Kind kind,ISNULL(d.Class,CASE WHEN t.Kind='Work' THEN 'Productive' ELSE 'Unclassified' END) cls,CAST(SUM(DATEDIFF(SECOND,t.StartedAt,ISNULL(t.EndedAt,SYSUTCDATETIME())))/3600.0 AS decimal(12,2)) hours FROM PpcJobCardTimeLogs t JOIN PpcJobCards j ON j.Id=t.JobCardId LEFT JOIN PpcB135DowntimeClass d ON d.TimeLogId=t.Id WHERE j.WorkOrderId=@order AND j.CompanyCode=@c GROUP BY t.Kind,ISNULL(d.Class,CASE WHEN t.Kind='Work' THEN 'Productive' ELSE 'Unclassified' END)", new { order, c = Company }).ToList();
        var unclassified = time.Where(x => (string)x.cls == "Unclassified").Sum(x => (decimal)x.hours);
        if (unclassified > 0) warnings.Add($"{unclassified:0.##} h of downtime is unclassified. Equipment and labour cost use closed work time only, so this idle time is not costed; classify it so the loss can be reviewed.");
        var lossKg = db.ExecuteScalar<decimal?>("SELECT SUM(MassKg) FROM PpcB135Balance WHERE WorkOrderId=@order AND CompanyCode=@c AND Status='Active' AND Category LIKE '%oss%'", new { order, c = Company });
        return Ok(new { time, lossKg, lines, total, releasedKg, perKg = complete && releasedKg > 0 ? Math.Round(total / releasedKg, 4) : (decimal?)null, complete, missing, warnings, ppcNotes = ppc.Notes, calculation = ppc.Calculation, note = "Portal estimate. Posts nothing to SAP or ERPNext. Material, equipment, labour and overhead come from approved PPC usage and workstation rates; utilities and credits are manual allocations." });
    }

    [HttpGet("bmr/{order:int}")]
    public IActionResult Bmr(int order)
    {
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        var args = new { order, c = Company };
        return Ok(new
        {
            order = db.QuerySingle("SELECT Id id,'WO-'+RIGHT('000000'+CAST(Id AS varchar(10)),6) number,ItemCode itemCode,ItemName itemName,Quantity quantity,Status status,BomCode bomCode,BomVersion bomVersion,BomSnapshot bomSnapshot,CreatedBy createdBy,CreatedAt createdAt FROM PpcWorkOrders WHERE Id=@order AND CompanyCode=@c", args),
            materials = db.Query("SELECT ItemCode itemCode,ItemName itemName,Uom uom,RequiredQty requiredQty,OperationSeq operationSeq FROM PpcWorkOrderMaterials WHERE WorkOrderId=@order ORDER BY OperationSeq,Id", args),
            operations = db.Query("SELECT o.Sequence sequence,o.OperationName operationName,o.WorkstationName workstationName,c.Id jobCard,c.Status status FROM PpcWorkOrderOperations o LEFT JOIN PpcJobCards c ON c.OperationRowId=o.Id WHERE o.WorkOrderId=@order ORDER BY o.Sequence", args),
            log = db.Query("SELECT Id id,JobCardId jobCard,EventTime eventTime,Actor actor,Kind kind,Detail detail,FileType evidence FROM PpcBatch135Log WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id", args),
            qc = db.Query("SELECT Id id,SampleName sampleName,Stage stage,Analysis analysis,Status status,Results results,SpecRevision specRevision,Disposition disposition,RequestedBy requestedBy,ResultedBy resultedBy,ApprovedBy approvedBy,ApprovedAt approvedAt FROM PpcB135QcRequest WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id", args),
            balance = db.Query("SELECT Stage stage,Direction direction,Category category,MassKg massKg,Basis basis,Status status,LinkedWorkOrderId linkedWorkOrderId FROM PpcB135Balance WHERE WorkOrderId=@order AND CompanyCode=@c AND Status<>'Voided' ORDER BY Stage,Id", args),
            tankMovements = db.Query("SELECT t.Code tank,e.EventTime eventTime,e.Kind kind,e.MassKg massKg,e.Lot lot,e.Destination destination,e.TransferRef transferRef,e.Status status FROM PpcB135TankEvent e JOIN PpcB135Tank t ON t.Id=e.TankId WHERE e.WorkOrderId=@order AND e.CompanyCode=@c AND e.Status<>'Voided' ORDER BY e.EventTime", args),
            audit = db.Query("SELECT TOP 200 Entity entity,EntityId entityId,Action action,Actor actor,Detail detail,At at FROM PpcB135Audit WHERE CompanyCode=@c ORDER BY Id DESC", args),
            signoffs = db.Query("SELECT JobCardId jobCardId,Role role,Statement statement,SignedBy signedBy,SignedAt signedAt,Status status FROM PpcB135Signoff WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id", args),
            deviations = db.Query("SELECT Id id,DevType devType,Severity severity,Description description,Status status,RaisedBy raisedBy,QaDecisionBy qaDecisionBy,RootCause rootCause,Capa capa FROM PpcB135Deviation WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id", args),
            olfactory = db.Query("SELECT FractionRef fractionRef,Verdict verdict,EvaluatedBy evaluatedBy,Status status,PanelBy panelBy,FrozenAt frozenAt FROM PpcB135Olfactory WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id", args),
            downtime = db.Query("SELECT t.JobCardId jobCardId,t.StartedAt startedAt,t.Reason reason,d.Class class,d.Status status,d.RootCause rootCause,d.Capa capa FROM PpcJobCardTimeLogs t JOIN PpcJobCards j ON j.Id=t.JobCardId LEFT JOIN PpcB135DowntimeClass d ON d.TimeLogId=t.Id WHERE j.WorkOrderId=@order AND j.CompanyCode=@c AND t.Kind='Downtime' ORDER BY t.StartedAt", args),
            handovers = db.Query("SELECT Shift shift,FromUser fromUser,FromAt fromAt,Notes notes,ToUser toUser,AckAt ackAt FROM PpcB135Handover WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id", args),
            generatedAt = DateTimeOffset.UtcNow,
            generatedBy = Me,
            note = "Draft batch manufacturing record assembled from portal records. Entries from handwritten scans are flagged Unverified until a reviewer verifies them. Not an approved record."
        });
    }

    // ============================================================ DPR, factory report, target vs actual
    [HttpGet("reports/dpr")]
    public IActionResult Dpr([FromQuery] DateOnly? date = null)
    {
        var day = date ?? DateOnly.FromDateTime(DateTime.Today);
        using var db = portal.CreateConnection();
        var a = new { c = Company, day = day.ToDateTime(TimeOnly.MinValue) };
        return Ok(new
        {
            date = day,
            newBatches = db.Query("SELECT w.Id id,'WO-'+RIGHT('000000'+CAST(w.Id AS varchar(10)),6) workOrder,w.ItemName product,w.Quantity batchSize,w.StartedAt startedAt,w.Status status FROM PpcWorkOrders w WHERE w.CompanyCode=@c AND CAST(w.StartedAt AS date)=@day ORDER BY w.StartedAt", a),
            inProcess = db.Query(@"SELECT w.Id id,'WO-'+RIGHT('000000'+CAST(w.Id AS varchar(10)),6) workOrder,w.ItemName product,w.Quantity batchSize,w.Status status,
                (SELECT TOP 1 o.OperationName+' / '+o.WorkstationName FROM PpcJobCards c JOIN PpcWorkOrderOperations o ON o.Id=c.OperationRowId WHERE c.WorkOrderId=w.Id AND c.Status IN('InProgress','In Progress','Started') ORDER BY o.Sequence) currentStage
                FROM PpcWorkOrders w WHERE w.CompanyCode=@c AND w.Status IN('InProgress','In Progress','Started','Released') ORDER BY w.Id", a),
            completed = db.Query("SELECT w.Id id,'WO-'+RIGHT('000000'+CAST(w.Id AS varchar(10)),6) workOrder,w.ItemName product,w.Quantity plannedQty,ISNULL((SELECT SUM(r.Quantity) FROM PpcFinishedGoodsReceipts r WHERE r.WorkOrderId=w.Id AND r.Status='Posted'),0) receivedKg,w.CompletedAt completedAt FROM PpcWorkOrders w WHERE w.CompanyCode=@c AND CAST(w.CompletedAt AS date)=@day", a),
            breakdowns = db.Query("SELECT t.JobCardId jobCard,s.Name equipment,t.StartedAt startedAt,t.EndedAt endedAt,t.Reason reason,DATEDIFF(MINUTE,t.StartedAt,ISNULL(t.EndedAt,SYSUTCDATETIME())) minutes,ISNULL(d.Class,'Unclassified') class,d.RootCause rootCause,d.Capa capa FROM PpcJobCardTimeLogs t JOIN PpcJobCards c ON c.Id=t.JobCardId LEFT JOIN PpcWorkstations s ON s.Id=c.WorkstationId LEFT JOIN PpcB135DowntimeClass d ON d.TimeLogId=t.Id WHERE t.CompanyCode=@c AND t.Kind='Downtime' AND CAST(t.StartedAt AS date)=@day", a),
            note = "Daily Production & Break Down report (layout of DPR 22.1.2026.xlsx), built from portal records. Columns the portal has no data for (GC result, remarks) are left empty, not estimated."
        });
    }

    [HttpGet("reports/factory")]
    public IActionResult Factory([FromQuery] DateOnly from, [FromQuery] DateOnly to)
    {
        if (to < from || to.DayNumber - from.DayNumber > 92) return BadRequest("Choose a period of up to 92 days.");
        using var db = portal.CreateConnection();
        var a = new { c = Company, from = from.ToDateTime(TimeOnly.MinValue), to = to.ToDateTime(TimeOnly.MinValue) };
        return Ok(new
        {
            from, to,
            materialMovement = db.Query(@"SELECT ItemCode itemCode,MAX(ItemName) itemName,MAX(Uom) uom,
                SUM(CASE WHEN MovementType='Transfer' THEN Quantity ELSE 0 END) transferred,SUM(CASE WHEN MovementType='Issue' THEN Quantity ELSE 0 END) issued,
                SUM(CASE WHEN MovementType='Consumption' THEN Quantity ELSE 0 END) consumed,SUM(CASE WHEN MovementType='Return' THEN Quantity ELSE 0 END) returned
                FROM PpcMaterialMovements WHERE CompanyCode=@c AND Status='Posted' AND MovementDate>=@from AND MovementDate<DATEADD(DAY,1,@to) GROUP BY ItemCode ORDER BY ItemCode", a),
            production = db.Query("SELECT ItemCode itemCode,SUM(Quantity) producedKg,SUM(ISNULL(ProcessLossQty,0)) lossKg,COUNT(*) receipts FROM PpcFinishedGoodsReceipts WHERE CompanyCode=@c AND Status='Posted' AND ReceiptDate>=@from AND ReceiptDate<=@to GROUP BY ItemCode", a),
            downtime = db.Query("SELECT s.Name equipment,ISNULL(d.Class,'Unclassified') class,SUM(DATEDIFF(MINUTE,t.StartedAt,ISNULL(t.EndedAt,SYSUTCDATETIME()))) minutes FROM PpcJobCardTimeLogs t JOIN PpcJobCards c ON c.Id=t.JobCardId LEFT JOIN PpcWorkstations s ON s.Id=c.WorkstationId LEFT JOIN PpcB135DowntimeClass d ON d.TimeLogId=t.Id WHERE t.CompanyCode=@c AND t.Kind='Downtime' AND t.StartedAt>=@from AND t.StartedAt<DATEADD(DAY,1,@to) GROUP BY s.Name,ISNULL(d.Class,'Unclassified')", a),
            note = "Opening/closing balances and purchases come from SAP in the source workbook and are not recomputed here; this shows portal-recorded movements only."
        });
    }

    [HttpGet("reports/target")]
    public IActionResult Target([FromQuery] int year, [FromQuery] int month)
    {
        if (year < 2020 || year > 2100 || month is < 1 or > 12) return BadRequest("Check the month.");
        var from = new DateTime(year, month, 1); var to = from.AddMonths(1);
        using var db = portal.CreateConnection();
        var a = new { c = Company, from, to };
        var planned = db.Query("SELECT l.ItemCode itemCode,l.ItemName itemName,l.Quantity qty,l.PlannedEnd at FROM PpcPlanLines l JOIN PpcPlans p ON p.Id=l.PlanId WHERE p.CompanyCode=@c AND l.PlannedEnd>=@from AND l.PlannedEnd<@to", a).ToList();
        var receipts = db.Query("SELECT ItemCode itemCode,Quantity qty,ReceiptDate at FROM PpcFinishedGoodsReceipts WHERE CompanyCode=@c AND Status='Posted' AND ReceiptDate>=@from AND ReceiptDate<@to", a).ToList();
        // Weeks follow the Production Plan sheet: 1-7, 8-15, 16-23, 24-end of month.
        static int Week(DateTime d) => d.Day <= 7 ? 1 : d.Day <= 15 ? 2 : d.Day <= 23 ? 3 : 4;
        var codes = planned.Select(p => (string)p.itemCode).Concat(receipts.Select(r => (string)r.itemCode)).Distinct().ToList();
        var all = codes.Select(code =>
        {
            var pl = planned.Where(p => (string)p.itemCode == code).ToList(); var rc = receipts.Where(r => (string)r.itemCode == code).ToList();
            decimal plannedQty = pl.Sum(p => (decimal)p.qty), actualQty = rc.Sum(r => (decimal)r.qty);
            var weeks = Enumerable.Range(1, 4).Select(w => new { week = w, target = pl.Where(p => Week((DateTime)p.at) == w).Sum(p => (decimal)p.qty), actual = rc.Where(r => Week((DateTime)r.at) == w).Sum(r => (decimal)r.qty) }).ToList();
            return new { itemCode = code, itemName = pl.Select(p => (string)p.itemName).FirstOrDefault(), plannedQty, actualQty, variance = actualQty - plannedQty, achievementPct = plannedQty > 0 ? Math.Round(actualQty / plannedQty * 100, 1) : (decimal?)null, weeks, hasPlan = pl.Count > 0 };
        }).ToList();
        var items = all.Where(x => x.hasPlan).ToList();
        var unplanned = all.Where(x => !x.hasPlan).Select(x => new { x.itemCode, x.actualQty });
        return Ok(new { year, month, items, unplanned, note = "Target vs actual from portal production plans and posted finished-goods receipts. Items with no plan line appear as unplanned." });
    }
}
