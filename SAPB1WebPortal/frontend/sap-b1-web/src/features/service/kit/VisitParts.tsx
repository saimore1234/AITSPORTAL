import { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { apiClient } from '../../../api/client';

export type SpareRow = { source: 'Portal' | 'SAP'; itemId: number | null; sapItemCode: string | null; itemCode: string; description: string; uom: string; warehouse: string; stock: number; available?: number; price: number | null; isSpare: boolean };
type Part = { id: number; source: 'Portal' | 'SAP'; itemCode: string; description: string; warehouse: string | null; quantity: number; issuedQty: number; returnedQty: number; netQty: number; equipment: string | null; serial: string;
  oldSerial: string | null; newSerial: string | null; reason: string; coverage: string; coverageNote: string | null; chargeable: boolean; unitPrice: number | null; state: string; stockEffect: string };
type Machine = { id: number; serial: string; model: string };

const say = (e: unknown) => (isAxiosError(e) ? (e.response?.data as { message?: string } | undefined)?.message : undefined) ?? 'Something went wrong. Please try again.';
const newKey = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 32);

/** Finds items in BOTH sources as a searchable dropdown: click to open, type to filter, pick a row. Each row says where it comes from, its price and stock. */
export function SparePicker({ onPick, picked }: { onPick: (r: SpareRow) => void; picked?: SpareRow | null }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<SpareRow[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const timer = useRef<number>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setBusy(true); setRows([]); setNote('');
    timer.current = window.setTimeout(() => {
      apiClient.get('/service/spares',{params:{q,source:'Portal'},signal:controller.signal,timeout:12000})
        .then(r=>{if(!controller.signal.aborted)setRows(r.data.data.items.filter((item:SpareRow)=>item.isSpare))})
        .catch(e=>{if(!controller.signal.aborted)setNote(say(e))})
        .finally(()=>{if(!controller.signal.aborted)setBusy(false)});
    },q ? 220 : 0);
    return ()=>{window.clearTimeout(timer.current);controller.abort()};
  },[q,open]);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away); return () => document.removeEventListener('mousedown', away);
  }, []);
  const money = (n: number | null | undefined) => (n == null ? 'no price' : `₹${n.toLocaleString('en-IN')}`);
  return (
    <div className="space-y-1" ref={box}>
      <label>Find a spare part
        <input className="ctl" value={open || !picked ? q : `${picked.itemCode} · ${picked.description}`} placeholder="Search by part name or code" autoComplete="off" role="combobox" aria-expanded={open}
          onFocus={() => { setOpen(true); if (picked) setQ(''); }} onChange={e => { setQ(e.target.value); setOpen(true); }} onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }} />
      </label>
      {note && <small>{note}</small>}
      <div className="relative">
        {open && (
          <ul role="listbox" aria-busy={busy} className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-xl border bg-white shadow-lg" style={{ borderColor: 'var(--line, #d9dee8)' }}>
            {rows.map(r => {
              const on = picked && picked.source === r.source && picked.itemCode === r.itemCode && picked.warehouse === r.warehouse;
              return (
                <li key={`${r.source}|${r.itemId ?? r.sapItemCode}|${r.warehouse}`} role="option" aria-selected={!!on} data-picked={on ? 'yes' : undefined}
                  className="flex cursor-pointer items-center justify-between gap-3 border-b px-3 py-2 text-sm last:border-b-0 hover:bg-slate-100"
                  onClick={() => { onPick(r); setQ(''); setOpen(false); }}>
                  <span className="min-w-0"><b>{r.itemCode}</b> · {r.description}<br /><small className="opacity-70">{r.source}{r.warehouse ? ` · ${r.warehouse}` : ''}{r.uom ? ` · ${r.uom}` : ''}</small></span>
                  <span className="shrink-0 text-right">{r.source === 'Portal' ? money(r.price) : <small className="opacity-70">SAP</small>}<br /><small className={r.stock > 0 ? 'opacity-70' : 'text-red-600'}>{r.stock > 0 ? `Stock ${r.stock}` : 'Out of stock'}</small></span>
                </li>);
            })}
            {!note && rows.length === 0 && <li className="p-3 text-sm opacity-70">{busy ? 'Searching…' : 'No items found.'}</li>}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Spare parts of one visit: pick, record the replacement (quantity, old and new serial, reason), issue, return. */
export default function VisitParts({ visitId, machines, canEdit }: { visitId: number; machines: Machine[]; canEdit: boolean }) {
  const [parts, setParts] = useState<Part[]>([]);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [units,setUnits]=useState(1);
  const [pick, setPick] = useState<SpareRow | null>(null);
  const [busy, setBusy] = useState(false);
  const formKey = useRef(newKey());                       // one key per form fill: a double click can never record the part twice
  const load = useCallback(() => { apiClient.get(`/service/${visitId}/parts`).then(r => setParts(r.data.data.parts)).catch(e => setError(say(e))); }, [visitId]);
  useEffect(load, [load]);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pick || busy) return;
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(''); setOk('');
    try {
      const r = await apiClient.post(`/service/${visitId}/parts`, {
        source: pick.source, itemId: pick.itemId, sapItemCode: pick.sapItemCode, warehouse: pick.warehouse || null, quantity: Number(f.get('quantity')), assetId: Number(f.get('assetId')),
        oldSerial: String(f.get('oldSerial') || '') || null, newSerial: String(f.get('newSerial') || '') || null, reason: String(f.get('reason') || ''), requestKey: formKey.current, issue: false,
        batchNo:String(f.get('batchNo')||'')||null,serialList:String(f.get('serialList')||'')||null });
      const p = r.data.data.part as Part;
      setOk(`${p.description}: ${p.coverage === 'Chargeable' ? 'chargeable' : `covered (${p.coverage})`}${p.coverageNote ? ' · ' + p.coverageNote : ''}.`);
      formKey.current = newKey(); setUnits(1); setPick(null); (e.target as HTMLFormElement).reset(); load();
    } catch (err) { setError(say(err)); } finally { setBusy(false); }
  }
  async function move(p: Part, what: 'issue' | 'return' | 'cancel', quantity?: number) {
    setBusy(true); setError(''); setOk('');
    try { await apiClient.post(`/service/${visitId}/parts/${p.id}/${what}`, what === 'cancel' ? {} : { requestKey: newKey(), quantity }); load(); }
    catch (err) { setError(say(err)); } finally { setBusy(false); }
  }
  return (
    <section className="panel p-4 space-y-3">
      <h2>Spare parts</h2>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      {ok && <p role="status" className="text-sm">{ok}</p>}
      <div className="overflow-x-auto"><table className="w-full text-sm visit-stock">
        <thead><tr className="text-left"><th>Source</th><th>Part</th><th>Machine</th><th className="text-right">Qty</th><th>Serials</th><th>Cover</th><th>Status</th><th /></tr></thead>
        <tbody>{parts.map(p => <tr key={p.id} className="border-t" data-state={p.state}>
          <td>{p.source}</td><td>{p.description}{p.unitPrice!=null && <small>₹{p.unitPrice} each</small>}<br /><small>{p.itemCode}{p.warehouse ? ` · ${p.warehouse}` : ''}</small></td><td>{p.serial}</td>
          <td className="text-right">{p.netQty || p.quantity}{p.returnedQty ? <small> ({p.returnedQty} returned)</small> : null}</td>
          <td>{p.oldSerial ? `${p.oldSerial} → ${p.newSerial}` : '—'}</td>
          <td>{p.chargeable ? 'Chargeable' : `Covered · ${p.coverage}`}<br /><small>{p.coverageNote}</small></td>
          <td>{p.state}<br /><small>{p.stockEffect}</small></td>
          <td>{canEdit && p.state !== 'Cancelled' && <div className="flex gap-1 flex-wrap">
            {p.source === 'Portal' && p.issuedQty === 0 && <button className="btn-secondary" disabled={busy} onClick={() => void move(p, 'issue')}>Issue</button>}
            {p.issuedQty - p.returnedQty > 0 && <button className="btn-secondary" disabled={busy} onClick={() => { const n = Number(window.prompt('Quantity to return', String(p.issuedQty - p.returnedQty))); if (n > 0) void move(p, 'return', n); }}>Return</button>}
            {(p.source === 'SAP' || p.issuedQty === 0) && <button className="btn-secondary" disabled={busy} onClick={() => void move(p, 'cancel')}>Cancel</button>}
          </div>}</td></tr>)}
          {parts.length === 0 && <tr><td colSpan={8} className="p-3 opacity-70">No parts recorded on this visit.</td></tr>}</tbody>
      </table></div>
      {canEdit && <form className="space-y-3 part-entry" onSubmit={e => void add(e)}>
        <h3 className="font-semibold">Add spare part</h3>
        <SparePicker onPick={setPick} picked={pick} />
        {pick && <p><b>{pick.description}</b>{pick.price != null && <small>₹{pick.price} each · ₹{(units*pick.price).toFixed(2)} before coverage · {pick.stock} available</small>} ({pick.source} · {pick.itemCode}{pick.warehouse ? ` · ${pick.warehouse}` : ''})</p>}
        <div className="field-grid">
          <label>Machine<select name="assetId" className="ctl" required>{machines.map(m => <option key={m.id} value={m.id}>{m.model} · {m.serial}</option>)}</select></label>
          <label>Quantity<input name="quantity" type="number" min="0.001" step="any" onChange={e=>setUnits(Number(e.target.value))} defaultValue={1} required className="ctl" /></label>
          <label>Old serial number<input name="oldSerial" maxLength={60} className="ctl" /></label>
          <label>New serial number<input name="newSerial" maxLength={60} className="ctl" /></label>
          <label>Replacement reason<input name="reason" required minLength={3} maxLength={300} className="ctl" /></label>
          {pick?.source === 'Portal' && <><label>Batch number (if tracked)<input name="batchNo" maxLength={100} className="ctl"/></label>
           <label>Used serial numbers (comma separated, if tracked)<input name="serialList" maxLength={2000} className="ctl"/></label></>}
        </div>
        <button className="btn-secondary" disabled={!pick || busy}>{busy?'Recording…':'Record part'}</button>
        <small>{pick?.source === 'SAP' ? 'SAP items are recorded as usage only. Nothing is posted to SAP and SAP stock is not changed.' : 'Portal parts are issued at checkout. You can also issue them earlier from the table.'} Enter both replacement serial numbers or neither.</small>
      </form>}
    </section>
  );
}

