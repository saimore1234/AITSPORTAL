import { open, OUT, BASE } from './lib.mjs';
const types = ['Item', 'Warehouse', 'Stock Entry', 'Journal Entry', 'Payment Entry', 'Work Order', 'BOM', 'Job Card', 'Asset', 'Customer', 'Supplier', 'Lead', 'Opportunity'];
const { browser, page, issues } = await open({ width: 1366, height: 768 });
const bad = [];
for (const t of types) {
  issues.length = 0;
  await page.goto(BASE + '/erp/docs/' + encodeURIComponent(t)); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(1200);
  const rows = await page.locator('table.ed-list tbody tr').count();
  const link = page.locator('table.ed-list tbody tr a').first();
  let opened = '-'; let fields = 0; let tabs = 0;
  if (rows) { await link.click(); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(1500); opened = decodeURIComponent(page.url().split('/').slice(5).join('/')); fields = await page.locator('.ed-field').count(); tabs = await page.getByRole('tab').count();
    await page.screenshot({ path: `${OUT}/mod-${t.replace(/ /g, '-')}.png` }); }
  const r = { t, listRows: rows, opened, fields, tabs, issues: [...new Set(issues)] }; console.log(JSON.stringify(r)); if (issues.length || (rows && !fields)) bad.push(r);
}
console.log('problems:', bad.length); await browser.close();
