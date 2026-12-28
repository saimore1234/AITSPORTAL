// Renders every Inventory / Accounting / Manufacturing / Fixed Assets page in a real browser at 3 sizes; reports console errors, HTTP errors, overflow, empty pages.
import { open, OUT, BASE } from './lib.mjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const src = readFileSync('../../frontend/sap-b1-web/src/features/erpmod/modules.ts', 'utf8');
const pages = []; let area = '';
for (const line of src.split('\n')) {
  const a = line.match(/^  (inventory|accounting|manufacturing|assets): \{/); if (a) area = a[1];
  const p = line.match(/^\s+'?([a-z-]+)'?: \{ kind: '(\w+)', title: '([^']+)'/); if (p && area) pages.push({ area, page: p[1], kind: p[2], title: p[3] });
}
const sizes = process.env.SIZES ? JSON.parse(process.env.SIZES) : [[1366, 768], [1024, 768], [390, 844]];
mkdirSync(OUT + '/p3', { recursive: true });
const results = [];
for (const [w, h] of sizes) {
  const { browser, page, issues } = await open({ width: w, height: h });
  for (const p of pages) {
    issues.length = 0;
    await page.goto(`${BASE}/erp/m/${p.area}/${p.page}`); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(p.kind === 'report' || p.kind === 'dashboard' ? 4500 : 1800);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, text: (document.querySelector('main')?.innerText ?? document.body.innerText).length, h1: document.querySelector('h1')?.textContent ?? '',
      err: [...document.querySelectorAll('[role=alert]')].map(e => e.textContent.slice(0, 140)) }));
    if (w === 1366 || p.kind === 'dashboard') await page.screenshot({ path: `${OUT}/p3/${w}-${p.area}-${p.page}.png` });
    const r = { size: `${w}x${h}`, ...p, h1: m.h1, overflowX: m.sw > m.iw + 1, alerts: m.err, issues: [...new Set(issues)] };
    results.push(r);
    if (r.overflowX || r.issues.length || r.alerts.length || m.text < 40) console.log(JSON.stringify(r));
  }
  await browser.close();
}
writeFileSync(OUT + '/p3-results.json', JSON.stringify(results, null, 1));
console.log('pages', pages.length, 'combinations', results.length, 'with problems', results.filter(r => r.overflowX || r.issues.length || r.alerts.length).length);
