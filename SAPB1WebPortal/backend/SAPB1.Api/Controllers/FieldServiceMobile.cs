using Dapper;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.Services.Field;

namespace SAPB1.Api.Controllers;

// Mobile-app endpoints for staff: notification inbox and push device registration. Everything is scoped to the signed-in portal user.
public partial class FieldServiceController
{
    public record StaffDevice(string? Token, string? Platform);
    public record StaffRead(long[]? Ids, bool All = false);

    [HttpGet("notifications"), ResponseCache(NoStore = true)]
    public async Task<IActionResult> Notifications()
    {
        var rights = await RightsAsync();
        using var db = delivery.Connect();
        return OkData(await MobileInbox.Staff(db, Company, Me, rights.Masters));
    }

    [HttpPost("notifications/read")]
    public async Task<IActionResult> MarkNotificationsRead(StaffRead input)
    {
        var rights = await RightsAsync();
        using var db = delivery.Connect();
        // ids are checked against what this user can actually see in the inbox
        var visible = await MobileInbox.Staff(db, Company, Me, rights.Masters);
        var ids = visible.Items.Select(i => i.Id).ToList();
        var chosen = input.All ? ids : ids.Intersect(input.Ids ?? []).ToList();
        await MobileInbox.MarkRead(db, Company, Me, chosen);
        return OkData(new { marked = chosen.Count });
    }

    [HttpPost("devices")]
    public async Task<IActionResult> RegisterStaffDevice(StaffDevice input, [FromServices] IDataProtectionProvider protection)
    {
        using var db = delivery.Connect();
        var r = await MobileInbox.Register(db, protection, Company, Me, "Staff", input.Token, input.Platform);
        if (!r.Ok) return Error(r.Message!);
        Audit(db, null, "Device", Me, "DeviceRegistered", input.Platform ?? "");
        return OkData(new { ok = true });
    }

    [HttpPost("devices/revoke")]
    public async Task<IActionResult> RevokeStaffDevice(StaffDevice input)
    {
        using var db = delivery.Connect();
        var n = await MobileInbox.Revoke(db, Company, Me, input.Token);
        if (n > 0) Audit(db, null, "Device", Me, "DeviceRevoked");
        return OkData(new { revoked = n });
    }
}
