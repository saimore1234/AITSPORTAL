import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { authed, day, download, http, say, useLive } from './api';
import { Chip, Notice } from './ui';
import { motion, useReducedMotion } from 'framer-motion';

type Detail = {
  id: number; amcNumber: string; contractType: string; status: string; startDate: string; endDate: string; daysLeft: number; frequency: string; includedVisits: number | null; responseHours: number | null; site: string | null;
  renewal: string; renewalReminderAt: string | null; visitsDone: number;
  machines: { id: number; code: string | null; item: string; serial: string; coverage: string; frequency: string | null; includedSpares: string | null; excludedSpares: string | null; lastServiceAt: string | null }[];
  upcoming: { id: number; number: string; visitDate: string; state: string; confirmedAt: string | null }[];
};
const TYPE: Record<string, string> = { Comprehensive: 'Comprehensive', NonComprehensive: 'Non-comprehensive', LabourOnly: 'Labour only', Paid: 'Paid visits' };

export default function ContractPage() {
  const { id } = useParams();
  const { data: c, error } = useLive<Detail>(async () => (await http.get(`/customer-portal/contracts/${id}`, authed())).data.data, 60_000);
  const [msg, setMsg] = useState('');
  const reduced = useReducedMotion();
  if (!c) return <div className="cx-card"><Link className="cx-link" to="/customer">← Back to my service</Link><p className="cx-empty" style={{ marginTop: 12 }}>{error || 'Loading…'}</p></div>;
  const left = c.status === 'Active' || c.status === 'Approved' ? c.daysLeft : null;
  return (
    <>
      <Notice text={msg} onClose={() => setMsg('')} />
      <Link className="cx-link" to="/customer">← Back to my service</Link>
      <section className="cx-card">
        {Number.isFinite(Date.parse(c.startDate)) && Number.isFinite(Date.parse(c.endDate)) && Date.parse(c.endDate) > Date.parse(c.startDate) &&
          <div className="cx-coverage-ring">
            <svg viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r="42" fill="none" stroke="var(--line)" strokeWidth="8"/>
              <motion.circle cx="50" cy="50" r="42" fill="none" stroke={c.status === 'Active' && c.daysLeft > 30 ? 'var(--navy-3)' : 'var(--warn)'} strokeWidth="8" strokeLinecap="round"
                pathLength={1} initial={{ pathLength: reduced ? 1 : 0 }} animate={{ pathLength: Math.max(0, Math.min(1, (Date.parse(c.endDate) - Date.now()) / (Date.parse(c.endDate) - Date.parse(c.startDate)))) }} transition={{ duration: reduced ? 0 : 1.1 }} />
            </svg><div><b>Coverage validity</b><p>{c.daysLeft >= 0 ? c.daysLeft + ' days remaining' : 'Coverage expired'}</p></div>
          </div>}
        <div className="cx-row-top"><h2 style={{ margin: 0 }}>{c.amcNumber}</h2><Chip t={c.status === 'Active' ? 'ok' : 'wait'}>{c.status}</Chip></div>
        <div className="cx-tiles" style={{ marginTop: 14 }}>
          <div className="cx-tile"><b>{left == null ? '—' : Math.max(left, 0)}</b><span>Days of cover left</span></div>
          <div className="cx-tile"><b>{c.visitsDone}</b><span>Visits completed</span></div>
          <div className="cx-tile"><b>{c.upcoming.length}</b><span>Upcoming visits</span></div>
          <div className="cx-tile"><b>{c.machines.length}</b><span>Covered machines</span></div>
        </div>
        <dl className="cx-dl" style={{ marginTop: 14 }}>
          <div><dt>Type</dt><dd>{TYPE[c.contractType] ?? c.contractType}</dd></div>
          <div><dt>Coverage</dt><dd>{day(c.startDate)} to {day(c.endDate)}</dd></div>
          <div><dt>Preventive visits</dt><dd>{c.frequency}{c.includedVisits ? ` · ${c.includedVisits} per machine` : ''}</dd></div>
          <div><dt>Location</dt><dd>{c.site ?? '—'}</dd></div>
          {c.responseHours && <div><dt>Response time</dt><dd>Within {c.responseHours} hours</dd></div>}
          <div><dt>Renewal</dt><dd>{c.renewal}</dd></div>
        </dl>
        <div className="cx-acts"><button className="cx-btn small" onClick={() => void download(`/customer-portal/contracts/${c.id}/agreement.pdf`, `amc-agreement-${c.amcNumber}.pdf`).catch(err => setMsg(say(err)))}>Download agreement (PDF)</button></div>
      </section>

      <section className="cx-card"><h2>Covered machines and spares <span className="cx-count">{c.machines.length}</span></h2>
        <div className="cx-list">{c.machines.map(m => <Link key={m.id} to={`/customer/equipment/${m.id}`} className="cx-row">
          <div className="cx-row-top"><b>{m.item} · {m.serial}</b><Chip t="busy">{TYPE[m.coverage] ?? m.coverage}</Chip></div>
          <div className="cx-sub">{m.code ? `${m.code} · ` : ''}{m.frequency ? `${m.frequency} visits · ` : ''}Last service {day(m.lastServiceAt)}</div>
          <div className="cx-spares"><div><span className="cx-yes">Included</span> {m.includedSpares || 'None listed'}</div><div><span className="cx-no">Excluded</span> {m.excludedSpares || 'None listed'}</div></div></Link>)}</div></section>

      <section className="cx-card"><h2>Upcoming preventive visits <span className="cx-count">{c.upcoming.length}</span></h2>
        {c.upcoming.length === 0 && <p className="cx-empty">No upcoming visits are scheduled for this contract.</p>}
        <div className="cx-list">{c.upcoming.map(v => <Link key={v.id} to={`/customer/track/${v.id}`} className="cx-row"><div className="cx-row-top"><b>{day(v.visitDate)}</b>
          <Chip t={v.confirmedAt ? 'ok' : 'wait'}>{v.confirmedAt ? 'Confirmed' : 'Awaiting your confirmation'}</Chip></div><div className="cx-sub">{v.number}</div></Link>)}</div></section>
    </>
  );
}
