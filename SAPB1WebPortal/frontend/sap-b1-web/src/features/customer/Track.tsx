import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { compressImage } from '../service/kit/Attachments';
import { authed, day, download, http, say, stamp, useLive, type LiveState } from './api';
import { Chip, Notice, Rate, stateLabel, tone, VisitChoices } from './ui';
import { PaymentCard } from './Payment';
import { CustomerStandbyCard } from './CustomerStandbyCard';

type Step = { key: string; label: string; at: string | null; status: 'done' | 'current' | 'pending' | 'skipped' };
type Detail = {
  id: number; number: string; kind: string; state: string; priority: string | null; category: string | null; description: string | null; site: string; siteCode: string; visitDate: string;
  confirmedAt: string | null; requestedDate: string | null; rating: number | null; version: number; technician: { name: string; phone: string | null } | null;
  equipment: { id: number; code: string | null; item: string; serial: string; outcome: string }[]; timeline: Step[]; next: string; serverTime: string;
};

const LIVE_TEXT: Record<LiveState, string> = { live: 'Live', reconnecting: 'Reconnecting…', offline: 'You are offline' };

/** Follow one request from registration to closure. Every step comes from a recorded event; a step with no record is shown as skipped, never as done. */
export default function Track() {
  const { id } = useParams();
  const { data: d, error, state, updatedAt, refresh } = useLive<Detail>(async () => (await http.get(`/customer-portal/tickets/${id}`, authed())).data.data, 8_000, x => x.state === 'Closed');
  const [msg, setMsg] = useState('');
  const [adding, setAdding] = useState(false);
  const previous = useRef<string>();
  const [celebrate, setCelebrate] = useState(false);
  useEffect(() => {
    if (!d) return;
    const was = previous.current; previous.current = d.state;
    if (was && was !== 'Closed' && d.state === 'Closed') {
      setCelebrate(true);
      const timer = window.setTimeout(() => setCelebrate(false), 1100);
      return () => window.clearTimeout(timer);
    }
  }, [d?.state]);

  async function addPhotos(files: FileList | null) {
    if (!files?.length || !d) return;
    setAdding(true);
    try {
      const f = new FormData();
      for (const file of Array.from(files).slice(0, 10)) f.append('files', await compressImage(file));
      await http.post(`/customer-portal/tickets/${d.id}/photos`, f, authed());
      setMsg('Photographs added.');
    } catch (err) { setMsg(say(err)); } finally { setAdding(false); }
  }

  if (!d) return <div className="cx-card"><Link className="cx-link" to="/customer">← Back to my service</Link><p className="cx-empty" style={{ marginTop: 12 }}>{error || 'Loading…'}</p></div>;
  const open = d.state !== 'Closed';
  const before = ['Planned', 'Assigned'].includes(d.state);
  return (
    <>
      <Notice text={msg} onClose={() => setMsg('')} />
      <Link className="cx-link" to="/customer">← Back to my service</Link>
      {d.state === 'Closed' && <section className="cx-card cx-completed" role="status">
        <div className="cx-check">✓</div><div><h2>Service completed</h2><p>{d.number} · Your visit is closed.</p></div>
        {celebrate && <div className="cx-confetti" aria-hidden>{Array.from({length: 8}, (_, i) => <i key={i} style={{'--i': i} as React.CSSProperties}/>)}</div>}
      </section>}
      <section className="cx-card cx-track-hero">
        <div className="cx-row-top"><h2 style={{ margin: 0 }}>{d.number}{d.kind === 'Preventive' ? ' · Scheduled maintenance' : ''}</h2>
          <span className="cx-live" data-state={state}><i aria-hidden />{LIVE_TEXT[state]}{updatedAt && state === 'live' ? ` · updated ${updatedAt.toLocaleTimeString()}` : ''}</span></div>
        {state !== 'live' && <p className="cx-sub" role="status">Showing the last update{updatedAt ? ` from ${updatedAt.toLocaleTimeString()}` : ''}. {error}</p>}
        <div className="cx-acts" style={{ marginTop: 8 }}><Chip t={tone(d.state)}>{stateLabel(d.state)}</Chip>{d.priority && d.kind !== 'Preventive' && <Chip t="busy">{d.priority} priority</Chip>}</div>
        <div className="cx-next" role="status"><b>What happens next</b><span>{d.next}</span></div>
      </section>

      <CustomerStandbyCard visitId={d.id} />
      <div className="cx-track-layout">
        <section className="cx-card" aria-label="Progress"><h2>Progress</h2>
          <ol className="cx-tl">{d.timeline.map(s => <li key={s.key} data-status={s.status}>
            <span className="cx-tl-dot" aria-hidden>{s.status === 'done' ? '✓' : s.status === 'skipped' ? '–' : ''}</span>
            <div><b>{s.label}</b>
              <div className="cx-sub">{s.status === 'done' ? stamp(s.at) : s.status === 'current' ? 'In progress' : s.status === 'skipped' ? 'Not reported' : 'Pending'}</div></div></li>)}</ol>
          <p className="cx-sub">Steps are shown only when the technician or the service team has recorded them.</p></section>

        <div style={{ display: 'grid', gap: 18, alignContent: 'start' }}>
          <section className="cx-card"><h2>Visit</h2>
            <dl className="cx-dl one">
              <div><dt>Scheduled date</dt><dd>{day(d.visitDate)}</dd></div>
              <div><dt>Location</dt><dd>{d.site}</dd></div>
              {d.description && <div><dt>Problem</dt><dd>{d.category ? `${d.category}: ` : ''}{d.description}</dd></div>}
              <div><dt>Technician</dt><dd>{d.technician ? d.technician.name : 'Not assigned yet'}</dd></div>
              {d.technician?.phone && <div><dt>Technician contact</dt><dd><a className="cx-link" href={`tel:${d.technician.phone}`}>{d.technician.phone}</a></dd></div>}
            </dl>
            {before && <VisitChoices v={d} done={() => void refresh()} say={setMsg} />}</section>
          <section className="cx-card"><h2>Machines <span className="cx-count">{d.equipment.length}</span></h2>
            <div className="cx-list">{d.equipment.map(m => <Link key={m.id} to={`/customer/equipment/${m.id}`} className="cx-row"><div className="cx-row-top"><b>{m.item}</b><Chip t={m.outcome === 'Serviced' ? 'ok' : 'wait'}>{m.outcome}</Chip></div>
              <div className="cx-sub">{m.code ? `${m.code} · ` : ''}{m.serial}</div></Link>)}</div></section>
        </div>
      </div>

      <PaymentCard id={d.id} number={d.number} />

      <section className="cx-card"><h2>Actions</h2>
        <div className="cx-acts" style={{ marginTop: 0 }}>
          {open && d.kind !== 'Preventive' && <label className="cx-btn ghost small" style={{ cursor: 'pointer' }}>{adding ? 'Uploading…' : 'Add photographs'}
            <input type="file" accept="image/*" multiple hidden disabled={adding} onChange={e => { void addPhotos(e.target.files); e.target.value = ''; }} /></label>}
          {!open && <button className="cx-btn ghost small" onClick={() => void download(`/customer-portal/tickets/${d.id}/report.pdf`, `service-report-${d.number}.pdf`).catch(err => setMsg(say(err)))}>Download service report</button>}
          {d.rating != null && <Chip t="ok">Your rating: {d.rating} / 5</Chip>}
        </div>
        {!open && d.rating == null && <Rate id={d.id} done={() => void refresh()} say={setMsg} />}</section>
    </>
  );
}

