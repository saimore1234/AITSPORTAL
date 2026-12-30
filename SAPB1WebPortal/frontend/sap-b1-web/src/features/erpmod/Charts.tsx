import type { ReactNode } from 'react';
import { money } from '../erpdoc/ui';

export const num = (n: number | undefined | null) => (n ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

export function Kpi({ label, value, hint, tone, icon }: { label: string; value: ReactNode; hint?: string; tone?: 'bad' | 'warn' | 'ok'; icon?: ReactNode }) {
  const c = tone === 'bad' ? '#b91c1c' : tone === 'warn' ? '#b45309' : tone === 'ok' ? '#047857' : '#0f172a';
  return <div className="ed-kpi" data-tone={tone}><span>{label}</span>{icon && <em className="ed-kpi-icon" aria-hidden="true">{icon}</em>}<b style={{ color: c }}>{value}</b>{hint && <small>{hint}</small>}</div>;
}

export function Panel({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return <section className="ed-panel" data-wide={wide || undefined}><h3>{title}</h3>{children}</section>;
}

/** Horizontal bars with a text value; accessible as a table-like list, no chart library needed. */
export function Bars({ rows, format = num, empty = 'No data yet.' }: { rows: { label: string; value: number; to?: string; note?: string }[]; format?: (n: number) => string; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  if (rows.length === 0) return <p className="ed-muted">{empty}</p>;
  return <ul className="ed-bars">{rows.map((r) => (
    <li key={r.label}><span title={r.label}>{r.to ? <a href={r.to}>{r.label}</a> : r.label}</span>
      <div className="ed-bar-track" aria-hidden="true"><i style={{ width: `${Math.abs(r.value) / max * 100}%`, background: r.value < 0 ? '#dc2626' : undefined }} /></div><b>{format(r.value)}</b>{r.note && <small>{r.note}</small>}</li>))}</ul>;
}

/** Two series by month (e.g. sales vs purchases) as paired columns. */
export function Months({ a, b, aLabel, bLabel }: { a: { month: string; value: number }[]; b?: { month: string; value: number }[]; aLabel: string; bLabel?: string }) {
  const max = Math.max(1, ...a.map((x) => x.value), ...(b ?? []).map((x) => x.value));
  return (
    <div>
      <div className="ed-cols" role="img" aria-label={`${aLabel} by month`}>
        {a.map((x, i) => (<div key={x.month} title={`${x.month}: ${aLabel} ${money(x.value)}${b ? ` · ${bLabel} ${money(b[i]?.value)}` : ''}`}>
          <span><i style={{ height: `${x.value / max * 100}%` }} />{b && <i className="b" style={{ height: `${(b[i]?.value ?? 0) / max * 100}%` }} />}</span><small>{x.month.slice(2)}</small></div>))}
      </div>
      <p className="ed-muted" style={{ fontSize: 11 }}><span className="ed-key" />{aLabel}{b && <> · <span className="ed-key b" />{bLabel}</>}</p>
    </div>
  );
}
