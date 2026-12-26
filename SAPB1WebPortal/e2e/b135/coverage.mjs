import { readdirSync, readFileSync } from 'node:fs';
import { call } from './lib.mjs';
const dir = 'C:/AITSPORTAL/docs/manufacturing/batch135/transcription/';
const tpl = (await call('GET', '/templates')).j.filter(t => t.status === 'Active');
for (const t of tpl) t.f = JSON.parse(t.fields);
for (const f of readdirSync(dir).filter(x => x.endsWith('.json'))) {
  const j = JSON.parse(readFileSync(dir + f, 'utf8'));
  for (const [pg, p] of Object.entries(j.pages)) console.log(`${f} p${pg} | ${(p.form ?? '').slice(0, 60)} | ${p.kind} | keys: ${Object.keys(p).filter(k => !['form', 'kind', 'confidence', 'header'].includes(k)).join(',')} | hdr: ${Object.keys(p.header ?? {}).join(',')}`);
}
console.log('\nTEMPLATES');
for (const t of tpl) console.log(`${t.code} v${t.version} [${t.intervalMinutes ?? '-'}min] pages=${t.sourcePages}: ${t.f.map(a => a.label + (a.required ? '*' : '')).join(', ')}`);
