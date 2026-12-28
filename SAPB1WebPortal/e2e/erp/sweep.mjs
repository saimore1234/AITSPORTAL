import { open, OUT, BASE } from './lib.mjs';
const routes = [
  ['list-sales-order', '/erp/docs/Sales%20Order'], ['new-sales-order', '/erp/docs/Sales%20Order/new'],
  ['list-quotation', '/erp/docs/Quotation'], ['list-customer', '/erp/docs/Customer'], ['list-po', '/erp/docs/Purchase%20Order'],
  ['draft-60', '/erp/draft/60'], ['admin-erp', '/administration/erpnext'], ['sales-home', '/sales'], ['sales-orders-old', '/sales/orders'],
];
const { browser, page, issues } = await open();
for (const [n, p] of routes) {
  issues.length = 0;
  await page.goto(BASE + p); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/${n}.png`, fullPage: false });
  const text = (await page.locator('main, body').first().innerText()).replace(/\s+/g, ' ').slice(0, 260);
  console.log(`\n== ${n} ${page.url().replace(BASE, '')}\n${text}\nISSUES: ${JSON.stringify(issues)}`);
}
await browser.close();
