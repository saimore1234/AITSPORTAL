using System.Data;
using Dapper;
using SkiaSharp;

namespace SAPB1.Api.Services.Field;

public sealed partial class ServiceReportBuilder
{
    static string Money(object? v) => ((decimal)(v ?? 0m)).ToString("N2");
    static string Plain(string s) => s switch
    {
        "NonComprehensive" => "Non-comprehensive", "LabourOnly" => "Labour only", "HalfYearly" => "Half yearly", "PendingApproval" => "Pending approval", _ => s
    };

    /// <summary>
    /// The AMC agreement for one contract, drawn from the stored contract: parties, term, scope by contract type, commercials, every covered machine with its included and excluded
    /// spares, the standard terms plus the contract's own conditions, and signature blocks. A contract that is not approved yet is stamped as a draft. Rebuilt on every request.
    /// </summary>
    public byte[]? BuildAgreement(IDbConnection db, string company, int amcId, string brand = "AITS Service")
    {
        var c = db.QuerySingleOrDefault(@"SELECT c.AmcNumber,c.Status,c.ContractType,c.StartDate,c.EndDate,c.Frequency,c.IncludedVisits,c.Amount,c.TaxPercent,c.TaxAmount,c.Total,c.PaymentTerms,c.PaymentStatus,
                c.SlaResponseHours,c.Terms,c.ApprovedBy,c.ApprovedAt,cu.Name Customer,cu.BillingAddress,cu.Gstin,cu.PrimaryContact,s.Site,s.Address SiteAddress,r.Name Region
            FROM dbo.SvcAmcContracts c JOIN dbo.SvcCustomers cu ON cu.Company=c.Company AND cu.Id=c.CustomerId
            LEFT JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.CustomerId AND s.Code=c.SiteCode LEFT JOIN dbo.SvcRegions r ON r.Id=c.RegionId
            WHERE c.Company=@company AND c.Id=@amcId", new { company, amcId });
        if (c == null) return null;
        var machines = db.Query(@"SELECT a.EquipmentCode,a.Item,a.Serial,e.Coverage,e.Frequency,e.IncludedSpares,e.ExcludedSpares
            FROM dbo.SvcAmcEquipment e JOIN dbo.SvcAssets a ON a.Company=e.Company AND a.Id=e.AssetId WHERE e.Company=@company AND e.AmcId=@amcId AND e.Active=1 ORDER BY e.Id", new { company, amcId }).ToList();
        string status = c.Status;
        bool approved = status is "Approved" or "Active" or "Suspended" or "Expired" or "Renewed";

        using var ms = new MemoryStream();
        using (var doc = SKDocument.CreatePdf(ms, new SKDocumentPdfMetadata { Title = $"AMC agreement {(string)c.AmcNumber}", Author = brand, Creator = brand }))
        using (var pg = new Page(doc, $"{brand} · AMC agreement {(string)c.AmcNumber}"))
        {
            using (var band = new SKPaint { Color = Brand }) pg.Canvas.DrawRect(0, 0, W, 70, band);
            using (var t = Text(20, true, SKColors.White)) pg.Canvas.DrawText(brand, M, 32, t);
            using (var t = Text(11, false, SKColor.Parse("#C9D6E6"))) pg.Canvas.DrawText($"Annual maintenance contract  ·  {(string)c.AmcNumber}", M, 52, t);
            pg.Y = 86;
            if (!approved) Para(pg, $"DRAFT — this contract is {Plain(status)}. It is not binding until it has been approved.", 10, true, SKColor.Parse("#A33A2B"));

            Heading(pg, "Parties");
            Pair(pg, "Service provider", brand);
            Pair(pg, "Customer", (string)c.Customer);
            if (c.PrimaryContact != null) Pair(pg, "Contact person", (string)c.PrimaryContact);
            if (c.BillingAddress != null) Pair(pg, "Billing address", (string)c.BillingAddress);
            if (c.Gstin != null) Pair(pg, "GSTIN", (string)c.Gstin);
            Pair(pg, "Service location", c.Site == null ? null : (string)c.Site + (c.SiteAddress != null ? ", " + (string)c.SiteAddress : ""));
            if (c.Region != null) Pair(pg, "Service region", (string)c.Region);

            Heading(pg, "Term and service");
            Pair(pg, "Agreement number", (string)c.AmcNumber);
            Pair(pg, "Status", Plain(status));
            Pair(pg, "Contract type", Plain((string)c.ContractType));
            Pair(pg, "Valid from", ((DateTime)c.StartDate).ToString("dd MMM yyyy"));
            Pair(pg, "Valid until", ((DateTime)c.EndDate).ToString("dd MMM yyyy"));
            Pair(pg, "Preventive visits", Plain((string)c.Frequency) + (c.IncludedVisits != null ? $" · {(int)c.IncludedVisits} visits per machine" : " · every interval until the end date"));
            if (c.SlaResponseHours != null) Pair(pg, "Response time", $"Within {(int)c.SlaResponseHours} hours of a reported breakdown");

            Heading(pg, "What the contract covers");
            string scope = (string)c.ContractType switch
            {
                "Comprehensive" => "Preventive maintenance visits, breakdown attendance, labour and the replacement of spare parts, except the parts listed as excluded for each machine.",
                "NonComprehensive" => "Preventive maintenance visits, breakdown attendance and labour. Spare parts are supplied separately, except those listed as included for each machine.",
                "LabourOnly" => "Preventive maintenance visits and breakdown attendance (labour only). Spare parts and consumables are chargeable.",
                _ => "Preventive maintenance visits and breakdown attendance, each charged under the agreed payment terms."
            };
            Para(pg, scope, 10);

            Heading(pg, "Commercials");
            Pair(pg, "Contract value", Money(c.Amount));
            Pair(pg, $"Tax ({(decimal)c.TaxPercent:0.##}%)", Money(c.TaxAmount));
            Pair(pg, "Total payable", Money(c.Total));
            Pair(pg, "Payment terms", (string?)c.PaymentTerms);
            Pair(pg, "Payment status", (string)c.PaymentStatus);

            Heading(pg, $"Covered equipment ({machines.Count})");
            foreach (var m in machines)
            {
                Para(pg, $"{(string?)m.EquipmentCode ?? "—"}  ·  {(string)m.Item}  ·  Serial {(string)m.Serial}", 10, true, null, 0, 1);
                Para(pg, $"Coverage: {Plain((string)m.Coverage)}" + (m.Frequency != null ? $"  ·  Visits: {Plain((string)m.Frequency)}" : ""), 9, false, Muted, 8, 1);
                if (!string.IsNullOrWhiteSpace((string?)m.IncludedSpares)) Para(pg, "Included spares: " + (string)m.IncludedSpares, 9, false, Muted, 8, 1);
                if (!string.IsNullOrWhiteSpace((string?)m.ExcludedSpares)) Para(pg, "Excluded spares: " + (string)m.ExcludedSpares, 9, false, Muted, 8, 1);
                pg.Y += 4;
            }

            Heading(pg, "Standard terms");
            foreach (var term in new[]
            {
                "1. The provider will carry out the preventive maintenance visits on the dates scheduled under this agreement and will inform the customer of each date in advance.",
                "2. The customer will give the provider's technician access to the equipment at the service location during working hours.",
                "3. Each visit is complete only when the customer confirms it with the one-time code sent to the customer's registered mobile number.",
                "4. Work needed because of misuse, accidents, unauthorised repair, fire, flood or power faults is outside this agreement unless stated otherwise.",
                "5. Either party may end this agreement by written notice if the other fails to meet its obligations and does not correct this within 30 days of being told.",
                "6. Equipment not listed above is not covered by this agreement."
            }) Para(pg, term, 9, false, null, 0, 2);
            if (!string.IsNullOrWhiteSpace((string?)c.Terms))
            {
                Heading(pg, "Special conditions");
                Para(pg, (string)c.Terms, 9);
            }

            Heading(pg, "Approval and signatures");
            if (approved) Pair(pg, "Approved by", $"{(string?)c.ApprovedBy} · {Stamp((DateTime?)c.ApprovedAt)}");
            pg.Ensure(90);
            pg.Y += 36;
            using (var line = new SKPaint { Color = Muted, StrokeWidth = 0.8f })
            {
                pg.Canvas.DrawLine(M, pg.Y, M + 200, pg.Y, line);
                pg.Canvas.DrawLine(W - M - 200, pg.Y, W - M, pg.Y, line);
            }
            using (var t = Text(9, false, Muted))
            {
                pg.Canvas.DrawText($"For {brand}", M, pg.Y + 12, t);
                pg.Canvas.DrawText($"For {(string)c.Customer}", W - M - 200, pg.Y + 12, t);
                pg.Canvas.DrawText("Name, signature and date", M, pg.Y + 24, t);
                pg.Canvas.DrawText("Name, signature and date", W - M - 200, pg.Y + 24, t);
            }
            pg.Y += 40;
        }
        return ms.ToArray();
    }
}
