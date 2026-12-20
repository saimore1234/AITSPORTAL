import { Link, useParams } from 'react-router-dom';
import { authed, day, http, useLive } from './api';
import { Chip } from './ui';

type Detail = {
  id: number; code: string | null; item: string; serial: string; site: string | null; status: string; warrantyEnd: string | null; installDate: string | null; lastServiceAt: string | null;
  cover: { id: number; amcNumber: string; contractType: string; status: string; startDate: string; endDate: string; coverage: string; frequency: string | null; includedSpares: string | null; excludedSpares: string | null } | null;
  nextVisit: { id: number; number: string; visitDate: string; kind: string } | null;
  history: { id: number; number: string; kind: string; visitDate: string; closedAt: string | null; outcome: string; category: string | null; rating: number | null }[];
};

export default function EquipmentPage() {
  const { id } = useParams();
  const { data: e, error } = useLive<Detail>(async () => (await http.get(`/customer-portal/equipment/${id}`, authed())).data.data, 60_000);
  if (!e) return <div className="cx-card"><Link className="cx-link" to="/customer">← Back to my service</Link><p className="cx-empty" style={{ marginTop: 12 }}>{error || 'Loading…'}</p></div>;
  const warranty = e.warrantyEnd && new Date(e.warrantyEnd) >= new Date();
  return (
    <>
      <Link className="cx-link" to="/customer">← Back to my service</Link>
      <section className="cx-card">
        <div className="cx-row-top"><h2 style={{ margin: 0 }}>{e.item}</h2><Chip t={e.status === 'Active' ? 'ok' : 'wait'}>{e.status}</Chip></div>
        <dl className="cx-dl" style={{ marginTop: 12 }}>
          <div><dt>Serial number</dt><dd>{e.serial}</dd></div>
          {e.code && <div><dt>Equipment code</dt><dd>{e.code}</dd></div>}
          <div><dt>Location</dt><dd>{e.site ?? '—'}</dd></div>
          <div><dt>Installed</dt><dd>{day(e.installDate)}</dd></div>
          <div><dt>Last serviced</dt><dd>{day(e.lastServiceAt)}</dd></div>
          <div><dt>Warranty</dt><dd>{e.warrantyEnd ? `${warranty ? 'Until' : 'Ended'} ${day(e.warrantyEnd)}` : '—'}</dd></div>
        </dl>
        {e.nextVisit && <p style={{ margin: '12px 0 0' }}>Next visit: <Link className="cx-link" to={`/customer/track/${e.nextVisit.id}`}>{day(e.nextVisit.visitDate)} · {e.nextVisit.number}</Link></p>}
      </section>

      <section className="cx-card"><h2>Coverage</h2>
        {!e.cover ? <p className="cx-empty">This machine is not covered by an active AMC{warranty ? ', but it is under warranty' : ''}.</p> : <>
          <div className="cx-row-top"><b><Link className="cx-link" to={`/customer/contract/${e.cover.id}`}>{e.cover.amcNumber}</Link></b><Chip t={e.cover.status === 'Active' ? 'ok' : 'wait'}>{e.cover.status}</Chip></div>
          <div className="cx-sub">{e.cover.coverage} · {e.cover.frequency ? `${e.cover.frequency} visits · ` : ''}{day(e.cover.startDate)} to {day(e.cover.endDate)}</div>
          <div className="cx-spares"><div><span className="cx-yes">Included</span> {e.cover.includedSpares || 'None listed'}</div><div><span className="cx-no">Excluded</span> {e.cover.excludedSpares || 'None listed'}</div></div></>}</section>

      <section className="cx-card"><h2>Maintenance history <span className="cx-count">{e.history.length}</span></h2>
        {e.history.length === 0 && <p className="cx-empty">No completed visits yet.</p>}
        <div className="cx-list">{e.history.map(h => <Link key={h.id} to={`/customer/track/${h.id}`} className="cx-row"><div className="cx-row-top"><b>{day(h.closedAt ?? h.visitDate)} · {h.kind === 'Preventive' ? 'Preventive maintenance' : h.category ?? 'Service call'}</b>
          <Chip t={h.outcome === 'Serviced' ? 'ok' : 'wait'}>{h.outcome}</Chip></div><div className="cx-sub">{h.number}{h.rating != null ? ` · rated ${h.rating} / 5` : ''}</div></Link>)}</div></section>
    </>
  );
}
