// Read-only verification of reports, tree views, BOM explosion, outstanding invoices and dashboards against the connected ERPNext.
import { readFileSync, writeFileSync } from 'node:fs';
const API = 'http://127.0.0.1:5131/api';
const pw = readFileSync(process.env.ERP_TEST_PW_FILE, 'utf8').trim();
const login = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyDb: 'AOPL', username: 'erp.test', password: pw }) })).json();
const H = { Authorization: 'Bearer ' + login.data.token, 'Content-Type': 'application/json' };
const out = []; const log = (l) => { out.push(l); console.log(l); };
const get = async (p) => { const r = await fetch(API + p, { headers: H }); const j = await r.json().catch(() => ({})); return { s: r.status, j }; };
const post = async (p, b) => { const r = await fetch(API + p, { method: 'POST', headers: H, body: JSON.stringify(b ?? {}) }); const j = await r.json().catch(() => ({})); return { s: r.status, j }; };
const cat = (await get('/erp/insights/reports')).j.data;
for (const r of cat) {
  const t = Date.now(); const x = await post(`/erp/insights/reports/${r.key}`, {});
  log(`report ${r.key.padEnd(28)} ${x.s} ${x.s === 200 ? `cols=${x.j.data.columns.length} rows=${x.j.data.rows.length}${x.j.data.rows[0] ? ' first=' + JSON.stringify(Object.values(x.j.data.rows[0]).slice(0, 3)).slice(0, 80) : ''}` : (x.j.message ?? '').slice(0, 140)} ${Date.now() - t}ms`);
}
for (const dt of ['Account', 'Cost Center', 'Warehouse', 'Item Group', 'Location']) {
  const root = await get(`/erp/insights/tree/${encodeURIComponent(dt)}`);
  const n = root.j.data?.nodes ?? []; let kids = '';
  const exp = n.find((x) => x.expandable);
  if (exp) { const c = await get(`/erp/insights/tree/${encodeURIComponent(dt)}?parent=${encodeURIComponent(exp.name)}`); kids = ` child-of(${exp.name})=${c.s}:${c.j.data?.nodes?.length}`; }
  log(`tree ${dt.padEnd(12)} ${root.s} roots=${n.length}${kids} ${root.s !== 200 ? (root.j.message ?? '').slice(0, 120) : ''}`);
}
const boms = await post('/erp/docs/BOM/list', { columns: ['name', 'item'], filters: [['docstatus', '=', '1']], start: 0, size: 5 });
for (const b of (boms.j.data?.rows ?? []).slice(0, 3)) { const x = await get(`/erp/insights/bom/${encodeURIComponent(b.fields.name)}`); log(`bom ${b.fields.name} ${x.s} nodes=${x.j.data?.nodes?.length} maxLevel=${Math.max(0, ...(x.j.data?.nodes ?? []).map((n) => n.level))} ${x.s !== 200 ? (x.j.message ?? '').slice(0, 120) : ''}`); }
const cust = await post('/erp/docs/Customer/list', { columns: ['name'], start: 0, size: 3 });
for (const c of (cust.j.data?.rows ?? []).slice(0, 2)) { const x = await get(`/erp/insights/outstanding?partyType=Customer&party=${encodeURIComponent(c.fields.name)}&paymentType=Receive`); log(`outstanding Customer ${c.fields.name} ${x.s} open=${x.j.data?.rows?.length} ${x.s !== 200 ? (x.j.message ?? '').slice(0, 140) : ''}`); }
const sup = await post('/erp/docs/Supplier/list', { columns: ['name'], start: 0, size: 2 });
for (const c of (sup.j.data?.rows ?? []).slice(0, 1)) { const x = await get(`/erp/insights/outstanding?partyType=Supplier&party=${encodeURIComponent(c.fields.name)}&paymentType=Pay`); log(`outstanding Supplier ${c.fields.name} ${x.s} open=${x.j.data?.rows?.length} ${x.s !== 200 ? (x.j.message ?? '').slice(0, 140) : ''}`); }
for (const m of ['inventory', 'accounting', 'manufacturing', 'assets']) {
  const t = Date.now(); const x = await get(`/erp/insights/dashboard/${m}`);
  log(`dashboard ${m.padEnd(14)} ${x.s} errors=${JSON.stringify(x.j.data?.errors ?? x.j.message).slice(0, 400)} keys=${Object.keys(x.j.data?.data ?? {}).length} ${Date.now() - t}ms`);
  if (x.s === 200) log('   ' + JSON.stringify(x.j.data.data).slice(0, 500));
}
writeFileSync('C:/AITSPORTAL/docs/erp-screens/erpnext-insights-readonly-verification.txt', out.join('\n'));
