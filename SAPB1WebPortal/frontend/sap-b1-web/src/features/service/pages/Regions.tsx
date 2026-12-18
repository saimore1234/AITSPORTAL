import { useCallback, useEffect, useState } from 'react';
import { MapPinned, Plus, Trash2 } from 'lucide-react';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { errorMessage } from './Items';
import './field.css';

type Area = { country: string; state: string | null; district: string | null; city: string | null; postalCode: string | null; priority: number };
type Region = {
  id: number; code: string; name: string; branchCode: string | null; adminUser: string | null; backupAdminUser: string | null; escalationUser: string | null;
  workStart: string; workEnd: string; weeklyOff: string; active: boolean; version: number;
};
type Overview = { regions: Region[]; areas: (Area & { regionId: number })[]; technicians: { regionId: number; username: string; displayName: string }[]; unrouted: number };
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const blankArea = (): Area => ({ country: 'India', state: '', district: '', city: '', postalCode: '', priority: 100 });
const clean = (v: string | null) => (v ?? '').trim() || null;
const where = (a: Area) => [a.postalCode, a.city, a.district, a.state, a.country].filter(Boolean).join(', ');

function RegionForm({ region, areas, users, done }: { region: Partial<Region>; areas: Area[]; users: string[]; done: (saved: boolean) => void }) {
  const [rows, setRows] = useState<Area[]>(areas.length ? areas : [blankArea()]);
  const [off, setOff] = useState<string[]>((region.weeklyOff ?? 'Sun').split(',').filter(Boolean));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const setRow = (i: number, patch: Partial<Area>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? '').trim();
    setBusy(true); setError('');
    try {
      await apiClient.post('/service/regions', {
        id: region.id ?? 0, version: region.version ?? 0, code: s('code'), name: s('name'), branchCode: s('branchCode') || null,
        adminUser: s('adminUser') || null, backupAdminUser: s('backupAdminUser') || null, escalationUser: s('escalationUser') || null,
        workStart: s('workStart'), workEnd: s('workEnd'), weeklyOff: off.join(','), active: f.get('active') === 'on',
        areas: rows.filter(r => r.country.trim()).map(r => ({ country: r.country.trim(), state: clean(r.state), district: clean(r.district), city: clean(r.city), postalCode: clean(r.postalCode), priority: Number(r.priority) || 100 }))
      });
      done(true);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }
  return (
    <form className="space-y-4" onSubmit={e => void submit(e)}>
      <section className="panel p-5 space-y-4">
        <div className="field-title"><h2>{region.id ? `Edit ${region.code}` : 'New region'}</h2>
          <label className="flex gap-2 items-center"><input type="checkbox" name="active" defaultChecked={region.active ?? true} />Active</label></div>
        <div className="field-grid">
          <label>Region code<input className="ctl" name="code" required maxLength={20} defaultValue={region.code ?? ''} placeholder="e.g. MH-WEST" /></label>
          <label>Region name<input className="ctl" name="name" required maxLength={100} defaultValue={region.name ?? ''} /></label>
          <label>Branch (SAP branch code)<input className="ctl" name="branchCode" maxLength={20} defaultValue={region.branchCode ?? ''} /></label>
          <label>Regional administrator<input className="ctl" name="adminUser" list="portal-users" defaultValue={region.adminUser ?? ''} placeholder="portal user name" /></label>
          <label>Backup administrator<input className="ctl" name="backupAdminUser" list="portal-users" defaultValue={region.backupAdminUser ?? ''} /></label>
          <label>Escalation manager<input className="ctl" name="escalationUser" list="portal-users" defaultValue={region.escalationUser ?? ''} /></label>
          <label>Working hours from<input className="ctl" type="time" name="workStart" required defaultValue={region.workStart ?? '09:00'} /></label>
          <label>Working hours to<input className="ctl" type="time" name="workEnd" required defaultValue={region.workEnd ?? '18:00'} /></label>
        </div>
        <datalist id="portal-users">{users.map(u => <option key={u} value={u} />)}</datalist>
        <fieldset className="flex flex-wrap gap-3 items-center"><legend className="text-sm mb-1">Weekly off</legend>
          {DAYS.map(d => <label key={d} className="flex gap-1 items-center"><input type="checkbox" checked={off.includes(d)} onChange={e => setOff(e.target.checked ? [...off, d] : off.filter(x => x !== d))} />{d}</label>)}</fieldset>
      </section>
      <section className="panel p-5 space-y-3">
        <div className="field-title"><h3 className="font-semibold">Areas covered</h3>
          <button type="button" className="btn-secondary" onClick={() => setRows([...rows, blankArea()])}><Plus size={15} />Add area</button></div>
        <p className="text-sm text-ink-secondary">A call is routed to the most specific area that matches the customer location: PIN code, then city, district, state, country. The same area cannot belong to two active regions.</p>
        {rows.map((r, i) => <div key={i} className="field-grid items-end">
          <label>Country<input className="ctl" value={r.country} onChange={e => setRow(i, { country: e.target.value })} required /></label>
          <label>State<input className="ctl" value={r.state ?? ''} onChange={e => setRow(i, { state: e.target.value })} /></label>
          <label>District<input className="ctl" value={r.district ?? ''} onChange={e => setRow(i, { district: e.target.value })} /></label>
          <label>City<input className="ctl" value={r.city ?? ''} onChange={e => setRow(i, { city: e.target.value })} /></label>
          <label>PIN code<input className="ctl" value={r.postalCode ?? ''} onChange={e => setRow(i, { postalCode: e.target.value })} inputMode="numeric" /></label>
          <label>Priority<input className="ctl" type="number" min={1} max={1000} value={r.priority} onChange={e => setRow(i, { priority: Number(e.target.value) })} /></label>
          <button type="button" className="btn-secondary" aria-label={`Remove area ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
        </div>)}
      </section>
      {error && <p className="text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => done(false)}>Cancel</button>
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save region'}</button></div>
    </form>
  );
}

export default function Regions() {
  const [data, setData] = useState<Overview>();
  const [users, setUsers] = useState<string[]>([]);
  const [masters, setMasters] = useState(false);
  const [editing, setEditing] = useState<Partial<Region> | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { apiClient.get('/service/regions').then(r => { setData(r.data.data); setError(''); }).catch(e => setError(errorMessage(e))); }, []);
  useEffect(load, [load]);
  useEffect(() => {
    apiClient.get('/service/access').then(r => setMasters(!!r.data.data.masters)).catch(() => undefined);
    apiClient.get('/service').then(r => setUsers(r.data.data.staff ?? [])).catch(() => undefined);
  }, []);

  if (editing) return (
    <ServicePage title={editing.id ? 'Edit region' : 'New region'} trail={['Settings']}>
      <RegionForm region={editing} users={users} areas={(data?.areas ?? []).filter(a => a.regionId === editing.id)} done={saved => { setEditing(null); if (saved) load(); }} />
    </ServicePage>
  );
  return (
    <ServicePage title="Regions and routing" subtitle="Which administrator receives the calls from which places" trail={['Settings']}
      actions={masters ? <button className="btn-primary" onClick={() => setEditing({})}><Plus size={15} />New region</button> : undefined}>
      {error && <p className="panel p-4 text-red-600" role="alert">{error}</p>}
      {data && data.unrouted > 0 && <p className="panel p-4" role="status">{data.unrouted} customer {data.unrouted === 1 ? 'location is' : 'locations are'} not covered by any region. Their calls go to the central unassigned queue until an area is added.</p>}
      <section className="panel">
        {data?.regions.map(r => {
          const areas = data.areas.filter(a => a.regionId === r.id);
          const techs = data.technicians.filter(t => t.regionId === r.id);
          return <button key={r.id} className="w-full text-left field-row" onClick={() => masters && setEditing(r)} disabled={!masters}>
            <span><b>{r.name}</b><small>{r.code}{r.branchCode ? ` · branch ${r.branchCode}` : ''}</small></span>
            <span><MapPinned size={14} className="inline mr-1" />{areas.length ? areas.slice(0, 3).map(where).join(' · ') + (areas.length > 3 ? ` · +${areas.length - 3} more` : '') : 'No area yet'}</span>
            <span>{r.adminUser ? `Admin ${r.adminUser}` : 'No administrator'} · {techs.length} technicians</span>
            <span data-state={r.active ? 'Serviced' : 'Pending'} className="field-tag">{r.active ? 'Active' : 'Inactive'}</span>
          </button>;
        })}
        {data && !data.regions.length && <p className="p-6">No regions yet.{masters ? ' Create one and list the places it covers.' : ''}</p>}
        {!data && !error && <p className="p-6">Loading…</p>}
      </section>
    </ServicePage>
  );
}
