using Dapper;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;

namespace SAPB1.Api.Controllers;

// Messaging switches, templates and history (db/052). Everything is OFF until an administrator with Service.Approve switches it on.
public sealed partial class FieldServiceController
{
    static readonly Dictionary<string, string> DefaultTemplates = new()
    {
        ["Registered"] = "Your service request {number} is registered. We will assign a technician shortly.",
        ["Assigned"] = "{number}: technician {technician} has been assigned to your request.",
    };
    public record MessagingInput(bool AutoNotifications, bool OtpDelivery, int Version);
    public record TemplateInput(string EventKey, string Body, bool Enabled);

    [HttpGet("messaging"), RequirePermission("Service.Masters")]
    public IActionResult Messaging()
    {
        using var db = delivery.Connect();
        var s = db.QuerySingleOrDefault("SELECT AutoNotifications auto,OtpDelivery otp,Provider provider,Version version,UpdatedBy updatedBy,UpdatedAt updatedAt FROM dbo.SvcMessageSettings WHERE Company=@Company", new { Company });
        var saved = db.Query("SELECT EventKey eventKey,Body body,Enabled enabled FROM dbo.SvcMessageTemplates WHERE Company=@Company", new { Company }).ToDictionary(x => (string)x.eventKey);
        var templates = DefaultTemplates.Select(d => saved.TryGetValue(d.Key, out var t) ? new { eventKey = d.Key, body = (string)t.body, enabled = (bool)t.enabled, custom = true } : new { eventKey = d.Key, body = d.Value, enabled = true, custom = false });
        var history = db.Query(@"SELECT TOP(100) Id id,VisitId visitId,Channel channel,Recipient recipient,Event event_,Status status,CreatedAt createdAt FROM dbo.SvcMessages WHERE Company=@Company ORDER BY Id DESC", new { Company });
        return OkData(new { autoNotifications = s != null && (bool)s.auto, otpDelivery = s != null && (bool)s.otp, version = s == null ? 0 : (int)s.version, provider = s == null ? "WhatsAppWeb" : (string)s.provider,
            updatedBy = s?.updatedBy, updatedAt = s?.updatedAt, demo = delivery.Demo, channels = delivery.Channels, templates, history });
    }

    [HttpPost("messaging"), RequirePermission("Service.Approve")]
    public async Task<IActionResult> SaveMessaging(MessagingInput input)
    {
        var result = await Write((db, tx) =>
    {
        var p = new { Company, Me, input.AutoNotifications, input.OtpDelivery, input.Version };
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcMessageSettings WHERE Company=@Company", p, tx) == 0)
        {
            Check(input.Version == 0, "The settings changed. Refresh them first.");
            db.Execute("INSERT dbo.SvcMessageSettings(Company,AutoNotifications,OtpDelivery,UpdatedBy,UpdatedAt) VALUES(@Company,@AutoNotifications,@OtpDelivery,@Me,SYSUTCDATETIME())", p, tx);
        }
        else
            Check(db.Execute("UPDATE dbo.SvcMessageSettings SET AutoNotifications=@AutoNotifications,OtpDelivery=@OtpDelivery,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME(),Version=Version+1 WHERE Company=@Company AND Version=@Version", p, tx) == 1,
                "The settings changed. Refresh them first.");
        Audit(db, tx, "Messaging", Company, "Switches", $"notifications={(input.AutoNotifications ? "ON" : "OFF")}; codes={(input.OtpDelivery ? "ON" : "OFF")}");
        return OkData(new { ok = true });
    });
        // the bridge has its own automatic-sending flag: it is on only while some company has a switch on
        if (result is OkObjectResult && bridge.Configured)
        {
            using var db = delivery.Connect();
            await bridge.Toggle(db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcMessageSettings WHERE AutoNotifications=1 OR OtpDelivery=1") > 0);
        }
        return result;
    }

    [HttpPost("messaging/templates"), RequirePermission("Service.Masters")]
    public Task<IActionResult> SaveTemplate(TemplateInput input) => Write((db, tx) =>
    {
        Check(DefaultTemplates.ContainsKey(input.EventKey), "Unknown message type.");
        var body = Field(input.Body, 500);
        Check(!System.Text.RegularExpressions.Regex.IsMatch(body, @"\b\d{6}\b"), "A template cannot contain a code. Codes are added by the system.");
        var p = new { Company, Me, input.EventKey, body, input.Enabled };
        if (db.Execute("UPDATE dbo.SvcMessageTemplates SET Body=@body,Enabled=@Enabled,UpdatedBy=@Me,UpdatedAt=SYSUTCDATETIME() WHERE Company=@Company AND EventKey=@EventKey", p, tx) == 0)
            db.Execute("INSERT dbo.SvcMessageTemplates(Company,EventKey,Body,Enabled,UpdatedBy,UpdatedAt) VALUES(@Company,@EventKey,@body,@Enabled,@Me,SYSUTCDATETIME())", p, tx);
        Audit(db, tx, "Template", input.EventKey, "Saved");
        return OkData(new { ok = true });
    });

    // ---------------------------------------------------------------- WhatsApp connection (whatsapp-web.js bridge on this machine)
    public record RecipientInput(string Phone, string? Label);
    public record TestInput(string Phone);

    async Task<object> WhatsAppState(System.Data.IDbConnection db)
    {
        var recipients = db.Query("SELECT Id id,Phone phone,Label label,AddedBy addedBy,AddedAt addedAt FROM dbo.SvcWhatsAppRecipients WHERE Company=@Company AND Active=1 ORDER BY Id", new { Company })
            .Select(r => new { r.id, phone = "•••• " + ((string)r.phone)[^4..], full = (string)r.phone, r.label, r.addedBy, r.addedAt }).ToList();
        var st = bridge.Configured ? await bridge.Status() : null;
        return new
        {
            configured = bridge.Configured, reachable = st != null,
            state = st is { } a && a.TryGetProperty("state", out var s1) ? s1.GetString() : "Not started",
            account = st is { } b && b.TryGetProperty("account", out var s2) ? s2.GetString() : null,
            qr = st is { } c && c.TryGetProperty("qr", out var s3) ? s3.GetString() : null,
            automatic = st is { } d && d.TryGetProperty("automatic", out var s4) && s4.ValueKind == System.Text.Json.JsonValueKind.True,
            recipients
        };
    }

    [HttpGet("messaging/whatsapp"), RequirePermission("Service.Masters")]
    public async Task<IActionResult> WhatsApp() { using var db = delivery.Connect(); return OkData(await WhatsAppState(db)); }

    [HttpPost("messaging/whatsapp/connect"), RequirePermission("Service.Approve")]
    public async Task<IActionResult> WhatsAppConnect()
    {
        if (!bridge.Configured) return Error("The WhatsApp bridge is not started on this machine. Run Start-WhatsAppBridge.ps1 and start the portal with WhatsApp__BridgeEnabled=true.");
        using var db = delivery.Connect();
        await bridge.Allow(db.Query<string>("SELECT DISTINCT Phone FROM dbo.SvcWhatsAppRecipients WHERE Active=1"));
        if (await bridge.Connect() == null) return Error("The bridge did not answer.");
        Audit(db, null, "Messaging", Company, "WhatsAppConnect");
        return OkData(await WhatsAppState(db));
    }

    [HttpPost("messaging/whatsapp/disconnect"), RequirePermission("Service.Approve")]
    public async Task<IActionResult> WhatsAppDisconnect()
    {
        using var db = delivery.Connect();
        await bridge.Disconnect();
        Audit(db, null, "Messaging", Company, "WhatsAppDisconnect");
        return OkData(await WhatsAppState(db));
    }

    [HttpPost("messaging/whatsapp/recipients"), RequirePermission("Service.Approve")]
    public async Task<IActionResult> AddRecipient(RecipientInput input)
    {
        string phone;
        try { phone = Phone(input.Phone); } catch (Rule ex) { return Error(ex.Message); }
        using var db = delivery.Connect();
        var label = NullIfEmpty(input.Label?.Trim());
        if (label is { Length: > 100 }) return Error("Label: up to 100 characters.");
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcWhatsAppRecipients WHERE Company=@Company AND Active=1", new { Company }) >= 20) return Error("Up to 20 approved numbers.");
        if (db.Execute("UPDATE dbo.SvcWhatsAppRecipients SET Active=1,Label=@label WHERE Company=@Company AND Phone=@phone", new { Company, phone, label }) == 0)
            db.Execute("INSERT dbo.SvcWhatsAppRecipients(Company,Phone,Label,AddedBy) VALUES(@Company,@phone,@label,@Me)", new { Company, phone, label, Me });
        Audit(db, null, "Messaging", Company, "RecipientApproved", "•••• " + phone[^4..]);
        if (bridge.Configured) await bridge.Allow(db.Query<string>("SELECT DISTINCT Phone FROM dbo.SvcWhatsAppRecipients WHERE Active=1"));
        return OkData(await WhatsAppState(db));
    }

    [HttpDelete("messaging/whatsapp/recipients/{id:int}"), RequirePermission("Service.Approve")]
    public async Task<IActionResult> RemoveRecipient(int id)
    {
        using var db = delivery.Connect();
        db.Execute("UPDATE dbo.SvcWhatsAppRecipients SET Active=0 WHERE Company=@Company AND Id=@id", new { Company, id });
        Audit(db, null, "Messaging", Company, "RecipientRemoved", id.ToString());
        if (bridge.Configured) await bridge.Allow(db.Query<string>("SELECT DISTINCT Phone FROM dbo.SvcWhatsAppRecipients WHERE Active=1"));
        return OkData(await WhatsAppState(db));
    }

    /// <summary>One explicit test message to an approved number. It is sent even while automatic notifications are off; nothing else is.</summary>
    [HttpPost("messaging/whatsapp/test"), RequirePermission("Service.Approve")]
    public async Task<IActionResult> WhatsAppTest(TestInput input)
    {
        if (!bridge.Configured) return Error("The WhatsApp bridge is not started on this machine.");
        using var db = delivery.Connect();
        if (db.ExecuteScalar<int>("SELECT COUNT(*) FROM dbo.SvcWhatsAppRecipients WHERE Company=@Company AND Active=1 AND Phone=@Phone", new { Company, input.Phone }) != 1)
            return Error("Approve this number first.");
        var answer = await bridge.Send($"{Company}:test:{Guid.NewGuid():N}", input.Phone, "AITS Portal test message. If you can read this, WhatsApp delivery works.", true, TimeSpan.FromMinutes(2));
        db.Execute("INSERT dbo.SvcMessages(Company,VisitId,Channel,Recipient,Event,Status) VALUES(@Company,0,'WhatsApp','Admin','Test',@s)", new { Company, s = answer == "Sent" ? "Accepted" : answer });
        Audit(db, null, "Messaging", Company, "TestMessage", answer);
        return answer == "Sent" ? OkData(new { sent = true }) : Error(answer switch
        {
            "Blocked" => "The bridge does not have this number approved.", "Failed" => "WhatsApp did not accept the message. Is the phone connected and is the number on WhatsApp?",
            "Unavailable" => "The bridge did not answer.", _ => "Not sent: " + answer
        });
    }
}
