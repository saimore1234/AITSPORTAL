import { test, expect } from '@playwright/test';
import { signIn, unique } from './helpers';

// Sprint 1: region -> service item with photograph -> customer (routed to the region) -> installed equipment with QR and photograph.
// Made-up company only; no message is sent and SAP is not involved.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('region, item photo, customer routing and equipment registration work end to end', async ({ page: p }) => {
  await signIn(p);
  const id = unique();
  const state = 'Karnataka ' + id;
  const region = 'Region ' + id;
  const item = 'RO Purifier ' + id;
  const customer = 'Lakeside Foods ' + id;
  const serial = 'SN-' + id;
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click();

  // ---- region
  await p.goto('/service/regions');
  await click('New region');
  await p.getByLabel('Region code').fill('R' + id);
  await p.getByLabel('Region name').fill(region);
  await p.getByLabel('Regional administrator').fill('administrator-user');
  const area = p.locator('section', { hasText: 'Areas covered' });
  await area.getByLabel('State').first().fill(state);
  await area.getByLabel('City').first().fill('Bengaluru');
  await click('Save region');
  await expect(p.getByText(region)).toBeVisible();

  // the same place cannot be given to a second region
  await click('New region');
  await p.getByLabel('Region code').fill('D' + id);
  await p.getByLabel('Region name').fill('Duplicate ' + id);
  await area.getByLabel('State').first().fill(state);
  await area.getByLabel('City').first().fill('Bengaluru');
  await click('Save region');
  await expect(p.getByRole('alert')).toContainText('already assigned');
  await click('Cancel');

  // ---- item with a photograph
  await p.goto('/service/items');
  await click('Add item');
  await p.getByLabel('Item name').fill(item);
  await p.getByLabel('Model number').fill('M-' + id);
  await p.getByLabel('Brand').fill('Aqua');
  await click('Save item');
  await expect(p.getByText('Item saved.')).toBeVisible();
  await p.locator('input[type=file][multiple]').first().setInputFiles({ name: 'front.png', mimeType: 'image/png', buffer: PNG });
  await expect(p.getByRole('button', { name: 'Open front.png' })).toBeVisible();   // shown from its protected thumbnail
  await click('Cancel');
  await expect(p.getByText(item)).toBeVisible();

  // ---- customer: the form shows where its calls will go before saving
  await p.goto('/service/customers');
  await click('New customer');
  await p.getByLabel('Customer name').fill(customer);
  await p.locator('form').getByLabel('Primary contact person').fill('Meera');
  await p.locator('form').getByLabel('Location', { exact: true }).fill('Whitefield Plant');
  await p.locator('form').getByLabel('Site code', { exact: true }).fill('WHF');
  await p.locator('form').getByLabel('Service address', { exact: true }).fill('12 Main Road');
  await p.locator('form').getByLabel('Contact person', { exact: true }).fill('Meera');
  await p.locator('form').getByLabel('Mobile / SMS', { exact: true }).fill('+919845012345');
  await p.locator('form').getByLabel('WhatsApp for OTP', { exact: true }).fill('+919845012345');
  await p.locator('form').getByLabel('Country', { exact: true }).fill('India');
  await p.locator('form').getByLabel('State / region', { exact: true }).fill(state);
  await p.locator('form').getByLabel('City', { exact: true }).fill('Bengaluru');
  await expect(p.getByText(`Service region: ${region}`)).toBeVisible();
  await expect(p.getByText('administrator administrator-user')).toBeVisible();
  await click('Save customer');
  await expect(p.getByText('C-0000')).toBeVisible();
  await expect(p.getByText('no consent recorded')).toBeVisible();   // consent is never assumed

  // ---- equipment
  await p.goto('/service/equipment?register=1');
  const pick = async (label: string, text: string) => {
    const sel = p.getByRole('combobox', { name: label, exact: true });
    const find = () => sel.evaluate((el, t) => Array.from((el as HTMLSelectElement).options).find(o => o.text.includes(t))?.value ?? '', text);
    await expect.poll(find).not.toBe('');
    await sel.selectOption(await find());
  };
  await pick('Customer', customer);
  await p.getByLabel('Customer location').selectOption('WHF');
  await pick('Item', item);
  await expect(p.getByText('Standard warranty 12 months')).toBeVisible();
  await p.getByLabel('Serial number').fill(serial);
  await p.getByLabel('Installation date').fill('2026-03-15');
  await click('Register equipment');
  await expect(p.getByRole('heading', { name: /^EQ-\d{6} · / })).toBeVisible();
  await expect(p.getByText('2026-03-15 → 2027-03-14')).toBeVisible();          // the item's standard warranty from installation
  await expect(p.getByText(region, { exact: true })).toBeVisible();             // routed to the region
  await expect(p.getByRole('img', { name: /^QR code for EQ-/ })).toBeVisible();
  await p.locator('section', { hasText: 'Equipment photographs' }).locator('input[type=file][multiple]').first()
    .setInputFiles({ name: 'unit.png', mimeType: 'image/png', buffer: PNG });
  await expect(p.getByRole('button', { name: 'Open unit.png' })).toBeVisible();
  await expect(p.getByText('Registered', { exact: true }).first()).toBeVisible();   // audit history

  // the same serial number cannot be registered twice
  await p.goto('/service/equipment?register=1');
  await pick('Customer', customer);
  await p.getByLabel('Customer location').selectOption('WHF');
  await pick('Item', item);
  await p.getByLabel('Serial number').fill(serial.toLowerCase());
  await click('Register equipment');
  await expect(p.getByRole('alert')).toContainText('already registered');
  // ---- Sprint 2: a technician for the region, then a ticket with a complaint photograph that lands in the regional queue
  await p.goto('/service/technicians');
  await click('New technician');
  await p.getByLabel('Portal user').fill('administrator-user');
  await p.getByLabel('Display name').fill('Field Tech ' + id);
  await p.getByLabel('Mobile', { exact: true }).fill('+919811100001');
  await p.getByLabel('Skills (comma separated)').fill('Purifier');
  await p.getByLabel(region).check();
  await click('Save technician');
  await expect(p.getByText('Field Tech ' + id)).toBeVisible();

  await p.goto('/service/requests');
  await click('New ticket');
  const choose = async (label: string, text: string) => {
    const sel = p.getByRole('combobox', { name: label, exact: true });
    const find = () => sel.evaluate((el, t) => Array.from((el as HTMLSelectElement).options).find(o => o.text.includes(t))?.value ?? '', text);
    await expect.poll(find).not.toBe('');
    await sel.selectOption(await find());
  };
  await choose('Customer', customer);
  await choose('Location', 'Whitefield Plant');
  await p.getByLabel(new RegExp('^' + item)).check();
  await p.getByLabel('Describe the problem').fill('Water is leaking from the pump casing');
  await click('Create ticket');
  await expect(p.getByRole('heading', { name: /^Ticket SR-WHF-\d+ created/ })).toBeVisible();
  await expect(p.getByText(`Routed to ${region}`)).toBeVisible();
  await p.locator('input[type=file][multiple]').first().setInputFiles({ name: 'leak.png', mimeType: 'image/png', buffer: PNG });
  await expect(p.getByRole('button', { name: 'Open leak.png' })).toBeVisible();
  await click('Done');
  await expect(p.getByText(customer)).toBeVisible();
  await click('Assign');
  await expect(p.getByText('recommended')).toBeVisible();
  await p.locator('section', { hasText: /^Assign SR-/ }).getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(p.getByText('Assigned · administrator-user')).toHaveCount(0);   // leaves the waiting queue
  await expect(p.getByText(customer)).toHaveCount(0);
}, 120_000);
