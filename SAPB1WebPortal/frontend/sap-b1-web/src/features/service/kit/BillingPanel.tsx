import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { BadgeCheck, Download, FileText, QrCode, RefreshCw, Send, ShieldCheck, Wallet } from 'lucide-react';
import { isAxiosError } from 'axios';
import { apiClient } from '../../../api/client';
import { useToast } from '../../../context/ToastContext';
import { openReport } from '../pages/report';

type Line = { id: number; kind: string; description: string; quantity: number; amount: number; taxAmount: number; covered: boolean; coverage: string; note: string | null; problem: string | null };
type Pay = { id: number; provider: string; txnId: string; amount: number; status: string; receiptNo: string | null; incomingPayment: string | null; incomingPaymentDocEntry: number | null; createdAt: string };
export type Billing = {
  enabled: boolean; mode?: string; modes?: string[]; currency?: string; status?: string; review?: string | null; error?: string | null;
  subtotal?: number; tax?: number; total?: number; covered?: number;
  invoice?: { reference: string; docEntry: number | null; docNum: number | null; date: string | null; total: number | null; test: boolean } | null;
  received?: number; outstanding?: number; paymentStatus?: string; lines?: Line[]; payments?: Pay[];
  request?: { id: number; mode: string; amount: number; status: string; link: string; expiresAt: string } | null;
  message?: { ev: string; status: string; createdAt: string } | null;
};

const money = (n: number | undefined, c = 'INR') => (n ?? 0).toLocaleString('en-IN', { style: 'currency', currency: c });
const say = (e: unknown) => (isAxiosError(e) ? (e.response?.data as { message?: string } | undefined)?.message : undefined) ?? 'Something went wrong. Please try again.';
const label: Record<string, string> = {
  NoPaymentRequired: 'No payment required', ReviewRequired: 'Billing review needed', InvoicePending: 'Invoice being prepared', PendingApproval: 'Invoice pending approval', Invoiced: 'Invoiced', Failed: 'Invoice failed', Estimated: 'Estimated', NotCalculated: 'Not calculated',
  None: '—', Unpaid: 'Unpaid', PartlyPaid: 'Partly paid', AwaitingVerification: 'Awaiting verification', Paid: 'Paid',
};

/** Billing & Payment for one service call. The invoice is the existing Sales Invoice; this only prepares, links and collects against it. */
export function BillingPanel({ callId, closed, canAct, canApprove, onChange }: { callId: number; closed: boolean; canAct: boolean; canApprove: boolean; onChange?: () => void }) {
  const [b, setB] = useState<Billing>();
  const [busy, setBusy] = useState('');
  const [qr, setQr] = useState<string>();
  const [mode, setMode] = useState('');
  const [manual, setManual] = useState({ mode: 'Cash', amount: '', reference: '' });
  const { show } = useToast();

  const load = useCallback(async () => {
    try { const r = await apiClient.get(`/service/${callId}/billing`); setB(r.data.data); } catch { setB({ enabled: false }); }
  }, [callId]);
  useEffect(() => { void load(); }, [load, closed]);
  useEffect(() => { if (b?.modes && !mode) setMode(b.modes[0]); }, [b, mode]);
  // while a payment is open, look for the confirmation every few seconds
  useEffect(() => {
    if (!b || b.paymentStatus === 'Paid' || b.status !== 'Invoiced' || !b.request || !['Created', 'Sent'].includes(b.request.status)) return;
    const t = setInterval(() => void load(), 6000);
    return () => clearInterval(t);
  }, [b, load]);
  useEffect(() => () => { if (qr) URL.revokeObjectURL(qr); }, [qr]);

  async function run(name: string, fn: () => Promise<unknown>, ok?: string) {
    setBusy(name);
    try { await fn(); if (ok) show({ variant: 'success', title: ok }); await load(); onChange?.(); }
    catch (e) { show({ variant: 'error', title: say(e) }); }
    finally { setBusy(''); }
  }
  async function showQr() {
    try { const r = await apiClient.get(`/service/${callId}/billing/qr.png`, { responseType: 'blob' }); setQr(URL.createObjectURL(r.data as Blob)); }
    catch (e) { show({ variant: 'error', title: say(e) }); }
  }

  if (!b?.enabled) return null;
  const cur = b.currency ?? 'INR';
  const outstanding = b.outstanding ?? 0;
  const lines = b.lines ?? [];
  const coverages = Array.from(new Set(lines.filter(l => l.covered).map(l => l.coverage)));
  const free = b.status === 'NoPaymentRequired';
  const canCollect = canAct && b.status === 'Invoiced' && outstanding > 0;
  const open = b.request && ['Created', 'Sent'].includes(b.request.status);

  return (
    <section className="panel p-4 space-y-4" aria-label="Billing and payment">
      <div className="flex items-center gap-2"><Wallet size={18} /><h2 className="font-semibold">Billing &amp; Payment</h2>
        {b.invoice?.test && <span className="field-tag" data-state="Test">TEST · simulated</span>}</div>

      {closed && (
        <motion.div initial={{ opacity: 0, scale: .96 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 18 }}
          className={'rounded-xl p-4 flex items-center gap-3 ' + (free || b.paymentStatus === 'Paid' ? 'bg-emerald-50 text-emerald-900' : 'bg-sky-50 text-sky-900')}>
          <motion.span initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ delay: .15, type: 'spring' }}><BadgeCheck size={34} /></motion.span>
          <div><b>{b.paymentStatus === 'Paid' ? 'Payment received' : free ? (coverages.length ? `Covered under ${coverages.join(' / ')}` : 'Nothing to bill') : 'Service completed'}</b>
            <div className="text-sm">{free ? 'No payment required. The service report is available.' : b.status === 'Invoiced' ? `Outstanding ${money(outstanding, cur)}` : (label[b.status ?? ''] ?? '')}</div></div>
        </motion.div>)}

      <dl className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
        <div><dt className="opacity-70">Service closure</dt><dd className="font-medium">{closed ? 'Closed' : 'Open'}</dd></div>
        <div><dt className="opacity-70">OTP verification</dt><dd className="font-medium">{closed ? 'Verified' : 'Pending'}</dd></div>
        <div><dt className="opacity-70">Coverage</dt><dd className="font-medium">{coverages.length ? coverages.join(', ') : 'None'}</dd></div>
        <div><dt className="opacity-70">Billing status</dt><dd className="font-medium">{label[b.status ?? ''] ?? b.status}</dd></div>
      </dl>

      {b.review && <p role="alert" className="field-error">Held for billing review: {b.review}</p>}
      {b.error && b.status !== 'Invoiced' && <p role="alert" className="field-error">{b.error}</p>}

      {lines.length > 0 && (
        <div className="overflow-x-auto"><table className="billing-table w-full text-sm">
          <thead><tr className="text-left opacity-70"><th>Charge</th><th className="text-right">Qty</th><th>Cover</th><th className="text-right">Amount</th></tr></thead>
          <tbody>{lines.map(l => <tr key={l.id} className={l.covered ? 'opacity-60' : ''}>
            <td>{l.description}{l.problem && <small className="block text-red-600">{l.problem}</small>}</td><td className="text-right">{l.quantity}</td>
            <td>{l.covered ? <span title={l.note ?? ''}>{l.coverage}</span> : 'Billable'}</td><td className="text-right">{l.covered ? '—' : money(l.amount + l.taxAmount, cur)}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={3} className="text-right opacity-70">Subtotal</td><td className="text-right">{money(b.subtotal, cur)}</td></tr>
            <tr><td colSpan={3} className="text-right opacity-70">Tax</td><td className="text-right">{money(b.tax, cur)}</td></tr>
            <tr className="font-semibold"><td colSpan={3} className="text-right">Payable</td><td className="text-right">{money(b.total, cur)}</td></tr></tfoot></table></div>)}

      {b.invoice && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
          <div><dt className="opacity-70">Sales Invoice</dt><dd className="font-semibold">{b.invoice.docEntry ? <Link className="underline" to={`/sales/invoices/${b.invoice.docEntry}`}>{b.invoice.reference}</Link> : b.invoice.reference}</dd></div>
          <div><dt className="opacity-70">Invoice date</dt><dd>{b.invoice.date ? new Date(b.invoice.date).toLocaleDateString() : '—'}</dd></div>
          <div><dt className="opacity-70">Invoice total</dt><dd>{money(b.invoice.total ?? b.total, cur)}</dd></div>
          <div><dt className="opacity-70">Received</dt><dd>{money(b.received, cur)}</dd></div>
          <div><dt className="opacity-70">Outstanding</dt><dd className="font-semibold">{money(outstanding, cur)} · {label[b.paymentStatus ?? ''] ?? b.paymentStatus}</dd></div>
        </div>)}

      <div className="flex flex-wrap gap-2 items-center">
        {b.invoice?.docEntry && <Link className="btn-secondary" to={`/sales/invoices/${b.invoice.docEntry}`}><FileText size={15} /> View Sales Invoice</Link>}
        {b.invoice && <button className="btn-secondary" onClick={() => void openReport(`/service/${callId}/billing/invoice.pdf`, true).catch(e => show({ variant: 'error', title: say(e) }))}><Download size={15} /> Invoice PDF</button>}
        {canCollect && (b.modes?.length ?? 0) > 1 && <select className="ctl !w-auto" aria-label="Payment mode" value={mode} onChange={e => setMode(e.target.value)}>{b.modes!.map(m => <option key={m}>{m}</option>)}</select>}
        {canCollect && ['Test', 'UpiQr', 'Gateway'].includes(mode) && <button className="btn-primary" disabled={!!busy}
          onClick={() => void run('pay', () => apiClient.post(`/service/${callId}/billing/pay`, { mode }).then(showQr), 'Payment request sent to the customer')}><Send size={15} /> {busy === 'pay' ? 'Preparing…' : 'Initiate payment'}</button>}
        {open && <button className="btn-secondary" onClick={() => void showQr()}><QrCode size={15} /> View payment QR</button>}
        {open && canAct && <button className="btn-secondary" disabled={!!busy} onClick={() => void run('resend', () => apiClient.post(`/service/${callId}/billing/resend`), 'Message queued again')}>Resend WhatsApp</button>}
        {b.invoice && <button className="btn-secondary" onClick={() => void run('refresh', async () => undefined)}><RefreshCw size={15} /> Refresh payment status</button>}
        {canApprove && ['Failed', 'InvoicePending'].includes(b.status ?? '') && <button className="btn-secondary" disabled={!!busy} onClick={() => void run('retry', () => apiClient.post(`/service/${callId}/billing/invoice/retry`), 'Invoice retried')}>Retry invoice</button>}
        {canApprove && closed && ['ReviewRequired', 'Failed', 'InvoicePending'].includes(b.status ?? '') && <button className="btn-secondary" disabled={!!busy} onClick={() => void run('recalc', () => apiClient.post(`/service/${callId}/billing/recalculate`), 'Billing recalculated')}><ShieldCheck size={15} /> Recalculate</button>}
      </div>

      {b.message && open && <p className="text-sm opacity-80">WhatsApp payment request: <b>{b.message.status}</b></p>}
      {qr && open && <div className="flex items-center gap-4"><img src={qr} alt="Payment QR" className="h-44 w-44 rounded-lg border bg-white p-2" /><div className="text-sm"><b>{money(b.request?.amount, cur)}</b><br />Scan to pay{b.request?.link ? <><br /><small className="break-all opacity-70">{b.request.link}</small></> : null}</div></div>}

      {canCollect && b.modes?.some(m => m === 'Cash' || m === 'UpiQr') && (
        <details className="rounded-lg border p-3"><summary>Record cash or a direct UPI transfer (needs accounts verification)</summary>
          <form className="grid md:grid-cols-4 gap-2 mt-2" onSubmit={e => { e.preventDefault(); void run('manual', () => apiClient.post(`/service/${callId}/billing/payments/record`, { mode: manual.mode, amount: Number(manual.amount), reference: manual.reference }), 'Recorded. Accounts must verify it.'); }}>
            <select className="ctl" value={manual.mode} onChange={e => setManual({ ...manual, mode: e.target.value })}><option>Cash</option><option value="UpiQr">UPI transfer</option></select>
            <input className="ctl" type="number" min="0.01" step="0.01" required placeholder="Amount" value={manual.amount} onChange={e => setManual({ ...manual, amount: e.target.value })} />
            <input className="ctl" required maxLength={60} placeholder="Receipt / UTR reference" value={manual.reference} onChange={e => setManual({ ...manual, reference: e.target.value })} />
            <button className="btn-secondary" disabled={!!busy}>Record</button></form></details>)}

      {(b.payments?.length ?? 0) > 0 && (
        <div><h3 className="font-semibold text-sm mb-1">Payments</h3>
          {b.payments!.map(p => <div key={p.id} className="field-log"><div><b>{money(p.amount, cur)}</b> · {p.provider}<small>{p.status}{p.receiptNo ? ` · ${p.receiptNo}` : ''}{p.incomingPayment ? ` · ${p.incomingPayment}` : ''} · {new Date(p.createdAt + 'Z').toLocaleString()}</small></div>
            <div className="flex gap-2">
              {p.incomingPaymentDocEntry && <Link className="btn-secondary" to={`/sales/payments/${p.incomingPaymentDocEntry}`}>View Incoming Payment</Link>}
              {p.status === 'Verified' && <button className="btn-secondary" onClick={() => void openReport(`/service/billing/receipts/${p.id}.pdf`, true).catch(e => show({ variant: 'error', title: say(e) }))}>Receipt</button>}
              {canApprove && p.status === 'AwaitingVerification' && <>
                <button className="btn-primary" onClick={() => void run('v' + p.id, () => apiClient.post(`/service/billing/payments/${p.id}/verify`), 'Payment verified')}>Verify</button>
                <button className="btn-secondary" onClick={() => void run('r' + p.id, () => apiClient.post(`/service/billing/payments/${p.id}/reject`), 'Payment rejected')}>Reject</button></>}
            </div></div>)}</div>)}
    </section>
  );
}
