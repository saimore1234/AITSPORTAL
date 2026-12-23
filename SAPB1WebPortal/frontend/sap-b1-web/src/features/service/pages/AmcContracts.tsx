import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FilePlus2, RefreshCw } from 'lucide-react';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { errorMessage } from './Items';
import { openReport } from './report';
import './field.css';

type Row = {
  id: number; amcNumber: string; customer: string; site: string; region: string | null; contractType: string; status: string; startDate: string; endDate: string;
  frequency: string; total: number; paymentStatus: string; equipmentCount: number; daysLeft: number;
};
type Customer = { id: number; name: string; active: boolean };
type Site = { customerId: number; code: string; site: string; city: string | null };
type Asset = { id: number; customer: string; code: string; item: string; serial: string; active: boolean; status?: string };
type Line = { assetId: number; coverage: string; frequency: string | null; includedSpares: string; excludedSpares: string };
type Detail = {
  contract: {
    id: number; amcNumber: string; customerId: number; customerName: string; siteCode: string; siteName: string; regionName: string | null; contractType: string; status: string;
    startDate: string; endDate: string; frequency: string; includedVisits: number | null; firstVisitDate: string | null; amount: number; taxPercent: number; taxAmount: number; total: number;
    paymentTerms: string | null; paymentStatus: string; slaResponseHours: number | null; terms: string | null; decisionNote: string | null; approvedBy: string | null; scheduleGeneratedAt: string | null;
    renewalReminderAt: string | null; version: number; createdBy: string;
  };
  equipment: { assetId: number; equipmentCode: string | null; item: string; serial: string; coverage: string; frequency: string | null; includedSpares: string | null; excludedSpares: string | null }[];
  visits: { id: number; number: string; visitDate: string; state: string; technician: string | null; version: number; overdue: number; serials: string | null }[];
  history: { action: string; changedBy: string; changedAt: string; detail: string | null }[];
};
const TYPES: [string, string][] = [['Comprehensive', 'Comprehensive'], ['NonComprehensive', 'Non-comprehensive'], ['LabourOnly', 'Labour only'], ['Paid', 'Paid service']];
const FREQ: [string, string][] = [['Monthly', 'Monthly'], ['Quarterly', 'Quarterly'], ['HalfYearly', 'Half-yearly'], ['Yearly', 'Yearly']];
const label = (list: [string, string][], v: string) => list.find(x => x[0] === v)?.[1] ?? v;
const date = (s: string | null) => (s ? s.slice(0, 10) : '—');
const money = (n: number) => 'Rs. ' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const badge: Record<string, string> = {
  Active: 'bg-emerald-100 text-emerald-800', Approved: 'bg-blue-100 text-blue-800', PendingApproval: 'bg-amber-100 text-amber-800', Draft: 'bg-slate-100 text-slate-700',
  Suspended: 'bg-orange-100 text-orange-800', Expired: 'bg-red-100 text-red-800', Renewed: 'bg-violet-100 text-violet-800', Cancelled: 'bg-slate-200 text-slate-600',
};
const Status = ({ s }: { s: string }) => <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${badge[s] ?? ''}`}>{s === 'PendingApproval' ? 'Pending approval' : s}</span>;

function List() {
  const [rows, setRows] = useState<Row[]>();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => { apiClient.get('/service/amc').then(r => setRows(r.data.data)).catch(e => setError(errorMessage(e))); }, []);
  useEffect(load, [load]);
  const shown = (rows ?? []).filter(r => (!status || r.status === status) && [r.amcNumber, r.customer, r.site].join(' ').toLowerCase().includes(q.toLowerCase()));
  return (
    <ServicePage title="AMC Contracts" subtitle="Annual maintenance contracts, approvals and preventive schedules"
      actions={<div className="flex gap-2"><button className="btn-secondary" aria-label="Refresh" onClick={load}><RefreshCw size={15} /></button><Link className="btn-primary" to="/service/amc/new"><FilePlus2 size={15} /> New contract</Link></div>}>
      <section className="panel p-3 flex flex-wrap gap-2">
        <select aria-label="Status" className="ctl" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All statuses</option>{['Draft', 'PendingApproval', 'Approved', 'Active', 'Suspended', 'Expired', 'Renewed', 'Cancelled'].map(s => <option key={s}>{s}</option>)}</select>
        <input aria-label="Search contracts" className="ctl flex-1 !min-w-40" placeholder="Contract number, customer or location" value={q} onChange={e => setQ(e.target.value)} />
      </section>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      {!rows && !error && <div role="status" className="skeleton h-32" />}
      {rows && (
        <section className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left"><th className="p-2">Contract</th><th>Customer · location</th><th>Type</th><th>Period</th><th className="text-right">Machines</th><th className="text-right">Total</th><th>Status</th></tr></thead>
            <tbody>{shown.map(r => (
              <tr key={r.id} className="border-t border-border">
                <td className="p-2"><Link className="underline font-semibold" to={`/service/amc/${r.id}`}>{r.amcNumber}</Link></td>
                <td>{r.customer}<small className="block opacity-70">{r.site}{r.region ? ` · ${r.region}` : ''}</small></td>
                <td>{label(TYPES, r.contractType)}<small className="block opacity-70">{label(FREQ, r.frequency)}</small></td>
                <td>{date(r.startDate)} → {date(r.endDate)}{['Active', 'Approved'].includes(r.status) && r.daysLeft <= 60 && r.daysLeft >= 0 && <small className="block text-amber-700">Ends in {r.daysLeft} days</small>}</td>
                <td className="text-right">{r.equipmentCount}</td><td className="text-right">{money(r.total)}</td><td><Status s={r.status} /></td>
              </tr>))}
              {shown.length === 0 && <tr><td colSpan={7} className="p-5 opacity-70">No contracts match. Create one with “New contract”.</td></tr>}
            </tbody>
          </table>
        </section>)}
    </ServicePage>
  );
}

const blank = { customerId: 0, siteCode: '', contractType: 'Comprehensive', startDate: '', endDate: '', frequency: 'Quarterly', includedVisits: '', firstVisitDate: '', amount: '0', taxPercent: '18', paymentTerms: '', paymentStatus: 'Unpaid', slaResponseHours: '', terms: '' };

function Form({ existing }: { existing?: Detail }) {
  const navigate = useNavigate();
  const [dash, setDash] = useState<{ customers: Customer[]; sites: Site[]; assets: Asset[] }>();
  const c = existing?.contract;
  const [f, setF] = useState(c ? {
    customerId: c.customerId, siteCode: c.siteCode, contractType: c.contractType, startDate: date(c.startDate), endDate: date(c.endDate), frequency: c.frequency, includedVisits: String(c.includedVisits ?? ''),
    firstVisitDate: c.firstVisitDate ? date(c.firstVisitDate) : '', amount: String(c.amount), taxPercent: String(c.taxPercent), paymentTerms: c.paymentTerms ?? '', paymentStatus: c.paymentStatus,
    slaResponseHours: String(c.slaResponseHours ?? ''), terms: c.terms ?? '',
  } : blank);
  const [lines, setLines] = useState<Line[]>(existing?.equipment.map(e => ({ assetId: e.assetId, coverage: e.coverage, frequency: e.frequency, includedSpares: e.includedSpares ?? '', excludedSpares: e.excludedSpares ?? '' })) ?? []);
  const [customerText, setCustomerText] = useState(c?.customerName ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { apiClient.get('/service').then(r => setDash(r.data.data)).catch(e => setError(errorMessage(e))); }, []);
  const customer = dash?.customers.find(x => x.id === f.customerId);
  const sites = useMemo(() => (dash?.sites ?? []).filter(s => s.customerId === f.customerId), [dash, f.customerId]);
  const machines = useMemo(() => (dash?.assets ?? []).filter(a => a.customer === customer?.name && a.code === f.siteCode && a.active && (a.status ?? 'Active') === 'Active'), [dash, customer, f.siteCode]);
  const set = (k: keyof typeof blank, v: string | number) => setF(p => ({ ...p, [k]: v }));
  const tax = (Number(f.amount) || 0) * (Number(f.taxPercent) || 0) / 100;

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const r = await apiClient.post('/service/amc', {
        id: c?.id ?? 0, version: c?.version ?? 0, customerId: f.customerId, siteCode: f.siteCode, contractType: f.contractType, startDate: f.startDate, endDate: f.endDate, frequency: f.frequency,
        includedVisits: f.includedVisits ? Number(f.includedVisits) : null, firstVisitDate: f.firstVisitDate || null, amount: Number(f.amount) || 0, taxPercent: Number(f.taxPercent) || 0,
        paymentTerms: f.paymentTerms || null, paymentStatus: f.paymentStatus, slaResponseHours: f.slaResponseHours ? Number(f.slaResponseHours) : null, terms: f.terms || null,
        equipment: lines.map(l => ({ ...l, frequency: l.frequency || null, includedSpares: l.includedSpares || null, excludedSpares: l.excludedSpares || null })),
      });
      navigate(`/service/amc/${r.data.data.id}`);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }
  const toggle = (a: Asset, on: boolean) => setLines(on ? [...lines, { assetId: a.id, coverage: f.contractType, frequency: null, includedSpares: '', excludedSpares: '' }] : lines.filter(l => l.assetId !== a.id));
  const patch = (id: number, p: Partial<Line>) => setLines(lines.map(l => (l.assetId === id ? { ...l, ...p } : l)));
  return (
    <ServicePage title={c ? `Edit ${c.amcNumber}` : 'New AMC contract'} trail={['AMC Contracts']}>
      <form className="space-y-4" onSubmit={e => void save(e)}>
        <section className="panel p-5 space-y-4">
          <h2 className="font-semibold">Customer and location</h2>
          <div className="field-grid">
            <label>Customer
              <input className="ctl" list="amc-customers" required value={customerText} placeholder="Type to search" disabled={!!c}
                onChange={e => { setCustomerText(e.target.value); const m = dash?.customers.find(x => x.name === e.target.value); setF(p => ({ ...p, customerId: m?.id ?? 0, siteCode: '' })); setLines([]); }} />
              <datalist id="amc-customers">{(dash?.customers ?? []).filter(x => x.active).map(x => <option key={x.id} value={x.name} />)}</datalist></label>
            <label>Location<select className="ctl" required value={f.siteCode} disabled={!!c} onChange={e => { set('siteCode', e.target.value); setLines([]); }}>
              <option value="">Select…</option>{sites.map(s => <option key={s.code} value={s.code}>{s.site}{s.city ? ` · ${s.city}` : ''}</option>)}</select></label>
          </div>
        </section>
        <section className="panel p-5 space-y-4">
          <h2 className="font-semibold">Contract terms</h2>
          <div className="field-grid">
            <label>Type<select className="ctl" value={f.contractType} onChange={e => set('contractType', e.target.value)}>{TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
            <label>Visit frequency<select className="ctl" value={f.frequency} onChange={e => set('frequency', e.target.value)}>{FREQ.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
            <label>Start date<input className="ctl" type="date" required value={f.startDate} onChange={e => set('startDate', e.target.value)} /></label>
            <label>End date<input className="ctl" type="date" required value={f.endDate} onChange={e => set('endDate', e.target.value)} /></label>
            <label>First visit (optional)<input className="ctl" type="date" value={f.firstVisitDate} onChange={e => set('firstVisitDate', e.target.value)} /></label>
            <label>Visits included per machine (optional)<input className="ctl" type="number" min={1} max={520} value={f.includedVisits} onChange={e => set('includedVisits', e.target.value)} /></label>
            <label>Response time (hours)<input className="ctl" type="number" min={1} max={720} value={f.slaResponseHours} onChange={e => set('slaResponseHours', e.target.value)} /></label>
          </div>
          <div className="field-grid">
            <label>Contract value<input className="ctl" type="number" min={0} step="0.01" value={f.amount} onChange={e => set('amount', e.target.value)} /></label>
            <label>Tax %<input className="ctl" type="number" min={0} max={40} step="0.01" value={f.taxPercent} onChange={e => set('taxPercent', e.target.value)} /></label>
            <label>Total<input className="ctl" readOnly value={money((Number(f.amount) || 0) + tax)} /></label>
            <label>Payment status<select className="ctl" value={f.paymentStatus} onChange={e => set('paymentStatus', e.target.value)}>{['Unpaid', 'Partial', 'Paid'].map(s => <option key={s}>{s}</option>)}</select></label>
          </div>
          <label>Payment terms<input className="ctl" maxLength={200} value={f.paymentTerms} onChange={e => set('paymentTerms', e.target.value)} /></label>
          <label>Terms and conditions<textarea className="ctl" rows={3} maxLength={1000} value={f.terms} onChange={e => set('terms', e.target.value)} /></label>
        </section>
        <section className="panel p-5 space-y-3">
          <h2 className="font-semibold">Installed equipment covered</h2>
          {f.siteCode && machines.length === 0 && <p className="text-sm opacity-70">This location has no active equipment. Register it under Equipment first.</p>}
          {!f.siteCode && <p className="text-sm opacity-70">Choose a customer and location to list their equipment.</p>}
          {machines.map(a => {
            const l = lines.find(x => x.assetId === a.id);
            return (
              <div key={a.id} className="border border-border rounded-lg p-3 space-y-2">
                <label className="flex gap-2 items-center font-medium"><input type="checkbox" checked={!!l} onChange={e => toggle(a, e.target.checked)} />{a.item} · {a.serial}</label>
                {l && (
                  <div className="field-grid">
                    <label>Coverage<select className="ctl" value={l.coverage} onChange={e => patch(a.id, { coverage: e.target.value })}>{TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
                    <label>Frequency<select className="ctl" value={l.frequency ?? ''} onChange={e => patch(a.id, { frequency: e.target.value || null })}><option value="">Contract default</option>{FREQ.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
                    <label>Spares included<input className="ctl" maxLength={400} value={l.includedSpares} onChange={e => patch(a.id, { includedSpares: e.target.value })} /></label>
                    <label>Spares excluded<input className="ctl" maxLength={400} value={l.excludedSpares} onChange={e => patch(a.id, { excludedSpares: e.target.value })} /></label>
                  </div>)}
              </div>);
          })}
        </section>
        {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
        <div className="flex gap-2"><button className="btn-primary" disabled={busy || !f.customerId || !f.siteCode || lines.length === 0}>{busy ? 'Saving…' : 'Save draft'}</button>
          <button type="button" className="btn" onClick={() => navigate(c ? `/service/amc/${c.id}` : '/service/amc')}>Cancel</button></div>
      </form>
    </ServicePage>
  );
}

function View({ id }: { id: number }) {
  const [d, setD] = useState<Detail>();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<{ visits: number; machineServices: number; days: { date: string; serials: string[] }[] }>();
  const [rescheduling, setRescheduling] = useState<number>();
  const [newDate, setNewDate] = useState('');
  const [why, setWhy] = useState('');
  const load = useCallback(() => { apiClient.get(`/service/amc/${id}`).then(r => setD(r.data.data)).catch(e => setError(errorMessage(e))); }, [id]);
  useEffect(load, [load]);
  const navigate = useNavigate();
  async function act(action: string, n?: string) {
    if (!d) return; setError('');
    try {
      const r = await apiClient.post(`/service/amc/${id}/action`, { version: d.contract.version, action, note: n ?? (note || null) });
      setNote('');
      if (action === 'Renew') navigate(`/service/amc/${r.data.data.id}`); else load();
    } catch (e) { setError(errorMessage(e)); }
  }
  if (!d) return <ServicePage title="AMC contract" trail={['AMC Contracts']}>{error ? <p role="alert" className="text-red-700">{error}</p> : <div role="status" className="skeleton h-32" />}</ServicePage>;
  if (editing) return <Form existing={d} />;
  const c = d.contract;
  const s = c.status;
  return (
    <ServicePage title={c.amcNumber} subtitle={`${c.customerName} · ${c.siteName}`} trail={['AMC Contracts']} actions={<div className="flex gap-2 items-center"><button className="btn-secondary" onClick={() => void openReport(`/service/amc/${id}/agreement.pdf`)}>Agreement PDF</button><Status s={s} /></div>}>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}
      <section className="panel p-5 grid md:grid-cols-3 gap-3 text-sm">
        <div><small>Type</small><div>{label(TYPES, c.contractType)} · {label(FREQ, c.frequency)}</div></div>
        <div><small>Period</small><div>{date(c.startDate)} → {date(c.endDate)}</div></div>
        <div><small>Region</small><div>{c.regionName ?? 'Not routed'}</div></div>
        <div><small>Value</small><div>{money(c.amount)} + tax {money(c.taxAmount)} = <b>{money(c.total)}</b></div></div>
        <div><small>Payment</small><div>{c.paymentStatus}{c.paymentTerms ? ` · ${c.paymentTerms}` : ''}</div></div>
        <div><small>Response time</small><div>{c.slaResponseHours ? `${c.slaResponseHours} h` : '—'}</div></div>
        {c.decisionNote && <div className="md:col-span-3"><small>Last decision note</small><div>{c.decisionNote}</div></div>}
        {c.terms && <div className="md:col-span-3"><small>Terms</small><div>{c.terms}</div></div>}
      </section>
      <section className="panel p-5 space-y-3">
        <h2 className="font-semibold">Actions</h2>
        <input className="ctl" aria-label="Note" placeholder="Note (required to reject, cancel or suspend)" maxLength={300} value={note} onChange={e => setNote(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          {s === 'Draft' && <><button className="btn" onClick={() => setEditing(true)}>Edit</button><button className="btn-primary" onClick={() => void act('Submit')}>Submit for approval</button></>}
          {s === 'PendingApproval' && <><button className="btn-primary" onClick={() => void act('Approve')}>Approve &amp; schedule calls</button><button className="btn" onClick={() => void act('Reject')}>Reject</button></>}
          {['PendingApproval','Approved'].includes(s) && !c.scheduleGeneratedAt && <>
            <button className="btn" onClick={async () => { try { setPreview((await apiClient.get(`/service/amc/${id}/schedule-preview`)).data.data); } catch (e) { setError(errorMessage(e)); } }}>Preview schedule</button>
            {s === "Approved" && <button className="btn-primary" onClick={async () => { try { await apiClient.post(`/service/amc/${id}/generate-schedule`); setPreview(undefined); load(); } catch (e) { setError(errorMessage(e)); } }}>Generate maintenance schedule</button>}</>}
          {['Active', 'Approved'].includes(s) && <button className="btn" onClick={() => void act('Suspend')}>Suspend</button>}
          {s === 'Suspended' && <button className="btn" onClick={() => void act('Resume')}>Resume</button>}
          {['Active', 'Approved', 'Expired', 'Suspended'].includes(s) && <button className="btn" onClick={() => void act('Renew')}>Renew</button>}
          {['Active', 'Approved'].includes(s) && <button className="btn" title="Queues a WhatsApp reminder for a consenting customer; the message is only sent when WhatsApp messaging is switched on" onClick={() => void act('Remind')}>Send renewal reminder</button>}
          {['Draft', 'PendingApproval', 'Approved', 'Active', 'Suspended'].includes(s) && <button className="btn" onClick={() => void act('Cancel')}>Cancel contract</button>}
        </div>
        {c.renewalReminderAt && <small>Renewal reminder queued {date(c.renewalReminderAt)}</small>}
      </section>
      {preview && (
        <section className="panel p-5 space-y-2">
          <h2 className="font-semibold">Schedule preview — {preview.visits} visits, {preview.machineServices} machine services</h2>
          <p className="text-sm opacity-70">Machines at the same location on the same day share one visit. Nothing is saved until you generate.</p>
          <div className="flex flex-wrap gap-2 text-sm">{preview.days.map(x => <span key={x.date} className="border border-border rounded px-2 py-1">{date(x.date)} · {x.serials.join(', ')}</span>)}</div>
        </section>)}
      <section className="panel p-5 space-y-2">
        <h2 className="font-semibold">Equipment covered ({d.equipment.length})</h2>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left"><th>Machine</th><th>Coverage</th><th>Frequency</th><th>Spares included</th><th>Spares excluded</th></tr></thead>
          <tbody>{d.equipment.map(e => <tr key={e.assetId} className="border-t border-border"><td className="py-1">{e.item} · {e.serial}</td><td>{label(TYPES, e.coverage)}</td><td>{e.frequency ? label(FREQ, e.frequency) : 'Default'}</td><td>{e.includedSpares ?? '—'}</td><td>{e.excludedSpares ?? '—'}</td></tr>)}</tbody></table></div>
      </section>
      <section className="panel p-5 space-y-2">
        <h2 className="font-semibold">Scheduled visits ({d.visits.length})</h2>
        {d.visits.length === 0 && <p className="text-sm opacity-70">No visits yet. Approval schedules preventive calls automatically. Customer messages require consent and enabled delivery.</p>}
        {d.visits.map(v => (
          <div key={v.id} className="border-t border-border py-2 flex flex-wrap items-center gap-3 text-sm">
            <b>{date(v.visitDate)}</b><Link className="underline" to={`/service/calls?id=${v.id}`}>{v.number}</Link>
            <span>{v.serials}</span><span className={v.overdue ? 'text-red-700 font-semibold' : ''}>{v.overdue ? 'Overdue · ' : ''}{v.state}{v.technician ? ` · ${v.technician}` : ''}</span>
            {v.state === 'Closed' && <button className="btn-secondary" onClick={() => void openReport(`/service/${v.id}/report.pdf`)}>Report PDF</button>}
            {['Planned', 'Assigned'].includes(v.state) && <button className="btn-secondary" onClick={() => { setRescheduling(v.id); setNewDate(''); setWhy(''); }}>Reschedule</button>}
            {rescheduling === v.id && (
              <span className="flex flex-wrap gap-2 w-full">
                <input className="ctl" type="date" aria-label="New date" value={newDate} onChange={e => setNewDate(e.target.value)} />
                <input className="ctl flex-1" aria-label="Reason" placeholder="Reason" maxLength={300} value={why} onChange={e => setWhy(e.target.value)} />
                <button className="btn-primary" disabled={!newDate || !why} onClick={async () => { try { await apiClient.post(`/service/${v.id}/reschedule`, { version: v.version, date: newDate, reason: why }); setRescheduling(undefined); load(); } catch (e) { setError(errorMessage(e)); } }}>Move</button>
                <button className="btn" onClick={() => setRescheduling(undefined)}>Cancel</button>
              </span>)}
          </div>))}
      </section>
      <section className="panel p-5 space-y-1">
        <h2 className="font-semibold">History</h2>
        {d.history.map((h, i) => <div key={i} className="text-sm border-t border-border py-1">{h.changedAt.slice(0, 16).replace('T', ' ')} · {h.changedBy} · <b>{h.action}</b>{h.detail ? ` — ${h.detail}` : ''}</div>)}
      </section>
    </ServicePage>
  );
}

export default function AmcContracts() {
  const { id } = useParams();
  if (id === 'new') return <Form />;
  if (id) return <View id={Number(id)} />;
  return <List />;
}
