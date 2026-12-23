import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../../api/client';
import { BillingSettings } from '../kit/BillingSettings';

type Overview = {
  activeContracts: number; expiringContracts: number; pendingApprovals: number; upcomingVisits: number; overdueVisits: number; laterVisits: number;
  openTickets: number; unassignedTickets: number; inProgress: number; awaitingOtp: number; rescheduleRequests?: number; slaBreached?: number; escalations?: { number: string; region: string | null; priority: string; hoursOver: number; escalateTo: string | null }[]; closed: number;
  satisfaction: { responses: number; average: number | null };
  regions: { region: string; openCalls: number; closedCalls: number; overdueCalls: number; rating: number | null }[];
};

/** Service Control Tower numbers, counted by the API from the records this user is allowed to see. */
export function TowerKpis() {
  const [o, setO] = useState<Overview>();
  const [error, setError] = useState(false);
  const [bill, setBill] = useState<{ enabled: boolean; mode: string; kpi: { invoices: number; billed: number; received: number; outstanding: number; pendingLinks: number; failedInvoices: number; reviews: number; awaitingVerification: number } }>();
  useEffect(() => { apiClient.get('/service/overview').then(r => setO(r.data.data)).catch(() => setError(true)); }, []);
  useEffect(() => { apiClient.get('/service/billing/summary').then(r => setBill(r.data.data)).catch(() => undefined); }, []);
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
    ['Reschedule requests', o.rescheduleRequests ?? 0, undefined, '/service/requests'],
    ['SLA breached', o.slaBreached ?? 0, o.slaBreached ? 'text-red-600' : undefined, '/service/requests'],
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
      <BillingSettings />
      {bill?.enabled && (
        <div aria-label="Billing and payments" className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
          {([['Service invoices', bill.kpi.invoices, '/sales/invoices'], ['Total billed', bill.kpi.billed.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }), '/sales/invoices'], ['Total received', bill.kpi.received.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }), '/sales/payments'],
            ['Outstanding', bill.kpi.outstanding.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }), '/sales/invoices'], ['Pending payment links', bill.kpi.pendingLinks], ['Failed / held invoices', bill.kpi.failedInvoices],
            ['Awaiting billing review', bill.kpi.reviews], ['Payments to verify', bill.kpi.awaitingVerification]] as [string, number | string, string?][]).map(([t, v, to]) => {
            const body = <><span className="text-xs font-semibold">{t}{bill.mode === 'Test' ? ' · test' : ''}</span><div className="text-2xl font-semibold">{v}</div></>;
            return to ? <Link key={t} to={to} className="panel svc-metric text-left">{body}</Link> : <div key={t} className="panel svc-metric text-left">{body}</div>;
          })}
        </div>)}
      {(o.escalations?.length ?? 0) > 0 && (
        <div className="panel p-3 space-y-1" role="alert" aria-label="Escalation alerts">
          <h3 className="font-semibold text-red-700">Escalation alerts · tickets past their response time</h3>
          {o.escalations!.map(x => <div key={x.number} className="text-sm flex flex-wrap gap-x-3"><b>{x.number}</b><span>{x.priority}</span><span>{x.region ?? 'No region'}</span>
            <span className="text-red-700">{x.hoursOver < 1 ? 'just breached' : `${x.hoursOver} h overdue`}</span>{x.escalateTo && <span className="opacity-70">escalate to {x.escalateTo}</span>}</div>)}
        </div>)}
      {o.regions.length > 0 && (
        <div className="panel overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left"><th className="p-2">Region</th><th className="text-right">Open</th><th className="text-right">Closed</th><th className="text-right">Overdue</th><th className="text-right">Rating</th></tr></thead>
          <tbody>{o.regions.map(r => <tr key={r.region} className="border-t border-border"><td className="p-2">{r.region}</td><td className="text-right">{r.openCalls}</td><td className="text-right">{r.closedCalls}</td>
            <td className={`text-right ${r.overdueCalls ? 'text-red-600' : ''}`}>{r.overdueCalls}</td><td className="text-right">{r.rating == null ? '—' : r.rating.toFixed(1)}</td></tr>)}</tbody></table></div>)}
    </section>
  );
}
