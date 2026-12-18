import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../../api/client';

type Overview = {
  activeContracts: number; expiringContracts: number; pendingApprovals: number; upcomingVisits: number; overdueVisits: number; laterVisits: number;
  openTickets: number; unassignedTickets: number; inProgress: number; awaitingOtp: number; closed: number;
  satisfaction: { responses: number; average: number | null };
  regions: { region: string; openCalls: number; closedCalls: number; overdueCalls: number; rating: number | null }[];
};

/** Service Control Tower numbers, counted by the API from the records this user is allowed to see. */
export function TowerKpis() {
  const [o, setO] = useState<Overview>();
  const [error, setError] = useState(false);
  useEffect(() => { apiClient.get('/service/overview').then(r => setO(r.data.data)).catch(() => setError(true)); }, []);
  if (error) return null;
  if (!o) return <div role="status" aria-label="Loading overview" className="skeleton h-24" />;
  const cards: [string, number | string, string?, string?][] = [
    ['Active AMC', o.activeContracts, undefined, '/service/amc'],
    ['Expiring in 60 days', o.expiringContracts, o.expiringContracts ? 'text-amber-700' : undefined, '/service/amc'],
    ['Awaiting approval', o.pendingApprovals, undefined, '/service/amc'],
    ['Visits next 30 days', o.upcomingVisits, undefined, '/service/calendar'],
    ['Overdue visits', o.overdueVisits, o.overdueVisits ? 'text-red-600' : undefined, '/service/calendar'],
    ['Open tickets', o.openTickets, undefined, '/service/requests'],
    ['Unassigned tickets', o.unassignedTickets, o.unassignedTickets ? 'text-red-600' : undefined, '/service/requests'],
    ['Work in progress', o.inProgress],
    ['Awaiting customer OTP', o.awaitingOtp],
    ['Closed', o.closed],
    ['Customer rating', o.satisfaction.average == null ? '—' : `${o.satisfaction.average.toFixed(1)} / 5 (${o.satisfaction.responses})`],
  ];
  return (
    <section aria-label="Service overview" className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
        {cards.map(([t, v, tone, to]) => {
          const body = <><span className="text-xs font-semibold">{t}</span><div className={`text-2xl font-semibold ${tone ?? ''}`}>{v}</div></>;
          return to ? <Link key={t} to={to} className="panel svc-metric text-left">{body}</Link> : <div key={t} className="panel svc-metric text-left">{body}</div>;
        })}
      </div>
      {o.regions.length > 0 && (
        <div className="panel overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left"><th className="p-2">Region</th><th className="text-right">Open</th><th className="text-right">Closed</th><th className="text-right">Overdue</th><th className="text-right">Rating</th></tr></thead>
          <tbody>{o.regions.map(r => <tr key={r.region} className="border-t border-border"><td className="p-2">{r.region}</td><td className="text-right">{r.openCalls}</td><td className="text-right">{r.closedCalls}</td>
            <td className={`text-right ${r.overdueCalls ? 'text-red-600' : ''}`}>{r.overdueCalls}</td><td className="text-right">{r.rating == null ? '—' : r.rating.toFixed(1)}</td></tr>)}</tbody></table></div>)}
    </section>
  );
}
