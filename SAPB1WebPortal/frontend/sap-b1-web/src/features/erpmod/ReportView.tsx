import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, Play, SlidersHorizontal, Table2, RotateCcw } from 'lucide-react';
import './ReportView.css';
import { insights, erpError, type RepCol, type RepResult } from '../../api/erp';
import { Alert, Skeleton, Empty, money } from '../erpdoc/ui';
import { erpDocPath } from '../erpdoc/erpModules';

const SELECTS: Record<string, { key: string; label: string; options: string[] }> = {
  'production-planning': { key: 'based_on', label: 'Based on', options: ['Work Order', 'Sales Order', 'Material Request'] },
};
const DATE_REPORTS = new Set(['stock-balance', 'stock-ledger', 'general-ledger', 'asset-depreciation-ledger', 'asset-depreciation-balances', 'work-order-summary', 'production-analytics', 'gst-sales', 'gst-purchase']);
const AS_ON = new Set(['stock-ageing', 'receivable', 'payable', 'receivable-summary', 'payable-summary', 'bank-reconciliation']);
const EXTRA: Record<string, { key: string; label: string }[]> = {
  'stock-balance': [{ key: 'item_code', label: 'Item' }, { key: 'warehouse', label: 'Warehouse' }],
  'stock-ledger': [{ key: 'item_code', label: 'Item' }, { key: 'warehouse', label: 'Warehouse' }, { key: 'voucher_no', label: 'Voucher' }],
  'stock-projected': [{ key: 'item_code', label: 'Item' }, { key: 'warehouse', label: 'Warehouse' }],
  'stock-ageing': [{ key: 'item_code', label: 'Item' }, { key: 'warehouse', label: 'Warehouse' }, { key: 'brand', label: 'Brand' }, { key: 'range', label: 'Ageing range (days)' }],
  'general-ledger': [{ key: 'account', label: 'Account' }, { key: 'party', label: 'Party' }, { key: 'voucher_type', label: 'Voucher type' }, { key: 'voucher_no', label: 'Voucher' }],
  receivable: [{ key: 'party', label: 'Customer' }], payable: [{ key: 'party', label: 'Supplier' }],
  'bank-reconciliation': [{ key: 'account', label: 'Bank account' }],
  'bom-stock': [{ key: 'bom', label: 'BOM (required)' }],
};
// Documents a report row can open: an explicit pair of columns, or a Link column.
const VOUCHER: [string, string][] = [['voucher_type', 'voucher_no'], ['reference_type', 'reference_name'], ['against_voucher_type', 'against_voucher']];

const isNum = (c: RepCol) => ['Currency', 'Float', 'Int', 'Percent'].includes(c.type);
function fmt(c: RepCol, v: unknown): string {
  if (v == null || v === '') return '';
  if (typeof v === 'number') return c.type === 'Int' ? String(v) : c.type === 'Percent' ? v.toFixed(2) + '%' : v.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: c.type === 'Currency' ? 2 : 0 });
  return String(v);
}

/** Any catalogued AITS Portal report, with filters, totals, CSV export and drill-down to the voucher behind each row. */
export default function ReportView({ report, title }: { report: string; title: string }) {
  const [params, setParams] = useSearchParams();
  const item = params.get('item') ?? '';
  const voucher = params.get('voucher') ?? '';
  const voucherType = params.get('voucherType') ?? '';
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [res, setRes] = useState<RepResult>(); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const extra = EXTRA[report] ?? [];

  const run = (f: Record<string, string> = filters) => {
    setBusy(true); setError('');
    const body: Record<string, unknown> = {}; Object.entries(f).forEach(([k, v]) => { if (v.trim() !== '') body[k] = v.trim(); });
    insights.report(report, body).then((r) => { setRes(r); setFilters((x) => ({ ...(r.filters as Record<string, string>) && Object.fromEntries(['from_date', 'to_date', 'report_date'].filter((k) => (r.filters as Record<string, unknown>)[k]).map((k) => [k, String((r.filters as Record<string, unknown>)[k])])), ...x })); })
      .catch((e) => { setError(erpError(e)); setRes(undefined); }).finally(() => setBusy(false));
  };
  useEffect(() => {
    const initial: Record<string, string> = report === 'stock-ageing' ? { range: '30, 60, 90' } : {};
    if (voucher && ['stock-ledger', 'general-ledger'].includes(report)) { initial.voucher_no = voucher; if (report === 'general-ledger' && voucherType) initial.voucher_type = voucherType; }
    if (item && ['stock-balance', 'stock-ledger', 'stock-projected'].includes(report)) initial.item_code = item;
    setRes(undefined); setFilters(initial); run(initial);
  }, [report, item, voucher, voucherType]);   // eslint-disable-line react-hooks/exhaustive-deps

  function target(row: Record<string, unknown>, c: RepCol): { dt: string; name: string } | null {
    const v = row[c.field]; if (typeof v !== 'string' || !v) return null;
    for (const [t, n] of VOUCHER) if (c.field === n && typeof row[t] === 'string' && row[t]) return { dt: String(row[t]), name: v };
    if (c.type === 'Link' && c.options && !/^(Currency|Company|Fiscal Year)$/.test(c.options)) return { dt: c.options, name: v };
    if (c.type === 'Dynamic Link') { const t = Object.entries(row).find(([k]) => /party_type|^type$/.test(k) && typeof row[k] === 'string'); if (t) return { dt: String(t[1]), name: v }; }
    return null;
  }
  const cols = useMemo(() => (res?.columns ?? []).filter((c) => c.field && !/^(currency|company)$/.test(c.field)), [res]);
  const stockReport = report.startsWith('stock-');
  function resetFilters() {
    const initial: Record<string, string> = report === 'stock-ageing' ? { range: '30, 60, 90' } : {};
    setFilters(initial);
    if (params.has('item') || params.has('voucher')) {
      const next = new URLSearchParams(params);
      next.delete('item'); next.delete('voucher'); next.delete('voucherType');
      setParams(next, { replace: true });
    } else run(initial);
  }
  const isTotal = (r: Record<string, unknown>) => r.account === 'Total' || /^'?(Total|Net)/i.test(String(r.account ?? r.item_code ?? r.party ?? '')) || r.is_total === true;
  const detailCount = res?.rows.filter(r => !isTotal(r)).length ?? 0;
  function csv() {
    if (!res) return;
    const q = (s: unknown) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const text = [cols.map((c) => q(c.label)).join(','), ...res.rows.map((r) => cols.map((c) => q(r[c.field])).join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = `${title}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  return (
    <div className={`ed-embedded${stockReport ? ' stock-report' : ''}`} data-testid="report">
      <div className="stock-filter-card">
      {stockReport && <div className="stock-card-heading"><SlidersHorizontal size={17} /><strong>Report filters</strong><span className="stock-filter-hint">Leave filters empty to include all</span></div>}
      <div className="ed-filters">
        {DATE_REPORTS.has(report) && <><label className="ed-field">From<input type="date" className="input" value={filters.from_date ?? ''} onChange={(e) => setFilters({ ...filters, from_date: e.target.value })} /></label>
          <label className="ed-field">To<input type="date" className="input" value={filters.to_date ?? ''} onChange={(e) => setFilters({ ...filters, to_date: e.target.value })} /></label></>}
        {AS_ON.has(report) && <label className="ed-field">As on<input type="date" className="input" value={filters[report === 'stock-ageing' ? 'to_date' : 'report_date'] ?? ''} onChange={(e) => setFilters({ ...filters, [report === 'stock-ageing' ? 'to_date' : 'report_date']: e.target.value })} /></label>}
        {extra.map((x) => <label key={x.key} className="ed-field">{x.label}<input className="input" value={filters[x.key] ?? ''} onChange={(e) => setFilters({ ...filters, [x.key]: e.target.value })} placeholder="All" /></label>)}
        {SELECTS[report] && <label className="ed-field">{SELECTS[report].label}<select className="input" value={filters[SELECTS[report].key] ?? SELECTS[report].options[0]} onChange={(e) => setFilters({ ...filters, [SELECTS[report].key]: e.target.value })}>{SELECTS[report].options.map((o) => <option key={o}>{o}</option>)}</select></label>}
        <button className="btn btn-primary" onClick={() => run()} disabled={busy}><Play size={14} /> Run report</button>
        <button className="btn btn-secondary" onClick={csv} disabled={!res?.rows.length}><Download size={14} /> Export CSV</button>
        {stockReport && <button className="btn btn-secondary" onClick={resetFilters} disabled={busy}><RotateCcw size={14} /> Reset to all</button>}
      </div>
      </div>
      {error && <Alert>{error}</Alert>}
      {busy && <Skeleton rows={6} />}
      {res && res.summary && res.summary.length > 0 && <div className="ed-kpis">{res.summary.slice(0, 6).map((s, i) => <div className="ed-kpi" key={i}><span>{s.label}</span><b>{typeof s.value === 'number' ? s.value.toLocaleString(undefined, { maximumFractionDigits: 2 }) : s.value}</b></div>)}</div>}
      {res && !busy && (res.rows.length === 0 ? <Empty title="No data for these filters">Change the dates or filters, then run the report again.</Empty> : (
        <>
          {stockReport && <div className="stock-results-heading"><span><Table2 size={17} /> Report results</span><small>{detailCount.toLocaleString()} records</small></div>}
          <div className="ed-rep-wrap"><table className="ed-rep"><thead><tr>{cols.map((c) => <th key={c.field} style={isNum(c) ? { textAlign: 'right' } : undefined}>{c.label}</th>)}</tr></thead>
            <tbody>{res.rows.map((r, i) => {
              const total = isTotal(r);
              return (<tr key={i} className={total ? 't' : undefined}>{cols.map((c, ci) => {
                const t = target(r, c); const text = fmt(c, r[c.field]);
                const indent = ci === 0 && typeof r.indent === 'number' ? { paddingLeft: 8 + (r.indent as number) * 14 } : undefined;
                return <td key={c.field} className={isNum(c) ? 'n' : undefined} style={indent}>{t && !total ? <Link to={erpDocPath(t.dt, t.name)} title={`Open ${t.dt}`}>{text}</Link> : text}</td>;
              })}</tr>);
            })}</tbody></table></div>
          <p className="ed-muted" style={{ fontSize: 12 }}>{res.rows.length} rows{res.truncated ? ' (first 2,000 shown — narrow the filters)' : ''}. Click a linked value to open the original document. {money(0) && ''}</p>
        </>))}
    </div>
  );
}
