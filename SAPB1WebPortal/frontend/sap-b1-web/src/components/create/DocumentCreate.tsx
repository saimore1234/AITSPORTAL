import {DocumentTabs,DocumentHeading,ItemGrid,Section} from './DocumentParts';
import {saveDraft} from './PortalDrafts';
import type {Data as CrmData} from '../../features/crm/catalog';
import {apiClient as crmClient} from '../../api/client';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import ItemPicker from '../purchase/ItemPicker';
import { getWarehouses } from '../../api/warehouses';
import { apiClient } from '../../api/client';
import { erp } from '../../api/erp';
import { apiError, findDocType, getCopyFrom, getItemPrice, getPartnerProfile, newIdempotencyKey, type CopyFrom, type PartnerAddress, type PartnerProfile } from '../../api/sapCreate';


import BusinessPartnerSelect from './BusinessPartnerSelect';
import { ErrorBox, Field, useLookup } from './formKit';
import type { ItemListItem, Warehouse } from '../../types';

interface Row {
  id: number; itemCode: string; itemName: string; qty: string; wh: string; price: string; disc: string; tax: string; ship: string;
  baseKind?: string; baseEntry?: number; baseLine?: number; maxQty?: number;
}
let rid = 1;
const blankRow = (): Row => ({ id: rid++, itemCode: '', itemName: '', qty: '1', wh: '', price: '', disc: '', tax: '', ship: '' });
const today = () => new Date().toISOString().slice(0, 10);
const num = (s: string) => (s.trim() === '' ? 0 : Number(s));
const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const addressText = (a?: PartnerAddress) => (a ? [a.street, a.block, a.city, [a.state, a.zipCode].filter(Boolean).join(' '), a.country].filter(Boolean).join(', ') + (a.gstin ? ` · GSTIN ${a.gstin}` : '') : '');

/** A titled section of the form: the same layout on every document type, so people learn it once. */
/**
 * One create form for every purchase/sales document type. The behaviour that differs between types (supplier vs customer,
 * which documents it can be copied from, the due-date wording, the SAP entity) comes from the document type — each document
 * is sent to its own SAP endpoint; they are not treated as interchangeable.
 */
export default function DocumentCreate({ module, kind }: { module: 'purchase' | 'sales'; kind: string }) {
  const type = findDocType(module, kind)!;
  const purchase = module === 'purchase';
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [copyOpen,showCopy]=useState(false);
  const [sourceKind,source]=useState(type.from[0]??'');
  const [entry,choose]=useState('');
  const [opps,options]=useState<CrmData['rows']>([]);
  const [searchBase,filterBase]=useState('');
  const [baseList,bases]=useState<{docEntry:number,docNum:number,customerName?:string,vendorName?:string}[]>([]);
  const [sourceError,sourceFailed]=useState(false)
  const [drafts,setDrafts]=useState<{id:number,kind:string,payload:string}[]>([]);
  useEffect(()=>{if(!copyOpen||type.from.length===0)return;apiClient.get<{id:number,kind:string,payload:string}[]>("/portal-documents/"+module).then(({data})=>setDrafts(data.filter(d=>type.from.includes(d.kind)))).catch(()=>setDrafts([]))},[copyOpen,module,type]);
  useEffect(()=>{
    if(!sourceKind||params.get('copyFrom')||params.get('serviceCustomer'))return
    const ac=new AbortController()
    const timer=setTimeout(()=>{
      crmClient.get('/'+module+'/'+sourceKind,{signal:ac.signal,params:{page:1,pageSize:30,status:'Open',search:searchBase}})
      .then(r=>{if(!ac.signal.aborted){bases(r.data.data.items);sourceFailed(false)}})
      .catch(()=>{if(!ac.signal.aborted)sourceFailed(true)})
    },300)
    return ()=>{clearTimeout(timer);ac.abort()}
  },[module,sourceKind,searchBase,params])
  const oppId=params.get('crmOpp');
  const [crmReady,ready]=useState(false);
  const fromCrm=!purchase && kind==='quotations' && can('CRM.View');
  useEffect(()=>{
    if(!fromCrm)return;
    let live=true;
    crmClient.get<CrmData>('/crm').then(({data})=>{
      if(!live)return;
      const list=data.rows.filter(r=>r.kind==='opportunity');
      options(list)
      const o=list.find(r=>String(r.id)===oppId);
      if(!o){if(oppId)setError('Opportunity unavailable.');return}
      const bp=data.rows.find(r=>r.kind==='customer'&&String(r.id)===o.fields.customer)
      if(bp?.fields.code)setCard(bp.fields.code)
      ready(true)
      setRemarks(('CRM opportunity #'+o.id+' · '+o.fields.name).slice(0,254))
    }).catch(()=>{if(live&&oppId)setError('Could not load CRM opportunity.')})
    return ()=>{live=false}
  },[fromCrm,oppId]);

  const taxes = useLookup('tax-codes'); const priceLists = useLookup('price-lists', !purchase);
  const terms = useLookup('payment-terms'); const staff = useLookup('sales-employees'); const shipping = useLookup('shipping-types');
  const currencies = useLookup('currencies'); const projects = useLookup('projects'); const expenses = useLookup('expenses');
  const [whs, setWhs] = useState<Warehouse[]>([]);
  const [card, setCard] = useState(''); const [cardName, setCardName] = useState('');
  const portalFrom=params.get('portalFrom')
  const [parentKind,parent]=useState('')
  const copyParam = params.get('copyFrom');
  const [profile, setProfile] = useState<PartnerProfile | null>(null);
  // Service customers already in the portal can start the form: the matching SAP customer is chosen for you (saved SAP code, otherwise exact name).
  const [svcCustomers, setSvcCustomers] = useState<{ id: number; name: string }[]>([]);
  const [svcId, setSvcId] = useState(params.get('serviceCustomer') ?? '');
  const [svcNote, setSvcNote] = useState('');
  useEffect(() => { if (purchase) return; apiClient.get('/service').then((r) => setSvcCustomers((r.data.data.customers ?? []).filter((c: { active?: boolean }) => c.active !== false))).catch(() => setSvcCustomers([])); }, [purchase]);
  useEffect(() => {
    setSvcNote('');
    if (!svcId || copyParam) return;
    let live = true;
    apiClient.get(`/service/customers/${svcId}/sap-match`).then((r) => {
      if (!live) return;
      const d = r.data.data as { name: string; matches: { cardCode: string; cardName: string }[] };
      if (d.matches.length === 1) { setCard(d.matches[0].cardCode); setCardName(d.matches[0].cardName); setSvcNote(`Using SAP customer ${d.matches[0].cardCode} for ${d.name}.`); }
      else if (d.matches.length > 1) setSvcNote(`${d.matches.length} SAP customers match ${d.name}. Search and choose the right one below.`);
      else setSvcNote(`No SAP customer matches ${d.name}. Search for one below.`);
    }).catch((e) => live && setSvcNote(apiError(e, 'The Service customer could not be matched.')));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svcId]);
  const [contact, setContact] = useState(''); const [billTo, setBillTo] = useState(''); const [shipTo, setShipTo] = useState('');
  const [docDate, setDocDate] = useState(today()); const [dueDate, setDueDate] = useState(''); const [taxDate, setTaxDate] = useState('');
  const [ref, setRef] = useState(''); const [remarks, setRemarks] = useState('');
  const [priceList, setPriceList] = useState('');
  const [payTerms, setPayTerms] = useState(''); const [salesman, setSalesman] = useState(''); const [shipVia, setShipVia] = useState(''); const [currency, setCurrency] = useState(''); const [project, setProject] = useState('');
  const [docDisc, setDocDisc] = useState(''); const [freightCode, setFreightCode] = useState(''); const [freightAmt, setFreightAmt] = useState('');
  const [rows, setRows] = useState<Row[]>([blankRow()]);
  const [pickFor, setPickFor] = useState<number | null>(null); 
  const [copy, setCopy] = useState<CopyFrom | null>(null);
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [loadingCopy, setLoadingCopy] = useState(false);
  const idem = useRef(newIdempotencyKey());


  useEffect(() => { getWarehouses().then(setWhs).catch((e) => setError(apiError(e, 'Failed to load warehouses.'))); }, []);

  // When a customer or supplier is chosen, bring in their contacts, addresses and defaults the way the SAP client does; every default can still be changed.
  useEffect(() => {
    setProfile(null); setContact(''); setBillTo(''); setShipTo('');
    if (!card) return;
    let live = true;
    getPartnerProfile(card).then((p) => {
      if (!live) return;
      setProfile(p);
      setContact(p.contacts[0] ? String(p.contacts[0].code) : '');
      setBillTo(p.defaultBillTo ?? p.addresses.find((a) => a.type === 'BillTo')?.name ?? ''); setShipTo(p.defaultShipTo ?? p.addresses.find((a) => a.type === 'ShipTo')?.name ?? '');
      if (p.paymentGroupCode != null) setPayTerms(String(p.paymentGroupCode));
      if (p.salesPersonCode != null && p.salesPersonCode > 0) setSalesman(String(p.salesPersonCode));
      if (p.currency) setCurrency(p.currency);
      if (p.shippingType != null) setShipVia(String(p.shippingType));
      if (!purchase && p.priceList != null && !priceList) setPriceList(String(p.priceList));
    }).catch(() => { /* the form still works without the profile */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card]);

  useEffect(()=>{
    if(!portalFrom)return
    if(copyParam||oppId||svcId){setError('Choose only one source.');return}
    let live=true
    parent('')
    setLoadingCopy(true)
    const id = Number(portalFrom)
    if (!Number.isSafeInteger(id) || id <= 0) { setError('Invalid source draft.'); setLoadingCopy(false); return }
    erp.draft(id).then(source=>{
      if(!live)return
      if(source.area!==module || !type.from.includes(source.kind))throw Error()
      const doc=source.payload
      setRows(doc.lines.map((l:{itemCode:string,quantity:number,warehouseCode?:string,unitPrice?:number,discountPercent?:number,taxCode?:string})=>({
        ...blankRow(),itemCode:l.itemCode,qty:String(l.quantity),wh:l.warehouseCode||'',price:String(l.unitPrice??''),disc:String(l.discountPercent??''),tax:l.taxCode||''
      })))
      setCard(doc.cardCode||'');setCardName(doc.cardName||'')
      setRemarks(doc.remarks||'')
      parent(source.kind)
    }).catch(()=>{if(live)setError('Source draft unavailable. Open the original draft and try again.')}).finally(()=>{if(live)setLoadingCopy(false)})
    return ()=>{live=false}
  },[portalFrom,module,type,copyParam,oppId,svcId])
  // Copy from: ?copyFrom=orders:123 — lines and open quantities are read from the base document in SAP.
  useEffect(() => {
    if (!copyParam) return;
    const [bk, be] = copyParam.split(':');
    if (!bk || !Number(be)) { setError('The copy-from link is not valid.'); return; }
    setLoadingCopy(true);
    getCopyFrom(module, kind, bk, Number(be))
      .then((c) => {
        setCopy(c); setCard(c.cardCode); setCardName(c.cardName ?? '');
        setRows(c.lines.map((l) => ({ id: rid++, itemCode: l.itemCode, itemName: l.description ?? '', qty: String(l.openQuantity), wh: l.warehouseCode ?? '', price: String(l.price), disc: l.discountPercent ? String(l.discountPercent) : '', tax: l.taxCode ?? '', ship: '', baseKind: c.baseKind, baseEntry: c.baseEntry, baseLine: l.baseLine, maxQty: l.openQuantity })));
      })
      .catch((e) => setError(apiError(e, 'Could not load the base document.')))
      .finally(() => setLoadingCopy(false));
  }, [copyParam, module, kind]);

  const upd = (id: number, p: Partial<Row>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...p } : x)));

  async function chooseItem(id: number, item: { itemCode: string; itemName: string }) {
    upd(id, { itemCode: item.itemCode, itemName: item.itemName });
    if (!purchase && priceList) { const p = await getItemPrice(item.itemCode, Number(priceList)).catch(() => null); if (p != null) upd(id, { price: String(p) }); }
  }
  // changing the price list re-prices lines the user has not typed a price for
  async function onPriceList(v: string) {
    setPriceList(v);
    if (!v) return;
    for (const r of rows) if (r.itemCode && !r.baseKind) { const p = await getItemPrice(r.itemCode, Number(v)).catch(() => null); if (p != null) upd(r.id, { price: String(p) }); }
  }

  const totals = useMemo(() => {
    let sub = 0, tax = 0;
    const disc = Math.min(100, Math.max(0, num(docDisc)));
    for (const r of rows) {
      const net = num(r.qty) * num(r.price) * (1 - num(r.disc) / 100) * (1 - disc / 100);
      const rate = taxes.options.find((t) => t.value === r.tax)?.rate ?? 0;
      sub += net; tax += net * (rate / 100);
    }
    const gross = rows.reduce((n, r) => n + num(r.qty) * num(r.price) * (1 - num(r.disc) / 100), 0);
    const freight = freightCode ? num(freightAmt) : 0;
    return { gross, discount: gross - sub, sub, tax, freight, total: sub + tax + freight, qty: rows.reduce((n, r) => n + num(r.qty), 0) };
  }, [rows, taxes.options, docDisc, freightCode, freightAmt]);

  function validate(): string | null {
    if (!card) return `${purchase ? 'Supplier' : 'Customer'} is required.`;
    if (!docDate) return 'Posting date is required.';
    if (type.needsDue && !dueDate) return `${type.dueLabel} is required.`;
    if (dueDate && dueDate < docDate && kind !== 'quotations') return 'Due date cannot be before the posting date.';
    if (rows.length === 0) return 'At least one line is required.';
    if (docDisc && (num(docDisc) < 0 || num(docDisc) > 100)) return 'The document discount must be between 0 and 100.';
    if (freightCode && !(num(freightAmt) >= 0 && freightAmt !== '')) return 'Enter the freight amount, or clear the freight type.';
    const seen = new Set<string>();
    for (const [i, r] of rows.entries()) {
      const n = `Line ${i + 1}`;
      if (!r.itemCode) return `${n}: choose an item.`;
      if (!(num(r.qty) > 0)) return `${n} (${r.itemCode}): quantity must be greater than zero.`;
      if (r.maxQty !== undefined && num(r.qty) > r.maxQty) return `${n} (${r.itemCode}): quantity exceeds the open quantity ${r.maxQty} on the base document.`;
      if (!r.baseKind) { if (!r.wh) return `${n} (${r.itemCode}): warehouse is required.`; const k = `${r.itemCode}|${r.wh}`; if (seen.has(k)) return `${n}: ${r.itemCode} in ${r.wh} appears twice — combine the quantities.`; seen.add(k); }
      if (r.price && num(r.price) < 0) return `${n}: price cannot be negative.`;
      if (r.disc && (num(r.disc) < 0 || num(r.disc) > 100)) return `${n}: discount must be between 0 and 100.`;
    }
    return null;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if((portalFrom&&!parentKind)||(copyParam&&!copy)||(oppId&&!crmReady)){setError('Load a valid source before creating this document.');return}
    const v = validate();
    if (v) { setError(v); return; }
    setBusy(true); setError(null);
    try {
      const r = await saveDraft(module, kind, {
        portalSourceId:portalFrom?Number(portalFrom):undefined,portalSourceKind:parentKind||undefined,cardName, crmOpportunityId: oppId ? Number(oppId) : undefined,
        cardCode: card, docDate, dueDate: dueDate || undefined, taxDate: taxDate || undefined, partnerReference: ref || undefined, remarks: remarks || undefined,
        contactPersonCode: contact ? Number(contact) : undefined, shipToCode: shipTo || undefined, payToCode: billTo || undefined,
        paymentGroupCode: payTerms ? Number(payTerms) : undefined, salesPersonCode: salesman ? Number(salesman) : undefined, transportationCode: shipVia ? Number(shipVia) : undefined,
        docCurrency: currency || undefined, project: project || undefined, discountPercent: docDisc ? num(docDisc) : undefined,
        freightExpenseCode: freightCode ? Number(freightCode) : undefined, freightAmount: freightCode ? num(freightAmt) : undefined,
        lines: rows.map((x) => ({
          itemCode: x.itemCode, quantity: num(x.qty), warehouseCode: x.wh || undefined, unitPrice: x.price === '' ? undefined : num(x.price),
          discountPercent: x.disc === '' ? undefined : num(x.disc), taxCode: x.tax || undefined, shipDate: x.ship || undefined, baseKind: x.baseKind, baseEntry: x.baseEntry, baseLine: x.baseLine
        }))
      }, idem.current);
      toast.show({ variant: 'success', title: `${type.label} saved in portal`, description: `Draft #${r.docNum}` });
      navigate(`/${module}/draft/${r.docEntry}`);
    } catch (err) {
      const m = apiError(err, `Could not create the ${type.label.toLowerCase()}.`);
      setError(m); toast.show({ variant: 'error', title: `${type.label} not created`, description: m });
    } finally { setBusy(false); }
  }

  const who = purchase ? 'Supplier' : 'Customer';
  const addresses = profile?.addresses ?? [];
  const sel = (value: string, set: (v: string) => void, label: string, opts: { value: string; label: string }[], empty = 'Default') =>
    <select className="input-field" aria-label={label} value={value} onChange={(e) => set(e.target.value)}><option value="">{empty}</option>{opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;

  return (
    <div className="doc-page space-y-3 w-full min-w-0" data-testid="document-create">
      <Link to={`/${module}/${kind}`} className="inline-flex items-center gap-1.5 text-sm text-ink-secondary hover:text-ink-primary"><ArrowLeft className="h-4 w-4" /> Back to {type.label}s</Link>
      <div className="card">
        <DocumentHeading name={type.label} back={'/'+module+'/'+kind} busy={busy} disabled={loadingCopy||!!(portalFrom&&!parentKind)||!!(copyParam&&!copy)||!!(oppId&&!crmReady)}>
          {!portalFrom&&!copyParam&&!svcId&&(type.from.length>0||fromCrm)&&<button type="button" className="doc-secondary" aria-expanded={copyOpen} onClick={()=>showCopy(!copyOpen)}>Copy From ▾</button>}
          </DocumentHeading>
        {portalFrom&&parentKind&&<p className="mt-2 text-sm">Copied from portal draft #{portalFrom}. Review quantities, prices and terms before saving.</p>}
        {copy && <p className="mt-2 text-sm rounded-lg bg-info-bg text-info px-3 py-2" data-testid="copy-banner">Copied from {copy.baseKind} #{copy.baseDocNum}. Quantities start at the open quantity and cannot exceed it; the source reference is saved with the draft.</p>}

        {copyOpen && !copyParam && !svcId && (type.from.length>0 || fromCrm) && <form className="card doc-source" onSubmit={e=>{
          e.preventDefault()
          if(!entry||!confirm("Open the source in a fresh form? Unsaved edits will be discarded."))return
          window.location.search=fromCrm?'?crmOpp='+entry:'?copyFrom='+sourceKind+':'+entry
        }}>
          <strong>Copy From</strong>
          {fromCrm?<select className="input-field max-w-xs" aria-label="Opportunity" required value={entry} onChange={e=>choose(e.target.value)}><option value="">Select opportunity</option>{opps.map(o=><option key={o.id} value={o.id}>#{o.id} · {o.fields.name}</option>)}</select>:<>
          <select className="input-field max-w-xs" aria-label="Source type" value={sourceKind} onChange={e=>{source(e.target.value);choose("");bases([])}}>{type.from.map(t=><option key={t} value={t}>{findDocType(module,t)?.label??t}</option>)}</select>
          <input className="input-field max-w-xs" aria-label="Search open documents" placeholder="Search open documents" value={searchBase} onChange={e=>{filterBase(e.target.value);choose("");bases([])}}/>
          {sourceError?<small>Search unavailable. Enter DocEntry below.</small>:<select className="input-field max-w-xs" aria-label="Open documents" value={entry} onChange={e=>choose(e.target.value)}><option value="">Choose source document</option>{baseList.map(d=><option key={d.docEntry} value={d.docEntry}>#{d.docNum} · {d.customerName||d.vendorName||'DocEntry '+d.docEntry}</option>)}</select>}
          <input className="input-field max-w-xs" aria-label="Source DocEntry" type="number" min="1" required placeholder="Source DocEntry" value={entry} onChange={e=>choose(e.target.value)}/></>}
          <button className="btn-secondary">Load source</button>
          {fromCrm&&<small>Copies the reference and mapped customer. Select items and verify prices before saving.</small>}
        </form>}
        {copyOpen && !copyParam && !svcId && !fromCrm && drafts.length>0 && <div className="card doc-source" data-testid="copy-from-drafts"><strong>Copy From portal draft</strong>
          <select className="input-field max-w-md" aria-label="Portal drafts" defaultValue="" onChange={e=>{if(e.target.value&&confirm("Open the draft in a fresh form? Unsaved edits will be discarded."))window.location.search="?portalFrom="+e.target.value}}><option value="">Choose a saved portal draft</option>{drafts.map(d=>{let p:{cardName?:string}={};try{p=JSON.parse(d.payload)}catch{}return <option key={d.id} value={d.id}>{findDocType(module,d.kind)?.label??d.kind} #{d.id} · {p.cardName||""}</option>})}</select>
          <small>Drafts saved in the portal (not yet in SAP) can be copied forward the same way.</small></div>}
        <form id="portal-doc" onSubmit={submit} className="space-y-5 mt-5" aria-label={`New ${type.label}`}>

          <ErrorBox message={error} />

<DocumentTabs details={<>
<Section title="Document details"><div className="grid">
              {!purchase && !copy && svcCustomers.length > 0 && <Field label="Service customer" hint={svcNote || 'Optional: start from a customer already in Service; the matching SAP customer is chosen for you.'}>
                <select className="input-field" aria-label="Service customer" value={svcId} onChange={(e) => { setSvcId(e.target.value); if (!e.target.value) { setCard(''); setCardName(''); } }}>
                  <option value="">Choose a Service customer</option>{svcCustomers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
                <Field label={who} required>
                  <BusinessPartnerSelect lookupOnly supplier={purchase} value={card} label={cardName} disabled={!!copy} onChange={(c, n) => { setCard(c); setCardName(n); }} />
                </Field>
                <Field label={purchase ? 'Supplier reference no.' : 'Customer PO / reference'}><input className="input-field" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
                <Field label="Posting date" required><input type="date" className="input-field" aria-label="Posting date" value={docDate} onChange={(e) => setDocDate(e.target.value)} /></Field>
                <Field label={type.dueLabel} required={type.needsDue}><input type="date" className="input-field" aria-label={type.dueLabel} value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
                <Field label="Document date" hint="Defaults to the posting date"><input type="date" className="input-field" aria-label="Document date" value={taxDate} onChange={(e) => setTaxDate(e.target.value)} /></Field>
</div></Section>
          <ItemGrid count={rows.length} quantity={totals.qty} loading={loadingCopy} add={copy?undefined:()=>setRows(r=>[...r,blankRow()])} hint={copy?'Quantities cannot exceed the open quantities on the source document.':undefined}>
              <thead className="bg-surface-tertiary text-ink-secondary text-left"><tr>
                  <th className="p-2">#</th><th className="p-2 min-w-[14rem]">Item</th><th className="p-2 w-24">Qty</th><th className="p-2 w-32">Warehouse</th><th className="p-2 w-36">{purchase ? 'Required by' : 'Delivery date'}</th>
                  <th className="p-2 w-28">Unit price</th><th className="p-2 w-20">Disc %</th><th className="p-2 w-36">Tax code</th><th className="p-2 w-28 text-right">Amount</th><th className="p-2 w-10" />
                </tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.id} className="border-t border-border align-top" data-testid="doc-line">
                      <td className="p-2 text-ink-tertiary">{i + 1}</td>
                      <td className="p-2">
                        <div className="flex gap-1">
                          <button type="button" disabled={!!r.baseKind} onClick={() => setPickFor(r.id)} className="input-field text-left flex items-center gap-2 flex-1 min-w-0" aria-label={`Choose item for line ${i + 1}`}>
                            <Search className="h-4 w-4 shrink-0 text-ink-tertiary" />{r.itemCode ? <span className="truncate"><b>{r.itemCode}</b> <span className="text-ink-tertiary">{r.itemName}</span></span> : <span className="text-ink-tertiary">Search item…</span>}
                          </button>

                        </div>
                      </td>
                      <td className="p-2"><input className="input-field" aria-label={`Quantity line ${i + 1}`} inputMode="decimal" value={r.qty} onChange={(e) => upd(r.id, { qty: e.target.value })} />{r.maxQty !== undefined && <span className="text-xs text-ink-tertiary">open {r.maxQty}</span>}</td>
                      <td className="p-2"><select className="input-field" aria-label={`Warehouse line ${i + 1}`} value={r.wh} onChange={(e) => upd(r.id, { wh: e.target.value })}><option value="">—</option>{whs.map((w) => <option key={w.warehouseCode} value={w.warehouseCode}>{w.warehouseCode}</option>)}</select></td>
                      <td className="p-2"><input type="date" className="input-field" aria-label={`Delivery date line ${i + 1}`} value={r.ship} onChange={(e) => upd(r.id, { ship: e.target.value })} /></td>
                      <td className="p-2"><input className="input-field" aria-label={`Unit price line ${i + 1}`} inputMode="decimal" value={r.price} onChange={(e) => upd(r.id, { price: e.target.value })} /></td>
                      <td className="p-2"><input className="input-field" aria-label={`Discount line ${i + 1}`} inputMode="decimal" value={r.disc} onChange={(e) => upd(r.id, { disc: e.target.value })} /></td>
                      <td className="p-2"><select className="input-field" aria-label={`Tax line ${i + 1}`} value={r.tax} onChange={(e) => upd(r.id, { tax: e.target.value })}><option value="">Default</option>{taxes.options.map((t) => <option key={t.value} value={t.value}>{t.value}{t.rate != null ? ` (${t.rate}%)` : ''}</option>)}</select></td>
                      <td className="p-2 text-right tabular-nums pt-3">{money(num(r.qty) * num(r.price) * (1 - num(r.disc) / 100))}</td>
                      <td className="p-2">{(rows.length > 1 || copy) && <button type="button" className="text-ink-tertiary hover:text-danger" aria-label={`Remove line ${i + 1}`} onClick={() => setRows((x) => x.filter((y) => y.id !== r.id))}><Trash2 className="h-4 w-4" /></button>}</td>
                    </tr>
                  ))}
                </tbody>
          </ItemGrid>
<div className="document-total">
            <Section title="Totals">
              <div className="flex items-center justify-between gap-3 text-sm"><label htmlFor="doc-disc" className="text-ink-secondary">Document discount %</label><input id="doc-disc" className="input-field w-28 text-right" inputMode="decimal" value={docDisc} onChange={(e) => setDocDisc(e.target.value)} /></div>
              <dl className="text-sm space-y-1" aria-label="Estimated totals">
                <div className="flex justify-between"><dt className="text-ink-secondary">Total before discount</dt><dd className="tabular-nums">{money(totals.gross)}</dd></div>
                {totals.discount > 0 && <div className="flex justify-between"><dt className="text-ink-secondary">Discount</dt><dd className="tabular-nums">− {money(totals.discount)}</dd></div>}
                <div className="flex justify-between"><dt className="text-ink-secondary">Subtotal</dt><dd className="tabular-nums" data-testid="total-sub">{totals.sub.toFixed(2)}</dd></div>
                {totals.freight > 0 && <div className="flex justify-between"><dt className="text-ink-secondary">Freight</dt><dd className="tabular-nums">{money(totals.freight)}</dd></div>}
                <div className="flex justify-between"><dt className="text-ink-secondary">Tax (estimate)</dt><dd className="tabular-nums" data-testid="total-tax">{totals.tax.toFixed(2)}</dd></div>
                <div className="flex justify-between font-semibold text-base border-t border-border pt-1"><dt>Total (estimate)</dt><dd className="tabular-nums" data-testid="total-all">{totals.total.toFixed(2)}</dd></div>
                <p className="text-xs text-ink-tertiary">Draft totals are estimates. No stock or accounting entry is posted.</p>
              </dl>
            </Section>
</div></>}
contact={<Section title="Address & Contact">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Contact person">{sel(contact, setContact, 'Contact person', (profile?.contacts ?? []).map((c) => ({ value: String(c.code), label: c.name })), card ? 'None' : `Choose a ${who.toLowerCase()} first`)}</Field>
                <Field label="Phone / email"><input className="input-field" readOnly aria-label="Partner contact" value={[profile?.phone, profile?.email].filter(Boolean).join(' · ')} placeholder="—" /></Field>
                <Field label={purchase ? 'Pay-from address' : 'Bill-to address'}>{sel(billTo, setBillTo, 'Bill-to address', addresses.filter((a) => a.type === 'BillTo').map((a) => ({ value: a.name, label: a.name })), 'Default')}</Field>
                <Field label={purchase ? 'Ship-from address' : 'Ship-to address'}>{sel(shipTo, setShipTo, 'Ship-to address', addresses.filter((a) => a.type === 'ShipTo').map((a) => ({ value: a.name, label: a.name })), 'Default')}</Field>
              </div>
              {(billTo || shipTo) && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-ink-secondary">
                <p><b className="text-ink-primary">Bill-to</b><br />{addressText(addresses.find((a) => a.type === 'BillTo' && a.name === billTo)) || '—'}</p>
                <p><b className="text-ink-primary">Ship-to</b><br />{addressText(addresses.find((a) => a.type === 'ShipTo' && a.name === shipTo)) || '—'}</p>
              </div>}
              {profile?.gstin && <p className="text-xs text-ink-secondary">GSTIN / tax ID: <b className="text-ink-primary">{profile.gstin}</b></p>}
            </Section>
}
terms={
            <Section title="Terms and pricing">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Payment terms">{sel(payTerms, setPayTerms, 'Payment terms', terms.options)}</Field>
                <Field label="Currency">{sel(currency, setCurrency, 'Currency', currencies.options.map((o) => ({ value: o.value, label: `${o.value} — ${o.label}` })), 'Default')}</Field>
                {!purchase && <Field label="Price list" hint="Fills unit prices from the SAP price list"><select className="input-field" aria-label="Price list" value={priceList} onChange={(e) => void onPriceList(e.target.value)}><option value="">None</option>{priceLists.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>}
                <Field label="Project">{sel(project, setProject, 'Project', projects.options.map((o) => ({ value: o.value, label: `${o.value} — ${o.label}` })), 'None')}</Field>
              </div>
            </Section>
} more={<>
            <Section title="Shipping and freight">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label={purchase ? 'Buyer' : 'Sales employee'}>{sel(salesman, setSalesman, 'Sales employee', staff.options, 'None')}</Field>
                <Field label="Shipping type">{sel(shipVia, setShipVia, 'Shipping type', shipping.options, 'Default')}</Field>
                <Field label="Freight type" hint="Optional additional expense">{sel(freightCode, setFreightCode, 'Freight type', expenses.options, 'No freight')}</Field>
                <Field label="Freight amount"><input className="input-field" aria-label="Freight amount" inputMode="decimal" disabled={!freightCode} value={freightAmt} onChange={(e) => setFreightAmt(e.target.value)} /></Field>
              </div>
            </Section>
            {purchase && <Section title="Remarks">
              <textarea className="input-field min-h-[7rem]" aria-label="Remarks" maxLength={254} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Notes, terms or delivery instructions for this document" />
            </Section>}
</>}
activities={purchase ? undefined : <Section title="Activities" hint="Save the document first to view its activity history.">
  <p className="text-sm text-ink-secondary">This new document has no activity history yet.</p>
</Section>}
notes={purchase ? undefined : <Section title="Document notes">
  <Field label="Remarks" hint="Notes, terms or delivery instructions for this document">
    <textarea className="input-field min-h-[7rem]" aria-label="Remarks" maxLength={254} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
  </Field>
</Section>}
connections={<Section title="Source document">
{copy ? <p>{copy.baseKind} #{copy.baseDocNum}</p> : portalFrom && parentKind ? <p>Portal draft #{portalFrom} · {parentKind}</p> : oppId && crmReady ? <p>Opportunity #{oppId}</p> : svcId ? <p>Service #{svcId}</p> : <p>No source document linked.</p>}
</Section>} />
        </form>
      </div>

      <ItemPicker open={pickFor !== null} onClose={() => setPickFor(null)} onSelect={(i: ItemListItem) => { if (pickFor !== null) void chooseItem(pickFor, i); }} />

    </div>
  );
}
