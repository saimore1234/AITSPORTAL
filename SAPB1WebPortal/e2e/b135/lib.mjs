import { readFileSync } from 'node:fs';
export const API = process.env.API ?? 'http://127.0.0.1:5131/api';
const pw = readFileSync(process.env.ERP_TEST_PW_FILE, 'utf8').trim();
async function login(u, p) { const r = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyDb: 'AOPL', username: u, password: p }) })).json(); return { Authorization: 'Bearer ' + r.data.token, 'Content-Type': 'application/json' }; }
export const H = await login('erp.test', pw);
export const call = async (m, p, b, h = H) => { const r = await fetch(API + '/ppc/b135' + p, { method: m, headers: h, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
export const results = []; export const check = (n, ok, x = '') => { results.push({ n, ok }); console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
