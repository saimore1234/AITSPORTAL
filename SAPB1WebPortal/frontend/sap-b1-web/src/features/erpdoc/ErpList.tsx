import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download, ExternalLink, Filter, Plus, RefreshCw, Save, Search, Trash2 } from 'lucide-react';
import { DocMenu } from '../../components/create/DocMenu';
import { erp, erpError, canDo, type Meta, type SiteInfo } from '../../api/erp';
import { Alert, Empty, Skeleton, StatusBadge, SyncBadge, fmtDate } from './ui';
import { ERP_DOCS, erpDocPath, erpNewPath, erpUrl, moduleOfDoctype } from './erpModules';
import { ErpModulesNav } from './ErpModulesNav';

type Rows = Awaited<ReturnType<typeof erp.list>>;
const SIZE = 25;
const STATUS = [['', 'Any status'], ['0', 'Draft'], ['1', 'Submitted'], ['2', 'Cancelled']] as const;
const saved = (dt: string): { name: string; q: string; since: string; ds: string; sort: string }[] => { try { return JSON.parse(localStorage.getItem('ed-filters-' + dt) ?? '[]'); } catch { return []; } };

/** Shared list view for every ERPNext DocType: search, date, status, columns, sort, pagination, export, saved filters, portal drafts. */
export default function ErpList({ doctype: fixed, baseFilters = [], embedded = false, title }: { doctype?: string; baseFilters?: string[][]; embedded?: boolean; title?: string } = {}) {
  const { doctype: raw = '' } = useParams();
  const doctype = fixed ?? decodeURIComponent(raw);
  const nav = useNavigate();
  const moduleKey = moduleOfDoctype(doctype);
  const [site, setSite] = useState<SiteInfo>();
  const [meta, setMeta] = useState<Meta>();
  const [data, setData] = useState<Rows>();
  const [drafts, setDrafts] = useState<Awaited<ReturnType<typeof erp.localDrafts>>>();
  const [view, setView] = useState<'all' | 'erpnext' | 'drafts'>('all');
  const [q, setQ] = useState(''); const [applied, setApplied] = useState({ q: '', since: '', ds: '', sort: 'modified desc' });
  const [since, setSince] = useState(''); const [ds, setDs] = useState(''); const [sort, setSort] = useState('modified desc');
  const [start, setStart] = useState(0);
  const [cols, setCols] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [presets, setPresets] = useState(() => saved(doctype));

  useEffect(() => { setPresets(saved(doctype)); setData(undefined); setStart(0); setView('all'); }, [doctype]);
  useEffect(() => {
    let live = true;
    Promise.all([erp.site(), erp.meta(doctype)]).then(([s, m]) => {
      if (!live) return; setSite(s); setMeta(m);
      const pref = ['name', 'customer_name', 'customer', 'supplier_name', 'supplier', 'party_name', 'item_name', 'title', 'transaction_date', 'posting_date', 'grand_total', 'modified'];
      const have = new Set(['name', 'modified', ...m.fields.filter((f) => f.table === '' && f.type !== 'Table' && !f.hidden).map((f) => f.key)]);
      setCols(pref.filter((c) => have.has(c)).slice(0, 7));
    }).catch((e) => live && (setError(erpError(e)), setBusy(false)));
    return () => { live = false; };
  }, [doctype]);

  const load = useCallback(async () => {
    if (!meta || !cols.length) return;
    setBusy(true); setError('');
    try {
      const filters: string[][] = [...baseFilters, ...(applied.ds ? [['docstatus', '=', applied.ds]] : [])];
      setData(await erp.list(doctype, { columns: [...cols, 'docstatus'], filters, search: applied.q || undefined, since: applied.since || undefined, orderBy: applied.sort, start, size: SIZE }));
    } catch (e) { setError(erpError(e)); setData(undefined); } finally { setBusy(false); }
  }, [meta, cols, doctype, applied, start]);
  useEffect(() => { if (view !== 'drafts') void load(); }, [load, view]);
  // (baseFilters is a constant per screen)
  useEffect(() => { if (view !== 'erpnext') erp.localDrafts(doctype).then(setDrafts).catch((e) => setError(erpError(e))); }, [view, doctype]);

  const label = (k: string) => (k === 'name' ? 'ID' : k === 'modified' ? 'Last modified' : meta?.fields.find((f) => f.key === k)?.label ?? k.replace(/_/g, ' '));
  const sortable = (k: string) => (k === 'name' || k === 'modified' || meta?.fields.some((f) => f.key === k && f.table === ''));
  const headerSort = (k: string) => { if (!sortable(k)) return; const next = sort === `${k} asc` ? `${k} desc` : `${k} asc`; setSort(next); setApplied({ ...applied, sort: next }); setStart(0); };
  const apply = () => { setApplied({ q: q.trim(), since, ds, sort }); setStart(0); };
  const reset = () => { setQ(''); setSince(''); setDs(''); setSort('modified desc'); setApplied({ q: '', since: '', ds: '', sort: 'modified desc' }); setStart(0); };
  const savePreset = () => { const n = window.prompt('Name this filter'); if (!n) return; const next = [...presets.filter((p) => p.name !== n), { name: n.slice(0, 40), q, since, ds, sort }].slice(-10); localStorage.setItem('ed-filters-' + doctype, JSON.stringify(next)); setPresets(next); };
  const usePreset = (p: (typeof presets)[number]) => { setQ(p.q); setSince(p.since); setDs(p.ds); setSort(p.sort); setApplied({ q: p.q, since: p.since, ds: p.ds, sort: p.sort }); setStart(0); };

  function exportCsv() {
    if (!data) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const text = [cols.map((c) => esc(label(c))).join(','), ...data.rows.map((r) => cols.map((c) => esc(r.fields[c])).join(','))].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' })); a.download = `${doctype.toLowerCase().replace(/ /g, '-')}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  const canNew = canDo(site, moduleKey ?? '', 'create') || !!site;
  const statusOf = (f: Record<string, string>) => (f.status ? f.status : f.docstatus === '1' ? 'Submitted' : f.docstatus === '2' ? 'Cancelled' : 'Draft');
  const pickable = useMemo(() => (meta?.fields ?? []).filter((f) => f.table === '' && f.type !== 'Table' && !f.hidden && f.type !== 'Text Editor' && f.type !== 'HTML Editor').slice(0, 60), [meta]);

  return (
    <div className={embedded ? 'ed-embedded' : 'ed-page'}>
      {!embedded && (<>
      <nav className="ed-crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link><i>›</i>{moduleKey ? ERP_DOCS[moduleKey].label : 'ERPNext'}<i>›</i>{title ?? doctype}</nav>
      <header className="ed-head">
        <div className="ed-title"><h1>{title ?? doctype}</h1>{data && <span className="ed-number">{data.rows.length}{data.more ? '+' : ''} on this page</span>}</div>
        <div className="ed-toolbar">
          <button type="button" className="doc-secondary" onClick={() => (view !== 'drafts' ? load() : setView('drafts'))} disabled={busy}><RefreshCw size={15} className={busy ? 'ed-spin' : ''} /> Refresh</button>
          <button type="button" className="doc-secondary" disabled={!data?.rows.length} onClick={exportCsv}><Download size={15} /> Export</button>
          {canNew && <button type="button" className="doc-primary" onClick={() => nav(erpNewPath(doctype))}><Plus size={15} /> New {doctype}</button>}
        </div>
      </header>
      <ErpModulesNav current={doctype} />
      {site && site.mode !== 'ReadWrite' && <Alert tone="warn" role="status">ERPNext is in {site.mode === 'ReadOnly' ? 'read-only' : site.mode === 'Sap' ? 'SAP B1' : 'portal-only'} mode for this company. {site.mode === 'ReadOnly' ? 'You can view ERPNext records; saving to ERPNext is off.' : 'ERPNext records are not fetched.'}</Alert>}
      <div className="ed-tabs" role="tablist" aria-label="Source">
        <button role="tab" type="button" aria-selected={view === 'all'} onClick={() => setView('all')}>All</button>
        <button role="tab" type="button" aria-selected={view === 'drafts'} onClick={() => setView('drafts')}>Portal{drafts ? <em>{drafts.rows.length}</em> : null}</button>
        <button role="tab" type="button" aria-selected={view === 'erpnext'} onClick={() => setView('erpnext')}>ERPNext</button>
        {doctype === 'Item' && <Link role="tab" aria-selected={false} to="/items" style={{ padding: '6px 12px' }}>SAP B1</Link>}
      </div>
      </>)}
      {view !== 'drafts' && (
        <>
          <form className="ed-filters" onSubmit={(e) => { e.preventDefault(); apply(); }} role="search">
            <label className="ed-search"><Search size={15} /><input className="input-field" type="search" value={q} placeholder={`Search ${doctype}`} aria-label="Search" onChange={(e) => setQ(e.target.value)} /></label>
            <label>Modified since<input className="input-field" type="date" value={since} onChange={(e) => setSince(e.target.value)} /></label>
            <label>Status<select className="input-field" value={ds} onChange={(e) => setDs(e.target.value)}>{STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <div className="ed-row">
              <button className="doc-primary" type="submit"><Filter size={15} /> Apply</button>
              <button className="doc-secondary" type="button" onClick={reset}>Clear</button>
              <button className="doc-secondary" type="button" onClick={savePreset}><Save size={15} /> Save filter</button>
              <DocMenu label="Columns"><div className="ed-colpick" onClick={(e) => e.stopPropagation()}>{pickable.map((f) => <label key={f.key}><input type="checkbox" checked={cols.includes(f.key)} onChange={(e) => setCols(e.target.checked ? [...cols, f.key] : cols.filter((c) => c !== f.key))} /> {f.label}</label>)}</div></DocMenu>
            </div>
          </form>
          {presets.length > 0 && <div className="ed-presets">Saved: {presets.map((p) => <span key={p.name}><button type="button" className="ed-link" onClick={() => usePreset(p)}>{p.name}</button><button type="button" className="ed-x" aria-label={`Delete saved filter ${p.name}`} onClick={() => { const n = presets.filter((x) => x.name !== p.name); localStorage.setItem('ed-filters-' + doctype, JSON.stringify(n)); setPresets(n); }}><Trash2 size={12} /></button></span>)}</div>}
          {error && <Alert>{error}</Alert>}
          {busy && !data ? <Skeleton rows={6} /> : data && data.rows.length > 0 ? (
            <>
              <div className="ed-grid-scroll"><table className="ed-list"><thead><tr>
                {cols.map((c) => <th key={c} aria-sort={applied.sort.startsWith(c + ' ') ? (applied.sort.endsWith('asc') ? 'ascending' : 'descending') : undefined}><button type="button" onClick={() => headerSort(c)}>{label(c)}{applied.sort.startsWith(c + ' ') ? (applied.sort.endsWith('asc') ? ' ▲' : ' ▼') : ''}</button></th>)}
                <th>Status</th><th>Sync</th><th aria-label="Actions" /></tr></thead>
                <tbody>{data.rows.map((r) => (
                  <tr key={r.fields.name} onDoubleClick={() => nav(erpDocPath(doctype, r.fields.name))}>
                    {cols.map((c, i) => <td key={c} data-label={label(c)} data-num={/total|amount|qty|rate/.test(c) || undefined}>{c === 'name' || i === 0 ? <Link to={erpDocPath(doctype, r.fields.name)}>{r.fields[c]}</Link> : c === 'modified' ? fmtDate(r.fields[c]) : r.fields[c] || '—'}</td>)}
                    <td data-label="Status"><StatusBadge status={statusOf(r.fields)} /></td>
                    <td data-label="Sync">{r.portal ? <SyncBadge state={r.portal.s} /> : <span className="ed-muted">—</span>}</td>
                    <td className="ed-c-act"><DocMenu more><Link to={erpDocPath(doctype, r.fields.name)}>Open</Link>{site?.origin && <a href={erpUrl(site.origin, doctype, r.fields.name)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> View in ERPNext</a>}</DocMenu></td>
                  </tr>))}</tbody></table></div>
              <div className="ed-pager"><button type="button" className="doc-secondary" disabled={start === 0 || busy} onClick={() => setStart(Math.max(0, start - SIZE))}>Previous</button>
                <span>Showing {start + 1}–{start + data.rows.length}</span><button type="button" className="doc-secondary" disabled={!data.more || busy} onClick={() => setStart(start + SIZE)}>Next</button></div>
            </>
          ) : !error && !busy && <Empty title={`No ${doctype} records`}>{applied.q || applied.since || applied.ds ? 'Nothing matches these filters.' : 'ERPNext returned no records you can access.'}</Empty>}
        </>
      )}
      {view !== 'erpnext' && (!drafts ? <Skeleton rows={4} /> : drafts.rows.length === 0 ? <Empty title="No portal drafts">Documents you save in the portal before sending them to ERPNext appear here.</Empty> : (
        <div className="ed-grid-scroll"><table className="ed-list"><thead><tr><th>Portal reference</th><th>ERPNext</th><th>State</th><th>Updated</th><th>Detail</th></tr></thead>
          <tbody>{drafts.rows.map((r) => <tr key={r.id}><td>{r.portalKind.startsWith('erp:') ? <Link to={r.erpName ? erpDocPath(doctype, r.erpName) : `${erpNewPath(doctype)}?draft=${encodeURIComponent(r.portalId)}`}>{r.erpName ?? r.portalId.slice(0, 8)}</Link> : <Link to={`/erp/draft/${r.portalId}`}>#{r.portalId} ({r.portalKind})</Link>}</td><td>{r.erpName ?? '—'}</td><td><SyncBadge state={r.state} /></td><td>{fmtDate(r.updated)}</td><td>{r.error ?? '—'}</td></tr>)}</tbody></table></div>
      ))}
    </div>
  );
}
