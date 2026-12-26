// Data-driven check of DPR, Factory Report and Target vs Actual on a disposable portal order with tagged rows (all removed afterwards).
import { execFileSync } from 'node:child_process';
import { API, H, check } from './lib.mjs';
const sql = x => execFileSync('sqlcmd', ['-S', 'localhost', '-C', '-E', '-I', '-d', 'SapB1Portal_ServiceDemo', '-h', '-1', '-W', '-Q', 'SET NOCOUNT ON; ' + x], { encoding: 'utf8' }).trim();
const q = async p => (await (await fetch(API + '/ppc/b135' + p, { headers: H })).json());
const co = await (await fetch(API + '/ppc/b135/demo-orders', { method: 'POST', headers: H, body: JSON.stringify({ quantity: 1000, key: crypto.randomUUID() }) })).json();
const order = co.orderId ?? co.data?.orderId; const TAG = 'RPTTEST'; const item = 'RPT-ITEM-1';
try {
  const card = +sql(`SELECT TOP 1 Id FROM PpcJobCards WHERE WorkOrderId=${order} ORDER BY Id`);
  sql(`INSERT PpcPlans(CompanyCode,Name,PlanDate,PeriodFrom,PeriodTo,Priority,Status,CreatedBy,UpdatedBy) VALUES('AOPL','${TAG}','2026-09-01','2026-09-01','2026-09-30','Normal','Draft','${TAG}','${TAG}')`);
  const plan = +sql(`SELECT Id FROM PpcPlans WHERE Name='${TAG}'`);
  // target 10000 kg: 4000 due in week 1 (day 5), 6000 in week 3 (day 20)
  sql(`INSERT PpcPlanLines(PlanId,ItemCode,Warehouse,Quantity,RequiredDate,PlannedStart,PlannedEnd) VALUES(${plan},'${item}','W1',4000,'2026-09-05','2026-09-01','2026-09-05'),(${plan},'${item}','W1',6000,'2026-09-20','2026-09-16','2026-09-20')`);
  // actual: 3000 in week 1, 2500 + 1500 in week 3, 700 posted in week 4, 999 reversed (must not count), and an unplanned item
  const rc = (k, d, qty, st, it = item, loss = 0) => `INSERT PpcFinishedGoodsReceipts(CompanyCode,RequestKey,WorkOrderId,ItemCode,Quantity,Warehouse,QualityStatus,ReceiptDate,Status,SapStatus,CreatedBy,ProcessLossQty) VALUES('AOPL','${TAG}-${k}',${order},'${it}',${qty},'W1','Approved','${d}','${st}','NotPosted','${TAG}',${loss});`;
  sql(rc(1, '2026-09-06', 3000, 'Posted', item, 40) + rc(2, '2026-09-18', 2500, 'Posted') + rc(3, '2026-09-22', 1500, 'Posted') + rc(4, '2026-09-27', 700, 'Posted') + rc(5, '2026-09-10', 999, 'Reversed') + rc(6, '2026-09-12', 50, 'Posted', 'RPT-UNPLANNED'));
  const tg = (await q('/reports/target?year=2026&month=9')).items.find(i => i.itemCode === item);
  check('target 10000 kg planned', tg?.plannedQty === 10000, String(tg?.plannedQty));
  check('actual counts posted receipts only (7700, reversed 999 excluded)', tg?.actualQty === 7700, String(tg?.actualQty));
  check('variance and achievement', tg?.variance === -2300 && tg?.achievementPct === 77, JSON.stringify([tg?.variance, tg?.achievementPct]));
  const wk = Object.fromEntries(tg.weeks.map(w => [w.week, [w.target, w.actual]]));
  check('weekly split follows the sheet (1-7, 8-15, 16-23, 24-end)', JSON.stringify(wk) === JSON.stringify({ 1: [4000, 3000], 2: [0, 0], 3: [6000, 4000], 4: [0, 700] }), JSON.stringify(wk));
  const tgAll = await q('/reports/target?year=2026&month=9');
  check('item without a plan line is listed as unplanned', tgAll.unplanned.some(u => u.itemCode === 'RPT-UNPLANNED' && u.actualQty === 50));
  const fac = await q('/reports/factory?from=2026-09-01&to=2026-09-30'); const pr = fac.production.find(p => p.itemCode === item);
  check('factory production sums posted receipts and process loss', pr?.producedKg === 7700 && pr?.lossKg === 40 && pr?.receipts === 4, JSON.stringify(pr));
  const day = await q('/reports/factory?from=2026-09-06&to=2026-09-06'); check('factory report includes the last day of the range', day.production.some(p => p.itemCode === item && p.producedKg === 3000));
  // downtime with and without classification, on one card
  sql(`INSERT PpcJobCardTimeLogs(CompanyCode,JobCardId,Kind,OperatorName,StartedAt,EndedAt,Reason) VALUES('AOPL',${card},'Downtime','${TAG}','2026-09-08T10:00:00','2026-09-08T11:30:00','${TAG} pump'),('AOPL',${card},'Downtime','${TAG}','2026-09-08T14:00:00','2026-09-08T14:20:00','${TAG} power')`);
  const tl = sql(`SELECT Id FROM PpcJobCardTimeLogs WHERE Reason='${TAG} pump'`);
  sql(`INSERT PpcB135DowntimeClass(CompanyCode,TimeLogId,Class,RootCause,Capa,Status,ClassifiedBy) VALUES('AOPL',${tl},'Mechanical','Seal worn','Replace seal','CapaOpen','${TAG}')`);
  const dpr = await q('/reports/dpr?date=2026-09-08');
  const bd = dpr.breakdowns.filter(b => (b.reason ?? '').startsWith(TAG));
  check('DPR breakdowns list both pauses with minutes', bd.length === 2 && bd.some(b => b.minutes === 90) && bd.some(b => b.minutes === 20), JSON.stringify(bd.map(b => [b.minutes, b.class])));
  check('DPR shows the class and root cause where classified, Unclassified otherwise', bd.some(b => b.class === 'Mechanical' && b.rootCause === 'Seal worn') && bd.some(b => b.class === 'Unclassified'));
  const fd = (await q('/reports/factory?from=2026-09-08&to=2026-09-08')).downtime.filter(d => d.minutes === 90 || d.minutes === 20);
  check('factory downtime grouped by equipment and class', fd.some(d => d.class === 'Mechanical' && d.minutes === 90) && fd.some(d => d.class === 'Unclassified' && d.minutes === 20), JSON.stringify(fd));
  // completed work order appears on its completion day with received kg
  sql(`UPDATE PpcWorkOrders SET Status='Completed',StartedAt='2026-09-07T06:00:00',CompletedAt='2026-09-08T18:00:00' WHERE Id=${order}`);
  const d7 = await q('/reports/dpr?date=2026-09-07'); const d8 = await q('/reports/dpr?date=2026-09-08');
  check('DPR new batch on its start day', d7.newBatches.some(b => b.id === order));
  const cp = d8.completed.find(c => c.id === order);
  check('DPR completed on its completion day with received kg (7700 + 50 posted, reversed 999 excluded)', cp && cp.plannedQty === 1000 && cp.receivedKg === 7750, JSON.stringify(cp));
  check('92-day limit still enforced', (await fetch(API + '/ppc/b135/reports/factory?from=2026-01-01&to=2026-12-31', { headers: H })).status === 400);
} finally {
  sql(`DELETE FROM PpcB135DowntimeClass WHERE TimeLogId IN(SELECT Id FROM PpcJobCardTimeLogs WHERE Reason LIKE '${TAG}%'); DELETE FROM PpcJobCardTimeLogs WHERE Reason LIKE '${TAG}%'; DELETE FROM PpcFinishedGoodsReceipts WHERE RequestKey LIKE '${TAG}-%'; DELETE FROM PpcPlanLines WHERE PlanId IN(SELECT Id FROM PpcPlans WHERE Name='${TAG}'); DELETE FROM PpcPlans WHERE Name='${TAG}'`);
  sql(`SET XACT_ABORT ON; BEGIN TRAN; IF EXISTS(SELECT 1 FROM PpcWorkOrders WHERE Id=${order} AND CompanyCode='AOPL' AND CreatedBy='erp.test') BEGIN DELETE FROM PpcBatch135Log WHERE WorkOrderId=${order}; DELETE FROM PpcJobCards WHERE WorkOrderId=${order} AND CreatedBy='erp.test'; DELETE FROM PpcWorkOrders WHERE Id=${order}; END; COMMIT;`);
  console.log('cleanup done; leftover orders:', sql('SELECT COUNT(*) FROM PpcWorkOrders'));
}
