import { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { apiClient } from '../../../api/client';

export type SpareRow = { source: 'Portal' | 'SAP'; itemId: number | null; sapItemCode: string | null; itemCode: string; description: string; uom: string; warehouse: string; stock: number; available?: number; price: number | null; isSpare: boolean };
type Part = { id: number; source: 'Portal' | 'SAP'; itemCode: string; description: string; warehouse: string | null; quantity: number; issuedQty: number; returnedQty: number; netQty: number; equipment: string | null; serial: string;
  oldSerial: string | null; newSerial: string | null; reason: string; coverage: string; coverageNote: string | null; chargeable: boolean; unitPrice: number | null; state: string; stockEffect: string };
type Machine = { id: number; serial: string; model: string };

const say = (e: unknown) => (isAxiosError(e) ? (e.response?.data as { message?: string } | undefined)?.message : undefined) ?? 'Something went wrong. Please try again.';
const newKey = () => (crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 32);

/** Finds items in BOTH sources and shows where each comes from. A portal item is selectable the moment it exists. */
export function SparePicker({ onPick, picked }: { onPick: (r: SpareRow) => void; picked?: SpareRow | null }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<SpareRow[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const timer = useRef<number>();
  const search = useCallback((text: string) => {
    setBusy(true);
    apiClient.get('/service/spares', { params: { q: text } }).then(r => { setRows(r.data.data.items); setNote(r.data.data.sapMessage ?? ''); }).catch(e => setNote(say(e))).finally(() => setBusy(false));
  }, []);
  useEffect(() => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => search(q), 250); return () => window.clearTimeout(timer.current); }, [q, search]);
  return (
    <div className="space-y-2">
      <label>Find a part (portal items and SAP items)<input className="ctl" value={q} onChange={e => setQ(e.target.value)} placeholder="Code or name" /></label>
      {note && <small>{note}</small>}
      <div className="overflow-x-auto"><table className="w-full text-sm" aria-busy={busy}>
        <thead><tr className="text-left"><th>Source</th><th>Code</th><th>Description</th><th>Warehouse</th><th className="text-right">Stock</th><th /></tr></thead>
        <tbody>{rows.map(r => {
          const on = picked && picked.source === r.source && picked.itemCode === r.itemCode && picked.warehouse === r.warehouse;
          return <tr key={`${r.source}|${r.itemId ?? r.sapItemCode}|${r.warehouse}`} className="border-t" data-picked={on ? 'yes' : undefined}>
            <td><span className="field-tag" data-state={r.source === 'Portal' ? 'Serviced' : 'Pending'}>{r.source}</span></td>
            <td>{r.itemCode}</td><td>{r.description}</td><td>{r.warehouse || '—'}</td><td className="text-right">{r.stock}</td>
            <td><button type="button" className="btn-secondary" onClick={() => onPick(r)}>{on ? 'Selected' : 'Select'}</button></td></tr>;
        })}{rows.length === 0 && <tr><td colSpan={6} className="p-3 opacity-70">No items found.</td></tr>}</tbody>
      </table></div>
    </div>
  );
}

/** Spare parts of one visit: pick, record the replacement (quantity, old and new serial, reason), issue, return. */
export default function VisitParts({ visitId, machines, canEdit }: { visitId: number; machines: Machine[]; canEdit: boolean }) {
  const [parts, setParts] = useState<Part[]>([]);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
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
        oldSerial: String(f.get('oldSerial') || '') || null, newSerial: String(f.get('newSerial') || '') || null, reason: String(f.get('reason') || ''), requestKey: formKey.current, issue: f.get('issue') === 'on' });
      const p = r.data.data.part as Part;
      setOk(`${p.description}: ${p.coverage === 'Chargeable' ? 'chargeable' : `covered (${p.coverage})`}${p.coverageNote ? ' · ' + p.coverageNote : ''}.`);
      formKey.current = newKey(); setPick(null); (e.target as HTMLFormElement).reset(); load();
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
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left"><th>Source</th><th>Part</th><th>Machine</th><th className="text-right">Qty</th><th>Serials</th><th>Cover</th><th>Status</th><th /></tr></thead>
        <tbody>{parts.map(p => <tr key={p.id} className="border-t" data-state={p.state}>
          <td>{p.source}</td><td>{p.description}<br /><small>{p.itemCode}{p.warehouse ? ` · ${p.warehouse}` : ''}</small></td><td>{p.serial}</td>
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
      {canEdit && <form className="space-y-3" onSubmit={e => void add(e)}>
        <h3 className="font-semibold">Add spare part</h3>
        <SparePicker onPick={setPick} picked={pick} />
        {pick && <p>Selected: <b>{pick.description}</b> ({pick.source} · {pick.itemCode}{pick.warehouse ? ` · ${pick.warehouse}` : ''})</p>}
        <div className="field-grid">
          <label>Machine<select name="assetId" className="ctl" required>{machines.map(m => <option key={m.id} value={m.id}>{m.model} · {m.serial}</option>)}</select></label>
          <label>Quantity<input name="quantity" type="number" min="0.001" step="0.001" defaultValue={1} required className="ctl" /></label>
          <label>Old serial number<input name="oldSerial" maxLength={60} className="ctl" /></label>
          <label>New serial number<input name="newSerial" maxLength={60} className="ctl" /></label>
          <label>Replacement reason<input name="reason" required minLength={3} maxLength={300} className="ctl" /></label>
          {pick?.source === 'Portal' && <label className="flex items-center gap-2"><input type="checkbox" name="issue" defaultChecked /> Issue from portal stock now</label>}
        </div>
        <button className="btn-secondary" disabled={!pick || busy}>Record part</button>
        <small>{pick?.source === 'SAP' ? 'SAP items are recorded as usage only. Nothing is posted to SAP and SAP stock is not changed.' : 'Portal items are deducted from portal stock when issued.'} Enter both serial numbers or neither.</small>
      </form>}
    </section>
  );
}
