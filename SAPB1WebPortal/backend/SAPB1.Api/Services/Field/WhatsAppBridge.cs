using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace SAPB1.Api.Services.Field;

/// <summary>
/// Client for the loopback whatsapp-web.js bridge (messaging/server.cjs). The bridge holds the WhatsApp session; this class only forwards. Disabled unless
/// WhatsApp:BridgeEnabled=true and a secret exists (WhatsApp:BridgeSecret, or the file %LOCALAPPDATA%\AITS-WhatsApp\bridge.secret written by Start-WhatsAppBridge.ps1).
/// The bridge refuses any number not on its approved list and any automatic send until switched on, independently of this portal.
/// </summary>
public class WhatsAppBridge(IConfiguration config, IHttpClientFactory clients, ILogger<WhatsAppBridge> log)
{
    string? Secret()
    {
        var s = config["WhatsApp:BridgeSecret"];
        if (!string.IsNullOrWhiteSpace(s)) return s;
        var file = Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? "", "AITS-WhatsApp", "bridge.secret");
        return File.Exists(file) ? File.ReadAllText(file).Trim() : null;
    }
    public virtual bool Configured => config.GetValue("WhatsApp:BridgeEnabled", false) && Secret() is { Length: >= 40 };
    Uri Base
    {
        get
        {
            var u = new Uri(config["WhatsApp:BridgeUrl"] ?? "http://127.0.0.1:5279");
            if (!u.IsLoopback) throw new InvalidOperationException("The WhatsApp bridge must be on this machine.");
            return u;
        }
    }

    async Task<JsonElement?> Call(string path, object body)
    {
        if (!Configured) return null;
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, new Uri(Base, path)) { Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json") };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Secret());
            using var client = clients.CreateClient("WhatsAppBridge");
            client.Timeout = TimeSpan.FromSeconds(30);
            using var res = await client.SendAsync(req);
            if (!res.IsSuccessStatusCode) return null;
            return JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement.Clone();
        }
        catch (Exception ex) { log.LogWarning("WhatsApp bridge call {Path} failed ({Kind})", path, ex.GetType().Name); return null; }
    }

    public virtual Task<JsonElement?> Status() => Call("/status", new { });
    public virtual Task<JsonElement?> Connect() => Call("/connect", new { });
    public virtual Task<JsonElement?> Disconnect() => Call("/disconnect", new { });
    public virtual Task<JsonElement?> Allow(IEnumerable<string> phones) => Call("/allow", new { phones });
    public virtual Task<JsonElement?> Toggle(bool enabled) => Call("/toggle", new { enabled });

    /// <summary>Returns the bridge's answer: Sent, Blocked (number not approved), Paused (automatic sending off), Failed, Expired, Unconfirmed — or Unavailable.</summary>
    public virtual async Task<string> Send(string id, string phone, string text, bool test, TimeSpan life, (string Name, byte[] Data, string Mime)? document = null)
    {
        var r = await Call("/send", new { id, phone, text, test, deadline = DateTimeOffset.UtcNow.Add(life).ToUnixTimeMilliseconds(), document = document is { } d ? new { name = d.Name, data = Convert.ToBase64String(d.Data), mime = d.Mime } : null });
        return r is { } v && v.TryGetProperty("status", out var s) ? s.GetString() ?? "Failed" : "Unavailable";
    }
}
