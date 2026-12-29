using System.Text.Json;
using Dapper;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Services.Erp;

public sealed record GraphNode(string Id, string Type, string Number, string? Date, string? Party, decimal? Amount, string? Currency,
    string Status, decimal? Outstanding, string? ErpName, string? Sync, string Origin, string? Route, bool Current);
public sealed record GraphEdge(string From, string To);
public sealed record Graph(List<GraphNode> Nodes, List<GraphEdge> Edges, List<string> Notes);

/// <summary>Builds relationship maps only from stored references (portal draft links, ERPNext row links). Nothing is hard-coded per document.</summary>
public sealed class ErpGraphService(IPortalConnectionFactory portal, ICompanyContext context, ErpNextGateway gw)
{
    string Company => context.CompanyCode;

    /// <summary>(source, target, target child DocType, child link field). Drives both directions of the ERPNext map.</summary>
    static readonly (string Source, string Target, string Child, string Field)[] Rel =
    [
        ("Quotation", "Sales Order", "Sales Order Item", "prevdoc_docname"),
        ("Sales Order", "Delivery Note", "Delivery Note Item", "against_sales_order"),
        ("Sales Order", "Sales Invoice", "Sales Invoice Item", "sales_order"),
        ("Delivery Note", "Sales Invoice", "Sales Invoice Item", "delivery_note"),
        ("Sales Invoice", "Payment Entry", "Payment Entry Reference", "reference_name"),
        ("Material Request", "Request for Quotation", "Request for Quotation Item", "material_request"),
        ("Material Request", "Supplier Quotation", "Supplier Quotation Item", "material_request"),
        ("Material Request", "Purchase Order", "Purchase Order Item", "material_request"),
        ("Request for Quotation", "Supplier Quotation", "Supplier Quotation Item", "request_for_quotation"),
        ("Supplier Quotation", "Purchase Order", "Purchase Order Item", "supplier_quotation"),
        ("Purchase Order", "Purchase Receipt", "Purchase Receipt Item", "purchase_order"),
        ("Purchase Order", "Purchase Invoice", "Purchase Invoice Item", "purchase_order"),
        ("Purchase Receipt", "Purchase Invoice", "Purchase Invoice Item", "purchase_receipt"),
        ("Purchase Invoice", "Payment Entry", "Payment Entry Reference", "reference_name"),
    ];

    static string Str(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var p) && p.ValueKind != JsonValueKind.Null ? p.ToString() : "";
    static decimal? Num(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var p) && p.ValueKind == JsonValueKind.Number && p.TryGetDecimal(out var v) ? v : null;

    // ---------- ERPNext documents ----------
    public async Task<Graph> ForErp(string doctype, string name, CancellationToken ct)
    {
        doctype = ErpModules.Canonical(doctype);
        var site = gw.Site() ?? throw new ErpRejected("ERPNext is not configured.", 409);
        var module = ErpModules.ModuleOf(doctype) ?? throw new ErpRejected("Unsupported document type.", 400);
        if (!ErpPolicy.Allows(site, gw.Flags(module), ErpAction.Read)) throw new ErpRejected(ErpPolicy.WhyNot(site, module, ErpAction.Read), 409);
        var docs = new Dictionary<string, JsonElement>();
        var edges = new HashSet<(string, string)>();
        var notes = new List<string>();
        string Key(string dt, string n) => dt + "|" + n;
        async Task<JsonElement?> Fetch(string dt, string n)
        {
            var k = Key(dt, n);
            if (docs.TryGetValue(k, out var d)) return d;
            if (docs.Count >= 30) { if (!notes.Contains("Map limited to 30 documents.")) notes.Add("Map limited to 30 documents."); return null; }
            try { var raw = await gw.Raw(site, dt, n, ct); docs[k] = raw; return raw; }
            catch (ErpRejected) { notes.Add($"{dt} {n} could not be read (permission or deleted)."); return null; }
        }
        var queue = new Queue<(string, string, int)>();
        var seen = new HashSet<string>();
        queue.Enqueue((doctype, name, 0));
        if (await Fetch(doctype, name) == null) throw new ErpRejected("Document not found.", 404);
        while (queue.Count > 0)
        {
            var (dt, n, depth) = queue.Dequeue();
            if (!seen.Add(Key(dt, n)) || depth > 4) continue;
            var cur = await Fetch(dt, n); if (cur == null) continue;
            // Manufacturing links live on document headers, not item tables.
            // Follow only company-scoped, explicit references.
            async Task LinkHeader(string target, string field, string value, bool upstream)
            {
                try
                {
                    var meta = await gw.Meta(site, target, ct);
                    if (!meta.Fields.Any(f => f.Table == "" && f.Key == field)) return;
                    var cols = new List<string> { "name" };
                    if (meta.Fields.Any(f => f.Table == "" && f.Key == "sequence_id")) cols.Add("sequence_id");
                    for (int offset = 0; offset < 100; offset += 25)
                    {
                        var page = await gw.List(site, meta, cols, [new[] { field, "=", value }], null, null,
                            cols.Contains("sequence_id") ? "sequence_id asc" : "name asc", offset, 25, ct);
                        foreach (var row in page.Rows)
                        {
                            var linked = row["name"];
                            if (await Fetch(target, linked) == null) continue;
                            edges.Add(upstream ? (Key(target, linked), Key(dt, n)) : (Key(dt, n), Key(target, linked)));
                            queue.Enqueue((target, linked, depth + 1));
                        }
                        if (!page.More) break;
                    }
                }
                catch (ErpRejected) { notes.Add("Some manufacturing links could not be read."); }
                catch (ErpUncertain) { notes.Add("Some manufacturing links could not be checked right now."); }
            }
            if (dt == "Work Order")
            {
                await LinkHeader("Job Card", "work_order", n, false);
                await LinkHeader("Stock Entry", "work_order", n, false);
            }
            if (dt == "Job Card")
            {
                await LinkHeader("Stock Entry", "job_card", n, false);
                var wo = Str(cur.Value, "work_order");
                if (wo != "" && await Fetch("Work Order", wo) != null)
                {
                    edges.Add((Key("Work Order", wo), Key(dt, n)));
                    queue.Enqueue(("Work Order", wo, depth + 1));
                }
            }
            if (dt == "Stock Entry")
            {
                foreach (var (source, field) in new[] { ("Work Order", "work_order"), ("Job Card", "job_card") })
                {
                    var linked = Str(cur.Value, field);
                    if (linked == "" || await Fetch(source, linked) == null) continue;
                    edges.Add((Key(source, linked), Key(dt, n)));
                    queue.Enqueue((source, linked, depth + 1));
                }
            }
            // upwards: rows of this document point at their sources
            foreach (var r in Rel.Where(x => x.Target == dt))
            {
                var sources = new HashSet<string>();
                if (r.Field == "reference_name")
                {
                    if (cur.Value.TryGetProperty("references", out var refs) && refs.ValueKind == JsonValueKind.Array)
                        foreach (var x in refs.EnumerateArray()) if (Str(x, "reference_doctype") == r.Source) sources.Add(Str(x, "reference_name"));
                }
                else if (cur.Value.TryGetProperty("items", out var items) && items.ValueKind == JsonValueKind.Array)
                    foreach (var x in items.EnumerateArray()) { var v = Str(x, r.Field); if (v != "") sources.Add(v); }
                foreach (var s in sources.Where(s => s != "").Take(10))
                {
                    if (await Fetch(r.Source, s) == null) continue;
                    edges.Add((Key(r.Source, s), Key(dt, n))); queue.Enqueue((r.Source, s, depth + 1));
                }
            }
            // downwards: documents whose rows point at this one
            foreach (var r in Rel.Where(x => x.Source == dt))
            {
                try
                {
                    foreach (var p in await gw.ParentsOfChild(site, r.Target, r.Child, r.Field, n, ct))
                    {
                        if (await Fetch(r.Target, p) == null) continue;
                        edges.Add((Key(dt, n), Key(r.Target, p))); queue.Enqueue((r.Target, p, depth + 1));
                    }
                }
                catch (ErpRejected) { /* the API user may not read this child table */ }
                catch (ErpUncertain) { notes.Add("Some downstream documents could not be checked right now."); }
            }
        }
        // portal side: which fetched documents are managed from the portal, and with what state
        using var db = portal.CreateConnection();
        var names = docs.Keys.Select(k => k.Split('|')[1]).Distinct().ToArray();
        var links = db.Query("SELECT ErpDoctype dt,ErpName n,State s,PortalKind k,PortalId i FROM dbo.PortalErpSync WHERE Company=@Company AND ErpName IN @names", new { Company, names }).ToList();
        var nodes = docs.Select(kv =>
        {
            var (dt, n) = (kv.Key.Split('|')[0], kv.Key.Split('|')[1]);
            var d = kv.Value; var link = links.FirstOrDefault(l => (string)l.dt == dt && (string)l.n == n);
            string status = Str(d, "docstatus") switch { "1" => "Submitted", "2" => "Cancelled", _ => "Draft" };
            var st = Str(d, "status"); if (st != "" && status != "Cancelled") status = status == "Submitted" && st != "Submitted" ? st : status;
            string? route = link != null && ((string)link.k).Contains(':') && !((string)link.k).StartsWith("erp:") ? $"/{((string)link.k).Split(':')[0]}/draft/{(string)link.i}" : null;
            return new GraphNode(kv.Key, dt, n, FirstOf(d, "posting_date", "transaction_date", "creation"), FirstOf(d, "customer_name", "supplier_name", "party_name", "customer", "supplier"),
                Num(d, "grand_total") ?? Num(d, "total"), Str(d, "currency") is { Length: > 0 } c ? c : null, status, Num(d, "outstanding_amount"),
                n, link?.s, "erpnext", route ?? $"/erp/docs/{Uri.EscapeDataString(dt)}/{Uri.EscapeDataString(n)}", dt == doctype && n == name);
        }).ToList();
        return new(nodes, edges.Select(e => new GraphEdge(e.Item1, e.Item2)).ToList(), notes);
    }

    static string? FirstOf(JsonElement d, params string[] keys) => keys.Select(k => Str(d, k)).FirstOrDefault(v => v != "");

    // ---------- portal drafts ----------
    public Graph ForDraft(int id, bool companyRead = false)
    {
        using var db = portal.CreateConnection();
        var all = db.Query(@"SELECT d.Id id,d.Area area,d.Kind kind,JSON_VALUE(d.Payload,'$.portalSourceId') srcId,JSON_VALUE(d.Payload,'$.portalSourceKind') srcKind,
JSON_VALUE(d.Payload,'$.cardName') party,JSON_VALUE(d.Payload,'$.docDate') dt,JSON_VALUE(d.Payload,'$.docCurrency') cur,
(SELECT SUM(CAST(JSON_VALUE(l.value,'$.quantity') AS decimal(18,3))*ISNULL(CAST(JSON_VALUE(l.value,'$.unitPrice') AS decimal(18,3)),0)*(1-ISNULL(CAST(JSON_VALUE(l.value,'$.discountPercent') AS decimal(9,3)),0)/100)) FROM OPENJSON(d.Payload,'$.lines') l) amount,
s.State sync,s.ErpName erpName,s.RemoteStatus remote,s.ErpDoctype erpDoctype
FROM dbo.PortalDocumentDrafts d LEFT JOIN dbo.PortalErpSync s ON s.Company=d.Company AND s.PortalKind=d.Area+':'+d.Kind AND s.PortalId=CAST(d.Id AS varchar(20))
WHERE d.Company=@Company AND (@companyRead=1 OR d.CreatedBy=@u OR (d.CreatedBy='service-billing' AND d.Kind='invoices'))", new { Company, companyRead, u = context.Username }).ToList();
        var me = all.FirstOrDefault(x => (int)x.id == id) ?? throw new ErpRejected("Draft not found.", 404);
        var area = (string)me.area;
        var rows = all.Where(x => (string)x.area == area).ToList();
        // connected component through portalSource links
        var keep = new HashSet<int> { id };
        for (bool grew = true; grew;)
        {
            grew = false;
            foreach (var r in rows)
            {
                var rid = (int)r.id; string? src = (string?)r.srcId;
                bool parentKept = src != null && int.TryParse(src, out var sid) && keep.Contains(sid);
                bool childKept = rows.Any(c => keep.Contains((int)c.id) && (string?)c.srcId == rid.ToString());
                if ((parentKept || childKept) && keep.Add(rid)) grew = true;
            }
        }
        var nodes = new List<GraphNode>(); var edges = new List<GraphEdge>();
        foreach (var r in rows.Where(x => keep.Contains((int)x.id)))
        {
            var rid = (int)r.id; var kind = (string)r.kind;
            nodes.Add(new GraphNode($"d{rid}", Label(area, kind), $"#{rid}", ((string?)r.dt), (string?)r.party, (decimal?)r.amount, (string?)r.cur,
                (string?)r.remote ?? "Portal draft", null, (string?)r.erpName, (string?)r.sync, "portal", $"/{area}/draft/{rid}", rid == id));
            if ((string?)r.srcId is { } s && int.TryParse(s, out var sid) && keep.Contains(sid)) edges.Add(new($"d{sid}", $"d{rid}"));
        }
        // payments saved in the portal against these drafts (Payment Entry rows whose reference_name is "DRAFT-<id>")
        var pays = db.Query(@"SELECT s.Id id,s.PortalId pid,JSON_VALUE(s.Payload,'$.posting_date') dt,JSON_VALUE(s.Payload,'$.party_name') party,JSON_VALUE(s.Payload,'$.paid_amount') amt,
JSON_VALUE(s.Payload,'$.payment_type') ptype,s.State sync,s.ErpName erpName,r.[value] ref
FROM dbo.PortalErpSync s CROSS APPLY OPENJSON(s.Payload,'$.references') r WHERE s.Company=@Company AND s.PortalKind='erp:Payment Entry'", new { Company }).ToList();
        foreach (var p in pays)
        {
            string refName = JsonSerializer.Deserialize<JsonElement>((string)p.@ref).TryGetProperty("reference_name", out var rn) ? rn.GetString() ?? "" : "";
            if (!refName.StartsWith("DRAFT-") || !int.TryParse(refName[6..], out var did) || !keep.Contains(did)) continue;
            decimal? amt = decimal.TryParse((string?)p.amt, System.Globalization.CultureInfo.InvariantCulture, out var av) ? av : null;
            nodes.Add(new GraphNode($"p{(int)p.id}", "Payment Entry", (string)p.pid, (string?)p.dt, (string?)p.party, amt, null, "Draft", null, (string?)p.erpName, (string?)p.sync, "portal", $"/erp/docs/Payment%20Entry/new?draft={Uri.EscapeDataString((string)p.pid)}", false));
            edges.Add(new($"d{did}", $"p{(int)p.id}"));
        }
        return new(nodes, edges, []);
    }

    static readonly HashSet<string> Masters = new(StringComparer.OrdinalIgnoreCase) { "Item", "Customer", "Supplier", "Warehouse", "UOM", "Asset Category", "Location", "Workstation", "Operation", "Item Group", "Price List", "Account", "Cost Center", "Routing" };
    static readonly string[] DateKeys = ["posting_date", "transaction_date", "planned_start_date", "purchase_date", "schedule_date", "posting_date"];
    static readonly string[] AmountKeys = ["grand_total", "paid_amount", "gross_purchase_amount", "total_debit", "total_amount", "qty"];

    static void Leaves(JsonElement e, HashSet<string> into)
    {
        switch (e.ValueKind)
        {
            case JsonValueKind.String: if ((e.GetString() ?? "").Length is > 0 and < 140) into.Add(e.GetString()!); break;
            case JsonValueKind.Array: foreach (var x in e.EnumerateArray()) Leaves(x, into); break;
            case JsonValueKind.Object: foreach (var p in e.EnumerateObject()) Leaves(p.Value, into); break;
        }
    }

    /// <summary>Relationship map of a portal-only ERPNext-shaped document. A link exists when a field (or child-row field) of one document holds the
    /// number of another saved document. Master data (items, parties, warehouses …) is not followed, so unrelated documents are not pulled in.</summary>
    public Graph ForLocal(string kind, string portalId)
    {
        using var db = portal.CreateConnection();
        var rows = db.Query("SELECT Id id,PortalKind kind,PortalId pid,ErpDoctype dt,State state,ErpName erpName,RemoteStatus remote,Payload payload FROM dbo.PortalErpSync WHERE Company=@Company AND PortalKind LIKE 'erp:%' AND Payload IS NOT NULL", new { Company }).ToList();
        var docs = rows.Select(r =>
        {
            using var j = JsonDocument.Parse((string)r.payload); var set = new HashSet<string>(); Leaves(j.RootElement, set);
            string S(string k) => Str(j.RootElement, k); decimal? A(string k) => Num(j.RootElement, k);
            var date = DateKeys.Select(S).FirstOrDefault(x => x != ""); var amt = AmountKeys.Select(A).FirstOrDefault(x => x != null);
            return new { Id = (int)r.id, Kind = (string)r.kind, Pid = (string)r.pid, Dt = (string)r.dt, State = (string?)r.state, ErpName = (string?)r.erpName, Remote = (string?)r.remote, Leaves = set, Date = date, Amount = amt, Party = S("party_name") != "" ? S("party_name") : S("customer_name") };
        }).ToList();
        var me = docs.FirstOrDefault(d => d.Kind == kind && d.Pid == portalId) ?? throw new ErpRejected("Draft not found.", 404);
        var byPid = docs.GroupBy(d => d.Pid).ToDictionary(g => g.Key, g => g.First());
        // edge: referenced document -> document holding the reference
        var edges = new HashSet<(int From, int To)>();
        foreach (var d in docs) foreach (var leaf in d.Leaves) if (leaf != d.Pid && byPid.TryGetValue(leaf, out var target)) edges.Add((target.Id, d.Id));
        var keep = new HashSet<int> { me.Id }; var queue = new Queue<int>(); queue.Enqueue(me.Id);
        while (queue.Count > 0)
        {
            var cur = queue.Dequeue(); var curDoc = docs.First(x => x.Id == cur);
            if (Masters.Contains(curDoc.Dt) && cur != me.Id) continue;   // masters are leaves
            foreach (var (f, t) in edges) { var other = f == cur ? t : t == cur ? f : 0; if (other != 0 && keep.Add(other)) queue.Enqueue(other); }
        }
        var nodes = docs.Where(d => keep.Contains(d.Id)).Select(d => new GraphNode($"l{d.Id}", d.Dt, d.Pid, d.Date, d.Party == "" ? null : d.Party, d.Amount, null,
            d.Remote ?? "Portal draft", null, d.ErpName, d.State, "portal", $"/erp/docs/{Uri.EscapeDataString(d.Dt)}/new?draft={Uri.EscapeDataString(d.Pid)}", d.Id == me.Id)).ToList();
        var edgeList = edges.Where(e => keep.Contains(e.From) && keep.Contains(e.To)).Select(e => new GraphEdge($"l{e.From}", $"l{e.To}")).ToList();
        // portal sales / purchase drafts referenced as "DRAFT-<id>" (a Production Plan's sales order, a payment's invoice …)
        var refs = docs.Where(d => keep.Contains(d.Id)).SelectMany(d => d.Leaves.Where(x => x.StartsWith("DRAFT-") && int.TryParse(x[6..], out _)).Select(x => (Doc: d.Id, Draft: int.Parse(x[6..])))).Distinct().ToList();
        if (refs.Count > 0)
        {
            var ids = refs.Select(r => r.Draft).Distinct().ToArray();
            var drafts = db.Query("SELECT Id id,Area area,Kind kind,JSON_VALUE(Payload,'$.cardName') party,JSON_VALUE(Payload,'$.docDate') dt FROM dbo.PortalDocumentDrafts WHERE Company=@Company AND Id IN @ids", new { Company, ids }).ToList();
            foreach (var d in drafts)
            {
                nodes.Add(new GraphNode($"d{(int)d.id}", Label((string)d.area, (string)d.kind), $"#{(int)d.id}", (string?)d.dt, (string?)d.party, null, null, "Portal draft", null, null, null, "portal", $"/{(string)d.area}/draft/{(int)d.id}", false));
                foreach (var r in refs.Where(x => x.Draft == (int)d.id)) edgeList.Add(new($"d{(int)d.id}", $"l{r.Doc}"));
            }
        }
        return new(nodes, edgeList, []);
    }

    public static string Label(string area, string kind) => (area, kind) switch
    {
        ("sales", "quotations") => "Quotation", ("sales", "orders") => "Sales Order", ("sales", "deliveries") => "Delivery Note",
        ("sales", "invoices") => "Sales Invoice", ("sales", "credit-memos") => "Credit Note",
        ("purchase", "requests") => "Material Request", ("purchase", "quotations") => "Supplier Quotation", ("purchase", "orders") => "Purchase Order",
        ("purchase", "grpo") => "Purchase Receipt", ("purchase", "invoices") => "Purchase Invoice", ("purchase", "credit-memos") => "Debit Note", _ => kind
    };
}
