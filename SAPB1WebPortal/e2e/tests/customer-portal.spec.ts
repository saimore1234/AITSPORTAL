import { expect, test, type Page } from '@playwright/test';

/**
 * Customer portal layout and interaction checks.
 * The API is STUBBED here (page.route) so the sign-in boxes, the dashboard and the tracking timeline can be checked on desktop and phone sizes
 * without a database or a WhatsApp message. Real data paths are covered by the backend tests (ServiceMastersTests).
 */
const SHOTS = process.env.SHOTS_DIR;
const ok = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) });
const iso = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

const me = {
  customer: 'Sample Customer Pvt Ltd', sites: [{ code: 'S1', site: 'Pune plant', city: 'Pune' }],
  equipment: [{ id: 1, code: 'EQ-1', siteCode: 'S1', item: 'Compressor', serial: 'SN001', status: 'Active', warrantyEnd: null, amcEnd: iso(200), photo: null }],
  tickets: [{ id: 7, number: 'SR-0007', state: 'Assigned', priority: 'High', category: 'Breakdown', description: 'Noise from motor', technician: 'Test Technician', siteCode: 'S1', kind: 'Corrective', rating: null, visitDate: iso(1) }],
  contracts: [{ id: 3, amcNumber: 'AMC-0003', contractType: 'Comprehensive', status: 'Active', startDate: iso(-100), endDate: iso(200), frequency: 'Quarterly', siteCode: 'S1', equipmentCount: 1 }],
  upcoming: [{ id: 7, number: 'SR-0007', state: 'Assigned', visitDate: iso(1), siteCode: 'S1' }],
  activity: [{ id: 1, ev: 'Assign', visitId: 7, number: 'SR-0007', at: iso(0) }],
  attention: [{ kind: 'confirm', id: 7, label: 'Confirm the date for SR-0007', date: iso(1) }],
  health: { openCalls: 1, overdueVisits: 0, closed90: 4, lastServiceAt: iso(-20), nextVisit: iso(1), avgRating: 4.5, uncovered: 0 },
};
const track = {
  id: 7, number: 'SR-0007', kind: 'Corrective', state: 'Assigned', priority: 'High', category: 'Breakdown', description: 'Noise from motor', site: 'Pune plant', siteCode: 'S1', visitDate: iso(1),
  confirmedAt: null, requestedDate: null, rating: null, version: 1, technician: { name: 'Test Technician', phone: null }, equipment: [{ id: 1, code: 'EQ-1', item: 'Compressor', serial: 'SN001', outcome: '' }],
  timeline: [
    { key: 'registered', label: 'Request registered', at: iso(-1), status: 'done' }, { key: 'assigned', label: 'Technician assigned', at: iso(0), status: 'done' },
    { key: 'accepted', label: 'Technician accepted', at: null, status: 'current' }, { key: 'travel', label: 'Technician on the way', at: null, status: 'pending' },
    { key: 'arrived', label: 'Technician arrived', at: null, status: 'pending' }, { key: 'closed', label: 'Closed', at: null, status: 'pending' }],
  next: 'Waiting for the technician to accept the visit.', serverTime: iso(0),
};

async function stub(page: Page) {
  await page.route('**/api/customer-portal/**', r => {
    const u = r.request().url();
    if (u.includes('/otp/request')) return r.fulfill(ok({ sent: true }));
    if (u.includes('/otp/verify')) return r.fulfill(r.request().postData()?.includes('123456') ? ok({ token: 'test-session', customer: 'Sample Customer Pvt Ltd' }) : { status: 400, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'That code is not correct.' }) });
    if (u.endsWith('/me')) return r.fulfill(ok(me));
    if (u.includes('/tickets/7')) return r.fulfill(ok(track));
    return r.fulfill(ok({}));
  });
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

for (const [name, size] of [['desktop', { width: 1280, height: 860 }], ['mobile', { width: 390, height: 800 }]] as const) {
  test.describe(name, () => {
    test.use({ viewport: size });

    test(`sign-in with six code boxes (${name})`, async ({ page }) => {
      await stub(page);
      await page.goto('/customer?company=AOPL');
      await page.getByRole('textbox').nth(1).fill('+919876543210');
      await page.getByRole('button', { name: 'Send me a code' }).click();
      const boxes = page.locator('.cx-otp-box');
      await expect(boxes).toHaveCount(6);
      await expect(boxes.first()).toBeFocused();
      expect(await noSideScroll(page)).toBe(true);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/customer-code-${name}.png` });
      await boxes.first().press('Control+V').catch(() => undefined);
      for (const [i, c] of '000000'.split('').entries()) await boxes.nth(i).fill(c);
      await expect(page.locator('.cx-error')).toBeVisible();     // a wrong code is refused and shown in-page
    });

    test(`dashboard and tracking (${name})`, async ({ page }) => {
      await stub(page);
      await page.addInitScript(() => sessionStorage.setItem('customer_session', 'test-session'));
      await page.goto('/customer?company=AOPL');
      await expect(page.getByText('Sample Customer Pvt Ltd').first()).toBeVisible();
      await expect(page.getByText('SR-0007').first()).toBeVisible();
      expect(await noSideScroll(page)).toBe(true);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/customer-dashboard-${name}.png`, fullPage: true });
      await page.goto('/customer/track/7?company=AOPL');
      await expect(page.locator('.cx-tl li')).toHaveCount(6);
      await expect(page.locator('.cx-tl li[data-status="current"]')).toHaveCount(1);
      await expect(page.getByText('Waiting for the technician to accept the visit.')).toBeVisible();
      expect(await noSideScroll(page)).toBe(true);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/customer-track-${name}.png`, fullPage: true });
    });
  });
}
