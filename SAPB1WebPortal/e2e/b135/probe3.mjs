import { open, OUT, BASE } from '../erp/lib.mjs';
const { browser, page, issues } = await open({ width: 1366, height: 1000 });
for (const [kind, path, btn] of [['customer', '/customers/C00478', /Complete ERPNext Customer form/], ['supplier', '/suppliers/V00064', /Complete ERPNext Supplier form/]]) {
  await page.goto(BASE + path); await page.waitForTimeout(3000);
  await page.getByRole('button', { name: btn }).click().catch(async () => { await page.getByText(btn).first().click(); });
  await page.waitForTimeout(3500); console.log(kind, 'url', page.url().replace(BASE, ''));
  const t = (await page.locator('main.ed-main').innerText()).replace(/\s+/g, ' ');
  console.log(kind, 'text', t.slice(0, 700));
  console.log(kind, 'buttons', (await page.getByRole('button').allInnerTexts()).filter(b => b.trim()).map(b => b.replace(/\n/g, ' ')).slice(0, 14));
  await page.screenshot({ path: `${OUT}/probe-${kind}-form.png`, fullPage: true });
}
console.log('issues', [...new Set(issues)].slice(0, 5));
await browser.close();
