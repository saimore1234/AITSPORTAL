using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SAPB1.Api.Auth;
using SAPB1.Api.DTOs.Common;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Erp;

namespace SAPB1.Api.Controllers;

// Portal-owned sheets associated with a verified connected Work Order.
// These records never post inventory or change the connected Job Card.
[ApiController, Authorize, RequireErpAccess, Route("api/erp/manufacturing/sheets")]
public sealed class ConnectedManufacturingSheetsController(ErpNextGateway gw, IPortalConnectionFactory portal) : ControllerBase
{
    public sealed record Change(string Card, string Kind, string Action, string SheetKey, int Version, JsonElement Payload);
    static string S(JsonElement e, string k) => e.TryGetProperty(k, out var v) && v.ValueKind != JsonValueKind.Null ? v.ToString() : "";
    static bool ValidName(string? s) => !string.IsNullOrWhiteSpace(s) && s.Length <= 200 && !s.Any(char.IsControl);
    IActionResult Bad(string text) => BadRequest(ApiResponse<object>.Fail(text));
    IActionResult Denied() => StatusCode(403, ApiResponse<object>.Fail("Manufacturing sheet access is not enabled."));

    async Task<(JsonElement Order, string Scope)?> Resolve(string card, CancellationToken ct)
    {
        var site = gw.Site();
        if (!ValidName(card) || string.IsNullOrWhiteSpace(site?.ExternalCompany) ||
            !ErpPolicy.Allows(site, gw.Flags("Manufacturing"), ErpAction.Read) ||
            !await ErpAccess.Can(HttpContext, "Manufacturing", ErpAction.Read)) return null;
        var job = await gw.Raw(site!, "Job Card", card, ct);
        var name = S(job, "work_order");
        if (!ValidName(name)) return null;
        var order = await gw.Raw(site!, "Work Order", name, ct);
        if (!string.Equals(S(order, "company"), site!.ExternalCompany, StringComparison.OrdinalIgnoreCase)) return null;
        var identity = System.Text.Json.JsonSerializer.Serialize(new[] { gw.Company, site.Origin.TrimEnd('/'), site.ExternalCompany.ToUpperInvariant(), name });
        return (order, Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(identity))));
    }

    [HttpGet]
    public async Task<IActionResult> Read([FromQuery] string card, CancellationToken ct)
    {
        try
        {
            var ctx = await Resolve(card, ct);
            if (ctx is null) return Denied();
            using var db = portal.CreateConnection();
            var rows = (await db.QueryAsync<Stored>(@"SELECT Kind,SheetKey,Version,Revision,Status,Payload,Actor,SubmittedBy,ApprovedBy,CreatedAt
                FROM dbo.PortalConnectedManufacturingSheet WHERE ScopeKey=@scope AND CompanyCode=@company ORDER BY Version DESC",
                new { scope = ctx.Value.Scope, company = gw.Company })).ToList();
            return Ok(ApiResponse<object>.Ok(new {
                order = ctx.Value.Order,
                history = rows.Select(r => new { kind = r.Kind, sheetKey = r.SheetKey, version = r.Version, revision = r.Revision, status = r.Status,
                    payload = JsonDocument.Parse(r.Payload).RootElement.Clone(), actor = r.Actor, submittedBy = r.SubmittedBy,
                    approvedBy = r.ApprovedBy, createdAt = r.CreatedAt })
            }));
        }
        catch (SqlException e) when (e.Number == 208) { return StatusCode(503, ApiResponse<object>.Fail("The connected manufacturing sheet database migration has not been applied.")); }
        catch (ErpRejected e) { return Bad(e.Message); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message)); }
    }

    sealed class Stored
    {
        public string Kind { get; set; } = "";
        public string SheetKey { get; set; } = "";
        public int Version { get; set; }
        public int Revision { get; set; }
        public string Status { get; set; } = "";
        public string Payload { get; set; } = "";
        public string Actor { get; set; } = "";
        public string? SubmittedBy { get; set; }
        public string? ApprovedBy { get; set; }
        public DateTime CreatedAt { get; set; }
    }

    [HttpPost, RequirePermission("PPC.Edit")]
    public async Task<IActionResult> Update([FromBody] Change input, CancellationToken ct)
    {
        if (!Guid.TryParseExact(input.SheetKey, "D", out _)) return Bad("Invalid sheet reference.");
        if (input.Kind is not ("batch" or "distillation") || input.Action is not ("save" or "submit" or "approve" or "revise"))
            return Bad("Choose a valid sheet and action.");
        if (input.Action == "approve" && (await RoleAccessResolver.ResolveAsync(HttpContext))?.Allows("PPC", "work-orders", "Approve") != true)
            return Denied();
        try
        {
            var ctx = await Resolve(input.Card, ct);
            if (ctx is null) return Denied();
            if (S(ctx.Value.Order, "docstatus") != "1" || S(ctx.Value.Order, "status") is "Closed" or "Cancelled" or "Stopped")
                return Bad("Sheets can only be changed for an active submitted work order.");
            if (input.Action == "save" && (input.Payload.ValueKind != JsonValueKind.Object || input.Payload.GetRawText().Length > 1000000))
                return Bad("Invalid sheet data.");
            using var db = portal.CreateConnection();
            db.Open();
            using var tx = db.BeginTransaction(IsolationLevel.Serializable);
            var args = new { scope = ctx.Value.Scope, company = gw.Company, kind = input.Kind, sheetKey = input.SheetKey };
            var last = await db.QueryFirstOrDefaultAsync<Stored>(@"SELECT TOP 1 Kind,Version,Revision,Status,Payload,Actor,SubmittedBy,ApprovedBy,CreatedAt
                FROM dbo.PortalConnectedManufacturingSheet WITH (UPDLOCK,HOLDLOCK)
                WHERE ScopeKey=@scope AND CompanyCode=@company AND Kind=@kind AND SheetKey=@sheetKey ORDER BY Version DESC", args, tx);
            if ((last?.Version ?? 0) != input.Version) return Bad("This sheet changed. Refresh before saving.");
            if (last is null && (await RoleAccessResolver.ResolveAsync(HttpContext))?.Allows("PPC", "work-orders", "Create") != true) return Denied();
            string status = last?.Status ?? "Draft";
            int revision = last?.Revision ?? 0;
            string payload = last?.Payload ?? "{}";
            string? submitted = last?.SubmittedBy, approved = last?.ApprovedBy;
            if (input.Action == "save")
            {
                if (status != "Draft") return Bad("Revise the sheet before editing.");
                payload = input.Payload.GetRawText();
            }
            else if (input.Action == "submit")
            {
                if (last is null || status != "Draft") return Bad("Save a draft before submitting.");
                using var doc = JsonDocument.Parse(payload);
                var root = doc.RootElement;
                if (string.IsNullOrWhiteSpace(S(root, "batchNo")) || !root.TryGetProperty("batchQty", out var qty) ||
                    !qty.TryGetDecimal(out var q) || q <= 0) return Bad("Enter a batch number and positive batch quantity.");
                if (input.Kind == "distillation" && (!root.TryGetProperty("readings", out var readings) || readings.ValueKind != JsonValueKind.Array || readings.GetArrayLength() == 0))
                    return Bad("Record at least one distillation reading before submitting.");
                if (input.Kind == "batch" && root.TryGetProperty("safety", out var safety) && safety.ValueKind == JsonValueKind.Array &&
                    safety.EnumerateArray().Any(x => S(x, "state") == "Pending")) return Bad("Complete the safety checks before submitting.");
                status = "Submitted"; submitted = gw.Actor; approved = null;
            }
            else if (input.Action == "approve")
            {
                if (status != "Submitted" || string.Equals(submitted, gw.Actor, StringComparison.OrdinalIgnoreCase))
                    return Bad("A different authorized user must approve the submitted sheet.");
                status = "Approved"; approved = gw.Actor;
            }
            else
            {
                if (status == "Draft") return Bad("The current sheet is already a draft.");
                status = "Draft"; revision++; submitted = null; approved = null;
            }
            var version = (last?.Version ?? 0) + 1;
            await db.ExecuteAsync(@"INSERT dbo.PortalConnectedManufacturingSheet
                (ScopeKey,CompanyCode,WorkOrderName,Kind,SheetKey,Version,Revision,Status,Payload,Actor,SubmittedBy,ApprovedBy)
                VALUES(@scope,@company,@order,@kind,@sheetKey,@version,@revision,@status,@payload,@actor,@submitted,@approved)",
                new { args.scope, args.company, args.kind, args.sheetKey, order = S(ctx.Value.Order, "name"), version, revision, status, payload, actor = gw.Actor, submitted, approved }, tx);
            tx.Commit();
            return Ok(ApiResponse<object>.Ok(new { version }));
        }
        catch (SqlException e) when (e.Number == 208) { return StatusCode(503, ApiResponse<object>.Fail("The connected manufacturing sheet database migration has not been applied.")); }
        catch (ErpRejected e) { return Bad(e.Message); }
        catch (ErpUncertain e) { return StatusCode(502, ApiResponse<object>.Fail(e.Message)); }
    }
}
