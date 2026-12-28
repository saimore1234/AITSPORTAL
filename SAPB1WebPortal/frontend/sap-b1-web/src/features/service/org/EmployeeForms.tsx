import { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import { org, orgError, type Emp } from './api';
import { Avatar, Confirm, Drawer, Field, Modal, Notice, Pill, Skeleton, fmt, fmtTime } from './ui';
import { useOrg } from './ctx';

/* eslint-disable @typescript-eslint/no-explicit-any */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That file is not an image.')); i.src = url; });
    const s = Math.min(1, 256 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

const blank = { empNo: '', fullName: '', photo: null as string | null, customerId: '' as number | '', departmentId: '' as number | '', designation: '', reportsToId: '' as number | '', email: '', altEmail: '', mobile: '', altMobile: '', location: '', empType: 'Executive', joinDate: '', active: true, portalUser: '', remarks: '' };

export function EmployeeForm({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { lk, bump } = useOrg();
  const [f, setF] = useState<any>(blank); const [loading, setLoading] = useState(!!id); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [depts, setDepts] = useState<{ id: number; name: string }[]>([]); const [people, setPeople] = useState<Emp[]>([]);
  useEffect(() => {
    org.depts({ includeInactive: false }).then(setDepts).catch(() => undefined);
    org.emps({ size: 200, status: 'Active' }).then((r) => setPeople(r.rows)).catch(() => undefined);
    if (id) org.emp(id).then((d) => { const e = d.employee; setF({ ...blank, ...e, empNo: e.empNo, fullName: e.name, empType: e.type, customerId: e.customerId ?? '', departmentId: e.departmentId ?? '', reportsToId: e.managerId ?? '', joinDate: e.joinDate?.slice(0, 10) ?? '', designation: e.designation ?? '', email: e.email ?? '', altEmail: e.altEmail ?? '', mobile: e.mobile ?? '', altMobile: e.altMobile ?? '', location: e.location ?? '', portalUser: e.portalUser ?? '', remarks: e.remarks ?? '' }); }).catch((e) => setError(orgError(e))).finally(() => setLoading(false));
  }, [id]);
  const set = (k: string, v: unknown) => setF((x: any) => ({ ...x, [k]: v }));
  const n = (v: unknown) => (v === '' ? null : Number(v));
  async function save() {
    setBusy(true); setError('');
    try {
      await org.saveEmp(id, { empNo: f.empNo, fullName: f.fullName, photo: f.photo, customerId: n(f.customerId), departmentId: n(f.departmentId), designation: f.designation, reportsToId: n(f.reportsToId), email: f.email, altEmail: f.altEmail, mobile: f.mobile, altMobile: f.altMobile, location: f.location, empType: f.empType, joinDate: f.joinDate || null, active: f.active, portalUser: f.portalUser, remarks: f.remarks });
      bump(); onClose();
    } catch (e) { setError(orgError(e)); } finally { setBusy(false); }
  }
  return (
    <Modal title={id ? 'Edit employee' : 'Add employee'} wide onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || loading} onClick={save}>{busy ? 'Saving…' : 'Save employee'}</button></>}>
      {error && <Notice>{error}</Notice>}
      {loading ? <Skeleton /> : <>
        <div style={{ gridColumn: '1/-1', display: 'flex', gap: 12, alignItems: 'center' }}>
          <Avatar name={f.fullName || '?'} photo={f.photo} size={56} />
          <label className="btn btn-secondary" style={{ cursor: 'pointer' }}><Camera size={14} /> Profile photo<input type="file" accept="image/*" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (file) try { set('photo', await shrink(file)); } catch (x) { setError(orgError(x)); } }} /></label>
          {f.photo && <button className="org-link" onClick={() => set('photo', null)}>Remove</button>}
        </div>
        <Field label="Employee ID *"><input className="input-field" value={f.empNo} onChange={(e) => set('empNo', e.target.value)} maxLength={30} /></Field>
        <Field label="Full name *"><input className="input-field" value={f.fullName} onChange={(e) => set('fullName', e.target.value)} maxLength={200} /></Field>
        <Field label="Company / branch"><select className="input-field" value={f.customerId} onChange={(e) => set('customerId', e.target.value)}><option value="">—</option>{lk.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Department"><select className="input-field" value={f.departmentId} onChange={(e) => set('departmentId', e.target.value)}><option value="">—</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
        <Field label="Designation"><input className="input-field" value={f.designation} onChange={(e) => set('designation', e.target.value)} /></Field>
        <Field label="Employee type"><select className="input-field" value={f.empType} onChange={(e) => set('empType', e.target.value)}>{lk.empTypes.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Reporting manager"><select className="input-field" value={f.reportsToId} onChange={(e) => set('reportsToId', e.target.value)}><option value="">— none —</option>{people.filter((p) => p.id !== id).map((p) => <option key={p.id} value={p.id}>{p.name}{p.designation ? ` · ${p.designation}` : ''}</option>)}</select></Field>
        <Field label="Official email"><input className="input-field" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Personal / alternate email"><input className="input-field" type="email" value={f.altEmail} onChange={(e) => set('altEmail', e.target.value)} /></Field>
        <Field label="Mobile number"><input className="input-field" value={f.mobile} onChange={(e) => set('mobile', e.target.value)} inputMode="tel" /></Field>
        <Field label="Alternate contact number"><input className="input-field" value={f.altMobile} onChange={(e) => set('altMobile', e.target.value)} inputMode="tel" /></Field>
        <Field label="Location"><input className="input-field" value={f.location} onChange={(e) => set('location', e.target.value)} /></Field>
        <Field label="Joining date"><input className="input-field" type="date" value={f.joinDate} onChange={(e) => set('joinDate', e.target.value)} /></Field>
        <Field label="Portal login (links this person to a user account)"><input className="input-field" value={f.portalUser} onChange={(e) => set('portalUser', e.target.value)} placeholder="optional" /></Field>
        <Field label="Status"><select className="input-field" value={f.active ? 'Active' : 'Inactive'} onChange={(e) => set('active', e.target.value === 'Active')}><option>Active</option><option>Inactive</option></select></Field>
        <Field label="Remarks" wide><textarea className="input-field" rows={2} value={f.remarks} onChange={(e) => set('remarks', e.target.value)} maxLength={1000} /></Field>
      </>}
    </Modal>
  );
}

export function EmployeeDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const { lk, editEmployee, bump, goProject, openEmployee, changed } = useOrg();
  const [d, setD] = useState<any>(); const [error, setError] = useState(''); const [del, setDel] = useState(false); const [busy, setBusy] = useState(false);
  const [mgr, setMgr] = useState(false); const [people, setPeople] = useState<Emp[]>([]); const [newMgr, setNewMgr] = useState('');
  useEffect(() => { setD(undefined); org.emp(id).then(setD).catch((e) => setError(orgError(e))); }, [id, changed]);
  useEffect(() => { if (mgr) org.emps({ size: 200, status: 'Active' }).then((r) => setPeople(r.rows)).catch(() => undefined); }, [mgr]);
  const e = d?.employee;
  async function remove() { setBusy(true); try { await org.delEmp(id); bump(); onClose(); } catch (x) { setError(orgError(x)); setDel(false); } finally { setBusy(false); } }
  async function reassign() { setBusy(true); setError(''); try { await org.reassign(id, newMgr ? Number(newMgr) : null); setMgr(false); bump(); } catch (x) { setError(orgError(x)); } finally { setBusy(false); } }
  return (
    <Drawer title="Employee profile" onClose={onClose}>
      {error && <Notice>{error}</Notice>}
      {!e && !error && <Skeleton />}
      {e && <>
        <div className="org-prof"><Avatar name={e.name} photo={e.photo} size={64} /><div><h3>{e.name}</h3><p>{e.designation || '—'} · {e.departmentName || 'No department'}</p><p><Pill tone="navy">{e.type}</Pill> {!e.active && <Pill tone="bad">Inactive</Pill>} {d.headOf.length > 0 && <Pill tone="ok">Head of {d.headOf.map((h: any) => h.name).join(', ')}</Pill>}</p></div></div>
        {lk.manage && <div className="org-actions"><button className="btn btn-secondary" onClick={() => editEmployee(id)}>Edit</button><button className="btn btn-secondary" onClick={() => { setMgr(true); setNewMgr(e.managerId ?? ''); }}>Reassign manager</button><button className="btn btn-secondary" onClick={() => setDel(true)}>Delete</button></div>}
        {mgr && <div className="org-card"><Field label="New reporting manager"><select className="input-field" value={newMgr} onChange={(x) => setNewMgr(x.target.value)}><option value="">— none —</option>{people.filter((p) => p.id !== id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><div className="org-actions" style={{ marginTop: 8 }}><button className="btn btn-primary" disabled={busy} onClick={reassign}>Apply</button><button className="btn btn-secondary" onClick={() => setMgr(false)}>Cancel</button></div></div>}
        <section className="org-sec"><h4>Contact</h4><dl className="org-kv"><dt>Employee ID</dt><dd>{e.empNo}</dd><dt>Email</dt><dd>{e.email ? <a href={`mailto:${e.email}`}>{e.email}</a> : '—'}</dd><dt>Alt. email</dt><dd>{e.altEmail || '—'}</dd><dt>Mobile</dt><dd>{e.mobile ? <a href={`tel:${e.mobile}`}>{e.mobile}</a> : '—'}</dd><dt>Alt. contact</dt><dd>{e.altMobile || '—'}</dd><dt>Location</dt><dd>{e.location || '—'}</dd><dt>Company</dt><dd>{e.customerName || '—'}</dd><dt>Joined</dt><dd>{fmt(e.joinDate)}</dd>{e.remarks && <><dt>Remarks</dt><dd>{e.remarks}</dd></>}</dl></section>
        <section className="org-sec"><h4>Reporting line</h4>{d.chain.length === 0 ? <p className="org-muted">Top of the reporting line (reports to nobody).</p> : <div className="org-chain">{[...d.chain].reverse().map((c: any) => <span key={c.id}><button className="org-link" onClick={() => openEmployee(c.id)}>{c.name}</button> <i>›</i></span>)}<b>{e.name}</b></div>}
          {d.reports.length > 0 && <><h4 style={{ marginTop: 10 }}>Direct reports ({d.reports.length})</h4><ul className="org-list">{d.reports.map((r: any) => <li key={r.id}><button className="org-link" onClick={() => openEmployee(r.id)}>{r.name}</button><span className="org-muted">{r.designation}</span></li>)}</ul></>}</section>
        <section className="org-sec"><h4>Projects ({d.projects.filter((p: any) => p.active).length} active)</h4>{d.projects.length === 0 ? <p className="org-muted">Not assigned to any project.</p> : <ul className="org-list">{d.projects.map((p: any) => <li key={p.id}><span><button className="org-link" onClick={() => goProject(p.projectId)}>{p.project}</button><br /><small>{p.role}{p.under ? ` · under ${p.under}` : ''} · {fmt(p.startDate)}{p.endDate ? ` → ${fmt(p.endDate)}` : ''}</small></span><Pill tone={p.active ? 'ok' : 'muted'}>{p.active ? 'Active' : 'Ended'}</Pill></li>)}</ul>}</section>
        <section className="org-sec"><h4>Relationships</h4>{d.relationships.length === 0 ? <p className="org-muted">None recorded.</p> : <ul className="org-list">{d.relationships.map((r: any) => <li key={r.id}><span>{r.fromName} <b>{lk.relTypes.find((t) => t.key === r.relType)?.label ?? r.relType}</b> {r.toName}<br /><small>{fmt(r.startDate)}{r.endDate ? ` → ${fmt(r.endDate)}` : ' → now'}</small></span><Pill tone={r.active ? 'ok' : 'muted'}>{r.active ? 'Current' : 'Past'}</Pill></li>)}</ul>}</section>
        <section className="org-sec"><h4>Change history</h4>{d.history.length === 0 ? <p className="org-muted">No changes recorded.</p> : <ul className="org-list">{d.history.slice(0, 12).map((h: any, i: number) => <li key={i}><span>{h.action}<br /><small>{h.detail} · {h.actor}</small></span><small>{fmtTime(h.at)}</small></li>)}</ul>}</section>
      </>}
      {del && <Confirm title="Delete employee" confirm="Delete" danger busy={busy} onYes={remove} onNo={() => setDel(false)}>Delete {e?.name}? They disappear from lists and charts but their history is kept. This is refused while people still report to them.</Confirm>}
    </Drawer>
  );
}
