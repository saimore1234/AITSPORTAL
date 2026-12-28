import { open, OUT, BASE } from './lib.mjs';
const [w, h, path, name, tab] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4], process.argv[5], process.argv[6]];
const { browser, page, issues } = await open({ width: w, height: h });
await page.goto(BASE + '/' + path); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(1200);
if (tab) { await page.getByRole('tab', { name: new RegExp(tab) }).click(); await page.waitForTimeout(1800); }
await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: process.argv[7] === 'full' });
console.log(issues);
await browser.close();
