/** Pure helpers (unit tested). */

/** A customer's phone as the API wants it: + and country code, digits only. Spaces, dashes and brackets are removed. */
export function cleanPhone(input: string): string {
  const c = input.replace(/[\s\-().]/g, '');
  if (c.startsWith('+') || c === '') return c;
  // A bare Indian number is completed with +91 so customers do not have to type the country code.
  if (/^0?[6-9][0-9]{9}$/.test(c)) return '+91' + c.slice(-10);
  if (/^91[6-9][0-9]{9}$/.test(c)) return '+' + c;
  return c;
}
export const isValidPhone = (input: string) => /^\+[1-9][0-9]{7,14}$/.test(cleanPhone(input));
/** Show only the end of a number, for screens and logs. */
export const maskPhone = (phone: string) => (phone.length > 4 ? '•••• ' + phone.slice(-4) : phone);

export const isOtp = (v: string) => /^[0-9]{6}$/.test(v);
export const onlyDigits = (v: string, max = 6) => v.replace(/\D/g, '').slice(0, max);

/** The API sends UTC times without a zone for some fields; treat them as UTC. */
export function parseServerDate(d?: string | null): Date | null {
  if (!d) return null;
  const hasZone = /([zZ]|[+-]\d\d:?\d\d)$/.test(d);
  const t = new Date(hasZone || !d.includes('T') ? d : d + 'Z');
  return Number.isNaN(t.getTime()) ? null : t;
}
export const day = (d?: string | null) => { const t = parseServerDate(d); return t ? t.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '—'; };
export const stamp = (d?: string | null) => { const t = parseServerDate(d); return t ? t.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''; };
export function ago(d?: string | null, now = Date.now()): string {
  const t = parseServerDate(d); if (!t) return '';
  const s = Math.max(0, (now - t.getTime()) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
export const daysUntil = (d?: string | null, now = new Date()) => { const t = parseServerDate(d); return t ? Math.ceil((t.getTime() - now.getTime()) / 86_400_000) : null; };
export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function greeting(name: string, hour = new Date().getHours()) {
  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = name.trim().split(' ')[0];
  return first ? `${part}, ${first}` : part;
}

/** Which kind of staff screen a login gets, from the rights the API reports. Authorization itself always stays on the server. */
export function staffMode(rights: { assign?: boolean; create?: boolean; masters?: boolean }): 'admin' | 'technician' {
  return rights.assign || rights.create || rights.masters ? 'admin' : 'technician';
}
export const daysLeft = (d?: string | null, now = new Date()) => daysUntil(d, now) ?? 9999;
