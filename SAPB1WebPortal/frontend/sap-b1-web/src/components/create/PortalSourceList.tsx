import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { erp, erpError, canDo, type SiteInfo } from '../../api/erp';
import { erpDocPath, erpNewPath } from '../../features/erpdoc/erpModules';

export type SourceRow = {
  key: string; number: string; name?: string; date?: string; status?: string;
  detail?: string; to?: string; onOpen?: () => void; erpName?: string;
};
type Props = {
  doctype: string; module: string; portalRows: SourceRow[]; search?: string;
  children: ReactNode; portalLabel?: string; portalPage?: ReactNode;
  filters?: string[][]; masterDrafts?: boolean;
};
const names = ['customer_name','supplier_name','party_name','item_name','title','lead_name','opportunity_from'];
const dates = ['transaction_date','posting_date','modified'];

/** Optional read-only ERP records alongside the existing list. Portal content works independently of ERP availability. */
export default function PortalSourceList({ doctype, module, portalRows, search = '', children, portalLabel = 'Portal', portalPage, filters = [], masterDrafts = false }: Props) {
  const [include, setInclude] = useState(false);
  const [site, setSite] = useState<SiteInfo>();
  const [rows, setRows] = useState<SourceRow[]>([]);
  const [start, setStart] = useState(0);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [availability, setAvailability] = useState('');
  const [query, setQuery] = useState('');
  const [draftRows, setDraftRows] = useState<SourceRow[]>([]);
  const [draftPage, setDraftPage] = useState(0);
  const [draftMore, setDraftMore] = useState(false);
  const [draftError, setDraftError] = useState('');
  const filterKey = JSON.stringify(filters);
  useEffect(() => {
    let live = true;
    erp.site().then(s => { if (live) setSite(s); })
      .catch(e => { if (live) setAvailability(erpError(e)); });
    return () => { live = false; };
  }, [doctype]);
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setStart(0); }, 350);
    return () => clearTimeout(timer);
  }, [search]);
  const allowed = !!site && site.enabled && (site.mode === 'ReadOnly' || site.mode === 'ReadWrite') && canDo(site, module, 'read');
  useEffect(() => { setDraftPage(0); }, [query, doctype]);
  useEffect(() => {
    let live = true;
    setDraftRows([]); setDraftMore(false); setDraftError('');
    if (!masterDrafts || !allowed) return;
    (async () => {
      const page = await erp.localDrafts(doctype, draftPage * 25, 25);
      const local = page.rows.filter(r => r.portalKind === 'erp:' + doctype && !r.erpName);
      const mapped = await Promise.all(local.map(async r => {
        const d = await erp.getLocal(r.portalKind, r.portalId);
        const f = d.fields ?? {};
        const name = String(f.customer_name ?? f.supplier_name ?? '');
        return { key: 'draft:' + r.portalId, number: name || r.portalId.slice(0, 8), name,
          date: r.updated, status: 'Draft', to: erpNewPath(doctype) + '?draft=' + encodeURIComponent(r.portalId) };
      }));
      if (!live) return;
      setDraftRows(mapped.filter(r => !query || r.number.toLowerCase().includes(query.toLowerCase())));
      setDraftMore(page.more);
    })().catch(e => { if (live) setDraftError(erpError(e)); });
    return () => { live = false; };
  }, [masterDrafts, allowed, doctype, draftPage, query]);
  useEffect(() => {
    let live = true;
    setRows([]); setError(''); setMore(false);
    if (!include || !allowed) { setBusy(false); return; }
    setBusy(true);
    (async () => {
      const meta = await erp.meta(doctype);
      const fields = new Set(meta.fields.filter(f => f.table === '').map(f => f.key));
      const name = names.find(f => fields.has(f));
      const date = dates.find(f => fields.has(f)) || 'modified';
      const cols = ['name','docstatus',date, ...(name ? [name] : []), ...(fields.has('status') ? ['status'] : []),
        ...(fields.has('grand_total') ? ['grand_total'] : [])];
      const result = await erp.list(doctype, { columns: cols, filters, search: query || undefined, start, size: 25, orderBy: 'modified desc' });
      if (!live) return;
      setRows(result.rows.map(({fields: f}) => ({
        key: f.name, number: f.name, name: name ? f[name] : '', date: f[date],
        status: f.status || (f.docstatus === '1' ? 'Submitted' : f.docstatus === '2' ? 'Cancelled' : 'Draft'),
        detail: f.grand_total, to: erpDocPath(doctype, f.name) + '?readonly=1'
      })));
      setMore(result.more);
    })().catch(e => { if (live) setError(erpError(e)); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
    // Filters are serialized to avoid refetching on each render of an inline array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [include, allowed, doctype, query, start, filterKey]);
  const linked = new Set(portalRows.map(r => r.erpName).filter(Boolean));
  const extra = rows.filter(r => !linked.has(r.number));
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={include} disabled={!allowed && !include} onChange={e => { setInclude(e.target.checked); setStart(0); }} />
        Include linked records
      </label>
      <span className="text-sm text-ink-secondary">{include ? 'Combined view · Read-only' : 'Showing ' + portalLabel + ' only'}</span>
    </div>
    {availability && <p role="status" className="text-sm">Connection availability could not be checked. {availability}</p>}
    {site && !allowed && <p className="text-sm text-ink-secondary">Linked-record access is unavailable for this module or your permissions.</p>}
    {!include && !draftRows.length && !draftMore && draftPage === 0 ? children : <>
      {error && <p role="alert">The connection could not be loaded. {error}</p>}
      {busy && <p role="status">Loading linked records…</p>}
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead><tr>{['Number','Name','Date','Status','Detail','Source'].map(h => <th className="p-3" key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {[...portalRows.map(r => ({...r, source: portalLabel})), ...draftRows.map(r => ({...r, source: 'Portal draft'})), ...extra.map(r => ({...r, source: 'AITS Portal · Read-only'}))].map(r => (
              <tr className="border-t border-border" key={r.source + ':' + r.key}>
                <td className="p-3">{r.onOpen ? <button type="button" className="text-brand-600 underline" onClick={r.onOpen}>{r.number}</button> :
                  r.to ? <Link className="text-brand-600 underline" to={r.to}>{r.number}</Link> : r.number}</td>
                <td className="p-3">{r.name || '—'}</td><td className="p-3">{r.date?.slice(0, 10) || '—'}</td>
                <td className="p-3">{r.status || '—'}</td><td className="p-3">{r.detail || '—'}</td><td className="p-3">{r.source}</td>
              </tr>))}
          </tbody>
        </table>
        {!portalRows.length && !draftRows.length && !extra.length && !busy && <p className="p-3">No matching records on this page.</p>}
      </div>
      {portalPage}
      {masterDrafts && (draftPage > 0 || draftMore) && <div className="flex gap-3 items-center">
        <button type="button" className="btn-secondary" disabled={!draftPage} onClick={() => setDraftPage(p => p - 1)}>Previous drafts</button>
        <span>Draft page {draftPage + 1}</span>
        <button type="button" className="btn-secondary" disabled={!draftMore} onClick={() => setDraftPage(p => p + 1)}>Next drafts</button>
      </div>}
      {include && <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-secondary" disabled={!start || busy} onClick={() => setStart(Math.max(0, start - 25))}>Previous AITS Portal page</button>
        <span className="text-sm">AITS Portal page {start / 25 + 1}</span>
        <button type="button" className="btn-secondary" disabled={!more || busy} onClick={() => setStart(start + 25)}>Next AITS Portal page</button>
      </div>}
      {include && <p className="text-sm text-ink-secondary">Portal and AITS Portal pages are independent. Search applies to both where supported.</p>}
    </>}
    {draftError && <p role="status">Portal drafts could not be loaded. {draftError}</p>}
  </div>;
}
