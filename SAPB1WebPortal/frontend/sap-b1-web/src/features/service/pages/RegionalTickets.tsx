import { useCallback, useEffect, useMemo, useState } from 'react';
import { Inbox, Plus } from 'lucide-react';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { AttachmentGallery } from '../kit/Attachments';
import { Dialog } from '../kit/Dialog';
import { errorMessage } from './Items';
import './field.css';

type Site = { customerId: number; code: string; site: string; city: string | null; regionId: number | null };
type Customer = { id: number; name: string; active: boolean };
type Asset = { id: number; customer: string; code: string; item: string; serial: string; active: boolean; status?: string; equipmentCode?: string };
type Ticket = {preferredTime?:string;contactPhone?:string;subject?:string;serviceAddress?:string;
  id: number; kind?: string; number: string; customer: string; site: string; state: string; priority: string; category: string | null; description: string | null; region: string | null;
  owner: string | null; technician: string | null; version: number; equipment: string | null; createdAt: string; preferredDate: string | null;
  rejectedBy?: string | null; rejectReason?: string | null; techResponse?: string | null; travelStatus?: string | null; customerConfirmedAt?: string | null; slaDueAt?: string | null; slaBreached?: number;
};
type Resched = { id: number; visitId: number; number: string; customer: string; site: string; currentDate: string; requestedDate: string; reason: string; region: string | null };
type Option = { username: string; displayName: string; mobile: string | null; callsThatDay: number; openCalls: number; skills: string | null; skillMatch: boolean; canTake: boolean };
const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];
const CATEGORIES = ['No power / not starting', 'Leakage', 'Noise / vibration', 'Poor performance', 'Error code / alarm', 'Breakdown', 'Installation issue', 'Other'];
const tone: Record<string, string> = { Critical: 'bg-red-100 text-red-800', High: 'bg-orange-100 text-orange-800', Medium: 'bg-amber-100 text-amber-800', Low: 'bg-slate-100 text-slate-700' };

function NewTicket({ done }: { done: (id?: number) => void }) {
  const [dash, setDash] = useState<{ customers: Customer[]; sites: Site[]; assets: Asset[] } | null>(null);
  const [customerId, setCustomerId] = useState(0);
  const [siteCode, setSiteCode] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: number; number: string; region: string | null; owner: string | null }>();
  useEffect(() => { apiClient.get('/service').then(r => setDash(r.data.data)).catch(e => setError(errorMessage(e))); }, []);
  const customer = dash?.customers.find(c => c.id === customerId);
  const sites = useMemo(() => (dash?.sites ?? []).filter(s => s.customerId === customerId), [dash, customerId]);
  const machines = useMemo(() => (dash?.assets ?? []).filter(a => a.customer === customer?.name && a.code === siteCode && a.active && (a.status ?? 'Active') === 'Active'), [dash, customer, siteCode]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? '').trim();
    setBusy(true); setError('');
    try {
      const r = await apiClient.post('/service/tickets', {
        customerId, siteCode, equipmentIds: picked, category: s('category'), subcategory: s('subcategory') || null, priority: s('priority'), description: s('description'),
        preferredDate: s('preferredDate') || null, preferredTime: s('preferredTime') || null, contactName: s('contactName') || null, contactPhone: s('contactPhone') || null,
      });
      setCreated(r.data.data);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  if (created) return (
    <div className="space-y-4">
      <section className="panel p-5 space-y-2">
        <h2 className="font-semibold">Ticket {created.number} created</h2>
        <p className="text-sm">{created.region ? `Routed to ${created.region}${created.owner ? ` · administrator ${created.owner}` : ' (no administrator set — central queue)'}` : 'No region covers this location: it is in the central unassigned queue.'}</p>
      </section>
      <section className="panel p-5">
        <AttachmentGallery entityType="Ticket" entityId={String(created.id)} category="Complaint" title="Photos of the problem (optional)" canUpload canRemove />
      </section>
      <button className="btn-primary" onClick={() => done(created.id)}>Done</button>
    </div>
  );
  return (
    <form className="space-y-4" onSubmit={e => void submit(e)}>
      <section className="panel p-5 space-y-4">
        <h2 className="font-semibold">New service ticket</h2>
        <div className="field-grid">
          <label>Customer<select className="ctl" required value={customerId || ''} onChange={e => { setCustomerId(+e.target.value); setSiteCode(''); setPicked([]); }}>
            <option value="">Select…</option>{(dash?.customers ?? []).filter(c => c.active).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Location<select className="ctl" required value={siteCode} onChange={e => { setSiteCode(e.target.value); setPicked([]); }}>
            <option value="">Select…</option>{sites.map(s => <option key={s.code} value={s.code}>{s.site}{s.city ? ` · ${s.city}` : ''}</option>)}</select></label>
        </div>
        <fieldset className="space-y-1"><legend className="text-sm mb-1">Equipment with the problem</legend>
          {siteCode && machines.length === 0 && <p className="text-sm opacity-70">No active equipment is registered at this location.</p>}
          {machines.map(a => <label key={a.id} className="flex gap-2 items-center"><input type="checkbox" checked={picked.includes(a.id)}
            onChange={e => setPicked(e.target.checked ? [...picked, a.id] : picked.filter(x => x !== a.id))} />{a.item} · {a.serial}</label>)}
        </fieldset>
        <div className="field-grid">
          <label>Problem type<select className="ctl" name="category" required>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
          <label>Priority<select className="ctl" name="priority" defaultValue="Medium">{PRIORITIES.map(p => <option key={p}>{p}</option>)}</select></label>
          <label>Preferred date<input className="ctl" type="date" name="preferredDate" /></label><label>Preferred time (India time)<select className="ctl" name="preferredTime" defaultValue=""><option value="">No preference</option><option>09:00–12:00</option><option>12:00–15:00</option><option>15:00–18:00</option></select></label>
          <label>Contact person<input className="ctl" name="contactName" maxLength={120} /></label>
          <label>Contact mobile<input className="ctl" name="contactPhone" maxLength={20} placeholder="+91…" /></label>
        </div>
        <label>Describe the problem<textarea className="ctl" name="description" required rows={4} minLength={5} maxLength={1000} /></label>
        {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
        <div className="flex gap-2"><button className="btn-primary" disabled={busy || !picked.length}>{busy ? 'Saving…' : 'Create ticket'}</button>
          <button type="button" className="btn" onClick={() => done()}>Cancel</button></div>
      </section>
    </form>
  );
}

function Assign({ ticket, done }: { ticket: Ticket; done: (changed: boolean) => void }) {
  const [opts, setOpts] = useState<{ configured: boolean; recommended: string | null; technicians: Option[] }>();
  const [choice, setChoice] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    apiClient.get(`/service/tickets/${ticket.id}/options`).then(r => { setOpts(r.data.data); setChoice(r.data.data.recommended ?? ''); }).catch(e => setError(errorMessage(e)));
  }, [ticket.id]);
  const picked = opts?.technicians.find(t => t.username === choice);
  async function assign() {
    setError('');
    try {
      await apiClient.post(`/service/${ticket.id}/action`, { action: 'Assign', version: ticket.version, technician: choice, mobile: picked?.mobile });
      done(true);
    } catch (e) { setError(errorMessage(e)); }
  }
  return (
    <section className="panel p-4 space-y-3">
      <h3 className="font-semibold">Assign {ticket.number}</h3>
      <section className="field-box space-y-1">
        <strong>{ticket.customer} · {ticket.priority}</strong>
        <p>{ticket.serviceAddress||ticket.site} · {ticket.contactPhone}</p>
        <p>{ticket.equipment||'General service'}</p>
        <b>{ticket.subject||ticket.category}</b><p>{ticket.description}</p>
        {ticket.preferredDate&&<p className="visit-pref">Preferred · {ticket.preferredDate.slice(0,10)} {ticket.preferredTime}</p>}
      </section>
      {opts && opts.technicians.length === 0 && <p className="text-sm">No technician covers this region. Add one under Technicians.</p>}
      <div className="space-y-1">
        {opts?.technicians.map(t => (
          <label key={t.username} className={`flex gap-2 items-center ${t.canTake ? '' : 'opacity-60'}`}>
            <input type="radio" name="tech" checked={choice === t.username} disabled={!t.canTake} onChange={() => setChoice(t.username)} />
            <span>{t.displayName} · {t.mobile}{t.username === opts.recommended ? ' · recommended' : ''}{t.skillMatch ? ' · skill match' : ''} · {t.callsThatDay} that day · {t.openCalls} open{t.canTake ? '' : ' · unavailable/full/no mobile'}</span>
          </label>))}
      </div>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      <div className="flex gap-2"><button className="btn-primary" disabled={!choice} onClick={() => void assign()}>Assign</button><button className="btn" onClick={() => done(false)}>Close</button></div>
    </section>
  );
}

function Sla({ due }: { due: string }) {
  const ms = new Date(due.endsWith('Z') ? due : due + 'Z').getTime() - Date.now();
  const h = Math.floor(Math.abs(ms) / 3_600_000), m = Math.floor((Math.abs(ms) % 3_600_000) / 60_000);
  const text = `${h ? `${h} h ` : ''}${m} min`;
  return <span className="svc-sla" data-late={ms < 0}>{ms < 0 ? `SLA breached ${text} ago` : `Assign within ${text}`}</span>;
}

function Requests({ changed }: { changed: () => void }) {
  const [rows, setRows] = useState<Resched[]>([]);
  const [deciding, setDeciding] = useState<{ r: Resched; action: 'Approve' | 'Decline' }>();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { apiClient.get('/service/reschedule-requests').then(r => setRows(r.data.data)).catch(() => setRows([])); }, []);
  useEffect(load, [load]);

  const day = (d: string) => new Date(d).toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  function open(r: Resched, action: 'Approve' | 'Decline') { setDeciding({ r, action }); setNote(''); setError(''); }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!deciding) return;
    setBusy(true); setError('');
    try {
      await apiClient.post(`/service/reschedule-requests/${deciding.r.id}/decision`, { action: deciding.action, note: note.trim() || null });
      setDeciding(undefined); load(); changed();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }
  if (rows.length === 0) return null;
  return (
    <section className="panel p-4 space-y-2">
      <h3 className="font-semibold">Customer reschedule requests ({rows.length})</h3>
      {rows.map(r => (
        <div key={r.id} className="flex flex-wrap items-center gap-3 border-t pt-2 text-sm">
          <span><b>{r.number}</b> · {r.customer} · {r.site}</span>
          <span>{day(r.currentDate)} → <b>{day(r.requestedDate)}</b></span>
          <span className="opacity-70">“{r.reason}”</span>
          <span className="ml-auto flex gap-2"><button className="btn-primary" onClick={() => open(r, 'Approve')}>Approve</button><button className="btn" onClick={() => open(r, 'Decline')}>Decline</button></span>
        </div>))}
      {deciding && (
        <Dialog title={deciding.action === 'Approve' ? 'Approve date change' : 'Decline date change'} busy={busy} onClose={() => setDeciding(undefined)}>
          <form className="dlg-grid" onSubmit={e => void submit(e)}>
            <dl className="dlg-facts">
              <dt>Visit</dt><dd>{deciding.r.number} · {deciding.r.customer}</dd>
              <dt>Location</dt><dd>{deciding.r.site}</dd>
              <dt>Now</dt><dd>{day(deciding.r.currentDate)}</dd>
              <dt>Requested</dt><dd>{day(deciding.r.requestedDate)}</dd>
              <dt>Customer's reason</dt><dd>{deciding.r.reason}</dd>
            </dl>
            <label>{deciding.action === 'Decline' ? 'Reason for declining (required)' : 'Note for the record (optional)'}
              <textarea className="ctl" rows={3} maxLength={300} value={note} onChange={e => setNote(e.target.value)} required={deciding.action === 'Decline'} /></label>
            {deciding.action === 'Approve' && <small>The visit moves only if the new date is a working day, not a holiday, and inside the contract.</small>}
            {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
            <div className="dlg-actions"><button type="button" className="btn" disabled={busy} onClick={() => setDeciding(undefined)}>Cancel</button>
              <button className={deciding.action === 'Approve' ? 'btn-primary' : 'btn-danger'} disabled={busy || (deciding.action === 'Decline' && note.trim().length < 3)}>{busy ? 'Saving…' : deciding.action === 'Approve' ? 'Approve and move visit' : 'Decline request'}</button></div>
          </form>
        </Dialog>)}
    </section>
  );
}

export default function Tickets() {
  const [queue, setQueue] = useState<'incoming' | 'unassigned' | 'all'>('all');
  const [rows, setRows] = useState<Ticket[]>([]);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [assigning, setAssigning] = useState<Ticket>();
  const [rights, setRights] = useState({ create: false });
  const load = useCallback(() => { apiClient.get('/service/tickets', { params: { queue } }).then(r => { setRows(r.data.data); setError(''); }).catch(e => setError(errorMessage(e))); }, [queue]);
  useEffect(load, [load]);
  useEffect(()=>{
    if(creating||assigning) return
    const timer=setInterval(()=>{if(!document.hidden)load()},30000)
    return ()=>clearInterval(timer)
  },[load,creating,assigning]);
  useEffect(() => { apiClient.get('/service/access').then(r => setRights({ create: !!r.data.data.create })).catch(() => undefined); }, []);
  if (creating) return <ServicePage title="New ticket" trail={['Tickets']}><NewTicket done={() => { setCreating(false); load(); }} /></ServicePage>;
  return (
    <ServicePage title="Service tickets" subtitle="Calls routed to your region, newest priority first" trail={['Tickets']}
      actions={rights.create ? <button className="btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> New ticket</button> : undefined}>
      <div className="flex gap-2" role="tablist">
        {(['incoming', 'unassigned', 'all'] as const).map(q => <button key={q} role="tab" aria-selected={queue === q} className={queue === q ? 'btn-primary' : 'btn'} onClick={() => setQueue(q)}>
          {q === 'incoming' ? 'Waiting for assignment' : q === 'unassigned' ? 'No region' : 'All open'}</button>)}
      </div>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      <Requests changed={load} />
      {assigning && <Assign ticket={assigning} done={changed => { setAssigning(undefined); if (changed) load(); }} />}
      <section className="panel p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left"><th className="p-3">Ticket</th><th>Customer</th><th>Equipment</th><th>Problem</th><th>Priority</th><th>Region</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map(t => (
            <tr key={t.id} className="border-t">
              <td className="p-3 font-medium"><a className="text-blue-700 underline" href={'/service/calls?id='+t.id}>{t.number}</a><div>{t.createdAt?.slice(0,10)}</div></td><td>{t.customer}<div className="opacity-70">{t.serviceAddress||t.site}</div></td><td>{t.equipment}</td>
              <td className="max-w-xs"><b>{t.subject|| (t.kind === 'Preventive' ? 'Scheduled maintenance' : t.category)}</b><div className="opacity-70 line-clamp-2">{t.description}</div></td>
              <td><span className={`px-2 py-0.5 rounded-full text-xs ${tone[t.priority] ?? ''}`}>{t.priority}</span></td>
              <td>{t.region ?? '—'}</td><td>{t.technician ? `${t.state} · ${t.technician}` : t.state}
                {t.travelStatus === 'OnTheWay' && <div className="opacity-70">On the way</div>}{t.travelStatus === 'Arrived' && <div className="opacity-70">Arrived</div>}
                {t.technician && t.techResponse === 'Accepted' && !t.travelStatus && <div className="opacity-70">Accepted</div>}
                {t.technician && !t.techResponse && !t.travelStatus && <div className="opacity-70">Awaiting technician</div>}
                {t.rejectedBy && !t.technician && <div className="text-red-700">Declined by {t.rejectedBy}: {t.rejectReason}</div>}
                {t.customerConfirmedAt && <div className="opacity-70">Customer confirmed</div>}
                {t.kind !== 'Preventive' && t.state === 'Planned' && t.slaDueAt && <div><Sla due={t.slaDueAt} /></div>}</td>
              <td className="pr-3">{t.state === 'Planned' && <button className="btn" onClick={() => setAssigning(t)}>Assign</button>}
                {['Assigned', 'In progress'].includes(t.state) && <a className="btn" href={`/service/inspection/${t.id}`}>Inspection</a>}</td>
            </tr>))}
            {rows.length === 0 && <tr><td colSpan={8} className="p-6 text-center opacity-70"><Inbox className="inline mr-2" size={16} />Nothing here.</td></tr>}
          </tbody>
        </table>
      </section>
    </ServicePage>
  );
}
