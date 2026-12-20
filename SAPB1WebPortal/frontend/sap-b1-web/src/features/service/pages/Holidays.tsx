import { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { errorMessage } from './Items';

type Holiday = { id: number; regionId: number; region: string; date: string; name: string };
type Region = { id: number; name: string };

/** Days on which no visit is scheduled or accepted, for every region or for one. Weekly off days are set on the region itself. */
export default function Holidays() {
  const [rows, setRows] = useState<Holiday[]>([]);
  const [regions, setRegions] = useState<Region[]>([]);
  const [masters, setMasters] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { apiClient.get('/service/holidays').then(r => { setRows(r.data.data); setError(''); }).catch(e => setError(errorMessage(e))); }, []);
  useEffect(load, [load]);
  useEffect(() => {
    apiClient.get('/service/regions').then(r => setRegions((r.data.data.regions ?? []).map((x: Region) => ({ id: x.id, name: x.name })))).catch(() => undefined);
    apiClient.get('/service/access').then(r => setMasters(!!r.data.data.masters)).catch(() => undefined);
  }, []);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try {
      await apiClient.post('/service/holidays', { regionId: Number(f.get('regionId')), date: String(f.get('date')), name: String(f.get('name')).trim() });
      (e.target as HTMLFormElement).reset(); load();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }
  async function remove(id: number) {
    try { await apiClient.delete(`/service/holidays/${id}`); load(); } catch (err) { setError(errorMessage(err)); }
  }
  return (
    <ServicePage title="Holidays" subtitle="Visits are never scheduled, moved or accepted onto these days" trail={['Settings']}>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      {masters && <form className="panel p-4 space-y-3" onSubmit={e => void add(e)}>
        <h3 className="font-semibold">Add a holiday</h3>
        <div className="field-grid">
          <label>Date<input className="ctl" type="date" name="date" required /></label>
          <label>Name<input className="ctl" name="name" required maxLength={100} placeholder="e.g. Founders day" /></label>
          <label>Applies to<select className="ctl" name="regionId" defaultValue="0"><option value="0">All regions</option>{regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <button className="btn-primary self-end" disabled={busy}>Add holiday</button>
        </div>
      </form>}
      <section className="panel p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left"><th className="p-3">Date</th><th>Holiday</th><th>Applies to</th><th /></tr></thead>
          <tbody>{rows.map(h => <tr key={h.id} className="border-t"><td className="p-3 font-medium">{h.date.slice(0, 10)}</td><td>{h.name}</td><td>{h.region}</td>
            <td className="pr-3 text-right">{masters && <button className="btn" aria-label={`Remove ${h.name}`} onClick={() => void remove(h.id)}><Trash2 size={14} /></button>}</td></tr>)}
            {rows.length === 0 && <tr><td colSpan={4} className="p-6 text-center opacity-70">No holidays set.</td></tr>}</tbody>
        </table>
      </section>
    </ServicePage>
  );
}
