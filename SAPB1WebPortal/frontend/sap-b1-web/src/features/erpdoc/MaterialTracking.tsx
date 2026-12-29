import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { erp } from '../../api/erp';
import { erpDocPath } from './erpModules';
import { apiClient } from '../../api/client';
import { erpError } from '../../api/erp';
import { Alert } from './ui';
import './MaterialTracking.css';

type Material = { item: string; description: string; warehouse: string; operation: string; uom: string; required: string; transferred: string; consumed: string };
type Tracking = { skipTransfer: boolean; transferAgainst: string; rows: Material[] };
const number = (s: string) => s === '' || s == null || !Number.isFinite(Number(s)) ? null : Number(s);
const fmt = (n: number | null) => n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 6 });

export default function MaterialTracking({ order }: { order: string }) {
  const [data, setData] = useState<Tracking>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(''); setData(undefined);
    apiClient.get('/erp/manufacturing/material-tracking', { params: { name: order } })
      .then(r => { if (active) setData(r.data.data as Tracking); })
      .catch(e => { if (active) setError(erpError(e)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [order, refresh]);
  const [entries, setEntries] = useState<Record<string, string>[]>([]);
  const [entryError, setEntryError] = useState('');
  const [entryMore, setEntryMore] = useState(false);
  const [entryLimit, setEntryLimit] = useState(50);
  useEffect(() => {
    let active = true;
    setEntryError(''); setEntries([]);
    erp.list('Stock Entry', { columns: ['name', 'purpose', 'docstatus', 'status'], filters: [['work_order', '=', order], ['docstatus', '!=', '2']], orderBy: 'creation desc', start: 0, size: entryLimit })
      .then(page => { if (active) { setEntries(page.rows.map(r => r.fields)); setEntryMore(page.more); } })
      .catch(e => { if (active) setEntryError(erpError(e)); });
    return () => { active = false; };
  }, [order, refresh, entryLimit]);
  const rows = data?.rows ?? [];
  const pending = (r: Material) => {
    const req = number(r.required), moved = number(r.transferred);
    return data?.skipTransfer || req == null || moved == null ? null : Math.max(0, req - moved);
  };
  return <div className="material-tracking">
    <header><div><h3>Material Tracking</h3><p>Work Order {order}</p></div>
      <button type="button" className="doc-secondary" disabled={loading} onClick={() => setRefresh(n => n + 1)}><RefreshCw size={14} /> Refresh</button></header>
    {loading && <p role="status">Loading material quantities…</p>}
    {error && <Alert>{error}</Alert>}
    {data && <>
      <p className="material-note">Transfer against: <b>{data.transferAgainst || 'Work Order'}</b>. Quantities are reported by AITS Portal for each required item. Refresh after submitting stock entries.</p>
      {data.skipTransfer && <Alert tone="info">This Work Order skips material transfer.</Alert>}
      <div className="material-table"><table><thead><tr><th>Item</th><th>Source warehouse</th><th>Operation</th><th>Required</th><th>Transferred</th><th>Consumed</th><th>Pending transfer</th><th>UOM</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}><td><b>{r.item}</b><small>{r.description}</small></td><td>{r.warehouse || '—'}</td><td>{r.operation || '—'}</td>
          <td>{fmt(number(r.required))}</td><td>{fmt(number(r.transferred))}</td><td>{fmt(number(r.consumed))}</td>
          <td><span className={pending(r) != null && pending(r)! > 0 ? 'material-pending' : ''}>{data.skipTransfer ? 'Skipped' : fmt(pending(r))}</span></td><td>{r.uom || '—'}</td>
        </tr>)}</tbody></table></div>
      {!rows.length && <p>No required items were returned.</p>}
      <section className="material-entry-list">
        <h4>Linked Stock Entries</h4>
        <p className="material-note">Review existing drafts and submitted entries before creating another.</p>
        {entryError && <Alert>{entryError}</Alert>}
        {!entryError && entries.length === 0 && <p className="material-note">No linked entries returned.</p>}
        {entries.map(e => <div key={e.name}><Link to={erpDocPath('Stock Entry', e.name)}>{e.name}</Link>
          <span>{e.purpose}</span><b>{e.docstatus === '1' ? 'Submitted' : e.docstatus === '0' ? 'Draft' : e.status || 'Unknown'}</b></div>)}
        {entryMore && <button type="button" className="doc-secondary" onClick={() => setEntryLimit(n => n + 50)}>Show more</button>}
      </section>
      <p className="material-note">Pending transfer = required minus transferred, with a minimum of zero. A dash means AITS Portal did not return the quantity. Check linked Job Cards for operation-level transfers.</p>
    </>}
  </div>;
}
