import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { Plus, Printer, Search } from 'lucide-react';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { AttachmentGallery, Thumb } from '../kit/Attachments';
import { errorMessage, type ServiceItem } from './Items';
import './field.css';

type Customer = { id: number; name: string; customerCode: string | null; active: boolean };
type Site = { customerId: number; code: string; site: string; address: string; city?: string; active?: boolean; regionId?: number | null };
type Asset = {
  id: number; customer: string; site: string; code: string; serial: string; item: string; model: string; equipmentCode: string | null; itemId: number | null;
  warrantyStart: string | null; warrantyEnd: string | null; amcEnd: string | null; status: string | null; condition: string | null; installDate: string | null; regionId: number | null;
};
type Summary = { customers: Customer[]; sites: Site[]; assets: Asset[]; create: boolean; edit: boolean; masters: boolean };
type Detail = {
  asset: Record<string, string | number | null> & { id: number; version: number; status: string; qrToken: string | null; equipmentCode: string; customer: string; site: string; siteCode: string; serial: string; item: string };
  history: { action: string; changedBy: string; changedAt: string; detail: string | null }[];
  tickets: { id: number; number: string; kind: string; state: string; visitDate: string }[];
};
const day = (v: unknown) => (v ? String(v).slice(0, 10) : '—');

/** Scanning a printed label lands here: it opens the equipment for a signed-in person who is allowed to see it. */
export function EquipmentScan() {
  const { token } = useParams();
  const [id, setId] = useState<number | null | undefined>();
  useEffect(() => { apiClient.get('/service/equipment/by-qr/' + token).then(r => setId(r.data.data.asset.id)).catch(() => setId(null)); }, [token]);
  if (id) return <Navigate to={'/service/equipment?id=' + id} replace />;
  return <ServicePage title="Equipment"><p className="panel p-6">{id === null ? 'This equipment was not found, or you do not have access to it.' : 'Opening…'}</p></ServicePage>;
}

function Register({ data, done }: { data: Summary; done: (id: number) => void }) {
  const [params] = useSearchParams();
  const [customerId, setCustomerId] = useState(Number(params.get('customer')) || 0);
  const [items, setItems] = useState<ServiceItem[]>([]);
  const [rows, setRows] = useState<{key:string;item:ServiceItem}[]>([]);
  const [query,setQuery]=useState('');
  function add(item:ServiceItem){
    setRows(old=>[...old,{key:crypto.randomUUID(),item}]);
  }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { apiClient.get('/service/items').then(r => setItems((r.data.data.items as ServiceItem[]).filter(i => i.serviceable && !i.isSparePart))).catch(() => setError('Cannot load service items. Please refresh.')); }, []);
  const sites = data.sites.filter(s => s.customerId === customerId && s.active !== false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try {
      const payload=Array.from(e.currentTarget.querySelectorAll('fieldset')).map((row,index)=>{
        const s=(name:string)=>row.querySelector<HTMLInputElement>('[name="'+name+'"]')?.value.trim() || null;
        return {
        customerId, siteCode: String(f.get('siteCode')), itemId:rows[index].item.id, serial:s('serial'), subLocation: s('subLocation'), invoiceRef: s('invoiceRef'), salesOrderRef: s('salesOrderRef'),
        manufactureDate: s('manufactureDate'), purchaseDate: s('purchaseDate'), installDate: s('installDate'), commissionDate: s('commissionDate'), warrantyStart: s('warrantyStart'),
        warrantyEnd: s('warrantyEnd'), installedBy: s('installedBy'), latitude: s('latitude') ? Number(s('latitude')) : null, longitude: s('longitude') ? Number(s('longitude')) : null, condition: s('condition')
        };
      });
      if(new Set(payload.map(r=>r.serial?.toUpperCase())).size!==payload.length){
        setError('Use a different serial number for each machine.');return;
      }
      const res=await apiClient.post('/service/equipment/batch',payload);
      done(res.data.data.records[0].id);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }
  return (
    <form className="space-y-4" onSubmit={e => void submit(e)}>
      <section className="panel p-5 space-y-4">
        <h2>Register installed equipment</h2>
        <div className="field-grid">
          <label>Customer<select className="ctl" required value={customerId} onChange={e => setCustomerId(Number(e.target.value))}>
            <option value={0} disabled>Select customer</option>{data.customers.filter(c => c.active).map(c => <option key={c.id} value={c.id}>{c.customerCode ? c.customerCode + ' · ' : ''}{c.name}</option>)}</select></label>
          <label>Customer location<select className="ctl" name="siteCode" required key={customerId} defaultValue="">
            <option value="" disabled>Select location</option>{sites.map(s => <option key={s.code} value={s.code}>{s.site} · {s.code}</option>)}</select></label>
        </div>
        <details className="field-box">
          <summary className="cursor-pointer font-semibold text-blue-700">Select service items · {rows.length} machines</summary>
          <input type="search" className="ctl my-3" placeholder="Search by item, code or model" value={query} onChange={e=>setQuery(e.target.value)}/>
          <div className="max-h-56 overflow-auto">{items.filter(i=>[i.itemCode,i.name,i.model].join(' ').toLowerCase().includes(query.trim().toLowerCase())).map(i=>{
            const selected=rows.filter(r=>r.item.id===i.id);
            return <label key={i.id} className="flex items-center gap-3 p-3 border-b">
              <input type="checkbox" checked={!!selected.length} disabled={selected.length>1||(!selected.length&&rows.length>=50)} onChange={e=>e.target.checked?add(i):setRows(rows.filter(r=>r.item.id!==i.id))}/>
              {i.itemCode} · {i.name} {i.model}
            </label>
          })}</div>
        </details>
        {rows.map(({key,item},index)=><fieldset key={key} className="min-w-0 space-y-3 border-t pt-4">
          <legend className="font-semibold text-blue-800">{index+1} · {item.itemCode} · {item.name}</legend>
          <div className="flex flex-wrap gap-2"><button type="button" className="btn-secondary" disabled={rows.length>=50} onClick={()=>add(item)}>+ Another of this model</button>
            <button type="button" className="btn-secondary" onClick={()=>setRows(rows.filter(r=>r.key!==key))}>Remove</button></div>
          <div className="field-grid">
          <label>Serial number<input className="ctl" name="serial" required maxLength={80} /></label>
        </div>
        {item && <div className="field-box flex gap-3 items-center">
          <Thumb id={item.photoAttachmentId} alt={item.name} className="h-20 w-20 rounded-md object-cover" />
          <div><b>{item.name}</b><p className="text-sm">{[item.brand, item.model, item.capacity].filter(Boolean).join(' · ')}</p>
            <p className="text-sm text-ink-secondary">Standard warranty {item.warrantyMonths} months · AMC {item.amcMonths} months · maintenance {item.pmFrequency}</p></div></div>}
        <div className="field-grid">
          <label>Location inside the site<input className="ctl" name="subLocation" maxLength={120} placeholder="e.g. Kitchen, Block A" /></label>
          <label>Invoice reference<input className="ctl" name="invoiceRef" maxLength={60} /></label>
          <label>Sales order reference<input className="ctl" name="salesOrderRef" maxLength={60} /></label>
          <label>Installed by<input className="ctl" name="installedBy" maxLength={128} /></label>
          <label>Manufacturing date<input className="ctl" type="date" name="manufactureDate" /></label>
          <label>Purchase date<input className="ctl" type="date" name="purchaseDate" /></label>
          <label>Installation date<input className="ctl" type="date" name="installDate" /></label>
          <label>Commissioning date<input className="ctl" type="date" name="commissionDate" /></label>
          <label>Warranty start<input className="ctl" type="date" name="warrantyStart" /></label>
          <label>Warranty end<input className="ctl" type="date" name="warrantyEnd" /></label>
          <label>Latitude<input className="ctl" name="latitude" inputMode="decimal" /></label>
          <label>Longitude<input className="ctl" name="longitude" inputMode="decimal" /></label>
          <label>Condition<select className="ctl" name="condition" defaultValue="New">{['New', 'Good', 'Fair', 'Poor', 'Faulty'].map(c => <option key={c}>{c}</option>)}</select></label>
        </div>
        </fieldset>)}
        <p className="text-sm text-ink-secondary">Leave the warranty dates empty to use the item's standard warranty from the installation date.</p>
      </section>
      {error && <p className="text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => done(0)}>Cancel</button>
        <button className="btn-primary" disabled={busy || !customerId || !rows.length}>{busy ? 'Saving…' : 'Register equipment'}</button></div>
    </form>
  );
}

function QrLabel({ asset }: { asset: Detail['asset'] }) {
  const [img, setImg] = useState('');
  const link = asset.qrToken ? `${window.location.origin}/service/equipment/scan/${asset.qrToken}` : '';
  useEffect(() => { if (link) void QRCode.toDataURL(link, { margin: 1, width: 240, errorCorrectionLevel: 'M' }).then(setImg); }, [link]);
  if (!link) return null;
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
  const print = () => {
    const w = window.open('', '_blank', 'width=420,height=520');
    if (!w) return;
    w.document.write(`<!doctype html><title>${esc(asset.equipmentCode)}</title><body style="font-family:sans-serif;margin:16px;text-align:center">
      <img src="${img}" width="200" height="200" alt="QR"><h3 style="margin:6px 0">${esc(asset.equipmentCode)}</h3><div>${esc(asset.item)}</div><div>S/N ${esc(asset.serial)}</div>
      <script>window.onload=()=>{window.print()}</script></body>`);
    w.document.close();
  };
  return <div className="field-box text-center space-y-2">{img && <img src={img} alt={`QR code for ${asset.equipmentCode}`} className="mx-auto h-36 w-36" />}
    <button type="button" className="btn-secondary" onClick={print}><Printer size={15} />Print label</button></div>;
}

function DetailView({ id, data, back, reload }: { id: number; data: Summary; back: () => void; reload: () => void }) {
  const [d, setD] = useState<Detail>();
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [target, setTarget] = useState('');
  const load = useCallback(() => { apiClient.get('/service/equipment/' + id).then(r => setD(r.data.data)).catch(e => setError(errorMessage(e))); }, [id]);
  useEffect(load, [load]);
  async function change(action: 'Transfer' | 'Decommission') {
    if (!d) return;
    if (action === 'Decommission' && !window.confirm('Decommission this equipment? It will no longer get service visits.')) return;
    try { await apiClient.post(`/service/equipment/${id}/change`, { version: d.asset.version, action, reason, siteCode: target || null }); setReason(''); setTarget(''); load(); reload(); }
    catch (e) { setError(errorMessage(e)); }
  }
  if (error && !d) return <p className="panel p-6 text-red-600" role="alert">{error}</p>;
  if (!d) return <p className="panel p-6">Loading…</p>;
  const a = d.asset;
  const sibling = data.sites.filter(s => s.customerId === data.customers.find(c => c.name === a.customer)?.id && s.code !== a.siteCode);
  return (
    <div className="space-y-4">
      <button className="btn-secondary" onClick={back}>← All equipment</button>
      <section className="panel p-5 space-y-3">
        <div className="field-title"><h2>{a.equipmentCode} · {a.item}</h2><span className="field-tag" data-state={a.status === 'Active' ? 'Serviced' : 'Pending'}>{a.status}</span></div>
        <div className="grid gap-4 lg:grid-cols-[1fr_auto]">
          <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-1">
            {([['Customer', a.customer], ['Location', `${a.site} · ${a.siteCode}`], ['Serial number', a.serial], ['Model', a.model], ['Brand', a.brand], ['Installed', day(a.installDate)],
              ['Warranty', `${day(a.warrantyStart)} → ${day(a.warrantyEnd)}`], ['AMC until', day(a.amcEnd)], ['Condition', a.condition], ['Service region', a.regionName ?? 'Not routed']] as const)
              .map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-ink-secondary w-28 shrink-0">{k}</dt><dd>{String(v ?? '—')}</dd></div>)}
          </dl>
          <QrLabel asset={a} />
        </div>
      </section>
      <section className="panel p-5 space-y-5">
        <AttachmentGallery entityType="Equipment" entityId={id} category="Photo" title="Equipment photographs" canUpload={data.create || data.edit} canRemove={data.create} />
        <AttachmentGallery entityType="Equipment" entityId={id} category="NamePlate" title="Serial number plate" canUpload={data.create || data.edit} canRemove={data.create} />
      </section>
      <section className="panel">
        <div className="svc-heading"><h2>Service history · {d.tickets.length}</h2></div>
        {d.tickets.map(t => <Link key={t.id} className="field-row" to={'/service/calls?id=' + t.id}><b>{t.number}</b><span>{day(t.visitDate)}</span><span>{t.kind}</span><span className="field-tag">{t.state}</span></Link>)}
        {!d.tickets.length && <p className="p-4 text-ink-secondary">No service visits yet.</p>}
      </section>
      <section className="panel">
        <div className="svc-heading"><h2>Audit history</h2></div>
        {d.history.map((h, i) => <div key={i} className="field-row"><b>{h.action}</b><span>{h.changedBy}</span><span>{new Date(h.changedAt + 'Z').toLocaleString()}</span><span>{h.detail}</span></div>)}
      </section>
      {data.create && a.status === 'Active' && <section className="panel p-5 space-y-3">
        <h2>Transfer or decommission</h2>
        <label className="block">Reason<input className="ctl" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} placeholder="Required" /></label>
        <div className="flex flex-wrap gap-2 items-end">
          <label>Move to location<select className="ctl" value={target} onChange={e => setTarget(e.target.value)}><option value="">Select location</option>{sibling.map(s => <option key={s.code} value={s.code}>{s.site}</option>)}</select></label>
          <button className="btn-secondary" disabled={!reason || !target} onClick={() => void change('Transfer')}>Transfer</button>
          <button className="btn-secondary" disabled={!reason} onClick={() => void change('Decommission')}>Decommission</button>
        </div>
        {error && <p className="text-red-600" role="alert">{error}</p>}
      </section>}
    </div>
  );
}

export default function Equipment() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [data, setData] = useState<Summary>();
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const load = useCallback(() => { apiClient.get('/service').then(r => { setData(r.data.data); setError(''); }).catch(e => setError(errorMessage(e))); }, []);
  useEffect(load, [load]);
  const id = Number(params.get('id'));
  const rows = useMemo(() => (data?.assets ?? []).filter(a => [a.equipmentCode, a.serial, a.item, a.model, a.customer, a.site].join(' ').toLowerCase().includes(q.trim().toLowerCase())), [data, q]);
  if (error) return <ServicePage title="Installed equipment"><p className="panel p-6 text-red-600" role="alert">{error}</p></ServicePage>;
  if (!data) return <ServicePage title="Installed equipment"><p className="panel p-6">Loading…</p></ServicePage>;
  if (params.has('register') && data.create)
    return <ServicePage title="Register equipment" trail={['Customers and equipment']}><Register data={data} done={newId => { load(); setParams(newId ? { id: String(newId) } : {}); }} /></ServicePage>;
  if (id) return <ServicePage title="Equipment" trail={['Customers and equipment']}><DetailView id={id} data={data} back={() => navigate('/service/equipment')} reload={load} /></ServicePage>;
  return (
    <ServicePage title="Installed equipment" subtitle="Every machine installed at a customer location" trail={['Customers and equipment']}
      actions={data.create ? <button className="btn-primary" onClick={() => setParams({ register: '1' })}><Plus size={15} />Register equipment</button> : undefined}>
      <section className="panel">
        <div className="svc-filters customer-search"><Search size={16} />
          <input className="ctl flex-1" aria-label="Search equipment" placeholder="Code, serial number, item, customer or location" value={q} onChange={e => setQ(e.target.value)} /><span>{rows.length} units</span></div>
        {rows.map(a => <button key={a.id} className="w-full text-left field-row" onClick={() => setParams({ id: String(a.id) })}>
          <span><b>{a.item}</b><small>{a.equipmentCode ?? '—'} · S/N {a.serial}</small></span>
          <span>{a.customer}<small>{a.site}</small></span>
          <span>Warranty {day(a.warrantyEnd)}<small>AMC {day(a.amcEnd)}</small></span>
          <span className="field-tag" data-state={a.status === 'Active' || !a.status ? 'Serviced' : 'Pending'}>{a.status ?? 'Active'}</span></button>)}
        {!rows.length && <p className="p-6">No equipment found.{data.create ? ' Use “Register equipment” to add the first machine.' : ''}</p>}
      </section>
    </ServicePage>
  );
}
