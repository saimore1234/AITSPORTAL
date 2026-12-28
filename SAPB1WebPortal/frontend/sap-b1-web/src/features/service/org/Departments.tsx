import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
import { org, orgError, type Dept, type Emp } from './api';
import { Confirm, Empty, Field, Modal, Notice, Pill, Skeleton, useDebounced } from './ui';
import { useOrg } from './ctx';
import { exportSheets } from './excel';
import { ImportDialog } from './ImportDialog';

const blank = { code: '', name: '', parentId: '', customerId: '', headEmployeeId: '', email: '', phone: '', location: '', active: true };

export default function Departments() {
  const { lk, changed, bump, openEmployee } = useOrg();
  const [rows, setRows] = useState<Dept[]>(); const [q, setQ] = useState(''); const dq = useDebounced(q); const [error, setError] = useState(''); const [editing, setEditing] = useState<Dept | 'new' | null>(null);
  const [del, setDel] = useState<Dept | null>(null); const [busy, setBusy] = useState(false); const [imp, setImp] = useState(false); const [view, setView] = useState<'tree' | 'list'>('tree');
  const load = useCallback(() => org.depts({ q: dq || undefined }).then(setRows).catch((e) => setError(orgError(e))), [dq]);
  useEffect(() => { void load(); }, [load, changed]);
  const tree = useMemo(() => {
    const by = new Map<number | null, Dept[]>(); (rows ?? []).forEach((d) => by.set(d.parentId, [...(by.get(d.parentId) ?? []), d]));
    const out: { d: Dept; depth: number }[] = []; const walk = (p: number | null, depth: number, seen: Set<number>) => (by.get(p) ?? []).forEach((d) => { if (seen.has(d.id)) return; out.push({ d, depth }); walk(d.id, depth + 1, new Set([...seen, d.id])); });
    walk(null, 0, new Set()); (rows ?? []).filter((d) => !out.some((o) => o.d.id === d.id)).forEach((d) => out.push({ d, depth: 0 }));   // orphans (parent hidden by the search)
    return out;
  }, [rows]);
  async function remove() { if (!del) return; setBusy(true); try { await org.delDept(del.id); setDel(null); bump(); } catch (e) { setError(orgError(e)); setDel(null); } finally { setBusy(false); } }
  async function toggle(d: Dept) { try { await org.saveDept(d.id, { code: d.code, name: d.name, parentId: d.parentId, customerId: d.customerId, headEmployeeId: d.headId, email: d.email, phone: d.phone, location: d.location, active: !d.active }); bump(); } catch (e) { setError(orgError(e)); } }
  const list = view === 'tree' ? tree : (rows ?? []).map((d) => ({ d, depth: 0 }));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="org-bar2">
        <Field label="Search"><input className="input-field" placeholder="Name or code" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search departments" /></Field>
        <div className="org-seg" role="group" aria-label="View"><button aria-pressed={view === 'tree'} onClick={() => setView('tree')}>Tree</button><button aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button></div>
        <span className="grow" />
        <button className="btn btn-secondary" onClick={() => exportSheets('departments.xlsx', [{ name: 'Departments', columns: [{ header: 'Code', key: 'code' }, { header: 'Name', key: 'name' }, { header: 'Parent', key: 'parentName' }, { header: 'Head', key: 'headName' }, { header: 'Company', key: 'customerName' }, { header: 'Email', key: 'email' }, { header: 'Phone', key: 'phone' }, { header: 'Location', key: 'location' }, { header: 'Employees', key: 'employees' }, { header: 'Status', key: 'status' }], rows: (rows ?? []).map((d) => ({ ...d, status: d.active ? 'Active' : 'Inactive' })) }])}><Download size={14} /> Export</button>
        {lk.manage && <><button className="btn btn-secondary" onClick={() => setImp(true)}><Upload size={14} /> Import</button><button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={14} /> Add department</button></>}
      </div>
      {error && <Notice>{error}</Notice>}
      {!rows ? <Skeleton /> : rows.length === 0 ? <Empty>No departments yet.{lk.manage && ' Use “Add department” to create Head Office and its departments.'}</Empty> : (
        <div className="org-table-wrap"><table className="org-table"><thead><tr><th>Department</th><th>Code</th><th>Head</th><th>Employees</th><th>Email</th><th>Contact</th><th>Location</th><th>Status</th>{lk.manage && <th>Actions</th>}</tr></thead>
          <tbody>{list.map(({ d, depth }) => (
            <tr key={d.id}><td style={{ paddingLeft: 10 + depth * 20 }}>{depth > 0 && <span aria-hidden style={{ color: '#94a3b8' }}>└ </span>}<b>{d.name}</b>{d.customerName && <small className="org-muted" style={{ display: 'block' }}>{d.customerName}</small>}</td><td>{d.code}</td>
              <td>{d.headId ? <button className="org-link" onClick={() => openEmployee(d.headId!)}>{d.headName}</button> : <Pill tone="warn">No head</Pill>}</td><td>{d.employees}</td><td>{d.email || '—'}</td><td>{d.phone || '—'}</td><td>{d.location || '—'}</td>
              <td><Pill tone={d.active ? 'ok' : 'muted'}>{d.active ? 'Active' : 'Inactive'}</Pill></td>
              {lk.manage && <td><div className="org-actions"><button className="btn btn-secondary" onClick={() => setEditing(d)}>Edit</button><button className="btn btn-secondary" onClick={() => toggle(d)}>{d.active ? 'Deactivate' : 'Activate'}</button><button className="btn btn-secondary" onClick={() => setDel(d)}>Delete</button></div></td>}</tr>))}</tbody></table></div>)}
      {editing && <DeptForm dept={editing === 'new' ? null : editing} all={rows ?? []} onClose={() => setEditing(null)} />}
      {del && <Confirm title="Delete department" confirm="Delete" danger busy={busy} onYes={remove} onNo={() => setDel(null)}>Delete “{del.name}”? It is hidden from lists but its history is kept. Departments that still have employees or sub-departments cannot be deleted.</Confirm>}
      {imp && <ImportDialog kind="departments" title="Import departments" onClose={() => setImp(false)} />}
    </div>
  );
}

function DeptForm({ dept, all, onClose }: { dept: Dept | null; all: Dept[]; onClose: () => void }) {
  const { lk, bump } = useOrg();
  const [f, setF] = useState<any>(dept ? { ...blank, ...dept, parentId: dept.parentId ?? '', customerId: dept.customerId ?? '', headEmployeeId: dept.headId ?? '' } : blank);   // eslint-disable-line @typescript-eslint/no-explicit-any
  const [people, setPeople] = useState<Emp[]>([]); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { org.emps({ size: 200, status: 'Active' }).then((r) => setPeople(r.rows)).catch(() => undefined); }, []);
  const set = (k: string, v: unknown) => setF((x: any) => ({ ...x, [k]: v }));   // eslint-disable-line @typescript-eslint/no-explicit-any
  const n = (v: unknown) => (v === '' || v == null ? null : Number(v));
  async function save() { setBusy(true); setError(''); try { await org.saveDept(dept?.id ?? null, { code: f.code, name: f.name, parentId: n(f.parentId), customerId: n(f.customerId), headEmployeeId: n(f.headEmployeeId), email: f.email, phone: f.phone, location: f.location, active: f.active }); bump(); onClose(); } catch (e) { setError(orgError(e)); } finally { setBusy(false); } }
  return (
    <Modal title={dept ? 'Edit department' : 'Add department'} onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save department'}</button></>}>
      {error && <Notice>{error}</Notice>}
      <Field label="Department code *"><input className="input-field" value={f.code ?? ''} onChange={(e) => set('code', e.target.value)} maxLength={30} /></Field>
      <Field label="Department name *"><input className="input-field" value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} maxLength={160} /></Field>
      <Field label="Parent department"><select className="input-field" value={f.parentId} onChange={(e) => set('parentId', e.target.value)}><option value="">— top level —</option>{all.filter((d) => d.id !== dept?.id).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
      <Field label="Company / branch"><select className="input-field" value={f.customerId} onChange={(e) => set('customerId', e.target.value)}><option value="">—</option>{lk.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Department head"><select className="input-field" value={f.headEmployeeId} onChange={(e) => set('headEmployeeId', e.target.value)}><option value="">— none —</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <Field label="Email"><input className="input-field" type="email" value={f.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Field>
      <Field label="Contact number"><input className="input-field" value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} inputMode="tel" /></Field>
      <Field label="Location"><input className="input-field" value={f.location ?? ''} onChange={(e) => set('location', e.target.value)} /></Field>
      <Field label="Status"><select className="input-field" value={f.active ? 'Active' : 'Inactive'} onChange={(e) => set('active', e.target.value === 'Active')}><option>Active</option><option>Inactive</option></select></Field>
    </Modal>
  );
}
