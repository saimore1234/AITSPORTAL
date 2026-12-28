using System.Text.Json;
using Dapper;
using Microsoft.Data.SqlClient;

namespace SAPB1.Api.Services.Erp;

public sealed partial class ErpSyncEngine
{
    /// <summary>Portal-only save of an ERPNext-shaped document. Nothing is sent. The row later becomes the sync anchor for Save &amp; Sync.</summary>
    public PushResult SaveLocal(string kind, string portalId, string doctype, JsonElement fields, int revision)
    {
        doctype = ErpModules.Canonical(doctype);
        var module = ErpModules.ModuleOf(doctype);
        if (module is null) return new("Blocked", "This ERPNext document type is not enabled for the portal.");
        if (string.IsNullOrWhiteSpace(kind) || kind.Length > 40 || string.IsNullOrWhiteSpace(portalId) || portalId.Length > 64) return new("Invalid", "Portal document reference is missing.");
        if (fields.ValueKind != JsonValueKind.Object) return new("Invalid", "The document body must be an object.");
        using var db = portal.CreateConnection();
        var raw = fields.GetRawText();
        if (raw.Length > 1_000_000) return new("Invalid", "The document is too large.");
        var cur = db.QuerySingleOrDefault<SyncRow>("SELECT * FROM dbo.PortalErpSync WHERE Company=@Company AND PortalKind=@kind AND PortalId=@portalId", new { Company, kind, portalId });
        if (cur is { State: "Syncing" }) return new("InProgress", "This document is being sent to ERPNext right now.", cur.Id);
        if (cur == null)
        {
            try
            {
                var id = db.ExecuteScalar<int>(@"INSERT dbo.PortalErpSync(Company,Module,PortalKind,PortalId,ErpDoctype,ErpCompany,LocalRevision,State,IdempotencyKey,Payload,CreatedBy,UpdatedBy)
OUTPUT INSERTED.Id VALUES(@Company,@module,@kind,@portalId,@doctype,'',@revision,'PortalOnly',@key,@raw,@Actor,@Actor)",
                    new { Company, module, kind, portalId, doctype, revision, key = Guid.NewGuid().ToString("N"), raw, gw.Actor });
                Log(db, id, "save", "ok", "Saved in the portal only");
                return new("PortalOnly", "Saved as a portal draft. Nothing was sent to ERPNext.", id);
            }
            catch (SqlException e) when (e.Number is 2601 or 2627) { cur = db.QuerySingleOrDefault<SyncRow>("SELECT * FROM dbo.PortalErpSync WHERE Company=@Company AND PortalKind=@kind AND PortalId=@portalId", new { Company, kind, portalId }); }
        }
        if (cur == null) return new("Failed", "Could not save the draft.");
        // An already-synced document keeps its sync state; the new content waits for Save & Sync (Pending).
        var state = string.IsNullOrEmpty(cur.ErpName) ? (cur.State == "Unconfirmed" ? "Unconfirmed" : "PortalOnly") : "Pending";
        db.Execute("UPDATE dbo.PortalErpSync SET Payload=@raw,LocalRevision=@revision,State=@state,UpdatedBy=@Actor,Updated=SYSUTCDATETIME() WHERE Id=@id", new { raw, revision, state, gw.Actor, id = cur.Id });
        Log(db, cur.Id, "save", "ok", "Saved in the portal only");
        return new(state, state == "Pending" ? "Saved. The change is waiting to be sent to ERPNext." : "Saved as a portal draft. Nothing was sent to ERPNext.", cur.Id, cur.ErpName, cur.RemoteStatus);
    }

    /// <summary>Starts managing an ERPNext document that already exists (fetched from ERPNext) so it can be edited and synced from the portal.</summary>
    public async Task<PushResult> Adopt(string doctype, string name, CancellationToken ct)
    {
        doctype = ErpModules.Canonical(doctype);
        var module = ErpModules.ModuleOf(doctype);
        if (module is null) return new("Blocked", "This ERPNext document type is not enabled for the portal.");
        var site = gw.Site();
        if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read)) return new("Blocked", ErpPolicy.WhyNot(site, module, ErpAction.Read));
        using var db = portal.CreateConnection();
        var kind = "erp:" + doctype;
        var cur = db.QuerySingleOrDefault<SyncRow>("SELECT * FROM dbo.PortalErpSync WHERE Company=@Company AND ErpDoctype=@doctype AND ErpName=@name", new { Company, doctype, name });
        if (cur != null) return new(cur.State, "Already managed from the portal.", cur.Id, cur.ErpName, cur.RemoteStatus);
        try
        {
            var meta = await gw.Meta(site!, doctype, ct);
            var doc = await gw.Get(site!, meta, name, ct);
            var id = db.ExecuteScalar<int>(@"INSERT dbo.PortalErpSync(Company,Module,PortalKind,PortalId,ErpDoctype,ErpName,ErpCompany,LocalRevision,SyncedRevision,RemoteModified,RemoteStatus,State,IdempotencyKey,LastSuccess,CreatedBy,UpdatedBy)
OUTPUT INSERTED.Id VALUES(@Company,@module,@kind,@name,@doctype,@name,@ec,1,1,@mod,@status,'Synced',@key,SYSUTCDATETIME(),@Actor,@Actor)",
                new { Company, module, kind, name, doctype, ec = site!.ExternalCompany, mod = Str(doc, "modified"), status = Status(doc), key = Guid.NewGuid().ToString("N"), gw.Actor });
            Log(db, id, "link", "ok", "Fetched from ERPNext: " + name);
            return new("Synced", "Linked to " + name, id, name, Status(doc));
        }
        catch (ErpRejected e) { return new("Failed", e.Message); }
        catch (ErpUncertain e) { return new("Failed", e.Message); }
        catch (SqlException e) when (e.Number is 2601 or 2627) { return new("Synced", "Already managed from the portal."); }
    }

    public (string? Payload, string State, string? ErpName, string Doctype, int Id)? GetLocal(string kind, string portalId)
    {
        using var db = portal.CreateConnection();
        var r = db.QuerySingleOrDefault<SyncRow>("SELECT * FROM dbo.PortalErpSync WHERE Company=@Company AND PortalKind=@kind AND PortalId=@portalId", new { Company, kind, portalId });
        return r == null ? null : (r.Payload, r.State, r.ErpName, r.ErpDoctype, r.Id);
    }

    static bool Transient(string? e) => e != null && new[] { "could not be reached", "did not answer", "busy", "server error", "may or may not", "unreadable" }.Any(x => e.Contains(x, StringComparison.OrdinalIgnoreCase));

    /// <summary>Retries what a background runner may safely retry: reconciles unknown creates and re-sends failed updates with backoff.</summary>
    public async Task<int> AutoRun(CancellationToken ct)
    {
        using var db = portal.CreateConnection();
        var site = gw.Site();
        if (site is not { Enabled: true, Mode: "ReadWrite" }) return 0;
        var rows = db.Query<SyncRow>(@"SELECT TOP 20 * FROM dbo.PortalErpSync WHERE Company=@Company AND (
 (State='Unconfirmed' AND LastAttempt<DATEADD(minute,-2,SYSUTCDATETIME())) OR
 (State='Failed' AND RetryCount<5 AND Payload IS NOT NULL AND ISNULL(LastAttempt,'2000-01-01')<DATEADD(minute,-(5*(RetryCount+1)),SYSUTCDATETIME())))
ORDER BY Updated", new { Company }).ToList();
        int n = 0;
        foreach (var r in rows)
        {
            ct.ThrowIfCancellationRequested();
            if (r.State == "Unconfirmed") { await Reconcile(r.Id, ct); n++; }
            else if (Transient(r.Error)) { await Retry(r.Id, false, ct); n++; }   // validation rejections are never auto-retried
        }
        return n;
    }
}
