import { open, OUT, BASE } from './lib.mjs';
const so = encodeURIComponent('TTC/SD/1716/25-26'), si = encodeURIComponent('T/CN/0382/26-27'), dn = 'DN-26-00023';
const routes = [
  ['u-sales-orders', '/sales/orders'], ['u-sales-orders-erp', '/sales/orders?source=erpnext'], ['u-sales-orders-sap', '/sales/orders?source=sap'], ['u-sales-orders-portal', '/sales/orders?source=portal'],
  ['u-sales-invoices', '/sales/invoices'], ['u-sales-credit', '/sales/credit-memos'], ['u-sales-pay', '/sales/payments'],
  ['u-purch-requests', '/purchase/requests'], ['u-purch-orders', '/purchase/orders'], ['u-purch-pay', '/purchase/payments'],
  ['doc-so', `/erp/docs/Sales%20Order/${so}`], ['doc-si', `/erp/docs/Sales%20Invoice/${si}`], ['doc-dn', `/erp/docs/Delivery%20Note/${dn}`],
  ['doc-si-connections', `/erp/docs/Sales%20Invoice/${si}`, async p => { await p.getByRole('tab', { name: /Connections/ }).click(); await p.waitForTimeout(2500); }],
  ['new-payment', '/erp/docs/Payment%20Entry/new?type=Receive'], ['list-rfq', '/erp/docs/Request%20for%20Quotation'], ['purch-req-new', '/purchase/requests/new'], ['sales-order-new', '/sales/orders/new'],
];
const { browser, page, issues } = await open();
for (const [n, p, act] of routes) {
  issues.length = 0;
  await page.goto(BASE + p); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(1500);
  if (act) await act(page).catch(e => issues.push('ACT ' + e.message.slice(0, 100)));
  await page.screenshot({ path: `${OUT}/${n}.png` });
  const text = (await page.locator('main').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
  console.log(`== ${n}: ${text}\n   ISSUES: ${JSON.stringify([...new Set(issues)])}`);
}
await browser.close();
