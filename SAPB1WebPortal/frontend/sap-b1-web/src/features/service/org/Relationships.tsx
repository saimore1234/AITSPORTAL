import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { org, orgError, type Contact, type Dept, type Emp, type Project, type Rel } from './api';
import { Confirm, Empty, Field, Modal, Notice, Pill, Skeleton, fmt, fmtTime } from './ui';
import { useOrg } from './ctx';

export default function Relationships() {
  const { lk, changed, bump } = useOrg();
  const [f, setF] = useState({ relType: '', status: 'Active' }); const [rows, setRows] = useState<Rel[]>(); const [error, setError] = useState(''); const [adding, setAdding] = useState(false); const [ending, setEnding] = useState<Rel | null>(null); const [busy, setBusy] = useState(false);
  const [hist, setHist] = useState<Awaited<ReturnType<typeof org.history>>>();
  useEffect(() => { org.rels({ relType: f.relType || undefined, status: f.status || undefined }).then(setRows).catch((e) => setError(orgError(e))); org.history({ take: 40 }).then(setHist).catch(() => undefined); }, [f.relType, f.status, changed]);
  const label = (k: string) => lk.relTypes.find((t) => t.key === k)?.label ?? k;
  async function end() { if (!ending) return; setBusy(true); try { await org.endRel(ending.id); setEnding(null); bump(); } catch (e) { setError(orgError(e)); setEnding(null); } finally { setBusy(false); } }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="org-relationships">
      <div className="org-bar2">
        <Field label="Relationship type"><select className="input-field" value={f.relType} onChange={(e) => setF({ ...f, relType: e.target.value })}><option value="">All</option>{lk.relTypes.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></Field>
        <Field label="Status"><select className="input-field" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">All (with history)</option><option>Active</option><option>Ended</option></select></Field>
        <span className="grow" />{lk.manage && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={14} /> Define relationship</button>}
      </div>
      {error && <Notice>{error}</Notice>}
      {!rows ? <Skeleton /> : rows.length === 0 ? <Empty>No relationships match.</Empty> : (
        <div className="org-table-wrap"><table className="org-table"><thead><tr><th>From</th><th>Relationship</th><th>To</th><th>Effective from</th><th>Effective to</th><th>Status</th><th>Recorded by</th>{lk.manage && <th />}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td><b>{r.fromName ?? `#${r.fromId}`}</b><small className="org-muted" style={{ display: 'block' }}>{r.fromType}</small></td><td><Pill tone="navy">{label(r.relType)}</Pill></td><td><b>{r.toName ?? `#${r.toId}`}</b><small className="org-muted" style={{ display: 'block' }}>{r.toType}{r.projectId ? ` · project #${r.projectId}` : ''}</small></td><td>{fmt(r.startDate)}</td><td>{r.endDate ? fmt(r.endDate) : '—'}</td><td><Pill tone={r.active ? 'ok' : 'muted'}>{r.active ? 'Active' : 'Ended'}</Pill></td><td>{r.createdBy}</td>
            {lk.manage && <td>{r.active && <button className="btn btn-secondary" onClick={() => setEnding(r)}>End</button>}</td>}</tr>)}</tbody></table></div>)}
      <section className="org-card"><h3>Hierarchy change history</h3>{!hist ? <Skeleton /> : hist.length === 0 ? <p className="org-muted">Nothing recorded yet.</p> : <ul className="org-list">{hist.map((h, i) => <li key={i}><span><b>{h.action}</b> — {h.entity} #{h.entityId}<br /><small className="org-muted">{h.detail} · {h.actor}</small></span><small>{fmtTime(h.at)}</small></li>)}</ul>}</section>
      {adding && <RelForm onClose={() => setAdding(false)} />}
      {ending && <Confirm title="End relationship" confirm="End relationship" busy={busy} onYes={end} onNo={() => setEnding(null)}>End “{label(ending.relType)}” between {ending.fromName} and {ending.toName} today? The row stays in the history. Ending a reporting line leaves the person without a manager.</Confirm>}
    </div>
  );
}

function RelForm({ onClose }: { onClose: () => void }) {
  const { lk, bump } = useOrg();
  const [rt, setRt] = useState(lk.relTypes[0]!.key); const t = lk.relTypes.find((x) => x.key === rt)!;
  const [fromType, setFromType] = useState(t.from[0]!); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [project, setProject] = useState(''); const [role, setRole] = useState(''); const [start, setStart] = useState('');
  const [emps, setEmps] = useState<Emp[]>([]); const [cons, setCons] = useState<Contact[]>([]); const [depts, setDepts] = useState<Dept[]>([]); const [projects, setProjects] = useState<Project[]>([]); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { org.emps({ size: 200, status: 'Active' }).then((r) => setEmps(r.rows)); org.contacts({ status: 'Active' }).then(setCons); org.depts({ includeInactive: false }).then(setDepts); org.projects().then(setProjects); }, []);
  useEffect(() => { setFromType(t.from[0]!); setFrom(''); setTo(''); }, [rt]);   // eslint-disable-line react-hooks/exhaustive-deps
  const opts = (type: string) => type === 'Employee' ? emps.map((e) => ({ id: e.id, name: `${e.name}${e.designation ? ' · ' + e.designation : ''}` })) : type === 'Contact' ? cons.map((c) => ({ id: c.id, name: `${c.name} · ${c.category}` })) : type === 'Department' ? depts.map((d) => ({ id: d.id, name: d.name })) : type === 'Project' ? projects.map((p) => ({ id: p.id, name: p.name })) : lk.companies.map((c) => ({ id: c.id, name: c.name }));
  async function save() {
    setBusy(true); setError('');
    try { await org.addRel({ fromType, fromId: Number(from), relType: rt, toType: t.to, toId: Number(to), projectId: project ? Number(project) : null, role: role || null, startDate: start || null }); bump(); onClose(); }
    catch (e) { setError(orgError(e)); } finally { setBusy(false); }
  }
  return (
    <Modal title="Define relationship" onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || !from || !to} onClick={save}>{busy ? 'Saving…' : 'Save relationship'}</button></>}>
      {error && <Notice>{error}</Notice>}
      <Field label="Relationship type *" wide><select className="input-field" value={rt} onChange={(e) => setRt(e.target.value)}>{lk.relTypes.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></Field>
      {t.from.length > 1 && <Field label="From (type)"><select className="input-field" value={fromType} onChange={(e) => { setFromType(e.target.value); setFrom(''); }}>{t.from.map((x) => <option key={x}>{x}</option>)}</select></Field>}
      <Field label={`From — ${fromType} *`}><select className="input-field" value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Choose…</option>{opts(fromType).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
      <Field label={`To — ${t.to} *`}><select className="input-field" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Choose…</option>{opts(t.to).filter((o) => !(t.to === fromType && String(o.id) === from)).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
      {t.needsProject && <Field label="Project *"><select className="input-field" value={project} onChange={(e) => setProject(e.target.value)}><option value="">Choose…</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
      {(rt === 'AssignedToProject' || rt === 'ManagesProject') && <Field label="Role"><select className="input-field" value={role} onChange={(e) => setRole(e.target.value)}><option value="">{rt === 'ManagesProject' ? 'Project Manager' : 'Team Member'}</option>{lk.roles.map((r) => <option key={r}>{r}</option>)}</select></Field>}
      {(rt === 'AssignedToProject' || rt === 'ManagesProject') && <Field label="Effective from"><input className="input-field" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>}
      <p className="org-muted">Reporting, department, head, company and project relationships also update the live structure and close the previous one, so history is kept. Circular reporting lines are refused.</p>
    </Modal>
  );
}
