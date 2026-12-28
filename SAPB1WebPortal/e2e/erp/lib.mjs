import { chromium } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
export const BASE = process.env.E2E_URL ?? 'http://127.0.0.1:5441';
export const OUT = process.env.E2E_OUT ?? 'C:/AITSPORTAL/docs/erp-screens';
mkdirSync(OUT, { recursive: true });
const pw = readFileSync(process.env.ERP_TEST_PW_FILE, 'utf8').trim();
export async function open(size = { width: 1366, height: 768 }) {
  const browser = await chromium.launch({ channel: 'msedge' });
  const ctx = await browser.newContext({ viewport: size });
  const page = await ctx.newPage();
  const issues = [];
  page.on('console', m => { if (m.type() === 'error') issues.push('console: ' + m.text().slice(0, 240)); });
  page.on('pageerror', e => issues.push('pageerror: ' + String(e).slice(0, 300)));
  page.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400) issues.push(`http ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
  await page.goto(BASE + '/login');
  await page.getByText('Company login').first().click();
  await page.waitForTimeout(500);
  const sel = page.locator('select').first();
  if (await sel.count()) await sel.selectOption({ label: 'AOPL' }).catch(() => {});
  const inputs = page.locator('input:visible');
  await page.locator('input[type=password]').fill(pw);
  await page.locator('input:not([type=password]):visible').first().fill('erp.test');
  await page.locator('button[type=submit]').first().click();
  await page.waitForTimeout(2500);
  return { browser, ctx, page, issues };
}
