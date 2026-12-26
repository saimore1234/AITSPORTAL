import { execFileSync } from 'node:child_process';
import { open, OUT, BASE } from '../erp/lib.mjs';
const ok = (n, c, x = '') => console.log((c ? 'PASS ' : 'FAIL ') + n + ' ' + x);
const sql = x => execFileSync('sqlcmd', ['-S', 'localhost', '-C', '-E', '-I', '-d', 'SapB1Portal_ServiceDemo', '-h', '-1', '-Q', x], { encoding: 'utf8' });
for (const [w, h, tag] of [[1366, 768, 'desktop'], [390, 844, 'mobile']]) {
  const { browser, page, issues } = await open({ width: w, height: h });
  let id = 0;
  try {
    await page.goto(BASE + '/ppc/work-orders/2?tab=Batch+135'); await page.waitForTimeout(3500);
    await page.getByText('New portal demo work order').click();
    await page.locator('input[type=number]').first().fill('1450');
    await page.getByRole('button', { name: 'Preview BOM' }).click(); await page.waitForTimeout(1500);
    ok(tag + ' preview lists materials and operations', await page.getByText('Planned materials').isVisible() && await page.getByText('Provisional operations').isVisible());
    await page.screenshot({ path: `${OUT}/b135/${tag}-neworder-preview.png`, fullPage: true });
    await page.getByRole('button', { name: /Create draft and 12 Job Cards/ }).click();
    await page.waitForURL(/\/ppc\/work-orders\/\d+/, { timeout: 20000 }); await page.waitForTimeout(3500);
    id = +page.url().match(/work-orders\/(\d+)/)[1];
    ok(tag + ' navigated to new draft order', id > 2, 'WO id ' + id);
    ok(tag + ' new order shows Batch 135 plant records', await page.getByTestId('b135-plant').isVisible());
    await page.getByTestId('b135-plant').getByRole('tab', { name: 'Sign-off' }).click(); await page.waitForTimeout(1500);
    ok(tag + ' sign-off lists 12 cards', (await page.locator('tbody tr').filter({ hasText: /Sign as operator/ }).count()) === 12);
    await page.getByLabel('Your password').fill(process.env.PW_FOR_UI ?? '');
    await page.screenshot({ path: `${OUT}/b135/${tag}-neworder-signoff.png`, fullPage: true });
    ok(tag + ' no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.getByTestId('b135-plant').getByRole('tab', { name: 'Deviations' }).click(); await page.waitForTimeout(800);
    await page.locator('form[aria-label="Raise deviation"] input').nth(1).fill('UI test deviation');
    await page.getByRole('button', { name: 'Raise deviation' }).click(); await page.waitForTimeout(1200);
    ok(tag + ' deviation raised in browser', await page.getByText('UI test deviation').first().isVisible());
    await page.getByTestId('b135-plant').getByRole('tab', { name: 'Handover' }).click(); await page.waitForTimeout(800);
    await page.locator('form[aria-label="Start handover"] input').fill('UI handover');
    await page.getByRole('button', { name: 'Hand over' }).click(); await page.waitForTimeout(1200);
    ok(tag + ' handover recorded and waiting for acknowledgement', await page.getByText('Waiting for acknowledgement').first().isVisible());
    await page.screenshot({ path: `${OUT}/b135/${tag}-handover.png`, fullPage: true });
    await page.getByTestId('b135-plant').getByRole('tab', { name: 'Tanks' }).click(); await page.waitForTimeout(1200);
    ok(tag + ' alert banner shows the waiting handover', await page.getByTestId('b135-alerts').isVisible() && /handover/.test(await page.getByTestId('b135-alerts').innerText())); await page.waitForTimeout(1200);
    ok(tag + ' tank selector and add-tank form', await page.locator('form[aria-label="Add tank"]').isVisible() && (await page.locator('select').first().locator('option').count()) >= 1);
    console.log(tag, 'issues', [...new Set(issues)]);
  } finally {
    if (id > 2) sql(`SET XACT_ABORT ON; BEGIN TRAN; IF EXISTS(SELECT 1 FROM PpcWorkOrders WHERE Id=${id} AND CompanyCode='AOPL' AND Status='Draft' AND CreatedBy='erp.test') BEGIN DELETE FROM PpcB135Deviation WHERE WorkOrderId=${id}; DELETE FROM PpcB135Handover WHERE WorkOrderId=${id}; DELETE FROM PpcBatch135Log WHERE WorkOrderId=${id}; DELETE FROM PpcJobCards WHERE WorkOrderId=${id} AND CreatedBy='erp.test'; DELETE FROM PpcWorkOrders WHERE Id=${id}; END; COMMIT;`);
    await browser.close();
  }
}
