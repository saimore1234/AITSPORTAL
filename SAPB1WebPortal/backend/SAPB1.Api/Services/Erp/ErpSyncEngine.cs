using System.Data;
using System.Text.Json;
using Dapper;
using Microsoft.Data.SqlClient;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Services.Erp;

public sealed record PushRequest(string Kind, string PortalId, string Doctype, JsonElement Fields, int Revision, bool Submit, string? ExpectedName = null);

/// <summary>State is one of: Blocked | Invalid | InProgress | PortalOnly | Pending | Synced | Failed | Conflict | Unconfirmed.</summary>
public sealed record PushResult(string State, string Message, int? SyncId = null, string? ErpName = null, string? RemoteStatus = null, IReadOnlyList<string>? Issues = null);

public sealed class SyncRow
{
    public int Id { get; set; }
    public string Company { get; set; } = "";
    public string Module { get; set; } = "";
    public string PortalKind { get; set; } = "";
    public string PortalId { get; set; } = "";
    public string ErpDoctype { get; set; } = "";
    public string? ErpName { get; set; }
    public string ErpCompany { get; set; } = "";
    public int LocalRevision { get; set; }
    public int? SyncedRevision { get; set; }
    public string? RemoteModified { get; set; }
    public string? RemoteStatus { get; set; }
    public string State { get; set; } = "";
    public string IdempotencyKey { get; set; } = "";
    public string? MarkerField { get; set; }
    public string? Payload { get; set; }
    public DateTime? LastAttempt { get; set; }
    public DateTime? LastSuccess { get; set; }
    public int RetryCount { get; set; }
    public string? Error { get; set; }
}

/// <summary>
/// Durable portal → ERPNext synchronisation. Guarantees at most one ERPNext document per portal document:
///  • a unique mapping row is claimed in a serializable transaction before anything is sent (double-click, refresh, parallel users);
///  • every create carries an AITS-REF marker; a lost response leaves the row "Unconfirmed" and the engine searches ERPNext for the
///    marker before it ever creates again;
///  • updates compare ERPNext's modified timestamp and stop with "Conflict" instead of overwriting someone else's edit;
///  • submitted/cancelled ERPNext documents are never edited; submit is a separate, separately-permitted step.
/// </summary>
public sealed partial class ErpSyncEngine(IPortalConnectionFactory portal, ErpNextGateway gw)
{
    static readonly TimeSpan StaleAfter = TimeSpan.FromMinutes(2);
    string Company => gw.Company;

    // ---------- logging ----------
    void Log(IDbConnection db, int? syncId, string action, string outcome, string? detail, IDbTransaction? tx = null) =>
        db.Execute("INSERT dbo.PortalErpSyncLog(Company,SyncId,Action,Outcome,Detail,ActedBy) VALUES(@Company,@syncId,@action,@outcome,@detail,@Actor)",
            new { Company, syncId, action, outcome, detail = detail is { Length: > 600 } ? detail[..600] : detail, gw.Actor }, tx);

    public void LogSetting(string detail) { using var db = portal.CreateConnection(); Log(db, null, "settings", "ok", detail); }

    SyncRow? Load(IDbConnection db, int id) => db.QuerySingleOrDefault<SyncRow>("SELECT * FROM dbo.PortalErpSync WHERE Id=@id AND Company=@Company", new { id, Company });

    void Finish(IDbConnection db, int id, string state, string? name, string? modified, string? remoteStatus, string? error, bool success, int? syncedRevision, bool bumpRetry)
    {
        db.Execute(@"UPDATE dbo.PortalErpSync SET State=@state,ErpName=COALESCE(@name,ErpName),RemoteModified=COALESCE(@modified,RemoteModified),
RemoteStatus=COALESCE(@remoteStatus,RemoteStatus),Error=@error,SyncedRevision=COALESCE(@syncedRevision,SyncedRevision),
LastSuccess=CASE WHEN @success=1 THEN SYSUTCDATETIME() ELSE LastSuccess END,RetryCount=RetryCount+@bump,UpdatedBy=@Actor,Updated=SYSUTCDATETIME() WHERE Id=@id AND Company=@Company",
            new { id, state, name, modified, remoteStatus, error = error is { Length: > 600 } ? error[..600] : error, success, syncedRevision, bump = bumpRetry ? 1 : 0, gw.Actor, Company });
    }

    /// <summary>Keeps the newest portal edit so a later "keep portal version" or retry sends the latest data, not an older revision.</summary>
    void Remember(IDbConnection db, int id, PushRequest r) =>
        db.Execute("UPDATE dbo.PortalErpSync SET Payload=@p,LocalRevision=@rev WHERE Id=@id AND Company=@Company", new { id, p = r.Fields.GetRawText(), rev = r.Revision, Company });

    // ---------- push (create / update / optional submit) ----------
    public async Task<PushResult> Push(PushRequest r, CancellationToken ct)
    {
        var doctype = ErpModules.Canonical(r.Doctype);
        var module = ErpModules.ModuleOf(doctype);
        if (module is null) return new("Blocked", "This ERPNext document type is not enabled for the portal.");
        if (string.IsNullOrWhiteSpace(r.Kind) || r.Kind.Length > 40 || string.IsNullOrWhiteSpace(r.PortalId) || r.PortalId.Length > 64)
            return new("Invalid", "Portal document reference is missing.");
        using var db = portal.CreateConnection();
        db.Open();
        var site = gw.Site();
        if (ManufacturingWritePolicy.Protects(doctype, r.Kind, r.Fields) && !ManufacturingWritePolicy.Configured(site, Company) && !ManufacturingWritePolicy.LiveOperationConfigured(site, Company, doctype))
        {
            const string why = "Manufacturing writes require an explicitly configured isolated staging company and site. The portal draft remains available.";
            Log(db, null, "push", "blocked", why);
            return new("Blocked", why);
        }
        var flags = gw.Flags(module);
        var row = db.QuerySingleOrDefault<SyncRow>("SELECT * FROM dbo.PortalErpSync WHERE Company=@Company AND PortalKind=@Kind AND PortalId=@PortalId", new { Company, r.Kind, r.PortalId });
        if (!string.IsNullOrEmpty(r.ExpectedName) && (row?.ErpName != r.ExpectedName || row.ErpDoctype != doctype))
            return new("Invalid", "The portal link points to a different ERPNext document. Reopen the document before saving.");
        var exists = !string.IsNullOrEmpty(row?.ErpName);
        var need = exists ? ErpAction.Update : ErpAction.Create;
        if (!ErpPolicy.Allows(site, flags, need))
        {
            var why = ErpPolicy.WhyNot(site, module, need);
            Log(db, row?.Id, need == ErpAction.Create ? "create" : "update", "blocked", why);
            return new("Blocked", why, row?.Id);
        }
        if (r.Submit && !ErpPolicy.Allows(site, flags, ErpAction.Submit))
        {
            var why = ErpPolicy.WhyNot(site, module, ErpAction.Submit);
            Log(db, row?.Id, "submit", "blocked", why);
            return new("Blocked", why, row?.Id);
        }
        // A previous attempt whose outcome is unknown must be settled before another create is allowed.
        if (row is { State: "Unconfirmed" } && !exists)
        {
            var settled = await Reconcile(row.Id, ct);
            if (settled.State != "Synced" && settled.State != "Failed") return settled;
            row = Load(db, row.Id);
            exists = !string.IsNullOrEmpty(row?.ErpName);
            if (exists && !ErpPolicy.Allows(site, flags, ErpAction.Update)) return new("Synced", "Found in ERPNext: " + row!.ErpName, row.Id, row.ErpName, row.RemoteStatus);
        }
        if (row is { State: "Conflict" }) return new("Conflict", "ERPNext changed after the last sync. Choose which version to keep.", row.Id, row.ErpName, row.RemoteStatus);
        if (row is { State: "Synced" } && row.SyncedRevision == r.Revision && !r.Submit)
            return new("Synced", "Already up to date in ERPNext.", row.Id, row.ErpName, row.RemoteStatus);

        ErpMeta meta;
        Dictionary<string, object> payload;
        string key = row?.IdempotencyKey ?? Guid.NewGuid().ToString("N");
        try
        {
            meta = await gw.Meta(site!, doctype, ct);
            JsonElement? remote = null;
            if (exists)
            {
                var doc = await gw.Raw(site!, doctype, row!.ErpName!, ct);
                if (doctype == "Stock Entry" && !ManufacturingWritePolicy.IsOrdinaryStockEntry(doc)
                    && !ManufacturingWritePolicy.Configured(site, Company))
                    throw new ErpInvalid(["This Stock Entry is manufacturing-linked or its purpose cannot be verified. An isolated staging site is required."]);
                remote = doc;
            }
            var marker = !exists && meta.MarkerField != null ? "AITS-REF:" + key : null;
            var fields = doctype == "Stock Entry"
                ? await JobCardStockLinks.NormalizeInput(gw, site!, r.Fields, remote, ct)
                : r.Fields;
            payload = ErpPayload.Build(meta, fields, !exists, site!.ExternalCompany, remote, marker, meta.MarkerField);
            // Amendments are new documents linked to a cancelled source.
            // Never accept an arbitrary system-field value without verifying it.
            if (!exists && fields.ValueKind == JsonValueKind.Object && fields.TryGetProperty("amended_from", out var source)
                && source.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(source.GetString()))
            {
                var originalName = source.GetString()!;
                if (!meta.Submittable || originalName.Length > 200)
                    throw new ErpInvalid(["This document cannot be amended."]);
                var original = await gw.Raw(site!, doctype, originalName, ct);
                if (Str(original, "docstatus") != "2" ||
                    (Str(original, "company") != "" && !string.Equals(Str(original, "company"), site!.ExternalCompany, StringComparison.OrdinalIgnoreCase)))
                    throw new ErpInvalid(["The amendment source must be a cancelled document in the configured company."]);
                payload["amended_from"] = originalName;
            }

            if (doctype == "Stock Entry") await JobCardStockLinks.Apply(gw, site!, fields, payload, ct);
            if (doctype == "Stock Entry" && payload.TryGetValue("items", out var itemRows))
            {
                var rows = JsonSerializer.SerializeToElement(itemRows);
                int index = 0;
                foreach (var item in rows.EnumerateArray())
                {
                    index++;
                    string Value(string key) => item.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
                    var batch = Value("batch_no");
                    var itemCode = Value("item_code");
                    if (batch == "" || itemCode == "") continue;
                    var matches = await gw.Aggregate(site!, "Batch", ["name", "item"],
                        [["name", "=", batch], ["item", "=", itemCode]], null, null, 1, ct);
                    if (matches.Count == 0)
                        throw new ErpInvalid([$"Items row {index}: batch {batch} does not belong to item {itemCode}. Select a batch for this item."]);
                }
            }
            if (payload.Count == 0) throw new ErpInvalid(["No fields to send."]);
            if (remote is { } rd)
            {
                var status = Status(rd);
                var modified = Str(rd, "modified");
                if (status != "Draft")
                {
                    Remember(db, row!.Id, r);
                    Finish(db, row!.Id, row.State, null, modified, status, $"ERPNext document is {status.ToLowerInvariant()} and can no longer be edited from the portal.", false, null, false);
                    Log(db, row.Id, "update", "blocked", "Remote document is " + status);
                    return new("Failed", $"ERPNext document {row.ErpName} is {status.ToLowerInvariant()}. Cancel or amend it in ERPNext; the portal will not edit it.", row.Id, row.ErpName, status);
                }
                if (row!.RemoteModified != null && modified != row.RemoteModified)
                {
                    Remember(db, row.Id, r);
                    Finish(db, row.Id, "Conflict", null, null, status, "ERPNext was changed by someone else after the last sync.", false, null, false);
                    Log(db, row.Id, "update", "conflict", $"Remote modified {modified}, last synced {row.RemoteModified}");
                    return new("Conflict", "ERPNext was changed after the last sync. Choose which version to keep.", row.Id, row.ErpName, status);
                }
            }
        }
        catch (ErpInvalid e) { return new("Invalid", "Fix these fields before sending: " + string.Join(" ", e.Issues.Take(5)), row?.Id, null, null, e.Issues); }
        catch (ErpRejected e) { return new("Failed", e.Message, row?.Id); }
        catch (ErpUncertain e) { return new("Failed", e.Message + " Nothing was changed. Retry shortly.", row?.Id); }

        // ----- claim the mapping row (serializable) -----
        int id;
        using (var tx = db.BeginTransaction(IsolationLevel.Serializable))
        {
            try
            {
                var cur = db.QuerySingleOrDefault<SyncRow>("SELECT * FROM dbo.PortalErpSync WITH(UPDLOCK,HOLDLOCK) WHERE Company=@Company AND PortalKind=@Kind AND PortalId=@PortalId", new { Company, r.Kind, r.PortalId }, tx);
                if (cur is { State: "Syncing" } && cur.LastAttempt > DateTime.UtcNow - StaleAfter)
                { tx.Rollback(); return new("InProgress", "This document is already being sent to ERPNext.", cur.Id); }
                var stored = r.Fields.GetRawText();
                if (cur == null)
                {
                    id = db.ExecuteScalar<int>(@"INSERT dbo.PortalErpSync(Company,Module,PortalKind,PortalId,ErpDoctype,ErpCompany,LocalRevision,State,IdempotencyKey,MarkerField,Payload,LastAttempt,CreatedBy,UpdatedBy)
OUTPUT INSERTED.Id VALUES(@Company,@module,@Kind,@PortalId,@doctype,@ec,@Revision,'Syncing',@key,@mf,@stored,SYSUTCDATETIME(),@Actor,@Actor)",
                        new { Company, module, r.Kind, r.PortalId, doctype, ec = site!.ExternalCompany, r.Revision, key, mf = exists ? null : meta.MarkerField, stored, gw.Actor }, tx);
                }
                else
                {
                    id = cur.Id; key = cur.IdempotencyKey;
                    db.Execute("UPDATE dbo.PortalErpSync SET State='Syncing',LocalRevision=@Revision,Payload=@stored,LastAttempt=SYSUTCDATETIME(),UpdatedBy=@Actor,Updated=SYSUTCDATETIME() WHERE Id=@id",
                        new { id, r.Revision, stored, gw.Actor }, tx);
                }
                tx.Commit();
            }
            catch (SqlException e) when (e.Number is 2601 or 2627)
            { tx.Rollback(); return new("InProgress", "This document is already being sent to ERPNext."); }
        }

        // ----- send -----
        string? name = row?.ErpName, modifiedNow = null, remoteStatus = null;
        try
        {
            JsonElement result = exists
                ? await gw.Update(site!, doctype, name!, payload, ct)
                : await gw.Create(site!, doctype, payload, ct);
            name = Str(result, "name");
            modifiedNow = Str(result, "modified");
            remoteStatus = Status(result);
            Finish(db, id, "Synced", name, modifiedNow, remoteStatus, null, true, r.Revision, false);
            Log(db, id, exists ? "update" : "create", "ok", name);
        }
        catch (ErpRejected e)
        {
            Finish(db, id, "Failed", null, null, null, e.Message, false, null, true);
            Log(db, id, exists ? "update" : "create", "rejected", e.Message);
            return new("Failed", e.Message, id, name);
        }
        catch (ErpUncertain e)
        {
            if (exists)
            {
                Finish(db, id, "Failed", null, null, null, e.Message + " The change may or may not have been applied; retry is safe.", false, null, true);
                Log(db, id, "update", "uncertain", e.Message);
                return new("Failed", e.Message + " Retry is safe for an update.", id, name);
            }
            Finish(db, id, "Unconfirmed", null, null, null, e.Message + " Check ERPNext before retrying.", false, null, true);
            Log(db, id, "create", "uncertain", e.Message);
            return new("Unconfirmed", e.Message + " Delivery could not be confirmed. Use Check connection before sending again.", id);
        }

        if (!r.Submit || remoteStatus != "Draft") return new("Synced", exists ? "Updated in ERPNext as " + name : "Created in ERPNext as draft " + name, id, name, remoteStatus);
        try
        {
            var done = await gw.Submit(site!, doctype, name!, ct);
            remoteStatus = Status(done);
            Finish(db, id, "Synced", name, Str(done, "modified"), remoteStatus, null, true, r.Revision, false);
            Log(db, id, "submit", "ok", name);
            return new("Synced", "Submitted in ERPNext as " + name, id, name, remoteStatus);
        }
        catch (ErpRejected e)
        {
            Finish(db, id, "Synced", name, null, "Draft", "Saved as draft; submit was refused: " + e.Message, false, null, false);
            Log(db, id, "submit", "rejected", e.Message);
            return new("Synced", $"Saved as draft {name}, but ERPNext refused to submit: {e.Message}", id, name, "Draft");
        }
        catch (ErpUncertain e)
        {
            Log(db, id, "submit", "uncertain", e.Message);
            return new("Synced", $"Saved as draft {name}. Submit could not be confirmed; check the document in ERPNext.", id, name, "Draft");
        }
    }

    // ---------- reconcile an unknown outcome ----------
    public async Task<PushResult> Reconcile(int id, CancellationToken ct)
    {
        using var db = portal.CreateConnection();
        var row = Load(db, id);
        if (row == null) return new("Blocked", "Sync record not found.");
        if (!string.IsNullOrEmpty(row.ErpName)) return new("Synced", "Already linked to " + row.ErpName, id, row.ErpName, row.RemoteStatus);
        var site = gw.Site();
        if (site is not { Enabled: true } || !ErpPolicy.Allows(site, gw.Flags(row.Module), ErpAction.Read))
            return new("Blocked", ErpPolicy.WhyNot(site, row.Module, ErpAction.Read), id);
        if (string.IsNullOrEmpty(row.MarkerField))
            return new("Unconfirmed", "ERPNext has no searchable field on this document type. Open ERPNext, find the document, then use Link existing.", id);
        try
        {
            var found = await gw.FindByMarker(site, row.ErpDoctype, row.MarkerField, "AITS-REF:" + row.IdempotencyKey, ct);
            if (found.Count == 1)
            {
                var doc = await gw.Raw(site, row.ErpDoctype, found[0], ct);
                Finish(db, id, "Synced", found[0], Str(doc, "modified"), Status(doc), null, true, row.LocalRevision, false);
                Log(db, id, "reconcile", "ok", "Found " + found[0]);
                return new("Synced", "Found the document that was already created: " + found[0], id, found[0], Status(doc));
            }
            if (found.Count > 1)
            {
                Finish(db, id, "Conflict", null, null, null, "More than one ERPNext document carries this reference.", false, null, false);
                Log(db, id, "reconcile", "conflict", string.Join(", ", found));
                return new("Conflict", "More than one ERPNext document matches. Link the right one manually.", id);
            }
            // Prompt-named Operations can be checked directly as well as by marker.
            // Never assume a missing marker proves that a named document is absent.
            if (row.ErpDoctype == "Operation" && row.Payload != null)
            {
                using var payload = JsonDocument.Parse(row.Payload);
                if (payload.RootElement.ValueKind == JsonValueKind.Object
                    && payload.RootElement.TryGetProperty("__prompt_name", out var n)
                    && n.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(n.GetString()))
                {
                    try
                    {
                        var named = await gw.Raw(site, "Operation", n.GetString()!, ct);
                        return new("Unconfirmed", "An Operation with this name exists in ERPNext. Verify it and use Link existing before sending again.", id, Str(named, "name"));
                    }
                    catch (ErpRejected e) when (e.Status == 404) { }
                }
            }
            Finish(db, id, "Failed", null, null, null, "No matching ERPNext document found. " + row.Error, false, null, false);
            Log(db, id, "reconcile", "ok", "Not found; safe to retry");
            return new("Failed", "No matching document was found in ERPNext. " + row.Error, id);
        }
        catch (ErpRejected e) { return new("Unconfirmed", "Could not search ERPNext: " + e.Message, id); }
        catch (ErpUncertain e) { return new("Unconfirmed", "Could not search ERPNext yet: " + e.Message, id); }
    }

    /// <summary>Manual link after an operator has found the document in ERPNext.</summary>
    public async Task<PushResult> Link(int id, string name, CancellationToken ct)
    {
        using var db = portal.CreateConnection();
        var row = Load(db, id);
        if (row == null) return new("Blocked", "Sync record not found.");
        var site = gw.Site();
        if (site is not { Enabled: true } || !ErpPolicy.Allows(site, gw.Flags(row.Module), ErpAction.Read))
            return new("Blocked", ErpPolicy.WhyNot(site, row.Module, ErpAction.Read), id);
        try
        {
            var meta = await gw.Meta(site, row.ErpDoctype, ct);
            var doc = await gw.Get(site, meta, name, ct);
            try { Finish(db, id, "Synced", Str(doc, "name"), Str(doc, "modified"), Status(doc), null, true, row.LocalRevision, false); }
            catch (SqlException e) when (e.Number is 2601 or 2627) { return new("Blocked", "That ERPNext document is already linked to another portal document.", id); }
            Log(db, id, "link", "ok", name);
            return new("Synced", "Linked to " + Str(doc, "name"), id, Str(doc, "name"), Status(doc));
        }
        catch (ErpRejected e) { return new("Failed", e.Message, id); }
        catch (ErpUncertain e) { return new("Failed", e.Message, id); }
    }

    /// <summary>Resolve a conflict explicitly: "portal" overwrites ERPNext with the portal version; "remote" keeps ERPNext as is.</summary>
    public async Task<PushResult> Resolve(int id, string keep, CancellationToken ct)
    {
        using var db = portal.CreateConnection();
        var row = Load(db, id);
        if (row == null || row.State != "Conflict" || string.IsNullOrEmpty(row.ErpName)) return new("Blocked", "There is no conflict to resolve.", id);
        var site = gw.Site();
        if (site is not { Enabled: true }) return new("Blocked", ErpPolicy.WhyNot(site, row.Module, ErpAction.Read), id);
        if (keep == "remote")
        {
            if (!ErpPolicy.Allows(site, gw.Flags(row.Module), ErpAction.Read)) return new("Blocked", ErpPolicy.WhyNot(site, row.Module, ErpAction.Read), id);
            var doc = await gw.Raw(site, row.ErpDoctype, row.ErpName!, ct);
            Finish(db, id, "Synced", null, Str(doc, "modified"), Status(doc), null, true, row.LocalRevision, false);
            Log(db, id, "resolve", "ok", "Kept ERPNext version");
            return new("Synced", "Kept the ERPNext version. The portal version was not sent.", id, row.ErpName, Status(doc));
        }
        if (keep != "portal" || row.Payload == null) return new("Blocked", "Choose which version to keep.", id);
        if (!ErpPolicy.Allows(site, gw.Flags(row.Module), ErpAction.Update)) return new("Blocked", ErpPolicy.WhyNot(site, row.Module, ErpAction.Update), id);
        var current = await gw.Raw(site, row.ErpDoctype, row.ErpName!, ct);
        db.Execute("UPDATE dbo.PortalErpSync SET State='Failed',RemoteModified=@m WHERE Id=@id", new { id, m = Str(current, "modified") });
        Log(db, id, "resolve", "ok", "Kept portal version");
        using var d = JsonDocument.Parse(row.Payload);
        return await Push(new(row.PortalKind, row.PortalId, row.ErpDoctype, d.RootElement.Clone(), row.LocalRevision + 0, false), ct);
    }

    /// <summary>Re-sends a failed document from its stored payload (never creates twice: Unconfirmed is reconciled first).</summary>
    public async Task<PushResult> Retry(int id, bool submit, CancellationToken ct)
    {
        using var db = portal.CreateConnection();
        var row = Load(db, id);
        if (row == null || row.Payload == null) return new("Blocked", "Nothing to retry.", id);
        if (row.State is not ("Failed" or "Unconfirmed" or "Pending")) return new("Blocked", $"A {row.State} document cannot be retried.", id);
        using var d = JsonDocument.Parse(row.Payload);
        return await Push(new(row.PortalKind, row.PortalId, row.ErpDoctype, d.RootElement.Clone(), row.LocalRevision + 1, submit), ct);
    }

    // ---------- reporting ----------
    public object Summary()
    {
        using var db = portal.CreateConnection();
        var counts = db.Query<(string State, int N)>("SELECT State,COUNT(*) FROM dbo.PortalErpSync WHERE Company=@Company GROUP BY State", new { Company }).ToDictionary(x => x.State, x => x.N);
        var last = db.ExecuteScalar<DateTime?>("SELECT MAX(LastSuccess) FROM dbo.PortalErpSync WHERE Company=@Company", new { Company });
        int N(string s) => counts.TryGetValue(s, out var n) ? n : 0;
        return new { pending = N("Pending") + N("Syncing"), failed = N("Failed"), unconfirmed = N("Unconfirmed"), conflict = N("Conflict"), synced = N("Synced"), lastSuccess = last };
    }

    public object Records(string? state, string? module, int start, int size, string? doctype = null)
    {
        using var db = portal.CreateConnection();
        size = Math.Clamp(size, 1, 100); start = Math.Max(0, start);
        var rows = db.Query(@"SELECT Id id,Module module,PortalKind portalKind,PortalId portalId,ErpDoctype erpDoctype,ErpName erpName,State state,RemoteStatus remoteStatus,
LocalRevision localRevision,SyncedRevision syncedRevision,RetryCount retryCount,Error error,LastAttempt lastAttempt,LastSuccess lastSuccess,Updated updated
FROM dbo.PortalErpSync WHERE Company=@Company AND (@state IS NULL OR State=@state) AND (@module IS NULL OR Module=@module) AND (@doctype IS NULL OR ErpDoctype=@doctype)
ORDER BY Updated DESC OFFSET @start ROWS FETCH NEXT @n ROWS ONLY", new { Company, state, module, doctype, start, n = size + 1 }).ToList();
        return new { rows = rows.Take(size), more = rows.Count > size };
    }

    public object History(int id, int size = 50)
    {
        using var db = portal.CreateConnection();
        return db.Query("SELECT TOP (@size) At at,Action action,Outcome outcome,Detail detail,ActedBy actedBy FROM dbo.PortalErpSyncLog WHERE Company=@Company AND SyncId=@id ORDER BY Id DESC",
            new { size = Math.Clamp(size, 1, 200), id, Company });
    }

    public object? ForDocument(string kind, string portalId)
    {
        using var db = portal.CreateConnection();
        return db.QuerySingleOrDefault(@"SELECT Id id,ErpDoctype erpDoctype,ErpName erpName,State state,RemoteStatus remoteStatus,Error error,LastSuccess lastSuccess,RetryCount retryCount
FROM dbo.PortalErpSync WHERE Company=@Company AND PortalKind=@kind AND PortalId=@portalId", new { Company, kind, portalId });
    }

    public bool IsLinked(string kind, string portalId)
    {
        using var db = portal.CreateConnection();
        return db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.PortalErpSync WHERE Company=@Company AND PortalKind=@kind AND PortalId=@portalId AND ErpName IS NOT NULL", new { Company, kind, portalId }) > 0;
    }

    public object? ForRemote(string doctype, string name)
    {
        using var db = portal.CreateConnection();
        var externalCompany = gw.Site()?.ExternalCompany;
        if (string.IsNullOrWhiteSpace(externalCompany)) return null;
        return db.QuerySingleOrDefault(@"SELECT Id id,PortalKind portalKind,PortalId portalId,State state,Error error,LastSuccess lastSuccess FROM dbo.PortalErpSync WHERE Company=@Company AND ErpCompany=@externalCompany AND ErpDoctype=@doctype AND ErpName=@name", new { Company, externalCompany, doctype, name });
    }

    // ---------- helpers ----------
    static string Str(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var p) && p.ValueKind != JsonValueKind.Null ? p.ToString() : "";
    static string Status(JsonElement e) => Str(e, "docstatus") switch { "1" => "Submitted", "2" => "Cancelled", _ => "Draft" };
}
