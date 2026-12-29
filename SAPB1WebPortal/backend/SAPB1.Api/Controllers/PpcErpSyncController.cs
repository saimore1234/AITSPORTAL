using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Services.Ppc;

namespace SAPB1.Api.Controllers;

/// <summary>Sends portal BOMs and work orders to ERPNext through the shared sync engine. It obeys the company's ERPNext mode and the Manufacturing module switches; with the defaults nothing is sent.</summary>
[Route("api/ppc/erp")]
public class PpcErpSyncController(PpcErpMapper mapper) : PpcMasterControllerBase
{
    [HttpPost("bom/{id:int}"), RequirePermission("PPC.Edit")]
    public async Task<IActionResult> Bom(int id, [FromQuery] bool submit, CancellationToken ct) => Ok(ApiResponse<object>.Ok(await mapper.PushBom(Company, id, submit, ct)));

    [HttpPost("work-orders/{id:int}"), RequirePermission("PPC.Edit")]
    public async Task<IActionResult> WorkOrder(int id, [FromQuery] bool submit, CancellationToken ct) => Ok(ApiResponse<object>.Ok(await mapper.PushWorkOrder(Company, id, submit, ct)));
}
