import './inventory-dashboard.css';
import { useEffect, useState } from 'react';
import { RefreshCw, Boxes, Wallet, Warehouse, LockKeyhole, TriangleAlert, PackageX } from 'lucide-react';
import { insights, erpError } from '../../api/erp';
import { Alert, Skeleton, money } from '../erpdoc/ui';
import { Bars, Kpi, Months, Panel, num } from './Charts';
import { erpDocPath } from '../erpdoc/erpModules';
import type { AreaKey } from './modules';

/* eslint-disable @typescript-eslint/no-explicit-any */
const link = (dt: string, n: string) => erpDocPath(dt, n);

/** Real figures read from the connected AITS Portal (read only). Each figure falls back to a message instead of a made-up number. */
export default function Dashboard({ area }: { area: AreaKey }) {
  const [data, setData] = useState<any>(); const [errors, setErrors] = useState<string[]>([]);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(true);
  const load = () => { setBusy(true); setError(''); insights.dashboard(area).then((r) => { setData(r.data); setErrors(r.errors); }).catch((e) => { setError(erpError(e)); setData(undefined); }).finally(() => setBusy(false)); };
  useEffect(load, [area]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`ed-dash ${area === 'inventory' ? 'ed-inventory-dashboard' : ''}`} data-testid={`dash-${area}`}>
      <div className="ed-dash-toolbar">{area === 'inventory' && <div className="ed-dash-intro"><span className="ed-dash-eyebrow">Inventory overview</span><p>Stock levels, movement and warehouse performance</p></div>}<button className="btn btn-secondary" onClick={load} disabled={busy}><RefreshCw size={14} className={busy ? 'ed-spin' : ''} /> Refresh</button></div>
      {error && <Alert>{error}</Alert>}
      {busy && !data && <Skeleton rows={6} />}
      {errors.length > 0 && <Alert tone="warn">Some figures could not be read from AITS Portal: {errors.slice(0, 3).join(' · ')}</Alert>}
      {data && area === 'inventory' && <Inventory d={data} />}
      {data && area === 'accounting' && <Accounting d={data} />}
      {data && area === 'manufacturing' && <Manufacturing d={data} />}
      {data && area === 'assets' && <Assets d={data} />}
    </div>
  );
}

function Inventory({ d }: { d: any }) {
  return (<>
    <div className="ed-kpis">
      <Kpi icon={<Boxes size={19} />} label="Total items" value={num(d.totalItems)} hint={`${num(d.stockItems)} maintained in stock`} />
      <Kpi icon={<Wallet size={19} />} label="Stock value" value={money(d.stockValue)} />
      <Kpi icon={<Warehouse size={19} />} label="Warehouses" value={num(d.warehouses)} />
      <Kpi icon={<LockKeyhole size={19} />} label="Reserved quantity" value={num(d.reservedQty)} />
      <Kpi icon={<TriangleAlert size={19} />} label="Low stock" value={num(d.lowStockCount)} tone={d.lowStockCount ? 'warn' : 'ok'} hint="below reorder level" />
      <Kpi icon={<PackageX size={19} />} label="Out of stock" value={num(d.outOfStockCount)} tone={d.outOfStockCount ? 'bad' : 'ok'} hint="zero or negative balance" />
    </div>
    <div className="ed-panels">
      <Panel title="Stock value by warehouse"><Bars rows={d.byWarehouse.map((w: any) => ({ label: w.warehouse, value: w.value, note: `Qty ${num(w.qty)} · reserved ${num(w.reserved)}` }))} format={(n) => money(n)} /></Panel>
      <Panel title="Stock movements (90 days)"><Bars rows={d.movements.map((m: any) => ({ label: m.type, value: m.entries, note: `Qty moved ${num(m.qty)}` }))} /></Panel>
      <Panel title="Fast-moving items (issued, 90 days)"><Bars rows={d.fastMoving.map((f: any) => ({ label: f.item, value: f.qty, to: link('Item', f.item) }))} /></Panel>
      <Panel title="Slow-moving items (in stock, no issue in 90 days)"><Bars rows={d.slowMoving.map((f: any) => ({ label: f.item, value: f.qty, to: link('Item', f.item) }))} empty="No slow-moving stock." /></Panel>
      <Panel title="Low stock"><Bars rows={d.lowStock.map((f: any) => ({ label: f.item, value: f.qty, to: link('Item', f.item) }))} empty="Nothing is below its reorder level." /></Panel>
      <Panel title="Out of stock"><Bars rows={d.outOfStock.map((f: any) => ({ label: f.item, value: f.qty, to: link('Item', f.item) }))} empty="No item is out of stock." /></Panel>
    </div></>);
}

function Accounting({ d }: { d: any }) {
  return (<>
    <div className="ed-kpis">
      <Kpi label="Receivable" value={money(d.receivable)} hint={`${num(d.receivableCount)} open invoices`} />
      <Kpi label="Overdue receivable" value={money(d.overdue)} tone={d.overdue ? 'bad' : 'ok'} hint={`${num(d.overdueCount)} invoices`} />
      <Kpi label="Payable" value={money(d.payable)} hint={`${num(d.payableCount)} open bills`} />
      <Kpi label="Journal entries (12 months)" value={num(d.journals)} hint={`${num(d.draftJournals)} drafts`} />
    </div>
    <div className="ed-panels">
      <Panel title="Sales vs purchases (12 months)" wide><Months a={d.salesTrend} b={d.purchaseTrend} aLabel="Sales" bLabel="Purchases" /></Panel>
      <Panel title="Payments (12 months)"><Bars rows={d.payments.map((p: any) => ({ label: p.type, value: p.amount, note: `${p.count} entries` }))} format={(n) => money(n)} /></Panel>
      <Panel title="Cash and bank accounts"><Bars rows={d.cashAndBankAccounts.map((a: any) => ({ label: a.account, value: 1, to: link('Account', a.account) }))} format={() => ''} /></Panel>
    </div></>);
}

function Manufacturing({ d }: { d: any }) {
  return (<>
    <div className="ed-kpis">
      <Kpi label="Production progress" value={`${d.progressPct}%`} hint={`${num(d.producedQty)} of ${num(d.plannedQty)} planned`} />
      <Kpi label="Late work orders" value={num(d.lateCount)} tone={d.lateCount ? 'bad' : 'ok'} />
      <Kpi label="Active BOMs" value={num(d.activeBoms)} />
      <Kpi label="Scrap" value={`${d.scrapPct}%`} hint={`${num(d.scrapQty)} lost`} tone={d.scrapPct > 5 ? 'warn' : undefined} />
    </div>
    <div className="ed-panels">
      <Panel title="Planned vs produced by work-order status"><Bars rows={d.workOrders.map((w: any) => ({ label: w.status, value: w.produced, note: `${w.count} orders · planned ${num(w.planned)}` }))} /></Panel>
      <Panel title="Pending work orders"><Bars rows={d.pending.map((w: any) => ({ label: `${w.name} · ${w.item}`, value: w.qty - w.produced, to: link('Work Order', w.name), note: `${w.status}${w.due ? ` · due ${w.due}` : ''}` }))} empty="No pending work orders." /></Panel>
      <Panel title="Workstation workload (open job cards)"><Bars rows={d.workstations.map((w: any) => ({ label: w.workstation, value: w.cards, note: `${num(w.minutes)} min` }))} empty="No open job cards." /></Panel>
      <Panel title="Job cards by status"><Bars rows={d.jobCards.map((j: any) => ({ label: j.status, value: j.count }))} /></Panel>
      <Panel title="Material shortages (required − transferred)"><Bars rows={d.shortages.map((s: any) => ({ label: s.item, value: s.missing, to: link('Item', s.item), note: `required ${num(s.required)}` }))} empty="No shortages." /></Panel>
      <Panel title="Production cost variance (actual − planned)"><Bars rows={d.costVariance.slice(0, 10).map((c: any) => ({ label: `${c.name}`, value: c.variance, to: link('Work Order', c.name) }))} format={(n) => money(n)} empty="No completed work orders with costing yet." /></Panel>
    </div></>);
}

function Assets({ d }: { d: any }) {
  return (<>
    <div className="ed-kpis">
      <Kpi label="Assets" value={num(d.assets)} />
      <Kpi label="Gross value" value={money(d.grossValue)} />
      <Kpi label="Net book value" value={money(d.netBookValue)} />
      <Kpi label="Accumulated depreciation" value={money(d.accumulatedDepreciation)} />
      <Kpi label="Assets awaiting submission" value={num(d.pendingDepreciation)} tone={d.pendingDepreciation ? 'warn' : 'ok'} />
      <Kpi label="Repairs" value={num(d.repairCount)} hint={money(d.repairCost)} />
    </div>
    <div className="ed-panels">
      <Panel title="Net book value by category"><Bars rows={d.byCategory.map((c: any) => ({ label: c.category || '—', value: c.nbv, note: `${c.count} assets · gross ${money(c.gross)}` }))} format={(n) => money(n)} /></Panel>
      <Panel title="Assets by status"><Bars rows={d.byStatus.map((s: any) => ({ label: s.status, value: s.count, note: `NBV ${money(s.nbv)}` }))} /></Panel>
      <Panel title="Maintenance due (next 30 days)"><Bars rows={d.maintenanceDue.map((m: any) => ({ label: `${m.asset} · ${m.due}`, value: 1, note: m.status, to: link('Asset Maintenance Log', m.name) }))} format={() => ''} empty="No maintenance is due." /></Panel>
      <Panel title="Recently changed assets" wide>
        <div className="ed-rep-wrap"><table className="ed-rep"><thead><tr><th>Asset</th><th>Name</th><th>Category</th><th>Purchased</th><th>Gross</th><th>NBV</th><th>Status</th></tr></thead><tbody>
          {d.recent.map((a: any) => <tr key={a.name}><td><a href={link('Asset', a.name)}>{a.name}</a></td><td>{a.title}</td><td>{a.category}</td><td>{a.date}</td><td className="n">{money(a.gross)}</td><td className="n">{money(a.nbv)}</td><td>{a.status}</td></tr>)}</tbody></table></div>
      </Panel>
    </div></>);
}

