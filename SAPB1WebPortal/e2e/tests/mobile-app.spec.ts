import { expect, test, type Page } from '@playwright/test';

/**
 * AITS Service mobile app, checked through its web build at phone size (390x844).
 * The API is STUBBED (page.route), so no database, WhatsApp message or SAP call is involved; real data paths are covered by the backend tests.
 * Serve the build first:  cd mobile; EXPO_PUBLIC_API_URL=https://api.example.test/api npx expo export --platform web --output-dir <dir>; node scripts/serve-web.mjs <dir> 8099
 */
const SHOTS = process.env.SHOTS_DIR;
const API = 'https://api.example.test/api';
const ok = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) });
const fail = (status: number, message: string) => ({ status, contentType: 'application/json', body: JSON.stringify({ success: false, message }) });
const iso = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
test.use({ baseURL: process.env.MOBILE_URL ?? 'http://127.0.0.1:8099', viewport: { width: 390, height: 844 } });

const me = {
  customer: 'Sample Customer Pvt Ltd', sites: [{ code: 'S1', site: 'Pune plant', city: 'Pune' }],
  equipment: [{ id: 1, code: 'EQ-1', siteCode: 'S1', item: 'Compressor', serial: 'SN001', status: 'Active', warrantyEnd: iso(20), amcEnd: iso(200), photo: null }],
  tickets: [{ id: 7, number: 'SR-0007', state: 'Assigned', priority: 'High', category: 'Breakdown', description: 'Noise from motor', technician: 'Test Technician', siteCode: 'S1', kind: 'Corrective', rating: null, visitDate: iso(1) }],
  contracts: [{ id: 3, amcNumber: 'AMC-0003', contractType: 'Comprehensive', status: 'Active', startDate: iso(-100), endDate: iso(200), frequency: 'Quarterly', siteCode: 'S1', equipmentCount: 1 }],
  upcoming: [{ id: 7, number: 'SR-0007', state: 'Assigned', visitDate: iso(1), siteCode: 'S1' }],
  attention: [{ kind: 'confirm', id: 7, label: 'Confirm the date for SR-0007', date: iso(1) }],
  health: { openCalls: 1, overdueVisits: 0, closed90: 4, lastServiceAt: iso(-20), nextVisit: iso(1), avgRating: 4.5, uncovered: 0 },
};
const ticket = {
  id: 7, number: 'SR-0007', kind: 'Corrective', state: 'Assigned', priority: 'High', category: 'Breakdown', description: 'Noise from motor', site: 'Pune plant', siteCode: 'S1', visitDate: iso(1),
  confirmedAt: null, requestedDate: null, rating: null, version: 1, technician: { name: 'Test Technician', phone: null }, equipment: [{ id: 1, code: 'EQ-1', item: 'Compressor', serial: 'SN001', outcome: '' }],
  timeline: [
    { key: 'registered', label: 'Request registered', at: iso(-1), status: 'done' }, { key: 'assigned', label: 'Technician assigned', at: iso(0), status: 'done' },
    { key: 'accepted', label: 'Technician accepted', at: null, status: 'skipped' }, { key: 'travel', label: 'Technician on the way', at: null, status: 'current' },
    { key: 'closed', label: 'Closed', at: null, status: 'pending' }],
  next: 'Your technician will start travel soon.', serverTime: iso(0),
};
const call = (over = {}) => ({ id: 11, number: 'SR-0011', customer: 'Sample Customer', code: 'C1', site: 'Pune plant', visitDate: iso(0), state: 'Assigned', kind: 'Corrective', reason: 'Not cooling', technician: 'tech1', version: 3,
  checkIn: null, checkOut: null, closedAt: null, techResponse: null, travelStatus: null, customerConfirmedAt: null, ...over });

async function shot(page: Page, name: string) { await page.waitForTimeout(900); if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); }
async function stubCommon(page: Page) {
  await page.route(`${API}/**`, async route => {
    const url = new URL(route.request().url()); const p = url.pathname.replace('/api', '');
    const m = route.request().method();
    if (p === '/auth/companies') return route.fulfill(ok([{ code: 'AOPL', name: 'AOPL' }]));
    if (p === '/customer-portal/otp/request') return route.fulfill(ok({ sent: true }));
    if (p === '/customer-portal/otp/verify') { const b = route.request().postDataJSON(); return b.code === '123456' ? route.fulfill(ok({ token: 'x'.repeat(40) })) : route.fulfill(fail(401, 'Incorrect or expired code.')); }
    if (p === '/customer-portal/me') return route.fulfill(ok(me));
    if (p === '/customer-portal/tickets/7') return route.fulfill(ok(ticket));
    if (p === '/customer-portal/tickets/7/work') return route.fulfill(ok({ photos: [], work: [] }));
    if (p.endsWith('/notifications')) return route.fulfill(ok({ items: [{ id: 1, visitId: 7, number: 'SR-0007', at: iso(0), isRead: false, event: 'Assign', title: 'Technician assigned', customer: null }], unread: 1 }));
    if (p === '/customer-portal/tickets/7/confirm' && m === 'POST') return route.fulfill(ok({ id: 7 }));
    return route.fulfill(fail(404, 'stub: ' + p));
  });
}

test('welcome screen offers customer, technician and staff sign-in', async ({ page }) => {
  await stubCommon(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'AITS Service' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'I am a customer' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Technician sign-in' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Company staff / administrator' })).toBeVisible();
  await shot(page, 'm-welcome');
});

test('customer signs in with a code, sees the dashboard, and tracks a request with honest steps', async ({ page }) => {
  await stubCommon(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'I am a customer' }).click();
  await page.getByLabel('Company code').fill('AOPL');
  await page.getByLabel('WhatsApp number').fill('+91 98765 43210');
  await shot(page, 'm-customer-login');
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(page.getByText('Enter the six-digit code')).toBeVisible();
  await expect(page.getByText('•••• 3210')).toBeVisible();           // the number is shown masked
  const otp = page.getByLabel('Six digit verification code');
  await otp.fill('111111');                                          // wrong code is refused with the server's message
  await expect(page.getByText('Incorrect or expired code.')).toBeVisible();
  await otp.fill('123456');
  await expect(page.getByText('Active requests')).toBeVisible();
  await expect(page.getByText('Confirm the date for SR-0007')).toBeVisible();
  await expect(page.getByText('Warranty to', { exact: false }).first()).toBeVisible();
  await shot(page, 'm-customer-home');
  await page.getByText('SR-0007').first().click();
  await expect(page.getByLabel('Technician accepted, not recorded')).toBeVisible();   // skipped step is not shown as done
  await expect(page.getByLabel('Technician on the way, in progress')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirm this visit' })).toBeVisible();
  await shot(page, 'm-customer-ticket');
});

test('technician signs in and sees only the assigned call with the right next step', async ({ page }) => {
  await stubCommon(page);
  await page.route(`${API}/auth/login`, r => r.fulfill(ok({ token: 't'.repeat(30), username: 'tech1', company: 'AOPL', companyName: 'AOPL', role: 'Service Technician', expiresAtUtc: iso(1), mustChangePassword: false })));
  await page.route(`${API}/service`, r => r.fulfill(ok({ calls: [call()], create: false, assign: false, edit: true, masters: false, me: 'tech1' })));
  await page.route(`${API}/service/11`, r => r.fulfill(ok({ lines: [], history: [], messages: [] })));
  await page.route(`${API}/service/11/inspection`, r => r.fulfill(fail(404, 'none')));
  await page.goto('/');
  await page.getByRole('button', { name: 'Technician sign-in' }).click();
  await page.getByLabel('Username').fill('tech1');
  await page.getByLabel('Password').fill('not-a-real-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Waiting for your reply (1)')).toBeVisible();
  await expect(page.getByRole('tab', { name: /Tickets/ })).toHaveCount(0);   // no administrator tabs for a technician
  await shot(page, 'm-tech-jobs');
  await page.getByText('SR-0011').first().click();
  await expect(page.getByRole('button', { name: 'Accept this call' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Decline' })).toBeVisible();
  await shot(page, 'm-tech-job');
});

test('administrator gets the control tower and ticket tabs', async ({ page }) => {
  await stubCommon(page);
  await page.route(`${API}/auth/login`, r => r.fulfill(ok({ token: 'a'.repeat(30), username: 'coord', company: 'AOPL', companyName: 'AOPL', role: 'Manager', expiresAtUtc: iso(1), mustChangePassword: false })));
  await page.route(`${API}/service`, r => r.fulfill(ok({ calls: [call()], create: true, assign: true, edit: true, masters: false, me: 'coord' })));
  await page.route(`${API}/service/overview`, r => r.fulfill(ok({ activeContracts: 8, expiringContracts: 1, pendingApprovals: 2, upcomingVisits: 5, overdueVisits: 1, openTickets: 6, unassignedTickets: 2, inProgress: 1, awaitingOtp: 1,
    rescheduleRequests: 1, slaBreached: 1, closed: 20, satisfaction: { responses: 14, average: 4.4 }, escalations: [{ number: 'SR-0003', region: 'Mumbai', priority: 'High', hoursOver: 5, escalateTo: 'boss' }] })));
  await page.route(`${API}/service/technicians`, r => r.fulfill(ok([{ username: 'tech1', displayName: 'Tech One', mobile: '+919000000001', available: true, openCalls: 2, maxVisitsPerDay: 5 }])));
  await page.goto('/');
  await page.getByRole('button', { name: 'Company staff / administrator' }).click();
  await page.getByLabel('Username').fill('coord');
  await page.getByLabel('Password').fill('not-a-real-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Control Tower').first()).toBeVisible();
  await expect(page.getByText('Open tickets')).toBeVisible();
  await expect(page.getByText('SR-0003 · High · 5h over target', { exact: false })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Tickets/ })).toBeVisible();
  await shot(page, 'm-admin-tower');
});

test('technician records a spare part from both item sources and sees the coverage the server decided', async ({ page }) => {
  await stubCommon(page);
  const posted: unknown[] = [];
  const parts = [{ id: 1, assetId: 5, serial: 'SN001', source: 'Portal', itemCode: 'GK-1', description: 'Gasket Kit', warehouse: 'SVC', quantity: 2, issuedQty: 2, returnedQty: 0, netQty: 2, oldSerial: 'OLD-1', newSerial: 'NEW-1', reason: 'Worn out', coverage: 'Chargeable', coverageNote: null, chargeable: true, unitPrice: 25, state: 'Issued', stockEffect: 'Portal stock' }];
  await page.route(`${API}/auth/login`, r => r.fulfill(ok({ token: 't'.repeat(30), username: 'tech1', company: 'AOPL', companyName: 'AOPL', role: 'Service Technician', expiresAtUtc: iso(1), mustChangePassword: false })));
  await page.route(`${API}/service`, r => r.fulfill(ok({ calls: [call({ state: 'In progress', techResponse: 'Accepted', travelStatus: 'Arrived', checkIn: iso(0) })], create: false, assign: false, edit: true, masters: false, me: 'tech1' })));
  await page.route(`${API}/service/11`, r => r.fulfill(ok({ lines: [{ id: 5, serial: 'SN001', item: 'Compressor', model: 'Compressor', address: '', outcome: 'Pending', notes: null }], history: [], messages: [] })));
  await page.route(`${API}/service/11/inspection`, r => r.fulfill(fail(404, 'none')));
  await page.route(/\/service\/spares/, r => r.fulfill(ok({ sapAvailable: true, sapMessage: null, items: [
    { source: 'Portal', itemId: 4, sapItemCode: null, itemCode: 'GK-1', description: 'Gasket Kit', uom: 'Nos', warehouse: 'SVC', stock: 8, price: 25 },
    { source: 'SAP', itemId: null, sapItemCode: 'GK-1', itemCode: 'GK-1', description: 'Gasket Kit (SAP)', uom: 'Nos', warehouse: 'W1', stock: 25, price: null }] })));
  await page.route(`${API}/service/11/parts`, async r => {
    if (r.request().method() === 'POST') { posted.push(r.request().postDataJSON()); return r.fulfill(ok({ duplicate: false, part: { ...parts[0], id: 2, source: 'SAP', description: 'Gasket Kit (SAP)', coverage: 'AMC', chargeable: false, coverageNote: 'Comprehensive contract', issuedQty: 1, netQty: 1, quantity: 1, stockEffect: 'Usage record only (SAP is not changed)' } })); }
    return r.fulfill(ok({ number: 'SR-0011', state: 'In progress', canEdit: true, parts }));
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Technician sign-in' }).click();
  await page.getByLabel('Username').fill('tech1');
  await page.getByLabel('Password').fill('not-a-real-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByText('SR-0011').first().click();
  await expect(page.getByText('Gasket Kit').first()).toBeVisible();
  await expect(page.getByText('Serial OLD-1 → NEW-1')).toBeVisible();
  await expect(page.getByText('Chargeable').first()).toBeVisible();
  await page.getByRole('button', { name: 'Add spare part' }).click();
  await expect(page.getByLabel(/^Portal GK-1 Gasket Kit, 8 in stock/)).toBeVisible();   // both sources listed, source always shown
  await page.getByLabel(/^SAP GK-1 Gasket Kit \(SAP\), 25 in stock/).click();
  await expect(page.getByText('Nothing is posted to SAP', { exact: false })).toBeVisible();
  await page.getByLabel('Replacement reason').fill('Seal leaking');
  await shot(page, 'm-tech-spare');
  await page.getByRole('button', { name: 'Record part' }).click();
  await expect(page.getByText('recorded: Covered · AMC', { exact: false })).toBeVisible();
  expect(posted).toHaveLength(1);
  expect(posted[0]).toMatchObject({ source: 'SAP', itemId: null, sapItemCode: 'GK-1', warehouse: 'W1', assetId: 5, issue: false });
});
