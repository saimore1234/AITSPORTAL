import { Bar, BarChart, CartesianGrid, Cell, Funnel, FunnelChart, LabelList, Legend, Line, ComposedChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Row } from "./catalog";

const C = { blue: "#3b6fd4", teal: "#1f9e89", amber: "#d9921a", red: "#cf4a4a", violet: "#7a5bd0", slate: "#8a97ab" };
const STAGES = ["Open", "Proposal", "Negotiation", "Won"];
const STAGE_COLORS = [C.slate, C.blue, C.violet, C.teal];
const month = (d: string) => d.slice(0, 7);
const short = (n: number) => (n >= 1e7 ? `${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(Math.round(n)));
const val = (r: Row) => Number(r.fields.value || 0);

function tally(rows: Row[], key: (r: Row) => string, top = 8) {
  const m = new Map<string, { name: string; count: number; value: number }>();
  for (const r of rows) {
    const k = key(r) || "Unassigned";
    const x = m.get(k) ?? { name: k, count: 0, value: 0 };
    x.count++; x.value += val(r); m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.value - a.value || b.count - a.count).slice(0, top);
}

function Card({ title, note, children, wide }: { title: string; note?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <section style={{ gridColumn: wide ? "1 / -1" : undefined, minWidth: 0 }}>
      <header><div><h2>{title}</h2>{note && <small>{note}</small>}</div></header>
      <div style={{ height: 260 }}>{children}</div>
    </section>
  );
}
const Empty = () => <div className="empty" style={{ paddingTop: 90 }}>No data for this period.</div>;

/** The CRM dashboard charts: sales funnel, pipeline by stage, lead sources and status, win/loss, top sales people, monthly trend. All of them follow the date range above. */
export default function DashboardCharts({ selected, display, fmt }: { selected: Row[]; display: (r: Row, k: string) => string; fmt: (n: number) => string }) {
  const leads = selected.filter(r => r.kind === "lead"), opps = selected.filter(r => r.kind === "opportunity");
  const funnel = STAGES.map((s, i) => {
    const hit = opps.filter(r => r.fields.status === s || (s === "Open" && !r.fields.status));
    // an opportunity that reached a later stage also passed the earlier ones
    const reached = opps.filter(r => STAGES.indexOf(r.fields.status) >= i || (s === "Open"));
    return { name: s, value: reached.length, amount: reached.reduce((v, r) => v + val(r), 0), fill: STAGE_COLORS[i], here: hit.length };
  });
  const funnelFull = [{ name: "Leads", value: leads.length, amount: leads.reduce((v, r) => v + val(r), 0), fill: C.amber }, ...funnel].filter(f => f.value > 0);
  const pipeline = ["Open", "Proposal", "Negotiation", "Won", "Lost"].map(s => ({ name: s, count: opps.filter(r => r.fields.status === s).length, value: opps.filter(r => r.fields.status === s).reduce((v, r) => v + val(r), 0) }));
  const leadStatus = tally(leads, r => r.fields.status, 6);
  const sources = tally(leads, r => r.fields.source);
  const won = opps.filter(r => r.fields.status === "Won").length, lost = opps.filter(r => r.fields.status === "Lost").length, active = opps.length - won - lost;
  const outcome = [{ name: "Won", value: won, fill: C.teal }, { name: "Lost", value: lost, fill: C.red }, { name: "In progress", value: active, fill: C.blue }].filter(x => x.value > 0);
  const owners = tally(opps.filter(r => r.fields.status === "Won"), r => display(r, "owner"));
  const months = new Map<string, { month: string; created: number; won: number }>();
  for (const r of opps) {
    const m = month(String((r as unknown as { createdAt: string }).createdAt ?? "").slice(0, 10) || "—");
    const x = months.get(m) ?? { month: m, created: 0, won: 0 };
    x.created++; if (r.fields.status === "Won") x.won += val(r); months.set(m, x);
  }
  const trend = [...months.values()].filter(x => x.month !== "—").sort((a, b) => a.month.localeCompare(b.month)).slice(-12);
  const tip = (v: number, n: string) => [n === "value" || n === "won" || n === "amount" ? fmt(v) : v, n === "won" ? "Won value" : n === "created" ? "Opportunities created" : n === "value" ? "Value" : n === "count" ? "Count" : n] as [string | number, string];

  return (
    <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,420px),1fr))" }}>
      <Card title="Sales Funnel" note="Leads through to won opportunities">
        {funnelFull.length ? (
          <ResponsiveContainer><FunnelChart>
            <Tooltip formatter={(v: number, _n, p) => [`${v} · ${fmt((p?.payload as { amount: number }).amount)}`, (p?.payload as { name: string }).name]} />
            <Funnel dataKey="value" data={funnelFull} isAnimationActive={false}>
              {funnelFull.map((f, i) => <Cell key={i} fill={f.fill} />)}
              <LabelList position="center" fill="#fff" stroke="none" dataKey="name" fontSize={12} />
              <LabelList position="right" fill="#445" stroke="none" dataKey="value" fontSize={12} />
            </Funnel>
          </FunnelChart></ResponsiveContainer>
        ) : <Empty />}
      </Card>
      <Card title="Pipeline by Stage" note="Opportunity value in each stage">
        {opps.length ? (
          <ResponsiveContainer><BarChart data={pipeline} margin={{ left: 4, right: 8 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" fontSize={12} /><YAxis tickFormatter={short} fontSize={12} width={48} />
            <Tooltip formatter={tip} /><Bar dataKey="value" radius={[6, 6, 0, 0]}>{pipeline.map((p, i) => <Cell key={i} fill={[C.slate, C.blue, C.violet, C.teal, C.red][i]} />)}</Bar>
          </BarChart></ResponsiveContainer>
        ) : <Empty />}
      </Card>
      <Card title="Leads by Source" note="Where leads come from">
        {sources.length ? (
          <ResponsiveContainer><BarChart data={sources} layout="vertical" margin={{ left: 8, right: 24 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" allowDecimals={false} fontSize={12} /><YAxis type="category" dataKey="name" width={96} fontSize={12} />
            <Tooltip formatter={tip} /><Bar dataKey="count" fill={C.amber} radius={[0, 6, 6, 0]}><LabelList dataKey="count" position="right" fontSize={12} /></Bar>
          </BarChart></ResponsiveContainer>
        ) : <Empty />}
      </Card>
      <Card title="Lead Status" note="Open · Contacted · Qualified · Lost">
        {leadStatus.length ? (
          <ResponsiveContainer><BarChart data={leadStatus} margin={{ left: 4, right: 8 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" fontSize={12} /><YAxis allowDecimals={false} fontSize={12} width={36} />
            <Tooltip formatter={tip} /><Bar dataKey="count" fill={C.blue} radius={[6, 6, 0, 0]}><LabelList dataKey="count" position="top" fontSize={12} /></Bar>
          </BarChart></ResponsiveContainer>
        ) : <Empty />}
      </Card>
      <Card title="Win / Loss" note="Outcome of all opportunities">
        {outcome.length ? (
          <ResponsiveContainer><PieChart>
            <Pie data={outcome} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2} isAnimationActive={false} label={(e: { name: string; value: number }) => `${e.name} ${e.value}`}>
              {outcome.map((o, i) => <Cell key={i} fill={o.fill} />)}
            </Pie><Tooltip /><Legend />
          </PieChart></ResponsiveContainer>
        ) : <Empty />}
      </Card>
      <Card title="Top Sales People" note="Won opportunity value by owner">
        {owners.length ? (
          <ResponsiveContainer><BarChart data={owners} layout="vertical" margin={{ left: 8, right: 36 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" tickFormatter={short} fontSize={12} /><YAxis type="category" dataKey="name" width={96} fontSize={12} />
            <Tooltip formatter={tip} /><Bar dataKey="value" fill={C.teal} radius={[0, 6, 6, 0]}><LabelList dataKey="value" position="right" formatter={short} fontSize={12} /></Bar>
          </BarChart></ResponsiveContainer>
        ) : <Empty />}
      </Card>
      <Card title="Monthly Trend" note="Opportunities created (bars) and won value (line)" wide>
        {trend.length ? (
          <ResponsiveContainer><ComposedChart data={trend} margin={{ left: 4, right: 8 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="month" fontSize={12} />
            <YAxis yAxisId="l" allowDecimals={false} fontSize={12} width={36} /><YAxis yAxisId="r" orientation="right" tickFormatter={short} fontSize={12} width={48} />
            <Tooltip formatter={tip} /><Legend />
            <Bar yAxisId="l" dataKey="created" name="Opportunities created" fill={C.blue} radius={[6, 6, 0, 0]} />
            <Line yAxisId="r" dataKey="won" name="Won value" stroke={C.teal} strokeWidth={2.5} dot={{ r: 3 }} />
          </ComposedChart></ResponsiveContainer>
        ) : <Empty />}
      </Card>
    </div>
  );
}
