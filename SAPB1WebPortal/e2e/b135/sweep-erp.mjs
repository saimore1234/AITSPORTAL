import { open, OUT, BASE } from '../erp/lib.mjs';
const pages = [
 ['Customers list', '/business-partners/customers'], ['Customer detail (C00478)', '/business-partners/customers/C00478'],
 ['Suppliers list', '/business-partners/suppliers'], ['Supplier detail (V00064)', '/business-partners/suppliers/V00064'],
 ['Quotations (portal-first)', '/sales/quotations'], ['Sales orders', '/sales/orders'], ['Sales invoices', '/sales/invoices'],
 ['Draft SO-01 (#116)', '/sales/draft/116'], ['Purchase orders', '/purchase/orders'], ['Draft PO-01 (#145)', '/purchase/draft/145'],
 ['Goods receipts', '/purchase/grpo'], ['Purchase invoices', '/purchase/invoices'], ['Draft GRN-01 (#150)', '/purchase/draft/150'], ['Draft PINV-01 (#155)', '/purchase/draft/155'],
 ['Inventory stock', '/inventory/stock'], ['Inventory items', '/inventory/items'], ['ERP Stock Reconciliation list', '/erp/docs/Stock%20Reconciliation'],
 ['Journal entries', '/finance/journal-entries'], ['Chart of accounts', '/finance/chart-of-accounts'], ['Trial balance', '/finance/trial-balance'], ['Receivables', '/finance/receivables'],
 ['CRM leads', '/adv-crm/leads'], ['CRM opportunities', '/adv-crm/opportunities'], ['CRM quotations', '/adv-crm/quotations'],
];
for (const [w, h, tag] of [[1366, 768, 'desktop'], [390, 844, 'mobile']]) {
  const { browser, page, issues } = await open({ width: w, height: h });
  for (const [name, path] of pages) {
    issues.length = 0;
    const resp = await page.goto(BASE + path).catch(() => null); await page.waitForTimeout(2200);
    const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    const err = /not found|something went wrong|error|failed|unavailable/i.exec(body.slice(0, 4000));
    const over = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    const rows = await page.locator('table tbody tr').count();
    console.log(`${tag.padEnd(7)} ${name.padEnd(30)} rows=${String(rows).padEnd(3)} overflow=${over ? 'no' : 'YES'} ${err ? 'TEXT:' + err[0] : ''} ${issues.length ? 'ISSUES:' + [...new Set(issues)].slice(0, 2).join(' | ').slice(0, 160) : ''}`);
    if (tag === 'desktop') await page.screenshot({ path: `${OUT}/sweep-${path.replace(/\W+/g, '_')}.png`, fullPage: false });
  }
  await browser.close();
}
