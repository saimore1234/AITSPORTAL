import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { errorMessage } from './Items';

type Stock = { itemId: number; itemCode: string; description: string; uom: string; warehouse: string | null; stock: number | null; received: number | null; issued: number | null; returned: number | null; price: number | null };
type Move = { id: number; type: string; quantity: number; warehouse: string; number: string | null; note: string | null; createdBy: string; createdAt: string };
type UsageRow = { number: string; visitDate: string; customer: string; site: string; serial: string; source: string; itemCode: string; description: string; net: number; oldSerial: string | null; newSerial: string | null; reason: string; coverage: string; chargeable: boolean; amount: number | null };
type Summary = { source: string; itemCode: string; description: string; issued: number; returned: number; net: number; coveredQty: number; chargeableQty: number; chargeableAmount: number };
type Customer = { id: number; name: string };
const key = () => (crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 32);

/** Portal stock (received, issued, returned), spare usage across visits with portal and SAP items kept apart, and a customer's replacement history. */
export default function SpareParts() {
  const [tab, setTab] = useState<'stock' | 'usage' | 'history'>('stock');
  const [stock, setStock] = useState<Stock[]>([]);
  const [moves, setMoves] = useState<{ item: Stock; rows: Move[] } | null>(null);
  const [usage, setUsage] = useState<{ rows: UsageRow[]; summary: Summary[]; totals: { net: number; coveredQty: number; chargeableQty: number; chargeableAmount: number } } | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [history, setHistory] = useState<Record<string, unknown>[]>([]);
  const [masters, setMasters] = useState(false);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const loadStock = useCallback(() => { apiClient.get('/service/stock', { params: { q } }).then(r => { setStock(r.data.data.rows); setError(''); }).catch(e => setError(errorMessage(e))); }, [q]);
  useEffect(loadStock, [loadStock]);
  useEffect(() => {
    apiClient.get('/service/access').then(r => setMasters(!!r.data.data.masters)).catch(() => undefined);
    apiClient.get('/service').then(r => setCustomers((r.data.data.customers ?? []).map((c: Customer) => ({ id: c.id, name: c.name })))).catch(() => undefined);
  }, []);
  const loadUsage = useCallback((from?: string, to?: string, source?: string, customerId?: string) => {
    apiClient.get('/service/reports/spares', { params: { from: from || undefined, to: to || undefined, source: source || undefined, customerId: customerId || undefined } })
      .then(r => { setUsage(r.data.data); setError(''); }).catch(e => setError(errorMessage(e)));
  }, []);
  useEffect(() => { if (tab === 'usage' && !usage) loadUsage(); }, [tab, usage, loadUsage]);

  async function receive(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget); const form = e.currentTarget;
    try {
      const r = await apiClient.post('/service/stock/receipts', { itemId: Number(f.get('itemId')), warehouse: String(f.get('warehouse') || 'SVC'), quantity: Number(f.get('quantity')), unitCost: f.get('unitCost') ? Number(f.get('unitCost')) : null, note: String(f.get('note') || '') || null, requestKey: key() });
      setOk(`Received. Balance now ${r.data.data.balance}.`); setError(''); form.reset(); loadStock();
    } catch (err) { setError(errorMessage(err)); setOk(''); }
  }
  async function openMoves(item: Stock) {
    try { const r = await apiClient.get('/service/stock/movements', { params: { itemId: item.itemId } }); setMoves({ item, rows: r.data.data }); } catch (err) { setError(errorMessage(err)); }
  }
  const items = Array.from(new Map(stock.map(s => [s.itemId, s])).values());
  return (
    <ServicePage title="Spare parts" subtitle="Portal stock and usage; SAP items are read-only" trail={['Items']}>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      {ok && <p role="status" className="text-sm">{ok}</p>}
      <div role="tablist" className="flex gap-2">
        {([['stock', 'Portal stock'], ['usage', 'Usage report'], ['history', 'Customer replacements']] as const).map(([k, l]) =>
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === 'stock' && <>
        {masters && <form className="panel p-4 space-y-3" onSubmit={e => void receive(e)}>
          <h3 className="font-semibold">Receive portal stock</h3>
          <div className="field-grid">
            <label>Item<select name="itemId" className="ctl" required>{items.map(i => <option key={i.itemId} value={i.itemId}>{i.itemCode} · {i.description}</option>)}</select></label>
            <label>Warehouse<input name="warehouse" className="ctl" defaultValue="SVC" maxLength={10} /></label>
            <label>Quantity<input name="quantity" type="number" min="0.001" step="0.001" required className="ctl" /></label>
            <label>Unit cost<input name="unitCost" type="number" min="0" step="0.01" className="ctl" /></label>
            <label>Note<input name="note" maxLength={200} className="ctl" /></label>
            <button className="btn-primary self-end">Receive</button>
          </div>
          <small>Only portal items can be received here. Stock of SAP items is received in SAP.</small>
        </form>}
        <label>Search<input className="ctl" value={q} onChange={e => setQ(e.target.value)} placeholder="Code or name" /></label>
        <section className="panel p-0 overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left"><th className="p-3">Source</th><th>Code</th><th>Item</th><th>Warehouse</th><th className="text-right">Received</th><th className="text-right">Issued</th><th className="text-right">Returned</th><th className="text-right p-3">On hand</th></tr></thead>
          <tbody>{stock.map(s => <tr key={`${s.itemId}|${s.warehouse}`} className="border-t cursor-pointer" onClick={() => void openMoves(s)}>
            <td className="p-3">Portal</td><td>{s.itemCode}</td><td>{s.description}</td><td>{s.warehouse ?? '—'}</td>
            <td className="text-right">{s.received ?? 0}</td><td className="text-right">{s.issued ?? 0}</td><td className="text-right">{s.returned ?? 0}</td><td className="text-right p-3 font-medium">{s.stock ?? 0}</td></tr>)}
            {stock.length === 0 && <tr><td colSpan={8} className="p-6 text-center opacity-70">No portal items yet. Create one under Service → Items; it appears here at once.</td></tr>}</tbody>
        </table></section>
        {moves && <section className="panel p-4 space-y-2"><div className="field-title"><h3 className="font-semibold">{moves.item.itemCode} · movements</h3><button className="btn-secondary" onClick={() => setMoves(null)}>Close</button></div>
          <table className="w-full text-sm"><thead><tr className="text-left"><th>When</th><th>Type</th><th className="text-right">Qty</th><th>Warehouse</th><th>Ticket</th><th>By</th></tr></thead>
            <tbody>{moves.rows.map(m => <tr key={m.id} className="border-t"><td>{m.createdAt.slice(0, 16).replace('T', ' ')}</td><td>{m.type}</td><td className="text-right">{m.quantity}</td><td>{m.warehouse}</td><td>{m.number ?? '—'}</td><td>{m.createdBy}</td></tr>)}</tbody></table></section>}
      </>}

      {tab === 'usage' && <>
        <form className="panel p-4" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); loadUsage(String(f.get('from')), String(f.get('to')), String(f.get('source')), String(f.get('customerId'))); }}>
          <div className="field-grid">
            <label>From<input type="date" name="from" className="ctl" /></label><label>To<input type="date" name="to" className="ctl" /></label>
            <label>Source<select name="source" className="ctl"><option value="">Both</option><option>Portal</option><option>SAP</option></select></label>
            <label>Customer<select name="customerId" className="ctl"><option value="">All</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <button className="btn-primary self-end">Show</button>
          </div>
        </form>
        {usage && <>
          <p><b>{usage.totals.net}</b> used · <b>{usage.totals.coveredQty}</b> covered · <b>{usage.totals.chargeableQty}</b> chargeable · chargeable amount <b>{usage.totals.chargeableAmount.toFixed(2)}</b></p>
          <section className="panel p-0 overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left"><th className="p-3">Source</th><th>Code</th><th>Item</th><th className="text-right">Issued</th><th className="text-right">Returned</th><th className="text-right">Net used</th><th className="text-right">Covered</th><th className="text-right">Chargeable</th><th className="text-right p-3">Amount</th></tr></thead>
            <tbody>{usage.summary.map(s => <tr key={s.source + s.itemCode} className="border-t"><td className="p-3">{s.source}</td><td>{s.itemCode}</td><td>{s.description}</td><td className="text-right">{s.issued}</td><td className="text-right">{s.returned}</td>
              <td className="text-right">{s.net}</td><td className="text-right">{s.coveredQty}</td><td className="text-right">{s.chargeableQty}</td><td className="text-right p-3">{s.chargeableAmount.toFixed(2)}</td></tr>)}
              {usage.summary.length === 0 && <tr><td colSpan={9} className="p-6 text-center opacity-70">No parts used in this period.</td></tr>}</tbody>
          </table></section>
          <section className="panel p-0 overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left"><th className="p-3">Ticket</th><th>Date</th><th>Customer</th><th>Machine</th><th>Part</th><th>Serials</th><th>Cover</th></tr></thead>
            <tbody>{usage.rows.map((r, i) => <tr key={i} className="border-t"><td className="p-3">{r.number}</td><td>{r.visitDate.slice(0, 10)}</td><td>{r.customer}</td><td>{r.serial}</td><td>{r.description} ({r.source})</td>
              <td>{r.oldSerial ? `${r.oldSerial} → ${r.newSerial}` : '—'}</td><td>{r.chargeable ? 'Chargeable' : r.coverage}</td></tr>)}</tbody>
          </table></section>
        </>}
      </>}

      {tab === 'history' && <>
        <label>Customer<select className="ctl" defaultValue="" onChange={e => { if (!e.target.value) { setHistory([]); return; } apiClient.get(`/service/customers/${e.target.value}/replacements`).then(r => { setHistory(r.data.data); setError(''); }).catch(err => setError(errorMessage(err))); }}>
          <option value="">Choose a customer</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <section className="panel p-0 overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left"><th className="p-3">Date</th><th>Ticket</th><th>Machine</th><th>Part</th><th className="text-right">Qty</th><th>Old → new serial</th><th>Reason</th><th>Cover</th></tr></thead>
          <tbody>{history.map((h, i) => <tr key={i} className="border-t"><td className="p-3">{String(h.visitDate).slice(0, 10)}</td><td>{String(h.number)}</td><td>{String(h.serial)}</td><td>{String(h.description)} ({String(h.source)})</td>
            <td className="text-right">{String(h.net)}</td><td>{h.oldSerial ? `${h.oldSerial} → ${h.newSerial}` : '—'}</td><td>{String(h.reason)}</td><td>{h.chargeable ? 'Chargeable' : String(h.coverage)}</td></tr>)}
            {history.length === 0 && <tr><td colSpan={8} className="p-6 text-center opacity-70">Choose a customer to see every part fitted to their machines.</td></tr>}</tbody>
        </table></section>
      </>}
    </ServicePage>
  );
}
