import { open, BASE } from '../erp/lib.mjs';
const { browser, page } = await open({ width: 1366, height: 768 });
for (const id of [36, 39]) {
  await page.goto(`${BASE}/sales/quotations/new?crmOpp=${id}`); await page.waitForTimeout(3000);
  const vals = (await page.locator("body").innerText()).match(/DEMO-C00\d[^\n]*|CRM opportunity[^\n]*/g);
  console.log(id, JSON.stringify(vals));
}
await browser.close();
