import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { erp, erpError, type Meta, type MetaField } from '../../api/erp';
import { useAuth } from '../../context/AuthContext';
import DocumentLayout, { type DocTab } from './DocumentLayout';
import FieldInput from './FieldInput';
import ItemGrid, { type Col, type Row } from './ItemGrid';
import { Alert, ConfirmDialog, Section, Skeleton } from './ui';
import { fieldVisible } from './fieldVisibility';

type Kind = 'Lead' | 'Company';
type Entry = { id: string; values: Record<string, unknown>; notes: string[]; activities: string[]; links: { type: string; name: string }[] };
const fresh = (): Entry => ({ id: crypto.randomUUID(), values: {}, notes: [], activities: [], links: [] });
const label = (e: Entry) => String(e.values.lead_name || e.values.first_name || e.values.company_name || 'Untitled');
const empty = (v: unknown) => v === undefined || v === null || v === '';

function category(f: MetaField, type: Kind): string {
  const k = f.key;
  if (/^(salutation|first_name|middle_name|last_name|lead_name|gender|job_title|status|lead_type|lead_owner|source|request_type)$/.test(k)) return type === 'Lead' ? 'Lead details' : 'Company details';
  if (/^(email_id|email|mobile_no|phone|phone_ext|whatsapp_no|website)$/.test(k)) return 'Contact information';
  if (/^(company_name|company_size|industry|territory|market_segment|annual_revenue|no_of_employees|customer_name)$/.test(k)) return 'Organization';
  if (/address|contact|billing|shipping/i.test(f.section) || /^(address_line_1|address_line_2|city|state|country|pincode)$/.test(k)) return 'Address & contact';
  if (/account|currency|tax|finance|fiscal|budget/i.test(f.section) || /currency|tax_id|default_bank_account/.test(k)) return 'Accounting';
  if (/print|letter|terms|condition/i.test(f.section)) return 'Print & terms';
  return f.section && f.section !== 'Details' ? f.section : 'Additional details';
}

/** Isolated, browser-tab-only form preview. No save or sync request is made. */
export default function ErpFormLab({ type }: { type: Kind }) {
  const { user } = useAuth();
  const storageKey = 'erp-form-lab:v1:' + JSON.stringify([user?.company, user?.username, type]);
  const [meta, setMeta] = useState<Meta>();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [records, setRecords] = useState<Entry[]>(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey) ?? '[]') as Entry[]; } catch { return []; }
  });
  const [entry, setEntry] = useState<Entry>(fresh);
  const [tab, setTab] = useState('details');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [reset, setReset] = useState(false);
  const [text, setText] = useState('');
  const [linkType, setLinkType] = useState('Opportunity');
  const [linkName, setLinkName] = useState('');

  useEffect(() => {
    let live = true;
    setMeta(undefined); setError('');
    const load = type === 'Lead' ? erp.meta('Lead', attempt > 0) :
      apiClient.get('/erp/lab/company-meta').then(r => r.data.data as Meta);
    load.then(m => {
      if (!live) return;
      setMeta(m);
      const defaults = Object.fromEntries(m.fields.filter(f => !f.table && !f.hidden && !f.readOnly && f.default && f.type !== 'Link' && !/^(today|now|__|:)/i.test(f.default)).map(f => [f.key, f.default]));
      setEntry(e => ({ ...e, values: { ...defaults, ...e.values } }));
    }).catch(e => { if (live) setError(erpError(e)); });
    return () => { live = false; };
  }, [type, attempt]);

  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  function store(next: Entry[]) {
    try { sessionStorage.setItem(storageKey, JSON.stringify(next)); setRecords(next); return true; }
    catch { setMessage('Browser storage is unavailable or full. Nothing was saved.'); return false; }
  }
  function defaults(): Record<string, unknown> {
    return Object.fromEntries((meta?.fields ?? []).filter(f => !f.table && !f.hidden && !f.readOnly && f.default && f.type !== 'Link' && !/^(today|now|__|:)/i.test(f.default)).map(f => [f.key, f.default]));
  }
  function open(next?: Entry) {
    if (dirty && !window.confirm('Discard unsaved changes to this test form?')) return;
    setEntry(next ? structuredClone(next) : { ...fresh(), values: defaults() });
    setErrors({}); setDirty(false); setTab('details'); setText(''); setMessage('');
  }
  function update(next: Entry) { setEntry(next); setDirty(true); setMessage(''); }
  function setVal(key: string, value: unknown) {
    const values = { ...entry.values, [key]: value };
    if (type === 'Lead' && ['salutation', 'first_name', 'middle_name', 'last_name'].includes(key))
      values.lead_name = ['salutation', 'first_name', 'middle_name', 'last_name'].map(k => String(values[k] ?? '').trim()).filter(Boolean).join(' ');
    update({ ...entry, values });
    setErrors(e => { const n = { ...e }; delete n[key]; return n; });
  }
  const fields = useMemo(() => (meta?.fields ?? []).filter(f => !f.table && !f.hidden && fieldVisible(f.dependsOn, entry.values, true)), [meta, entry.values]);
  const groups = useMemo(() => {
    const result = new Map<string, MetaField[]>();
    fields.filter(f => f.type !== 'Table' && f.type !== 'Table MultiSelect').forEach(f => {
      const name = category(f, type); result.set(name, [...(result.get(name) ?? []), f]);
    });
    return result;
  }, [fields, type]);
  const tables = fields.filter(f => f.type === 'Table' || f.type === 'Table MultiSelect');
  function save() {
    const issues: Record<string, string> = {};
    fields.filter(f => f.required && !f.readOnly && f.type !== 'Check' && !f.default).forEach(f => {
      if (empty(entry.values[f.key]) || (Array.isArray(entry.values[f.key]) && !(entry.values[f.key] as unknown[]).length)) issues[f.key] = f.label + ' is required.';
    });
    setErrors(issues);
    if (Object.keys(issues).length) { setTab('details'); setMessage('Complete the required fields before saving.'); return; }
    if (store([...records.filter(r => r.id !== entry.id), structuredClone(entry)])) { setDirty(false); setMessage('Test form saved in this browser tab only.'); }
  }
  function addText(kind: 'notes' | 'activities') {
    if (!text.trim()) return;
    update({ ...entry, [kind]: [...entry[kind], text.trim()] }); setText('');
  }
  const grid = (f: MetaField) => {
    const cols: Col[] = (meta?.fields ?? []).filter(c => c.table === f.key && !c.hidden).map(c => ({
      key: c.key, label: c.label, required: c.required, readOnly: c.readOnly, itemLink: c.type === 'Link' && c.options === 'Item',
      type: ['Int', 'Float', 'Currency', 'Percent', 'Rating'].includes(c.type) ? 'number' : c.type === 'Date' ? 'date' : c.type === 'Check' ? 'check' : c.type === 'Select' ? 'select' : 'text',
      options: c.type === 'Select' ? c.options.split('\n').filter(Boolean) : undefined
    }));
    return <ItemGrid key={f.key} title={f.label} cols={cols} rows={Array.isArray(entry.values[f.key]) ? entry.values[f.key] as Row[] : []}
      readOnly={f.readOnly} newRow={() => ({})} canImport={false} onChange={v => setVal(f.key, v)} />;
  };
  const tabs: DocTab[] = [
    { key: 'details', label: 'Details', content: <>
      {[...groups].map(([section, fs]) => <Section key={section} title={section}>
        <div className="ed-fields">{fs.map(f => <FieldInput key={f.key} f={f} value={entry.values[f.key]} error={errors[f.key]}
          parentType={type === 'Lead' ? 'Lead' : undefined} onChange={v => setVal(f.key, v)} />)}</div>
      </Section>)}
      {tables.map(grid)}
      {!!meta?.unsupported.length && <Section title="Unsupported AITS Portal fields" defaultOpen={false}><ul>{meta.unsupported.map(x => <li key={x}>{x}</li>)}</ul></Section>}
    </> },
    ...(['activities', 'notes'] as const).map(k => ({ key: k, label: k === 'activities' ? 'Activities' : 'Notes', content: <section>
      <p className="ed-muted">Local test entries. Save the form to retain them in this tab.</p>
      <form onSubmit={e => { e.preventDefault(); addText(k); }}>
        <label>{k === 'activities' ? 'New activity' : 'New note'} <input className="input-field" value={text} onChange={e => setText(e.target.value)} /></label>
        <button className="doc-secondary" type="submit" disabled={!text.trim()}>Add</button>
      </form>
      <ul>{entry[k].map((v, i) => <li key={i}>{v}</li>)}</ul>
      {!entry[k].length && <p>No {k} yet.</p>}
    </section> })),
    { key: 'connections', label: 'Connections', content: <section>
      <p className="ed-muted">Add a local reference for testing. This does not create an Linked document.</p>
      <form onSubmit={e => { e.preventDefault(); if (!linkName.trim()) return; update({ ...entry, links: [...entry.links, { type: linkType, name: linkName.trim() }] }); setLinkName(''); }}>
        <select className="input-field" value={linkType} onChange={e => setLinkType(e.target.value)}>
          {['Opportunity', 'Quotation', 'Prospect', 'Company', 'Lead'].map(t => <option key={t}>{t}</option>)}
        </select>
        <input className="input-field" aria-label="Reference name" value={linkName} onChange={e => setLinkName(e.target.value)} />
        <button className="doc-secondary" type="submit" disabled={!linkName.trim()}>Add reference</button>
      </form>
      <ul>{entry.links.map((l, i) => <li key={i}>{l.type} · {l.name}</li>)}</ul>
      {!entry.links.length && <p>No connections yet.</p>}
    </section> }
  ];
  return <><DocumentLayout crumbs={[{ label: 'Home', to: '/' }, { label: 'ERP form testing' }, { label: type }]}
    title={'Test ' + type} status="Portal draft" sync="PortalOnly" tab={tab} onTab={k => { setTab(k); setText(''); }}
    toolbar={<>
      <Link className="doc-secondary" to={type === 'Lead' ? '/erp-lab/companies' : '/erp-lab/leads'}>{type === 'Lead' ? 'Company lab' : 'Lead lab'}</Link>
      <button className="doc-secondary" onClick={() => open()}>New</button>
      <button className="doc-secondary" onClick={() => setReset(true)}>Clear test records</button>
      <button className="doc-primary" disabled={!meta} onClick={save}>Save test form</button>
    </>}
    notice={<>
      <Alert tone="info" role="status">Test workspace · Empty by default. Changes stay in this browser tab. No AITS Portal or production records are written.</Alert>
      {error && <Alert>{error} <button className="doc-secondary" onClick={() => setAttempt(a => a + 1)}>Retry</button></Alert>}
      {message && <Alert tone="info" role="status">{message}</Alert>}
      {records.length > 0 && <label>Saved test forms <select className="input-field" value={records.some(r => r.id === entry.id) ? entry.id : ''} onChange={e => { const r = records.find(x => x.id === e.target.value); if (r) open(r); }}>
        <option value="">Select a test form</option>{records.map(r => <option key={r.id} value={r.id}>{label(r)}</option>)}
      </select></label>}
    </>}
    tabs={meta ? tabs : [{ key: 'details', label: 'Details', content: error ? <p>Form definitions could not be loaded.</p> : <Skeleton /> }]} />
    <ConfirmDialog open={reset} title={'Clear ' + type + ' test forms?'} confirmLabel="Clear test forms" danger onCancel={() => setReset(false)} onConfirm={() => {
      if (store([])) {
        setEntry({ ...fresh(), values: defaults() }); setDirty(false); setErrors({}); setTab('details'); setMessage('Local test forms cleared.');
      }
      setReset(false);
    }}><p>This clears only the {type} test forms in this browser tab. Existing portal and linked records remain unchanged.</p></ConfirmDialog>
  </>;
}
