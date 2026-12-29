import { open, BASE } from '../erp/lib.mjs';
for (const [w,h] of [[1366,768],[390,844]]) {
  const { browser, page } = await open({ width: w, height: h });
  await page.goto(`${BASE}/ppc/work-orders/30`); await page.waitForTimeout(3500);
  const li = await page.locator('[data-section=lifecycle] li').allInnerTexts();
  console.log(w, li.map(x=>x.replace(/\n/g,' ')).join(' || '));
  console.log('overflow', !(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)));
  if (w===1366) await page.screenshot({ path: 'C:/AITSPORTAL/docs/erp-screens/wo-lifecycle.png' });
  await browser.close();
}
