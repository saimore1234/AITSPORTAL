import { useCallback, useEffect, useState } from 'react';
import { http, authed, download, say } from './api';

type Pay = { id: number; provider: string; amount: number; status: string; receiptNo: string | null; createdAt: string };
type B = { enabled: boolean; currency?: string; status?: string; invoice?: { reference: string; total: number | null; test: boolean } | null; total?: number; received?: number; outstanding?: number; paymentStatus?: string; payments?: Pay[] };
const money = (n: number | undefined, c = 'INR') => (n ?? 0).toLocaleString('en-IN', { style: 'currency', currency: c });
const words: Record<string, string> = { Unpaid: 'Unpaid', PartlyPaid: 'Partly paid', AwaitingVerification: 'Awaiting verification', Paid: 'Paid', None: 'No payment due' };

/** Payment on a customer's own service call. Payment status is shown separately from the service status. */
export function PaymentCard({ id, number }: { id: number; number: string }) {
  const [b, setB] = useState<B>();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { void http.get(`/customer-portal/tickets/${id}/billing`, authed()).then(r => setB(r.data.data)).catch(() => setB({ enabled: false })); }, [id]);
  useEffect(load, [load]);
  if (!b?.enabled) return null;
  const free = b.status === 'NoPaymentRequired';
  const cur = b.currency ?? 'INR';
  async function pay() {
    setBusy(true); setMsg('');
    try { const r = await http.post(`/customer-portal/tickets/${id}/pay`, null, authed()); window.location.href = r.data.data.link; }
    catch (e) { setMsg(say(e)); } finally { setBusy(false); }
  }
  return (
    <section className="cx-card"><h2>Payment</h2>
      {free ? <p>No payment is required for this service. It is covered under your contract or warranty.</p>
        : !b.invoice ? <p>{b.status === 'PendingApproval' ? 'Your invoice is being approved. Payment will open as soon as it is ready.' : 'Your invoice is being prepared.'}</p>
        : <>
          <div className="cx-kv"><div><span>Invoice</span><b>{b.invoice.reference}</b></div><div><span>Total</span><b>{money(b.invoice.total ?? b.total, cur)}</b></div>
            <div><span>Paid</span><b>{money(b.received, cur)}</b></div><div><span>Outstanding</span><b>{money(b.outstanding, cur)}</b></div>
            <div><span>Payment status</span><b>{words[b.paymentStatus ?? ''] ?? b.paymentStatus}</b></div></div>
          <div className="cx-acts">
            {(b.outstanding ?? 0) > 0 && b.paymentStatus !== 'AwaitingVerification' && <button className="cx-btn" disabled={busy} onClick={() => void pay()}>{busy ? 'Opening…' : 'Pay now'}</button>}
            <button className="cx-btn ghost small" onClick={() => void download(`/customer-portal/tickets/${id}/invoice.pdf`, `invoice-${number}.pdf`).catch(e => setMsg(say(e)))}>Download invoice</button>
          </div>
          {(b.payments?.length ?? 0) > 0 && <><h3 style={{ marginTop: 12 }}>Payment history</h3>
            {b.payments!.map(p => <div key={p.id} className="cx-row"><span>{money(p.amount, cur)} · {p.provider} · {p.status}</span>
              {p.status === 'Verified' && <button className="cx-btn ghost small" onClick={() => void download(`/customer-portal/receipts/${p.id}.pdf`, `receipt-${p.receiptNo}.pdf`).catch(e => setMsg(say(e)))}>Receipt</button>}</div>)}</>}
        </>}
      {msg && <p role="alert" className="cx-error">{msg}</p>}
    </section>
  );
}
