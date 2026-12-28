import { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
import { org, orgError, type Contact, type Emp, type Member, type Project } from './api';
import { Avatar, Confirm, Empty, Field, Modal, Notice, Pill, Skeleton, fmt, useDebounced } from './ui';
import { useOrg } from './ctx';
import { exportSheets } from './excel';
import { ImportDialog } from './ImportDialog';

const statusTone = (s: string) => (/clos|complet|cancel/i.test(s) ? 'muted' : /hold/i.test(s) ? 'warn' : 'ok') as 'muted' | 'warn' | 'ok';

export default function ProjectHierarchy({ focus }: { focus?: number }) {
  const { lk, changed, bump, openEmployee } = useOrg();
  const [q, setQ] = useState(''); const dq = useDebounced(q); const [list, setList] = useState<Project[]>(); const [sel, setSel] = useState<number | undefined>(focus);
  const [detail, setDetail] = useState<{ project: Project; team: Member[]; canManage: boolean }>(); const [history, setHistory] = useState(false); const [error, setError] = useState('');
  const [adding, setAdding] = useState(false); const [editing, setEditing] = useState<Member | null>(null); const [ending, setEnding] = useState<Member | null>(null); const [busy, setBusy] = useState(false); const [imp, setImp] = useState(false);
  useEffect(() => { if (focus) setSel(focus); }, [focus]);
  useEffect(() => { org.projects({ q: dq || undefined }).then((p) => { setList(p); setSel((s) => s ?? p[0]?.id); }).catch((e) => setError(orgError(e))); }, [dq, changed]);
  const load = useCallback(() => { if (!sel) { setDetail(undefined); return; } org.project(sel, history).then(setDetail).catch((e) => { setError(orgError(e)); setDetail(undefined); }); }, [sel, history]);
  useEffect(() => { load(); }, [load, changed]);
  const team = detail?.team ?? []; const canManage = !!detail?.canManage;
  const children = (id: number | null) => team.filter((m) => (m.parentId ?? null) === id);
  const nameOf = (id: number | null) => team.find((m) => m.id === id)?.name;
  async function end() { if (!ending) return; setBusy(true); try { await org.endAssign(ending.id); setEnding(null); bump(); } catch (e) { setError(orgError(e)); setEnding(null); } finally { setBusy(false); } }
  async function exportContacts() {
    const all = (await org.projects()); const sheets = [] as Parameters<typeof exportSheets>[1];
    const rows: Record<string, string | number>[] = [];
    for (const p of all) { const d = await org.project(p.id); d.team.forEach((m) => rows.push({ project: p.name, code: p.code, customer: p.customer ?? '', name: m.name, kind: m.kind, role: m.role, designation: m.designation ?? '', email: m.email ?? '', phone: m.phone ?? '', start: m.startDate?.slice(0, 10), under: d.team.find((x) => x.id === m.parentId)?.name ?? '' })); }
    sheets.push({ name: 'Project contacts', columns: [['project', 'Project'], ['code', 'Code'], ['customer', 'Customer'], ['name', 'Name'], ['kind', 'Type'], ['role', 'Role'], ['designation', 'Designation'], ['email', 'Email'], ['phone', 'Phone'], ['start', 'Start'], ['under', 'Reports to']].map(([key, header]) => ({ key, header })), rows });
    await exportSheets('project-contacts.xlsx', sheets);
  }
  function Row({ m, depth }: { m: Member; depth: number }) {
    return (
      <>
        <tr><td style={{ paddingLeft: 10 + depth * 22 }}><div className="who">{depth > 0 && <span aria-hidden style={{ color: '#94a3b8' }}>└</span>}<Avatar name={m.name} photo={m.photo} size={32} /><div>{m.employeeId ? <button className="org-link" onClick={() => openEmployee(m.employeeId!)}><b>{m.name}</b></button> : <b>{m.name}</b>}<small className="org-muted" style={{ display: 'block' }}>{m.designation ?? m.category ?? ''}</small></div></div></td>
          <td><Pill tone={/Senior/.test(m.role) ? 'navy' : /Project Manager/.test(m.role) ? 'navy' : m.role === 'Contractor' ? 'warn' : 'muted'}>{m.role}</Pill> {m.kind === 'Contact' && <Pill>External</Pill>}</td>
          <td>{m.email ? <a href={`mailto:${m.email}`}>{m.email}</a> : '—'}</td><td style={{ whiteSpace: "nowrap" }}>{m.phone ?? "—"}</td><td>{fmt(m.startDate)}{m.endDate ? ` → ${fmt(m.endDate)}` : ''}</td><td>{m.projectCount > 1 ? <Pill tone="warn">{m.projectCount} projects</Pill> : '1'}</td>
          <td>{m.active ? <Pill tone="ok">Active</Pill> : <Pill>Ended</Pill>}</td>
          {canManage && <td><div className="org-actions">{m.active && <><button className="btn btn-secondary" onClick={() => setEditing(m)}>Reassign</button><button className="btn btn-secondary" onClick={() => setEnding(m)}>Remove</button></>}</div></td>}</tr>
        {children(m.id).map((c) => <Row key={c.id} m={c} depth={depth + 1} />)}
      </>
    );
  }
  const roots = children(null).concat(team.filter((m) => m.parentId != null && !team.some((x) => x.id === m.parentId)));
  return (
    <div className="org-proj" data-testid="org-projects">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Field label="Search projects"><input className="input-field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or customer" aria-label="Search projects" /></Field>
        <div className="org-proj-list">{!list ? <Skeleton /> : list.length === 0 ? <Empty>No projects found. Projects are created in the Projects module.</Empty> : list.map((p) => (
          <button key={p.id} className="org-proj-item" aria-current={p.id === sel} onClick={() => setSel(p.id)}><b>{p.name}</b><small className="org-muted" style={{ display: 'block' }}>{p.customer ?? '—'}</small>
            <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}><Pill tone={statusTone(p.status)}>{p.status}</Pill><Pill tone="navy">{p.team} team</Pill>{p.contacts > 0 && <Pill>{p.contacts} ext.</Pill>}{!p.seniorPm && !p.pm && <Pill tone="warn">No manager</Pill>}</div></button>))}</div>
        <button className="btn btn-secondary" onClick={exportContacts}><Download size={14} /> Export project-wise contacts</button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
        {error && <Notice>{error}</Notice>}
        {!detail ? (sel ? <Skeleton /> : <Empty>Select a project to see its team.</Empty>) : <>
          <section className="org-card"><div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}><div><h3 style={{ fontSize: 17, margin: 0 }}>{detail.project.name} <Pill tone={statusTone(detail.project.status)}>{detail.project.status}</Pill></h3>
            <p className="org-muted" style={{ margin: '4px 0 0' }}>{detail.project.code} · {detail.project.customer ?? 'No customer'}{detail.project.location ? ` · ${detail.project.location}` : ''} · {fmt(detail.project.startDate)} → {fmt(detail.project.endDate)}</p>
            <p className="org-muted" style={{ margin: '2px 0 0' }}>Senior PM: <b>{detail.project.seniorPm ?? '—'}</b> · Project manager: <b>{detail.project.pm ?? detail.project.manager ?? '—'}</b></p></div>
            <div className="org-actions" style={{ alignSelf: 'flex-start' }}>{canManage && <><button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={14} /> Assign person</button><button className="btn btn-secondary" onClick={() => setImp(true)}><Upload size={14} /> Import</button></>}<label className="org-muted" style={{ display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} /> Show past members</label></div></div></section>
          {team.length === 0 ? <Empty>No team assigned yet.{canManage && ' Use “Assign person” to add the Senior Project Manager first.'}</Empty> : (
            <div className="org-table-wrap"><table className="org-table"><thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Phone</th><th>Period</th><th>On projects</th><th>Status</th>{canManage && <th>Actions</th>}</tr></thead><tbody>{roots.map((m) => <Row key={m.id} m={m} depth={0} />)}</tbody></table></div>)}
        </>}
      </div>
      {adding && detail && <AssignDialog project={detail.project} team={team} onClose={() => setAdding(false)} />}
      {editing && detail && <ReassignDialog member={editing} team={team} nameOf={nameOf} onClose={() => setEditing(null)} />}
      {ending && <Confirm title="Remove from project" confirm="Remove" danger busy={busy} onYes={end} onNo={() => setEnding(null)}>Remove {ending.name} ({ending.role}) from this project? Their record stays; the assignment is ended today and kept in the history.</Confirm>}
      {imp && <ImportDialog kind="assignments" title="Import project assignments" onClose={() => setImp(false)} />}
    </div>
  );
}

function AssignDialog({ project, team, onClose }: { project: Project; team: Member[]; onClose: () => void }) {
  const { lk, bump } = useOrg();
  const [kind, setKind] = useState<'Employee' | 'Contact'>('Employee'); const [emps, setEmps] = useState<Emp[]>([]); const [cons, setCons] = useState<Contact[]>([]);
  const [who, setWho] = useState(''); const [role, setRole] = useState('Team Member'); const [parent, setParent] = useState(''); const [start, setStart] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { org.emps({ size: 200, status: 'Active' }).then((r) => setEmps(r.rows)).catch(() => undefined); org.contacts({ status: 'Active' }).then(setCons).catch(() => undefined); }, []);
  async function save() {
    setBusy(true); setError('');
    try { await org.assign({ projectId: project.id, employeeId: kind === 'Employee' ? Number(who) : null, contactId: kind === 'Contact' ? Number(who) : null, role, parentAssignmentId: parent ? Number(parent) : null, startDate: start || null }); bump(); onClose(); }
    catch (e) { setError(orgError(e)); } finally { setBusy(false); }
  }
  return (
    <Modal title={`Assign to ${project.name}`} onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || !who} onClick={save}>{busy ? 'Saving…' : 'Assign'}</button></>}>
      {error && <Notice>{error}</Notice>}
      <Field label="Person type" wide><div className="org-seg" role="group"><button aria-pressed={kind === 'Employee'} onClick={() => { setKind('Employee'); setWho(''); }}>Employee</button><button aria-pressed={kind === 'Contact'} onClick={() => { setKind('Contact'); setWho(''); setRole('Contractor'); }}>External contact</button></div></Field>
      <Field label={kind === 'Employee' ? 'Employee *' : 'External contact *'} wide><select className="input-field" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose…</option>{kind === 'Employee' ? emps.map((e) => <option key={e.id} value={e.id}>{e.name}{e.designation ? ` · ${e.designation}` : ''}</option>) : cons.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.category}{c.customerName ? ` · ${c.customerName}` : ''}</option>)}</select></Field>
      <Field label="Role on this project *"><select className="input-field" value={role} onChange={(e) => setRole(e.target.value)}>{lk.roles.map((r) => <option key={r}>{r}</option>)}</select></Field>
      <Field label="Reports to (within the project)"><select className="input-field" value={parent} onChange={(e) => setParent(e.target.value)}><option value="">Automatic (by role)</option>{team.filter((m) => m.active && m.employeeId).map((m) => <option key={m.id} value={m.id}>{m.name} · {m.role}</option>)}</select></Field>
      <Field label="Start date"><input className="input-field" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
      <p className="org-muted">The same person can be assigned to any number of projects; no duplicate record is created.</p>
    </Modal>
  );
}

function ReassignDialog({ member, team, nameOf, onClose }: { member: Member; team: Member[]; nameOf: (id: number | null) => string | undefined; onClose: () => void }) {
  const { lk, bump } = useOrg();
  const [role, setRole] = useState(member.role); const [parent, setParent] = useState(member.parentId ? String(member.parentId) : ''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function save() { setBusy(true); try { await org.editAssign(member.id, { role, parentAssignmentId: parent ? Number(parent) : null }); bump(); onClose(); } catch (e) { setError(orgError(e)); } finally { setBusy(false); } }
  return (
    <Modal title={`Reassign ${member.name}`} onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>Save</button></>}>
      {error && <Notice>{error}</Notice>}
      <Field label="Role"><select className="input-field" value={role} onChange={(e) => setRole(e.target.value)}>{lk.roles.map((r) => <option key={r}>{r}</option>)}</select></Field>
      <Field label={`Reports to (now: ${nameOf(member.parentId) ?? 'automatic'})`}><select className="input-field" value={parent} onChange={(e) => setParent(e.target.value)}><option value="">Automatic (by role)</option>{team.filter((m) => m.active && m.employeeId && m.id !== member.id).map((m) => <option key={m.id} value={m.id}>{m.name} · {m.role}</option>)}</select></Field>
    </Modal>
  );
}
