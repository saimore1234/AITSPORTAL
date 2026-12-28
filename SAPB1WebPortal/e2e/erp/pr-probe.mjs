import { open, BASE } from './lib.mjs';
const { browser, page, issues } = await open({ width: 1366, height: 768 });
const log = async (label) => { await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(800); console.log(label, JSON.stringify([...new Set(issues)])); issues.length = 0; };
await page.goto(BASE + '/purchase/requests?source=sap'); await log('SAP list');
const row = page.locator('table tbody tr a, table tbody tr').first();
const href = await page.locator('a[href^="/purchase/requests/"]').first().getAttribute('href').catch(() => null);
console.log('first SAP detail link', href);
if (href) { await page.goto(BASE + href); await log('SAP detail'); }
await page.goto(BASE + '/purchase/requests/new'); await log('create form');
// try creating one request from the form
const txt = await page.locator('main').innerText(); console.log(txt.replace(/\s+/g, ' ').slice(0, 300));
await browser.close();
