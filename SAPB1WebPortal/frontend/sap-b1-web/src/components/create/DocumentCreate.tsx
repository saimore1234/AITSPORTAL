import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import ItemPicker from '../purchase/ItemPicker';
import { getWarehouses } from '../../api/warehouses';
import { apiClient } from '../../api/client';
import { apiError, createDocument, findDocType, getCopyFrom, getItemPrice, getPartnerProfile, newIdempotencyKey, type CopyFrom, type PartnerAddress, type PartnerProfile } from '../../api/sapCreate';
import { getDocumentSeries, type DocumentSeries } from '../../api/series';
import { CreateItemModal } from './MasterModals';
import BusinessPartnerSelect from './BusinessPartnerSelect';
import { ErrorBox, Field, SapWritesOffBanner, SubmitButton, useLookup, useSapWritesEnabled } from './formKit';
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
function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border p-4 space-y-3">
      <div><h2 className="font-semibold text-ink-primary">{title}</h2>{hint && <p className="text-xs text-ink-tertiary">{hint}</p>}</div>
      {children}
    </section>
  );
}

/**
 * One create form for every purchase/sales document type. The behaviour that differs between types (supplier vs customer,
 * which documents it can be copied from, the due-date wording, the SAP entity) comes from the document type — each document
 * is sent to its own SAP endpoint; they are not treated as interchangeable.
 */
export default function DocumentCreate({ module, kind }: { module: 'purchase' | 'sales'; kind: string }) {
  const type = findDocType(module, kind)!;
  const purchase = module === 'purchase';
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const enabled = useSapWritesEnabled();
  const taxes = useLookup('tax-codes'); const priceLists = useLookup('price-lists', !purchase);
  const terms = useLookup('payment-terms'); const staff = useLookup('sales-employees'); const shipping = useLookup('shipping-types');
  const currencies = useLookup('currencies'); const projects = useLookup('projects'); const expenses = useLookup('expenses');
  const [whs, setWhs] = useState<Warehouse[]>([]);
  const [card, setCard] = useState(''); const [cardName, setCardName] = useState('');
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
      else setSvcNote(`No SAP customer matches ${d.name}. Search for one below, or create it with New.`);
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
  const [pickFor, setPickFor] = useState<number | null>(null); const [newItemFor, setNewItemFor] = useState<number | null>(null);
  const [copy, setCopy] = useState<CopyFrom | null>(null);
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [loadingCopy, setLoadingCopy] = useState(false);
  const idem = useRef(newIdempotencyKey());
  const [seriesInfo, setSeriesInfo] = useState<DocumentSeries | null>(null); const [series, setSeries] = useState('');
  // the SAP series this document type can use; the default is preselected and SAP assigns the number when the document is saved
  useEffect(() => { getDocumentSeries(module, kind).then((d) => { setSeriesInfo(d); setSeries(d.defaultSeries != null ? String(d.defaultSeries) : ''); }).catch(() => setSeriesInfo(null)); }, [module, kind]);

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
    const v = validate();
    if (v) { setError(v); return; }
    setBusy(true); setError(null);
    try {
      const r = await createDocument(module, kind, {
        // only a series other than SAP's default is sent; SAP applies its own default otherwise
        series: seriesInfo?.canChoose && series && Number(series) !== seriesInfo.defaultSeries ? Number(series) : undefined,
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
      toast.show({ variant: 'success', title: `${type.label} created in SAP`, description: `DocNum #${r.docNum}` });
      navigate(`/${module}/${kind}/${r.docEntry}`);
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
    <div className="space-y-5 max-w-7xl" data-testid="document-create">
      <Link to={`/${module}/${kind}`} className="inline-flex items-center gap-1.5 text-sm text-ink-secondary hover:text-ink-primary"><ArrowLeft className="h-4 w-4" /> Back to {type.label}s</Link>
      <div className="card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-ink-tertiary uppercase tracking-wide mb-1">New Document</p>
            <h1 className="text-xl font-semibold text-ink-primary">{type.label}</h1>
            <p className="text-sm text-ink-secondary mt-0.5">Creates a real {type.label} in SAP Business One ({user?.companyName || user?.company}).</p>
          </div>
          <span className="text-xs rounded-full bg-surface-tertiary text-ink-secondary px-3 py-1">Not saved</span>
        </div>
        {copy && <p className="mt-2 text-sm rounded-lg bg-info-bg text-info px-3 py-2" data-testid="copy-banner">Copied from {copy.baseKind} #{copy.baseDocNum}. Quantities start at the open quantity and cannot exceed it; the link to the base document is kept in SAP.</p>}

        <form onSubmit={submit} className="space-y-5 mt-5" aria-label={`New ${type.label}`}>
          {enabled === false && <SapWritesOffBanner />}
          <ErrorBox message={error} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Section title={`${who} details`} hint="Contacts, addresses and terms fill in from the business partner; change any of them for this document.">
              {!purchase && !copy && svcCustomers.length > 0 && <Field label="Service customer" hint={svcNote || 'Optional: start from a customer already in Service; the matching SAP customer is chosen for you.'}>
                <select className="input-field" aria-label="Service customer" value={svcId} onChange={(e) => { setSvcId(e.target.value); if (!e.target.value) { setCard(''); setCardName(''); } }}>
                  <option value="">Choose a Service customer</option>{svcCustomers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label={who} required>
                  <BusinessPartnerSelect supplier={purchase} value={card} label={cardName} disabled={!!copy} onChange={(c, n) => { setCard(c); setCardName(n); }} />
                </Field>
                <Field label={purchase ? 'Supplier reference no.' : 'Customer PO / reference'}><input className="input-field" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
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

            <Section title="Dates and numbering">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {seriesInfo && seriesInfo.series.length > 0 && (
                  <Field label="Series" hint="SAP assigns the document number when the document is created">
                    <select className="input-field" aria-label="Series" value={series} disabled={!seriesInfo.canChoose} onChange={(e) => setSeries(e.target.value)}>
                      {seriesInfo.series.map((s) => <option key={s.series} value={s.series}>{s.seriesName} — next {s.preview}</option>)}
                    </select>
                    {!seriesInfo.canChoose && <span className="text-xs text-ink-tertiary">The default series is used; you do not have permission to choose another.</span>}
                  </Field>
                )}
                <Field label="Posting date" required><input type="date" className="input-field" aria-label="Posting date" value={docDate} onChange={(e) => setDocDate(e.target.value)} /></Field>
                <Field label={type.dueLabel} required={type.needsDue}><input type="date" className="input-field" aria-label={type.dueLabel} value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
                <Field label="Document date" hint="Defaults to the posting date"><input type="date" className="input-field" aria-label="Document date" value={taxDate} onChange={(e) => setTaxDate(e.target.value)} /></Field>
              </div>
            </Section>

            <Section title="Terms and pricing">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Payment terms">{sel(payTerms, setPayTerms, 'Payment terms', terms.options)}</Field>
                <Field label="Currency">{sel(currency, setCurrency, 'Currency', currencies.options.map((o) => ({ value: o.value, label: `${o.value} — ${o.label}` })), 'Default')}</Field>
                {!purchase && <Field label="Price list" hint="Fills unit prices from the SAP price list"><select className="input-field" aria-label="Price list" value={priceList} onChange={(e) => void onPriceList(e.target.value)}><option value="">None</option>{priceLists.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>}
                <Field label="Project">{sel(project, setProject, 'Project', projects.options.map((o) => ({ value: o.value, label: `${o.value} — ${o.label}` })), 'None')}</Field>
              </div>
            </Section>

            <Section title="Sales and shipping">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label={purchase ? 'Buyer' : 'Sales employee'}>{sel(salesman, setSalesman, 'Sales employee', staff.options, 'None')}</Field>
                <Field label="Shipping type">{sel(shipVia, setShipVia, 'Shipping type', shipping.options, 'Default')}</Field>
                <Field label="Freight type" hint="Optional additional expense">{sel(freightCode, setFreightCode, 'Freight type', expenses.options, 'No freight')}</Field>
                <Field label="Freight amount"><input className="input-field" aria-label="Freight amount" inputMode="decimal" disabled={!freightCode} value={freightAmt} onChange={(e) => setFreightAmt(e.target.value)} /></Field>
              </div>
            </Section>
          </div>

          <Section title="Items" hint={copy ? 'Lines come from the base document; quantities cannot exceed what is still open.' : undefined}>
            <div className="flex items-center justify-between">
              <span className="text-sm text-ink-secondary">{rows.length} line{rows.length === 1 ? '' : 's'} · total quantity {totals.qty} {loadingCopy && <Loader2 className="inline h-4 w-4 animate-spin" />}</span>
              {!copy && <button type="button" className="btn-secondary text-sm py-1.5 px-3" onClick={() => setRows((r) => [...r, blankRow()])}><Plus className="h-4 w-4" /> Add line</button>}
            </div>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm">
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
                          {!r.baseKind && user && <button type="button" className="btn-secondary px-2" title="Create a new item" aria-label={`New item for line ${i + 1}`} onClick={() => setNewItemFor(r.id)}><Plus className="h-4 w-4" /></button>}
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
              </table>
            </div>
          </Section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Section title="Remarks">
              <textarea className="input-field min-h-[7rem]" aria-label="Remarks" maxLength={254} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Notes, terms or delivery instructions for this document" />
            </Section>
            <Section title="Totals">
              <div className="flex items-center justify-between gap-3 text-sm"><label htmlFor="doc-disc" className="text-ink-secondary">Document discount %</label><input id="doc-disc" className="input-field w-28 text-right" inputMode="decimal" value={docDisc} onChange={(e) => setDocDisc(e.target.value)} /></div>
              <dl className="text-sm space-y-1" aria-label="Estimated totals">
                <div className="flex justify-between"><dt className="text-ink-secondary">Total before discount</dt><dd className="tabular-nums">{money(totals.gross)}</dd></div>
                {totals.discount > 0 && <div className="flex justify-between"><dt className="text-ink-secondary">Discount</dt><dd className="tabular-nums">− {money(totals.discount)}</dd></div>}
                <div className="flex justify-between"><dt className="text-ink-secondary">Subtotal</dt><dd className="tabular-nums" data-testid="total-sub">{totals.sub.toFixed(2)}</dd></div>
                {totals.freight > 0 && <div className="flex justify-between"><dt className="text-ink-secondary">Freight</dt><dd className="tabular-nums">{money(totals.freight)}</dd></div>}
                <div className="flex justify-between"><dt className="text-ink-secondary">Tax (estimate)</dt><dd className="tabular-nums" data-testid="total-tax">{totals.tax.toFixed(2)}</dd></div>
                <div className="flex justify-between font-semibold text-base border-t border-border pt-1"><dt>Total (estimate)</dt><dd className="tabular-nums" data-testid="total-all">{totals.total.toFixed(2)}</dd></div>
                <p className="text-xs text-ink-tertiary">SAP calculates the final tax and totals when the document is created.</p>
              </dl>
            </Section>
          </div>

          <div className="sticky bottom-0 -mx-1 flex justify-end gap-2 bg-surface-primary/90 backdrop-blur border-t border-border px-1 py-3">
            <Link to={`/${module}/${kind}`} className="btn-secondary">Cancel</Link>
            <SubmitButton busy={busy} disabled={enabled === false || loadingCopy}>Create {type.label} in SAP</SubmitButton>
          </div>
        </form>
      </div>

      <ItemPicker open={pickFor !== null} onClose={() => setPickFor(null)} onSelect={(i: ItemListItem) => { if (pickFor !== null) void chooseItem(pickFor, i); }} />
      <CreateItemModal open={newItemFor !== null} onClose={() => setNewItemFor(null)} onCreated={(code) => { if (newItemFor !== null) void chooseItem(newItemFor, { itemCode: code, itemName: '' }); }} />
    </div>
  );
}
