// READ-ONLY compatibility check of the portal against the connected ERPNext, through the portal API. Nothing here writes to ERPNext.
import { readFileSync, writeFileSync } from 'node:fs';
const API = 'http://127.0.0.1:5131/api';
const pw = readFileSync(process.env.ERP_TEST_PW_FILE, 'utf8').trim();
const login = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyDb: 'AOPL', username: 'erp.test', password: pw }) })).json();
const H = { Authorization: 'Bearer ' + login.data.token, 'Content-Type': 'application/json' };
const get = async (p) => { const r = await fetch(API + p, { headers: H }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t.slice(0, 200); } return { s: r.status, j: j?.data ?? j }; };
const post = async (p, b) => { const r = await fetch(API + p, { method: 'POST', headers: H, body: JSON.stringify(b) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t.slice(0, 200); } return { s: r.status, j: j?.data ?? j }; };
const out = [];
const log = (...a) => { const l = a.join(' '); out.push(l); console.log(l); };
const types = ['Customer', 'Supplier', 'Item', 'Warehouse', 'Quotation', 'Sales Order', 'Delivery Note', 'Sales Invoice', 'Payment Entry', 'Material Request', 'Request for Quotation', 'Supplier Quotation', 'Purchase Order', 'Purchase Receipt', 'Purchase Invoice'];
const first = {};
for (const t of types) {
  const m = await get('/erp/meta/' + encodeURIComponent(t));
  if (m.s !== 200) { log(`META ${t}: HTTP ${m.s} ${JSON.stringify(m.j).slice(0, 160)}`); continue; }
  const f = m.j.fields; const req = f.filter(x => x.required && !x.readOnly && x.table === '');
  log(`META ${t}: fields=${f.length} required(header)=${req.length} [${req.slice(0, 6).map(x => x.key).join(',')}] custom=${f.filter(x => x.custom).length} tables=${[...new Set(f.filter(x => x.table).map(x => x.table))].join('/')} submittable=${m.j.submittable} series=${m.j.namingSeries?.length} unsupported=${m.j.unsupported?.length}`);
  const l = await post(`/erp/docs/${encodeURIComponent(t)}/list`, { columns: ['name', 'modified', 'docstatus'], start: 0, size: 3 });
  log(`  LIST ${t}: HTTP ${l.s} rows=${l.j?.rows?.length ?? '-'} ${l.s !== 200 ? JSON.stringify(l.j).slice(0, 160) : ''}`);
  first[t] = l.j?.rows?.[0]?.fields?.name;
}
// link search
for (const [t, q] of [['Customer', 'a'], ['Item', 'a'], ['Warehouse', '']]) { const r = await post(`/erp/docs/${encodeURIComponent(t)}/list`, { columns: ['name'], search: q || undefined, start: 0, size: 5 }); log(`LINK-SEARCH ${t} '${q}': HTTP ${r.s} rows=${r.j?.rows?.length}`); }
// open documents, connections, graph, mapping rules, pdf
for (const t of ['Quotation', 'Sales Order', 'Delivery Note', 'Sales Invoice', 'Purchase Order', 'Purchase Receipt', 'Purchase Invoice', 'Material Request', 'Supplier Quotation']) {
  const n = first[t]; if (!n) { log(`DOC ${t}: no record to inspect`); continue; }
  const d = await get(`/erp/docs/${encodeURIComponent(t)}/${encodeURIComponent(n)}`);
  log(`DOC ${t} ${n}: HTTP ${d.s} docstatus=${d.j?.doc?.docstatus} items=${d.j?.doc?.items?.length}`);
  const c = await get(`/erp/connections/${encodeURIComponent(t)}/${encodeURIComponent(n)}`);
  log(`  CONNECTIONS: HTTP ${c.s} ${c.s === 200 ? c.j.connections.map(x => x.doctype + ':' + x.count).join(', ') + ' | creates=' + c.j.creates.map(x => x.label).join('/') : JSON.stringify(c.j).slice(0, 200)}`);
  const g = await get(`/erp/graph/${encodeURIComponent(t)}/${encodeURIComponent(n)}`);
  log(`  GRAPH: HTTP ${g.s} nodes=${g.j?.nodes?.length} edges=${g.j?.edges?.length}`);
  if (c.s === 200) for (const cr of c.j.creates.slice(0, 6)) {
    const r = await post('/erp/create-from', { source: t, name: n, target: cr.label });
    log(`  MAP '${cr.label}': HTTP ${r.s} ${r.s === 200 ? 'target=' + r.j.doctype + ' items=' + r.j.fields?.items?.length : JSON.stringify(r.j).slice(0, 220)}`);
  }
  const p = await fetch(`${API}/erp/pdf/${encodeURIComponent(t)}/${encodeURIComponent(n)}`, { headers: H }); const buf = Buffer.from(await p.arrayBuffer());
  log(`  PDF: HTTP ${p.status} bytes=${buf.length} magic=${buf.slice(0, 5).toString()}`);
  if (p.status === 200 && t === 'Sales Order') writeFileSync('C:/AITSPORTAL/docs/erp-screens/sample-so.pdf', buf);
}
writeFileSync('C:/AITSPORTAL/docs/erp-screens/erpnext-readonly-verification.txt', out.join('\n'));
