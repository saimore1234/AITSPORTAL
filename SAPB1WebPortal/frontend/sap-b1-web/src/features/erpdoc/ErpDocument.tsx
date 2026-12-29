import { fieldVisible } from './fieldVisibility';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Copy, ExternalLink, FileDown, Network, Printer, Save, Send, CloudUpload, History, RefreshCw } from 'lucide-react';
import { DocMenu } from '../../components/create/DocMenu';
import { useToast } from '../../context/ToastContext';
import { erp, erpError, canDo, type Graph, type Meta, type MetaField, type PushResult, type SiteInfo, type SyncInfo } from '../../api/erp';
import DocumentLayout, { type DocTab } from './DocumentLayout';
import DocumentSidebar, { usePanel } from './DocumentSidebar';
import Activity from './Activity';
import { PaymentAllocation } from '../erpmod/PaymentAllocation';
import ItemGrid, { type Col, type Row } from './ItemGrid';
import FieldInput from './FieldInput';
import Connections from './Connections';
import RelationshipMap from './RelationshipMap';
import DocTotals from './DocTotals';
import { totals } from './Totals';
import { Alert, ConfirmDialog, Empty, Section, Skeleton, fmtDate } from './ui';
import { ERP_DOCS, erpDocPath, erpListPath, erpNewPath, erpUrl, moduleOfDoctype, tabOfSection } from './erpModules';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import SalesSourcePicker from './SalesSourcePicker';
import ManufacturingActions from './ManufacturingActions';
import PlanRequirements from './PlanRequirements';

type Vals = Record<string, unknown>;
const NUMERIC = new Set(['Int', 'Float', 'Currency', 'Percent', 'Rating']);
const today = () => new Date().toISOString().slice(0, 10);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

function defaults(meta: Meta): Vals {
  const v: Vals = {};
  meta.fields.filter((f) => f.table === '' && f.type !== 'Table' && !f.readOnly && !f.hidden).forEach((f) => {
    if (f.type === 'Date' && /^today$/i.test(f.default)) v[f.key] = today();
    else if (f.default && !/^(today|now|__|:)/i.test(f.default) && f.type !== 'Link') v[f.key] = f.default;
    else if (f.key === 'naming_series' && meta.namingSeries[0]) v[f.key] = meta.namingSeries[0];
  });
  return v;
}

function colsOf(meta: Meta, table: string, lookup: (field: MetaField) => (q: string) => Promise<string[]>): Col[] {
  const list = meta.fields.filter((f) => f.table === table && !f.hidden);
  const priority = meta.doctype === 'Journal Entry' && table === 'accounts'
    ? ['account', 'party_type', 'party', 'debit_in_account_currency', 'credit_in_account_currency', 'exchange_rate', 'debit', 'credit']
    : meta.doctype === 'Stock Reconciliation' && table === 'items'
      ? ['item_code', 'warehouse', 'qty', 'valuation_rate', 'current_qty', 'current_valuation_rate', 'difference_amount'] : meta.doctype && table === 'items' && ['Quotation','Sales Order','Delivery Note','Sales Invoice'].includes(meta.doctype)
        ? ['item_code','delivery_date','qty','rate','amount','item_name','uom','warehouse'] : [];
  if (meta.doctype === 'BOM') {
    if (table === 'items') priority.push('operation', 'item_code', 'qty', 'uom', 'rate', 'amount', 'item_name', 'stock_qty');
    if (table === 'operations') priority.push('sequence_id', 'operation', 'workstation_type', 'time_in_mins', 'fixed_time', 'operating_cost', 'workstation');
    if (table === 'exploded_items') priority.push('item_code', 'item_name', 'description', 'stock_qty', 'rate');
  }
  if (meta.doctype === 'Work Order') {
    if (table === 'required_items') priority.push('item_code', 'source_warehouse', 'description', 'required_qty', 'transferred_qty', 'operation', 'rate');
    if (table === 'operations') priority.push('operation', 'completed_qty', 'process_loss_qty', 'bom', 'workstation', 'time_in_mins');
  }
  if (meta.doctype === 'Job Card') {
    if (table === 'time_logs' || table === 'scheduled_time_logs') priority.push('employee', 'from_time', 'to_time', 'time_in_mins', 'completed_qty');
    if (table === 'items') priority.push('item_code', 'source_warehouse', 'required_qty');
    if (table === 'scrap_items') priority.push('scrap_item', 'item_code', 'item_name', 'stock_qty', 'qty');
  }
  if (priority.length) {
    const rank = (key: string) => priority.includes(key) ? priority.indexOf(key) : priority.length;
    list.sort((a, b) => rank(a.key) - rank(b.key));
  }
  return list.map((f, i): Col => ({
    key: f.key, label: f.label, required: f.required, readOnly: f.readOnly,
    type: NUMERIC.has(f.type) ? 'number' : f.type === 'Date' ? 'date' : f.type === 'Check' ? 'check' : f.type === 'Select' ? 'select' : 'text',
    options: f.type === 'Select' ? f.options.split('\n').map((o) => o.trim()).filter(Boolean) : undefined,
    lookup: f.type === 'Link' ? lookup(f) : undefined, wide: f.key === 'item_code' || f.key === 'description',
    hidden: table === 'items' && ['Quotation','Sales Order','Delivery Note','Sales Invoice'].includes(meta.doctype) ? i >= 6 : i >= 8 && !f.required,
  }));
}

/** Any ERPNext document (all modules), rendered from the connected ERPNext's own metadata, in the shared document frame. */
export default function ErpDocument({ newDoctype, returnDocument = false }: { newDoctype?: string; returnDocument?: boolean }) {
  const { doctype: rawType = '', name: rawName } = useParams();
  const doctype = newDoctype || decodeURIComponent(rawType);
  const isNew = !!newDoctype || !rawName || rawName === 'new';
  const name = isNew ? '' : decodeURIComponent(rawName!);
  const nav = useNavigate();
  const loc = useLocation();
  const [search, setSearch] = useSearchParams();
  const toast = useToast();
  const { can } = useAuth();
  const moduleKey = moduleOfDoctype(doctype);

  const [site, setSite] = useState<SiteInfo>();
  const [meta, setMeta] = useState<Meta>();
  const [vals, setVals] = useState<Vals>({});
  const [docstatus, setDocstatus] = useState(0);
  const [modified, setModified] = useState<{ by?: string; at?: string; owner?: string; creation?: string }>({});
  const [sync, setSync] = useState<SyncInfo>();
  const [conn, setConn] = useState<Awaited<ReturnType<typeof erp.connections>>>();
  const [graph, setGraph] = useState<Graph>();
  const [history, setHistory] = useState<Awaited<ReturnType<typeof erp.history>>>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PushResult>();
  const [busy, setBusy] = useState('');
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState('details');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dlg, setDlg] = useState<'' | 'submit' | 'conflict'>('');
  const [fromNote, setFromNote] = useState('');
  const revision = useRef(1);
  const portalId = useRef(search.get('draft') || (isNew ? uuid() : name));
  const kind = 'erp:' + doctype;

  const permissionModule = moduleKey && ({ CRM: 'CRM', Sales: 'Sales', Purchasing: 'Purchase', Inventory: 'Inventory', Accounting: 'Finance', Manufacturing: 'PPC', FixedAssets: 'Finance' } as const)[moduleKey];
  const canCreateDraft = !!permissionModule && canDo(site, moduleKey ?? '', 'read') && can(permissionModule + '.Create');
  const canEditRole = isNew ? canCreateDraft : canDo(site, moduleKey ?? '', 'update') && !!permissionModule && can(permissionModule + '.Edit');
  const submitted = docstatus >= 1;
  const readOnly = submitted || search.get('readonly') === '1';
  const docKey = isNew ? (sync?.id ? `erp:${doctype}:${portalId.current}` : undefined) : `erp:${doctype}:${name}`;
  const panelState = usePanel(docKey);

  // ---------- loading ----------
  const lookup = useCallback((f: MetaField) => (q: string) => apiClient.get('/erp/link-options', {
    params: { parent: doctype, field: f.key, table: f.table, q },
  }).then((r) => r.data.data.names as string[]), [doctype]);

  useEffect(() => {
    let live = true;
    (async () => {
      portalId.current = search.get('draft') || (isNew ? uuid() : name);
      revision.current = 1;
      setSync(undefined); setDocstatus(0); setDirty(false); setFromNote('');
      setTab('details');
      setConn(undefined); setGraph(undefined);
      setLoading(true); setError(''); setResult(undefined);
      try {
        const s = await erp.site(); if (!live) return; setSite(s);
        const m = await erp.meta(doctype); if (!live) return; setMeta(m);
        if (isNew) {
          const state = loc.state as { prefill?: { fields: Vals; source: string } } | null;
          const local = search.get('draft') ? await erp.getLocal(kind, search.get('draft')!).catch(() => null) : null;
          if (local?.fields) { setVals({ ...defaults(m), ...(local.fields as Vals) }); setSync({ id: local.id, state: local.state, erpName: local.erpName }); }
          else if (state?.prefill) { setVals({ ...defaults(m), ...state.prefill.fields }); setFromNote(state.prefill.source); setDirty(true); }
          else {
            const base = defaults(m); const t = search.get('type');
            if (returnDocument && m.fields.some(f => f.key === 'is_return')) base.is_return = 1;
            if (doctype === 'Payment Entry' && (t === 'Receive' || t === 'Pay')) { base.payment_type = t; base.party_type = t === 'Receive' ? 'Customer' : 'Supplier'; }
            if (s.externalCompany && m.fields.some((f) => f.key === 'company')) base.company = s.externalCompany;
            setVals(base);
          }
        } else {
          const d = await erp.doc(doctype, name); if (!live) return;
          setVals(d.doc as Vals); setDocstatus(Number(d.doc.docstatus ?? 0)); setSync(d.sync);
          setModified({ by: String(d.doc.modified_by ?? ''), at: String(d.doc.modified ?? ''), owner: String(d.doc.owner ?? ''), creation: String(d.doc.creation ?? '') });
          setDirty(false);
        }
      } catch (e) { if (live) setError(erpError(e)); } finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [doctype, name, isNew, returnDocument]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {   // connections + map only for saved ERPNext documents
    if (isNew || !meta) return;
    erp.connections(doctype, name).then(setConn).catch(() => undefined);
  }, [doctype, name, isNew, meta]);
  useEffect(() => {
    if (tab !== 'connections' || isNew || graph) return;
    erp.erpGraph(doctype, name).then(setGraph).catch((e) => setError(erpError(e)));
  }, [tab, doctype, name, isNew, graph]);
  const isLocalDraft = isNew && !!search.get('draft');
  useEffect(() => {   // relationship map of a portal-only document
    if (!isLocalDraft || tab !== 'connections' || graph) return;
    erp.localGraph(kind, search.get('draft')!).then(setGraph).catch((x) => setError(erpError(x)));
  }, [isLocalDraft, tab, graph]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (sync?.id && (tab === 'activity' || tab === 'sync')) erp.history(sync.id).then(setHistory).catch(() => undefined); }, [sync?.id, tab, result]);
  useEffect(() => { const h = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); }; window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h); }, [dirty]);

  // ---------- derived form structure ----------
  const header = useMemo(() => (meta?.fields ?? []).filter((f) => f.table === '' && f.type !== 'Table' && f.type !== 'Table MultiSelect' && !f.hidden && fieldVisible(f.dependsOn, vals, isNew)), [meta, vals, isNew]);
  const tables = useMemo(() => (meta?.fields ?? []).filter((f) => f.table === '' && (f.type === 'Table' || f.type === 'Table MultiSelect') && !f.hidden && fieldVisible(f.dependsOn, vals, isNew)), [meta, vals, isNew]);
  const byTab = useMemo(() => {
    const out: Record<string, Map<string, MetaField[]>> = { details: new Map(), address: new Map(), terms: new Map(), accounting: new Map(), more: new Map() };
    const sales = ['Quotation','Sales Order','Delivery Note','Sales Invoice'].includes(doctype);
    header.forEach((f) => {
      const t = sales && ['payment_terms_template', 'terms'].includes(f.key) ? 'terms' : sales && /accounting dimensions|currency and price list|taxes and charges/i.test(f.section)
        ? 'details' : tabOfSection(f.section);
      out[t].set(f.section, [...(out[t].get(f.section) ?? []), f]);
    });
    return out;
  }, [header, doctype]);

  const setVal = (k: string, v: unknown) => { setVals((x) => ({ ...x, [k]: v })); setDirty(true); setErrors((e) => { if (!e[k]) return e; const n = { ...e }; delete n[k]; return n; }); };
  const rowsOf = (k: string): Row[] => (Array.isArray(vals[k]) ? (vals[k] as Row[]) : []);

  const currency = String(vals.currency ?? vals.party_account_currency ?? '');
  const itemsKey = tables.find((t) => t.key === 'items')?.key;
  const taxesKey = tables.find((t) => t.key === 'taxes')?.key;
  const calc = useMemo(() => totals({
    lines: rowsOf(itemsKey ?? '').map((r) => ({ qty: r.qty, rate: r.rate, discount: r.discount_percentage })),
    docDiscountPct: vals.additional_discount_percentage,
    taxes: taxesKey ? rowsOf(taxesKey).map((r) => ({ description: String(r.description ?? r.account_head ?? 'Tax'), rate: r.rate })) : [],
  }), [vals, itemsKey, taxesKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- actions ----------
  function payload(): Vals {
    const out: Vals = {};
    header.filter((f) => !f.readOnly && vals[f.key] !== undefined && vals[f.key] !== '').forEach((f) => { out[f.key] = vals[f.key]; });
    if (returnDocument) out.is_return = 1;
    if (doctype === "Stock Entry" && vals.job_card) out.job_card = vals.job_card;
    tables.forEach((t) => {
      const cols = (meta?.fields ?? []).filter((f) => f.table === t.key && !f.readOnly && !f.hidden);
      out[t.key] = rowsOf(t.key).map((r) => ({
        ...Object.fromEntries(cols.filter((c) => r[c.key] !== undefined && r[c.key] !== '').map((c) => [c.key, r[c.key]])),
        ...(doctype === "Stock Entry" && t.key === "items" && r.job_card_item ? { job_card_item: r.job_card_item } : {}),
        ...(!isNew && typeof r.name === 'string' && r.name ? { name: r.name } : {})
      }));
    });
    return out;
  }

  function validate(): boolean {
    const e: Record<string, string> = {};
    header.forEach((f) => { if (f.required && !f.readOnly && f.type !== 'Check' && f.dependsOn === '' && (vals[f.key] === undefined || vals[f.key] === '') && !f.default && !/^(company|currency|naming_series|posting_date|transaction_date)$/.test(f.key)) e[f.key] = `${f.label} is required.`; });
    tables.forEach((t) => { if (t.required && rowsOf(t.key).length === 0) e[t.key] = `${t.label}: add at least one row.`; });
    setErrors(e);
    if (Object.keys(e).length) { setTab('details'); setResult({ state: 'Invalid', message: `Fix ${Object.keys(e).length} field${Object.keys(e).length > 1 ? 's' : ''} before saving.`, issues: Object.values(e) }); return false; }
    return true;
  }

  async function ensureManaged(): Promise<string> {
    if (isNew) return portalId.current;
    if (!sync?.id) { const a = await erp.adopt(doctype, name); if (a.syncId) setSync({ id: a.syncId, state: a.state, erpName: a.erpName, remoteStatus: a.remoteStatus }); }
    return name;
  }

  async function saveLocal() {
    if (!validate()) return;
    setBusy('save'); setResult(undefined);
    try {
      const id = await ensureManaged();
      const r = await erp.saveLocal(kind, id, doctype, payload(), ++revision.current);
      setSync((s) => ({ ...(s ?? { id: r.syncId! }), id: r.syncId ?? s?.id ?? 0, state: r.state, erpName: r.erpName ?? s?.erpName }));
      setResult(r); setDirty(false);
      if (isNew && !search.get('draft')) setSearch({ draft: portalId.current }, { replace: true });
      toast.show({ variant: 'success', title: 'Saved in the portal', description: 'Nothing was sent to ERPNext.' });
    } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); }
  }

  async function push(submit: boolean) {
    if (!validate()) return;
    setBusy(submit ? 'submit' : 'sync'); setResult(undefined); setDlg('');
    try {
      const id = await ensureManaged();
      const r = await erp.push(kind, id, doctype, payload(), ++revision.current, submit);
      setResult(r);
      setSync((s) => ({ ...(s ?? { id: r.syncId ?? 0 }), id: r.syncId ?? s?.id ?? 0, state: r.state, erpName: r.erpName ?? s?.erpName, remoteStatus: r.remoteStatus }));
      if (r.state === 'Synced' && r.erpName) {
        setDirty(false);
        toast.show({ variant: 'success', title: submit ? 'Submitted in ERPNext' : 'Saved to ERPNext', description: r.erpName });
        if (isNew || r.erpName !== name) nav(erpDocPath(doctype, r.erpName), { replace: true });
        else { const d = await erp.doc(doctype, name); setVals(d.doc as Vals); setDocstatus(Number(d.doc.docstatus ?? 0)); setSync(d.sync); setModified({ by: String(d.doc.modified_by ?? ''), at: String(d.doc.modified ?? ''), owner: String(d.doc.owner ?? ''), creation: String(d.doc.creation ?? '') }); }
      } else if (r.state === 'Conflict') setDlg('conflict');
    } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); }
  }

  async function resolve(keep: 'portal' | 'remote') {
    if (!sync?.id) return;
    setBusy('resolve'); setDlg('');
    try { const r = await erp.resolve(sync.id, keep); setResult(r); if (r.state === 'Synced' && !isNew) { const d = await erp.doc(doctype, name); setVals(d.doc as Vals); setDirty(false); setSync(d.sync); } }
    catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); }
  }

  async function reconcile() {
    if (!sync?.id) return; setBusy('reconcile');
    try { const r = await erp.reconcile(sync.id); setResult(r); if (r.erpName) nav(erpDocPath(doctype, r.erpName), { replace: true }); } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); }
  }

  async function create(label: string) {
    setBusy('create');
    try {
      const r = await erp.createFrom(doctype, name, label);
      nav(erpNewPath(r.doctype), { state: { prefill: { fields: r.fields, source: r.source } } });
    } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); }
  }

  async function pdf() {
    setBusy('pdf');
    try {
      const r = await apiClient.get(`/erp/pdf/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`, { responseType: 'blob' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(r.data); a.download = `${name}.pdf`; a.click(); URL.revokeObjectURL(a.href);
    } catch (e) {
      let msg = erpError(e);
      const data = (e as { response?: { data?: Blob } }).response?.data;
      if (data instanceof Blob) { try { msg = JSON.parse(await data.text()).message ?? msg; } catch { /* keep */ } }
      setResult({ state: 'Failed', message: msg });
    } finally { setBusy(''); }
  }

  // ---------- render ----------
  const title = isNew ? `New ${returnDocument ? 'Credit Note' : doctype}` : doctype;
  const statusText = isNew ? 'Not saved' : submitted ? (docstatus === 2 ? 'Cancelled' : String(vals.status ?? 'Submitted')) : String(vals.status ?? 'Draft');
  const writeAllowed = canDo(site, moduleKey ?? '', isNew || !sync?.erpName ? 'create' : 'update');
  const submitAllowed = !readOnly && canDo(site, moduleKey ?? '', 'submit') && meta?.submittable && !isNew && !submitted && sync?.state === 'Synced';
  const crumbs = [{ label: 'Home', to: '/' }, { label: moduleKey ? ERP_DOCS[moduleKey].label : 'ERPNext' }, { label: doctype, to: erpListPath(doctype) }, { label: isNew ? 'New' : name }];

  const fieldGrid = (fields: MetaField[]) => (
    <div className="ed-fields">{fields.map((f) => <FieldInput key={f.key} parentType={doctype} f={f} value={vals[f.key]} readOnly={readOnly || !canEditRole} error={errors[f.key]} onChange={(v) => setVal(f.key, v)} />)}</div>
  );
  const noteFields = header.filter(f => ['remarks', 'notes'].includes(f.key));
  const tabFields = (k: string) => [...byTab[k].entries()].map(([section, fs], i) => {
    const visible = fs.filter(f => !noteFields.some(n => n.key === f.key));
    return visible.length ? <Section key={section} title={section || 'Details'} defaultOpen={k === 'more' ? false : i < 2 || k !== 'details'}>{fieldGrid(visible)}</Section> : null;
  });
  async function refreshStock(t: MetaField) {
    const rows = rowsOf(t.key);
    const targets = rows.map((r, i) => ({ i, item: String(r.item_code ?? ''), warehouse: String(r.warehouse ?? '') }))
      .filter(r => r.item && r.warehouse);
    if (!targets.length || targets.length > 50) {
      setResult({ state: 'Invalid', message: 'Enter an item and warehouse on 1–50 rows before refreshing stock.' });
      return;
    }
    setBusy('stock'); setResult(undefined);
    try {
      const snapshots: (typeof targets[number] & { actualQty: string; valuationRate: string; found: boolean })[] = [];
      for (let i = 0; i < targets.length; i += 5) {
        snapshots.push(...await Promise.all(targets.slice(i, i + 5).map(async r => {
          const response = await apiClient.get('/erp/insights/stock-snapshot', { params: { item: r.item, warehouse: r.warehouse } });
          return { ...r, ...response.data.data as { actualQty: string; valuationRate: string; found: boolean } };
        })));
      }
      const keys = new Set(meta!.fields.filter(f => f.table === t.key).map(f => f.key));
      setVals(old => {
        const current = Array.isArray(old[t.key]) ? old[t.key] as Row[] : [];
        return { ...old, [t.key]: current.map((row, i) => {
          const s = snapshots.find(x => x.i === i && x.item === String(row.item_code ?? '') && x.warehouse === String(row.warehouse ?? ''));
          if (!s) return row;
          return { ...row, ...(keys.has('current_qty') ? { current_qty: s.actualQty } : {}),
            ...(keys.has('current_valuation_rate') ? { current_valuation_rate: s.valuationRate } : {}) };
        }) };
      });
      setDirty(true);
      setResult({ state: 'Draft', message: `Current stock refreshed for ${snapshots.length} row(s). ${snapshots.filter(s => !s.found).length} had no stock bin. Values are current, not historical.` });
    } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); }
    finally { setBusy(''); }
  }
  const gridFor = (t: MetaField) => (
    <div key={t.key}>
      {errors[t.key] && <Alert>{errors[t.key]}</Alert>}
      {doctype === 'Stock Reconciliation' && t.key === 'items' && !readOnly && canEditRole &&
        <button type="button" className="doc-secondary" disabled={!!busy} onClick={() => refreshStock(t)}>
          <RefreshCw size={15} /> {busy === 'stock' ? 'Refreshing stock…' : 'Refresh current stock'}
        </button>}
      <ItemGrid title={t.label} rows={rowsOf(t.key)} cols={colsOf(meta!, t.key, lookup)} readOnly={readOnly || !canEditRole || t.readOnly} minRows={t.required ? 1 : 0} inlineBlank={t.key === 'items' || t.required}
        newRow={() => ({})} onChange={(r) => setVal(t.key, r)} emptyHint={`No ${t.label.toLowerCase()} yet.`} />
    </div>
  );

  const defaultTabs: DocTab[] = !meta ? [] : [
    { key: 'details', label: 'Details', content: <>{tabFields('details')}{doctype === 'Payment Entry' && !readOnly && <PaymentAllocation vals={vals} setVal={setVal} rows={rowsOf('references')} readOnly={readOnly || !canEditRole} />}{doctype === 'Journal Entry' && tables.filter(t => t.key === 'accounts').map(gridFor)}{itemsKey && gridFor(tables.find((t) => t.key === itemsKey)!)}{taxesKey && ['Sales Order','Delivery Note','Sales Invoice','Quotation'].includes(doctype) && gridFor(tables.find(t => t.key === taxesKey)!)}{itemsKey && (calc.gross > 0 || !submitted) && <DocTotals t={calc} currency={currency} outstanding={vals.outstanding_amount == null ? undefined : Number(vals.outstanding_amount)} />}</> },
    { key: 'payments', label: 'Payments', hidden: doctype !== 'Sales Invoice' || !tables.some(t => ['advances','payments'].includes(t.key)), content: <>{tables.filter(t => ['advances','payments'].includes(t.key)).map(gridFor)}</> },
    { key: 'address', label: 'Address & Contact', hidden: byTab.address.size === 0, content: <>{tabFields('address')}</> },
    { key: 'taxes', label: 'Taxes & Charges', hidden: !taxesKey || ['Sales Order','Delivery Note','Sales Invoice','Quotation'].includes(doctype), content: <>{taxesKey && gridFor(tables.find((t) => t.key === taxesKey)!)}{taxesKey && <DocTotals t={calc} currency={currency} />}</> },
    { key: 'terms', label: 'Terms', hidden: byTab.terms.size === 0 && !tables.some(t => t.key === 'payment_schedule'), content: <>{tabFields('terms')}{tables.filter(t => t.key === 'payment_schedule').map(gridFor)}</> },
    { key: 'accounting', label: 'Accounting', hidden: byTab.accounting.size === 0, content: <>{tabFields('accounting')}</> },
    
    { key: 'more', label: 'More Info', content: <>{tabFields('more')}{tables.filter((t) => t.key !== itemsKey && t.key !== taxesKey && t.key !== 'payment_schedule' && !(doctype === 'Sales Invoice' && ['advances','payments'].includes(t.key)) && !(doctype === 'Journal Entry' && t.key === 'accounts')).map(gridFor)}{meta.unsupported.length > 0 && <Section title="Fields not editable here" defaultOpen={false} hint={`${meta.unsupported.length}`}><ul className="ed-unsupported">{meta.unsupported.slice(0, 40).map((u) => <li key={u}>{u}</li>)}</ul></Section>}</> },
    { key: 'connections', label: 'Connections', hidden: isNew && !isLocalDraft, badge: conn?.connections.reduce((s, c) => s + c.count, 0), content: isLocalDraft ? <div id="ed-map">{graph ? <RelationshipMap graph={graph} /> : <Skeleton rows={3} />}</div> : conn ? <>
        <Connections workOrder={doctype === 'Work Order' ? name : undefined} counts={conn.connections} creates={conn.creates} graph={graph} canCreate={canDo(site, moduleKey ?? '', 'create')} onCreate={create} onMap={() => document.getElementById('ed-map')?.scrollIntoView({ behavior: 'smooth' })} />
        <div id="ed-map">{graph ? <RelationshipMap graph={graph} /> : <Skeleton rows={3} />}</div></> : <Skeleton /> },
    { key: 'sync', label: 'Sync history', hidden: !sync?.id, content: <SyncPanel sync={sync} history={history} onReconcile={reconcile} onRetry={async () => { if (!sync?.id) return; setBusy('retry'); try { setResult(await erp.retry(sync.id)); } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); } }} busy={!!busy} /> },
    { key: 'activity', label: 'Activities', content: <Activity docKey={docKey} panelState={panelState} history={history} canComment={canDo(site, moduleKey ?? '', 'read') || !!site} /> },
    { key: 'notes', label: 'Notes', hidden: !noteFields.length, content: <Section title="Document notes">{fieldGrid(noteFields)}</Section> },
  ];

  // BOM follows the ERPNext production form sections. Field definitions and
  // child rows still come from the connected site's metadata.
  const bomGroup = (f: MetaField): string => {
    const section = f.section.toLowerCase();
    if (f.key === 'items' || /cost configuration|raw materials/.test(section)) return 'details';
    if (f.key === 'operations' || /operations|operating cost/.test(section)) return 'operations';
    if (f.key === 'scrap_items' || /scrap|process loss/.test(section)) return 'scrap';
    if (/^costing$/.test(section)) return 'costing';
    if (/website/.test(section)) return 'website';
    if (f.key === 'exploded_items' || /more info|quality inspection|materials required|reference/.test(section)) return 'more';
    return 'details';
  };
  const bomFields = (group: string) => {
    const sections = new Map<string, MetaField[]>();
    header.filter(f => bomGroup(f) === group).forEach(f => sections.set(f.section, [...(sections.get(f.section) ?? []), f]));
    return [...sections].map(([section, fields]) => {
      const main = ['details', 'operations', 'scrap', 'costing', 'more', 'website'].includes(group)
        && ['details', 'production item', 'operations', 'scrap & process loss', 'costing', 'more info', 'website'].includes(section.toLowerCase());
      return main ? <div key={section}>{fieldGrid(fields)}</div> :
        <Section key={section} title={section || 'Details'} defaultOpen={section.toLowerCase() !== 'cost configuration'}>{fieldGrid(fields)}</Section>;
    });
  };
  const bomContent = (group: string) => <>
    {bomFields(group)}
    {tables.filter(t => bomGroup(t) === group).map(t => t.key === 'items'
      ? <Section key={t.key} title="Raw Materials">{gridFor(t)}</Section> : gridFor(t))}
  </>;
  const bomTabs: DocTab[] = [
    { key: 'details', label: 'Production Item', content: bomContent('details') },
    { key: 'operations', label: 'Operations', content: bomContent('operations') },
    { key: 'scrap', label: 'Scrap & Process Loss', content: bomContent('scrap') },
    { key: 'costing', label: 'Costing', content: bomContent('costing') },
    { key: 'more', label: 'More Info', content: bomContent('more') },
    { key: 'website', label: 'Website', content: bomContent('website') },
    ...defaultTabs.filter(t => ['connections', 'sync', 'activity'].includes(t.key)),
  ];
  const woGroup = (f: MetaField): string => {
    const section = f.section.toLowerCase();
    if (f.key === 'allow_without_bom') return 'connections';
    if (f.key === 'required_items') return 'details';
    if (/configuration|warehouse|serial no and batch/.test(section)) return 'configuration';
    if (f.key === 'operations' || /operations|^time$|operation cost/.test(section)) return 'operations';
    if (/more info|reference/.test(section)) return 'more';
    return 'details';
  };
  async function loadWorkOrderBom() {
    const bom = String(vals.bom_no ?? '').trim();
    const qty = Number(vals.qty ?? 1);
    if (!bom || !Number.isFinite(qty) || qty <= 0) {
      setResult({ state: 'Invalid', message: 'Select a submitted BOM and enter a quantity above zero.' });
      return;
    }
    if ((rowsOf('required_items').length || rowsOf('operations').length) &&
      !window.confirm('Replace the current required items and operations with the BOM values?')) return;
    setBusy('bom'); setResult(undefined);
    try {
      const preview = await erp.manufacturingPreview('BOM', bom, 'Work Order', qty);
      const mapped = preview.fields;
      setVals(old => ({ ...old, production_item: mapped.production_item, bom_no: mapped.bom_no ?? bom,
        required_items: mapped.required_items ?? [], operations: mapped.operations ?? [],
        ...(mapped.transfer_material_against ? { transfer_material_against: mapped.transfer_material_against } : {}),
        ...(!old.company && mapped.company ? { company: mapped.company } : {}) }));
      setDirty(true);
      setResult({ state: 'Draft', message: 'Required items and operations loaded from the BOM. Review warehouses and dates before saving.' });
    } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); }
    finally { setBusy(''); }
  }
  const woContent = (group: string) => {
    const sections = new Map<string, MetaField[]>();
    header.filter(f => woGroup(f) === group).forEach(f => sections.set(f.section, [...(sections.get(f.section) ?? []), f]));
    return <>
      {group === 'details' && isNew && !readOnly && canEditRole &&
        <button type="button" className="doc-secondary" disabled={!!busy || !vals.bom_no} onClick={loadWorkOrderBom}>
          Load materials &amp; operations from BOM
        </button>}
      {[...sections].map(([section, fields]) => <div key={section}>
        {['production item', 'configuration', 'more info', 'operations', 'details'].includes(section.toLowerCase())
          ? fieldGrid(fields) : <Section title={section || 'Details'}>{fieldGrid(fields)}</Section>}
      </div>)}
      {tables.filter(t => woGroup(t) === group).map(t => gridFor(t))}
    </>;
  };
  const produced = Number(vals.produced_qty) || 0;
  const planned = Number(vals.qty) || 0;
  const woProgress = <div style={{ padding: '12px 0' }}>
    <progress aria-label="Production progress" value={Math.max(0, Math.min(produced, planned || 1))} max={planned > 0 ? planned : 1} style={{ width: '100%' }} />
    <p>{Number.isFinite(produced) ? produced : 0} items produced</p>
  </div>;
  const woTabs: DocTab[] = [
    { key: 'details', label: 'Production Item', content: woContent('details') },
    { key: 'configuration', label: 'Configuration', content: woContent('configuration') },
    { key: 'operations', label: 'Operations', content: woContent('operations') },
    { key: 'more', label: 'More Info', content: woContent('more') },
    { key: 'connections', label: 'Connections', content: <>{woProgress}{woContent('connections')}{!isNew && defaultTabs.find(t => t.key === 'connections')?.content}</> },
    ...defaultTabs.filter(t => ['sync', 'activity'].includes(t.key)),
  ];
  const jobGroup = (f: MetaField): string => {
    const section = f.section.toLowerCase();
    if (f.key === 'items' || /raw materials/.test(section)) return 'raw';
    if (f.key === 'scrap_items' || /scrap items/.test(section)) return 'scrap';
    if (f.key === 'sub_operations' || /operation & workstation|quality inspection|sub operations/.test(section)) return 'operation';
    if (/more information|corrective operation/.test(section)) return 'more';
    return 'details';
  };
  const jobContent = (group: string) => {
    const sections = new Map<string, MetaField[]>();
    header.filter(f => jobGroup(f) === group).forEach(f => sections.set(f.section, [...(sections.get(f.section) ?? []), f]));
    return <>
      {[...sections].map(([section, fields]) => ['details', 'operations', 'operation & workstation', 'raw materials', 'scrap items', 'more information', 'general']
        .includes(section.toLowerCase()) ? <div key={section}>{fieldGrid(fields)}</div>
        : <Section key={section} title={section || 'Details'}>{fieldGrid(fields)}</Section>)}
      {tables.filter(t => jobGroup(t) === group).map(t => gridFor(t))}
    </>;
  };
  const jobTabs: DocTab[] = [
    { key: 'details', label: 'Details', content: jobContent('details') },
    { key: 'operation', label: 'Operation & Workstation', content: jobContent('operation') },
    { key: 'raw', label: 'Raw Materials', content: jobContent('raw') },
    { key: 'scrap', label: 'Scrap Items', content: jobContent('scrap') },
    { key: 'more', label: 'More Information', content: jobContent('more') },
    ...defaultTabs.filter(t => ['connections', 'sync', 'activity'].includes(t.key)),
  ];
  const tabs = doctype === 'BOM' ? bomTabs : doctype === 'Work Order' ? woTabs : doctype === 'Job Card' ? jobTabs : defaultTabs;

  if (loading) return <div className="ed-page"><Skeleton rows={8} /></div>;
  if (error && !meta) return <div className="ed-page"><Alert>{error}</Alert><button type="button" className="doc-secondary" onClick={() => nav(erpListPath(doctype))}>Back to {doctype} list</button></div>;
  if (!meta) return <div className="ed-page"><Empty title="Document type unavailable" /></div>;

  const toolbar = (
    <>
      {doctype === 'BOM' && <button type="button" className="doc-secondary" onClick={() => nav(erpListPath('BOM'))}>Browse BOM</button>}
      {!isNew && doctype === 'Production Plan' && <PlanRequirements name={name} />}
      {!isNew && (docstatus === 1 || (doctype === 'Job Card' && docstatus === 0)) && <ManufacturingActions doctype={doctype} name={name} busy={!!busy} transferAgainst={String(vals.transfer_material_against ?? '')} skipTransfer={Number(vals.skip_transfer) === 1} hasOperations={rowsOf('operations').length > 0}
        onOpen={(r) => nav(erpNewPath(r.doctype), { state: { prefill: { fields: r.fields, source: r.source } } })}
        onError={(message) => setResult({ state: 'Failed', message })} />}
      {!isNew && !['BOM', 'Work Order', 'Job Card'].includes(doctype) && conn && conn.creates.some((c) => c.allowed) && <DocMenu label="Create">{conn.creates.filter((c) => c.allowed).map((c) => <button key={c.label} type="button" disabled={!canDo(site, moduleKey ?? '', 'read') || !!busy || docstatus !== 1} title={docstatus !== 1 ? 'ERPNext only creates follow-on documents from a submitted document.' : undefined} onClick={() => create(c.label)}>{c.label}</button>)}</DocMenu>}
      {!isNew && <button type="button" className="doc-secondary" onClick={() => window.print()}><Printer size={15} /> Print</button>}
      {!isNew && <button type="button" className="doc-secondary" disabled={!!busy} onClick={pdf}><FileDown size={15} /> PDF</button>}
      {isNew && !readOnly && canEditRole && <SalesSourcePicker doctype={doctype} returnDocument={returnDocument}
        onMapped={(fields, source) => { setVals({ ...defaults(meta), ...fields, ...(returnDocument ? {is_return: 1} : {}) }); setFromNote(source); setDirty(true); setTab('details'); }} />}
      <DocMenu more>
        {site?.origin && !isNew && <a href={erpUrl(site.origin, doctype, name)} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> View in ERPNext</a>}
        {!isNew && <button type="button" onClick={() => setTab('connections')}><Network size={14} /> Relationship map</button>}
        {sync?.id && <button type="button" onClick={() => setTab('sync')}><History size={14} /> Synchronisation history</button>}
        <button type="button" onClick={() => { const f = payload(); nav(erpNewPath(doctype), { state: { prefill: { fields: f, source: `${doctype} ${name || ''} (duplicate)` } } }); }}><Copy size={14} /> Duplicate</button>
        <button type="button" onClick={async () => { setBusy('meta'); try { await erp.meta(doctype, true); window.location.reload(); } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); setBusy(''); } }}><RefreshCw size={14} /> Refresh field definitions</button>
      </DocMenu>
      {!readOnly && canEditRole && <button type="button" className="doc-secondary" disabled={!!busy || !dirty && !isNew} onClick={saveLocal}><Save size={15} /> {busy === 'save' ? 'Saving…' : 'Save draft'}</button>}
      {submitAllowed && <button type="button" className="doc-secondary" disabled={!!busy || dirty} title={dirty ? 'Save & Sync your changes first' : undefined} onClick={() => setDlg('submit')}><Send size={15} /> Submit</button>}
      {!readOnly && <button type="button" className="doc-primary" disabled={!!busy || !writeAllowed || (!isNew && !dirty && sync?.state === 'Synced')} onClick={() => push(false)}
        title={!writeAllowed ? 'ERPNext writing is not enabled for this module. Ask an administrator, or keep working in the portal.' : undefined}>
        <CloudUpload size={15} /> {busy === 'sync' ? 'Syncing…' : 'Save & Sync'}</button>}
    </>
  );

  const notice = (
    <>

      {fromNote && <Alert tone="info" role="status">Created from {fromNote}. Review and edit, then Save draft or Save &amp; Sync.</Alert>}
      {!isNew && submitted && <Alert tone="info" role="status">This document is {docstatus === 2 ? 'cancelled' : 'submitted'} in ERPNext and cannot be edited here. Use Create to make a return, payment or related document.</Alert>}
      {!writeAllowed && !submitted && <Alert tone="warn" role="status">ERPNext write is off for {moduleKey ? ERP_DOCS[moduleKey].label : 'this module'}. You can still save a portal draft.</Alert>}
      {result && <ResultBar r={result} onReconcile={reconcile} busy={!!busy} />}
      {error && <Alert>{error}</Alert>}
    </>
  );

  return (
    <>
      <DocumentLayout crumbs={crumbs} title={title} number={isNew ? undefined : name} status={statusText} sync={sync?.state ?? (isNew ? 'PortalOnly' : 'Remote')} erpName={sync?.erpName && sync.erpName !== name ? sync.erpName : undefined}
        onSyncClick={() => sync?.id && setTab('sync')} toolbar={toolbar} notice={notice} tab={tab} onTab={setTab} tabs={tabs}
        sidebar={docKey ? <DocumentSidebar docKey={docKey} canEdit={canEditRole && !readOnly} panelState={panelState}
          facts={[
            { label: 'Created by', value: modified.owner || '—' }, { label: 'Created', value: fmtDate(modified.creation) },
            { label: 'Last modified by', value: modified.by || '—' }, { label: 'Last modified', value: fmtDate(modified.at) },
            { label: 'ERPNext document', value: sync?.erpName ?? (isNew ? 'Not created yet' : name) }, { label: 'Sync', value: sync?.state ?? (isNew ? 'Portal only' : 'In ERPNext (not managed by the portal)') },
          ]} /> : undefined} />
      <ConfirmDialog open={dlg === 'submit'} title={`Submit ${doctype} ${name}?`} confirmLabel="Submit in ERPNext" busy={busy === 'submit'} onConfirm={() => push(true)} onCancel={() => setDlg('')}>
        <p>Submitting makes this document final in ERPNext and may post stock or accounting entries. It can only be undone by cancelling it in ERPNext.</p>
      </ConfirmDialog>
      <ConfirmDialog open={dlg === 'conflict'} title="ERPNext changed after your last sync" confirmLabel="Keep my version (overwrite ERPNext)" danger busy={busy === 'resolve'} onConfirm={() => resolve('portal')} onCancel={() => setDlg('')}>
        <p>Someone edited this document in ERPNext since you opened it. Overwriting replaces their changes with yours.</p>
        <p><button type="button" className="doc-secondary" onClick={() => resolve('remote')}>Keep the ERPNext version instead</button></p>
      </ConfirmDialog>
    </>
  );
}

function ResultBar({ r, onReconcile, busy }: { r: PushResult; onReconcile: () => void; busy: boolean }) {
  const tone = r.state === 'Synced' ? 'ok' : r.state === 'PortalOnly' || r.state === 'Pending' ? 'info' : r.state === 'Blocked' ? 'warn' : 'bad';
  return (
    <Alert tone={tone as 'ok' | 'info' | 'warn' | 'bad'} role={tone === 'bad' ? 'alert' : 'status'}>
      {r.message}{r.erpName ? ` (${r.erpName})` : ''}
      {r.issues && r.issues.length > 0 && <ul>{r.issues.slice(0, 8).map((i) => <li key={i}>{i}</li>)}</ul>}
      {r.state === 'Unconfirmed' && <> <button type="button" className="doc-secondary" disabled={busy} onClick={onReconcile}>Check ERPNext</button></>}
    </Alert>
  );
}

export function SyncPanel({ sync, history, onReconcile, onRetry, busy }: { sync?: SyncInfo; history?: { at: string; action: string; outcome: string; detail?: string; actedBy: string }[]; onReconcile: () => void; onRetry: () => void; busy: boolean }) {
  if (!sync) return <Empty title="Not synchronised" />;
  return (
    <div>
      <dl className="ed-facts ed-facts-row"><div><dt>State</dt><dd>{sync.state}</dd></div><div><dt>ERPNext document</dt><dd>{sync.erpName ?? '—'}</dd></div><div><dt>Last success</dt><dd>{fmtDate(sync.lastSuccess)}</dd></div><div><dt>Retries</dt><dd>{sync.retryCount ?? 0}</dd></div></dl>
      {sync.error && <Alert>{sync.error}</Alert>}
      <div className="ed-row">
        {sync.state === 'Unconfirmed' && <button type="button" className="doc-secondary" disabled={busy} onClick={onReconcile}>Check ERPNext</button>}
        {sync.state === 'Failed' && <button type="button" className="doc-secondary" disabled={busy} onClick={onRetry}>Retry</button>}
      </div>
      <div className="ed-grid-scroll"><table><thead><tr><th>When</th><th>Action</th><th>Result</th><th>Detail</th><th>By</th></tr></thead>
        <tbody>{(history ?? []).map((h, i) => <tr key={i}><td>{fmtDate(h.at)}</td><td>{h.action}</td><td>{h.outcome}</td><td>{h.detail ?? '—'}</td><td>{h.actedBy}</td></tr>)}
          {(history ?? []).length === 0 && <tr><td colSpan={5} className="ed-grid-empty">No history yet.</td></tr>}</tbody></table></div>
    </div>
  );
}
