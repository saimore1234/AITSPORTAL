import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
import { org, orgError, type Contact, type Project } from './api';
import { Confirm, Empty, Field, Modal, Notice, Pill, Skeleton, useDebounced } from './ui';
import { useOrg } from './ctx';
import { exportSheets } from './excel';
import { ImportDialog } from './ImportDialog';

export default function ExternalContacts() {
  const { lk, changed, bump } = useOrg();
  const [f, setF] = useState({ q: '', customerId: '', categoryId: '', projectId: '', status: '' }); const dq = useDebounced(f.q);
  const [rows, setRows] = useState<Contact[]>(); const [projects, setProjects] = useState<Project[]>([]); const [error, setError] = useState('');
  const [editing, setEditing] = useState<Contact | 'new' | null>(null); const [del, setDel] = useState<Contact | null>(null); const [busy, setBusy] = useState(false); const [imp, setImp] = useState(false); const [cat, setCat] = useState(false);
  useEffect(() => { org.projects().then(setProjects).catch(() => undefined); }, [changed]);
  const load = useCallback(() => org.contacts({ q: dq || undefined, customerId: f.customerId || undefined, categoryId: f.categoryId || undefined, projectId: f.projectId || undefined, status: f.status || undefined }).then(setRows).catch((e) => setError(orgError(e))), [dq, f.customerId, f.categoryId, f.projectId, f.status]);
  useEffect(() => { void load(); }, [load, changed]);
  const grouped = useMemo(() => { const m = new Map<string, Contact[]>(); (rows ?? []).forEach((c) => m.set(c.customerName ?? 'No company', [...(m.get(c.customerName ?? 'No company') ?? []), c])); return [...m.entries()]; }, [rows]);
  async function remove() { if (!del) return; setBusy(true); try { await org.delContact(del.id); setDel(null); bump(); } catch (e) { setError(orgError(e)); setDel(null); } finally { setBusy(false); } }
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="org-bar2" role="search">
        <Field label="Search"><input className="input-field" value={f.q} onChange={(e) => set('q', e.target.value)} placeholder="Name, email, phone, company" aria-label="Search contacts" /></Field>
        <Field label="Company"><select className="input-field" value={f.customerId} onChange={(e) => set('customerId', e.target.value)}><option value="">All</option>{lk.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Category"><select className="input-field" value={f.categoryId} onChange={(e) => set('categoryId', e.target.value)}><option value="">All</option>{lk.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Project"><select className="input-field" value={f.projectId} onChange={(e) => set('projectId', e.target.value)}><option value="">All</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Status"><select className="input-field" value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">All</option><option>Active</option><option>Inactive</option></select></Field>
        <span className="grow" />
        <button className="btn btn-secondary" onClick={() => exportSheets('external-contacts.xlsx', [{ name: 'External contacts', columns: [['customerName', 'Company'], ['category', 'Category'], ['name', 'Contact Person'], ['designation', 'Designation'], ['email', 'Email'], ['phone', 'Phone'], ['projects', 'Projects'], ['status', 'Status']].map(([key, header]) => ({ key, header })), rows: (rows ?? []).map((c) => ({ ...c, status: c.active ? 'Active' : 'Inactive' })) }])}><Download size={14} /> Export</button>
        {lk.manage && <><button className="btn btn-secondary" onClick={() => setCat(true)}>Categories</button><button className="btn btn-secondary" onClick={() => setImp(true)}><Upload size={14} /> Import</button><button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={14} /> Add contact</button></>}
      </div>
      {error && <Notice>{error}</Notice>}
      {!rows ? <Skeleton /> : rows.length === 0 ? <Empty>No external contacts match.</Empty> : grouped.map(([company, list]) => (
        <section key={company} className="org-card"><h3>{company} <span className="org-pill org-pill-navy">{list.length}</span></h3>
          <div className="org-table-wrap" style={{ border: 0 }}><table className="org-table"><thead><tr><th>Category</th><th>Contact person</th><th>Designation</th><th>Email</th><th>Contact number</th><th>Projects</th><th>Status</th>{lk.manage && <th>Actions</th>}</tr></thead>
            <tbody>{list.map((c) => <tr key={c.id}><td><Pill tone="navy">{c.category}</Pill></td><td><b>{c.name}</b></td><td>{c.designation ?? '—'}</td><td>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : '—'}</td><td>{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : '—'}</td><td style={{ whiteSpace: 'normal', maxWidth: 240 }}>{c.projects ?? '—'}</td><td><Pill tone={c.active ? 'ok' : 'muted'}>{c.active ? 'Active' : 'Inactive'}</Pill></td>
              {lk.manage && <td><div className="org-actions"><button className="btn btn-secondary" onClick={() => setEditing(c)}>Edit</button><button className="btn btn-secondary" onClick={() => setDel(c)}>Delete</button></div></td>}</tr>)}</tbody></table></div></section>))}
      {editing && <ContactForm contact={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {del && <Confirm title="Delete contact" confirm="Delete" danger busy={busy} onYes={remove} onNo={() => setDel(null)}>Delete {del.name}? Their project assignments end today; the history is kept.</Confirm>}
      {imp && <ImportDialog kind="contacts" title="Import external contacts" onClose={() => setImp(false)} />}
      {cat && <Categories onClose={() => setCat(false)} />}
    </div>
  );
}

function ContactForm({ contact, onClose }: { contact: Contact | null; onClose: () => void }) {
  const { lk, bump } = useOrg();
  const [f, setF] = useState({ customerId: contact?.customerId ?? ('' as number | ''), categoryId: contact?.categoryId ?? lk.categories[0]?.id ?? 0, name: contact?.name ?? '', designation: contact?.designation ?? '', email: contact?.email ?? '', phone: contact?.phone ?? '', remarks: contact?.remarks ?? '', active: contact?.active ?? true });
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  async function save() { setBusy(true); setError(''); try { await org.saveContact(contact?.id ?? null, { ...f, customerId: f.customerId === '' ? null : Number(f.customerId), categoryId: Number(f.categoryId) }); bump(); onClose(); } catch (e) { setError(orgError(e)); } finally { setBusy(false); } }
  return (
    <Modal title={contact ? 'Edit contact' : 'Add external contact'} onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save contact'}</button></>}>
      {error && <Notice>{error}</Notice>}
      <Field label="Company"><select className="input-field" value={f.customerId} onChange={(e) => set('customerId', e.target.value)}><option value="">—</option>{lk.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Category *"><select className="input-field" value={f.categoryId} onChange={(e) => set('categoryId', e.target.value)}>{lk.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Contact person name *"><input className="input-field" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <Field label="Designation"><input className="input-field" value={f.designation} onChange={(e) => set('designation', e.target.value)} /></Field>
      <Field label="Email"><input className="input-field" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
      <Field label="Contact number"><input className="input-field" value={f.phone} onChange={(e) => set('phone', e.target.value)} inputMode="tel" /></Field>
      <Field label="Status"><select className="input-field" value={f.active ? 'Active' : 'Inactive'} onChange={(e) => set('active', e.target.value === 'Active')}><option>Active</option><option>Inactive</option></select></Field>
      <Field label="Remarks" wide><textarea className="input-field" rows={2} value={f.remarks} onChange={(e) => set('remarks', e.target.value)} /></Field>
    </Modal>
  );
}

function Categories({ onClose }: { onClose: () => void }) {
  const { lk, bump } = useOrg(); const [name, setName] = useState(''); const [error, setError] = useState(''); const [list, setList] = useState(lk.categories);
  const refresh = async () => { const r = await org.lookups(); setList(r.categories); bump(); };
  return (
    <Modal title="Contact categories" onClose={onClose}>
      {error && <Notice>{error}</Notice>}
      <ul className="org-list" style={{ gridColumn: '1/-1' }}>{list.map((c) => <li key={c.id}><span>{c.name} {c.builtin && <Pill>Built-in</Pill>}</span>{!c.builtin && <button className="btn btn-secondary" onClick={async () => { try { await org.delCategory(c.id); await refresh(); } catch (e) { setError(orgError(e)); } }}>Remove</button>}</li>)}</ul>
      <div style={{ gridColumn: '1/-1', display: 'flex', gap: 8 }}><input className="input-field" placeholder="New category, e.g. Site Security" value={name} onChange={(e) => setName(e.target.value)} aria-label="New category name" /><button className="btn btn-primary" disabled={!name.trim()} onClick={async () => { try { await org.addCategory(name.trim()); setName(''); setError(''); await refresh(); } catch (e) { setError(orgError(e)); } }}>Add</button></div>
    </Modal>
  );
}
