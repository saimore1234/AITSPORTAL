import { open, BASE } from '../erp/lib.mjs';
const { browser, page } = await open({ width: 1366, height: 768 });
await page.goto(`${BASE}/service/standby`); await page.waitForTimeout(3000);
const ids = await page.locator('section.panel h2').allInnerTexts();
console.log('cards:', ids.slice(0, 8).join(' | '));
const t = await page.locator('summary', { hasText: 'Tracking' }).allInnerTexts();
console.log('tracking:', t.slice(0, 4).join(' | '));
await browser.close();
