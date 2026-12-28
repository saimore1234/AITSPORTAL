import { open, OUT, BASE } from '../erp/lib.mjs';
const { browser, page, issues } = await open({ width: 1366, height: 900 });
for (const [kind, list] of [['customer', '/business-partners/customers'], ['supplier', '/business-partners/suppliers']]) {
  await page.goto(BASE + list); await page.waitForTimeout(2500);
  const first = page.locator('table tbody tr').first(); console.log(kind, 'first row', (await first.innerText()).replace(/\s+/g,' ').slice(0,80));
  await first.click(); await page.waitForTimeout(3500);
  const t = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  console.log(kind, 'url', page.url().replace(BASE, ''), '| ERPNext card:', /ERPNext/.test(t), '| snippet:', (/ERPNext[^.]{0,200}/.exec(t) ?? [''])[0]);
  const btns = await page.getByRole('button').allInnerTexts(); console.log(kind, 'buttons', btns.filter(b => /erp|send|create|find/i.test(b)));
  await page.screenshot({ path: `${OUT}/probe-${kind}.png`, fullPage: true });
}
console.log('issues', [...new Set(issues)].slice(0, 5));
await browser.close();
