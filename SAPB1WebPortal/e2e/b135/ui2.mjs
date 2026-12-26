import { open, OUT, BASE } from '../erp/lib.mjs';
const ok = (n, c, x = '') => console.log((c ? 'PASS ' : 'FAIL ') + n + ' ' + x);
for (const [w, h, tag] of [[1366, 768, 'desktop'], [1024, 768, 'tablet'], [390, 844, 'mobile'], [360, 740, 'small']]) {
  const { browser, page, issues } = await open({ width: w, height: h });
  await page.goto(BASE + '/ppc/work-orders/2?tab=Batch+135'); await page.waitForTimeout(3000);
  const root = page.getByTestId('b135-plant'); ok(tag + ' plant section', await root.isVisible());
  for (const s of ['Source scans','Templates & intervals','QC samples','Tanks','Mass balance','Sign-off','Deviations','Olfactory','Downtime','Handover','Release & cost','BMR','Reports']) {
    await root.getByRole('tab', { name: s }).click(); await page.waitForTimeout(1200);
    const over = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    const alerts = await root.getByRole('alert').allTextContents();
    ok(`${tag} ${s} no overflow/no error`, over && alerts.length === 0, alerts.join('|'));
    if (tag === 'desktop' || tag === 'mobile') await page.screenshot({ path: `${OUT}/b135/${tag}-${s.replace(/\W+/g,'_')}.png`, fullPage: true });
  }
  await root.getByRole('tab', { name: 'BMR' }).click(); await page.waitForTimeout(1000);
  ok(tag + ' BMR rendered', await page.getByTestId('bmr').isVisible());
  console.log(tag, 'issues', [...new Set(issues)]);
  await browser.close();
}
