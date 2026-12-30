import './sales-list.css';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, RefreshCw, Search } from 'lucide-react';
import { apiClient } from '../../api/client';
import { erp, erpError, canDo, type SiteInfo } from '../../api/erp';
import { Alert, Empty, Skeleton, StatusBadge, fmtDate, money } from './ui';
import { erpDocPath, erpNewPath } from './erpModules';
import type { ReactNode } from 'react';

export type UnifiedProps = {
  title: string; area: 'sales' | 'purchase'; kind?: string; doctype: string; module: 'Sales' | 'Purchasing';
  baseFilters?: string[][]; newTo?: string; newLabel?: string; sap?: ReactNode;
};
type Row = { key: string; source: 'Portal' | 'ERPNext'; to: string; number: string; party: string; date: string; total?: number; currency?: string; status: string };
type Draft = { id: number; kind: string; payload: string; createdAt: string };
const PARTY = ['customer_name', 'supplier_name', 'party_name', 'customer', 'supplier'];
const DATE = ['transaction_date', 'posting_date', 'schedule_date', 'modified'];
const PAGE_SIZE = 10;

/** Portal drafts and optional read-only linked records share one workspace. */
export default function UnifiedList({ title, area, kind, doctype, module, baseFilters = [], newTo, newLabel }: UnifiedProps) {
  const nav = useNavigate();
  const [site, setSite] = useState<SiteInfo>();
  const [showDrafts, setShowDrafts] = useState(false);
  const [tab, setTab] = useState<'documents' | 'drafts'>('documents');
  const [portalRows, setPortalRows] = useState<Row[]>([]);
  const [erpRows, setErpRows] = useState<Row[]>([]);
  const [localRows, setLocalRows] = useState<Row[]>([]);
  const [localError, setLocalError] = useState('');
  const [portalError, setPortalError] = useState('');
  const [erpErrorText, setErpError] = useState('');
  const [siteError, setSiteError] = useState('');
  const [portalBusy, setPortalBusy] = useState(false);
  const [erpBusy, setErpBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [docStart, setDocStart] = useState(0);
  const [draftPage, setDraftPage] = useState(0);
  const [revision, refresh] = useState(0);
  const [search, setSearch] = useState('');
  const erpOn = !!site && site.enabled && (site.mode === 'ReadOnly' || site.mode === 'ReadWrite') && canDo(site, module, 'read');

  useEffect(() => {
    let live = true;
    erp.site().then(s => { if (live) { setSite(s); setSiteError(''); } })
      .catch(e => { if (live) { setSite(undefined); setSiteError(erpError(e));  } });
    return () => { live = false; };
  }, [revision]);

  useEffect(() => {
    let live = true;
    setPortalRows([]); setPortalError('');
    if (!kind || !showDrafts) { setPortalBusy(false); return; }
    setPortalBusy(true);
    apiClient.get<Draft[]>('/portal-documents/' + area).then(({ data }) => {
      if (!live) return;
      setPortalRows(data.filter(d => d.kind === kind).map(d => {
        let p: { cardName?: string; cardCode?: string; docDate?: string; docCurrency?: string; lines?: { quantity?: number; unitPrice?: number; discountPercent?: number }[] } = {};
        try { p = JSON.parse(d.payload); } catch { /* Keep the draft visible. */ }
        const total = p.lines?.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) * (1 - (Number(l.discountPercent) || 0) / 100), 0);
        return { key: 'p' + d.id, source: 'Portal', to: '/' + area + '/draft/' + d.id, number: 'Draft #' + d.id,
          party: p.cardName || p.cardCode || '', date: p.docDate || d.createdAt, total, currency: p.docCurrency, status: 'Draft' };
      }));
    }).catch(e => { if (live) setPortalError(erpError(e)); }).finally(() => { if (live) setPortalBusy(false); });
    return () => { live = false; };
  }, [area, kind, revision, showDrafts]);

  const returnFilter = baseFilters.find(f => f[0] === 'is_return')?.[2] === '1';
  useEffect(() => {
    let live = true;
    setLocalRows([]); setLocalError('');
    if (!showDrafts || area !== 'sales' || !['Quotation', 'Sales Order', 'Delivery Note', 'Sales Invoice'].includes(doctype) || !erpOn) return;
    (async () => {
      const list = await erp.localDrafts(doctype, 0, 100);
      const entries = list.rows.filter(r => r.portalKind === 'erp:' + doctype && !r.erpName);
      const mapped: Row[] = [];
      for (let i = 0; i < entries.length; i += 8) {
        const batch = await Promise.all(entries.slice(i, i + 8).map(async r => {
          const doc = await erp.getLocal(r.portalKind, r.portalId);
          const f = doc.fields || {};
          if (doctype === 'Sales Invoice' && (Number(f.is_return || 0) === 1) !== returnFilter) return null;
          return { key: 'l' + r.id, source: 'Portal' as const,
            to: erpNewPath(doctype) + '?draft=' + encodeURIComponent(r.portalId),
            number: 'Draft #' + r.id, party: String(f.customer_name || f.customer || ''),
            date: String(f.transaction_date || f.posting_date || r.updated),
            total: f.grand_total == null ? undefined : Number(f.grand_total),
            currency: String(f.currency || ''), status: 'Draft' };
        }));
        mapped.push(...batch.filter((r): r is NonNullable<typeof r> => r !== null));
      }
      if (live) setLocalRows(mapped);
    })().catch(e => { if (live) setLocalError(erpError(e)); });
    return () => { live = false; };
  }, [area, doctype, erpOn, returnFilter, revision, showDrafts]);

  async function fetchErp(start: number, live: () => boolean) {
    setErpBusy(true); setErpError('');
    try {
      const meta = await erp.meta(doctype);
      const have = new Set(meta.fields.filter(f => f.table === '').map(f => f.key));
      const party = PARTY.find(c => have.has(c));
      const date = DATE.find(c => have.has(c)) || 'modified';
      const columns = ['name', 'status', 'docstatus', ...(party ? [party] : []), date,
        ...(have.has('grand_total') ? ['grand_total'] : []), ...(have.has('currency') ? ['currency'] : [])];
      const r = await erp.list(doctype, { columns, filters: baseFilters, orderBy: 'modified desc', start, size: PAGE_SIZE });
      if (!live()) return;
      const next: Row[] = r.rows.map(({ fields: f }) => ({
        key: 'e' + f.name, source: 'ERPNext', to: erpDocPath(doctype, f.name), number: f.name,
        party: party ? f[party] : '', date: f[date], total: f.grand_total ? Number(f.grand_total) : undefined,
        currency: f.currency, status: f.docstatus === '2' ? 'Cancelled' : f.status || (f.docstatus === '1' ? 'Submitted' : 'Draft')
      }));
      setErpRows(next);
      setMore(r.more);
    } catch (e) { if (live()) setErpError(erpError(e)); }
    finally { if (live()) setErpBusy(false); }
  }

  useEffect(() => {
    let live = true;
    setErpRows([]); setMore(false); setErpError(''); setErpBusy(false);
    if (erpOn) void fetchErp(docStart, () => live);
    return () => { live = false; };
    // Route configuration supplies stable filters for each document type.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [erpOn, doctype, revision, docStart]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (tab === 'drafts' ? [...portalRows, ...localRows] : erpRows)
      .filter(r => !q || [r.number, r.party, r.status, r.source].some(v => v?.toLowerCase().includes(q)))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }, [portalRows, localRows, erpRows, tab, search]);

  const visibleRows = tab === 'drafts' ? rows.slice(draftPage * PAGE_SIZE, (draftPage + 1) * PAGE_SIZE) : rows;
  useEffect(() => { setDocStart(0); setDraftPage(0); }, [doctype, search]);

  return <div className={area === 'sales' ? "ed-page sales-document-list" : "ed-page purchase-document-list"}>
    <header className="ed-head">
      <div className="ed-title"><h1>{title}</h1><p className="ed-muted">Manage documents in one place.</p></div>
      <div className="ed-toolbar">
        <button type="button" className="doc-secondary" onClick={() => refresh(v => v + 1)}><RefreshCw size={15} /> Refresh</button>
        {newTo && <button type="button" className="doc-primary" onClick={() => nav(newTo)}><Plus size={15} /> {newLabel || 'New'}</button>}
      </div>
    </header>
    <div className="ed-filters">
      <label className="ed-search"><Search size={16} /><input className="input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search loaded documents" /></label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input type="checkbox" checked={showDrafts} onChange={e => { setShowDrafts(e.target.checked); if (!e.target.checked) setTab('documents'); }} />
        Show portal drafts
      </label>
    </div>
    {showDrafts && <div className="ed-tabs" role="tablist" aria-label="Document lists">
      <button type="button" role="tab" aria-selected={tab === 'documents'} onClick={() => setTab('documents')}>Documents</button>
      <button type="button" role="tab" aria-selected={tab === 'drafts'} onClick={() => setTab('drafts')}>Portal drafts</button>
    </div>}
    {siteError && <Alert tone="warn">Connection availability could not be checked. {siteError}</Alert>}
    {!siteError && site && !erpOn && <p className="ed-muted">Linked-record access is unavailable for this module or your permissions.</p>}
    {showDrafts && localError && <Alert tone="warn">Additional sales drafts could not be loaded. {localError}</Alert>}
    {showDrafts && portalError && <Alert>Portal drafts could not be loaded. {portalError}</Alert>}
    {erpErrorText && <Alert>linked records could not be loaded. {erpErrorText}</Alert>}
    {((tab === 'drafts' && portalBusy) || (tab === 'documents' && erpBusy && !erpRows.length)) && <Skeleton rows={4} />}
    {!((tab === 'drafts' && portalBusy) || (tab === 'documents' && erpBusy && !erpRows.length)) && (rows.length === 0
      ? <Empty title={search ? 'No matching loaded documents' : 'No documents to show'}>{search ? 'Change your search or load more linked records.' : 'Create a portal draft or include AITS Portal data if available.'}</Empty>
      : <div className="ed-results"><div className="ed-grid-scroll"><table className="ed-list">
        <thead><tr><th>Number</th><th>{area === 'sales' ? 'Customer' : 'Supplier'}</th><th>Date</th><th>Total</th><th>Status</th><th>Source</th></tr></thead>
        <tbody>{visibleRows.map(r => <tr key={r.key}>
          <td data-label="Number"><Link to={r.to}>{r.number}</Link></td><td data-label="Party">{r.party || '—'}</td>
          <td data-label="Date">{fmtDate(r.date)}</td><td data-label="Total" data-num>{r.total === undefined ? '—' : money(r.total, r.currency)}</td>
          <td data-label="Status"><StatusBadge status={r.status} /></td><td data-label="Source">{r.source === 'ERPNext' ? 'Linked record' : r.source}{r.source === 'ERPNext' ? ' · Read-only' : ''}</td>
        </tr>)}</tbody>
      </table></div></div>)}
    {((tab === 'documents' && erpOn) || tab === 'drafts') && <footer className="ed-pager" aria-label="Record pagination">
      <span className="ed-page-range">{visibleRows.length ? (tab === 'drafts' ? draftPage * PAGE_SIZE : docStart) + 1 : 0} to {(tab === 'drafts' ? draftPage * PAGE_SIZE : docStart) + visibleRows.length} records</span>
      <div className="ed-page-controls">
        <button type="button" className="doc-secondary" disabled={erpBusy || (tab === 'drafts' ? draftPage === 0 : docStart === 0)}
          onClick={() => tab === 'drafts' ? setDraftPage(p => Math.max(0, p - 1)) : setDocStart(p => Math.max(0, p - PAGE_SIZE))}><ChevronLeft size={16}/> Previous</button>
        <span className="ed-page-number">Page {tab === 'drafts' ? draftPage + 1 : Math.floor(docStart / PAGE_SIZE) + 1}{tab === 'drafts' ? ' of ' + Math.max(1, Math.ceil(rows.length / PAGE_SIZE)) : ''}</span>
        <button type="button" className="doc-secondary" disabled={erpBusy || (tab === 'drafts' ? (draftPage + 1) * PAGE_SIZE >= rows.length : !more)}
          onClick={() => tab === 'drafts' ? setDraftPage(p => p + 1) : setDocStart(p => p + PAGE_SIZE)}>Next <ChevronRight size={16}/></button>
      </div>
    </footer>}
    {tab === 'drafts' && kind && <p className="ed-muted">Portal shows your latest 100 drafts across this area. Search covers loaded records.</p>}
    {tab === 'drafts' && !kind && <p className="ed-muted">This document type has no portal draft list yet.</p>}
  </div>;
}
