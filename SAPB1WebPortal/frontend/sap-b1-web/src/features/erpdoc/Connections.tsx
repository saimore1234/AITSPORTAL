import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Network, Plus } from 'lucide-react';
import { erp, erpError, type Graph } from '../../api/erp';
import { Empty } from './ui';
import { erpDocPath, erpListPath, moduleOfDoctype, ERP_DOCS } from './erpModules';

const GROUPS: [string, string[]][] = [
  ['Sales', ['Sales']], ['Purchasing', ['Purchasing']], ['Inventory', ['Inventory']], ['Manufacturing', ['Manufacturing']],
  ['Accounting', ['Accounting']], ['Assets', ['FixedAssets']], ['CRM', ['CRM']],
];

type Item = { doctype: string; count: number };

/** AITS Portal-style Connections: counts grouped by module. Clicking a row lists the exact linked documents (from the relationship graph). */
export default function Connections({ counts, graph, creates, onCreate, onMap, canCreate, workOrder }: {
  workOrder?: string; counts: Item[]; graph?: Graph; creates: { target: string; label: string; allowed: boolean }[]; onCreate: (label: string) => void; onMap: () => void; canCreate: boolean;
}) {
  const [openType, setOpenType] = useState(workOrder ? 'Job Card' : '');
  const [showAll, setShowAll] = useState(false);
  const grouped = useMemo(() => {
    const g = new Map<string, Item[]>();
    // include creatable-but-empty types so the "+" button is available like in AITS Portal
    const all = [...counts, ...creates.filter((c) => c.allowed && !counts.some((x) => x.doctype === c.target)).map((c) => ({ doctype: c.target, count: 0 }))];
    all.filter((c) => showAll || c.count > 0 || creates.some((x) => x.allowed && x.target === c.doctype)).forEach((c) => {
      const m = moduleOfDoctype(c.doctype);
      const label = GROUPS.find(([, ms]) => m && ms.includes(m))?.[0] ?? (/service|visit|amc/i.test(c.doctype) ? 'Service' : /payment/i.test(c.doctype) ? 'Payments' : 'References');
      g.set(label, [...(g.get(label) ?? []), c]);
    });
    return [...g.entries()];
  }, [counts, creates, showAll]);

  const nodesOf = (dt: string) => graph?.nodes.filter((n) => n.type === dt && !n.current) ?? [];
  if (grouped.length === 0) return <Empty title="No connections">Nothing else is linked to this document yet.</Empty>;

  return (
    <div className="ed-conn">
      <div className="ed-conn-top"><label className="ed-muted"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show types with no linked documents</label><button type="button" className="doc-secondary" onClick={onMap}><Network size={14} /> Relationship map</button></div>
      <div className="ed-conn-grid">
        {grouped.map(([label, items]) => (
          <section key={label}>
            <h3>{label}</h3>
            <ul>
              {items.map((c) => {
                const mk = creates.find((x) => x.target === c.doctype || x.label === c.doctype);
                const nodes = nodesOf(c.doctype);
                return (
                  <li key={c.doctype}>
                    <div className="ed-conn-row">
                      <button type="button" className="ed-link" aria-expanded={openType === c.doctype} onClick={() => setOpenType(openType === c.doctype ? '' : c.doctype)}>{c.doctype}</button>
                      <span className="ed-count" data-zero={c.count === 0 || undefined}>{c.count}</span>
                      {mk && canCreate && <button type="button" className="ed-x ed-plus" aria-label={`Create ${mk.label}`} onClick={() => onCreate(mk.label)}><Plus size={14} /></button>}
                    </div>
                    {openType === c.doctype && (
                      <ul className="ed-conn-docs">
                        {workOrder && ["Job Card", "Stock Entry"].includes(c.doctype) ? <WorkOrderLinks key={workOrder + c.doctype} workOrder={workOrder} doctype={c.doctype} /> : <>
{nodes.map((n) => <li key={n.id}>{n.route ? <Link to={n.route}>{n.number}</Link> : n.number} <small>{n.status}</small></li>)}
                        {nodes.length === 0 && <li><Link to={erpListPath(c.doctype)}>Open {c.doctype} list</Link></li>}</>}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <small className="ed-muted">Counts come from AITS Portal. Modules: {Object.values(ERP_DOCS).map((m) => m.label).join(', ')}.</small>
    </div>
  );
}

/** Query linked records independently of the relationship map, which may contain only the root. */
function WorkOrderLinks({ workOrder, doctype }: { workOrder: string; doctype: string }) {
  const [start, setStart] = useState(0);
  const [rows, setRows] = useState<{ name: string; status: string }[]>([]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    erp.meta(doctype).then(meta => {
      const hasSequence = meta.fields.some(f => !f.table && f.key === 'sequence_id');
      return erp.list(doctype, { columns: ['name', 'status'], filters: [['work_order', '=', workOrder]], orderBy: hasSequence ? 'sequence_id asc' : 'name asc', start, size: 25 });
    })
      .then(page => {
        if (!active) return;
        const found = page.rows.map(r => ({ name: r.fields.name, status: r.fields.status })).filter(r => r.name);
        setRows(previous => start === 0 ? found : [...previous, ...found]);
        setMore(page.more);
      }).catch(e => { if (active) setError(erpError(e)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [doctype, workOrder, start, retry]);
  return <>
    {rows.map(r => <li key={r.name}><Link to={erpDocPath(doctype, r.name)}>{r.name}</Link> {r.status && <small>{r.status}</small>}</li>)}
    {loading && <li>Loading linked documents…</li>}
    {error && <li role="alert">{error} <button type="button" className="ed-link" onClick={() => setRetry(x => x + 1)}>Retry</button></li>}
    {!loading && !error && rows.length === 0 && <li>No linked documents found.</li>}
    {more && !loading && <li><button type="button" className="ed-link" onClick={() => setStart(x => x + 25)}>Load more</button></li>}
  </>;
}