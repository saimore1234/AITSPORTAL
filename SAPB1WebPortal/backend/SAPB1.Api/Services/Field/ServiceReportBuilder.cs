using System.Data;
using System.Text.Json;
using Dapper;
using SkiaSharp;

namespace SAPB1.Api.Services.Field;

/// <summary>
/// The branded service report for one closed call, drawn straight into a PDF from the stored records: customer, location, technician, timestamps, each machine's inspection
/// result, before/after photographs, how the customer verified the visit, and their feedback. Nothing is stored; the report is rebuilt from the records each time it is asked for,
/// so it can never disagree with them. Callers decide who may ask; this class only reads the one call it is given.
/// </summary>
public sealed partial class ServiceReportBuilder(ServiceStorage storage)
{
    const float W = 595, H = 842, M = 40;
    static readonly SKColor Brand = SKColor.Parse("#12355B"), Soft = SKColor.Parse("#EAF0F7"), Ink = SKColor.Parse("#1B2430"), Muted = SKColor.Parse("#5B6776");

    sealed class Page : IDisposable
    {
        readonly SKDocument _doc; public SKCanvas Canvas = null!; public float Y; int _n; readonly string _footer;
        public Page(SKDocument doc, string footer) { _doc = doc; _footer = footer; Next(); }
        public void Next()
        {
            if (_n > 0) { Footer(); _doc.EndPage(); }
            Canvas = _doc.BeginPage(W, H); _n++; Y = M;
            if (_n > 1) { Y = M; }
        }
        void Footer()
        {
            using var p = new SKPaint { Color = Muted, TextSize = 8, IsAntialias = true };
            Canvas.DrawText($"{_footer}  ·  Page {_n}", M, H - 20, p);
        }
        public void Ensure(float need) { if (Y + need > H - 40) Next(); }
        public void Dispose() { Footer(); _doc.EndPage(); }
    }

    static SKPaint Text(float size, bool bold = false, SKColor? color = null) => new()
    {
        TextSize = size, IsAntialias = true, Color = color ?? Ink,
        Typeface = SKTypeface.FromFamilyName("Arial", bold ? SKFontStyleWeight.Bold : SKFontStyleWeight.Normal, SKFontStyleWidth.Normal, SKFontStyleSlant.Upright)
    };

    static IEnumerable<string> Wrap(string text, SKPaint paint, float width)
    {
        foreach (var raw in (text ?? "").Replace("\r", "").Split('\n'))
        {
            var line = "";
            foreach (var word in raw.Split(' ', StringSplitOptions.RemoveEmptyEntries))
            {
                var tryLine = line.Length == 0 ? word : line + " " + word;
                if (paint.MeasureText(tryLine) <= width) line = tryLine;
                else { if (line.Length > 0) yield return line; line = word; }
            }
            yield return line;
        }
    }

    static void Para(Page pg, string text, float size = 10, bool bold = false, SKColor? color = null, float indent = 0, float after = 4)
    {
        using var p = Text(size, bold, color);
        foreach (var line in Wrap(text, p, W - 2 * M - indent))
        {
            pg.Ensure(size + 4);
            pg.Canvas.DrawText(line, M + indent, pg.Y + size, p);
            pg.Y += size + 3;
        }
        pg.Y += after;
    }

    static void Pair(Page pg, string label, string? value)
    {
        pg.Ensure(14);
        using var l = Text(9, false, Muted); using var v = Text(10);
        pg.Canvas.DrawText(label, M, pg.Y + 10, l);
        var lines = Wrap(value ?? "—", v, W - 2 * M - 120).ToList();
        foreach (var line in lines) { pg.Ensure(14); pg.Canvas.DrawText(line, M + 120, pg.Y + 10, v); pg.Y += 13; }
        if (lines.Count == 0) pg.Y += 13;
    }

    static void Heading(Page pg, string text)
    {
        pg.Ensure(34);
        pg.Y += 6;
        using var bg = new SKPaint { Color = Soft };
        pg.Canvas.DrawRect(M, pg.Y, W - 2 * M, 20, bg);
        using var t = Text(11, true, Brand);
        pg.Canvas.DrawText(text, M + 8, pg.Y + 14, t);
        pg.Y += 28;
    }

    static string Stamp(DateTime? t) => t == null ? "—" : DateTime.SpecifyKind(t.Value, DateTimeKind.Utc).ToString("dd MMM yyyy HH:mm") + " UTC";

    public byte[]? Build(IDbConnection db, string company, int visitId, string brand = "AITS Service")
    {
        var v = db.QuerySingleOrDefault(@"SELECT v.Id,v.Number,v.Customer,v.Site,v.Code,v.VisitDate,v.Kind,v.State,v.Reason,v.Description,v.Category,v.Priority,v.Technician,v.CheckIn,v.CheckOut,v.ClosedAt,v.ServiceRemarks,v.RequestSubject,v.ServiceAddress,v.PreferredTime,v.PreferredDate,
                (SELECT t.DisplayName FROM dbo.SvcTechnicians t WHERE t.Company=v.Company AND t.Username=v.Technician) TechName,
                (SELECT r.Name FROM dbo.SvcRegions r WHERE r.Id=v.RegionId) Region,
                (SELECT c.AmcNumber FROM dbo.SvcAmcContracts c WHERE c.Company=v.Company AND c.Id=v.AmcId) Amc
            FROM dbo.SvcVisits v WHERE v.Company=@company AND v.Id=@visitId", new { company, visitId });
        if (v == null) return null;
        var lines = db.Query(@"SELECT a.Id AssetId,a.EquipmentCode,a.Item,a.Serial,l.Outcome,l.Notes,l.FollowUp,i.Observed,i.RootCause,i.WorkPerformed,i.Checklist,i.Result,i.RecordedBy,i.RecordedAt
            FROM dbo.SvcLines l JOIN dbo.SvcAssets a ON a.Company=l.Company AND a.Id=l.AssetId
            LEFT JOIN dbo.SvcInspections i ON i.Company=l.Company AND i.VisitId=l.VisitId AND i.AssetId=l.AssetId WHERE l.Company=@company AND l.VisitId=@visitId ORDER BY a.Id", new { company, visitId }).ToList();
        var photos = db.Query(@"SELECT Id,EquipmentId,Category,RelativePath,StorageName,ThumbName FROM dbo.SvcAttachments
            WHERE Company=@company AND EntityType='Ticket' AND EntityId=@sid AND Category IN ('BeforeService','AfterService') AND Active=1 ORDER BY Id", new { company, sid = visitId.ToString() }).ToList();
        var parts = db.Query(@"SELECT p.Source,p.ItemCode,p.Description,p.Uom,p.IssuedQty-p.ReturnedQty Net,p.OldSerial,p.NewSerial,p.Reason,p.Coverage,p.CoverageNote,p.Chargeable,p.UnitPrice,a.EquipmentCode,a.Serial
            FROM dbo.SvcVisitParts p JOIN dbo.SvcAssets a ON a.Company=p.Company AND a.Id=p.AssetId WHERE p.Company=@company AND p.VisitId=@visitId AND p.Status='Active' AND p.IssuedQty>p.ReturnedQty ORDER BY p.Id", new { company, visitId }).ToList();
        var feedback = db.QuerySingleOrDefault("SELECT Rating,Comment,SubmittedAt FROM dbo.SvcFeedback WHERE Company=@company AND VisitId=@visitId", new { company, visitId });

        using var ms = new MemoryStream();
        using (var doc = SKDocument.CreatePdf(ms, new SKDocumentPdfMetadata { Title = $"Service report {(string)v.Number}", Author = brand, Creator = brand }))
        using (var pg = new Page(doc, $"{brand} · Report {(string)v.Number}"))
        {
            using (var band = new SKPaint { Color = Brand }) pg.Canvas.DrawRect(0, 0, W, 70, band);
            using (var t = Text(20, true, SKColors.White)) pg.Canvas.DrawText(brand, M, 32, t);
            using (var t = Text(11, false, SKColor.Parse("#C9D6E6"))) pg.Canvas.DrawText($"Service report  ·  {(string)v.Number}", M, 52, t);
            pg.Y = 86;
            Heading(pg, "Visit");
            Pair(pg, "Customer", (string)v.Customer);
            Pair(pg, "Location", $"{(string)v.Site} ({(string)v.Code})");
            Pair(pg, "Type", (string)v.Kind == "Preventive" ? "Preventive maintenance" : "Corrective (ticket)" + (v.Category != null ? " · " + (string)v.Category : ""));
            if (v.Amc != null) Pair(pg, "AMC contract", (string)v.Amc);
            if (v.Region != null) Pair(pg, "Region", (string)v.Region);
            Pair(pg, "Technician", (string?)v.TechName ?? (string?)v.Technician);
            Pair(pg, "Scheduled date", ((DateTime)v.VisitDate).ToString("dd MMM yyyy"));
            Pair(pg, "Checked in", Stamp((DateTime?)v.CheckIn));
            Pair(pg, "Checked out", Stamp((DateTime?)v.CheckOut));
            if (v.Description != null) Pair(pg, "Complaint", (string)v.Description);
            Heading(pg, "Verification");
            var closed = (string)v.State == "Closed";
            Pair(pg, "Status", closed ? "Closed — verified by the customer with a one-time code" : (string)v.State + " — not yet verified by the customer");
            Pair(pg, "Closed at", Stamp((DateTime?)v.ClosedAt));

            Pair(pg, "Service address", (string?)v.ServiceAddress ?? (string)v.Site);
            Pair(pg, "Subject", (string?)v.RequestSubject ?? (string?)v.Reason);
            if(v.PreferredDate != null) Pair(pg,"Preferred visit",$"{v.PreferredDate:dd MMM yyyy} {v.PreferredTime}");
            if(v.ServiceRemarks != null) Pair(pg,"Work notes",(string)v.ServiceRemarks);
            foreach (var l in lines)
            {
                Heading(pg, $"{(string?)l.EquipmentCode ?? "Machine"} · {(string)l.Item} · {(string)l.Serial}");
                Pair(pg, "Result", (string?)l.Result ?? (string?)l.Outcome);
                if (!string.IsNullOrWhiteSpace((string?)l.Observed)) Pair(pg, "Observed", (string)l.Observed);
                if (!string.IsNullOrWhiteSpace((string?)l.RootCause)) Pair(pg, "Root cause", (string)l.RootCause);
                if (!string.IsNullOrWhiteSpace((string?)l.WorkPerformed)) Pair(pg, "Work performed", (string)l.WorkPerformed);
                if (!string.IsNullOrWhiteSpace((string?)l.FollowUp)) Pair(pg, "Follow-up", (string)l.FollowUp);
                if (l.RecordedAt != null) Pair(pg, "Recorded", $"{(string?)l.RecordedBy} · {Stamp((DateTime?)l.RecordedAt)}");
                if (l.Checklist != null)
                {
                    try
                    {
                        using var json = JsonDocument.Parse((string)l.Checklist);
                        static string? Get(JsonElement e, string name) => e.EnumerateObject().FirstOrDefault(x => string.Equals(x.Name, name, StringComparison.OrdinalIgnoreCase)).Value is { ValueKind: JsonValueKind.String } t ? t.GetString() : null;
                        foreach (var c in json.RootElement.EnumerateArray())
                        {
                            var note = Get(c, "note");
                            Para(pg, $"•  {Get(c, "item")}  —  {Get(c, "result")}" + (string.IsNullOrWhiteSpace(note) ? "" : $" ({note})"), 9, false, null, 6, 1);
                        }
                    }
                    catch (Exception e) when (e is JsonException or InvalidOperationException) { /* an old or hand-edited checklist is skipped, never fatal */ }
                }
                Photos((int)l.AssetId);
            }
            Photos(null);
            Heading(pg, "Visit history");
            foreach(var h in db.Query("SELECT Event,Recorded FROM dbo.SvcHistory WHERE Company=@company AND VisitId=@visitId ORDER BY Id",new {company,visitId}))
                Pair(pg, Stamp((DateTime?)h.Recorded), (string)h.Event);
            void Photos(int? assetId)
            {
                foreach (var cat in new[] { "BeforeService", "AfterService" })
                foreach(var mine in photos.Where(p => (int?)p.EquipmentId == assetId && (string)p.Category == cat).Chunk(3))
                {
                    Para(pg, cat == "BeforeService" ? "Before service" : "After service", 9, true, Muted, 0, 2);
                    const float size = 150;
                    pg.Ensure(size + 10);
                    float x = M;
                    foreach (var ph in mine)
                    {
                        using var s = storage.Open((string)ph.RelativePath, (string?)ph.ThumbName ?? (string)ph.StorageName);
                        if (s == null) continue;
                        using var bmp = SKBitmap.Decode(s);
                        if (bmp == null) continue;
                        var scale = Math.Min(size / bmp.Width, size / bmp.Height);
                        var dest = new SKRect(x, pg.Y, x + bmp.Width * scale, pg.Y + bmp.Height * scale);
                        using var sample = new SKPaint { FilterQuality = SKFilterQuality.High, IsAntialias = true };
                        pg.Canvas.DrawBitmap(bmp, dest, sample);
                        x += size + 10;
                    }
                    pg.Y += size + 10;
                }
            }
            if (parts.Count > 0)
            {
                // what was fitted, from which source, and who pays: covered by AMC or warranty, or chargeable. Prices appear only where the item has a price.
                Heading(pg, "Parts used");
                decimal charge = 0; var priced = true;
                foreach (var p in parts)
                {
                    var net = (decimal)p.Net;
                    Para(pg, $"•  {(string)p.Description} ({(string)p.ItemCode}, {((string)p.Source == "SAP" ? "SAP item" : "Portal item")})  x {net:0.###} {(string?)p.Uom}  —  {(string?)p.EquipmentCode ?? "Machine"} {(string)p.Serial}", 10, true, null, 0, 1);
                    Para(pg, $"{((bool)p.Chargeable ? "Chargeable" : "Covered (" + (string)p.Coverage + ")")}" + (p.CoverageNote != null ? $" · {(string)p.CoverageNote}" : ""), 9, false, Muted, 10, 1);
                    if (p.OldSerial != null) Para(pg, $"Serial replaced: {(string)p.OldSerial} → {(string)p.NewSerial}", 9, false, null, 10, 1);
                    Para(pg, $"Reason: {(string)p.Reason}", 9, false, null, 10, 4);
                    if ((bool)p.Chargeable) { if (p.UnitPrice != null) charge += net * (decimal)p.UnitPrice; else priced = false; }
                }
                if (parts.Any(p => (bool)p.Chargeable)) Pair(pg, "Chargeable parts", priced ? $"{charge:N2}" : (charge > 0 ? $"{charge:N2} plus items to be priced" : "To be quoted"));
            }
            Heading(pg, "Customer feedback");
            if (feedback == null) Para(pg, closed ? "No feedback has been given yet." : "Feedback is requested after the visit is closed.", 10, false, Muted);
            else
            {
                Pair(pg, "Rating", $"{(int)feedback.Rating} out of 5");
                if (feedback.Comment != null) Pair(pg, "Comment", (string)feedback.Comment);
                Pair(pg, "Given", Stamp((DateTime?)feedback.SubmittedAt));
            }
        }
        return ms.ToArray();
    }
}
