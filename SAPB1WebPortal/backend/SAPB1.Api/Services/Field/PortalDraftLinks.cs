using Dapper;
using SAPB1.Api.DTOs.Sales;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Services.Field;

/// <summary>
/// Documents made from a SAP document while SAP posting is off are saved as portal drafts. This lists the caller's drafts that were made FROM a given SAP document so the
/// relationship map can show them (flagged as portal drafts, never as SAP documents). Read-only.
/// </summary>
public sealed class PortalDraftLinks(IPortalConnectionFactory portal, ICompanyContext company, ILogger<PortalDraftLinks> log)
{
    static (string Type, string Route)? Target(string kind) => kind switch
    {
        "orders" => ("Sales Order", "orders"), "deliveries" => ("Delivery", "deliveries"), "invoices" => ("A/R Invoice", "invoices"), "credit-memos" => ("A/R Credit Memo", "credit-memos"), _ => null
    };

    /// <summary>Drafts whose lines point at <paramref name="baseKind"/> / <paramref name="baseEntry"/> (e.g. quotations / 43).</summary>
    public List<RelatedDocumentDto> From(string baseKind, int baseEntry)
    {
        var list = new List<RelatedDocumentDto>();
        try
        {
            if (string.IsNullOrWhiteSpace(company.CompanyCode)) return list;
            using var db = portal.CreateConnection();
            var rows = db.Query(@"SELECT d.Id,d.Kind FROM dbo.PortalDocumentDrafts d WHERE d.Company=@co AND d.Area='sales' AND d.CreatedBy=@user
                AND EXISTS(SELECT 1 FROM OPENJSON(d.Payload,'$.lines') WITH(baseKind nvarchar(30) '$.baseKind',baseEntry int '$.baseEntry') x WHERE x.baseKind=@baseKind AND x.baseEntry=@baseEntry) ORDER BY d.Id",
                new { co = company.CompanyCode, user = company.Username, baseKind, baseEntry });
            foreach (var r in rows)
                if (Target((string)r.Kind) is { } t)
                    list.Add(new RelatedDocumentDto { DocumentType = t.Type + " (portal draft)", DocEntry = (int)r.Id, DocNum = (int)r.Id, RouteSegment = t.Route, Direction = "Target", IsPortalDraft = true });
        }
        catch (Exception e) { log.LogWarning(e, "Portal drafts could not be linked to {Kind} {Entry}", baseKind, baseEntry); list.Clear(); }
        return list;
    }
}
