using System.Security.Cryptography;
using System.Text;
using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Controllers;

/// <summary>
/// Batch 135 quality records (portal demo only): electronic sign-off with password re-entry, process deviations with QA decision and CAPA,
/// olfactory evaluation with panel approval, downtime classification with root cause and CAPA, and additional intermediate tanks.
/// Every approval needs a different person from the one who raised or entered the record. Nothing here posts to SAP/ERPNext or releases production.
/// </summary>
[Route("api/ppc/b135")]
public sealed class Batch135QualityController(IPortalConnectionFactory portal, IAdminService admin, LoginAttemptTracker attempts) : PpcMasterControllerBase
{
    void Audit(System.Data.IDbConnection db, string entity, int? id, string action, string? detail) =>
        db.Execute("INSERT PpcB135Audit(CompanyCode,Entity,EntityId,Action,Actor,Detail) VALUES(@c,@entity,@id,@action,@me,@detail)", new { c = Company, entity, id, action, me = Me, detail });
    bool OwnsOrder(System.Data.IDbConnection db, int order) => db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcWorkOrders WHERE Id=@order AND CompanyCode=@c", new { order, c = Company }) == 1;
    bool OwnsCard(System.Data.IDbConnection db, int order, int? card) => card is null || db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcJobCards WHERE Id=@card AND WorkOrderId=@order AND CompanyCode=@c", new { card, order, c = Company }) == 1;
    static string Same(string? a, string? b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase) ? "x" : "";
    static string? Clip(string? s, int n) => string.IsNullOrWhiteSpace(s) ? null : s.Trim().Length > n ? s.Trim()[..n] : s.Trim();

    // ---------------------------------------------------------------- e-signature
    /// <summary>Hash of the records a signature covers: a job card (readings, time logs) or the whole order (log, QC, balance, deviations).</summary>
    string Snapshot(System.Data.IDbConnection db, int order, int? card, out string note, System.Data.IDbTransaction? tx = null)
    {
        var a = new { order, card, c = Company };
        var parts = new List<string>();
        var log = db.Query<(int Id, string Detail)>("SELECT Id,Detail FROM PpcBatch135Log WHERE WorkOrderId=@order AND CompanyCode=@c AND (@card IS NULL OR JobCardId=@card) ORDER BY Id", a, tx).ToList();
        parts.AddRange(log.Select(x => $"L{x.Id}:{x.Detail}"));
        var tl = db.Query<(int Id, string Kind, DateTime S, DateTime? E, string? R)>("SELECT t.Id,t.Kind,t.StartedAt,t.EndedAt,t.Reason FROM PpcJobCardTimeLogs t JOIN PpcJobCards j ON j.Id=t.JobCardId WHERE j.WorkOrderId=@order AND j.CompanyCode=@c AND (@card IS NULL OR j.Id=@card) ORDER BY t.Id", a, tx).ToList();
        parts.AddRange(tl.Select(x => $"T{x.Id}:{x.Kind}:{x.S:O}:{x.E:O}:{x.R}"));
        if (card is null)
        {
            parts.AddRange(db.Query<string>("SELECT CONCAT('Q',Id,':',Status,':',Results) FROM PpcB135QcRequest WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id", a, tx));
            parts.AddRange(db.Query<string>("SELECT CONCAT('B',Id,':',Stage,Direction,Category,MassKg,Status) FROM PpcB135Balance WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id", a, tx));
            parts.AddRange(db.Query<string>("SELECT CONCAT('D',Id,':',Status,':',Severity) FROM PpcB135Deviation WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id", a, tx));
        }
        note = $"{log.Count} log entries, {tl.Count} time logs";
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join("\n", parts)))).ToLowerInvariant();
    }

    [HttpGet("signoffs/{order:int}")]
    public IActionResult Signoffs(int order)
    {
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        var rows = db.Query("SELECT Id id,JobCardId jobCardId,Role role,Statement statement,SnapshotHash hash,SnapshotNote snapshotNote,SignedBy signedBy,SignedAt signedAt,Status status,RevokedBy revokedBy,RevokedAt revokedAt,RevokeReason revokeReason FROM PpcB135Signoff WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id", new { order, c = Company }).ToList();
        var cards = db.Query("SELECT c.Id id,c.Status status,o.Sequence sequence,o.OperationName operationName FROM PpcJobCards c LEFT JOIN PpcWorkOrderOperations o ON o.Id=c.OperationRowId WHERE c.WorkOrderId=@order AND c.CompanyCode=@c ORDER BY o.Sequence,c.Id", new { order, c = Company }).ToList();
        var current = new Dictionary<int, string>(); string wo = Snapshot(db, order, null, out _);
        foreach (var c in cards) current[(int)c.id] = Snapshot(db, order, (int)c.id, out _);
        var list = rows.Select(r => new { r.id, r.jobCardId, r.role, r.statement, r.snapshotNote, r.signedBy, r.signedAt, r.status, r.revokedBy, r.revokeReason,
            stale = r.status == "Active" && (string)r.hash != (r.jobCardId is null ? wo : current.GetValueOrDefault((int)r.jobCardId))
        }).ToList();
        return Ok(new { cards, signoffs = list, note = "Signing needs your password again. A signature turns Stale when any covered record changes afterwards. Supervisor must be a different person from the operator; QA a third person." });
    }

    public record SignIn(int? JobCardId, string Role, string Password, string? Statement);
    [HttpPost("signoffs/{order:int}"), RequirePermission("PPC.Edit")]
    public async Task<IActionResult> Sign(int order, [FromBody] SignIn s)
    {
        if (s.Role is not ("Operator" or "Supervisor" or "QA")) return BadRequest("Role must be Operator, Supervisor or QA.");
        if (s.Role != "QA" && s.JobCardId is null) return BadRequest("Operator and supervisor sign a job card.");
        if (s.Role == "QA" && s.JobCardId is not null) return BadRequest("QA signs the whole work order.");
        if (attempts.MinutesLocked(Me) > 0) return StatusCode(429, "Too many failed attempts. Try again later.");
        var user = await admin.GetUserByUsernameAsync(Me);
        if (user is null || !user.IsActive || !PasswordHasher.Verify(s.Password ?? "", user.PasswordHash)) { attempts.RecordFailure(Me); return BadRequest("Your password is not correct."); }
        using var db = portal.CreateConnection(); db.Open();
        if (!OwnsOrder(db, order) || !OwnsCard(db, order, s.JobCardId)) return NotFound();
        using var tx = db.BeginTransaction(System.Data.IsolationLevel.Serializable);
        if (s.JobCardId is { } cid && db.ExecuteScalar<string>("SELECT Status FROM PpcJobCards WHERE Id=@cid", new { cid }, tx) == "Cancelled") return Conflict("This job card is cancelled.");
        var scope = new { order, card = s.JobCardId, c = Company };
        var active = db.Query<(string Role, string SignedBy)>("SELECT Role,SignedBy FROM PpcB135Signoff WHERE WorkOrderId=@order AND CompanyCode=@c AND ISNULL(JobCardId,0)=ISNULL(@card,0) AND Status='Active'", scope, tx).ToList();
        if (active.Any(a => a.Role == s.Role)) return Conflict("That role has already signed this scope. Revoke first.");
        if (s.Role == "Supervisor" && !active.Any(a => a.Role == "Operator")) return Conflict("The operator must sign first.");
        if (s.Role == "QA")
        {
            var cards = db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcJobCards WHERE WorkOrderId=@order AND CompanyCode=@c AND Status<>'Cancelled'", scope, tx);
            var sup = db.ExecuteScalar<int>("SELECT COUNT(DISTINCT JobCardId) FROM PpcB135Signoff WHERE WorkOrderId=@order AND CompanyCode=@c AND Role='Supervisor' AND Status='Active'", scope, tx);
            if (cards == 0 || sup < cards) return Conflict("Every job card needs an active supervisor signature before QA signs.");
            if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Signoff WHERE WorkOrderId=@order AND CompanyCode=@c AND Status='Active' AND SignedBy=@me", new { order, c = Company, me = Me }, tx) > 0) return Conflict("QA must be a different person from the operators and supervisors who signed.");
        }
        if (active.Any(a => string.Equals(a.SignedBy, Me, StringComparison.OrdinalIgnoreCase))) return Conflict("A different person must sign this role.");
        var hash = Snapshot(db, order, s.JobCardId, out var note, tx);
        var meaning = Clip(s.Statement, 300) ?? s.Role switch { "Operator" => "I performed and recorded these operations.", "Supervisor" => "I reviewed these records and they are complete.", _ => "I reviewed the batch record, QC and deviations." };
        var id = db.ExecuteScalar<int>("INSERT PpcB135Signoff(CompanyCode,WorkOrderId,JobCardId,Role,Statement,SnapshotHash,SnapshotNote,SignedBy) OUTPUT INSERTED.Id VALUES(@c,@order,@card,@role,@meaning,@hash,@note,@me)",
            new { c = Company, order, card = s.JobCardId, role = s.Role, meaning, hash, note, me = Me }, tx);
        db.Execute("INSERT PpcB135Audit(CompanyCode,Entity,EntityId,Action,Actor,Detail) VALUES(@c,'Signoff',@id,@a,@me,@d)", new { c = Company, id, a = "sign:" + s.Role, me = Me, d = $"WO {order} card {s.JobCardId} {note}" }, tx);
        tx.Commit(); attempts.RecordSuccess(Me); return Ok(new { id });
    }

    public record RevokeIn(string Reason);
    [HttpPost("signoffs/{order:int}/{id:int}/revoke"), RequirePermission("PPC.Edit")]
    public IActionResult Revoke(int order, int id, [FromBody] RevokeIn r)
    {
        if (string.IsNullOrWhiteSpace(r.Reason)) return BadRequest("Give a reason.");
        using var db = portal.CreateConnection();
        var row = db.QueryFirstOrDefault<(int? JobCardId, string Role, string SignedBy, string Status)?>("SELECT JobCardId,Role,SignedBy,Status FROM PpcB135Signoff WHERE Id=@id AND WorkOrderId=@order AND CompanyCode=@c", new { id, order, c = Company });
        if (row is null) return NotFound();
        if (row.Value.Status != "Active") return Conflict("Already revoked.");
        if (!string.Equals(row.Value.SignedBy, Me, StringComparison.OrdinalIgnoreCase)) return StatusCode(403, "Only the person who signed can revoke. Ask them, or raise a deviation.");
        // A revoked operator signature also revokes the later ones that relied on it (supervisor on that card, QA on the order).
        var n = db.Execute(@"UPDATE PpcB135Signoff SET Status='Revoked',RevokedBy=@me,RevokedAt=SYSUTCDATETIME(),RevokeReason=@reason
            WHERE CompanyCode=@c AND WorkOrderId=@order AND Status='Active' AND (Id=@id OR Role='QA' OR (@role='Operator' AND JobCardId=@card AND Role='Supervisor'))",
            new { me = Me, reason = r.Reason.Trim(), c = Company, order, id, role = row.Value.Role, card = row.Value.JobCardId });
        Audit(db, "Signoff", id, "revoke", $"{n} signature(s): {r.Reason}"); return Ok(new { revoked = n });
    }

    // ---------------------------------------------------------------- deviations
    [HttpGet("deviations/{order:int}")]
    public IActionResult Deviations(int order)
    {
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        return Ok(db.Query("SELECT Id id,JobCardId jobCardId,DevType devType,Severity severity,Description description,ObservedValue observedValue,LimitText limitText,LimitSource limitSource,LogEntryId logEntryId,Status status,RaisedBy raisedBy,RaisedAt raisedAt,QaDecisionBy qaDecisionBy,QaDecisionAt qaDecisionAt,QaNote qaNote,RootCause rootCause,Capa capa,CapaOwner capaOwner,ClosedBy closedBy,ClosedAt closedAt,SopRevisionNeeded sopRevisionNeeded FROM PpcB135Deviation WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id DESC", new { order, c = Company }));
    }
    public record DevIn(int? JobCardId, string DevType, string Severity, string Description, string? ObservedValue, string? LimitText, string? LimitSource, int? LogEntryId);
    [HttpPost("deviations/{order:int}"), RequirePermission("PPC.Edit")]
    public IActionResult RaiseDeviation(int order, [FromBody] DevIn d)
    {
        if (d.DevType is not ("Temperature" or "Pressure" or "Time" or "Yield" or "Sensory" or "Other")) return BadRequest("Choose a deviation type.");
        if (d.Severity is not ("Minor" or "Major" or "Critical")) return BadRequest("Choose a severity.");
        if (string.IsNullOrWhiteSpace(d.Description)) return BadRequest("Describe what happened.");
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order) || !OwnsCard(db, order, d.JobCardId)) return NotFound();
        if (d.LogEntryId is { } le && db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcBatch135Log WHERE Id=@le AND WorkOrderId=@order AND CompanyCode=@c", new { le, order, c = Company }) == 0) return BadRequest("That log entry belongs to another order.");
        var id = db.ExecuteScalar<int>("INSERT PpcB135Deviation(CompanyCode,WorkOrderId,JobCardId,DevType,Severity,Description,ObservedValue,LimitText,LimitSource,LogEntryId,RaisedBy) OUTPUT INSERTED.Id VALUES(@c,@order,@JobCardId,@DevType,@Severity,@desc,@obs,@lim,@src,@LogEntryId,@me)",
            new { c = Company, order, d.JobCardId, d.DevType, d.Severity, desc = Clip(d.Description, 1000), obs = Clip(d.ObservedValue, 100), lim = Clip(d.LimitText, 200), src = Clip(d.LimitSource, 200), d.LogEntryId, me = Me });
        Audit(db, "Deviation", id, "raise", $"{d.DevType} {d.Severity}"); return Ok(new { id });
    }
    public record DecideIn(bool Approve, string? Note);
    [HttpPost("deviations/{order:int}/{id:int}/decide"), RequirePermission("PPC.Edit")]
    public IActionResult DecideDeviation(int order, int id, [FromBody] DecideIn d)
    {
        using var db = portal.CreateConnection();
        var r = db.QueryFirstOrDefault<(string Status, string RaisedBy)?>("SELECT Status,RaisedBy FROM PpcB135Deviation WHERE Id=@id AND WorkOrderId=@order AND CompanyCode=@c", new { id, order, c = Company });
        if (r is null) return NotFound(); if (r.Value.Status != "Open") return Conflict("Already decided.");
        if (string.Equals(r.Value.RaisedBy, Me, StringComparison.OrdinalIgnoreCase)) return StatusCode(403, "QA must be a different person from the one who raised the deviation.");
        if (!d.Approve && string.IsNullOrWhiteSpace(d.Note)) return BadRequest("Give a reason for rejecting.");
        db.Execute("UPDATE PpcB135Deviation SET Status=@s,QaDecisionBy=@me,QaDecisionAt=SYSUTCDATETIME(),QaNote=@n WHERE Id=@id", new { s = d.Approve ? "Approved" : "Rejected", me = Me, n = Clip(d.Note, 500), id });
        Audit(db, "Deviation", id, d.Approve ? "approve-continue" : "reject", d.Note); return Ok();
    }
    public record CapaIn(string RootCause, string Capa, string? Owner, bool SopRevisionNeeded);
    [HttpPost("deviations/{order:int}/{id:int}/capa"), RequirePermission("PPC.Edit")]
    public IActionResult DeviationCapa(int order, int id, [FromBody] CapaIn c)
    {
        if (string.IsNullOrWhiteSpace(c.RootCause) || string.IsNullOrWhiteSpace(c.Capa)) return BadRequest("Root cause and corrective/preventive action are both required.");
        using var db = portal.CreateConnection();
        var st = db.ExecuteScalar<string?>("SELECT Status FROM PpcB135Deviation WHERE Id=@id AND WorkOrderId=@order AND CompanyCode=@c", new { id, order, c = Company });
        if (st is null) return NotFound(); if (st == "Closed") return Conflict("Closed deviations are not edited.");
        db.Execute("UPDATE PpcB135Deviation SET RootCause=@rc,Capa=@capa,CapaOwner=@o,SopRevisionNeeded=@sop WHERE Id=@id", new { rc = Clip(c.RootCause, 1000), capa = Clip(c.Capa, 1000), o = Clip(c.Owner, 200), sop = c.SopRevisionNeeded, id });
        Audit(db, "Deviation", id, "capa", null); return Ok();
    }
    [HttpPost("deviations/{order:int}/{id:int}/close"), RequirePermission("PPC.Edit")]
    public IActionResult CloseDeviation(int order, int id)
    {
        using var db = portal.CreateConnection();
        var r = db.QueryFirstOrDefault<(string Status, string RaisedBy, string Severity, string? RootCause, string? Capa)?>("SELECT Status,RaisedBy,Severity,RootCause,Capa FROM PpcB135Deviation WHERE Id=@id AND WorkOrderId=@order AND CompanyCode=@c", new { id, order, c = Company });
        if (r is null) return NotFound();
        if (r.Value.Status is not ("Approved" or "Rejected")) return Conflict("QA must decide before it can be closed.");
        if (r.Value.Severity != "Minor" && (string.IsNullOrWhiteSpace(r.Value.RootCause) || string.IsNullOrWhiteSpace(r.Value.Capa))) return Conflict("Major and critical deviations need root cause and CAPA before closing.");
        if (string.Equals(r.Value.RaisedBy, Me, StringComparison.OrdinalIgnoreCase)) return StatusCode(403, "Closure by a different person from the one who raised it.");
        db.Execute("UPDATE PpcB135Deviation SET Status='Closed',ClosedBy=@me,ClosedAt=SYSUTCDATETIME() WHERE Id=@id", new { me = Me, id }); Audit(db, "Deviation", id, "close", null); return Ok();
    }

    // ---------------------------------------------------------------- olfactory
    [HttpGet("olfactory/{order:int}")]
    public IActionResult Olfactory(int order)
    {
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        return Ok(db.Query("SELECT Id id,JobCardId jobCardId,FractionRef fractionRef,QcRequestId qcRequestId,ReferenceSample referenceSample,Odour odour,Verdict verdict,EvaluatedBy evaluatedBy,EvaluatedAt evaluatedAt,Status status,PanelBy panelBy,PanelAt panelAt,PanelNote panelNote,FrozenAt frozenAt,FrozenBy frozenBy FROM PpcB135Olfactory WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id DESC", new { order, c = Company }));
    }
    public record OlfIn(int? JobCardId, string FractionRef, int? QcRequestId, string? ReferenceSample, string Odour, string Verdict);
    [HttpPost("olfactory/{order:int}"), RequirePermission("PPC.Edit")]
    public IActionResult Evaluate(int order, [FromBody] OlfIn o)
    {
        if (string.IsNullOrWhiteSpace(o.FractionRef) || string.IsNullOrWhiteSpace(o.Odour)) return BadRequest("Name the fraction and describe the odour.");
        if (o.Verdict is not ("Pass" or "Fail" or "Hold")) return BadRequest("Verdict must be Pass, Fail or Hold.");
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order) || !OwnsCard(db, order, o.JobCardId)) return NotFound();
        if (o.QcRequestId is { } q && db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135QcRequest WHERE Id=@q AND WorkOrderId=@order AND CompanyCode=@c", new { q, order, c = Company }) == 0) return BadRequest("That QC request belongs to another order.");
        var id = db.ExecuteScalar<int>("INSERT PpcB135Olfactory(CompanyCode,WorkOrderId,JobCardId,FractionRef,QcRequestId,ReferenceSample,Odour,Verdict,EvaluatedBy) OUTPUT INSERTED.Id VALUES(@c,@order,@JobCardId,@f,@QcRequestId,@rs,@od,@Verdict,@me)",
            new { c = Company, order, o.JobCardId, f = Clip(o.FractionRef, 100), o.QcRequestId, rs = Clip(o.ReferenceSample, 100), od = Clip(o.Odour, 500), o.Verdict, me = Me });
        Audit(db, "Olfactory", id, "evaluate", $"{o.FractionRef} {o.Verdict}"); return Ok(new { id });
    }
    [HttpPost("olfactory/{order:int}/{id:int}/decide"), RequirePermission("PPC.Edit")]
    public IActionResult PanelDecide(int order, int id, [FromBody] DecideIn d)
    {
        using var db = portal.CreateConnection();
        var r = db.QueryFirstOrDefault<(string Status, string By, string Verdict)?>("SELECT Status,EvaluatedBy,Verdict FROM PpcB135Olfactory WHERE Id=@id AND WorkOrderId=@order AND CompanyCode=@c", new { id, order, c = Company });
        if (r is null) return NotFound(); if (r.Value.Status != "Evaluated") return Conflict("Already decided.");
        if (string.Equals(r.Value.By, Me, StringComparison.OrdinalIgnoreCase)) return StatusCode(403, "Panel approval must come from a different person than the evaluator.");
        if (d.Approve && r.Value.Verdict != "Pass") return Conflict("A Fail or Hold evaluation cannot be approved. Record a new evaluation.");
        if (!d.Approve && string.IsNullOrWhiteSpace(d.Note)) return BadRequest("Give a reason for rejecting.");
        db.Execute("UPDATE PpcB135Olfactory SET Status=@s,PanelBy=@me,PanelAt=SYSUTCDATETIME(),PanelNote=@n WHERE Id=@id", new { s = d.Approve ? "Approved" : "Rejected", me = Me, n = Clip(d.Note, 500), id });
        Audit(db, "Olfactory", id, d.Approve ? "approve" : "reject", d.Note); return Ok();
    }
    [HttpPost("olfactory/{order:int}/{id:int}/freeze"), RequirePermission("PPC.Edit")]
    public IActionResult Freeze(int order, int id)
    {
        using var db = portal.CreateConnection();
        var r = db.QueryFirstOrDefault<(string Status, int? Qc, DateTime? Frozen)?>("SELECT Status,QcRequestId,FrozenAt FROM PpcB135Olfactory WHERE Id=@id AND WorkOrderId=@order AND CompanyCode=@c", new { id, order, c = Company });
        if (r is null) return NotFound(); if (r.Value.Frozen is not null) return Conflict("Already frozen.");
        if (r.Value.Status != "Approved") return Conflict("Only a panel-approved fraction can be frozen.");
        if (r.Value.Qc is { } q && db.ExecuteScalar<string>("SELECT Status FROM PpcB135QcRequest WHERE Id=@q", new { q }) != "Approved") return Conflict("The linked QC request is not approved.");
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Deviation WHERE WorkOrderId=@order AND CompanyCode=@c AND Status IN('Open','Rejected')", new { order, c = Company }) > 0) return Conflict("An open or rejected deviation blocks freezing.");
        db.Execute("UPDATE PpcB135Olfactory SET FrozenAt=SYSUTCDATETIME(),FrozenBy=@me WHERE Id=@id", new { me = Me, id }); Audit(db, "Olfactory", id, "freeze", null); return Ok();
    }

    // ---------------------------------------------------------------- downtime classification
    [HttpGet("downtime/{order:int}")]
    public IActionResult Downtime(int order)
    {
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        var rows = db.Query(@"SELECT t.Id timeLogId,t.JobCardId jobCardId,t.StartedAt startedAt,t.EndedAt endedAt,t.OperatorName operatorName,t.Reason reason,
              CAST(DATEDIFF(SECOND,t.StartedAt,ISNULL(t.EndedAt,SYSUTCDATETIME()))/60.0 AS decimal(12,1)) minutes,
              d.Class class,d.RootCause rootCause,d.Capa capa,d.CapaOwner capaOwner,d.CapaDue capaDue,d.Status status,d.ClassifiedBy classifiedBy,d.ClosedBy closedBy,d.EffectivenessNote effectivenessNote
            FROM PpcJobCardTimeLogs t JOIN PpcJobCards j ON j.Id=t.JobCardId LEFT JOIN PpcB135DowntimeClass d ON d.TimeLogId=t.Id
            WHERE j.WorkOrderId=@order AND j.CompanyCode=@c AND t.Kind='Downtime' ORDER BY t.StartedAt DESC", new { order, c = Company }).ToList();
        return Ok(new { rows, note = "Pauses recorded on job cards appear here. Classify each one; classes without root cause and CAPA stay open. Open (running) pauses count to now." });
    }
    public record ClassIn(string Class, string? RootCause, string? Capa, string? Owner, DateOnly? Due);
    [HttpPost("downtime/{order:int}/{timeLogId:int}/classify"), RequirePermission("PPC.Edit")]
    public IActionResult Classify(int order, int timeLogId, [FromBody] ClassIn c)
    {
        if (c.Class is not ("Mechanical" or "ProcessDeviation" or "RmQuality" or "UtilityFailure" or "Manpower" or "Cleaning" or "Idle" or "Planned")) return BadRequest("Choose a downtime class.");
        using var db = portal.CreateConnection();
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcJobCardTimeLogs t JOIN PpcJobCards j ON j.Id=t.JobCardId WHERE t.Id=@timeLogId AND t.Kind='Downtime' AND j.WorkOrderId=@order AND j.CompanyCode=@c", new { timeLogId, order, c = Company }) == 0) return NotFound();
        var needsCapa = c.Class is "Mechanical" or "ProcessDeviation" or "RmQuality" or "UtilityFailure" or "Manpower";
        if (needsCapa && (string.IsNullOrWhiteSpace(c.RootCause) || string.IsNullOrWhiteSpace(c.Capa))) return BadRequest("This class needs a root cause and a corrective/preventive action.");
        var status = needsCapa ? "CapaOpen" : "Closed";
        var ex = db.ExecuteScalar<string?>("SELECT Status FROM PpcB135DowntimeClass WHERE TimeLogId=@timeLogId", new { timeLogId });
        if (ex == "Closed" && needsCapa) return Conflict("Closed classifications are not edited.");
        if (ex is null) db.Execute("INSERT PpcB135DowntimeClass(CompanyCode,TimeLogId,Class,RootCause,Capa,CapaOwner,CapaDue,Status,ClassifiedBy,ClosedBy,ClosedAt) VALUES(@c,@timeLogId,@cls,@rc,@capa,@o,@due,@status,@me,@cb,@ca)",
            new { c = Company, timeLogId, cls = c.Class, rc = Clip(c.RootCause, 1000), capa = Clip(c.Capa, 1000), o = Clip(c.Owner, 200), due = c.Due?.ToDateTime(TimeOnly.MinValue), status, me = Me, cb = needsCapa ? null : Me, ca = needsCapa ? (DateTime?)null : DateTime.UtcNow });
        else db.Execute("UPDATE PpcB135DowntimeClass SET Class=@cls,RootCause=@rc,Capa=@capa,CapaOwner=@o,CapaDue=@due,Status=@status,ClassifiedBy=@me WHERE TimeLogId=@timeLogId", new { cls = c.Class, rc = Clip(c.RootCause, 1000), capa = Clip(c.Capa, 1000), o = Clip(c.Owner, 200), due = c.Due?.ToDateTime(TimeOnly.MinValue), status, me = Me, timeLogId });
        Audit(db, "Downtime", timeLogId, "classify", c.Class); return Ok(new { status });
    }
    public record EffIn(string Note);
    [HttpPost("downtime/{order:int}/{timeLogId:int}/close"), RequirePermission("PPC.Edit")]
    public IActionResult CloseDowntime(int order, int timeLogId, [FromBody] EffIn e)
    {
        if (string.IsNullOrWhiteSpace(e.Note)) return BadRequest("Record how effectiveness was checked.");
        using var db = portal.CreateConnection();
        var r = db.QueryFirstOrDefault<(string Status, string By)?>("SELECT d.Status,d.ClassifiedBy FROM PpcB135DowntimeClass d JOIN PpcJobCardTimeLogs t ON t.Id=d.TimeLogId JOIN PpcJobCards j ON j.Id=t.JobCardId WHERE d.TimeLogId=@timeLogId AND j.WorkOrderId=@order AND j.CompanyCode=@c", new { timeLogId, order, c = Company });
        if (r is null) return NotFound(); if (r.Value.Status != "CapaOpen") return Conflict("Nothing to close.");
        if (string.Equals(r.Value.By, Me, StringComparison.OrdinalIgnoreCase)) return StatusCode(403, "Effectiveness review by a different person from the one who classified it.");
        db.Execute("UPDATE PpcB135DowntimeClass SET Status='Closed',ClosedBy=@me,ClosedAt=SYSUTCDATETIME(),EffectivenessNote=@n WHERE TimeLogId=@timeLogId", new { me = Me, n = Clip(e.Note, 500), timeLogId });
        Audit(db, "Downtime", timeLogId, "close", e.Note); return Ok();
    }

    // ---------------------------------------------------------------- shift handover
    [HttpGet("handover/{order:int}")]
    public IActionResult Handovers(int order)
    {
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        return Ok(db.Query("SELECT Id id,Shift shift,FromUser fromUser,FromAt fromAt,Notes notes,Snapshot snapshot,ToUser toUser,AckAt ackAt,AckNote ackNote FROM PpcB135Handover WHERE WorkOrderId=@order AND CompanyCode=@c ORDER BY Id DESC", new { order, c = Company }));
    }
    public record HandoverIn(string Shift, string? Notes);
    /// <summary>The outgoing person records the handover. The open items are captured by the server, not typed, so they cannot be left out.</summary>
    [HttpPost("handover/{order:int}"), RequirePermission("PPC.Edit")]
    public IActionResult StartHandover(int order, [FromBody] HandoverIn h)
    {
        if (h.Shift is not ("A" or "B" or "C" or "General")) return BadRequest("Choose shift A, B, C or General.");
        using var db = portal.CreateConnection();
        if (!OwnsOrder(db, order)) return NotFound();
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Handover WHERE WorkOrderId=@order AND CompanyCode=@c AND AckAt IS NULL", new { order, c = Company }) > 0) return Conflict("The previous handover has not been acknowledged yet.");
        var a = new { order, c = Company };
        var at = DateTimeOffset.UtcNow;
        var snapshot = new
        {
            capturedAt = at,
            cards = db.Query("SELECT Status status,COUNT(*) n FROM PpcJobCards WHERE WorkOrderId=@order AND CompanyCode=@c GROUP BY Status", a),
            missedIntervals = Batch135PlantController.IntervalRows(db, Company, order, at).Where(r => r.Alert).Select(r => new { r.Card, r.Number, operation = r.Operation, minutesLate = r.DueAt is { } d ? (int)Math.Round((at - d).TotalMinutes) : 0 }),
            openDeviations = db.Query("SELECT Id id,DevType devType,Severity severity,Status status FROM PpcB135Deviation WHERE WorkOrderId=@order AND CompanyCode=@c AND Status<>'Closed'", a),
            unclassifiedDowntime = db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcJobCardTimeLogs t JOIN PpcJobCards j ON j.Id=t.JobCardId LEFT JOIN PpcB135DowntimeClass d ON d.TimeLogId=t.Id WHERE j.WorkOrderId=@order AND j.CompanyCode=@c AND t.Kind='Downtime' AND d.Id IS NULL", a),
            openCapa = db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135DowntimeClass d JOIN PpcJobCardTimeLogs t ON t.Id=d.TimeLogId JOIN PpcJobCards j ON j.Id=t.JobCardId WHERE j.WorkOrderId=@order AND j.CompanyCode=@c AND d.Status='CapaOpen'", a),
            qcPending = db.Query("SELECT Id id,SampleName sampleName,Status status FROM PpcB135QcRequest WHERE WorkOrderId=@order AND CompanyCode=@c AND Status NOT IN('Approved','Rejected')", a),
            tankBalancesKg = db.Query("SELECT t.Code code,SUM(CASE WHEN e.Kind IN('Opening','Receipt') THEN e.MassKg WHEN e.Kind='Withdrawal' THEN -e.MassKg ELSE 0 END) kg FROM PpcB135Tank t JOIN PpcB135TankEvent e ON e.TankId=t.Id WHERE t.CompanyCode=@c AND e.Status='Active' GROUP BY t.Code", a),
        };
        var id = db.ExecuteScalar<int>("INSERT PpcB135Handover(CompanyCode,WorkOrderId,Shift,FromUser,Notes,Snapshot) OUTPUT INSERTED.Id VALUES(@c,@order,@shift,@me,@notes,@snap)",
            new { c = Company, order, shift = h.Shift, me = Me, notes = Clip(h.Notes, 1000), snap = System.Text.Json.JsonSerializer.Serialize(snapshot) });
        Audit(db, "Handover", id, "start", $"shift {h.Shift}"); return Ok(new { id });
    }
    public record AckIn(string? Note);
    [HttpPost("handover/{order:int}/{id:int}/acknowledge"), RequirePermission("PPC.Edit")]
    public IActionResult Acknowledge(int order, int id, [FromBody] AckIn a)
    {
        using var db = portal.CreateConnection();
        var r = db.QueryFirstOrDefault<(string From, DateTime? Ack)?>("SELECT FromUser,AckAt FROM PpcB135Handover WHERE Id=@id AND WorkOrderId=@order AND CompanyCode=@c", new { id, order, c = Company });
        if (r is null) return NotFound(); if (r.Value.Ack is not null) return Conflict("Already acknowledged.");
        if (string.Equals(r.Value.From, Me, StringComparison.OrdinalIgnoreCase)) return StatusCode(403, "The incoming person must be different from the one handing over.");
        db.Execute("UPDATE PpcB135Handover SET ToUser=@me,AckAt=SYSUTCDATETIME(),AckNote=@n WHERE Id=@id", new { me = Me, n = Clip(a.Note, 500), id });
        Audit(db, "Handover", id, "acknowledge", a.Note); return Ok();
    }

    // ---------------------------------------------------------------- intermediate tanks
    public record TankIn(string Code, string Name, string Kind, decimal? CapacityKg, string? Notes);
    [HttpPost("tanks"), RequirePermission("PPC.Edit")]
    public IActionResult AddTank([FromBody] TankIn t)
    {
        var code = (t.Code ?? "").Trim().ToUpperInvariant();
        if (code.Length is < 2 or > 30 || !code.All(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_')) return BadRequest("Tank code: 2-30 letters, digits, - or _.");
        if (string.IsNullOrWhiteSpace(t.Name)) return BadRequest("Name the tank.");
        if (t.Kind is not ("Storage" or "Intermediate" or "Recovery" or "Feed" or "FinishedGoods" or "Day")) return BadRequest("Choose a tank kind.");
        if (t.CapacityKg is <= 0) return BadRequest("Capacity must be positive.");
        using var db = portal.CreateConnection();
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM PpcB135Tank WHERE CompanyCode=@c AND Code=@code", new { c = Company, code }) > 0) return Conflict("That tank code already exists.");
        var id = db.ExecuteScalar<int>("INSERT PpcB135Tank(CompanyCode,Code,Name,Notes,Kind,CapacityKg) OUTPUT INSERTED.Id VALUES(@c,@code,@n,@notes,@k,@cap)", new { c = Company, code, n = Clip(t.Name, 120), notes = Clip(t.Notes, 300), k = t.Kind, cap = t.CapacityKg });
        Audit(db, "Tank", id, "add", code); return Ok(new { id, code });
    }
    [HttpPost("tanks/{code}/active"), RequirePermission("PPC.Edit")]
    public IActionResult SetActive(string code, [FromBody] ActiveIn a)
    {
        using var db = portal.CreateConnection();
        var id = db.ExecuteScalar<int?>("SELECT Id FROM PpcB135Tank WHERE CompanyCode=@c AND Code=@code", new { c = Company, code });
        if (id is null) return NotFound();
        if (!a.Active)
        {
            var open = db.ExecuteScalar<decimal?>("SELECT SUM(CASE WHEN Kind IN('Opening','Receipt') THEN MassKg WHEN Kind='Withdrawal' THEN -MassKg ELSE 0 END) FROM PpcB135TankEvent WHERE TankId=@id AND Status='Active'", new { id }) ?? 0;
            if (open != 0) return Conflict($"The tank still holds {open:0.###} kg on the book. Empty it by recorded withdrawals first.");
        }
        db.Execute("UPDATE PpcB135Tank SET Active=@a WHERE Id=@id", new { a = a.Active, id }); Audit(db, "Tank", id, a.Active ? "activate" : "deactivate", code); return Ok();
    }
    public record ActiveIn(bool Active);
}
