import { readFileSync } from 'node:fs';
const API = 'http://127.0.0.1:5131/api';
const pw = readFileSync(process.env.ERP_TEST_PW_FILE, 'utf8').trim();
const login = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyDb: 'AOPL', username: 'erp.test', password: pw }) })).json();
const H = { Authorization: 'Bearer ' + login.data.token, 'Content-Type': 'application/json' };
const run = async (k, f) => { const t = Date.now(); const r = await fetch(`${API}/erp/insights/reports/${k}`, { method: 'POST', headers: H, body: JSON.stringify({ filters: f }) }); const j = await r.json().catch(() => ({})); console.log(k, JSON.stringify(f).slice(0, 110), r.status, r.ok ? `rows=${j.data.rows.length} cols=${j.data.columns.map(c => c.field).slice(0, 14).join(',')}` : (j.message ?? '').slice(0, 130), Date.now() - t + 'ms'); };
const args = process.argv.slice(2).map((a) => JSON.parse(a));
for (let i = 0; i < args.length; i += 2) await run(args[i], args[i + 1]);
