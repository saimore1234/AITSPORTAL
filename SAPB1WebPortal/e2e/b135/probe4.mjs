import { open, OUT, BASE } from '../erp/lib.mjs';
const { browser, page, issues } = await open({ width: 1366, height: 900 });
for (const [name, path] of [['PO draft', '/purchase/draft/145'], ['SO draft', '/sales/draft/116']]) {
  await page.goto(BASE + path); await page.waitForTimeout(3500);
  const btns = (await page.locator('main.ed-main button, .ed-head button, header button').allInnerTexts()).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  console.log(name, btns.slice(0, 20));
  const t = (await page.locator('body').innerText()).replace(/\s+/g, ' '); console.log(name, 'map:', /Quotation|Receipt|Delivery/.test(t), (/Connections[^.]{0,200}/.exec(t) ?? [''])[0]);
}
await browser.close();
