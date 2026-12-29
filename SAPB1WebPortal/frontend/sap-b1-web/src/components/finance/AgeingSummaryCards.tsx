import StatCard from '../StatCard';
import { CardGridSkeleton } from '../ui/Skeleton';
import type { AgeingSummary } from '../../types';

function formatCurrency(value: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
}

export default function AgeingSummaryCards({ summary, loading }: { summary: AgeingSummary | null; loading: boolean }) {
  if (loading) return <CardGridSkeleton count={4} />;
  if (!summary) return null;

  return (
    <section className="finance-summary" aria-label="Ageing summary">
      <div className="finance-section-heading"><h2>Outstanding overview</h2><span>All records · As of {new Date(summary.reportingDate).toLocaleDateString()}</span></div>
      <div className="finance-metrics">
        <StatCard label="Total" value={formatCurrency(summary.total)} accent="blue" />
        <StatCard label="Current" value={formatCurrency(summary.current)} accent="green" />
        <StatCard label="Overdue" value={formatCurrency(summary.overdue)} accent={summary.overdue > 0 ? 'red' : 'slate'} />
        <StatCard label="Overdue %" value={`${summary.overduePercent.toFixed(1)}%`} accent="amber" />
      </div>
      <div className="finance-section-heading"><h2>Ageing breakdown</h2><span>Days overdue</span></div>
      <div className="finance-buckets">
        <AgeBucket label="Current" value={summary.current} />
        <AgeBucket label="1-30" value={summary.days1To30} />
        <AgeBucket label="31-60" value={summary.days31To60} />
        <AgeBucket label="61-90" value={summary.days61To90} />
        <AgeBucket label="91-120" value={summary.days91To120} />
        <AgeBucket label="120+" value={summary.days120Plus} />
      </div>
    </section>
  );
}

function AgeBucket({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-border bg-surface px-3 py-2.5 text-center">
      <p className="text-[11px] font-medium text-ink-tertiary uppercase tracking-wide">{label}</p>
      <p className="text-sm font-semibold text-ink-primary tabular-nums mt-0.5">{formatCurrency(value)}</p>
    </div>
  );
}
