import { readFileSync, writeFileSync } from 'node:fs';
const API = 'http://127.0.0.1:5131/api';
const pw = readFileSync(process.env.ERP_TEST_PW_FILE, 'utf8').trim();
const login = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyDb: 'AOPL', username: 'erp.test', password: pw }) })).json();
const H = { Authorization: 'Bearer ' + login.data.token, 'Content-Type': 'application/json' };
const mods = { Inventory: ['Item', 'Item Group', 'Warehouse', 'Brand', 'UOM', 'Stock Entry', 'Stock Reconciliation', 'Batch', 'Serial No', 'Quality Inspection', 'Landed Cost Voucher'],
  Accounting: ['Payment Entry', 'Journal Entry', 'Account', 'Cost Center', 'Fiscal Year', 'Mode of Payment', 'Bank Account', 'Budget'],
  Manufacturing: ['BOM', 'Work Order', 'Job Card', 'Production Plan', 'Workstation', 'Operation', 'Routing'],
  FixedAssets: ['Asset', 'Asset Category', 'Asset Movement', 'Asset Maintenance', 'Asset Repair', 'Asset Value Adjustment', 'Location'],
  Sales: ['Customer', 'Payment Request', 'Price List', 'Item Price', 'Sales Person', 'Territory', 'Customer Group', 'Blanket Order'], Purchasing: ['Supplier', 'Supplier Group', 'Subcontracting Order'], CRM: ['Lead', 'Opportunity', 'Prospect', 'Campaign'] };
const out = []; const log = (l) => { out.push(l); console.log(l); };
for (const [m, list] of Object.entries(mods)) for (const t of list) {
  const me = await fetch(`${API}/erp/meta/${encodeURIComponent(t)}`, { headers: H }); const mj = await me.json();
  const li = await fetch(`${API}/erp/docs/${encodeURIComponent(t)}/list`, { method: 'POST', headers: H, body: JSON.stringify({ columns: ['name'], start: 0, size: 2 }) }); const lj = await li.json();
  log(`${m.padEnd(13)} ${t.padEnd(26)} meta=${me.status}${me.ok ? ` fields=${mj.data.fields.length} custom=${mj.data.fields.filter(f => f.custom).length}` : ' ' + (mj.message ?? '').slice(0, 90)}  list=${li.status}${li.ok ? ` rows>=${lj.data.rows.length}` : ' ' + (lj.message ?? '').slice(0, 90)}`);
}
writeFileSync('C:/AITSPORTAL/docs/erp-screens/erpnext-modules-readonly-verification.txt', out.join('\n'));
