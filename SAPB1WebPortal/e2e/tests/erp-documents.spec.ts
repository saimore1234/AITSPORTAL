// ERP document workspace, driven in a real browser against a LOCAL portal API + dev frontend.
// Needs: E2E_URL (frontend), ERP_TEST_PW_FILE (password of the temporary local test account erp.test), and the TEST-AITS demo data (erp/seed-demo.mjs).
// Reads the connected ERPNext (read-only); every write goes to the isolated demo database only.
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const pw = readFileSync(process.env.ERP_TEST_PW_FILE ?? '', 'utf8').trim();
async function signIn(page: Page) {
  const issues: string[] = [];
  page.on('pageerror', (e) => issues.push('pageerror ' + e.message));
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) issues.push(`http ${r.status()} ${new URL(r.url()).pathname}`); });
  await page.goto('/login');
  await page.getByText('Company login').first().click();
  await page.locator('select').first().selectOption({ label: 'AOPL' }, { timeout: 2000 }).catch(() => {});
  await page.locator('input[type=password]').fill(pw);
  await page.locator('input:not([type=password]):visible').first().fill('erp.test');
  await page.locator('button[type=submit]').first().click();
  await page.waitForURL((u) => !u.pathname.includes('login'));
  return issues;
}
async function draftId(page: Page, key: string) {
  const token = await page.evaluate(() => Object.values(sessionStorage).concat(Object.values(localStorage)).join(' ').match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/)?.[0] ?? '');
  const r = await page.request.get('/api/portal-documents/sales', { headers: { Authorization: 'Bearer ' + token } });
  const rows = (await r.json()) as { id: number; payload: string }[];
  return rows.find((d) => JSON.parse(d.payload).remarks === `TEST-AITS ${key}`)!.id;
}

test.describe.configure({ mode: 'serial' });
test.describe('unified document workspace', () => {
  let issues: string[];
  test.beforeEach(async ({ page }) => { issues = await signIn(page); });
  test.afterEach(() => { expect(issues, 'no script errors or 5xx responses').toEqual([]); });

  test('Sales Orders defaults to portal and optionally includes ERPNext', async ({ page }) => {
    await page.goto('/sales/orders');
    const include = page.getByRole('checkbox', { name: 'Include ERPNext data' });
    await expect(include).toBeVisible();
    await expect(include).not.toBeChecked();
    await expect(page.getByRole('link', { name: /Draft #/ }).first()).toBeVisible();
    // This fixture requires ERPNext read access for Sales.
    await expect(include).toBeEnabled();
    await include.check();
    await expect(page.getByText('Portal drafts and read-only ERPNext records are shown together.', { exact: false })).toBeVisible();
    await include.uncheck();
    await expect(page.getByText('Showing portal drafts only.', { exact: false })).toBeVisible();
  });

  test('portal draft: relationship map shows the real chain', async ({ page }) => {
    const id = await draftId(page, 'INV-04');
    await page.goto(`/erp/draft/${id}`);
    await page.getByRole('tab', { name: /Connections/ }).click();
    await expect(page.getByText('5 documents')).toBeVisible();
    for (const t of ['Quotation', 'Sales Order', 'Delivery Note', 'Sales Invoice', 'Payment Entry']) await expect(page.locator('.ed-node').filter({ hasText: t }).first()).toBeVisible();
  });

  test('comments, assignment, tags, follow and attachments persist', async ({ page }) => {
    const id = await draftId(page, 'SO-02');
    await page.goto(`/erp/draft/${id}`);
    const note = `e2e note ${Date.now()}`;
    await page.getByRole('tab', { name: 'Activity' }).click();
    await page.getByRole('textbox', { name: /comment/i }).fill(note);
    await page.getByRole('button', { name: /^(Comment|Post|Add comment)/ }).click();
    await expect(page.getByText(note)).toBeVisible();
    await page.getByPlaceholder('Add a tag').fill('e2e-tag'); await page.getByPlaceholder('Add a tag').press('Enter');
    await expect(page.getByText('e2e-tag').first()).toBeVisible();
    await page.locator('input[type=file]').setInputFiles({ name: 'e2e.txt', mimeType: 'text/plain', buffer: Buffer.from('attachment test') });
    await expect(page.getByText('e2e.txt').first()).toBeVisible();
    await page.reload();
    await expect(page.getByText('e2e-tag').first()).toBeVisible();
    await expect(page.getByText('e2e.txt').first()).toBeVisible();
  });

  test('edit and save a portal draft; Save & Sync is blocked while ERPNext write is off', async ({ page }) => {
    const id = await draftId(page, 'SO-03');
    await page.goto(`/erp/draft/${id}`);
    await expect(page.getByRole('button', { name: /Save & Sync/ })).toBeDisabled();
    const qty = page.locator('.ed-grid tbody tr').first().locator('input:not([type=checkbox])').nth(1);
    await qty.fill('12'); await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText(/saved in the portal/i).first()).toBeVisible();
    await page.reload(); await expect(page.locator('.ed-grid tbody tr').first().locator('input:not([type=checkbox])').nth(1)).toHaveValue('12');
    await page.locator('.ed-grid tbody tr').first().locator('input:not([type=checkbox])').nth(1).fill('10'); await page.getByRole('button', { name: 'Save draft' }).click();   // restore
    await expect(page.getByText(/saved in the portal/i).first()).toBeVisible();
  });

  test('validation: a draft whose customer is not in ERPNext explains what to fix', async ({ page }) => {
    const id = await draftId(page, 'SO-01');
    await page.goto(`/erp/draft/${id}`);
    await page.getByRole('button', { name: '···' }).or(page.locator('button[aria-label*="More"]')).first().click().catch(() => {});
    await page.getByText('Preview ERPNext document').click();
    await expect(page.getByRole('dialog').getByText(/not found|does not exist|No customer/i).first()).toBeVisible();
  });

  test('real ERPNext record opens from a name containing slashes; PDF falls back when the letterhead image is broken', async ({ page }) => {
    await page.goto('/erp/docs/Sales%20Invoice/' + encodeURIComponent('T/CN/0382/26-27'));
    await expect(page.getByText('T/CN/0382/26-27').first()).toBeVisible();
    await expect(page.getByText(/submitted in ERPNext and cannot be edited/)).toBeVisible();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).click()]);
    expect(dl.suggestedFilename()).toMatch(/\.pdf$/);
  });

  test('connection failure: unreachable ERPNext metadata shows a message, not a blank page', async ({ page }) => {
    await page.route('**/api/erp/meta/**', (r) => r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'ERPNext could not be reached.' }) }));
    await page.goto('/erp/docs/Customer');
    await expect(page.getByText('ERPNext could not be reached.')).toBeVisible();
    issues.length = 0;   // the injected 502 is the point of this test
  });

  test('purchase workspace pages load without server errors', async ({ page }) => {
    for (const p of ['/purchase/requests', '/purchase/requests?source=sap', '/purchase/requests?source=erpnext', '/purchase/orders', '/purchase/quotations', '/purchase/grpo', '/purchase/invoices', '/purchase/credit-memos', '/purchase/payments', '/erp/compare', '/purchase/requests/new']) {
      await page.goto(p); await page.waitForLoadState('networkidle'); await expect(page.locator('main')).not.toBeEmpty();
    }
  });
});
