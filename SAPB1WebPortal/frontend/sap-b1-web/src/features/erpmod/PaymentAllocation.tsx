import { useEffect, useRef, useState } from 'react';
import { Wand2, RefreshCw } from 'lucide-react';
import { insights, erpError, type Outstanding } from '../../api/erp';
import { Alert, fmtDate, money } from '../erpdoc/ui';

type Row = Record<string, unknown>;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Payment Entry allocation: loads the party's open invoices from AITS Portal (read only), lets the user allocate the paid amount
 * across several invoices (partial payments allowed) and shows what stays unallocated (an advance on account).
 */
export function PaymentAllocation({ vals, setVal, rows, readOnly }: { vals: Record<string, unknown>; setVal: (k: string, v: unknown) => void; rows: Row[]; readOnly: boolean }) {
  const partyType = String(vals.party_type ?? ''); const party = String(vals.party ?? ''); const type = String(vals.payment_type ?? '');
  const [open, setOpen] = useState<Outstanding[]>();
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const context = JSON.stringify([vals.company, partyType, party, type, vals.party_account_currency]);
  const previous = useRef(context);
  const request = useRef(0);
  const paid = Math.max(0, Number(type === 'Pay' ? vals.received_amount : vals.paid_amount) || 0);
  const currency = String(vals.party_account_currency ?? '');
  useEffect(() => {
    if (previous.current === context) return;
    previous.current = context;
    request.current++;
    setOpen(undefined); setBusy(false); setError('');
    // Existing invoice references belong to the previous party/account context.
    if (rows.length) setVal('references', []);
  }, [context, rows, setVal]);
  useEffect(() => () => { request.current++; }, []);
  const alloc = (name: string) => Number(rows.find((r) => r.reference_name === name)?.allocated_amount ?? 0) || 0;
  const allocated = r2(rows.reduce((s, r) => s + (Number(r.allocated_amount) || 0), 0));
  const unallocated = r2(paid - allocated);
  const ready = (partyType === 'Customer' || partyType === 'Supplier') && party && (type === 'Receive' || type === 'Pay');

  async function load() {
    const id = ++request.current;
    setBusy(true); setError('');
    try {
      const result = await insights.outstanding(partyType, party, type);
      if (id === request.current) setOpen(result.rows);
    } catch (e) {
      if (id === request.current) { setError(erpError(e)); setOpen(undefined); }
    } finally { if (id === request.current) setBusy(false); }
  }
  const eligible = (open ?? []).filter(o => !currency || !o.currency || o.currency === currency);
  function write(next: Record<string, number>) {
    if (!open) return;
    const names = new Set(eligible.map(o => o.name));
    const preserved = rows.filter(r => !names.has(String(r.reference_name)));
    const lines = eligible.filter((o) => (next[o.name] ?? 0) > 0).map((o) => ({
      reference_doctype: o.type, reference_name: o.name, due_date: o.dueDate || undefined, total_amount: o.total, outstanding_amount: o.outstanding, allocated_amount: r2(next[o.name]),
    }));
    setVal('references', [...preserved, ...lines]);
  }
  const current = () => Object.fromEntries(eligible.map((o) => [o.name, alloc(o.name)]));
  function setOne(o: Outstanding, v: number) {
    const available = Math.max(0, r2(paid - allocated + alloc(o.name)));
    write({ ...current(), [o.name]: Math.max(0, Math.min(o.outstanding, available, r2(v))) });
  }
  function auto() {
    // oldest invoice first, until the paid amount is used up; the remainder stays unallocated
    const names = new Set(eligible.map(o => o.name));
    let left = paid - rows.filter(r => !names.has(String(r.reference_name))).reduce((s,r) => s + (Number(r.allocated_amount) || 0), 0);
    const next: Record<string, number> = {};
    [...eligible].sort((a, b) => (a.dueDate || a.date).localeCompare(b.dueDate || b.date)).forEach((o) => { const a = Math.min(o.outstanding, Math.max(0, left)); next[o.name] = r2(a); left = r2(left - a); });
    write(next);
  }

  return (
    <div className="ed-section" data-testid="payment-allocation">
      <div className="ed-section-h" style={{ cursor: 'default' }}>
        <b>Allocate to invoices</b>
        <span className="ed-muted" style={{ fontSize: 12 }}>Paid {money(paid)} · Allocated {money(allocated)} · <b style={{ color: unallocated < 0 ? '#b91c1c' : undefined }}>{unallocated < 0 ? 'Over-allocated' : 'Unallocated'} {money(Math.abs(unallocated))}</b></span>
      </div>
      <div className="ed-section-b">
        {!ready && <p className="ed-muted">Choose the payment type, party type and party to list their open invoices.</p>}
        {ready && !readOnly && (
          <div className="ed-add" style={{ marginTop: 0 }}>
            <button className="btn btn-secondary" onClick={load} disabled={busy}><RefreshCw size={14} className={busy ? 'ed-spin' : ''} /> {open ? 'Reload' : 'Get'} outstanding invoices</button>
            {open && <button className="btn btn-secondary" onClick={auto} disabled={paid <= 0}><Wand2 size={14} /> Auto-allocate (oldest first)</button>}
          </div>
        )}
        {error && <Alert>{error}</Alert>}
        {open && open.length === 0 && <p className="ed-muted">No open invoices for {party}. The whole amount will stay unallocated (an advance).</p>}
        {open && open.length > 0 && (
          <div className="ed-grid-scroll" style={{ marginTop: 8 }}>
            <table className="ed-cmp"><thead><tr><th>Invoice</th><th>Date</th><th>Due</th><th style={{ textAlign: 'right' }}>Invoice total</th><th style={{ textAlign: 'right' }}>Outstanding</th><th style={{ textAlign: 'right' }}>Allocate</th></tr></thead>
              <tbody>{eligible.map((o) => (
                <tr key={o.name}><td>{o.name}</td><td>{fmtDate(o.date)}</td><td>{fmtDate(o.dueDate)}</td><td style={{ textAlign: 'right' }}>{money(o.total, o.currency)}</td><td style={{ textAlign: 'right' }}>{money(o.outstanding, o.currency)}</td>
                  <td style={{ textAlign: 'right' }}><input aria-label={`Allocate to ${o.name}`} className="input" type="number" min={0} max={o.outstanding} step="0.01" style={{ width: 110, textAlign: 'right' }} disabled={readOnly} value={alloc(o.name) || ''} onChange={(e) => setOne(o, Number(e.target.value))} /></td></tr>
              ))}</tbody></table>
          </div>
        )}
        {open && eligible.length < open.length && <Alert tone="warn">Invoices in a different currency are excluded from allocation here.</Alert>}
        {unallocated < 0 && <Alert>The allocated amount is more than the amount paid. Reduce the allocation or increase the payment.</Alert>}
      </div>
    </div>
  );
}
