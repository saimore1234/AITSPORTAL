import { open, OUT } from './lib.mjs';
const { browser, page, issues } = await open();
console.log(page.url());
await page.screenshot({ path: OUT + '/00-after-login.png' });
console.log((await page.locator('body').innerText()).slice(0, 200));
console.log(issues);
await browser.close();
