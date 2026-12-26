// Seeds the Batch 135 plant extension from the transcription files. Everything from scans is imported as Unverified / Reference. Idempotent.
import { readFileSync, readdirSync } from 'node:fs';
import { call } from './lib.mjs';
const dir = 'C:/AITSPORTAL/docs/manufacturing/batch135/transcription/';
const pages = [];
for (const f of readdirSync(dir).filter(f => f.endsWith('.json'))) {
  const j = JSON.parse(readFileSync(dir + f, 'utf8'));
  for (const [n, p] of Object.entries(j.pages)) pages.push({ sourceFile: f.replace('.json', '') + '.pdf', page: +n, form: p.form ?? null, kind: p.kind ?? (p.duplicateOf ? 'Duplicate scan' : null), confidence: p.confidence ?? null, duplicateOf: p.duplicateOf ?? null, content: p });
}
console.log('pages', pages.length, JSON.stringify((await call('POST', '/pages/import', pages)).j));
// templates (versioned); created once per code
const T = (code, title, formRef, sourcePages, kind, intervalMinutes, fields) => ({ code, title, formRef, sourcePages, kind, intervalMinutes, fields: fields.map(([key, label, unit, type = 'number', required = false]) => ({ key, label, unit, type, required })) });
const have = (await call('GET', '/templates')).j.map(t => t.code);
const tpls = [
 T('DS-FRACTION', 'Distillation sheet - fraction log', 'F-PR-57', '18-06-44 p2-3,5-6; 18-58-31 p2-3', 'Interval', 30, [['time','Time','hh:mm','time',true],['top','Top temp','C'],['bottom','Bottom temp','C'],['vacuum','Vacuum','mmHg'],['actualKg','Actual qty','kg'],['remarks','Remarks',null,'text']]),
 T('FFE03-HOURLY', 'FFE-03 hourly log', 'F-PR-68', '19-00-19 p1-2; 18-15-14 p1-2', 'Interval', 60, [['lowVacP','Low vacuum pump',null,'text'],['highVacP','High vacuum pump',null,'text'],['preheater','Preheater temp','C'],['preheaterToMs','Preheater to moisture sep. vapour temp','C'],['ms','Moisture separator temp','C'],['top','FFE-03 top temp','C'],['mid','FFE-03 mid temp','C'],['bottom','FFE-03 bottom temp','C'],['toPreheaterFeed','ST-17/DT-07 to preheater feed','kg/h'],['ffeFeed','FFE-03 feedrate','kg/h'],['st17cm','ST-17 level','cm'],['dt07cm','DT-07 level','cm'],['st06cm','ST-06 (LF+H2O) level','cm'],['ciiPotCm','CII pot level','cm']]),
 T('C0910-HOURLY', 'Distillation column 09/10 hourly log', 'F-PR-67', '18-11-10 p1-2', 'Interval', 60, [['lowVacP','Low vacuum pump',null,'text'],['highVacP','High vacuum pump',null,'text'],['c2Pot','C-II pot temp','C'],['c09Top','C-09 top temp','C'],['c09Mid','C-09 mid temp','C'],['c09Bott','C-09 bottom temp','C'],['c10Top','C-10 top temp','C'],['c10Bott','C-10 bottom temp','C'],['cIIToC09','CII pot to C-09 feedrate','kg/h'],['c09Reflux','C-09 reflux',null,'text'],['c09TopDraw','C-09 top draw','kg/h'],['c09BottToC10','C-09 bottom to C-10 feedrate','kg/h'],['c10Reflux','C-10 reflux','kg/h'],['c10TopDraw','C-10 top draw','kg/h'],['c10BottDraw','C-10 bottom draw (R-III)','kg/h'],['ciiPotCm','CII pot level','cm'],['st05Cm','ST-05 (CII + C-09 tops) level','cm'],['fgRec09','FG Rec-09 level','cm'],['fgRec10','FG Rec-10 level','cm'],['r3Pot','R-III pot level','cm']]),
 T('BATCHSHEET-39', 'Strawberry aldehyde batchsheet - reaction and washing', 'F-PR-39', '18-52-36 p1-3', 'Sheet', null, [['psn','Process step number',null,'text',true],['actualKg','Actual qty','kg'],['timeInitial','Time initial','hh:mm','time'],['timeFinal','Time final','hh:mm','time'],['tempInitial','Temp initial','C'],['tempFinal','Temp final','C'],['doneBy','Done by',null,'text'],['checkedBy','Checked by',null,'text']]),
 T('QC-INTIMATION', 'In-process intimation (QC sample)', 'F-PR-08', '18-52-36 p4-5; 18-11-10 p3; 19-05-30 p3', 'QC', null, [['sample','Sample name',null,'text',true],['stage','Stage',null,'text'],['analysis','Required analysis',null,'text'],['result','Results',null,'text'],['drawTime','Sample draw time','hh:mm','time'],['drawnBy','Drawn by',null,'text'],['receivedBy','Received by (QC)',null,'text']]),
 T('DS-CHECKLIST', 'Distillation safety and check list', 'F-PR-57', '18-06-44 p1,4; 18-58-31 p1', 'Checklist', null, [['item','Checklist item 1-17',null,'check',true],['checkedBy','Checked by',null,'text'],['sign','Signature present',null,'check']])
];
for (const t of tpls) if (!have.includes(t.code)) { const r = await call('POST', '/templates', t); if (r.s === 200) await call('POST', `/templates/${r.j.id}/activate`); else console.log('template', t.code, r.s, r.j); }
console.log('templates', (await call('GET', '/templates')).j.length);
// ST-17 events: handwritten figures only as Unverified/Reference. No balance is invented.
const wo = 2; const d = (s) => new Date(s + '+05:30').toISOString();
const ev = [
 ['Level', '2026-12-19T17:00', { levelCm: 153 }, 'S19-00-19 p1 17:00'], ['Level', '2026-12-19T18:00', { levelCm: 107 }, '19-00-19 p1 18:00'], ['Level', '2026-12-19T19:00', { levelCm: 83 }, '19-00-19 p2'], ['Level', '2026-12-20T02:00', { levelCm: 70 }, '19-00-19 p2'],
 ['Reference', '2026-12-19T17:30', { massKg: 1912, destination: 'DS-04 #135 Dist-2', lot: '134+135?' }, '18-06-44 p2: ST-17 153 -> 84 cm (69 cm), charge 1912 kg as written'],
 ['Reference', '2026-12-19T13:55', { massKg: 1647, destination: 'DS-05 #135 Dist-01', lot: '134+135?' }, '18-58-31 p2: ST-17 58 cm = 1647 kg as written'],
 ['Reference', '2026-12-20T06:10', { massKg: 1607, destination: 'DS-05 #135 Dist-3', lot: '134+135?' }, '18-06-44 p5: ST-17 70 -> 58 cm, 1607 kg as written']].map(([kind, at, x, src]) => ({ kind, at: d(at), sourceRef: src, unverified: true, massBasis: kind === 'Level' ? 'Unknown' : 'Reference', notes: 'From a handwritten scan; unverified. Dates/times as written.', ...x }));
const t = (await call('GET', '/tanks/ST-17')).j;
if (t.events.length === 0) for (const e of ev) { const r = await call('POST', '/tanks/ST-17/events', e); if (r.s !== 200) console.log('tank event', e.kind, r.s, r.j); }
console.log('ST-17 events', (await call('GET', '/tanks/ST-17')).j.events.length);
// stage balances as written on the sheets (Unverified references)
const B = (stage, rows) => rows.map(([direction, category, massKg]) => ({ key: crypto.randomUUID(), stage, direction, category, massKg, basis: 'Reference', sourceRef: 'Handwritten sheet total', unverified: true }));
const key = (b, i) => ({ ...b, key: undefined });
const existing = (await call('GET', `/balance/${wo}`)).j.rows.length;
if (existing === 0) {
  const all = [
   ...B('DS-04 Dist-2 (18-06-44 p3)', [['Input', 'Charge from ST-17', 1912], ['Output', 'Water + material', 73], ['Output', 'Acetophenone (ACPh)', 117], ['Output', 'Strawberry aldehyde CI/RI', 40], ['Output', 'Strawberry aldehyde CII/RII', 1458], ['Output', 'LF reject', 125], ['Loss', 'Residue', 80], ['Loss', 'Vapour loss', 19]]),
   ...B('DS-05 Dist-3 (18-06-44 p6)', [['Input', 'Charge from ST-17', 1607], ['Output', 'Water + material', 24], ['Output', 'Acetophenone (ACPh)', 108], ['Output', 'Strawberry aldehyde CI/RI', 34], ['Output', 'Strawberry aldehyde CII/RII', 1295], ['Output', 'LF reject', 108], ['Loss', 'Residue', 30], ['Loss', 'Vapour loss', 8]]),
   ...B('DS-05 Dist-01 (18-58-31 p3)', [['Input', 'Charge from ST-17', 1647], ['Output', 'Water + material', 38], ['Output', 'Acetophenone (ACPh)', 133], ['Output', 'Strawberry aldehyde CI/RI', 72], ['Output', 'Strawberry aldehyde CII/RII', 1220], ['Output', 'LF reject', 108], ['Loss', 'Residue', 55], ['Loss', 'Vapour loss', 21]]),
   ...B('FFE-03 134+135 (19-00-19 p2)', [['Input', 'Feed (#134 + 135, split unknown)', 1300], ['Output', 'Water + LF', 126], ['Output', 'CII/RII', 1050], ['Loss', 'Residue', 84], ['Loss', 'Vapour loss', 40]]),
   ...B('C-09/C-10 135+136 (18-11-10 p2)', [['Input', 'CII feed (#135 + 136, split unknown)', 3750], ['Output', 'CI/RI', 427], ['Output', 'R-III', 399], ['Output', 'Pure', 2844], ['Loss', 'Vapour loss', 80]]),
   ...B('GLR-03 reaction + wash (18-52-36 p1-3)', [['Input', 'Sodium ethoxide powder', 1860], ['Input', 'Acetophenone fresh 2000 + recovered 500', 2500], ['Input', 'EMCA', 3500], ['Output', 'Recovered ethanol (reducer)', 1110], ['Output', 'Washed batch weight (DT-7)', 4823]])];
  for (const b of all) { const r = await call('POST', `/balance/${wo}`, b); if (r.s !== 200) console.log('balance', b.stage, r.s, r.j); }
}
console.log('balance rows', (await call('GET', `/balance/${wo}`)).j.rows.length);
// QC requests from the scanned slips: requests only. Results stay empty until a reviewer enters them against an approved specification.
const qcs = (await call('GET', `/qc/${wo}`)).j;
if (qcs.length === 0) for (const q of [
  ['EMCA + ACPh mixture sample (DT-02), #135', 'Raw material mix', '2026-12-17T21:50', '18-52-36 p4 (date cut off on the scan)'],
  ['Stb Ald #135 after SB addition 1 hr, GLR-03 main sample', 'Reaction', '2026-12-18T15:45', '18-52-36 p5'],
  ['Stb Ald #135 Col-10 column sample', 'Column 10', '2026-12-20T05:40', '18-11-10 p3'],
  ['Stb Ald #135 Col-10 column sample (second, blurred)', 'Column 10', null, '19-05-30 p3 (draw 00:15, date unreadable)']])
  await call('POST', `/qc/${wo}`, { key: crypto.randomUUID(), card: null, sampleName: q[0], stage: q[1], analysis: 'GC', drawnAt: q[2] ? d(q[2]) : null, sourceRef: q[3] });
console.log('qc requests', (await call('GET', `/qc/${wo}`)).j.length);
