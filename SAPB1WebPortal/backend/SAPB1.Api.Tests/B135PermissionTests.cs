using System.Reflection;
using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.Extensions.DependencyInjection;
using SAPB1.Api.Controllers;
using SAPB1.Api.Auth;
using Xunit;

public class B135PermissionTests
{
    [Theory]
    [InlineData(typeof(Batch135Controller))]
    [InlineData(typeof(Batch135PlantController))]
    public async Task NonAdminPpcPermissions(Type controller)
    {
        using var services = new ServiceCollection().BuildServiceProvider();
        var endpoints = controller.GetMethods().Where(m => m.GetCustomAttribute<HttpMethodAttribute>() != null).ToArray();
        Assert.NotEmpty(endpoints);
        foreach (var method in endpoints)
        {
            var write = method.GetCustomAttribute<HttpGetAttribute>() == null;
            var filters = controller.GetCustomAttributes<RequirePermissionAttribute>(true)
                .Concat(method.GetCustomAttributes<RequirePermissionAttribute>(true)).ToArray();
            foreach (var role in new[]{"None","View","Edit"})
            {
                var http = new DefaultHttpContext {RequestServices=services,
                    User=new ClaimsPrincipal(new ClaimsIdentity(new[]{new Claim(ClaimTypes.Role,"ProductionStaff")},"test"))};
                // Simulate the request's already resolved, non-admin permission set.
                http.Items["__RoleAccess"]=new RoleAccess(false,role switch {
                    "View"=>new[]{"PPC.View"}, "Edit"=>new[]{"PPC.View","PPC.Edit"}, _=>Array.Empty<string>()});
                var ctx=new AuthorizationFilterContext(new ActionContext(http,new(),new ControllerActionDescriptor()),new List<IFilterMetadata>());
                foreach(var attribute in filters)
                    await ((IAsyncAuthorizationFilter)attribute.CreateInstance(services)).OnAuthorizationAsync(ctx);
                if(role=="None" || write && role=="View")
                    Assert.Equal(403,Assert.IsType<ObjectResult>(ctx.Result).StatusCode);
                else Assert.Null(ctx.Result);
            }
        }
    }
}
