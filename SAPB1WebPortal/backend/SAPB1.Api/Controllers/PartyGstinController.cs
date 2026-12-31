using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers;

[ApiController, Authorize, RequireErpAccess, Route("api/erp/party-gstin"), ResponseCache(NoStore=true)]
public sealed class PartyGstinController(ErpNextGateway gw) : ControllerBase
{
    public sealed record LookupInput(string PartyType, string Gstin);
    [HttpPost]
    public async Task<IActionResult> Lookup(LookupInput input,CancellationToken ct)
    {
        var module=input.PartyType switch { "Customer"=>"Sales", "Supplier"=>"Purchasing", _=>null };
        if(module==null || !await ErpAccess.Can(HttpContext,module,ErpAction.Read)
            || !ErpPolicy.Allows(gw.Site(),gw.Flags(module),ErpAction.Read))
            return StatusCode(403,ApiResponse<object>.Fail("Access denied."));
        var gstin=(input.Gstin??"").Trim().ToUpperInvariant();
        if(!Regex.IsMatch(gstin,@"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$"))
            return BadRequest(ApiResponse<object>.Fail("Enter a valid 15-character GSTIN."));
        try
        {
            var r=await gw.Send(gw.Site()!,HttpMethod.Post,
                "method/india_compliance.gst_india.utils.gstin_info.get_gstin_info",new {gstin},ct);
            if(!r.TryGetProperty("message",out var info) || info.ValueKind!=JsonValueKind.Object
                || !info.TryGetProperty("gstin",out var returned) || returned.GetString()!=gstin)
                return BadRequest(ApiResponse<object>.Fail("No GSTIN details returned. Check India Compliance API settings."));
            return Ok(ApiResponse<JsonElement>.Ok(info));
        }
        catch(ErpRejected e){return BadRequest(ApiResponse<object>.Fail(e.Message));}
        catch(ErpUncertain e){return StatusCode(502,ApiResponse<object>.Fail(e.Message));}
        catch(System.Security.Cryptography.CryptographicException){return BadRequest(ApiResponse<object>.Fail("Check ERPNext credentials."));}
    }
}
