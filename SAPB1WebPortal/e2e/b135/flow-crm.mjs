import { open, OUT, BASE } from '../erp/lib.mjs';
const { browser, page, issues } = await open({ width: 1366, height: 1000 });
for (const id of [39, 36, 58]) {
  await page.goto(BASE + '/sales/quotations/new?crmOpp=' + id); await page.waitForTimeout(3500);
  const t = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  console.log('opp', id, '| banner:', (/(Created from|Copied from|CRM|opportunity)[^.]{0,140}/i.exec(t) ?? ['none'])[0], '| customer filled:', (await page.locator('input').evaluateAll(els => els.map(e => e.value).filter(v => /Sahyadri|C\d{5}|TEST/i.test(v)))).slice(0, 3), '| rows:', await page.locator('table tbody tr').count(), '| alerts:', await page.getByRole('alert').allInnerTexts());
  await page.screenshot({ path: `${OUT}/flow-crm-opp-${id}.png`, fullPage: true });
}
await page.goto(BASE + '/adv-crm/opportunities'); await page.waitForTimeout(3000);
console.log('crm opp list text has Quotation action:', /Quotation/.test(await page.locator('body').innerText()));
console.log('issues', [...new Set(issues)].slice(0, 4));
await browser.close();
