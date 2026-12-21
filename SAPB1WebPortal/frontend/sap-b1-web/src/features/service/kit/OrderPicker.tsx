import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { apiClient } from '../../../api/client';

type Order = { source: 'Portal' | 'SAP'; key: number; number: string; orderRef: string; date: string; status: string; customerPo: string | null; total: number | null; lines: number };
type Line = { line: number; serviceItemId: number | null; itemCode: string; description: string; quantity: number; unitPrice: number };
const say = (e: unknown) => (isAxiosError(e) ? (e.response?.data as { message?: string } | undefined)?.message : undefined) ?? 'Orders could not be loaded.';

/** Real sales orders for a customer: portal Service orders and SAP orders (read-only), each labelled. Choosing one fills the order reference of the form it sits in; choosing a line fills the item code. */
export function OrderPicker({ customerId, onLine }: { customerId: number; onLine?: (itemCode: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [chosen, setChosen] = useState('');
  useEffect(() => {
    setOrders([]); setLines([]); setChosen(''); setNote('');
    apiClient.get('/service/orders/lookup', { params: { customerId } }).then(r => { setOrders(r.data.data.orders); setNote(r.data.data.sapMessage ?? ''); }).catch(e => setNote(say(e)));
  }, [customerId]);
  const setRef = (ref: string) => { const el = box.current?.closest('form')?.elements.namedItem('orderNo'); if (el instanceof HTMLInputElement) el.value = ref; };
  async function pick(id: string) {
    setChosen(id); setLines([]);
    const o = orders.find(x => `${x.source}:${x.key}` === id);
    if (!o) return;
    setRef(o.orderRef);
    try { const r = await apiClient.get(`/service/orders/${o.source}/${o.key}`); setLines(r.data.data.lines); } catch (e) { setNote(say(e)); }
  }
  return (
    <div ref={box} className="field-box space-y-2">
      <label>Sales order (portal and SAP)
        <select className="ctl" value={chosen} onChange={e => void pick(e.target.value)}>
          <option value="">Choose an order, or type a reference below</option>
          {orders.map(o => <option key={`${o.source}:${o.key}`} value={`${o.source}:${o.key}`}>{o.source} · {o.number} · {o.date.slice(0, 10)} · {o.status}{o.customerPo ? ' · PO ' + o.customerPo : ''}{o.total != null ? ' · ' + o.total.toFixed(2) : ''}</option>)}
        </select>
      </label>
      {note && <small>{note}</small>}
      <small>Order not listed? <Link className="underline" to={`/sales/orders/new?serviceCustomer=${customerId}`} target="_blank">Create a sales order in the Sales module</Link>, then reopen this list.</small>
      {lines.length > 0 && <label>Item on this order
        <select className="ctl" defaultValue="" onChange={e => e.target.value && onLine?.(e.target.value)}>
          <option value="">Choose the item you are registering</option>
          {lines.map(l => <option key={l.line} value={l.itemCode}>{l.itemCode} · {l.description} × {l.quantity}{l.serviceItemId ? '' : ' (not a Service item)'}</option>)}
        </select></label>}
    </div>
  );
}
