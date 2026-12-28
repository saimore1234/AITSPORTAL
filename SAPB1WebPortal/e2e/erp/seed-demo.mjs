// Repeatable TEST-AITS demo data for the isolated demo database. Portal-only: nothing is sent to ERPNext or SAP.
// Idempotent: drafts use deterministic request keys; masters/payments are upserted by their TEST-AITS reference.
import { readFileSync, writeFileSync } from 'node:fs';
const API = process.env.API ?? 'http://127.0.0.1:5131/api';
const pw = readFileSync(process.env.ERP_TEST_PW_FILE, 'utf8').trim();
const login = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyDb: 'AOPL', username: 'erp.test', password: pw }) })).json();
const H = { Authorization: 'Bearer ' + login.data.token, 'Content-Type': 'application/json' };
const call = async (m, p, b) => { const r = await fetch(API + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const nn = (i) => String(i).padStart(2, '0');
const T = 'TEST-AITS';
const report = { masters: {}, docs: {}, payments: [] };

// ---- masters (portal-only ERPNext-shaped documents) ----
const upsert = async (doctype, id, fields) => {
  const r = await call('POST', '/erp/local', { kind: 'erp:' + doctype, portalId: id, doctype, fields, revision: 1 });
  if (r.s >= 300) throw new Error(`${doctype} ${id}: HTTP ${r.s} ${JSON.stringify(r.j).slice(0, 200)}`);
  report.masters[doctype] = (report.masters[doctype] ?? 0) + 1;
};
const custNames = ['Sahyadri Industries', 'Konkan Paints', 'Deccan Coatings', 'Malabar Chemicals', 'Vidarbha Polymers', 'Marathwada Resins', 'Nilgiri Surface', 'Godavari Pigments', 'Kaveri Adhesives', 'Narmada Finishes'];
const supNames = ['Aroma Raw Materials', 'Bharat Solvents', 'Coastal Packaging', 'Delta Pigments', 'Eastern Resins', 'Fortune Additives', 'Gujarat Drums', 'Himalaya Chemicals', 'Indus Labels', 'Jaipur Minerals'];
for (let i = 1; i <= 10; i++) {
  await upsert('Customer', `${T}-CUST-${nn(i)}`, { customer_name: `${T} ${custNames[i - 1]}`, customer_type: 'Company', customer_group: 'Commercial', territory: 'India', gst_category: 'Registered Regular' });
  await upsert('Supplier', `${T}-SUPP-${nn(i)}`, { supplier_name: `${T} ${supNames[i - 1]}`, supplier_type: 'Company', supplier_group: 'Raw Material', gst_category: 'Registered Regular' });
}
for (let i = 1; i <= 30; i++) await upsert('Item', `${T}-ITEM-${nn(i)}`, { item_code: `${T}-ITEM-${nn(i)}`, item_name: `${T} Product ${nn(i)}`, item_group: i <= 15 ? 'Finished Goods' : 'Raw Material', stock_uom: i % 3 ? 'Nos' : 'Kg', is_stock_item: 1, standard_rate: 100 + i * 15 });
for (let i = 1; i <= 10; i++) await upsert('Item', `${T}-SPARE-${nn(i)}`, { item_code: `${T}-SPARE-${nn(i)}`, item_name: `${T} Spare Part ${nn(i)}`, item_group: 'Spare Parts', stock_uom: 'Nos', is_stock_item: 1, standard_rate: 250 + i * 40 });
for (const [i, w] of ['Main Store', 'Finished Goods', 'Raw Material', 'Spares Store', 'Quarantine'].entries()) await upsert('Warehouse', `${T}-WH-${nn(i + 1)}`, { warehouse_name: `${T} ${w}`, warehouse_type: 'Stock', company: 'AOPL' });

// ---- transactions (SAP-shaped portal drafts linked by portalSourceId) ----
const iso = (d) => new Date(Date.UTC(2026, 11, 24 - d)).toISOString().slice(0, 10);
const save = async (area, kind, key, doc) => {
  const body = { kind, requestKey: `${T}-${key}`, document: { remarks: `${T} ${key}`, docCurrency: 'INR', ...doc } };
  const r = await call('POST', '/portal-documents/' + area, body);
  if (r.s === 409) {   // identical re-run is idempotent (200); a changed payload means the demo data was edited: find it again by its key
    const list = await call('GET', '/portal-documents/' + area); const hit = list.j.find((d) => JSON.parse(d.payload).remarks === `${T} ${key}` && d.kind === kind);
    if (!hit) throw new Error(`${key}: conflict and not found`); report.docs[key] = hit.id; return hit.id;
  }
  if (r.s >= 300) throw new Error(`${key}: HTTP ${r.s} ${JSON.stringify(r.j).slice(0, 200)}`);
  const id = r.j.docEntry ?? r.j.data?.docEntry; report.docs[key] = id; return id;
};
const line = (item, qty, price, wh = `${T}-WH-01`) => ({ itemCode: `${T}-ITEM-${nn(item)}`, quantity: qty, unitPrice: price, warehouseCode: wh });
const cust = (i) => ({ cardCode: `${T}-CUST-${nn(i)}`, cardName: `${T} ${custNames[i - 1]}` });
const supp = (i) => ({ cardCode: `${T}-SUPP-${nn(i)}`, cardName: `${T} ${supNames[i - 1]}` });
const from = (id, kind) => ({ portalSourceId: id, portalSourceKind: kind });

// Sales: 10 quotations -> 8 orders
const Q = []; for (let i = 1; i <= 10; i++) Q[i] = await save('sales', 'quotations', `QTN-${nn(i)}`, { ...cust(i), docDate: iso(60 - i), dueDate: iso(45 - i), lines: [line(i, 10, 120 + i * 10), line(i + 10, 5, 300)] });
const SO = []; for (let i = 1; i <= 8; i++) SO[i] = await save('sales', 'orders', `SO-${nn(i)}`, { ...cust(i), ...from(Q[i], 'quotations'), docDate: iso(50 - i), dueDate: iso(30 - i), lines: [line(i, 10, 120 + i * 10), line(i + 10, 5, 300)] });
// 5 deliveries: SO1 full, SO2 PARTIAL (3 of 10), SO3 full, SO4 full, SO5 full
const DN = [];
DN[1] = await save('sales', 'deliveries', 'DN-01', { ...cust(1), ...from(SO[1], 'orders'), docDate: iso(40), lines: [line(1, 10, 130), line(11, 5, 300)] });
DN[2] = await save('sales', 'deliveries', 'DN-02', { ...cust(2), ...from(SO[2], 'orders'), docDate: iso(38), lines: [line(2, 3, 140)] });
DN[3] = await save('sales', 'deliveries', 'DN-03', { ...cust(3), ...from(SO[3], 'orders'), docDate: iso(36), lines: [line(3, 10, 150), line(13, 5, 300)] });
DN[4] = await save('sales', 'deliveries', 'DN-04', { ...cust(4), ...from(SO[4], 'orders'), docDate: iso(34), lines: [line(4, 10, 160), line(14, 5, 300)] });
DN[5] = await save('sales', 'deliveries', 'DN-05', { ...cust(5), ...from(SO[5], 'orders'), docDate: iso(32), lines: [line(5, 10, 170), line(15, 5, 300)] });
// 5 invoices: INV1 complete cycle, INV2 PARTIAL (40% of SO3), INV3 outstanding, INV4 partly paid, INV5 direct from SO6
const INV = [];
INV[1] = await save('sales', 'invoices', 'INV-01', { ...cust(1), ...from(DN[1], 'deliveries'), docDate: iso(30), dueDate: iso(0), lines: [line(1, 10, 130), line(11, 5, 300)] });
INV[2] = await save('sales', 'invoices', 'INV-02', { ...cust(3), ...from(SO[3], 'orders'), docDate: iso(28), dueDate: iso(-2), lines: [line(3, 4, 150), line(13, 2, 300)] });
INV[3] = await save('sales', 'invoices', 'INV-03', { ...cust(4), ...from(DN[4], 'deliveries'), docDate: iso(26), dueDate: iso(5), lines: [line(4, 10, 160), line(14, 5, 300)] });
INV[4] = await save('sales', 'invoices', 'INV-04', { ...cust(5), ...from(DN[5], 'deliveries'), docDate: iso(24), dueDate: iso(3), lines: [line(5, 10, 170), line(15, 5, 300)] });
INV[5] = await save('sales', 'invoices', 'INV-05', { ...cust(6), ...from(SO[6], 'orders'), docDate: iso(22), dueDate: iso(-8), lines: [line(6, 10, 180), line(16, 5, 300)] });
const CN1 = await save('sales', 'credit-memos', 'CN-01', { ...cust(1), ...from(INV[1], 'invoices'), docDate: iso(20), lines: [line(1, 2, 130)] });

// Purchase: 5 requests, 5 supplier quotations (PR1 has two competing quotes), 5 orders, 5 receipts, 5 invoices, 1 return
const PR = []; for (let i = 1; i <= 5; i++) PR[i] = await save('purchase', 'requests', `PR-${nn(i)}`, { requester: 'TEST-AITS planner', docDate: iso(70 - i), dueDate: iso(55 - i), lines: [line(15 + i, 100, undefined, `${T}-WH-03`), line(20 + i, 40, undefined, `${T}-WH-03`)].map((l) => ({ itemCode: l.itemCode, quantity: l.quantity, warehouseCode: l.warehouseCode })) });
const SQ = [];
SQ[1] = await save('purchase', 'quotations', 'SQ-01', { ...supp(1), ...from(PR[1], 'requests'), docDate: iso(60), lines: [line(16, 100, 48), line(21, 40, 95)] });
SQ[2] = await save('purchase', 'quotations', 'SQ-02', { ...supp(2), ...from(PR[1], 'requests'), docDate: iso(60), lines: [line(16, 100, 52), line(21, 40, 90)] });
SQ[3] = await save('purchase', 'quotations', 'SQ-03', { ...supp(3), ...from(PR[2], 'requests'), docDate: iso(58), lines: [line(17, 100, 60), line(22, 40, 110)] });
SQ[4] = await save('purchase', 'quotations', 'SQ-04', { ...supp(4), ...from(PR[3], 'requests'), docDate: iso(56), lines: [line(18, 100, 55), line(23, 40, 100)] });
SQ[5] = await save('purchase', 'quotations', 'SQ-05', { ...supp(5), ...from(PR[4], 'requests'), docDate: iso(54), lines: [line(19, 100, 58), line(24, 40, 105)] });
const PO = [];
PO[1] = await save('purchase', 'orders', 'PO-01', { ...supp(1), ...from(SQ[1], 'quotations'), docDate: iso(50), dueDate: iso(40), lines: [line(16, 100, 48), line(21, 40, 95)] });
PO[2] = await save('purchase', 'orders', 'PO-02', { ...supp(3), ...from(SQ[3], 'quotations'), docDate: iso(48), dueDate: iso(38), lines: [line(17, 100, 60), line(22, 40, 110)] });
PO[3] = await save('purchase', 'orders', 'PO-03', { ...supp(4), ...from(SQ[4], 'quotations'), docDate: iso(46), dueDate: iso(36), lines: [line(18, 100, 55), line(23, 40, 100)] });
PO[4] = await save('purchase', 'orders', 'PO-04', { ...supp(5), ...from(SQ[5], 'quotations'), docDate: iso(44), dueDate: iso(34), lines: [line(19, 100, 58), line(24, 40, 105)] });
PO[5] = await save('purchase', 'orders', 'PO-05', { ...supp(6), ...from(PR[5], 'requests'), docDate: iso(20), dueDate: iso(-5), lines: [line(20, 100, 62), line(25, 40, 99)] });   // nothing received yet: pending receipt
const GR = [];
GR[1] = await save('purchase', 'grpo', 'GRN-01', { ...supp(1), ...from(PO[1], 'orders'), docDate: iso(38), lines: [line(16, 100, 48), line(21, 40, 95)] });
GR[2] = await save('purchase', 'grpo', 'GRN-02', { ...supp(3), ...from(PO[2], 'orders'), docDate: iso(36), lines: [line(17, 100, 60), line(22, 40, 110)] });
GR[3] = await save('purchase', 'grpo', 'GRN-03', { ...supp(4), ...from(PO[3], 'orders'), docDate: iso(34), lines: [line(18, 60, 55), line(23, 40, 100)] });   // partial
GR[4] = await save('purchase', 'grpo', 'GRN-04', { ...supp(5), ...from(PO[4], 'orders'), docDate: iso(32), lines: [line(19, 100, 58), line(24, 40, 105)] });
GR[5] = await save('purchase', 'grpo', 'GRN-05', { ...supp(4), ...from(PO[3], 'orders'), docDate: iso(30), lines: [line(18, 40, 55)] });   // balance of PO-03
const PI = [];
PI[1] = await save('purchase', 'invoices', 'PINV-01', { ...supp(1), ...from(GR[1], 'grpo'), docDate: iso(28), dueDate: iso(-2), lines: [line(16, 100, 48), line(21, 40, 95)] });
PI[2] = await save('purchase', 'invoices', 'PINV-02', { ...supp(3), ...from(GR[2], 'grpo'), docDate: iso(26), dueDate: iso(4), lines: [line(17, 100, 60), line(22, 40, 110)] });
PI[3] = await save('purchase', 'invoices', 'PINV-03', { ...supp(4), ...from(GR[3], 'grpo'), docDate: iso(24), dueDate: iso(6), lines: [line(18, 60, 55), line(23, 40, 100)] });
PI[4] = await save('purchase', 'invoices', 'PINV-04', { ...supp(5), ...from(GR[4], 'grpo'), docDate: iso(22), dueDate: iso(8), lines: [line(19, 100, 58), line(24, 40, 105)] });
PI[5] = await save('purchase', 'invoices', 'PINV-05', { ...supp(4), ...from(GR[5], 'grpo'), docDate: iso(20), dueDate: iso(10), lines: [line(18, 40, 55)] });
const DNOTE = await save('purchase', 'credit-memos', 'DEBIT-01', { ...supp(1), ...from(PI[1], 'invoices'), docDate: iso(15), lines: [line(16, 5, 48)] });   // purchase return

// ---- payments (portal-only Payment Entry drafts referencing the invoice drafts) ----
const total = (ls) => ls.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
const pay = async (id, type, party, partyType, amount, ref, date, label) => {
  await call('POST', '/erp/local', { kind: 'erp:Payment Entry', portalId: `${T}-${id}`, doctype: 'Payment Entry', revision: 1,
    fields: { payment_type: type, party_type: partyType, party_name: party, posting_date: iso(date), paid_amount: amount, received_amount: amount, remarks: `${T} ${label}`, references: [{ reference_doctype: partyType === 'Customer' ? 'Sales Invoice' : 'Purchase Invoice', reference_name: `DRAFT-${ref}`, allocated_amount: amount }] } });
  report.payments.push(`${T}-${id}: ${label} ${amount}`);
};
const inv1 = total([line(1, 10, 130), line(11, 5, 300)]), inv4 = total([line(5, 10, 170), line(15, 5, 300)]), inv5 = total([line(6, 10, 180), line(16, 5, 300)]);
await pay('PAY-01', 'Receive', cust(1).cardName, 'Customer', inv1, INV[1], 12, 'full payment of INV-01 (completed cycle)');
await pay('PAY-02', 'Receive', cust(5).cardName, 'Customer', Math.round(inv4 * 0.5), INV[4], 10, 'partial payment (50%) of INV-04');
await pay('PAY-03', 'Receive', cust(6).cardName, 'Customer', inv5, INV[5], 8, 'full payment of INV-05');
await pay('PAY-04', 'Pay', supp(1).cardName, 'Supplier', total([line(16, 100, 48), line(21, 40, 95)]), PI[1], 14, 'full payment of PINV-01 (completed purchase cycle)');
await pay('PAY-05', 'Pay', supp(3).cardName, 'Supplier', Math.round(total([line(17, 100, 60), line(22, 40, 110)]) * 0.5), PI[2], 6, 'partial payment of PINV-02');
writeFileSync('C:/AITSPORTAL/docs/erp-screens/demo-data-report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 1));
