import { CreditCard, MapPin, Phone, Mail, Wallet, ShieldCheck } from 'lucide-react';
import Tabs from '../ui/Tabs';
import StatCard from '../StatCard';
import type { CustomerAddress } from '../../types';

export interface PartnerView {
  cardCode: string; cardName: string; groupName: string | null; phone: string | null; mobile?: string | null; email: string | null; gsTin: string | null;
  salesEmployee?: string | null; territory?: string | null; creditLimit: number; balance: number; active: boolean; addresses: CustomerAddress[];
}

function Field({ label, value }: { label: string; value: string | number | null | undefined }) {
  return (
    <div>
      <p className="text-ink-tertiary text-xs mb-0.5">{label}</p>
      <p className="font-medium text-ink-primary text-sm">{value === null || value === undefined || value === '' ? '—' : value}</p>
    </div>
  );
}

const money = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** One uniform, tabbed layout for Customer and Supplier: Details · Dashboard · Address & Contact · Tax · Accounting (· Sales Team for customers). */
export default function PartnerTabs({ kind, p }: { kind: 'customer' | 'supplier'; p: PartnerView }) {
  const who = kind === 'customer' ? 'Customer' : 'Supplier';
  const used = p.creditLimit > 0 ? Math.min(100, Math.round((p.balance / p.creditLimit) * 100)) : null;
  const details = (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-5">
      <Field label={`${who} code`} value={p.cardCode} />
      <Field label={`${who} name`} value={p.cardName} />
      <Field label="Group" value={p.groupName} />
      <Field label="Status" value={p.active ? 'Active' : 'Inactive'} />
      {kind === 'customer' && <Field label="Territory" value={p.territory} />}
      {kind === 'customer' && <Field label="Sales employee" value={p.salesEmployee} />}
    </div>
  );
  const dashboard = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Balance" value={money(p.balance)} icon={Wallet} accent="amber" />
        <StatCard label="Credit Limit" value={money(p.creditLimit)} icon={CreditCard} accent="blue" />
        <StatCard label="Addresses" value={String(p.addresses.length)} icon={MapPin} accent="green" />
      </div>
      {used !== null && (
        <div>
          <div className="flex justify-between text-xs text-ink-secondary mb-1"><span>Credit used</span><span>{used}%</span></div>
          <div className="h-2 rounded-full bg-surface-tertiary overflow-hidden"><div className={`h-full ${used > 90 ? 'bg-red-500' : used > 70 ? 'bg-amber-500' : 'bg-brand-600'}`} style={{ width: `${used}%` }} /></div>
        </div>
      )}
    </div>
  );
  const address = (
    <div className="space-y-5">
      {p.addresses.length === 0 ? <p className="text-sm text-ink-tertiary py-4 text-center">No addresses on file.</p> : (
        <div className="grid sm:grid-cols-2 gap-4">
          {p.addresses.map((a, i) => (
            <div key={i} className="border border-border rounded-xl p-4">
              <div className="flex items-center gap-2 mb-2"><MapPin className="h-4 w-4 text-ink-tertiary" /><p className="font-medium text-sm text-ink-primary">{a.addressType}</p></div>
              <p className="text-ink-secondary text-sm leading-relaxed">{[a.street, a.city, a.state, a.zipCode, a.country].filter(Boolean).join(', ') || '—'}</p>
            </div>
          ))}
        </div>
      )}
      <div className="border border-border rounded-xl p-4">
        <p className="font-medium text-sm text-ink-primary mb-3">Primary contact</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="flex items-start gap-2"><Phone className="h-4 w-4 mt-0.5 text-ink-tertiary" /><Field label="Phone" value={p.phone} /></div>
          {kind === 'customer' && <div className="flex items-start gap-2"><Phone className="h-4 w-4 mt-0.5 text-ink-tertiary" /><Field label="Mobile" value={p.mobile} /></div>}
          <div className="flex items-start gap-2"><Mail className="h-4 w-4 mt-0.5 text-ink-tertiary" /><Field label="Email" value={p.email} /></div>
        </div>
      </div>
    </div>
  );
  const tax = (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-5">
      <div className="flex items-start gap-2"><ShieldCheck className="h-4 w-4 mt-0.5 text-ink-tertiary" /><Field label="GSTIN" value={p.gsTin} /></div>
    </div>
  );
  const accounting = (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-5">
      <Field label="Credit limit" value={money(p.creditLimit)} />
      <Field label="Outstanding balance" value={money(p.balance)} />
      <Field label="Available credit" value={p.creditLimit > 0 ? money(Math.max(0, p.creditLimit - p.balance)) : null} />
    </div>
  );
  const team = (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-5"><Field label="Sales employee" value={p.salesEmployee} /><Field label="Territory" value={p.territory} /></div>
  );
  return (
    <Tabs tabs={[
      { key: 'details', label: 'Details', content: details },
      { key: 'dashboard', label: 'Dashboard', content: dashboard },
      { key: 'address', label: 'Address & Contact', content: address },
      { key: 'tax', label: 'Tax', content: tax },
      { key: 'accounting', label: 'Accounting', content: accounting },
      ...(kind === 'customer' ? [{ key: 'team', label: 'Sales Team', content: team }] : [])
    ]} />
  );
}
