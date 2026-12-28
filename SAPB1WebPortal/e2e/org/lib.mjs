import { readFileSync } from 'node:fs';
export const API = process.env.API ?? 'http://127.0.0.1:5131/api';
const pw = readFileSync(process.env.ERP_TEST_PW_FILE, 'utf8').trim();
const login = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyDb: 'AOPL', username: 'erp.test', password: pw }) })).json();
export const H = { Authorization: 'Bearer ' + login.data.token, 'Content-Type': 'application/json' };
export const call = async (m, p, b, h = H) => { const r = await fetch(API + '/service/org' + p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { raw: t }; } return { s: r.status, j, d: j.data, m: j.message }; };
export const results = []; export const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); };
