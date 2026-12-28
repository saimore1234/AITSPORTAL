using Microsoft.AspNetCore.Mvc.Filters;

namespace SAPB1.Api.Auth;

/// <summary>
/// Gate for the generic ERP document endpoints: the caller must be able to view at least one business module the documents belong to.
/// Per-document rules (module, action, integration switches) are still applied inside each handler; this only guarantees that a
/// role with no business permissions is refused with 403 before anything else runs, like every other endpoint.
/// </summary>
public sealed class RequireErpAccessAttribute : Attribute, IFilterFactory
{
    private static readonly string[] Modules = ["Sales", "Purchase", "Inventory", "Finance", "PPC", "CRM", "ServerConfiguration"];
    public bool IsReusable => false;
    public IFilterMetadata CreateInstance(IServiceProvider serviceProvider) => new Filter();

    private sealed class Filter : IAsyncAuthorizationFilter
    {
        public async Task OnAuthorizationAsync(AuthorizationFilterContext context)
        {
            var access = await RoleAccessResolver.ResolveAsync(context.HttpContext);
            if (access is null || !Modules.Any(m => access.Allows(m, null, "View"))) context.Result = RoleAccessResolver.Forbidden();
        }
    }
}
