import { open, OUT, BASE } from '../erp/lib.mjs';
import { mkdirSync } from 'node:fs';
mkdirSync(OUT + '/org', { recursive: true });
const tabs = ['overview', 'chart', 'departments', 'directory', 'projects', 'contacts', 'relationships'];
const sizes = [[1920, 1080], [1366, 768], [1024, 768], [390, 844], [360, 740]];
let bad = 0;
for (const [w, h] of sizes) {
  const { browser, page, issues } = await open({ width: w, height: h });
  for (const t of tabs) {
    issues.length = 0;
    await page.goto(`${BASE}/service/hierarchy?tab=${t}`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(1800);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, len: (document.querySelector('[data-testid=org-hierarchy]')?.innerText ?? '').length, alerts: [...document.querySelectorAll('[role=alert]')].map(e => e.textContent.slice(0, 120)) }));
    await page.screenshot({ path: `${OUT}/org/${w}-${t}.png` });
    const r = { size: w, t, overflow: m.sw > m.iw + 1, len: m.len, alerts: m.alerts, issues: [...new Set(issues)] };
    if (r.overflow || r.alerts.length || r.issues.length || m.len < 80) { bad++; console.log(JSON.stringify(r)); }
  }
  await browser.close();
}
console.log('problems', bad);
