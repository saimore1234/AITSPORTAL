import { open, BASE, OUT } from './lib.mjs';
const { browser, page, issues } = await open({ width: 1366, height: 800 });
for (const [list, label] of [['/customers', 'customer'], ['/suppliers', 'supplier']]) {
  await page.goto(BASE + list); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/party-${label}-list.png` });
  const row = page.locator('table tbody tr, [role=row], a[href*="/' + label + 's/"]').first();
  console.log(label, 'rows', await page.locator('table tbody tr').count(), 'links', await page.locator('a[href*="s/"]').count());
  await row.click().catch((e) => console.log('click failed', e.message.slice(0, 80))); await page.waitForTimeout(3500);
  console.log(page.url().replace(BASE, ''));
  console.log((await page.getByLabel('ERPNext').first().innerText({ timeout: 3000 }).catch(() => 'NO CARD')).replace(/\s+/g, ' '));
  await page.screenshot({ path: `${OUT}/party-${label}.png` });
}
console.log(issues); await browser.close();
