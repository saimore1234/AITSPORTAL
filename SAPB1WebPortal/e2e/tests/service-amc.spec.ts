import { test, expect } from '@playwright/test';
import { signIn, unique, api } from './helpers';

// AMC contract through the screens: draft -> submit -> approve -> preview and generate the maintenance schedule -> visits in the calendar -> Control Tower numbers.
// Made-up company only; no message is sent and SAP is not involved. Master data is prepared through the same API the screens use.
test('an AMC contract is approved, generates grouped visits, and the Control Tower counts it', async ({ page: p }) => {
  await signIn(p);
  const a = await api(p);
  const id = unique();
  const customer = 'Amc Foods ' + id;
  await a.post('/api/service/customers', {
    id: 0, version: 0, name: customer, category: 'Company', billingAddress: 'Bill', gstin: '', pan: '', terms: '', active: true, whatsAppConsent: false,
    sites: [{ site: 'Plant ' + id, code: 'A' + id.slice(0, 4), contact: 'C', address: 'Road', phone: '+919800000071', whatsApp: '+919800000071', email: null, city: 'Pune', region: 'Maharashtra', country: 'India', postalCode: '411001' }],
  });
  const code = 'A' + id.slice(0, 4);
  const dash = await a.get('/api/service');
  const cust = dash.customers.find((c: { name: string }) => c.name === customer);
  const item = await a.post('/api/service/items', {
    id: 0, version: 0, name: 'Chiller ' + id, sapItemCode: null, itemGroup: 'G', category: 'Chiller', brand: 'B', manufacturer: 'B', model: 'C1', description: 'd', specifications: 's', capacity: '1', uom: 'Nos',
    tracksSerial: true, tracksBatch: false, warrantyMonths: 12, amcMonths: 12, pmFrequency: 'Quarterly', installRequired: false, serviceable: true, isSparePart: false, purchaseCost: 1, sellingPrice: 2,
    serviceCharge: 1, hsnSac: '8418', taxPercent: 18, checklistTemplate: 'Check gas', active: true,
  });
  for (const serial of ['X-' + id, 'Y-' + id])
    await a.post('/api/service/equipment', { customerId: cust.id, siteCode: code, itemId: item.id, serial, subLocation: '', invoiceRef: '', salesOrderRef: null, manufactureDate: null, purchaseDate: null, installDate: '2026-03-15', commissionDate: null, warrantyStart: null, warrantyEnd: null, installedBy: '', latitude: null, longitude: null, condition: 'New' });

  await p.goto('/service/amc/new');
  await p.getByLabel('Customer', { exact: true }).fill(customer);
  await p.getByLabel('Location').selectOption({ index: 1 });
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await p.getByLabel('Start date').fill(day(1));
  await p.getByLabel('End date').fill(day(365));
  await p.getByLabel('Contract value').fill('12000');
  for (const box of await p.getByRole('checkbox').all()) await box.check();
  await p.getByRole('button', { name: 'Save draft' }).click();
  await expect(p.getByRole('heading', { name: /AMC-\d+/ })).toBeVisible();
  await p.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(p.getByText('Pending approval').first()).toBeVisible();
  await p.getByRole('button', { name: 'Approve', exact: true }).click();
  await p.getByRole('button', { name: 'Preview schedule' }).click();
  await expect(p.getByText(/Schedule preview — 4 visits, 8 machine services/)).toBeVisible();
  await p.getByRole('button', { name: 'Generate maintenance schedule' }).click();
  await expect(p.getByText('Scheduled visits (4)')).toBeVisible();
  await expect(p.getByRole('button', { name: 'Reschedule' }).first()).toBeVisible();

  // the list shows it as Active, and the Control Tower counts it
  await p.goto('/service/amc');
  await expect(p.getByText(customer)).toBeVisible();
  await expect(p.getByRole('row', { name: new RegExp(customer) })).toContainText('Active');
  await p.goto('/service');
  await expect(p.getByLabel('Service overview')).toContainText('Active AMC');
  const o = await a.get('/api/service/overview');
  expect(o.activeContracts).toBeGreaterThanOrEqual(1);
});
