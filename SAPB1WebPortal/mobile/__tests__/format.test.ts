import { cleanPhone, isValidPhone, maskPhone, onlyDigits, staffMode, parseServerDate, greeting, daysLeft } from '../src/lib/format';
import { customerState, stateTone, isActive } from '../src/lib/labels';

describe('phone helpers', () => {
  it('strips spaces, dashes and brackets before validating', () => {
    expect(cleanPhone('+91 97730-11832')).toBe('+919773011832');
    expect(isValidPhone('+91 (97730) 11832')).toBe(true);
  });
  it('rejects numbers without a country code or too short', () => {
    expect(cleanPhone('9773011832')).toBe('+919773011832'); // a bare Indian number gets +91
    expect(isValidPhone('97730')).toBe(false);
    expect(isValidPhone('+1234')).toBe(false);
    expect(isValidPhone('')).toBe(false);
  });
  it('masks all but the last four digits', () => { expect(maskPhone('+919773011832')).toBe('•••• 1832'); expect(maskPhone('+919773011832')).not.toContain('9773'); });
});
describe('otp input', () => { it('keeps digits only, max six', () => expect(onlyDigits('12a3-45 678')).toBe('123456')); });
describe('staff layout choice', () => {
  it('shows the admin layout only when the server grants assign/create/masters', () => {
    expect(staffMode({ assign: true })).toBe('admin');
    expect(staffMode({ create: true })).toBe('admin');
    expect(staffMode({ masters: true })).toBe('admin');
    expect(staffMode({})).toBe('technician');
    expect(staffMode({ assign: false, create: false, masters: false })).toBe('technician');
  });
});
describe('dates', () => {
  it('treats server timestamps without a zone as UTC', () => { expect(parseServerDate('2026-01-02T03:04:05')?.toISOString()).toBe('2026-01-02T03:04:05.000Z'); });
  it('returns null for nothing and a huge number for "never ends"', () => { expect(parseServerDate(null)).toBeNull(); expect(daysLeft(null)).toBe(9999); });
  it('greets by time of day and omits the comma without a name', () => {
    expect(greeting('Asha Rao', 9)).toBe('Good morning, Asha');
    expect(greeting('', 20)).toBe('Good evening');
  });
});
describe('labels', () => {
  it('uses plain wording for customers', () => { expect(customerState('Awaiting OTP')).toBe('Awaiting your confirmation'); expect(customerState('Planned')).toBe('Scheduled'); });
  it('knows which states are still open', () => { expect(isActive('Closed')).toBe(false); expect(isActive('In progress')).toBe(true); expect(stateTone('Closed')).toBe('ok'); });
});
