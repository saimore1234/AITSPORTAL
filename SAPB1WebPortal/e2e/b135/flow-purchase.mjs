import { open, OUT, BASE } from '../erp/lib.mjs';
const ok = (n, c, x = '') => console.log((c ? 'PASS ' : 'FAIL ') + n + ' ' + x);
const { browser, page, issues } = await open({ width: 1366, height: 1000 });
const rowsOf = async () => page.locator('table tbody tr').count();
await page.goto(BASE + '/purchase/draft/145'); await page.waitForTimeout(3000);
const poRows = await rowsOf();
await page.getByRole('button', { name: 'Create', exact: true }).click(); await page.getByText('Purchase Receipt', { exact: true }).click(); await page.waitForTimeout(3500);
console.log('after Create>Receipt url', page.url().replace(BASE, ''));
const t1 = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
ok('receipt form opens with banner naming the source PO', /Copied from portal draft #145/.test(t1), (/Copied from[^.]{0,120}/.exec(t1) ?? [''])[0]);
ok('receipt form carries the PO supplier', /Aroma Raw Materials/.test(t1));
const rcRows = await rowsOf(); ok('receipt form carries PO item rows', rcRows >= 2, `po rows ${poRows}, receipt rows ${rcRows}`);
await page.screenshot({ path: `${OUT}/flow-receipt-form.png`, fullPage: true });
const fillDue = async () => { const d = page.locator('input[type=date]'); const n = await d.count(); for (let i = 0; i < n; i++) if (!(await d.nth(i).inputValue())) await d.nth(i).fill('2027-01-05'); };
await fillDue();
await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(3500);
console.log('alerts after save:', await page.getByRole('alert').allInnerTexts());
const m = page.url().match(/draft\/(\d+)/); ok('receipt saved as portal draft', !!m, page.url().replace(BASE, ''));
const rid = m?.[1];
if (rid) {
  await page.getByRole('button', { name: 'Create', exact: true }).click().catch(() => {});
  const hasInv = await page.getByText('Purchase Invoice', { exact: true }).first().isVisible().catch(() => false);
  ok('Create > Purchase Invoice offered from the saved receipt', hasInv);
  if (hasInv) {
    await page.getByText('Purchase Invoice', { exact: true }).first().click(); await page.waitForTimeout(3500);
    ok('invoice form carries rows from receipt', (await rowsOf()) >= 2);
    await fillDue(); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(3500);
    console.log('alerts after save 2:', await page.getByRole('alert').allInnerTexts());
    const m2 = page.url().match(/draft\/(\d+)/); ok('invoice saved as portal draft', !!m2, page.url().replace(BASE, ''));
    if (m2) {
      await page.getByRole('tab', { name: 'Connections' }).click().catch(async () => { await page.getByText('Connections', { exact: true }).first().click(); }); await page.waitForTimeout(2500);
      const t = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      ok('relationship map links PO > Receipt > Invoice', /Purchase Order/.test(t) && /Purchase Receipt|Receipt/.test(t) && /Purchase Invoice/.test(t), (/Purchase Order[^|]{0,160}/.exec(t) ?? [''])[0].slice(0, 160));
      await page.screenshot({ path: `${OUT}/flow-invoice-map.png`, fullPage: true });
      console.log('created drafts', rid, m2[1]);
    }
  }
}
console.log('issues', [...new Set(issues)].slice(0, 4));
await browser.close();
