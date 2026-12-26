import { open, OUT, BASE } from '../erp/lib.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync(OUT + '/b135', { recursive: true });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
writeFileSync(OUT + '/b135/qc-test.png', png);
const ok = (n, c, x = '') => console.log((c ? 'PASS ' : 'FAIL ') + n + ' ' + x);
for (const [w, h, tag] of [[1366, 768, 'desktop'], [390, 844, 'mobile']]) {
  const { browser, page, issues } = await open({ width: w, height: h });
  await page.goto(BASE + '/ppc/work-orders/2?tab=Batch+135'); await page.waitForTimeout(3000);
  ok(tag + ' WO page shows Batch 135', await page.getByText('Batch 135').first().isVisible());
  await page.screenshot({ path: `${OUT}/b135/${tag}-wo.png`, fullPage: true });
  await page.goto(BASE + '/ppc/job-cards/6?tab=Batch+135'); await page.waitForTimeout(3000);
if(process.env.PROBE){await page.locator('select').first().selectOption('QC');await page.waitForTimeout(500);console.log(await page.evaluate(()=>[...document.querySelectorAll('form input,form select,form textarea')].map(e=>e.tagName+':'+(e.name||'')+':'+(e.required?'REQ':'')+':'+(e.tagName==='SELECT'?[...e.options].map(o=>o.text).join('/'):'')).join('\n')))}
  ok(tag + ' JC form present', (await page.locator('form').count()) >= 1);
  if (tag === 'desktop') {
    const at = new Date(Date.now() - 3600e3).toISOString().slice(0, 16);
    await page.locator('select').filter({ hasText: 'Interval' }).first().selectOption('QC');
    await page.locator('input[name=at]').fill(at); await page.locator('input[name=lot]').fill('135'); await page.locator('input[name=ref]').fill('UI-TEST QC');
    await page.locator('input[name="reading:sample"]').fill('UI-S1'); await page.locator('input[name="reading:result"]').fill('98.5');
    await page.locator('input[name=file]').setInputFiles(OUT + '/b135/qc-test.png');
    await page.getByRole('button', { name: /Record qc/i }).click(); await page.waitForTimeout(1500);
    ok('QC saved and listed', await page.getByText('UI-S1').first().isVisible());
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }).catch(() => null), page.getByRole('button', { name: /Download QC evidence/ }).first().click()]);
    ok('evidence download', !!d, d?.suggestedFilename());
  }
  await page.screenshot({ path: `${OUT}/b135/${tag}-jc.png`, fullPage: true });
  const sw = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1); ok(tag + ' no horizontal overflow', sw);
  console.log(tag, 'issues', [...new Set(issues)]);
  await browser.close();
}
