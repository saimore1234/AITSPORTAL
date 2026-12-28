import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { insights, erp, erpError, type BomNode, type TreeNode } from '../../api/erp';
import { Alert, Skeleton, Empty, money } from '../erpdoc/ui';
import { erpDocPath } from '../erpdoc/erpModules';

function Branch({ doctype, parent, depth }: { doctype: string; parent?: string; depth: number }) {
  const [nodes, setNodes] = useState<TreeNode[]>(); const [error, setError] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => { insights.tree(doctype, parent).then((r) => setNodes(r.nodes)).catch((e) => setError(erpError(e))); }, [doctype, parent]);
  if (error) return <Alert>{error}</Alert>;
  if (!nodes) return <Skeleton rows={2} />;
  if (nodes.length === 0) return depth === 0 ? <Empty title="Nothing here yet" /> : null;
  return (
    <ul className="ed-tree">{nodes.map((n) => (
      <li key={n.name}>
        <div className="ed-tree-row">
          {n.expandable ? <button aria-label={open[n.name] ? `Collapse ${n.title}` : `Expand ${n.title}`} aria-expanded={!!open[n.name]} onClick={() => setOpen({ ...open, [n.name]: !open[n.name] })}>{open[n.name] ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button> : <span style={{ width: 15 }} />}
          <Link to={erpDocPath(doctype, n.name)}>{n.title}</Link>
          {n.rootType && <small>{n.rootType}{n.accountType ? ` · ${n.accountType}` : ''}</small>}
        </div>
        {n.expandable && open[n.name] && <Branch doctype={doctype} parent={n.name} depth={depth + 1} />}
      </li>))}
    </ul>
  );
}

/** Lazy tree of a hierarchical DocType (Chart of Accounts, Cost Centres, Warehouses, Item Groups, Locations). */
export default function TreeBrowser({ doctype }: { doctype: string }) {
  return <div className="ed-section" data-testid="tree"><div className="ed-section-b" style={{ paddingTop: 12 }}><Branch doctype={doctype} depth={0} key={doctype} /></div></div>;
}

/** Multi-level BOM: every sub-assembly is expanded, with quantity, rate and extended cost per line. */
export function BomExplorer() {
  const [q, setQ] = useState(''); const [options, setOptions] = useState<string[]>([]);
  const [bom, setBom] = useState(''); const [nodes, setNodes] = useState<BomNode[]>(); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  useEffect(() => { erp.list('BOM', { columns: ['name', 'item'], filters: [['docstatus', '=', '1'], ['is_active', '=', '1']], search: q || undefined, start: 0, size: 12 }).then((r) => setOptions(r.rows.map((x) => x.fields.name))).catch(() => setOptions([])); }, [q]);
  function load(name: string) {
    setBom(name); setBusy(true); setError(''); setClosed({});
    insights.bom(name).then((r) => setNodes(r.nodes)).catch((e) => { setError(erpError(e)); setNodes(undefined); }).finally(() => setBusy(false));
  }
  const hidden = (n: BomNode) => { let p = n.parent; const byName = new Map((nodes ?? []).map((x) => [x.name, x])); while (p) { if (closed[p]) return true; p = byName.get(p)?.parent ?? ''; if (p === bom) break; } return false; };
  const total = (nodes ?? []).filter((n) => n.level === 1).reduce((s, n) => s + (Number(n.amount) || 0), 0);
  return (
    <div className="ed-embedded" data-testid="bom-explorer">
      <div className="ed-filters">
        <label className="ed-field" style={{ minWidth: 260 }}>Find a BOM<span className="ed-search"><Search size={14} /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="BOM number or item" aria-label="Find a BOM" /></span></label>
      </div>
      <div className="ed-chips">{options.map((o) => <button key={o} className="btn btn-secondary" aria-pressed={o === bom} onClick={() => load(o)}>{o}</button>)}</div>
      {error && <Alert>{error}</Alert>}
      {busy && <Skeleton rows={4} />}
      {nodes && !busy && (nodes.length === 0 ? <Empty title="This BOM has no components" /> : (
        <div className="ed-rep-wrap"><table className="ed-rep"><thead><tr><th>Component</th><th>BOM</th><th style={{ textAlign: 'right' }}>Qty</th><th>UOM</th><th style={{ textAlign: 'right' }}>Rate</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
          <tbody>{nodes.filter((n) => !hidden(n)).map((n, i) => (
            <tr key={n.parent + n.item + i}><td style={{ paddingLeft: 8 + (n.level - 1) * 18 }}>
              {n.expandable ? <button className="ed-link" aria-label={closed[n.name] ? `Expand ${n.item}` : `Collapse ${n.item}`} onClick={() => setClosed({ ...closed, [n.name]: !closed[n.name] })}>{closed[n.name] ? '▸' : '▾'}</button> : <span style={{ display: 'inline-block', width: 12 }} />} <Link to={erpDocPath('Item', n.item)}>{n.item}</Link></td>
              <td>{n.name ? <Link to={erpDocPath('BOM', n.name)}>{n.name}</Link> : ''}</td><td className="n">{n.qty}</td><td>{n.uom}</td><td className="n">{n.rate}</td><td className="n">{n.amount}</td></tr>))}
            <tr className="t"><td colSpan={5}>Material cost of first-level components</td><td className="n">{money(total)}</td></tr></tbody></table></div>))}
    </div>
  );
}
