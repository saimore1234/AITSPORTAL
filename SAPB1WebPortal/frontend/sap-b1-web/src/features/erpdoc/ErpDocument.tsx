import CustomerLinks from './CustomerLinks';
import ConnectedManufacturingSheets from './ConnectedManufacturingSheets';
import { confirmLeaveSheet } from '../ppc/sheets/unsaved';
import { fieldVisible } from './fieldVisibility';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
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
import { ERP_DOCS, erpDocPath, erpListPath, erpNewPath, moduleOfDoctype, tabOfSection } from './erpModules';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import SalesSourcePicker from './SalesSourcePicker';
import ManufacturingActions from './ManufacturingActions';
import PlanRequirements from './PlanRequirements';
import JobCardWorkflow from './JobCardWorkflow';
import DocumentNavigation from './DocumentNavigation';
import JobCardsCreated from './JobCardsCreated';
import MaterialTracking from './MaterialTracking';

type Vals = Record<string, unknown>;
const NUMERIC = new Set(['Int', 'Float', 'Currency', 'Percent', 'Rating']);
const today = () => new Date().toISOString().slice(0, 10);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

function defaults(meta: Meta): Vals {
  const v: Vals = {};
  if (meta.doctype === 'Quotation') v.quotation_to = 'Customer';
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
      ? ['item_code', 'warehouse', 'qty', 'valuation_rate', 'current_qty', 'current_valuation_rate', 'difference_amount'] : meta.doctype && table === 'items' && ['Quotation','Sales Order','Delivery Note','Sales Invoice','Supplier Quotation','Purchase Order','Purchase Receipt','Purchase Invoice'].includes(meta.doctype)
        ? ['item_code','delivery_date','qty','rate','amount','item_name','uom','warehouse'] : [];
  if (meta.doctype === 'Stock Entry' && table === 'items')
    priority.push('item_code', 's_warehouse', 't_warehouse', 'qty', 'uom', 'batch_no', 'use_serial_batch_fields');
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
    lookup: f.type === 'Link' ? lookup(f) : undefined, itemLink: f.type === 'Link' && f.options === 'Item', wide: f.key === 'item_code' || f.key === 'description',
    hidden: table === 'items' && ['Quotation','Sales Order','Delivery Note','Sales Invoice','Supplier Quotation','Purchase Order','Purchase Receipt','Purchase Invoice'].includes(meta.doctype) ? i >= 6 : i >= 8 && !f.required,
  }));
}

/** Any Linked document (all modules), rendered from the connected AITS Portal's own metadata, in the shared document frame. */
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
  const [showJobCards, setShowJobCards] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PushResult>();
  const [busy, setBusy] = useState('');
  const [operationSyncEnabled, setOperationSyncEnabled] = useState(true);
  const portalOnlyOperation = doctype === 'Operation' && !operationSyncEnabled;
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState('details');
  const [focusField, setFocusField] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dlg, setDlg] = useState<'' | 'submit' | 'conflict' | 'close-order' | 'cancel'>('');
  const [fromNote, setFromNote] = useState('');
  const revision = useRef(1);
  const portalId = useRef(search.get('draft') || (isNew ? uuid() : name));
  const kind = 'erp:' + doctype;

  const permissionModule = moduleKey && ({ CRM: 'CRM', Sales: 'Sales', Purchasing: 'Purchase', Inventory: 'Inventory', Accounting: 'Finance', Manufacturing: 'PPC', FixedAssets: 'Finance' } as const)[moduleKey];
  const canCreateDraft = !!permissionModule && canDo(site, moduleKey ?? '', 'read') && can(permissionModule + '.Create');
  const canEditRole = isNew ? canCreateDraft : canDo(site, moduleKey ?? '', 'update') && !!permissionModule && can(permissionModule + '.Edit');
  const submitted = docstatus >= 1;
  const readOnly = submitted || search.get('readonly') === '1';
  // ERPNext templates contain tax configuration rows. Keep existing rows on
  // opening a document, and refresh them when the user changes the template.
  const previousTaxTemplate = useRef<{ document: string; template: string; retry: number }>();
  const [taxTemplateNotice, setTaxTemplateNotice] = useState('');
  const [taxTemplateRetry, setTaxTemplateRetry] = useState(0);
  const taxTemplate = String(vals.taxes_and_charges ?? '');
  const taxTemplateType = meta?.fields.find(f => f.table === '' && f.key === 'taxes_and_charges' && f.type === 'Link')?.options;
  const taxDocument = ['Supplier Quotation','Purchase Order','Purchase Receipt','Purchase Invoice',
    'Quotation','Sales Order','Delivery Note','Sales Invoice'].includes(doctype);
  useEffect(() => {
    if (loading || !meta || readOnly || !canEditRole || !taxDocument) return;
    const documentKey = doctype + ':' + (isNew ? portalId.current : name);
    if (!taxTemplate) {
      previousTaxTemplate.current = { document: documentKey, template: '', retry: taxTemplateRetry };
      setTaxTemplateNotice('');
      return;
    }
    if (!['Purchase Taxes and Charges Template','Sales Taxes and Charges Template'].includes(taxTemplateType ?? '')) return;
    const previous = previousTaxTemplate.current;
    const initial = !previous || previous.document !== documentKey;
    const changed = !initial && previous.template !== taxTemplate;
    previousTaxTemplate.current = { document: documentKey, template: taxTemplate, retry: taxTemplateRetry };
    const current = Array.isArray(vals.taxes) ? vals.taxes as Row[] : [];
    const incomplete = current.every(row => !row.account_head && !row.description && !Number(row.rate || 0));
    if (initial && current.length && !incomplete) return;
    if (!initial && !changed && previous?.retry === taxTemplateRetry) return;
    let active = true;
    const before = JSON.stringify(current);
    setTaxTemplateNotice('Loading tax template…');
    void erp.doc(taxTemplateType!, taxTemplate).then(({ doc }) => {
      if (!active) return;
      if (!Array.isArray(doc.taxes)) throw new Error('The selected template has no tax rows.');
      const fields = new Set(meta.fields.filter(f => f.table === 'taxes' && !f.readOnly && !f.hidden).map(f => f.key));
      const config = new Set(['charge_type','add_deduct_tax','category','account_head','description','rate',
        'row_id','included_in_print_rate','included_in_paid_amount','cost_center','consider_tax_or_charge','account_currency']);
      const rows: Row[] = doc.taxes.map((row: Row) => Object.fromEntries(
        Object.entries(row).filter(([key]) => fields.has(key) && config.has(key))
      ));
      if (!rows.length) { setTaxTemplateNotice('The selected template has no tax rows.'); return; }
      setVals(old => {
        const existing = Array.isArray(old.taxes) ? old.taxes : [];
        if (String(old.taxes_and_charges ?? '') !== taxTemplate || JSON.stringify(existing) !== before) return old;
        return { ...old, taxes: rows };
      });
      setDirty(true);
      setTaxTemplateNotice('');
    }).catch(() => {
      if (active) setTaxTemplateNotice('Tax template could not be loaded. Check the connection and retry.');
    });
    return () => { active = false; };
    // Read the current rows only when the template changes or a retry is requested.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, meta, readOnly, canEditRole, taxDocument, taxTemplate, taxTemplateType, doctype, name, isNew, taxTemplateRetry]);
  const docKey = isNew ? (sync?.id ? `erp:${doctype}:${portalId.current}` : undefined) : `erp:${doctype}:${name}`;
  const panelState = usePanel(docKey);

  useEffect(() => {
    const state = loc.state as { submittedWorkOrder?: boolean } | null;
    if (state?.submittedWorkOrder && doctype === 'Work Order') {
      setShowJobCards(true);
      const historyState = window.history.state;
      if (historyState?.usr) window.history.replaceState({ ...historyState, usr: { ...historyState.usr, submittedWorkOrder: undefined } }, '');
    }
  }, [loc.state, doctype]);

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
            if (doctype === 'Stock Entry' && t && ['Material Receipt', 'Material Issue', 'Material Transfer'].includes(t)
              && m.fields.some(f => f.key === 'stock_entry_type')) base.stock_entry_type = t;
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

  useEffect(() => {   // connections + map only for saved Linked documents
    if (isNew || !meta) return;
    let live = true;
    erp.connections(doctype, name).then(x => { if (live) setConn(x); }).catch(() => undefined);
    return () => { live = false; };
  }, [doctype, name, isNew, meta]);
  useEffect(() => {
    if (tab !== 'connections' || isNew || graph) return;
    let live = true;
    erp.erpGraph(doctype, name).then(x => { if (live) setGraph(x); }).catch((e) => { if (live) setError(erpError(e)); });
    return () => { live = false; };
  }, [tab, doctype, name, isNew, graph]);
  const isLocalDraft = isNew && !!search.get('draft');
  useEffect(() => {   // relationship map of a portal-only document
    if (!isLocalDraft || tab !== 'connections' || graph) return;
    erp.localGraph(kind, search.get('draft')!).then(setGraph).catch((x) => setError(erpError(x)));
  }, [isLocalDraft, tab, graph]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (sync?.id && (tab === 'activity' || tab === 'sync')) erp.history(sync.id).then(setHistory).catch(() => undefined); }, [sync?.id, tab, result]);
  useEffect(() => { const h = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); }; window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h); }, [dirty]);

  // Resolve trade currency rates against the connected company's base currency.
  const rateForms = ['Quotation', 'Sales Order', 'Delivery Note', 'Sales Invoice', 'Supplier Quotation', 'Purchase Order', 'Purchase Receipt', 'Purchase Invoice'];
  const hasRates = !!meta && rateForms.includes(doctype) && meta.fields.some(f => f.table === '' && f.key === 'conversion_rate');
  const rateCurrency = String(vals.currency || '');
  const priceCurrency = String(vals.price_list_currency || '');
  const rateDate = String(vals.transaction_date || vals.posting_date || today());
  const rateCompany = String(vals.company || site?.externalCompany || '');
  const [rateNotice, setRateNotice] = useState('');
  const [rateRetry, setRateRetry] = useState(0);
  const previousRateContext = useRef('');
  useEffect(() => {
    if (loading || readOnly || !hasRates || !rateCompany) return;
    const key = JSON.stringify([doctype, name, rateCompany, rateCurrency, priceCurrency, rateDate]);
    if (previousRateContext.current === key && !rateRetry) return;
    const initial = !previousRateContext.current;
    if (site?.externalCompany && rateCompany !== site.externalCompany) {
      setRateNotice('Select the connected ERPNext company to load its exchange rates.');
      return;
    }
    previousRateContext.current = key;
    if (!initial) setVals(old => ({ ...old, conversion_rate: '', ...(meta?.fields.some(f => f.table === '' && f.key === 'plc_conversion_rate') ? { plc_conversion_rate: '' } : {}) }));
    const controller = new AbortController();
    setRateNotice('Loading company exchange rates…');
    apiClient.get('/erp/exchange-rates', { params: { doctype, currency: rateCurrency, priceCurrency, date: rateDate }, signal: controller.signal })
      .then(r => {
        if (controller.signal.aborted) return;
        const data = r.data.data as { companyCurrency: string; conversionRate: number | null; priceListRate: number | null };
        setVals(old => {
          const next = { ...old };
          if (!rateCurrency) next.currency = data.companyCurrency;
          if (!(initial && !isNew && Number(old.conversion_rate) > 0)) next.conversion_rate = data.conversionRate ?? '';
          if (meta?.fields.some(f => f.table === '' && f.key === 'plc_conversion_rate') &&
              !(initial && !isNew && Number(old.plc_conversion_rate) > 0))
            next.plc_conversion_rate = data.priceListRate ?? '';
          return next;
        });
        setRateNotice(data.conversionRate == null || (priceCurrency && data.priceListRate == null)
          ? 'No exchange rate was returned for this date. Check Currency Exchange in ERPNext.' : '');
      })
      .catch(e => { if (!controller.signal.aborted) setRateNotice('Company exchange rates could not be loaded. Check the ERPNext connection and retry.'); });
    return () => controller.abort();
  // Rates are refreshed only when their source context changes.
  }, [loading, readOnly, hasRates, doctype, name, rateCompany, rateCurrency, priceCurrency, rateDate, rateRetry, site?.externalCompany]);

  // ---------- derived form structure ----------
  const header = useMemo(() => (meta?.fields ?? []).filter((f) => f.table === '' && f.type !== 'Table' && f.type !== 'Table MultiSelect' && !f.hidden && fieldVisible(f.dependsOn, vals, isNew)), [meta, vals, isNew]);
  const tables = useMemo(() => (meta?.fields ?? []).filter((f) => f.table === '' && (f.type === 'Table' || f.type === 'Table MultiSelect') && !f.hidden && fieldVisible(f.dependsOn, vals, isNew)), [meta, vals, isNew]);
  const byTab = useMemo(() => {
    const out: Record<string, Map<string, MetaField[]>> = { tax: new Map(), details: new Map(), address: new Map(), terms: new Map(), accounting: new Map(), more: new Map() };
    const sales = ['Quotation','Sales Order','Delivery Note','Sales Invoice','Supplier Quotation','Purchase Order','Purchase Receipt','Purchase Invoice'].includes(doctype);
    header.forEach((f) => {
      const t = ['Customer','Supplier'].includes(doctype) && /^(gstin|gst_category|pan|tax_id|tax_category|tax_withholding_category|is_tax_exempt|tax_exemption_certificate)(_|$)/i.test(f.key) ? 'tax' : sales && ['payment_terms_template', 'terms'].includes(f.key) ? 'terms' : sales && /accounting dimensions|currency and price list|taxes and charges/i.test(f.section)
        ? 'details' : tabOfSection(f.section);
      out[t].set(f.section, [...(out[t].get(f.section) ?? []), f]);
    });
    return out;
  }, [header, doctype]);

  const setVal = (k: string, v: unknown) => { setVals((x) => ({ ...x, [k]: v,
    ...(doctype === 'Quotation' && k === 'quotation_to' && x[k] !== v ? { party_name: '', customer_name: '', customer_address: '' } : {}),
    ...(['customer','supplier','party_name','quotation_to'].includes(k) && x[k] !== v
      ? { contact_person: '', contact_display: '', contact_email: '', contact_mobile: '', contact_phone: '', contact_designation: '' } : {})
  })); setDirty(true); setErrors((e) => { if (!e[k]) return e; const n = { ...e }; delete n[k]; return n; }); };
  const [gstNotice,setGstNotice]=useState('');
  const [gstAddress,setGstAddress]=useState<Record<string,string>>();
  const [gstDetails,setGstDetails]=useState<Record<string,string>>();
  const gstRequest=useRef(0);
  // Restore the GST address when reopening a saved party or its address tab.
  useEffect(()=>{
    const gstin=String(vals.gstin??'').trim().toUpperCase();
    if(tab!=='address'||!['Customer','Supplier'].includes(doctype)||gstAddress||
      !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin))return;
    const controller=new AbortController();
    apiClient.post('/erp/party-gstin',{partyType:doctype,gstin},{signal:controller.signal}).then(r=>{
      if(controller.signal.aborted)return;
      const info=r.data.data, a=info.permanent_address;
      if(a)setGstAddress({gstin,address_title:info.business_name||info.legal_name||gstin,
        address_line1:a.address_line1||'',address_line2:a.address_line2||'',city:a.city||'',
        state:a.state||'',country:a.country||'India',pincode:a.pincode||''});
    }).catch(()=>undefined);
    return ()=>controller.abort();
  },[tab,doctype,vals.gstin,gstAddress]);
  const currentGstin=useRef('');
  currentGstin.current=String(vals.gstin??'').trim().toUpperCase();
  function applyGstDetails(info:Record<string,string>,replace=false) {
    const gstin=currentGstin.current;
    setVals(old=>{
      const next:Vals={...old};
      const candidates:Record<string,string>={customer_name:info.business_name||info.legal_name,
        supplier_name:info.business_name||info.legal_name,pan:gstin.slice(2,12),gst_category:info.gst_category};
      for(const f of meta?.fields??[]){
        const v=candidates[f.key];
        if(f.table!==''||!v||(!replace&&String(old[f.key]??'').trim()&&!(f.key==='gst_category'&&old[f.key]==='Unregistered')))continue;
        if(f.type==='Select'&&!f.options.split('\n').includes(v))continue;
        next[f.key]=v;
      }
      return next;
    });
    setDirty(true);
  }
  async function lookupGstin() {
    if(!['Customer','Supplier'].includes(doctype)||!canEditRole||readOnly)return;
    const gstin=currentGstin.current;
    if(!gstin){setGstNotice('');setGstAddress(undefined);return;}
    if(!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)){
      setGstNotice('Enter a valid 15-character GSTIN.');return;
    }
    const request=++gstRequest.current;
    setGstNotice('Looking up GSTIN…');
    try{
      const r=await apiClient.post('/erp/party-gstin',{partyType:doctype,gstin});
      if(request!==gstRequest.current||currentGstin.current!==gstin)return;
      const info=r.data.data;
      const address=info.permanent_address;
      setGstAddress(address?{gstin,address_title:info.business_name||info.legal_name||gstin,
        address_line1:address.address_line1||'',address_line2:address.address_line2||'',
        city:address.city||'',state:address.state||'',country:address.country||'India',pincode:address.pincode||''}:undefined);
      const details:Record<string,string>={business_name:info.business_name||'',legal_name:info.legal_name||'',
        trade_name:info.trade_name||'',gst_category:info.gst_category||'',status:info.status||''};
      setGstDetails(details);
      applyGstDetails(details);
      setGstNotice(address?'GSTIN details received. Review the address below.':'GSTIN details received. No address was returned by India Compliance.');
    }catch(e){if(request===gstRequest.current&&currentGstin.current===gstin)setGstNotice(erpError(e));}
  }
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
    if (!isNew && header.some(f => f.key === 'contact_person') && vals.contact_person === '') out.contact_person = '';
    if (returnDocument) out.is_return = 1;
    if (isNew && typeof vals.amended_from === 'string' && vals.amended_from) out.amended_from = vals.amended_from;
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

  function issueFields(message: string): MetaField[] {
    const text = message.toLowerCase();
    if (/due date.*(before|posting|invoice date)/i.test(message)) {
      return ['due_date', 'posting_date', 'bill_date', 'transaction_date']
        .map(key => header.find(f => f.key === key)).filter((f): f is MetaField => !!f);
    }
    return header.filter(f => !f.readOnly && f.label.length > 3 && text.includes(f.label.toLowerCase()));
  }

  function goToField(key: string) {
    const field = header.find(f => f.key === key);
    if (!field) return;
    const group = Object.entries(byTab).find(([, sections]) => [...sections.values()].some(fs => fs.some(f => f.key === key)))?.[0] ?? 'details';
    setTab(group); setFocusField(key);
  }

  useEffect(() => {
    if (!focusField) return;
    const timer = window.setTimeout(() => {
      const target = [...document.querySelectorAll<HTMLElement>('[data-document-field]')].find(el => el.dataset.documentField === focusField);
      if (!target) return;
      document.dispatchEvent(new CustomEvent('ed-reveal-field', { detail: target }));
      window.setTimeout(() => {
        (target.firstElementChild as HTMLElement | null)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)')?.focus({ preventScroll: true });
      }, 60);
    }, 30);
    return () => window.clearTimeout(timer);
  }, [focusField, tab]);

  function validate(): boolean {
    const e: Record<string, string> = {};
    header.forEach((f) => { if (f.required && !f.readOnly && f.type !== 'Check' && f.dependsOn === '' && (vals[f.key] === undefined || vals[f.key] === '') && !f.default && !/^(company|currency|naming_series|posting_date|transaction_date)$/.test(f.key)) e[f.key] = `${f.label} is required.`; });
    tables.forEach((t) => { if (t.required && rowsOf(t.key).length === 0) e[t.key] = `${t.label}: add at least one row.`; });
    const due = String(vals.due_date || '').slice(0, 10);
    const dates = [vals.posting_date, vals.bill_date, vals.transaction_date].filter(Boolean).map(v => String(v).slice(0, 10)).sort();
    const start = dates[dates.length - 1];
    if (due && start && due < start && header.some(f => f.key === 'due_date'))
      e.due_date = 'Due Date cannot be before Posting / Supplier Invoice Date.';
    setErrors(e);
    if (Object.keys(e).length) { setTab('details'); setResult({ state: 'Invalid', message: `Fix ${Object.keys(e).length} field${Object.keys(e).length > 1 ? 's' : ''} before saving.`, issues: Object.values(e) }); return false; }
    return true;
  }

  async function ensureManaged(): Promise<string> {
    if (isNew) return portalId.current;
    if (sync?.portalId) return sync.portalId;
    if (!sync?.id) {
      const a = await erp.adopt(doctype, name);
      if (!a.syncId || a.erpName !== name) throw new Error('Could not link this Linked document.');
      setSync({ id: a.syncId, state: a.state, erpName: a.erpName, remoteStatus: a.remoteStatus, portalId: name, portalKind: kind });
    }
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
      toast.show({ variant: 'success', title: 'Saved in the portal', description: doctype === 'Operation' ? 'Nothing was sent to ERPNext.' : 'Nothing was sent to AITS Portal.' });
    } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); }
  }

  async function push(submit: boolean) {
    if (portalOnlyOperation) {
      setResult({ state: 'Blocked', message: 'Select ERPNext ↔ Portal to sync this Operation. You can save a portal draft in Portal only mode.' });
      return;
    }
    if (taxTemplateNotice.startsWith('Loading')) {
      setResult({ state: 'Invalid', message: 'Wait for the tax template to finish loading.' });
      return;
    }
    if (!validate()) return;
    setBusy(submit ? 'submit' : 'sync'); setResult(undefined); setDlg('');
    try {
      const id = await ensureManaged();
      const r = await erp.push(!isNew && sync?.portalKind ? sync.portalKind : kind, id, doctype, payload(), ++revision.current, submit, isNew ? undefined : name);
      setResult(r);
      setSync((s) => ({ ...(s ?? { id: r.syncId ?? 0 }), id: r.syncId ?? s?.id ?? 0, state: r.state, erpName: r.erpName ?? s?.erpName, remoteStatus: r.remoteStatus }));
      if (r.state === 'Synced' && r.erpName) {
        setDirty(false);
        toast.show({ variant: 'success', title: submit ? 'Submitted' : 'Saved', description: r.erpName });
        if (isNew || r.erpName !== name) nav(erpDocPath(doctype, r.erpName), { replace: true, state: { submittedWorkOrder: submit && doctype === 'Work Order' } });
        else {
          if (submit && doctype === 'Work Order') setShowJobCards(true); const d = await erp.doc(doctype, name); setVals(d.doc as Vals); setDocstatus(Number(d.doc.docstatus ?? 0)); setSync(d.sync); setModified({ by: String(d.doc.modified_by ?? ''), at: String(d.doc.modified ?? ''), owner: String(d.doc.owner ?? ''), creation: String(d.doc.creation ?? '') }); }
      } else if (r.state === 'Conflict') setDlg('conflict');
    } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); }
  }

  async function resolve(keep: 'portal' | 'remote') {
    if (portalOnlyOperation && keep === 'portal') {
      setResult({ state: 'Blocked', message: 'Select ERPNext ↔ Portal before sending portal changes to ERPNext.' });
      return;
    }
    if (!sync?.id) return;
    setBusy('resolve'); setDlg('');
    try { const r = await erp.resolve(sync.id, keep); setResult(r); if (r.state === 'Synced' && !isNew) { const d = await erp.doc(doctype, name); setVals({ ...(d.doc as Vals), ...(doctype === 'Operation' ? { __prompt_name: d.doc.name } : {}) }); setDirty(false); setSync(d.sync); } }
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
  const crumbs = [{ label: 'Home', to: '/' }, { label: moduleKey ? ERP_DOCS[moduleKey].label : 'AITS Portal' }, { label: doctype, to: erpListPath(doctype) }, { label: isNew ? 'New' : name }];

  const fieldGrid = (fields: MetaField[]) => {
    const contactParty = doctype === 'Quotation'
      ? { type: String(vals.quotation_to ?? ''), name: String(vals.party_name ?? '') }
      : vals.supplier ? { type: 'Supplier', name: String(vals.supplier) } : { type: 'Customer', name: String(vals.customer ?? '') };
    const renderField = (f: MetaField) => <div key={f.key} data-document-field={f.key} style={{ display: 'contents' }}><FieldInput key={f.key + (f.key === 'party_name' ? String(vals.quotation_to ?? '') : f.key === 'contact_person' ? contactParty.name : '')} parentType={doctype} dynamicTarget={String(vals.quotation_to ?? '')} contactParty={contactParty} f={f} value={f.key==='primary_address'&&!vals[f.key]&&gstAddress
      ? [gstAddress.address_line1,gstAddress.address_line2,[gstAddress.city,gstAddress.state,gstAddress.pincode].filter(Boolean).join(' '),gstAddress.country].filter(Boolean).join('\n')
      : vals[f.key]} readOnly={readOnly || !canEditRole || (f.key === '__prompt_name' && !isNew)} error={errors[f.key]} onBlur={f.key==='gstin' && ['Customer','Supplier'].includes(doctype)?()=>void lookupGstin():undefined} onChange={(v) => setVal(f.key, v)} /></div>;
    const options = fields.filter(f => f.type === 'Check');
    const inputs = fields.filter(f => f.type !== 'Check');
    return <>
      {inputs.length > 0 && <div className="ed-fields">{inputs.map(renderField)}</div>}
      {fields.some(f=>f.key==='gstin')&&gstNotice&&<p role="status">{gstNotice}</p>}
      {fields.some(f=>f.key==='gstin')&&gstDetails&&currentGstin.current===String(vals.gstin??'').trim().toUpperCase()&&<section className="ed-muted" aria-label="GSTIN details">
        <strong>GSTIN details</strong>
        <p>{gstDetails.business_name||gstDetails.legal_name||'Name unavailable'} · {gstDetails.gst_category||'Category unavailable'} · {gstDetails.status||'Status unavailable'}</p>
        {gstAddress&&<p>{[gstAddress.address_line1,gstAddress.address_line2,gstAddress.city,gstAddress.state,gstAddress.pincode,gstAddress.country].filter(Boolean).join(', ')}</p>}
        <button type="button" className="doc-secondary" onClick={()=>applyGstDetails(gstDetails,true)}>Apply GST name, PAN and category</button>
        {gstAddress&&<p>Open Address & Contact → New Address to use this address after saving the party.</p>}
      </section>}
      {options.length > 0 && <fieldset className="ed-options"><legend>Options</legend><div className="ed-options-grid">{options.map(renderField)}</div></fieldset>}
    </>;
  };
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
      <ItemGrid allowCreateItem={canDo(site, 'Inventory', 'create') && !readOnly && canEditRole} allowCreateBatch={doctype === 'Stock Entry' && t.key === 'items'} stockBatches={t.key === 'items'} title={t.label} rows={rowsOf(t.key)} cols={colsOf(meta!, t.key, lookup)} readOnly={readOnly || !canEditRole || t.readOnly} minRows={t.required ? 1 : 0} inlineBlank={t.key === 'items' || t.required}
        onLookupSelect={(index, key, code) => {
          const fields = meta!.fields.filter(f => f.table === t.key);
          if (!fields.some(f => f.key === key && f.type === 'Link' && f.options === 'Item') ||
              !fields.some(f => f.key === 'item_name')) return;
          void erp.doc('Item', code).then(({ doc }) => {
            const itemName = String(doc.item_name ?? '');
            if (!itemName) return;
            setVals(old => {
              const rows = Array.isArray(old[t.key]) ? old[t.key] as Row[] : [];
              if (String(rows[index]?.[key] ?? '') !== code) return old;
              return { ...old, [t.key]: rows.map((row, i) => i === index ? { ...row, item_name: itemName } : row) };
            });
            setDirty(true);
          }).catch(() => { /* Leave the name unchanged if the item cannot be read. */ });
        }}
        newRow={() => ({})} onCellChange={(row, key) => {
          if (key === 'item_code' && meta!.fields.some(f => f.table === t.key && f.key === 'item_name'))
            row = { ...row, item_name: '' };
          return doctype === 'Stock Entry' && t.key === 'items' ? (
          key === 'batch_no' ? { ...row, use_serial_batch_fields: 1, serial_and_batch_bundle: '' } :
          key === 'item_code' || key === 's_warehouse' ? { ...row, batch_no: '', serial_and_batch_bundle: '' } : row) : row;
        }}
        onChange={(r) => setVal(t.key, r)} emptyHint={`No ${t.label.toLowerCase()} yet.`} />
    </div>
  );

  const tradeDocument = ['Quotation', 'Sales Order', 'Delivery Note', 'Sales Invoice', 'Supplier Quotation', 'Purchase Order', 'Purchase Receipt', 'Purchase Invoice'].includes(doctype);
  const tradeSections = () => {
    const sections = [...byTab.details.entries()].map(([section, fields]) => ({
      section, fields: fields.filter(f => !noteFields.some(n => n.key === f.key))
    })).filter(s => s.fields.length);
    const primary = sections.filter(s => !s.section || /^details$|^document details$|^customer details$/i.test(s.section));
    const itemSections = sections.filter(s => /^items$|^item details$/i.test(s.section));
    const taxSections = sections.filter(s => /^taxes and charges$|^taxes & charges$/i.test(s.section));
    const totalsSections = sections.filter(s => /^totals$|^total$|^tax breakup$|^gst breakup$/i.test(s.section));
    const secondary = sections.filter(s => ![...primary, ...itemSections, ...taxSections, ...totalsSections].includes(s));
    return <>
      {primary.map(s => <Section key={s.section} title={s.section || 'Details'}>{fieldGrid(s.fields)}</Section>)}
      {itemSections.map(s => <div key={s.section}>{fieldGrid(s.fields)}</div>)}
      {itemsKey && gridFor(tables.find(t => t.key === itemsKey)!)}
      {taxSections.map(s => <div key={s.section}>{fieldGrid(s.fields)}</div>)}
      {taxTemplateNotice && <div className="ed-muted" role="status">{taxTemplateNotice} {!taxTemplateNotice.startsWith('Loading') &&
        <button type="button" className="doc-secondary" onClick={() => setTaxTemplateRetry(n => n + 1)}>Retry tax template</button>}</div>}
      {taxesKey && gridFor(tables.find(t => t.key === taxesKey)!)}
      {totalsSections.map(s => <Section key={s.section} title={s.section}>{fieldGrid(s.fields)}</Section>)}
      {itemsKey && (calc.gross > 0 || !submitted) && <DocTotals t={calc} currency={currency} outstanding={vals.outstanding_amount == null ? undefined : Number(vals.outstanding_amount)} />}
      {secondary.length > 0 && <Section title="Additional details" defaultOpen={false} hint={String(secondary.length)}>
        {secondary.map(s => <Section key={s.section} title={s.section || 'Other fields'} defaultOpen={false}>{fieldGrid(s.fields)}</Section>)}
      </Section>}
    </>;
  };
  const defaultTabs: DocTab[] = !meta ? [] : [
    { key: 'details', label: 'Details', content: <>{tradeDocument ? <>{rateNotice && <div role="status" className="ed-muted">{rateNotice} <button type="button" className="doc-secondary" onClick={() => { previousRateContext.current = ''; setRateRetry(n => n + 1); }}>Retry rates</button></div>}{tradeSections()}</> : <>{tabFields('details')}{doctype === 'Payment Entry' && !readOnly && <PaymentAllocation vals={vals} setVal={setVal} rows={rowsOf('references')} readOnly={readOnly || !canEditRole} />}{doctype === 'Journal Entry' && tables.filter(t => t.key === 'accounts').map(gridFor)}{itemsKey && gridFor(tables.find((t) => t.key === itemsKey)!)}{taxesKey && ['Sales Order','Delivery Note','Sales Invoice','Quotation'].includes(doctype) && gridFor(tables.find(t => t.key === taxesKey)!)}{itemsKey && (calc.gross > 0 || !submitted) && <DocTotals t={calc} currency={currency} outstanding={vals.outstanding_amount == null ? undefined : Number(vals.outstanding_amount)} />}</>}</> },
    { key: 'payments', label: 'Payments', hidden: !['Sales Invoice','Purchase Invoice'].includes(doctype) || !tables.some(t => ['advances','payments'].includes(t.key)), content: <>{tables.filter(t => ['advances','payments'].includes(t.key)).map(gridFor)}</> },
    { key: 'address', label: 'Address & Contact', hidden: !['Customer','Supplier'].includes(doctype) && byTab.address.size === 0, content: <>{['Customer','Supplier'].includes(doctype) && <CustomerLinks partyType={doctype as 'Customer'|'Supplier'} gstAddress={gstAddress} customer={isNew ? '' : name} address={String(vals[doctype.toLowerCase()+'_primary_address'] ?? '')} contact={String(vals[doctype.toLowerCase()+'_primary_contact'] ?? '')} canCreate={!isNew && !readOnly && canDo(site, moduleKey??'', 'create') && !!permissionModule && can(permissionModule+'.Create')} canUpdate={!isNew && !readOnly && canEditRole} dirty={dirty} onPrimary={(key,value,d)=>setVals(old=>({...old,[key]:value,
      ...(key.endsWith('_address')&&d?{primary_address:[d.address_line1,d.address_line2,[d.city,d.state,d.pincode].filter(Boolean).join(' '),d.country,d.gstin?'GSTIN: '+d.gstin:''].filter(Boolean).join('\n')}:{}),
      ...(key.endsWith('_contact')&&d?{email_id:d.email_id||'',mobile_no:d.mobile_no||''}:{})}))} />}{['Customer','Supplier'].includes(doctype) ? [...byTab.address.entries()].map(([section, fields]) => { const remaining = fields.filter(f => !['customer_primary_address','customer_primary_contact','supplier_primary_address','supplier_primary_contact'].includes(f.key)); return remaining.length ? <Section key={section} title={section || 'Address details'}>{fieldGrid(remaining)}</Section> : null; }) : tabFields('address')}</> },
    { key: 'tax', label: 'Tax', hidden: !['Customer','Supplier'].includes(doctype) || byTab.tax.size===0, content: <>{tabFields('tax')}</> },
    { key: 'taxes', label: 'Taxes & Charges', hidden: !taxesKey || tradeDocument, content: <>{taxesKey && gridFor(tables.find((t) => t.key === taxesKey)!)}{taxesKey && <DocTotals t={calc} currency={currency} />}</> },
    { key: 'terms', label: 'Terms', hidden: byTab.terms.size === 0 && !tables.some(t => t.key === 'payment_schedule'), content: <>{tabFields('terms')}{tables.filter(t => t.key === 'payment_schedule').map(gridFor)}</> },
    { key: 'accounting', label: 'Accounting', hidden: byTab.accounting.size === 0, content: <>{tabFields('accounting')}</> },
    
    { key: 'more', label: 'More Info', content: <>{tabFields('more')}{tables.filter((t) => t.key !== itemsKey && t.key !== taxesKey && t.key !== 'payment_schedule' && !(['Sales Invoice','Purchase Invoice'].includes(doctype) && ['advances','payments'].includes(t.key)) && !(doctype === 'Journal Entry' && t.key === 'accounts')).map(gridFor)}{meta.unsupported.length > 0 && <Section title="Fields not editable here" defaultOpen={false} hint={`${meta.unsupported.length}`}><ul className="ed-unsupported">{meta.unsupported.slice(0, 40).map((u) => <li key={u}>{u}</li>)}</ul></Section>}</> },
    { key: 'connections', label: 'Connections', hidden: isNew && !isLocalDraft, badge: conn?.connections.reduce((s, c) => s + c.count, 0), content: isLocalDraft ? <div id="ed-map">{graph ? <RelationshipMap graph={graph} /> : <Skeleton rows={3} />}</div> : conn ? <>
        <Connections workOrder={doctype === 'Work Order' ? name : undefined} counts={conn.connections} creates={conn.creates} graph={graph} canCreate={canDo(site, moduleKey ?? '', 'create')} onCreate={create} onMap={() => document.getElementById('ed-map')?.scrollIntoView({ behavior: 'smooth' })} />
        <div id="ed-map">{graph ? <RelationshipMap graph={graph} /> : <Skeleton rows={3} />}</div></> : <Skeleton /> },
    { key: 'sync', label: 'Sync history', hidden: !sync?.id, content: <SyncPanel sync={sync} history={history} onReconcile={reconcile} onRetry={async () => { if (!sync?.id || portalOnlyOperation) return; setBusy('retry'); try { setResult(await erp.retry(sync.id)); } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); } }} busy={!!busy || portalOnlyOperation} /> },
    { key: 'activity', label: 'Activities', content: <Activity docKey={docKey} panelState={panelState} history={history} canComment={canDo(site, moduleKey ?? '', 'read') || !!site} /> },
    { key: 'notes', label: 'Notes', hidden: !noteFields.length, content: <Section title="Document notes">{fieldGrid(noteFields)}</Section> },
  ];

  // BOM follows the AITS Portal production form sections. Field definitions and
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
  const transferred = Number(vals.material_transferred_for_manufacturing) || 0;
  const loss = Number(vals.process_loss_qty) || 0;
  const remainingProduction = Math.max(0, planned - produced - loss);
  // Job Card transfers and separate consumption can leave the order's transfer
  // aggregate at zero. AITS Portal validates the Manufacture draft against stock.
  const finishAvailable = Number(vals.skip_transfer) === 1 ? remainingProduction
    : transferred > 0 ? Math.max(0, transferred - produced - loss)
    : String(vals.status) === 'In Process' ? remainingProduction : 0;
  const canFinish = doctype === 'Work Order' && docstatus === 1 && !['Stopped', 'Closed', 'Completed', 'Cancelled'].includes(String(vals.status)) && finishAvailable > 0.000001;
  const woProgress = <div style={{ padding: '12px 0' }}>
    <progress aria-label="Production progress" value={Math.max(0, Math.min(produced, planned || 1))} max={planned > 0 ? planned : 1} style={{ width: '100%' }} />
    <p>{Number.isFinite(produced) ? produced : 0} items produced</p>
  </div>;
  const woTabs: DocTab[] = [
    { key: 'details', label: 'Production Item', content: woContent('details') },
    { key: 'configuration', label: 'Configuration', content: woContent('configuration') },
    { key: 'operations', label: 'Operations', content: woContent('operations') },
    ...(!isNew ? [{ key: 'material-tracking', label: 'Material Tracking', content: <MaterialTracking order={name} /> }] : []),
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
    { key: 'sheets', label: 'Manufacturing Sheets', hidden: isNew, content: <ConnectedManufacturingSheets card={name} /> },
    { key: 'scrap', label: 'Scrap Items', content: jobContent('scrap') },
    { key: 'more', label: 'More Information', content: jobContent('more') },
    ...defaultTabs.filter(t => ['connections', 'sync', 'activity'].includes(t.key)),
  ];
  // Item fields and child tables remain backed by the connected site's metadata.
  const itemGroups = [
    { key: 'details', label: 'Details' }, { key: 'inventory', label: 'Inventory' },
    { key: 'accounting', label: 'Accounting' }, { key: 'purchasing', label: 'Purchasing' },
    { key: 'sales', label: 'Sales' }, { key: 'tax', label: 'Tax' },
    { key: 'quality', label: 'Quality' }, { key: 'manufacturing', label: 'Manufacturing' }
  ];
  const itemGroup = (f: MetaField): string => {
    const k = f.key.toLowerCase(), s = f.section.toLowerCase();
    if (['uoms', 'description'].includes(k)) return 'details';
    if (['barcodes', 'reorder_levels'].includes(k)) return 'inventory';
    if (k === 'item_defaults') return 'accounting';
    if (k === 'taxes' || /tax|hsn|gst|input_tax/.test(k)) return 'tax';
    if (/inspection|quality/.test(k)) return 'quality';
    if (/manufactur|subcontract|supply_raw/.test(k)) return 'manufacturing';
    if (/purchase|supplier|lead_time|safety_stock|minimum_order/.test(k)) return 'purchasing';
    if (/sales|selling|customer_items|commission|max_discount/.test(k)) return 'sales';
    if (/valuation|shelf_life|warranty|weight|end_of_life|negative_stock|batch|serial|opening_stock|default_material_request/.test(k)) return 'inventory';
    if (/account|deferred|expense|income|cost_center/.test(k)) return 'accounting';
    if (/tax|gst/.test(s)) return 'tax';
    if (/quality|inspection/.test(s)) return 'quality';
    if (/manufactur/.test(s)) return 'manufacturing';
    if (/purchas|supplier|foreign trade/.test(s)) return 'purchasing';
    if (/sales|customer/.test(s)) return 'sales';
    if (/account|deferred/.test(s)) return 'accounting';
    if (/inventory|barcode|re.order|serial|batch/.test(s)) return 'inventory';
    return 'details';
  };
  const itemTabs: DocTab[] = itemGroups.map(g => ({
    ...g, content: <>
      {header.filter(f => itemGroup(f) === g.key).length > 0 &&
        fieldGrid(header.filter(f => itemGroup(f) === g.key))}
      {tables.filter(f => itemGroup(f) === g.key).map(gridFor)}
    </>
  }));
  const tabs = doctype === 'Item' ? [...itemTabs, ...defaultTabs.filter(t => ['connections', 'sync', 'activity'].includes(t.key))]
    : doctype === 'BOM' ? bomTabs : doctype === 'Work Order' ? woTabs : doctype === 'Job Card' ? jobTabs : defaultTabs;

  if (loading) return <div className="ed-page"><Skeleton rows={8} /></div>;
  if (error && !meta) return <div className="ed-page"><Alert>{error}</Alert><button type="button" className="doc-secondary" onClick={() => nav(erpListPath(doctype))}>Back to {doctype} list</button></div>;
  if (!meta) return <div className="ed-page"><Empty title="Document type unavailable" /></div>;

  async function closeOrder() {
    setDlg(''); setBusy('close-order');
    try {
      await apiClient.post('/erp/manufacturing/close-work-order', { name });
      toast.show({ variant: 'success', title: 'Work Order closed', description: name });
      window.location.reload();
    } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); }
    finally { setBusy(''); }
  }

  async function cancelDocument() {
    setBusy('cancel'); setDlg(''); setResult(undefined);
    try {
      await erp.cancel(doctype, name);
      const d = await erp.doc(doctype, name);
      setVals(d.doc as Vals); setDocstatus(Number(d.doc.docstatus ?? 0)); setSync(d.sync); setDirty(false);
      toast.show({ variant: 'success', title: 'Document cancelled', description: name });
    } catch (e) { setResult({ state: 'Failed', message: erpError(e) + ' Refresh the document to confirm its status before retrying.' }); }
    finally { setBusy(''); }
  }

  function amendDocument() {
    const copy: Vals = {};
    for (const [key, value] of Object.entries(vals)) {
      if (['name','docstatus','status','creation','modified','modified_by','owner','amended_from'].includes(key)) continue;
      copy[key] = Array.isArray(value) ? value.map(row => {
        if (!row || typeof row !== 'object') return row;
        const clean = { ...row } as Vals;
        for (const k of ['name','parent','parenttype','parentfield','docstatus','creation','modified','owner']) delete clean[k];
        return clean;
      }) : value;
    }
    copy.amended_from = name;
    nav(erpNewPath(doctype), { state: { prefill: { fields: copy, source: `${doctype} ${name} (amendment)` } } });
  }

  const toolbar = (
    <>
      {doctype === 'Operation' && <>
        <button type="button" className="doc-secondary" role="switch" aria-label="ERPNext ↔ Portal sync"
          aria-checked={operationSyncEnabled} disabled={!!busy}
          title="Switch between local draft saves and ERPNext sync. Switching keeps your current fields."
          onClick={() => setOperationSyncEnabled(enabled => !enabled)}>
          <RefreshCw size={15} /> {operationSyncEnabled ? 'ERPNext ↔ Portal' : 'Portal only'}
        </button>
        {!isNew && operationSyncEnabled && <button type="button" className="doc-secondary" disabled={!!busy}
          onClick={async () => {
            if (dirty && !window.confirm('Replace unsaved changes with the latest Operation from ERPNext?')) return;
            setBusy('pull'); setResult(undefined);
            try {
              const d = await erp.doc(doctype, name);
              setVals({ ...(d.doc as Vals), __prompt_name: d.doc.name });
              setDocstatus(Number(d.doc.docstatus ?? 0)); setSync(d.sync); setDirty(false); setErrors({});
              setModified({ by: String(d.doc.modified_by ?? ''), at: String(d.doc.modified ?? ''), owner: String(d.doc.owner ?? ''), creation: String(d.doc.creation ?? '') });
              toast.show({ variant: 'success', title: 'Loaded from ERPNext', description: name });
            } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); }
            finally { setBusy(''); }
          }}><RefreshCw size={15} /> {busy === 'pull' ? 'Loading…' : 'Refresh from ERPNext'}</button>}
      </>}
      {doctype === 'Work Order' && !isNew && docstatus === 1 && !['Closed', 'Cancelled'].includes(String(vals.status)) &&
        canDo(site, 'Manufacturing', 'update') && <DocMenu label="Status">
          <button type="button" disabled={!!busy} onClick={() => setDlg('close-order')}>Close</button>
        </DocMenu>}
      {!isNew && doctype === 'Production Plan' && <PlanRequirements name={name} />}
      {!isNew && doctype === 'Job Card' && docstatus === 0 && !readOnly &&
        <JobCardWorkflow name={name} values={vals} busy={!!busy || dirty}
          onOpen={(r) => nav(erpNewPath(r.doctype), { state: { prefill: { fields: r.fields, source: r.source } } })}
          onError={(message) => setResult({ state: 'Failed', message })}
          onOrder={(order) => nav(erpDocPath('Work Order', order))}
          canUpdate={canDo(site, 'Manufacturing', 'update')} canSubmit={canDo(site, 'Manufacturing', 'submit')}
          onAction={async (action, quantity, employees) => {
            setBusy('job');
            try {
              await erp.jobCardAction(name, action, quantity, employees);
              const d = await erp.doc('Job Card', name);
              setVals(d.doc as Vals); setDocstatus(Number(d.doc.docstatus ?? 0)); setSync(d.sync);
              setDirty(false); setResult(undefined);
              toast.show({ variant: 'success', title: action === 'submit' ? 'Job Card submitted' : 'Job Card updated', description: name });
            } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); throw e; }
            finally { setBusy(''); }
          }} />}
      {!isNew && canFinish && <ManufacturingActions doctype="Work Order" name={name} busy={!!busy}
        finishOnly finishQuantity={finishAvailable}
        onOpen={(r) => nav(erpNewPath(r.doctype), { state: { prefill: { fields: r.fields, source: r.source } } })}
        onError={(message) => setResult({ state: 'Failed', message })} />}
      {!isNew && docstatus === 1 && doctype !== 'Job Card' && <ManufacturingActions doctype={doctype} name={name} busy={!!busy} transferAgainst={String(vals.transfer_material_against ?? '')} skipTransfer={Number(vals.skip_transfer) === 1} hasOperations={rowsOf('operations').length > 0}
        plannedQuantity={planned} producedQuantity={produced} transferredQuantity={transferred}
        onOpen={(r) => nav(erpNewPath(r.doctype), { state: { prefill: { fields: r.fields, source: r.source } } })}
        onError={(message) => setResult({ state: 'Failed', message })} />}
      {!isNew && !['BOM', 'Work Order', 'Job Card'].includes(doctype) && conn && conn.creates.some((c) => c.allowed) && <DocMenu label="Create">{conn.creates.filter((c) => c.allowed).map((c) => <button key={c.label} type="button" disabled={!canDo(site, moduleKey ?? '', 'read') || !!busy || docstatus !== 1} title={docstatus !== 1 ? 'AITS Portal only creates follow-on documents from a submitted document.' : undefined} onClick={() => create(c.label)}>{c.label}</button>)}</DocMenu>}
      {!isNew && ['Delivery Note', 'Sales Invoice', 'Purchase Receipt', 'Purchase Invoice', 'Stock Entry', 'Stock Reconciliation', 'Journal Entry', 'Payment Entry'].includes(doctype) && <DocMenu label="Preview">
        {(['Delivery Note', 'Sales Invoice', 'Purchase Receipt', 'Purchase Invoice', 'Stock Entry', 'Stock Reconciliation'].includes(doctype)) && <Link to={`/erp/m/inventory/stock-ledger?${new URLSearchParams({voucher: name, voucherType: doctype})}`}>Stock Ledger</Link>}
        <Link to={`/erp/m/accounting/general-ledger?${new URLSearchParams({voucher: name, voucherType: doctype})}`}>Accounting Ledger</Link>
      </DocMenu>}
      {!isNew && doctype !== 'Job Card' && <button type="button" className="doc-secondary" onClick={() => window.print()}><Printer size={15} /> Print</button>}
      {!isNew && doctype !== 'Job Card' && <button type="button" className="doc-secondary" disabled={!!busy} onClick={pdf}><FileDown size={15} /> PDF</button>}
      {!readOnly && canEditRole && <SalesSourcePicker doctype={doctype} returnDocument={returnDocument}
        onMapped={(fields, source) => { setVals({ ...defaults(meta), ...(!isNew ? vals : {}), ...fields, ...(returnDocument ? {is_return: 1} : {}) }); setFromNote(source); setDirty(true); setTab('details'); }} />}
      {!isNew && doctype === 'Item' && canDo(site, 'Inventory', 'read') && <DocMenu label="View">
        {([['stock-balance', 'Stock Balance'], ['stock-ledger', 'Stock Ledger'], ['stock-projected', 'Stock Projected Qty']] as const).map(([page, label]) =>
          <Link key={page} to={`/erp/m/inventory/${page}?${new URLSearchParams({item: String(vals.item_code || name)})}`}>{label}</Link>)}
      </DocMenu>}
      <DocMenu more>
        {doctype === 'Job Card' && !isNew && <>
          <button type="button" onClick={() => window.print()}><Printer size={14} /> Print</button>
          <button type="button" disabled={!!busy} onClick={pdf}><FileDown size={14} /> PDF</button>
        </>}
        {!isNew && <Link to={erpListPath(doctype)}>Back to {doctype} list</Link>}
        {!isNew && <button type="button" onClick={() => setTab('connections')}><Network size={14} /> Relationship map</button>}
        {sync?.id && <button type="button" onClick={() => setTab('sync')}><History size={14} /> Synchronisation history</button>}
        <button type="button" onClick={() => { const f = payload(); nav(erpNewPath(doctype), { state: { prefill: { fields: f, source: `${doctype} ${name || ''} (duplicate)` } } }); }}><Copy size={14} /> Duplicate</button>
        <button type="button" onClick={async () => { setBusy('meta'); try { await erp.meta(doctype, true); window.location.reload(); } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); setBusy(''); } }}><RefreshCw size={14} /> Refresh field definitions</button>
      </DocMenu>
      {!readOnly && canEditRole && (doctype !== 'Job Card' || dirty || isNew) && <button type="button" className="doc-secondary" disabled={!!busy || !dirty && !isNew} onClick={saveLocal}><Save size={15} /> {busy === 'save' ? 'Saving…' : 'Save draft'}</button>}
      {!isNew && meta?.submittable && docstatus === 1 && canDo(site, moduleKey ?? '', 'update') && canDo(site, moduleKey ?? '', 'submit') && !!permissionModule && can(permissionModule + '.Edit') &&
        <button type="button" className="doc-secondary" disabled={!!busy} onClick={() => setDlg('cancel')}>Cancel</button>}
      {!isNew && meta?.submittable && docstatus === 2 && canCreateDraft &&
        <button type="button" className="doc-primary" disabled={!!busy} onClick={amendDocument}>Amend</button>}
      {submitAllowed && doctype !== 'Job Card' && <button type="button" className="doc-secondary" disabled={!!busy || dirty} title={dirty ? 'Save & Sync your changes first' : undefined} onClick={() => setDlg('submit')}><Send size={15} /> Submit</button>}
      {!readOnly && (doctype !== 'Job Card' || dirty || isNew) && <button type="button" className="doc-primary" disabled={!!busy || portalOnlyOperation || !writeAllowed || (!isNew && !dirty && sync?.state === 'Synced')} onClick={() => push(false)}
        title={portalOnlyOperation ? 'Select ERPNext ↔ Portal to enable sync.' : !writeAllowed ? 'AITS Portal writing is not enabled for this module. Ask an administrator, or keep working in the portal.' : undefined}>
        <CloudUpload size={15} /> {busy === 'sync' ? 'Syncing…' : 'Save & Sync'}</button>}
    </>
  );

  const duplicateStockEntry = doctype === 'Stock Entry' ? result?.message?.match(/Stock Entries already created for Work Order [^:]+:\s*([A-Za-z0-9_./-]+)/i)?.[1] : undefined;

  const notice = (
    <>
      {doctype === 'Operation' && <Alert tone="info" role="status">{portalOnlyOperation
        ? 'Portal only: Save draft keeps your Operation locally. ERPNext sync is disabled; linked field suggestions still come from ERPNext.'
        : 'ERPNext ↔ Portal: Save & Sync sends changes to ERPNext. Open an existing Operation to refresh its latest values from ERPNext.'}</Alert>}
      {!isNew && <DocumentNavigation doctype={doctype} values={{ ...vals, name: name }} meta={meta} dirty={dirty} />}

      {fromNote && <Alert tone="info" role="status">Created from {fromNote}. Review and edit, then Save draft or Save &amp; Sync.</Alert>}
      {!isNew && submitted && <Alert tone="info" role="status">This document is {docstatus === 2 ? 'cancelled' : 'submitted'} in AITS Portal and cannot be edited here. {docstatus === 2 ? 'Use Amend to create a linked replacement where permitted.' : 'Use Cancel or Create where permitted.'}</Alert>}
      {!writeAllowed && !submitted && <Alert tone="warn" role="status">Document sync is off for {moduleKey ? ERP_DOCS[moduleKey].label : 'this module'}. You can still save a portal draft.</Alert>}
      {result && <ResultBar r={result} onReconcile={reconcile} busy={!!busy} />}
      {result && ['Invalid', 'Failed', 'Blocked'].includes(result.state) && (() => {
        const fields = [...new Map([result.message, ...(result.issues ?? [])].flatMap(issueFields).map(f => [f.key, f])).values()];
        return fields.length ? <div className="ed-row" aria-label="Navigate to validation fields">
          <span>Go to field</span>{fields.map(f => <button type="button" className="doc-secondary" key={f.key} onClick={() => { setFocusField(''); window.setTimeout(() => goToField(f.key), 0); }}>{f.label}</button>)}
        </div> : null;
      })()}
      {duplicateStockEntry && <div className="ed-row"><button type="button" className="doc-secondary" onClick={() => nav(erpDocPath('Stock Entry', duplicateStockEntry))}><ExternalLink size={15} /> Open {duplicateStockEntry}</button><small>Check the existing entry before creating another.</small></div>}
      {error && <Alert>{error}</Alert>}
    </>
  );

  return (
    <>
      <DocumentLayout crumbs={crumbs} title={title} number={isNew ? undefined : name} status={statusText} sync={sync?.state ?? (isNew ? 'PortalOnly' : 'Remote')} erpName={sync?.erpName && sync.erpName !== name ? sync.erpName : undefined}
        onSyncClick={() => sync?.id && setTab('sync')} toolbar={toolbar} notice={notice} tab={tab} onTab={(next) => { if (next === tab || confirmLeaveSheet()) setTab(next); }} tabs={tabs}
        sidebar={docKey ? <DocumentSidebar docKey={docKey} canEdit={canEditRole && !readOnly} panelState={panelState}
          facts={[
            { label: 'Created by', value: modified.owner || '—' }, { label: 'Created', value: fmtDate(modified.creation) },
            { label: 'Last modified by', value: modified.by || '—' }, { label: 'Last modified', value: fmtDate(modified.at) },
            { label: 'Linked document', value: sync?.erpName ?? (isNew ? 'Not created yet' : name) }, { label: 'Sync', value: sync?.state ?? (isNew ? 'Portal only' : 'Available in AITS Portal') },
          ]} /> : undefined} />
      {showJobCards && doctype === 'Work Order' && <JobCardsCreated order={sync?.erpName || name} onClose={() => setShowJobCards(false)}
        onOpen={card => { setShowJobCards(false); nav(erpDocPath('Job Card', card)); }} />}
      <ConfirmDialog open={dlg === 'close-order'} title={`Close Work Order ${name}?`} confirmLabel="Close Work Order" danger busy={busy === 'close-order'} onConfirm={closeOrder} onCancel={() => setDlg('')}>
        <p>Closing the Work Order is permanent in AITS Portal. Check outstanding production and Job Cards before continuing.</p>
      </ConfirmDialog>
      <ConfirmDialog open={dlg === 'cancel'} title={`Cancel ${doctype} ${name}?`} confirmLabel="Cancel document" danger busy={busy === 'cancel'} onConfirm={cancelDocument} onCancel={() => setDlg('')}>
        <p>Cancellation may reverse stock or accounting entries. Linked documents can prevent cancellation. Review the document before continuing.</p>
      </ConfirmDialog>
      <ConfirmDialog open={dlg === 'submit'} title={`Submit ${doctype} ${name}?`} confirmLabel="Submit" busy={busy === 'submit'} onConfirm={() => push(true)} onCancel={() => setDlg('')}>
        <p>Submitting makes this document final in AITS Portal and may post stock or accounting entries. It can only be undone by cancelling it in AITS Portal.</p>
      </ConfirmDialog>
      <ConfirmDialog open={dlg === 'conflict'} title="AITS Portal changed after your last sync" confirmLabel="Keep my version (overwrite AITS Portal)" danger busy={busy === 'resolve'} onConfirm={() => resolve('portal')} onCancel={() => setDlg('')}>
        <p>Someone edited this document in AITS Portal since you opened it. Overwriting replaces their changes with yours.</p>
        <p><button type="button" className="doc-secondary" onClick={() => resolve('remote')}>Keep the Saved version instead</button></p>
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
      {r.state === 'Unconfirmed' && <> <button type="button" className="doc-secondary" disabled={busy} onClick={onReconcile}>Check connection</button></>}
    </Alert>
  );
}

export function SyncPanel({ sync, history, onReconcile, onRetry, busy }: { sync?: SyncInfo; history?: { at: string; action: string; outcome: string; detail?: string; actedBy: string }[]; onReconcile: () => void; onRetry: () => void; busy: boolean }) {
  if (!sync) return <Empty title="Not synchronised" />;
  return (
    <section className="ed-sync-panel" aria-label="Sync history">
      <dl className="ed-facts ed-facts-row"><div><dt>State</dt><dd>{sync.state}</dd></div><div><dt>Linked document</dt><dd>{sync.erpName ?? '—'}</dd></div><div><dt>Last success</dt><dd>{fmtDate(sync.lastSuccess)}</dd></div><div><dt>Retries</dt><dd>{sync.retryCount ?? 0}</dd></div></dl>
      {sync.error && <Alert>{sync.error}</Alert>}
      <div className="ed-row">
        {sync.state === 'Unconfirmed' && <button type="button" className="doc-secondary" disabled={busy} onClick={onReconcile}>Check connection</button>}
        {sync.state === 'Failed' && <button type="button" className="doc-secondary" disabled={busy} onClick={onRetry}>Retry</button>}
      </div>
      <div className="ed-sync-table-wrap ed-grid-scroll" role="region" aria-label="Sync history entries" tabIndex={0}><table className="ed-sync-table"><thead><tr><th scope="col">When</th><th scope="col">Action</th><th scope="col">Result</th><th scope="col">Detail</th><th scope="col">By</th></tr></thead>
        <tbody>{(history ?? []).map((h, i) => <tr key={i}><td>{fmtDate(h.at)}</td><td>{h.action}</td><td><span className="ed-sync-result" data-result={h.outcome.toLowerCase()}>{h.outcome}</span></td><td>{h.detail ?? '—'}</td><td>{h.actedBy}</td></tr>)}
          {(history ?? []).length === 0 && <tr><td colSpan={5} className="ed-grid-empty">No history yet.</td></tr>}</tbody></table></div>
    </section>
  );
}




