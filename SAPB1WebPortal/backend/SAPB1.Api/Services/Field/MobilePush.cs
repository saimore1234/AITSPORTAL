using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.AspNetCore.DataProtection;

namespace SAPB1.Api.Services.Field;

/// <summary>What the mobile app is told, in plain words, about a recorded service event. Customers and staff get different wording; neither ever carries a code or a position.</summary>
public static class MobileEvents
{
    public static readonly Dictionary<string, string> Customer = new()
    {
        ["Registered"] = "Request registered", ["Scheduled"] = "Visit scheduled", ["Assign"] = "Technician assigned", ["Accept"] = "Technician accepted the visit",
        ["Start travel"] = "Technician is on the way", ["Arrived"] = "Technician has arrived", ["Check in"] = "Visit started", ["Check out"] = "Work finished",
        ["Request OTP"] = "Verification required: please share your closing code", ["Verify"] = "Ticket closed", ["Reschedule"] = "Visit date changed",
        ["Reschedule requested"] = "Date change requested", ["Reschedule declined"] = "Date change declined", ["Customer confirmed"] = "You confirmed the date",
    };
    public static readonly Dictionary<string, string> Staff = new()
    {
        ["Registered"] = "New ticket raised", ["Routed"] = "Ticket routed to your region", ["Assign"] = "Visit assigned", ["Accept"] = "Technician accepted",
        ["Reject"] = "Technician declined the visit", ["Start travel"] = "Technician is on the way", ["Arrived"] = "Technician arrived", ["Check in"] = "Technician checked in",
        ["Check out"] = "Work completed", ["Request OTP"] = "Waiting for the customer's closing code", ["Verify"] = "Ticket closed", ["Reschedule"] = "Visit date changed",
        ["Reschedule requested"] = "Customer asked for another date", ["Reschedule declined"] = "Date change declined", ["Customer confirmed"] = "Customer confirmed the date", ["Rework"] = "Rework requested",
    };
    /// <summary>Events a technician cares about on their own visits.</summary>
    public static readonly HashSet<string> Technician = ["Assign", "Reschedule", "Customer confirmed", "Rework", "Reschedule requested"];
    /// <summary>Events a region administrator or service administrator cares about.</summary>
    public static readonly HashSet<string> Admin = ["Check in", "Registered", "Routed", "Reject", "Check out", "Request OTP", "Verify", "Reschedule requested", "Customer confirmed", "Accept"];

    public static string EventList(IEnumerable<string> names) => string.Join(",", names.Select(n => "'" + n.Replace("'", "''") + "'"));
}

public record PushMessage(string To, string Title, string Body, object Data);
public record PushOutcome(bool Ok, string? Error);

/// <summary>Sends push notifications. The real implementation talks to the Expo push service and is off unless Push:Enabled=true; tests replace it with a fake.</summary>
public interface IPushSender { Task<IReadOnlyList<PushOutcome>> Send(IReadOnlyList<PushMessage> messages, CancellationToken ct = default); }

public sealed class ExpoPushSender(IConfiguration config, IHttpClientFactory clients, ILogger<ExpoPushSender> log) : IPushSender
{
    public async Task<IReadOnlyList<PushOutcome>> Send(IReadOnlyList<PushMessage> messages, CancellationToken ct = default)
    {
        if (messages.Count == 0) return [];
        if (!config.GetValue("Push:Enabled", false)) return messages.Select(_ => new PushOutcome(false, "Push is switched off")).ToList();
        try
        {
            var body = messages.Select(m => new { to = m.To, title = m.Title, body = m.Body, data = m.Data, sound = "default", channelId = "service", priority = "high" });
            using var req = new HttpRequestMessage(HttpMethod.Post, config["Push:Url"] ?? "https://exp.host/--/api/v2/push/send") { Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json") };
            var access = config["Push:AccessToken"];
            if (!string.IsNullOrWhiteSpace(access)) req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", access);
            using var client = clients.CreateClient();
            client.Timeout = TimeSpan.FromSeconds(20);
            using var res = await client.SendAsync(req, ct);
            if (!res.IsSuccessStatusCode) return messages.Select(_ => new PushOutcome(false, "HTTP " + (int)res.StatusCode)).ToList();
            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(ct));
            var list = doc.RootElement.GetProperty("data").EnumerateArray().Select(t =>
                t.GetProperty("status").GetString() == "ok" ? new PushOutcome(true, null)
                    : new PushOutcome(false, t.TryGetProperty("details", out var d) && d.TryGetProperty("error", out var e) ? e.GetString() : "error")).ToList();
            while (list.Count < messages.Count) list.Add(new PushOutcome(false, "no answer"));
            return list;
        }
        catch (Exception ex) { log.LogWarning("Push send failed ({Kind})", ex.GetType().Name); return messages.Select(_ => new PushOutcome(false, "unavailable")).ToList(); }
    }
}

/// <summary>
/// Turns newly recorded service events into push notifications for registered devices. It reads the history that the web portal already writes, so no workflow code
/// changes: a cursor remembers the last event handled, a log of (event, device) pairs prevents a second push, and the very first run only sets the cursor so old
/// history is never pushed. Bodies contain only the ticket number and a plain event label, never a code, a phone number or a position.
/// </summary>
public sealed class PushDispatcher(ServiceDelivery delivery, IPushSender sender, IDataProtectionProvider protection)
{
    public record Row(long Id, string Event, int VisitId, string Number, string Customer, string? Technician, int? RegionId, string Actor);
    public static IDataProtector Protector(IDataProtectionProvider p) => p.CreateProtector("Service.PushToken.v1");
    public static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
    public static readonly Regex TokenFormat = new(@"^Expo(nent)?PushToken\[[A-Za-z0-9_\-]{8,80}\]$", RegexOptions.Compiled);

    /// <returns>how many pushes were handed to the provider</returns>
    public async Task<int> Run(string? company = null, CancellationToken ct = default)
    {
        using var db = delivery.Connect();
        var companies = (await db.QueryAsync<string>("SELECT DISTINCT Company FROM dbo.SvcDevices WHERE Revoked=0 AND (@company IS NULL OR Company=@company)", new { company })).ToList();
        var sent = 0;
        foreach (var co in companies)
        {
            var cursor = await db.QuerySingleOrDefaultAsync<long?>("SELECT LastHistoryId FROM dbo.SvcPushCursor WHERE Company=@co", new { co });
            if (cursor == null)
            {
                await db.ExecuteAsync("INSERT dbo.SvcPushCursor(Company,LastHistoryId) VALUES(@co,ISNULL((SELECT MAX(Id) FROM dbo.SvcHistory WHERE Company=@co),0))", new { co });
                continue;
            }
            var events = (await db.QueryAsync<Row>(@"SELECT TOP(200) h.Id,h.Event,h.VisitId,v.Number,v.Customer,v.Technician,v.RegionId,h.Actor FROM dbo.SvcHistory h
                JOIN dbo.SvcVisits v ON v.Company=h.Company AND v.Id=h.VisitId WHERE h.Company=@co AND h.Id>@cursor ORDER BY h.Id", new { co, cursor })).ToList();
            if (events.Count == 0) continue;
            var prot = Protector(protection);
            foreach (var e in events)
            {
                var targets = new List<(string Principal, string Text)>();
                if (MobileEvents.Customer.TryGetValue(e.Event, out var ct1) && !e.Actor.StartsWith("customer:"))
                {
                    var cid = await db.QuerySingleOrDefaultAsync<int?>("SELECT TOP(1) Id FROM dbo.SvcCustomers WHERE Company=@co AND Name=@name", new { co, name = e.Customer });
                    if (cid != null) targets.Add(("customer:" + cid, ct1));
                }
                if (MobileEvents.Staff.TryGetValue(e.Event, out var st))
                {
                    if (MobileEvents.Technician.Contains(e.Event) && !string.IsNullOrEmpty(e.Technician)) targets.Add((e.Technician, st));
                    if (MobileEvents.Admin.Contains(e.Event) && e.RegionId != null)
                        foreach (var admin in await db.QueryAsync<string>(@"SELECT u FROM (SELECT AdminUser u FROM dbo.SvcRegions WHERE Company=@co AND Id=@r UNION SELECT BackupAdminUser FROM dbo.SvcRegions WHERE Company=@co AND Id=@r
                            UNION SELECT EscalationUser FROM dbo.SvcRegions WHERE Company=@co AND Id=@r) x WHERE u IS NOT NULL", new { co, r = e.RegionId }))
                            targets.Add((admin, st));
                }
                var batch = new List<(int DeviceId, PushMessage Message)>();
                foreach (var (principal, text) in targets.Where(t => !string.Equals(t.Principal, e.Actor, StringComparison.OrdinalIgnoreCase)).DistinctBy(t => t.Principal.ToLowerInvariant()))
                    foreach (var d in await db.QueryAsync<(int Id, string ProtectedToken)>(@"SELECT d.Id,d.ProtectedToken FROM dbo.SvcDevices d WHERE d.Company=@co AND d.Principal=@principal AND d.Revoked=0
                        AND NOT EXISTS(SELECT 1 FROM dbo.SvcPushLog l WHERE l.HistoryId=@id AND l.DeviceId=d.Id)", new { co, principal, id = e.Id }))
                    {
                        string token;
                        try { token = prot.Unprotect(d.ProtectedToken); } catch { continue; }
                        batch.Add((d.Id, new PushMessage(token, "AITS Service", $"{e.Number} · {text}", new { visitId = e.VisitId, number = e.Number, kind = "ticket" })));
                    }
                if (batch.Count == 0) continue;
                var outcomes = await sender.Send(batch.Select(b => b.Message).ToList(), ct);
                for (var i = 0; i < batch.Count; i++)
                {
                    var o = i < outcomes.Count ? outcomes[i] : new PushOutcome(false, "no answer");
                    await db.ExecuteAsync("INSERT dbo.SvcPushLog(HistoryId,DeviceId,Status) VALUES(@id,@dev,@status)", new { id = e.Id, dev = batch[i].DeviceId, status = o.Ok ? "Sent" : "Failed" });
                    if (o.Ok) sent++;
                    else if (o.Error == "DeviceNotRegistered") await db.ExecuteAsync("UPDATE dbo.SvcDevices SET Revoked=1,RevokedAt=SYSUTCDATETIME() WHERE Id=@dev", new { dev = batch[i].DeviceId });
                }
            }
            await db.ExecuteAsync("UPDATE dbo.SvcPushCursor SET LastHistoryId=@last,UpdatedAt=SYSUTCDATETIME() WHERE Company=@co", new { co, last = events.Max(x => x.Id) });
        }
        return sent;
    }
}

public sealed class PushWorker(IServiceScopeFactory scopes, IConfiguration config, ILogger<PushWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        if (!config.GetValue("Push:Enabled", false)) return;
        while (!stop.IsCancellationRequested)
        {
            try { using var scope = scopes.CreateScope(); await scope.ServiceProvider.GetRequiredService<PushDispatcher>().Run(null, stop); }
            catch (Exception ex) when (ex is not OperationCanceledException) { log.LogWarning("Push run failed ({Kind})", ex.GetType().Name); }
            try { await Task.Delay(TimeSpan.FromSeconds(20), stop); } catch (OperationCanceledException) { }
        }
    }
}

public record InboxItem(long Id, int VisitId, string Number, DateTime At, bool IsRead, string Event, string Title, string? Customer);
public record Inbox(List<InboxItem> Items, int Unread);

/// <summary>Inbox queries shared by the customer and staff endpoints.</summary>
public static class MobileInbox
{
    sealed record Raw(long Id, string Ev, int VisitId, string Number, DateTime At, string? Customer, bool IsRead);

    static Inbox Build(IEnumerable<Raw> rows, Dictionary<string, string> labels)
    {
        var items = rows.Select(r => new InboxItem(r.Id, r.VisitId, r.Number, r.At, r.IsRead, r.Ev, labels[r.Ev], r.Customer)).ToList();
        return new Inbox(items, items.Count(i => !i.IsRead));
    }

    public static async Task<Inbox> Customer(IDbConnection db, string company, string customerName, string principal) =>
        Build(await db.QueryAsync<Raw>(@"SELECT TOP(60) h.Id AS Id,h.Event AS Ev,v.Id AS VisitId,v.Number AS Number,h.Recorded AS At,CAST(NULL AS nvarchar(200)) AS Customer,
                CAST(CASE WHEN r.HistoryId IS NULL THEN 0 ELSE 1 END AS bit) AS IsRead
            FROM dbo.SvcHistory h JOIN dbo.SvcVisits v ON v.Company=h.Company AND v.Id=h.VisitId
            LEFT JOIN dbo.SvcInboxRead r ON r.Company=h.Company AND r.Principal=@principal AND r.HistoryId=h.Id
            WHERE h.Company=@company AND v.Customer=@name AND h.Event IN (" + MobileEvents.EventList(MobileEvents.Customer.Keys) + ") ORDER BY h.Id DESC",
            new { company, name = customerName, principal }), MobileEvents.Customer);

    public static async Task<Inbox> Staff(IDbConnection db, string company, string me, bool all) =>
        Build(await db.QueryAsync<Raw>(@"SELECT TOP(60) h.Id AS Id,h.Event AS Ev,v.Id AS VisitId,v.Number AS Number,h.Recorded AS At,v.Customer AS Customer,
                CAST(CASE WHEN r.HistoryId IS NULL THEN 0 ELSE 1 END AS bit) AS IsRead
            FROM dbo.SvcHistory h JOIN dbo.SvcVisits v ON v.Company=h.Company AND v.Id=h.VisitId
            LEFT JOIN dbo.SvcInboxRead r ON r.Company=h.Company AND r.Principal=@me AND r.HistoryId=h.Id
            WHERE h.Company=@company AND h.Actor<>@me AND h.Event IN (" + MobileEvents.EventList(MobileEvents.Staff.Keys) + @")
              AND ( (v.Technician=@me AND h.Event IN (" + MobileEvents.EventList(MobileEvents.Technician) + @"))
                 OR (h.Event IN (" + MobileEvents.EventList(MobileEvents.Admin) + @") AND (@all=1 OR v.RegionId IN (SELECT Id FROM dbo.SvcRegions WHERE Company=@company AND (AdminUser=@me OR BackupAdminUser=@me OR EscalationUser=@me)))) )
            ORDER BY h.Id DESC", new { company, me, all = all ? 1 : 0 }), MobileEvents.Staff);

    public static async Task MarkRead(IDbConnection db, string company, string principal, IEnumerable<long> ids)
    {
        foreach (var id in ids.Distinct().Take(200))
            await db.ExecuteAsync("IF NOT EXISTS(SELECT 1 FROM dbo.SvcInboxRead WHERE Company=@company AND Principal=@principal AND HistoryId=@id) INSERT dbo.SvcInboxRead(Company,Principal,HistoryId) VALUES(@company,@principal,@id)", new { company, principal, id });
    }

    public static async Task<MobileResult> Register(IDbConnection db, IDataProtectionProvider protection, string company, string principal, string kind, string? token, string? platform)
    {
        token = (token ?? "").Trim();
        if (!PushDispatcher.TokenFormat.IsMatch(token)) return new MobileResult(false, "That is not a valid device token.");
        platform = (platform ?? "").ToLowerInvariant();
        if (platform is not ("android" or "ios" or "web")) return new MobileResult(false, "Platform must be android, ios or web.");
        var hash = PushDispatcher.Hash(token);
        var sealedToken = PushDispatcher.Protector(protection).Protect(token);
        // a token belongs to one person at a time: a phone passed to someone else is re-pointed, never shared
        var n = await db.ExecuteAsync("UPDATE dbo.SvcDevices SET Principal=@principal,Kind=@kind,Platform=@platform,ProtectedToken=@sealedToken,LastSeen=SYSUTCDATETIME(),Revoked=0,RevokedAt=NULL WHERE Company=@company AND TokenHash=@hash",
            new { company, principal, kind, platform, sealedToken, hash });
        if (n == 0) await db.ExecuteAsync("INSERT dbo.SvcDevices(Company,Principal,Kind,Platform,TokenHash,ProtectedToken) VALUES(@company,@principal,@kind,@platform,@hash,@sealedToken)",
            new { company, principal, kind, platform, hash, sealedToken });
        return new MobileResult(true, null);
    }

    public static async Task<int> Revoke(IDbConnection db, string company, string principal, string? token) =>
        string.IsNullOrWhiteSpace(token) ? 0 : await db.ExecuteAsync("UPDATE dbo.SvcDevices SET Revoked=1,RevokedAt=SYSUTCDATETIME() WHERE Company=@company AND Principal=@principal AND TokenHash=@hash AND Revoked=0",
            new { company, principal, hash = PushDispatcher.Hash(token.Trim()) });
}

public record MobileResult(bool Ok, string? Message);
