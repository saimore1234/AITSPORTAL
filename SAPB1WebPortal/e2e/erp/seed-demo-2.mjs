// Phase-3 TEST-AITS demo data (Inventory, Manufacturing, Fixed Assets, Accounting) for the isolated demo database.
// Portal-only: every document is a local ERPNext-shaped record. Nothing is sent to ERPNext or SAP. Idempotent (upsert by portalId).
import { readFileSync, writeFileSync } from 'node:fs';
const API = process.env.API ?? 'http://127.0.0.1:5131/api';
const pw = readFileSync(process.env.ERP_TEST_PW_FILE, 'utf8').trim();
const login = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyDb: 'AOPL', username: 'erp.test', password: pw }) })).json();
const H = { Authorization: 'Bearer ' + login.data.token, 'Content-Type': 'application/json' };
const call = async (m, p, b) => { const r = await fetch(API + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const nn = (i) => String(i).padStart(2, '0'); const T = 'TEST-AITS';
const base = JSON.parse(readFileSync('C:/AITSPORTAL/docs/erp-screens/demo-data-report.json', 'utf8'));
const D = base.docs; const report = { counts: {}, ids: {} };
const iso = (d) => new Date(Date.UTC(2026, 11, 24 - d)).toISOString().slice(0, 10);
const up = async (doctype, id, fields) => {
  const r = await call('POST', '/erp/local', { kind: 'erp:' + doctype, portalId: id, doctype, fields, revision: 1 });
  if (r.s >= 300) throw new Error(`${doctype} ${id}: HTTP ${r.s} ${JSON.stringify(r.j).slice(0, 240)}`);
  report.counts[doctype] = (report.counts[doctype] ?? 0) + 1; (report.ids[doctype] ??= []).push(id);
};
const item = (i) => `${T}-ITEM-${nn(i)}`; const spare = (i) => `${T}-SPARE-${nn(i)}`; const wh = (i) => `${T}-WH-${nn(i)}`;

// ---------- Inventory: items 31..50 (the first phase created 1..30 and 10 spare parts) ----------
for (let i = 31; i <= 50; i++) await up('Item', item(i), { item_code: item(i), item_name: `${T} Material ${nn(i)}`, item_group: i % 2 ? 'Raw Material' : 'Consumable', stock_uom: i % 3 ? 'Nos' : 'Kg', is_stock_item: 1, standard_rate: 40 + i * 6, reorder_level: 20 });
for (const [g, p] of [['Finished Goods', 'All Item Groups'], ['Raw Material', 'All Item Groups'], ['Spare Parts', 'All Item Groups'], ['Consumable', 'All Item Groups']]) await up('Item Group', `${T}-IG-${g.replace(/ /g, '')}`, { item_group_name: `${T} ${g}`, parent_item_group: p });
for (const u of ['Nos', 'Kg', 'Litre', 'Box']) await up('UOM', `${T}-UOM-${u}`, { uom_name: `${T} ${u}` });
await up('Price List', `${T}-PL-STD`, { price_list_name: `${T} Standard Selling`, currency: 'INR', selling: 1 });
for (let i = 1; i <= 10; i++) await up('Item Price', `${T}-IP-${nn(i)}`, { item_code: item(i), price_list: `${T}-PL-STD`, price_list_rate: 100 + i * 15, currency: 'INR' });
// 10 stock movements: 4 receipts, 2 issues, 4 transfers
const se = (id, type, from, to, lines, d, extra = {}) => up('Stock Entry', `${T}-SE-${id}`, { stock_entry_type: type, purpose: type, posting_date: iso(d), from_warehouse: from, to_warehouse: to, remarks: `${T} ${type}`,
  items: lines.map(([code, qty, rate]) => ({ item_code: code, qty, basic_rate: rate, s_warehouse: from, t_warehouse: to })), ...extra });
for (let i = 1; i <= 4; i++) await se(nn(i), 'Material Receipt', '', wh(i % 3 + 1), [[item(30 + i), 200, 60], [item(34 + i), 100, 90]], 60 - i);
for (let i = 5; i <= 6; i++) await se(nn(i), 'Material Issue', wh(3), '', [[item(30 + i), 40, 60]], 40 - i);
for (let i = 7; i <= 10; i++) await se(nn(i), 'Material Transfer', wh(3), wh(1), [[item(30 + i - 4), 50, 60], [spare(i - 6), 5, 250]], 30 - i);
await up('Stock Reconciliation', `${T}-SR-01`, { posting_date: iso(5), purpose: 'Stock Reconciliation', items: [{ item_code: item(31), warehouse: wh(1), qty: 180, valuation_rate: 60 }] });
await up('Quality Inspection', `${T}-QI-01`, { inspection_type: 'Incoming', reference_type: 'Stock Entry', reference_name: `${T}-SE-01`, item_code: item(31), sample_size: 5, status: 'Accepted', inspected_by: 'erp.test' });
await up('Batch', `${T}-BATCH-01`, { batch_id: `${T}-BATCH-01`, item: item(31), manufacturing_date: iso(60) });

// ---------- Manufacturing ----------
for (const [i, o] of ['Mixing', 'Grinding', 'Filling'].entries()) await up('Operation', `${T}-OP-${nn(i + 1)}`, { name: `${T} ${o}`, workstation: `${T}-WS-${nn(i + 1)}` });
for (const [i, w] of ['Mixer 1', 'Bead Mill', 'Filling Line'].entries()) await up('Workstation', `${T}-WS-${nn(i + 1)}`, { workstation_name: `${T} ${w}`, hour_rate: 300 + i * 150 });
await up('Routing', `${T}-ROUTE-01`, { routing_name: `${T} Paint Routing`, operations: [1, 2, 3].map((n) => ({ operation: `${T}-OP-${nn(n)}`, workstation: `${T}-WS-${nn(n)}`, time_in_mins: 30 * n, sequence_id: n })) });
// 5 BOMs, BOM-03 contains BOM-05 as a sub-assembly (multi-level)
for (let i = 1; i <= 5; i++) await up('BOM', `${T}-BOM-${nn(i)}`, { item: item(i), quantity: 100, uom: 'Nos', is_active: 1, is_default: 1, with_operations: 1, routing: `${T}-ROUTE-01`, company: 'AOPL',
  items: [{ item_code: item(30 + i), qty: 40, rate: 60 }, { item_code: item(35 + i), qty: 25, rate: 90 }, ...(i === 3 ? [{ item_code: item(5), qty: 10, rate: 170, bom_no: `${T}-BOM-05` }] : [])],
  operations: [1, 2, 3].map((n) => ({ operation: `${T}-OP-${nn(n)}`, workstation: `${T}-WS-${nn(n)}`, time_in_mins: 30 * n })) });
// 5 production plans, each from a sales-order draft, then work orders (10) and job cards (15)
const sos = [D['SO-01'], D['SO-02'], D['SO-03'], D['SO-04'], D['SO-05']];
for (let i = 1; i <= 5; i++) await up('Production Plan', `${T}-PP-${nn(i)}`, { posting_date: iso(45 - i), company: 'AOPL', status: i <= 3 ? 'In Process' : 'Not Started', sales_orders: [{ sales_order: `DRAFT-${sos[i - 1]}` }], po_items: [{ item_code: item(i), bom_no: `${T}-BOM-${nn(i)}`, planned_qty: 100 * i }] });
const wos = [];
for (let i = 1; i <= 10; i++) {
  const b = ((i - 1) % 5) + 1; const qty = 100; const done = i <= 4 ? qty : i <= 7 ? 60 : 0; const status = done === qty ? 'Completed' : done > 0 ? 'In Process' : 'Not Started';
  wos.push(`${T}-WO-${nn(i)}`);
  await up('Work Order', `${T}-WO-${nn(i)}`, { production_item: item(b), bom_no: `${T}-BOM-${nn(b)}`, qty, produced_qty: done, status, planned_start_date: iso(40 - i), expected_delivery_date: iso(20 - i), production_plan: `${T}-PP-${nn(b)}`, sales_order: `DRAFT-${sos[b - 1]}`, fg_warehouse: wh(2), wip_warehouse: wh(3), company: 'AOPL', planned_operating_cost: 4500, actual_operating_cost: 4500 + (i % 3 - 1) * 400, process_loss_qty: i === 2 ? 3 : 0 });
}
for (let c = 1; c <= 15; c++) { const w = ((c - 1) % 10) + 1; const op = ((c - 1) % 3) + 1;
  await up('Job Card', `${T}-JC-${nn(c)}`, { work_order: `${T}-WO-${nn(w)}`, operation: `${T}-OP-${nn(op)}`, workstation: `${T}-WS-${nn(op)}`, for_quantity: 100, total_completed_qty: w <= 4 ? 100 : w <= 7 ? 60 : 0, status: w <= 4 ? 'Completed' : w <= 7 ? 'Work In Progress' : 'Open', time_required: 30 * op }); }
// material consumption and finished goods for work orders 1..4 (stock entries linked to the work order)
for (let i = 1; i <= 4; i++) {
  await up('Stock Entry', `${T}-SE-MC-${nn(i)}`, { stock_entry_type: 'Material Consumption for Manufacture', work_order: `${T}-WO-${nn(i)}`, posting_date: iso(30 - i), from_warehouse: wh(3), items: [{ item_code: item(30 + i), qty: 40, basic_rate: 60, s_warehouse: wh(3) }] });
  await up('Stock Entry', `${T}-SE-FG-${nn(i)}`, { stock_entry_type: 'Manufacture', work_order: `${T}-WO-${nn(i)}`, posting_date: iso(25 - i), to_warehouse: wh(2), fg_completed_qty: 100, items: [{ item_code: item(i), qty: 100, basic_rate: 190, t_warehouse: wh(2), is_finished_item: 1 }] });
}

// ---------- Fixed assets ----------
for (const [i, c] of ['Plant and Machinery', 'Furniture', 'Computers'].entries()) await up('Asset Category', `${T}-AC-${nn(i + 1)}`, { asset_category_name: `${T} ${c}`, depreciation_method: 'Straight Line', total_number_of_depreciations: [60, 36, 24][i], frequency_of_depreciation: 12 });
for (const [i, l] of ['Plant 1', 'Head Office'].entries()) await up('Location', `${T}-LOC-${nn(i + 1)}`, { location_name: `${T} ${l}` });
const assetNames = ['Bead Mill', 'Mixer Tank', 'Filling Machine', 'Forklift', 'Office Desk Set', 'Conference Table', 'Laptop A', 'Laptop B', 'Server', 'Lab Balance'];
for (let i = 1; i <= 10; i++) {
  const cat = i <= 4 ? 1 : i <= 6 ? 2 : 3; const gross = [900000, 450000, 650000, 700000, 60000, 80000, 85000, 85000, 240000, 55000][i - 1]; const n = [60, 60, 60, 60, 36, 36, 24, 24, 24, 36][i - 1];
  const start = 11 - Math.min(i, 8); const per = Math.round(gross * 0.9 / n);
  const schedules = Array.from({ length: Math.min(n, 12) }, (_, k) => ({ schedule_date: iso(365 - k * 30 - i), depreciation_amount: Math.round(per / 12), accumulated_depreciation_amount: Math.round(per / 12) * (k + 1), journal_entry: k < start ? `${T}-JE-DEP-${nn(i)}` : '' }));
  await up('Asset', `${T}-ASSET-${nn(i)}`, { asset_name: `${T} ${assetNames[i - 1]}`, item_code: item(10 + i), asset_category: `${T}-AC-${nn(cat)}`, location: `${T}-LOC-${i <= 4 ? '01' : '02'}`, purchase_date: iso(400 - i * 5), available_for_use_date: iso(390 - i * 5), gross_purchase_amount: gross, calculate_depreciation: 1, company: 'AOPL',
    status: i === 10 ? 'Scrapped' : 'Submitted', value_after_depreciation: gross - schedules.slice(0, start).reduce((s, r) => s + r.depreciation_amount, 0), schedules,
    finance_books: [{ depreciation_method: 'Straight Line', total_number_of_depreciations: n, frequency_of_depreciation: 12, expected_value_after_useful_life: Math.round(gross * 0.1) }] });
}
await up('Asset Movement', `${T}-AM-01`, { purpose: 'Transfer', transaction_date: iso(60), assets: [{ asset: `${T}-ASSET-04`, source_location: `${T}-LOC-01`, target_location: `${T}-LOC-02` }] });
await up('Asset Movement', `${T}-AM-02`, { purpose: 'Issue', transaction_date: iso(50), assets: [{ asset: `${T}-ASSET-07`, to_employee: 'EMP-DEMO-1' }] });
await up('Asset Maintenance', `${T}-AMT-01`, { asset_name: `${T}-ASSET-01`, maintenance_team: 'Plant maintenance', maintenance_tasks: [{ maintenance_task: 'Lubrication', periodicity: 'Monthly', next_due_date: iso(-10) }] });
await up('Asset Maintenance', `${T}-AMT-02`, { asset_name: `${T}-ASSET-03`, maintenance_team: 'Plant maintenance', maintenance_tasks: [{ maintenance_task: 'Filter change', periodicity: 'Quarterly', next_due_date: iso(-25) }] });
await up('Asset Repair', `${T}-AR-01`, { asset: `${T}-ASSET-02`, failure_date: iso(35), repair_status: 'Completed', repair_cost: 18500, description: 'Agitator seal replaced' });
await up('Asset Capitalization', `${T}-ACAP-01`, { target_asset: `${T}-ASSET-01`, posting_date: iso(380), stock_items: [{ item_code: item(41), stock_qty: 2, valuation_rate: 5000 }] });
await up('Asset Value Adjustment', `${T}-AVA-01`, { asset: `${T}-ASSET-04`, date: iso(15), current_asset_value: 600000, new_asset_value: 580000 });

// ---------- Accounting: balanced journals and payments with allocation ----------
const je = async (id, type, d, lines, remark) => {
  const dr = lines.reduce((s, l) => s + (l.debit_in_account_currency ?? 0), 0), cr = lines.reduce((s, l) => s + (l.credit_in_account_currency ?? 0), 0);
  if (dr !== cr) throw new Error(`${id} is not balanced`);
  await up('Journal Entry', `${T}-JE-${id}`, { voucher_type: type, posting_date: iso(d), company: 'AOPL', total_debit: dr, total_credit: cr, user_remark: `${T} ${remark}`, accounts: lines });
};
await je('01', 'Journal Entry', 80, [{ account: 'Rent - A', debit_in_account_currency: 45000 }, { account: 'Cash - A', credit_in_account_currency: 45000 }], 'Monthly rent');
await je('02', 'Journal Entry', 70, [{ account: 'Electricity Expenses - A', debit_in_account_currency: 28000 }, { account: 'HDFC Bank - A', credit_in_account_currency: 28000 }], 'Power bill');
await je('03', 'Bank Entry', 60, [{ account: 'HDFC Bank - A', debit_in_account_currency: 500000 }, { account: 'Capital Account - A', credit_in_account_currency: 500000 }], 'Capital introduced');
await je('04', 'Journal Entry', 50, [{ account: 'Salary - A', debit_in_account_currency: 120000 }, { account: 'Payroll Payable - A', credit_in_account_currency: 120000 }], 'Salary accrual');
await je('05', 'Journal Entry', 40, [{ account: 'Depreciation - A', debit_in_account_currency: 25000 }, { account: 'Accumulated Depreciation - A', credit_in_account_currency: 25000 }], 'Depreciation');
for (let i = 1; i <= 10; i++) await je(`DEP-${nn(i)}`, 'Depreciation Entry', 30, [{ account: 'Depreciation - A', debit_in_account_currency: 12000 + i * 100 }, { account: 'Accumulated Depreciation - A', credit_in_account_currency: 12000 + i * 100 }], `Depreciation of asset ${i}`);
// multi-invoice payment with an advance left over: INV-02 and INV-03 (partly) plus 10,000 unallocated
const pay = (id, fields) => up('Payment Entry', `${T}-${id}`, fields);
await pay('PAY-06', { payment_type: 'Receive', party_type: 'Customer', party_name: `${T} Deccan Coatings`, posting_date: iso(5), paid_amount: 25000, received_amount: 25000, remarks: `${T} multi-invoice receipt with unallocated advance`,
  references: [{ reference_doctype: 'Sales Invoice', reference_name: `DRAFT-${D['INV-02']}`, total_amount: 6000, outstanding_amount: 6000, allocated_amount: 6000 }, { reference_doctype: 'Sales Invoice', reference_name: `DRAFT-${D['INV-03']}`, total_amount: 3250, outstanding_amount: 3250, allocated_amount: 3250 }] });
await pay('PAY-07', { payment_type: 'Pay', party_type: 'Supplier', party_name: `${T} Bharat Solvents`, posting_date: iso(4), paid_amount: 8000, received_amount: 8000, remarks: `${T} advance payment to supplier (nothing allocated)`, references: [] });
writeFileSync('C:/AITSPORTAL/docs/erp-screens/demo-data-report-2.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.counts));
