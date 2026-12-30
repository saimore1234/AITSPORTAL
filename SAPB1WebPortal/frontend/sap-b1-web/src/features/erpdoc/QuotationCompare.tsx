import './rfq-list.css';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { erp, erpError, canDo, type SiteInfo } from '../../api/erp';
import { Alert, Empty, Skeleton, StatusBadge, fmtDate, money } from './ui';
import { erpDocPath } from './erpModules';

type Q = { key: string; label: string; supplier: string; date: string; status: string; currency?: string; total: number; to: string; items: { code: string; name: string; qty: number; rate: number; amount: number; lead?: number }[] };
type Row = { key: string; source: 'ERPNext' | 'Portal'; id: string; label: string; supplier: string; date: string; status: string; total: number; currency?: string };
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

/** Side-by-side supplier quotation comparison (AITS Portal Supplier Quotations and portal purchase-quotation drafts). Reads only. */
export default function QuotationCompare() {
  const [site, setSite] = useState<SiteInfo>();
  const [rows, setRows] = useState<Row[]>();
  const [picked, setPicked] = useState<string[]>([]);
  const [quotes, setQuotes] = useState<Q[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const s = await erp.site(); setSite(s);
        const out: Row[] = [];
        if (s.enabled && s.mode !== 'PortalOnly' && s.mode !== 'Sap' && canDo(s, 'Purchasing', 'read')) {
          const r = await erp.list('Supplier Quotation', { columns: ['name', 'supplier_name', 'transaction_date', 'grand_total', 'status', 'currency', 'docstatus'], filters: [['docstatus', '<', '2']], orderBy: 'modified desc', start: 0, size: 40 });
          r.rows.forEach((x) => out.push({ key: 'e:' + x.fields.name, source: 'ERPNext', id: x.fields.name, label: x.fields.name, supplier: x.fields.supplier_name, date: x.fields.transaction_date, status: x.fields.status, total: n(x.fields.grand_total), currency: x.fields.currency }));
        }
        const d = await apiClient.get<{ id: number; kind: string; payload: string }[]>('/portal-documents/purchase');
        d.data.filter((x) => x.kind === 'quotations').forEach((x) => {
          try { const p = JSON.parse(x.payload); out.push({ key: 'p:' + x.id, source: 'Portal', id: String(x.id), label: `Draft #${x.id}`, supplier: p.cardName || p.cardCode || '', date: p.docDate || '', status: 'Draft', currency: p.docCurrency,
            total: (p.lines ?? []).reduce((t: number, l: { quantity: number; unitPrice: number; discountPercent: number }) => t + n(l.quantity) * n(l.unitPrice) * (1 - n(l.discountPercent) / 100), 0) }); } catch { /* skip */ }
        });
        setRows(out);
      } catch (e) { setError(erpError(e)); }
    })();
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      setBusy(true);
      try {
        const out: Q[] = [];
        for (const k of picked) {
          const r = rows?.find((x) => x.key === k); if (!r) continue;
          if (r.source === 'ERPNext') {
            const d = (await erp.doc('Supplier Quotation', r.id)).doc as Record<string, unknown> & { items?: Record<string, unknown>[] };
            out.push({ key: k, label: r.label, supplier: r.supplier, date: r.date, status: r.status, currency: r.currency, total: r.total, to: erpDocPath('Supplier Quotation', r.id),
              items: (d.items ?? []).map((i) => ({ code: String(i.item_code), name: String(i.item_name ?? ''), qty: n(i.qty), rate: n(i.rate), amount: n(i.amount), lead: i.lead_time_days == null ? undefined : n(i.lead_time_days) })) });
          } else {
            const d = await erp.draft(Number(r.id));
            out.push({ key: k, label: r.label, supplier: r.supplier, date: r.date, status: 'Draft', currency: r.currency, total: r.total, to: `/erp/draft/${r.id}`,
              items: d.payload.lines.map((l) => ({ code: l.itemCode, name: '', qty: n(l.quantity), rate: n(l.unitPrice), amount: n(l.quantity) * n(l.unitPrice) * (1 - n(l.discountPercent) / 100) })) });
          }
        }
        if (live) setQuotes(out);
      } catch (e) { if (live) setError(erpError(e)); } finally { if (live) setBusy(false); }
    })();
    return () => { live = false; };
  }, [picked, rows]);

  const items = useMemo(() => { const m = new Map<string, { name: string; qty: number }>(); quotes.forEach((q) => q.items.forEach((i) => { if (!m.has(i.code)) m.set(i.code, { name: i.name, qty: i.qty }); })); return [...m.entries()]; }, [quotes]);
  const best = useMemo(() => {
    const m = new Map<string, number>();
    items.forEach(([code]) => { const rates = quotes.map((q) => q.items.find((i) => i.code === code)?.rate).filter((r): r is number => !!r && r > 0); if (rates.length) m.set(code, Math.min(...rates)); });
    return m;
  }, [items, quotes]);
  const full = quotes.filter((q) => items.every(([c]) => q.items.some((i) => i.code === c)));
  const lowest = full.length ? full.reduce((a, b) => (b.total < a.total ? b : a)) : undefined;
  const shown = (rows ?? []).filter((r) => !filter || `${r.label} ${r.supplier}`.toLowerCase().includes(filter.toLowerCase()));
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : p.length >= 6 ? p : [...p, k]));

  return (
    <div className="ed-page quotation-compare">
      <header className="ed-head"><div className="ed-title"><h1>Supplier Quotation Comparison</h1><span className="ed-number">pick 2 to 6 quotations</span></div></header>
      {error && <Alert>{error}</Alert>}
      {!rows ? <Skeleton rows={5} /> : rows.length === 0 ? <Empty title="No supplier quotations">Create supplier quotations (portal or AITS Portal) to compare them here.</Empty> : (
        <>
          <input className="input-field" type="search" placeholder="Filter by supplier or number" aria-label="Filter quotations" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="ed-grid-scroll" style={{ maxHeight: 260 }}><table className="ed-list"><thead><tr><th aria-label="Select" /><th>Quotation</th><th>Supplier</th><th>Date</th><th>Total</th><th>Status</th><th>Source</th></tr></thead>
            <tbody>{shown.map((r) => <tr key={r.key}><td><input type="checkbox" aria-label={`Compare ${r.label}`} checked={picked.includes(r.key)} disabled={!picked.includes(r.key) && picked.length >= 6} onChange={() => toggle(r.key)} /></td>
              <td>{r.label}</td><td>{r.supplier || '—'}</td><td>{fmtDate(r.date)}</td><td data-num>{money(r.total, r.currency)}</td><td><StatusBadge status={r.status} /></td><td>{r.source}</td></tr>)}</tbody></table></div>
        </>
      )}
      {picked.length === 1 && <Alert tone="info" role="status">Pick at least one more quotation to compare.</Alert>}
      {busy && <Skeleton rows={3} />}
      {quotes.length >= 2 && !busy && (
        <>
          {lowest ? <Alert tone="ok" role="status">Lowest total among quotations that cover every item: <b>{lowest.supplier || lowest.label}</b> ({money(lowest.total, lowest.currency)}).</Alert> : <Alert tone="warn" role="status">No single quotation covers every item. Compare line by line.</Alert>}
          <div className="ed-grid-scroll"><table className="ed-cmp"><thead><tr><th>Item</th><th>Qty</th>{quotes.map((q) => <th key={q.key}><Link to={q.to}>{q.supplier || q.label}</Link><br /><small>{q.label} · {fmtDate(q.date)}</small></th>)}</tr></thead>
            <tbody>
              {items.map(([code, it]) => <tr key={code}><td><b>{code}</b><br /><small>{it.name}</small></td><td data-num>{it.qty}</td>
                {quotes.map((q) => { const i = q.items.find((x) => x.code === code); return <td key={q.key} data-num data-best={i && best.get(code) === i.rate ? 'true' : undefined}>{i ? <>{money(i.rate)}{i.lead != null && <><br /><small>{i.lead} d lead</small></>}</> : <span className="ed-muted">not quoted</span>}</td>; })}</tr>)}
              <tr className="ed-cmp-total"><td colSpan={2}>Document total</td>{quotes.map((q) => <td key={q.key} data-num data-best={lowest?.key === q.key ? 'true' : undefined}>{money(q.total, q.currency)}</td>)}</tr>
            </tbody></table></div>
          <p className="ed-muted">Green marks the lowest rate per item and the lowest complete total. To order, open a quotation and use Create ▸ Purchase Order.</p>
        </>
      )}
    </div>
  );
}
