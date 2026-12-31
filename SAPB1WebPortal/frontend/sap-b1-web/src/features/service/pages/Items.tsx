import { Link as StockLink } from 'react-router-dom';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { Plus, Search, ImagePlus, Camera, X, Package } from 'lucide-react';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { AttachmentGallery, Thumb, compressImage } from '../kit/Attachments';
import './field.css';
import './item-studio.css';
import './spare-parts-list.css';

export type ServiceItem = {
  id: number; itemCode: string; sapItemCode: string | null; name: string; itemGroup: string | null; category: string | null; brand: string | null; manufacturer: string | null;
  model: string | null; description: string | null; specifications: string | null; capacity: string | null; uom: string; tracksSerial: boolean; tracksBatch: boolean;
  warrantyMonths: number; amcMonths: number; pmFrequency: string; installRequired: boolean; serviceable: boolean; isSparePart: boolean; isNonStockService:boolean; purchaseCost: number | null;
  sellingPrice: number | null; serviceCharge: number | null; hsnSac: string | null; taxPercent: number | null; photoAttachmentId: number | null; manualAttachmentId: number | null;
  installManualAttachmentId: number | null; checklistTemplate: string | null; active: boolean; version: number;
};
type SapItem = { itemCode: string; itemName: string; itemGroup?: string; inventoryUom?: string };
type Access = { create: boolean; masters: boolean };

export const errorMessage = (e: unknown) => isAxiosError(e)
  ? (e.response?.status === 403 ? 'You do not have permission for this.' : (e.response?.data?.message as string | undefined) ?? 'The server could not complete the request.')
  : 'Something went wrong.';

const FREQUENCIES = ['None', 'Weekly', 'Monthly', 'Quarterly', 'Half yearly', 'Yearly'];
const blank = (): Partial<ServiceItem> => ({
  name: '', uom: 'Nos', tracksSerial: true, tracksBatch: false, warrantyMonths: 12, amcMonths: 12, pmFrequency: 'Quarterly', installRequired: false, serviceable: true, isSparePart: false, active: true, version: 0
});
const num = (v: FormDataEntryValue | null) => (v === null || v === '' ? null : Number(v));

function Form({ item, spares, all, canEdit, saved, cancel }: { item: Partial<ServiceItem>; spares: number[]; all: ServiceItem[]; canEdit: boolean; saved: (id: number) => void; cancel: () => void }) {
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState<File>();
  const [preview, setPreview] = useState<string>();
  const [savedId, setSavedId] = useState<number>();
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!photo) { setPreview(undefined); return; }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  function selectPhoto(file?: File) {
    if (!file) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) {
      setError('Choose a JPEG, PNG or WebP image up to 15 MB.'); return;
    }
    setError(''); setPhoto(file);
  }
  const [busy, setBusy] = useState(false);
  const [sap, setSap] = useState<SapItem[]>([]);
  const [chosen, setChosen] = useState<number[]>(spares);
  const [prefill, setPrefill] = useState<Partial<ServiceItem>>(item);
  const lookup = (q: string) => {
    if (q.trim().length < 2) { setSap([]); return; }
    apiClient.get('/items', { params: { search: q.trim(), pageSize: 8 } }).then(r => setSap(r.data.data?.items ?? [])).catch(() => setSap([]));
  };
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => (String(f.get(k) ?? '').trim() || null);
    setBusy(true); setError('');
    let id = savedId;
    try {
      if (!id) {
      const res = await apiClient.post('/service/items', {
        id: item.id ?? 0, version: item.version ?? 0, name: String(f.get('name')), sapItemCode: s('sapItemCode'), itemGroup: s('itemGroup'), category: s('category'), brand: s('brand'),
        manufacturer: s('manufacturer'), model: s('model'), description: s('description'), specifications: s('specifications'), capacity: s('capacity'), uom: String(f.get('uom') || 'Nos'),
        tracksSerial: f.get('tracksSerial') === 'on', tracksBatch: f.get('tracksBatch') === 'on', warrantyMonths: num(f.get('warrantyMonths')) ?? 0, amcMonths: num(f.get('amcMonths')) ?? 0,
        pmFrequency: String(f.get('pmFrequency')), installRequired: f.get('installRequired') === 'on', serviceable: f.get('serviceable') === 'on', isSparePart: f.get('isSparePart') === 'on', isNonStockService:f.get('isNonStockService')==='on',
        purchaseCost: num(f.get('purchaseCost')), sellingPrice: num(f.get('sellingPrice')), serviceCharge: num(f.get('serviceCharge')), hsnSac: s('hsnSac'), taxPercent: num(f.get('taxPercent')),
        checklistTemplate: s('checklistTemplate'), active: f.get('active') === 'on', spareItemIds: chosen
      });
      id = Number(res.data.data.id);
      setSavedId(id);
      }
      if (photo) {
        const upload = new FormData();
        upload.append('entityType','Item'); upload.append('entityId',String(id)); upload.append('category','Photo');
        upload.append('files',await compressImage(photo));
        await apiClient.post('/service/attachments',upload,{headers:{'Content-Type':'multipart/form-data'},timeout:180_000});
      }
      saved(id);
    } catch (err) { setError(id ? 'Item saved, but the photo could not be uploaded. Retry the photo upload.' : errorMessage(err)); } finally { setBusy(false); }
  }
  const text = (name: keyof ServiceItem, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    <label>{label}<input className="ctl" name={name} defaultValue={String(prefill[name] ?? '')} key={name + String(prefill[name] ?? '')} {...props} /></label>;
  const check = (name: keyof ServiceItem, label: string) =>
    <label className="flex gap-2 items-center"><input type="checkbox" name={name} defaultChecked={Boolean(prefill[name])} key={name + String(prefill[name])} />{label}</label>;
  return (
    <form className="item-studio" onSubmit={e => void submit(e)}>
      <section className="item-photo-card">
        <div className="item-photo-preview">
          {preview ? <img src={preview} alt="Selected item photo" /> :
            item.photoAttachmentId ? <Thumb id={item.photoAttachmentId} alt="Current item photo" className="item-photo-image" /> :
            <div className="item-photo-placeholder"><Package size={36}/><span>Item photo</span></div>}
        </div>
        <div className="item-photo-copy">
          <span className="item-kicker"><Camera size={15}/> Product photography</span>
          <h2>Item photograph</h2>
          <p>Add a clear product image for the item catalogue and service team.</p>
          <div className="item-photo-actions">
            <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" className="item-file-input"
              onChange={e => { selectPhoto(e.target.files?.[0]); e.target.value=''; }} />
            <button type="button" className="item-pick" disabled={!canEdit || busy} onClick={() => picker.current?.click()}><ImagePlus size={18}/> {photo ? 'Change photo' : 'Select photo'}</button>
            {photo && <button type="button" className="item-remove" disabled={busy} onClick={() => setPhoto(undefined)}><X size={16}/> Remove selection</button>}
          </div>
          <small>{photo ? photo.name + ' · Ready to upload' : 'JPEG, PNG or WebP · Maximum 15 MB'}</small>
        </div>
      </section>
      <fieldset disabled={!!savedId} className="item-fields">
      <section className="item-detail-card">
        <div className="field-title"><h2>{item.id ? `Edit ${item.itemCode}` : 'New service item'}</h2>{check('active', 'Active')}</div>
        {!item.id && <div>
          <label>Start from an existing SAP item (optional)
            <input className="ctl" list="sap-items" placeholder="Search SAP item code or name" onChange={e => lookup(e.target.value)} onBlur={e => {
              const hit = sap.find(x => `${x.itemCode} · ${x.itemName}` === e.target.value);
              if (hit) setPrefill(p => ({ ...p, sapItemCode: hit.itemCode, name: hit.itemName, itemGroup: hit.itemGroup ?? null, uom: hit.inventoryUom || 'Nos' }));
            }} />
          </label>
          <datalist id="sap-items">{sap.map(x => <option key={x.itemCode} value={`${x.itemCode} · ${x.itemName}`} />)}</datalist>
          <small className="text-ink-secondary">The SAP item stays in SAP. Only its service details are kept here, and nothing is written to SAP.</small>
        </div>}
        <div className="field-grid">
          {text('name', 'Item name', { required: true, maxLength: 160 })}
          {text('sapItemCode', 'SAP item code', { maxLength: 50 })}
          {text('itemGroup', 'Item group')}{text('category', 'Category')}
          {text('brand', 'Brand')}{text('manufacturer', 'Manufacturer')}
          {text('model', 'Model number')}{text('capacity', 'Capacity')}
          {text('uom', 'Unit of measure', { required: true })}{text('hsnSac', 'HSN / SAC', { inputMode: 'numeric' })}
          {text('purchaseCost', 'Purchase cost', { type: 'number', min: 0, step: '0.01' })}{text('sellingPrice', 'Unit selling price (₹)', { type: 'number', min: 0, step: '0.01' })}
          {text('serviceCharge', 'Standard service charge', { type: 'number', min: 0, step: '0.01' })}{text('taxPercent', 'Tax %', { type: 'number', min: 0, max: 100, step: '0.01' })}
          {text('warrantyMonths', 'Standard warranty (months)', { type: 'number', min: 0, max: 240 })}{text('amcMonths', 'Standard AMC (months)', { type: 'number', min: 0, max: 240 })}
          <label>Preventive maintenance
            <select className="ctl" name="pmFrequency" defaultValue={prefill.pmFrequency ?? 'Quarterly'}>{FREQUENCIES.map(x => <option key={x}>{x}</option>)}</select></label>
        </div>
        <label className="block">Description<textarea className="ctl" name="description" rows={2} maxLength={500} defaultValue={prefill.description ?? ''} /></label>
        <label className="block">Technical specifications<textarea className="ctl" name="specifications" rows={3} maxLength={1500} defaultValue={prefill.specifications ?? ''} /></label>
        <label className="block">Inspection checklist (one step per line)<textarea className="ctl" name="checklistTemplate" rows={4} maxLength={2000} defaultValue={prefill.checklistTemplate ?? ''} /></label>
        <div className="flex flex-wrap gap-4">
          {check('serviceable', 'Serviceable item')}{check('isSparePart', 'Spare part')}{check('isNonStockService', 'Non-stock service')}{check('installRequired', 'Installation required')}
          {check('tracksSerial', 'Track serial numbers')}{check('tracksBatch', 'Track batches')}
        </div>
        <label className="block">Compatible spare parts
          <select multiple className="ctl h-28" value={chosen.map(String)} onChange={e => setChosen(Array.from(e.target.selectedOptions).map(o => Number(o.value)))}>
            {all.filter(x => x.id !== item.id && x.active).map(x => <option key={x.id} value={x.id}>{x.itemCode} · {x.name}</option>)}
          </select></label>
      </section>
      </fieldset>
      {error && <p className="item-error" role="alert">{error}</p>}
      <div className="flex gap-2 justify-end">
        <button type="button" className="btn-secondary" onClick={cancel}>Cancel</button>
        {canEdit && <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : savedId ? 'Finish saving photo' : 'Save item'}</button>}
      </div>
    </form>
  );
}

export default function ServiceItems({spareOnly=false}:{spareOnly?:boolean}) {
  const [access, setAccess] = useState<Access>();
  const [rows, setRows] = useState<ServiceItem[]>([]);
  const [spares, setSpares] = useState<{ itemId: number; spareItemId: number }[]>([]);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Partial<ServiceItem> | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    apiClient.get('/service/items', { params: { q: q || undefined, activeOnly: false } })
      .then(r => { setRows((r.data.data.items as ServiceItem[]).filter(i=>!spareOnly || (i.isSparePart && !i.sapItemCode))); setSpares(r.data.data.spares); setError(''); }).catch(e => setError(errorMessage(e)));
  }, [q, spareOnly]);
  useEffect(() => { apiClient.get('/service/access').then(r => setAccess(r.data.data)).catch(() => undefined); }, []);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const canEdit = !!(access?.masters);

  if (editing) {
    const current = editing.id ? rows.find(r => r.id === editing.id) ?? editing : editing;
    return (
      <ServicePage title={editing.id ? 'Edit service item' : 'New service item'} trail={['Masters']}>
        {notice && <p className="panel p-3 text-green-700" role="status">{notice}</p>}
        <Form key={`${current.id ?? 0}:${current.version ?? 0}`} item={current} all={rows} canEdit={canEdit} spares={spares.filter(s => s.itemId === editing.id).map(s => s.spareItemId)}
          saved={id => { setNotice('Item saved.'); load(); setEditing({ ...(rows.find(r => r.id === id) ?? {}), id }); setTimeout(load, 300); }} cancel={() => { setEditing(null); setNotice(''); }} />
        {editing.id ? <section className="panel p-5 space-y-5">
          <AttachmentGallery entityType="Item" entityId={editing.id} category="Photo" title="Item photographs" canUpload={canEdit} canRemove={canEdit} onChange={load} />
          <AttachmentGallery entityType="Item" entityId={editing.id} category="Manual" title="Product manual and installation manual (PDF)" canUpload={canEdit} canRemove={canEdit} allowPdf />
        </section> : <p className="text-ink-secondary">Selected photos upload when you save the item. Manuals can be added afterward.</p>}
      </ServicePage>
    );
  }
  return (
    <div className={spareOnly ? 'spare-parts-page' : undefined}><ServicePage title={spareOnly?"Spare Parts":"Service items"} subtitle={spareOnly?"Set the unit price here. Receive stock before issuing parts.":"Service details for the products you install and maintain"} trail={['Masters']}
      actions={canEdit ? <button className="btn-primary" onClick={() => setEditing(spareOnly?{...blank(),isSparePart:true,tracksSerial:false,serviceable:false,itemGroup:"Spare Parts"}:blank())}><Plus size={15} />{spareOnly?'Add spare part':'Add item'}</button> : undefined}>
      <section className="panel">
        {spareOnly && <StockLink className="btn-secondary" to="/service/spares">View stock & receive parts</StockLink>}
        <div className="svc-filters customer-search"><Search size={16} />
          <input className="ctl flex-1" aria-label="Search items" placeholder="Name, code, model or brand" value={q} onChange={e => setQ(e.target.value)} /><span>{rows.length} items</span></div>
        {error && <p className="p-4 text-red-600" role="alert">{error}</p>}
        {rows.map(r => <button key={r.id} className="w-full text-left field-row" onClick={() => setEditing(r)}>
          <span className="flex items-center gap-3"><Thumb id={r.photoAttachmentId} alt={r.name} className="h-12 w-12 rounded-md object-cover" />
            <span><b>{r.name}</b><small>{r.itemCode}{r.sapItemCode ? ` · SAP ${r.sapItemCode}` : ''}{r.model ? ` · ${r.model}` : ''}</small></span></span>
          <span>{[r.brand, r.category].filter(Boolean).join(' · ')}</span>
          {spareOnly?<span>{r.sellingPrice == null?'Price missing':'₹'+r.sellingPrice.toLocaleString('en-IN')} / {r.uom}</span>:<span>{r.warrantyMonths} mo warranty · {r.pmFrequency}</span>}
          <span data-state={r.active ? 'Serviced' : 'Pending'} className="field-tag">{r.active ? (r.isSparePart ? 'Spare part' : 'Active') : 'Inactive'}</span>
        </button>)}
        {!rows.length && !error && <p className="p-6">No service items yet.{canEdit ? ' Use “Add item” to create the first one.' : ''}</p>}
      </section>
    </ServicePage></div>
  );
}
