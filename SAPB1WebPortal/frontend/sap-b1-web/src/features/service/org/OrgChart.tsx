import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Maximize2, Printer, Search, ZoomIn, ZoomOut } from 'lucide-react';
import { org, orgError, type ChartNode, type Project } from './api';
import { Avatar, Empty, Modal, Notice, Pill, Skeleton } from './ui';
import { useOrg } from './ctx';
import { exportSheets } from './excel';

type TNode = ChartNode & { kids: TNode[] };
const SENIOR = new Set(['Director', 'Senior Manager']);

function build(nodes: ChartNode[]): TNode[] {
  const by = new Map<string, TNode>(); nodes.forEach((n) => by.set(n.id, { ...n, kids: [] }));
  const roots: TNode[] = [];
  by.forEach((n) => { const p = n.parentId ? by.get(n.parentId) : undefined; if (p && p !== n) p.kids.push(n); else roots.push(n); });
  const sort = (a: TNode[]) => { a.sort((x, y) => (SENIOR.has(y.type) ? 1 : 0) - (SENIOR.has(x.type) ? 1 : 0) || x.name.localeCompare(y.name)); a.forEach((k) => sort(k.kids)); };
  sort(roots); return roots;
}
const count = (n: TNode): number => n.kids.reduce((s, k) => s + 1 + count(k), 0);

export default function OrgChart() {
  const { lk, openEmployee, changed } = useOrg();
  const [mode, setMode] = useState<'company' | 'project'>('company'); const [customerId, setCustomerId] = useState(''); const [projectId, setProjectId] = useState('');
  const [projects, setProjects] = useState<Project[]>([]); const [nodes, setNodes] = useState<ChartNode[]>(); const [error, setError] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set()); const [scale, setScale] = useState(1); const [q, setQ] = useState(''); const [contact, setContact] = useState<ChartNode | null>(null);
  const view = useRef<HTMLDivElement>(null); const tree = useRef<HTMLDivElement>(null);
  useEffect(() => { org.projects().then((p) => { setProjects(p); setProjectId((x) => x || String(p[0]?.id ?? '')); }).catch(() => undefined); }, [changed]);
  useEffect(() => {
    if (mode === 'project' && !projectId) { setNodes([]); return; }
    let live = true; setNodes(undefined); setError('');
    org.chart(mode === 'project' ? { mode, projectId } : { mode, customerId: customerId || undefined }).then((r) => { if (live) setNodes(r.nodes); }).catch((e) => live && setError(orgError(e)));
    return () => { live = false; };
  }, [mode, customerId, projectId, changed]);
  const roots = useMemo(() => build(nodes ?? []), [nodes]);
  // two levels are open by default; the rest opens on demand (large organisations stay light)
  useEffect(() => { const o = new Set<string>(); const walk = (n: TNode, d: number) => { if (d < 2) { o.add(n.id); n.kids.forEach((k) => walk(k, d + 1)); } }; roots.forEach((r) => walk(r, 0)); setOpen(o); setScale(1); }, [roots]);
  const hits = useMemo(() => { const t = q.trim().toLowerCase(); return t.length < 2 ? [] : (nodes ?? []).filter((n) => [n.name, n.designation, n.department, n.email, n.phone].some((v) => v?.toLowerCase().includes(t))); }, [q, nodes]);
  const hitIds = useMemo(() => new Set(hits.map((h) => h.id)), [hits]);
  function reveal(id: string) {   // open every ancestor, then scroll to the card
    const by = new Map((nodes ?? []).map((n) => [n.id, n])); const o = new Set(open); for (let p = by.get(id)?.parentId; p; p = by.get(p)?.parentId) o.add(p); setOpen(o);
    setTimeout(() => document.getElementById('chart-' + id)?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }), 80);
  }
  useEffect(() => { if (hits.length) { const by = new Map((nodes ?? []).map((n) => [n.id, n])); const o = new Set(open); hits.forEach((h) => { for (let p = by.get(h.id)?.parentId; p; p = by.get(p)?.parentId) o.add(p); }); setOpen(o); } }, [hits]);   // eslint-disable-line react-hooks/exhaustive-deps
  const fit = () => { if (!view.current || !tree.current) return; setScale(1); requestAnimationFrame(() => { const w = tree.current!.scrollWidth, h = tree.current!.scrollHeight; setScale(Math.max(0.3, Math.min(1.2, Math.min((view.current!.clientWidth - 16) / w, (view.current!.clientHeight - 16) / h)))); view.current!.scrollTo(0, 0); }); };
  const expandAll = () => setOpen(new Set((nodes ?? []).map((n) => n.id)));
  const collapse = () => setOpen(new Set(roots.map((r) => r.id)));
  function click(n: ChartNode) { if (n.employeeId) openEmployee(n.employeeId); else setContact(n); }

  function Node({ n }: { n: TNode }) {
    const isOpen = open.has(n.id); const total = count(n);
    return (
      <li>
        <button id={'chart-' + n.id} className="org-node" onClick={() => click(n)} data-head={n.head || undefined} data-senior={SENIOR.has(n.type) || undefined} data-hit={hitIds.has(n.id) || undefined} data-ext={n.kind === 'Contact' || undefined} aria-label={`${n.name}, ${n.role ?? n.designation ?? ''}`}>
          <div className="row"><Avatar name={n.name} photo={n.photo} size={36} /><div style={{ minWidth: 0 }}><b>{n.name}</b><small>{n.role ?? n.designation  ?? '—'}</small></div></div>
          {n.department && <small style={{ marginTop: 4 }}>{n.department}</small>}
          {n.manager && <small>↑ {n.manager}</small>}
          {n.email && <small title={n.email}>✉ {n.email}</small>}{n.phone && <small>☎ {n.phone}</small>}
          <div className="dots">{n.head && <Pill tone="ok">Dept head</Pill>}{n.kind === 'Contact' && <Pill>External</Pill>}{n.role && mode === 'project' && n.kind === 'Employee' && <Pill tone="navy">{n.type}</Pill>}{n.projects > 0 && <Pill tone="warn" >{n.projects} project{n.projects > 1 ? 's' : ''}</Pill>}</div>
        </button>
        {n.kids.length > 0 && <button className="org-toggle" aria-expanded={isOpen} aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${n.name}`} onClick={() => { const o = new Set(open); if (isOpen) o.delete(n.id); else o.add(n.id); setOpen(o); }}>{isOpen ? '− collapse' : `+ ${total}`}</button>}
        {isOpen && n.kids.length > 0 && <ul>{n.kids.map((k) => <Node key={k.id} n={k} />)}</ul>}
      </li>
    );
  }
  async function exportXlsx() {
    const by = new Map((nodes ?? []).map((n) => [n.id, n])); const level = (n: ChartNode) => { let d = 0; for (let p = n.parentId; p && d < 40; p = by.get(p)?.parentId ?? null) d++; return d; };
    const ordered: ChartNode[] = []; const walk = (n: TNode) => { ordered.push(n); n.kids.forEach(walk); }; roots.forEach(walk);
    await exportSheets(mode === 'project' ? 'project-hierarchy.xlsx' : 'organization-hierarchy.xlsx', [{ name: 'Hierarchy', columns: [{ header: 'Level', key: 'level', width: 8 }, { header: 'Name', key: 'name' }, { header: mode === 'project' ? 'Project role' : 'Designation', key: 'role' }, { header: 'Department', key: 'department' }, { header: 'Reports to', key: 'manager' }, { header: 'Email', key: 'email' }, { header: 'Phone', key: 'phone' }, { header: 'Projects', key: 'projects', width: 10 }, { header: 'Type', key: 'kind', width: 12 }],
      rows: ordered.map((n) => ({ level: level(n) + 1, name: n.name, role: n.role ?? n.designation, department: n.department, manager: n.parentId ? by.get(n.parentId)?.name : '', email: n.email, phone: n.phone, projects: n.projects, kind: n.kind })) }]);
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="org-chart">
      <div className="org-chart-bar">
        <div className="org-seg" role="group" aria-label="Hierarchy"><button aria-pressed={mode === 'company'} onClick={() => setMode('company')}>Company hierarchy</button><button aria-pressed={mode === 'project'} onClick={() => setMode('project')}>Project hierarchy</button></div>
        {mode === 'company' ? <select className="input-field" style={{ maxWidth: 240 }} aria-label="Company filter" value={customerId} onChange={(e) => setCustomerId(e.target.value)}><option value="">All companies</option>{lk.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          : <select className="input-field" style={{ maxWidth: 280 }} aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        <div className="org-search" style={{ minWidth: 200, maxWidth: 280 }}><Search size={14} /><input className="input-field" placeholder="Find a person…" aria-label="Find a person in the chart" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {hits.length > 0 && <span className="org-muted">{hits.length} found · <button className="org-link" onClick={() => reveal(hits[0]!.id)}>go to first</button></span>}
        <span style={{ flex: 1 }} />
        <button className="btn btn-secondary" aria-label="Zoom out" onClick={() => setScale((s) => Math.max(0.3, +(s - 0.1).toFixed(2)))}><ZoomOut size={14} /></button><span className="org-muted" aria-live="polite">{Math.round(scale * 100)}%</span>
        <button className="btn btn-secondary" aria-label="Zoom in" onClick={() => setScale((s) => Math.min(1.6, +(s + 0.1).toFixed(2)))}><ZoomIn size={14} /></button>
        <button className="btn btn-secondary" onClick={fit}><Maximize2 size={14} /> Fit</button>
        <button className="btn btn-secondary" onClick={expandAll}>Expand all</button><button className="btn btn-secondary" onClick={collapse}>Collapse</button>
        <button className="btn btn-secondary" onClick={exportXlsx}><Download size={14} /> Excel</button><button className="btn btn-secondary" onClick={() => window.print()}><Printer size={14} /> Print / PDF</button>
      </div>
      {error && <Notice>{error}</Notice>}
      {hits.length > 1 && <div className="org-chart-bar" style={{ maxHeight: 90, overflow: 'auto' }}>{hits.slice(0, 20).map((h) => <button key={h.id} className="org-link" onClick={() => reveal(h.id)}>{h.name}</button>)}</div>}
      <div className="org-print">
        <div className="org-viewport" ref={view}>
          {!nodes ? <Skeleton /> : nodes.length === 0 ? <Empty>{mode === 'project' ? 'This project has no team yet. Build it in Project Hierarchy.' : 'No employees to show. Add employees in the Employee Directory.'}</Empty> : (
            <div className="org-tree" ref={tree} style={{ zoom: scale }}><ul>{roots.length > 1 ? <li><div className="org-node" style={{ cursor: 'default', textAlign: 'center' }}><b>{mode === 'project' ? 'Project team' : 'Organization'}</b><small>{nodes.length} people</small></div><ul>{roots.map((r) => <Node key={r.id} n={r} />)}</ul></li> : roots.map((r) => <Node key={r.id} n={r} />)}</ul></div>)}
        </div>
      </div>
      {contact && <Modal title={contact.name} onClose={() => setContact(null)}><dl className="org-kv" style={{ gridColumn: '1/-1' }}><dt>Role</dt><dd>{contact.role}</dd><dt>Category</dt><dd>{contact.designation ?? '—'}</dd><dt>Email</dt><dd>{contact.email ? <a href={`mailto:${contact.email}`}>{contact.email}</a> : '—'}</dd><dt>Phone</dt><dd>{contact.phone ? <a href={`tel:${contact.phone}`}>{contact.phone}</a> : '—'}</dd><dt>Projects</dt><dd>{contact.projects}</dd></dl></Modal>}
    </div>
  );
}
