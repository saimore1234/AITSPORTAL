import { call, check, results, API } from './lib.mjs';
const wo = 2; const k = () => crypto.randomUUID(); const now = () => new Date(Date.now() - 60000).toISOString();
// auth
const anon = await fetch(API + '/ppc/b135/tanks'); check('anonymous request refused', anon.status === 401, String(anon.status));
// transcription register
const pages = (await call('GET', '/pages')).j; check('30 pages registered', pages.length === 30, String(pages.length));
check('all pages unverified or duplicate-flagged', pages.every(p => p.status === 'Unverified'));
check('duplicates identified', pages.filter(p => p.duplicateOf).length === 8, String(pages.filter(p => p.duplicateOf).length));
const p1 = pages[0]; let r = await call('POST', `/pages/${p1.id}/review`, { status: 'Verified', note: 'x' }); check('importer cannot verify own page', r.s === 400, JSON.stringify(r.j).slice(0, 80));
r = await call('POST', '/pages/import', [{ sourceFile: 'x.pdf', page: 1, content: [] }]); check('import rejects non-object content', r.s === 400 || r.s === 415 || r.s === 422, String(r.s));
// templates
const t = (await call('GET', '/templates?status=Active')).j; check('at least the 6 original templates are active (11 with the F-PR-57/39 header and balance sheets)', t.length >= 6, String(t.length));
r = await call('POST', '/templates', { code: 'X', title: 'x', kind: 'Interval', intervalMinutes: 2, fields: [{ key: 'a', label: 'a', type: 'number', required: false }] }); check('interval below 5 minutes refused', r.s === 400);
r = await call('POST', '/templates', { code: 'X', title: 'x', kind: 'Interval', fields: [{ key: 'a', label: 'a', type: 'number', required: false }, { key: 'A', label: 'b', type: 'number', required: false }] }); check('duplicate field keys refused', r.s === 400);
// intervals
const iv = (await call('GET', `/intervals/${wo}`)).j; check('interval status returned for 12 cards', iv.cards.length === 12, String(iv.cards.length));
check('cards without readings say never recorded or no interval', iv.cards.every(c => ['Never recorded', 'No interval configured', 'Overdue', 'On time'].includes(c.state)));
// tank
const tank = (await call('GET', '/tanks/ST-17')).j;
check('unverified references do not move ST-17 book', tank.ledger.balance === 0 && tank.ledger.steps.length === 0, 'balance ' + tank.ledger.balance);
r = await call('POST', '/tanks/ST-17/events', { at: now(), kind: 'Withdrawal', massKg: 10, destination: 'X' }); check('withdrawal from empty tank refused', r.s === 400, JSON.stringify(r.j).slice(0, 90));
r = await call('POST', '/tanks/ST-17/events', { at: now(), kind: 'Receipt', massKg: 10, massBasis: 'Calibrated', levelCm: 50, lot: 'T' }); check('calibrated quantity refused without approved calibration', r.s === 400);
r = await call('POST', '/tanks/ST-17/events', { at: now(), kind: 'Receipt', massKg: 10 }); check('receipt without lot label refused', r.s === 400);
r = await call('POST', '/tanks/ST-17/events', { at: new Date(Date.now() + 36e5).toISOString(), kind: 'Level', levelCm: 10 }); check('future event refused', r.s === 400);
r = await call('POST', '/tanks/ST-17/calibration', { method: 'Linear', kgPerCm: 27.72, source: '' }); check('calibration without source refused', r.s === 400);
r = await call('POST', '/tanks/NOPE/events', { at: now(), kind: 'Level', levelCm: 10 }); check('unknown tank 404', r.s === 404);
const trace = await call('GET', '/tanks/ST-17/trace?subject=DS-04'); check('trace endpoint answers', trace.s === 200);
// balance
let b = (await call('GET', `/balance/${wo}`)).j; check('balance rows present, none Active', b.rows.length === 39 && b.rows.every(x => x.status === 'Unverified'), String(b.rows.length));
check('no stage closes on unverified numbers', b.stages.every(s => s.closed === false));
const ds04 = b.stages.find(s => s.stage.startsWith('DS-04')); check('unverified input recorded as unverified', ds04.unverifiedKg > 0 && ds04.inputKg === 0);
r = await call('POST', `/balance/${wo}`, { key: k(), stage: 'T', direction: 'Recycle', category: 'ACPh', massKg: 5, basis: 'Measured' }); check('recycle without receiving work order refused', r.s === 400);
r = await call('POST', `/balance/${wo}`, { key: k(), stage: 'T', direction: 'Recycle', category: 'ACPh', massKg: 5, basis: 'Measured', linkedWorkOrderId: wo }); check('recycle into the same work order refused', r.s === 400);
r = await call('POST', `/balance/${wo}`, { key: k(), stage: 'T', direction: 'Loss', category: 'x', massKg: -1 }); check('negative mass refused', r.s === 400);
// QC
const qc = (await call('GET', `/qc/${wo}`)).j; check('4 QC requests from slips, none resulted', qc.length === 4 && qc.every(q => q.status === 'Requested'));
r = await call('POST', `/qc/${wo}/${qc[0].id}/result`, { values: { GC: '1' } }); check('result without specification revision refused', r.s === 400);
r = await call('POST', `/qc/${wo}/${qc[0].id}/decide`, { approve: true }); check('approve before results refused', r.s === 409);
r = await call('POST', `/qc/${wo}/${qc[0].id}/result`, { values: { GC: '1' }, specRevision: 'TEST', file: 'data:text/plain;base64,aGVsbG8=' }); check('non PDF/JPEG/PNG attachment refused', r.s === 400);
r = await call('GET', `/qc/${wo}/${qc[0].id}/file`); check('no file => 404', r.s === 404);
r = await call('GET', `/qc/99999/${qc[0].id}`); check('unknown order isolated', (await call('GET', '/qc/99999')).s === 404);
// release / costing / bmr / reports
const rel = (await call('GET', `/release/${wo}`)).j; check('release stays blocked with reasons', rel.releaseAllowed === false && rel.blockers.length >= 3, rel.blockers.join(' | ').slice(0, 160));
const cost = (await call('GET', `/costing/${wo}`)).j; check('costing lists missing inputs, no per-kg', cost.complete === false && cost.perKg === null && cost.missing.length > 0, cost.missing.slice(0, 3).join(' | '));
const bmr = (await call('GET', `/bmr/${wo}`)).j; check('BMR returns order, materials, operations', bmr.order.number === 'WO-000002' && bmr.materials.length === 5 && bmr.operations.length === 12);
const dpr = await call('GET', '/reports/dpr?date=2026-12-20'); check('DPR endpoint', dpr.s === 200);
const fac = await call('GET', '/reports/factory?from=2026-12-01&to=2026-12-31'); check('factory report endpoint', fac.s === 200);
const tg = await call('GET', '/reports/target?year=2026&month=12'); check('target vs actual endpoint', tg.s === 200);
check('factory report refuses >92 days', (await call('GET', '/reports/factory?from=2026-01-01&to=2026-12-31')).s === 400);
console.log(results.filter(x => !x.ok).length + ' failed of ' + results.length);
