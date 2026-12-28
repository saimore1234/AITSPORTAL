import { open, OUT, BASE } from './lib.mjs';
import { writeFileSync } from 'node:fs';
const sizes = [[1920, 1080], [1366, 768], [1024, 768], [390, 844], [360, 800]];
const si = encodeURIComponent('T/CN/0382/26-27');
const screens = [
  ['list-all', '/sales/orders'], ['list-erpnext', '/sales/orders?source=erpnext'], ['draft-doc', '/erp/draft/132'],
  ['draft-map', '/erp/draft/132', async p => { await p.getByRole('tab', { name: /Connections/ }).click(); await p.waitForTimeout(1500); }],
  ['erp-doc', `/erp/docs/Sales%20Invoice/${si}`], ['new-erp-doc', '/erp/docs/Payment%20Entry/new?type=Receive'],
  ['compare', '/erp/compare', async p => { const b = p.getByRole('checkbox'); await b.nth(0).check(); await b.nth(1).check(); await p.waitForTimeout(2500); }],
  ['create-form', '/sales/orders/new'],
];
const results = [];
for (const [w, h] of sizes) {
  const { browser, page, issues } = await open({ width: w, height: h });
  for (const [n, path, act] of screens) {
    issues.length = 0;
    await page.goto(BASE + path); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(1200);
    if (act) await act(page).catch(e => issues.push('ACT ' + e.message.slice(0, 80)));
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth,
      wide: [...document.querySelectorAll('.ed-page *, .ed-body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 2 && !e.closest('.ed-grid-scroll, .ed-tabs, .ed-map-view, svg'); }).slice(0, 3).map(e => e.className?.toString().slice(0, 40) || e.tagName) }));
    await page.screenshot({ path: `${OUT}/${w}x${h}-${n}.png` });
    const r = { size: `${w}x${h}`, screen: n, overflowX: m.sw > m.iw + 1, wide: m.wide, issues: [...new Set(issues)] };
    results.push(r); if (r.overflowX || r.wide.length || r.issues.length) console.log(JSON.stringify(r));
  }
  await browser.close();
}
writeFileSync(OUT + '/responsive-results.json', JSON.stringify(results, null, 1));
console.log('checked', results.length, 'screen/size combinations; with problems:', results.filter(r => r.overflowX || r.wide.length || r.issues.length).length);
