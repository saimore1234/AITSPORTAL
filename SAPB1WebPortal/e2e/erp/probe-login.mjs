import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'msedge' });
const p = await b.newPage({ viewport: { width: 1366, height: 768 } });
p.on('console', m => m.type()==='error' && console.log('CONSOLE', m.text().slice(0,300)));
p.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0,400)));
p.on('requestfailed', r => console.log('REQFAIL', r.url()));
await p.goto('http://127.0.0.1:5441/login'); await p.waitForTimeout(6000);
console.log((await p.locator('body').innerText()).slice(0,300));
await b.close();
