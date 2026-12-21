import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { errorMessage } from './Items';

type Order = { source: 'Portal' | 'SAP'; key: number; number: string; orderRef: string; date: string; status: string; customerPo: string | null; total: number | null; lines: number };
type Customer = { id: number; name: string; active?: boolean };
type Line = { line: number; itemCode: string; description: string; uom: string | null; quantity: number; unitPrice: number; serviceItemId: number | null };

/** A customer's sales orders for Service: real SAP orders (read-only) and any earlier portal orders. New orders are made with the Sales module's own order form. */
export default function ServiceOrders() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customer, setCustomer] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState<{ order: Order; lines: Line[] } | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    apiClient.get('/service').then(r => { setCustomers((r.data.data.customers ?? []).filter((c: Customer) => c.active !== false)); setCanCreate(!!r.data.data.create); }).catch(e => setError(errorMessage(e)));
  }, []);
  const load = useCallback((id: string) => {
    setOrders([]); setOpen(null); setNote('');
    if (!id) return;
    apiClient.get('/service/orders/lookup', { params: { customerId: id } }).then(r => { setOrders(r.data.data.orders); setNote(r.data.data.sapMessage ?? ''); setError(''); }).catch(e => setError(errorMessage(e)));
  }, []);
  useEffect(() => load(customer), [customer, load]);
  async function view(o: Order) {
    try { const r = await apiClient.get(`/service/orders/${o.source}/${o.key}`); setOpen({ order: o, lines: r.data.data.lines }); } catch (e) { setError(errorMessage(e)); }
  }
  async function cancel(o: Order) {
    if (!window.confirm(`Cancel ${o.number}?`)) return;
    try { await apiClient.post(`/service/orders/${o.key}/cancel`); load(customer); } catch (e) { setError(errorMessage(e)); }
  }
  return (
    <ServicePage title="Sales orders for Service" subtitle="Pick a customer to see their real SAP sales orders, then use the order number when registering machines" trail={['Service']}>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      <section className="panel p-4 space-y-3">
        <div className="field-grid">
          <label>Customer<select className="ctl" value={customer} onChange={e => setCustomer(e.target.value)}><option value="">Choose customer</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          {canCreate && <Link className="btn-primary self-end inline-flex items-center gap-2 justify-center" to={customer ? `/sales/orders/new?serviceCustomer=${customer}` : "/sales/orders/new"}><Plus size={16} />New sales order</Link>}
        </div>
        <small>New sales orders are created with the Sales module's order form (series, customer, dates, price list, lines with warehouse, price, discount and tax). SAP numbers the order when it is saved. Saving to SAP is available only when your administrator has switched SAP writes on.</small>
      </section>
      {customer && <section className="panel p-0 overflow-x-auto">
        {note && <p className="p-3 text-sm">{note}</p>}
        <table className="w-full text-sm">
          <thead><tr className="text-left"><th className="p-3">Source</th><th>Order</th><th>Date</th><th>Customer PO</th><th className="text-right">Lines</th><th className="text-right">Total</th><th>Status</th><th /></tr></thead>
          <tbody>{orders.map(o => <tr key={`${o.source}:${o.key}`} className="border-t">
            <td className="p-3">{o.source}</td><td className="font-medium">{o.number}</td><td>{o.date.slice(0, 10)}</td><td>{o.customerPo ?? '—'}</td>
            <td className="text-right">{o.lines}</td><td className="text-right">{(o.total ?? 0).toFixed(2)}</td><td>{o.status}</td>
            <td className="pr-3 text-right space-x-2"><button className="btn-secondary" onClick={() => void view(o)}>Lines</button>{o.source === 'Portal' && o.status === 'Open' && canCreate && <button className="btn-secondary" onClick={() => void cancel(o)}>Cancel</button>}</td></tr>)}
            {orders.length === 0 && <tr><td colSpan={8} className="p-6 text-center opacity-70">No orders found for this customer.</td></tr>}</tbody>
        </table>
      </section>}
      {open && <section className="panel p-4 space-y-2">
        <div className="field-title"><h3 className="font-semibold">{open.order.number} · lines</h3><button className="btn-secondary" onClick={() => setOpen(null)}>Close</button></div>
        <table className="w-full text-sm"><thead><tr className="text-left"><th>Item</th><th>Description</th><th className="text-right">Qty</th><th className="text-right">Price</th><th>Service item</th></tr></thead>
          <tbody>{open.lines.map(l => <tr key={l.line} className="border-t"><td>{l.itemCode}</td><td>{l.description}</td><td className="text-right">{l.quantity}</td><td className="text-right">{l.unitPrice.toFixed(2)}</td><td>{l.serviceItemId ? 'Yes' : 'Not set up'}</td></tr>)}</tbody></table>
        <small>Use order reference <b>{open.order.orderRef}</b> when you register machines for this order.</small>
      </section>}
    </ServicePage>
  );
}
