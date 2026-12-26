import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { API, H, check } from './lib.mjs';
const pw = readFileSync(process.env.ERP_TEST_PW_FILE, 'utf8').trim();
const q = async (m, p, b, h = H) => { const r = await fetch(API + '/ppc/b135' + p, { method: m, headers: h, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const sql = x => execFileSync('sqlcmd', ['-S', 'localhost', '-C', '-E', '-I', '-d', 'SapB1Portal_ServiceDemo', '-h', '-1', '-Q', x], { encoding: 'utf8' });
// disposable order through Codex's portal-only workflow
const create = await fetch(API + '/ppc/b135/demo-orders', { method: 'POST', headers: H, body: JSON.stringify({ quantity: 1450, key: crypto.randomUUID() }) });
const co = await create.json(); const order = co.orderId ?? co.data?.orderId;
check('new portal demo order created', create.status === 200 && order > 0, 'order ' + order);
try {
  const wo = (await (await fetch(API + '/ppc/work-orders/' + order, { headers: H })).json()).data;
  check('order has 12 job cards and is Draft', wo.jobCards.length === 12 && wo.status === 'Draft', wo.jobCards.length + ' ' + wo.status);
  const card = wo.jobCards[0].id;
  const anon = await fetch(API + `/ppc/b135/signoffs/${order}`); check('anonymous 401', anon.status === 401);
  check('signoffs list', (await q('GET', `/signoffs/${order}`)).s === 200);
  check('wrong password refused', (await q('POST', `/signoffs/${order}`, { jobCardId: card, role: 'Operator', password: 'nope' })).s === 400);
  check('supervisor before operator refused', (await q('POST', `/signoffs/${order}`, { jobCardId: card, role: 'Supervisor', password: pw })).s === 409);
  check('operator signs', (await q('POST', `/signoffs/${order}`, { jobCardId: card, role: 'Operator', password: pw })).s === 200);
  check('same person cannot also be supervisor', (await q('POST', `/signoffs/${order}`, { jobCardId: card, role: 'Supervisor', password: pw })).s === 409);
  check('QA refused until every card is supervised', (await q('POST', `/signoffs/${order}`, { role: 'QA', password: pw })).s === 409);
  const so = (await q('GET', `/signoffs/${order}`)).j; const sid = so.signoffs[0].id;
  check('revoke needs a reason', (await q('POST', `/signoffs/${order}/${sid}/revoke`, { reason: '' })).s === 400);
  check('signer revokes', (await q('POST', `/signoffs/${order}/${sid}/revoke`, { reason: 'test cleanup' })).s === 200);
  // deviations
  const dv = await q('POST', `/deviations/${order}`, { jobCardId: card, devType: 'Temperature', severity: 'Major', description: 'Test deviation', observedValue: '1' });
  check('deviation raised', dv.s === 200); const did = dv.j.id;
  check('raiser cannot decide own deviation', (await q('POST', `/deviations/${order}/${did}/decide`, { approve: true })).s === 403);
  check('bad deviation type refused', (await q('POST', `/deviations/${order}`, { devType: 'X', severity: 'Minor', description: 'x' })).s === 400);
  check('capa needs root cause', (await q('POST', `/deviations/${order}/${did}/capa`, { rootCause: '', capa: '' })).s === 400);
  check('release blocked by open deviation', JSON.stringify((await q('GET', `/release/${order}`)).j).includes('deviation'));
  // olfactory
  const ol = await q('POST', `/olfactory/${order}`, { fractionRef: 'F1', odour: 'sweet', verdict: 'Pass' }); check('olfactory recorded', ol.s === 200);
  check('evaluator cannot approve own evaluation', (await q('POST', `/olfactory/${order}/${ol.j.id}/decide`, { approve: true })).s === 403);
  check('unapproved fraction cannot freeze', (await q('POST', `/olfactory/${order}/${ol.j.id}/freeze`)).s === 409);
  // downtime: no time logs on a fresh order
  const dt = await q('GET', `/downtime/${order}`); check('downtime list (none yet)', dt.s === 200 && dt.j.rows.length === 0);
  check('classify unknown log refused', (await q('POST', `/downtime/${order}/999999/classify`, { class: 'Idle' })).s === 404);
  // tanks
  const code = 'QJS' + Date.now().toString().slice(-5);
  check('add tank', (await q('POST', '/tanks', { code, name: 'e2e intermediate', kind: 'Intermediate', capacityKg: 500 })).s === 200);
  check('duplicate tank refused', (await q('POST', '/tanks', { code, name: 'dup', kind: 'Intermediate' })).s === 409);
  const ev = (kind, h, kg, extra = {}) => q('POST', `/tanks/${code}/events`, { at: new Date(Date.now() - (10 - h) * 3600e3).toISOString(), kind, massKg: kg, massBasis: 'Measured', ...extra });
  check('opening heel', (await ev('Opening', 0, 300, { lot: 'H1' })).s === 200);
  check('over-capacity refused', (await ev('Receipt', 1, 300, { lot: 'H2' })).s === 400);
  check('receipt within capacity', (await ev('Receipt', 1, 150, { lot: 'H2', transferRef: code + '-1' })).s === 200);
  check('duplicate transfer refused', (await ev('Receipt', 2, 10, { lot: 'H3', transferRef: code + '-1' })).s === 409);
  check('withdrawal beyond balance refused', (await ev('Withdrawal', 3, 500, { destination: 'X' })).s === 400);
  check('withdrawal ok', (await ev('Withdrawal', 3, 200, { destination: 'DS-04', workOrderId: order })).s === 200);
  check('tank with stock cannot be switched off', (await q('POST', `/tanks/${code}/active`, { active: false })).s === 409);
  const tk = (await q('GET', `/tanks/${code}`)).j; check('mixing is proportional (H1 300 + H2 150, take 200)', Math.abs(tk.ledger.balance - 250) < 0.01, 'balance ' + tk.ledger.balance);
  check('tank list shows kind and capacity', (await q('GET', '/tanks')).j.some(t => t.code === code && t.kind === 'Intermediate' && t.capacityKg === 500));
  // missed interval alerts: only a running card with no reading in its interval alerts
  const ffe = (await q('GET', `/intervals/${order}`)).j.cards.find(c => c.seq === 6);
  check('draft card with an interval does not alert', ffe && ffe.alert === false && ffe.running === false, JSON.stringify({ state: ffe?.state, status: ffe?.cardStatus }));
  sql(`UPDATE PpcJobCards SET Status='InProgress',ActualStart=DATEADD(HOUR,-3,SYSUTCDATETIME()) WHERE Id=${ffe.card} AND WorkOrderId=${order}`);
  const run = (await q('GET', `/intervals/${order}`)).j.cards.find(c => c.card === ffe.card);
  check('running card with no reading in 3 h alerts (60 min interval)', run.alert === true && run.running === true, JSON.stringify({ state: run.state, due: run.dueAt }));
  const al = (await q('GET', '/alerts')).j; check('company alerts list it, with in-app note only', al.missedIntervals.some(m => m.card === ffe.card && m.minutesLate > 100) && /Nothing is sent/.test(al.note));
  check('alerts need sign-in', (await fetch(API + '/ppc/b135/alerts')).status === 401);
  sql(`UPDATE PpcJobCards SET Status='Paused' WHERE Id=${ffe.card}`);
  check('paused card stops alerting', (await q('GET', `/intervals/${order}`)).j.cards.find(c => c.card === ffe.card).alert === false);
  // handover
  check('handover needs a valid shift', (await q('POST', `/handover/${order}`, { shift: 'Z' })).s === 400);
  const ho = await q('POST', `/handover/${order}`, { shift: 'A', notes: 'e2e' }); check('handover started', ho.s === 200);
  check('second handover refused until acknowledged', (await q('POST', `/handover/${order}`, { shift: 'B' })).s === 409);
  check('outgoing person cannot acknowledge own handover', (await q('POST', `/handover/${order}/${ho.j.id}/acknowledge`, {})).s === 403);
  const hl = (await q('GET', `/handover/${order}`)).j; const snap = JSON.parse(hl[0].snapshot); check('handover snapshot captured by server', snap.openDeviations.length === 1 && Array.isArray(snap.missedIntervals) && 'unclassifiedDowntime' in snap);
  // release blockers
  const rel = (await q('GET', `/release/${order}`)).j; const txt = JSON.stringify(rel.blockers);
  for (const [k, re] of [['production switched off', /switched off/], ['QC missing', /QC sample/], ['unverified scans', /unverified/i], ['no mass balance', /mass balance/], ['open deviation', /deviation/], ['e-signature', /e-signature/], ['QA sign-off', /QA has not signed/], ['olfactory', /olfactory/i], ['handover', /handover/i]]) check('release blocker: ' + k, re.test(txt));
  check('release is never allowed in the demonstration', rel.releaseAllowed === false);
  // costing: manual allocations, credits, released kg, double-count guard and missing rates
  const lg = async (kind, extra) => { const list = (await (await fetch(API + '/ppc/batch135/' + order, { headers: H })).json()); const ver = Math.max(0, ...(Array.isArray(list) ? list : list.data ?? []).map(x => x.id)); const r = await fetch(API + '/ppc/batch135/' + order, { method: 'POST', headers: H, body: JSON.stringify({ card, key: crypto.randomUUID(), version: ver, at: new Date().toISOString(), kind, reference: 'e2e-cost', lot: 'E2E', notes: '', values: {}, qty: 0, rate: 0, category: '', ...extra }) }); return r.status; };
  const c0 = (await q('GET', `/costing/${order}`)).j;
  check('costing starts incomplete with every missing rate named', c0.complete === false && c0.perKg == null && ['Materials', 'Equipment', 'Labour', 'Overhead', 'Utilities', 'Released kg'].every(k => c0.missing.some(m => m.startsWith(k))));
  check('utilities allocation accepted (2 x 100)', await lg('Cost', { category: 'Utilities', qty: 2, rate: 100 }) === 200);
  check('credit accepted (1 x 50)', await lg('Cost', { category: 'Credit', qty: 1, rate: 50 }) === 200);
  check('materials manual allocation (10 x 10) while PPC has no actual', await lg('Cost', { category: 'Materials', qty: 10, rate: 10 }) === 200);
  check('released kg accepted (100)', await lg('Released kg', { qty: 100 }) === 200);
  const c1 = (await q('GET', `/costing/${order}`)).j; const L = k => c1.lines.find(l => l.category === k);
  check('utilities counted 200, credit counted -50, materials 100 from manual allocation', L('Utilities')?.counted === 200 && L('Credit')?.counted === -50 && L('Materials')?.counted === 100 && L('Materials')?.source === 'manual allocation', JSON.stringify(c1.lines.map(l => [l.category, l.counted])));
  check('total adds only counted amounts (200 - 50 + 100)', c1.total === 250, String(c1.total));
  check('still no cost per kg while equipment, labour and overhead rates are missing', c1.perKg == null && c1.complete === false && c1.missing.some(m => m.startsWith('Equipment')) && !c1.missing.some(m => m.startsWith('Utilities')) && !c1.missing.some(m => m.startsWith('Materials')));
  check('released kg is the sum of entries', c1.releasedKg === 100, String(c1.releasedKg));
  const bmr = (await q('GET', `/bmr/${order}`)).j; check('BMR carries signatures, deviations, olfactory, downtime', Array.isArray(bmr.signoffs) && bmr.deviations.length === 1 && bmr.olfactory.length === 1 && Array.isArray(bmr.downtime));
  const cost = (await q('GET', `/costing/${order}`)).j; check('costing returns time breakdown and stays incomplete without released kg', Array.isArray(cost.time) && cost.perKg == null && cost.missing.length > 0);
  sql(`DELETE FROM PpcB135TankEvent WHERE TankId IN(SELECT Id FROM PpcB135Tank WHERE Code='${code}'); DELETE FROM PpcB135Tank WHERE Code='${code}'`);
} finally {
  sql(`DELETE FROM PpcB135Signoff WHERE WorkOrderId=${order}; DELETE FROM PpcB135Deviation WHERE WorkOrderId=${order}; DELETE FROM PpcB135Olfactory WHERE WorkOrderId=${order}; DELETE FROM PpcB135Handover WHERE WorkOrderId=${order}`);
  // Only this script's own disposable draft (created by erp.test via the demo-orders endpoint) is removed, the same way Batch135Tests removes its fixture.
  sql(`SET XACT_ABORT ON; BEGIN TRAN; IF EXISTS(SELECT 1 FROM PpcWorkOrders WHERE Id=${order} AND CompanyCode='AOPL' AND Status='Draft' AND CreatedBy='erp.test') BEGIN DELETE FROM PpcBatch135Log WHERE WorkOrderId=${order}; DELETE FROM PpcJobCards WHERE WorkOrderId=${order} AND CreatedBy='erp.test'; DELETE FROM PpcWorkOrders WHERE Id=${order}; END; COMMIT;`);
  console.log('cleanup: disposable order', order, 'removed:', /^0/.test(sql(`SET NOCOUNT ON; SELECT COUNT(*) FROM PpcWorkOrders WHERE Id=${order}`).trim()));
}
