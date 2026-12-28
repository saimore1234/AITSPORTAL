using SAPB1.Api.Auth;

namespace SAPB1.Api.Services.Erp;

/// <summary>Imperative portal-permission check (same rules as [RequirePermission]) for actions whose module is only known at run time.</summary>
public static class ErpAccess
{
    public static async Task<bool> Can(HttpContext http, string module, ErpAction action)
    {
        var access = await RoleAccessResolver.ResolveAsync(http);
        return access != null && access.Allows(ErpModules.PermissionModule(module), null, ErpModules.PermissionAction(action));
    }

    /// <summary>Permission for a document key ("sales:orders:12", "purchase:grpo:3", "erp:Sales Order:SO-1").</summary>
    public static string? ModuleOfKey(string key)
    {
        var p = key.Split(':', 3);
        if (p.Length < 3) return null;
        return p[0] switch { "sales" => "Sales", "purchase" => "Purchasing", "erp" => ErpModules.ModuleOf(p[1]), _ => null };
    }
}
