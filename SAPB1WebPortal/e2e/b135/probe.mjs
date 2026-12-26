import { open, BASE } from '../erp/lib.mjs';
const { browser, page } = await open({ width: 1366, height: 900 });
await page.goto(BASE + '/ppc/job-cards/6?tab=Batch+135'); await page.waitForTimeout(3000);
console.log(await page.evaluate(() => [...document.querySelectorAll('form')].map(f => ({ label: f.getAttribute('aria-label'), fields: [...f.querySelectorAll('input,select,textarea,button')].map(e => (e.tagName + ':' + (e.name || e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30)))).join(' | ') }))));
await browser.close();
