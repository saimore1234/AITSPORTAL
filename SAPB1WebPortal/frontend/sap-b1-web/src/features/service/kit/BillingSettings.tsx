import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { apiClient } from '../../../api/client';
import { useToast } from '../../../context/ToastContext';

type S = { enabled: boolean; mode: string; currency: string; defaultTaxPercent: number | null; defaultTaxCode: string | null; visitChargeItemCode: string | null; visitCharge: number | null; labourItemCode: string | null;
  labourRatePerHour: number | null; serviceItemCode: string | null; spareItemCode: string | null; warehouse: string | null; paymentModes: string; upiVpa: string | null; upiPayee: string | null; paymentLinkBase: string | null; paymentLinkHours: number };

const num = (v: string) => (v.trim() === '' ? null : Number(v));
const str = (v: string) => (v.trim() === '' ? null : v.trim());

/** Service billing configuration. Billing is OFF until an administrator switches it on; nothing here changes SAP or the SAP-posting switch. */
export function BillingSettings() {
  const [s, setS] = useState<S>();
  const [busy, setBusy] = useState(false);
  const { show } = useToast();
  useEffect(() => { apiClient.get('/service/billing/settings').then(r => setS(r.data.data)).catch(() => undefined); }, []);
  if (!s) return null;
  const set = <K extends keyof S>(k: K, v: S[K]) => setS({ ...s, [k]: v });
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try { await apiClient.put('/service/billing/settings', s); show({ variant: 'success', title: 'Billing settings saved' }); }
    catch (err) { show({ variant: 'error', title: (isAxiosError(err) ? (err.response?.data as { message?: string } | undefined)?.message : undefined) ?? 'Unable to save.' }); }
    finally { setBusy(false); }
  }
  const field = 'ctl w-full';
  return (
    <details className="panel p-4"><summary className="font-semibold cursor-pointer">Billing &amp; payment settings {s.enabled ? `· ON (${s.mode})` : '· OFF'}</summary>
      <form className="grid md:grid-cols-3 gap-3 mt-3" onSubmit={save}>
        <label className="flex items-center gap-2"><input type="checkbox" checked={s.enabled} onChange={e => set('enabled', e.target.checked)} /> Bill closed calls automatically</label>
        <label>Mode<select className={field} value={s.mode} onChange={e => set('mode', e.target.value)}><option value="Live">Live (SAP invoice)</option><option value="Test">Test (simulated, no SAP)</option></select></label>
        <label>Currency<input className={field} maxLength={3} value={s.currency} onChange={e => set('currency', e.target.value.toUpperCase())} /></label>
        <label>Default tax % (when an item has none)<input className={field} type="number" min="0" max="100" step="0.01" value={s.defaultTaxPercent ?? ''} onChange={e => set('defaultTaxPercent', num(e.target.value))} /></label>
        <label>SAP tax code<input className={field} maxLength={8} value={s.defaultTaxCode ?? ''} onChange={e => set('defaultTaxCode', str(e.target.value))} /></label>
        <label>Warehouse<input className={field} maxLength={8} value={s.warehouse ?? ''} onChange={e => set('warehouse', str(e.target.value))} /></label>
        <label>Visiting charge (corrective calls)<input className={field} type="number" min="0" step="0.01" value={s.visitCharge ?? ''} onChange={e => set('visitCharge', num(e.target.value))} /></label>
        <label>Visiting charge SAP item<input className={field} value={s.visitChargeItemCode ?? ''} onChange={e => set('visitChargeItemCode', str(e.target.value))} /></label>
        <label>Labour rate per hour<input className={field} type="number" min="0" step="0.01" value={s.labourRatePerHour ?? ''} onChange={e => set('labourRatePerHour', num(e.target.value))} /></label>
        <label>Labour SAP item<input className={field} value={s.labourItemCode ?? ''} onChange={e => set('labourItemCode', str(e.target.value))} /></label>
        <label>Service charge SAP item (fallback)<input className={field} value={s.serviceItemCode ?? ''} onChange={e => set('serviceItemCode', str(e.target.value))} /></label>
        <label>Spare parts SAP item (portal stock)<input className={field} value={s.spareItemCode ?? ''} onChange={e => set('spareItemCode', str(e.target.value))} /></label>
        <label>Payment modes (Gateway, UpiQr, Cash, Credit, Test)<input className={field} value={s.paymentModes} onChange={e => set('paymentModes', e.target.value)} /></label>
        <label>Company UPI ID<input className={field} value={s.upiVpa ?? ''} onChange={e => set('upiVpa', str(e.target.value))} placeholder="name@bank" /></label>
        <label>UPI payee name<input className={field} value={s.upiPayee ?? ''} onChange={e => set('upiPayee', str(e.target.value))} /></label>
        <label>Payment link base URL<input className={field} value={s.paymentLinkBase ?? ''} onChange={e => set('paymentLinkBase', str(e.target.value))} placeholder="https://portal.example.com" /></label>
        <label>Link valid (hours)<input className={field} type="number" min="1" max="720" value={s.paymentLinkHours} onChange={e => set('paymentLinkHours', Number(e.target.value) || 48)} /></label>
        <div className="md:col-span-3"><button className="btn-primary" disabled={busy}>Save billing settings</button></div>
      </form></details>
  );
}
