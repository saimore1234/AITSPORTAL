import { useCallback, useEffect, useState } from 'react';
import { Download, LayoutGrid, List, Mail, Phone, Plus, Upload } from 'lucide-react';
import { org, orgError, type Dept, type Emp, type Project } from './api';
import { Avatar, Confirm, Empty, Field, Notice, Pill, Skeleton, useDebounced } from './ui';
import { useOrg } from './ctx';
import { exportSheets } from './excel';
import { ImportDialog } from './ImportDialog';

const COLS: [string, string][] = [['name', 'Employee'], ['empNo', 'ID'], ['department', 'Department'], ['designation', 'Designation'], ['company', 'Company'], ['type', 'Type']];

export default function Directory() {
  const { lk, changed, openEmployee, editEmployee, bump } = useOrg();
  const [f, setF] = useState({ q: '', customerId: '', departmentId: '', designation: '', managerId: '', projectId: '', type: '', status: '' });
  const dq = useDebounced(f.q); const dd = useDebounced(f.designation);
  const [sort, setSort] = useState('name'); const [desc, setDesc] = useState(false); const [page, setPage] = useState(1); const size = 25;
  const [data, setData] = useState<{ total: number; rows: Emp[] }>(); const [error, setError] = useState(''); const [view, setView] = useState<'table' | 'cards'>('table');
  const [depts, setDepts] = useState<Dept[]>([]); const [projects, setProjects] = useState<Project[]>([]); const [managers, setManagers] = useState<Emp[]>([]);
  const [del, setDel] = useState<Emp | null>(null); const [imp, setImp] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { org.depts().then(setDepts).catch(() => undefined); org.projects().then(setProjects).catch(() => undefined); org.emps({ size: 200 }).then((r) => setManagers(r.rows)).catch(() => undefined); }, [changed]);
  const params = useCallback(() => ({ q: dq || undefined, customerId: f.customerId || undefined, departmentId: f.departmentId || undefined, designation: dd || undefined, managerId: f.managerId || undefined, projectId: f.projectId || undefined, type: f.type || undefined, status: f.status || undefined, sort, desc }), [dq, dd, f.customerId, f.departmentId, f.managerId, f.projectId, f.type, f.status, sort, desc]);
  useEffect(() => { setPage(1); }, [dq, dd, f.customerId, f.departmentId, f.managerId, f.projectId, f.type, f.status]);
  useEffect(() => { let live = true; setData(undefined); org.emps({ ...params(), page, size }).then((r) => live && setData(r)).catch((e) => live && setError(orgError(e))); return () => { live = false; }; }, [params, page, changed]);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const clickSort = (k: string) => { if (sort === k) setDesc(!desc); else { setSort(k); setDesc(false); } };
  async function exportAll() {
    const r = await org.emps({ ...params(), page: 1, size: 200 }); let rows = r.rows; for (let p = 2; rows.length < r.total && p < 30; p++) rows = rows.concat((await org.emps({ ...params(), page: p, size: 200 })).rows);
    await exportSheets('employee-directory.xlsx', [{ name: 'Employees', columns: [['empNo', 'Employee ID'], ['name', 'Full Name'], ['customerName', 'Company'], ['departmentName', 'Department'], ['designation', 'Designation'], ['managerName', 'Reporting Manager'], ['email', 'Email'], ['altEmail', 'Alternate Email'], ['mobile', 'Mobile'], ['altMobile', 'Alternate Contact'], ['location', 'Location'], ['type', 'Employee Type'], ['joinDate', 'Joining Date'], ['status', 'Status'], ['projects', 'Projects']].map(([key, header]) => ({ key, header })), rows: rows.map((e) => ({ ...e, joinDate: e.joinDate?.slice(0, 10), status: e.active ? 'Active' : 'Inactive' })) }]);
  }
  async function remove() { if (!del) return; setBusy(true); try { await org.delEmp(del.id); setDel(null); bump(); } catch (e) { setError(orgError(e)); setDel(null); } finally { setBusy(false); } }
  const pages = data ? Math.max(1, Math.ceil(data.total / size)) : 1;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="org-bar2" role="search">
        <Field label="Search"><input className="input-field" placeholder="Name, ID, email, phone, project…" value={f.q} onChange={(e) => set('q', e.target.value)} aria-label="Search employees" /></Field>
        <Field label="Company"><select className="input-field" value={f.customerId} onChange={(e) => set('customerId', e.target.value)}><option value="">All</option>{lk.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Department"><select className="input-field" value={f.departmentId} onChange={(e) => set('departmentId', e.target.value)}><option value="">All</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
        <Field label="Designation"><input className="input-field" value={f.designation} onChange={(e) => set('designation', e.target.value)} placeholder="Any" /></Field>
        <Field label="Reporting manager"><select className="input-field" value={f.managerId} onChange={(e) => set('managerId', e.target.value)}><option value="">All</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
        <Field label="Project"><select className="input-field" value={f.projectId} onChange={(e) => set('projectId', e.target.value)}><option value="">All</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Type"><select className="input-field" value={f.type} onChange={(e) => set('type', e.target.value)}><option value="">All</option>{lk.empTypes.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Status"><select className="input-field" value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">All</option><option>Active</option><option>Inactive</option></select></Field>
        <button className="btn btn-secondary" onClick={() => setF({ q: '', customerId: '', departmentId: '', designation: '', managerId: '', projectId: '', type: '', status: '' })}>Clear</button>
      </div>
      <div className="org-bar2">
        <div className="org-seg" role="group" aria-label="Layout"><button aria-pressed={view === 'table'} onClick={() => setView('table')}><List size={14} /> Table</button><button aria-pressed={view === 'cards'} onClick={() => setView('cards')}><LayoutGrid size={14} /> Cards</button></div>
        <span className="org-muted">{data ? `${data.total} employee(s)` : ''}</span><span className="grow" />
        <button className="btn btn-secondary" onClick={exportAll}><Download size={14} /> Export Excel</button>
        {lk.manage && <><button className="btn btn-secondary" onClick={() => setImp(true)}><Upload size={14} /> Import</button><button className="btn btn-primary" onClick={() => editEmployee(null)}><Plus size={14} /> Add employee</button></>}
      </div>
      {error && <Notice>{error}</Notice>}
      {!data ? <Skeleton /> : data.rows.length === 0 ? <Empty>No employees match these filters.</Empty> : view === 'cards' ? (
        <div className="org-cards">{data.rows.map((e) => (
          <button key={e.id} className="org-ecard" onClick={() => openEmployee(e.id)} aria-label={`Open ${e.name}`}>
            <div className="row"><Avatar name={e.name} photo={e.photo} size={44} /><div><b>{e.name}</b><small>{e.designation || '—'}</small></div></div>
            <small>{e.departmentName ?? 'No department'}{e.headOf > 0 && ' · Department head'}</small>
            {e.email && <small><Mail size={11} /> {e.email}</small>}{e.mobile && <small><Phone size={11} /> {e.mobile}</small>}
            <small>Reports to: {e.managerName ?? '—'}</small>{e.projects && <small>Projects: {e.projects}</small>}
          </button>))}</div>
      ) : (
        <div className="org-table-wrap"><table className="org-table"><thead><tr>{COLS.map(([k, l]) => <th key={k} aria-sort={sort === k ? (desc ? 'descending' : 'ascending') : 'none'}><button onClick={() => clickSort(k)}>{l}{sort === k ? (desc ? ' ▼' : ' ▲') : ''}</button></th>)}<th>Reports to</th><th>Email</th><th>Phone</th><th>Projects</th><th>Status</th>{lk.manage && <th>Actions</th>}</tr></thead>
          <tbody>{data.rows.map((e) => (
            <tr key={e.id}><td><div className="who"><Avatar name={e.name} photo={e.photo} size={34} /><div><button className="org-link" onClick={() => openEmployee(e.id)}><b>{e.name}</b></button></div></div></td><td>{e.empNo}</td><td>{e.departmentName ?? '—'}</td><td>{e.designation ?? '—'}{e.headOf > 0 && <> <Pill tone="ok">Head</Pill></>}</td><td>{e.customerName ?? '—'}</td><td><Pill tone="navy">{e.type}</Pill></td>
              <td>{e.managerId ? <button className="org-link" onClick={() => openEmployee(e.managerId!)}>{e.managerName}</button> : '—'}</td><td>{e.email ? <a href={`mailto:${e.email}`}>{e.email}</a> : '—'}</td><td>{e.mobile ?? '—'}</td><td style={{ maxWidth: 220, whiteSpace: 'normal' }}>{e.projects ?? '—'}</td><td><Pill tone={e.active ? 'ok' : 'muted'}>{e.active ? 'Active' : 'Inactive'}</Pill></td>
              {lk.manage && <td><div className="org-actions"><button className="btn btn-secondary" onClick={() => editEmployee(e.id)}>Edit</button><button className="btn btn-secondary" onClick={() => setDel(e)}>Delete</button></div></td>}</tr>))}</tbody></table></div>
      )}
      {data && data.total > size && <div className="org-pager"><button className="btn btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {pages}</span><button className="btn btn-secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div>}
      {del && <Confirm title="Delete employee" confirm="Delete" danger busy={busy} onYes={remove} onNo={() => setDel(null)}>Delete {del.name}? They disappear from lists and charts but their history is kept. Refused while people report to them or they head a department.</Confirm>}
      {imp && <ImportDialog kind="employees" title="Import employees" onClose={() => setImp(false)} />}
    </div>
  );
}
