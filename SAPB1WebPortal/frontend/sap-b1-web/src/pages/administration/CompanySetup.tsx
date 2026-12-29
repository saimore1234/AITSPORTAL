import { useEffect, useMemo, useState } from 'react';
import { Building2, ChevronLeft, ChevronRight, Plus, RefreshCw, Save } from 'lucide-react';
import { apiClient } from '../../api/client';
import type { MetaField } from '../../api/erp';
import FieldInput from '../../features/erpdoc/FieldInput';
import './CompanySetup.css';

const base = '/admin/erp/companies';
const identity = ['company_name', 'abbr', 'custom_erp_code', 'custom_employee_code_starting_from', 'custom_employee_code_ending_at', 'country', 'default_currency', 'is_group', 'parent_company'];
const tabs = ['Details', 'Tax', 'Address & Contact', 'Accounting', 'Inventory', 'Manufacturing', 'HR & Payroll', 'Other settings'];
const message = (e: any) => e?.response?.data?.message || 'Request failed. Check the connection before retrying.';
function tabOf(f: MetaField) {
  if (identity.includes(f.key) || f.section === 'Details') return 'Details';
  if (/tax|gst|epf/i.test(f.section)) return 'Tax';
  if (/address|contact/i.test(f.section)) return 'Address & Contact';
  if (/stock|inventory/i.test(f.section)) return 'Inventory';
  if (/manufactur/i.test(f.section)) return 'Manufacturing';
  if (/hr|payroll|hra/i.test(f.section)) return 'HR & Payroll';
  if (/account|round off|exchange|advance|asset|budget/i.test(f.section)) return 'Accounting';
  return 'Other settings';
}
function visible(f: MetaField, values: Record<string, unknown>) {
  const d = (f.dependsOn || '').replace(/^eval:/, '').trim();
  const eq = d.match(/^doc\.([\w]+)\s*===?\s*["']([^"']*)["']$/);
  if (eq) return String(values[eq[1]] ?? '') === eq[2];
  const simple = d.match(/^(!?)doc\.([\w]+)$/);
  return simple ? (simple[1] ? !values[simple[2]] : !!values[simple[2]]) : !d.includes('__islocal');
}
type CompanyRow = { name: string; abbr: string; country: string; default_currency: string };
type Values = Record<string, unknown>;

function CompanyLink({ field, value, change }: { field: MetaField; value: unknown; change: (v: unknown) => void }) {
  const [options, setOptions] = useState<string[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      apiClient.get(base + '/options', { params: { type: field.options, search: String(value || '') } })
        .then(r => { if (live) { setOptions(r.data.data.names); setError(''); } })
        .catch(e => { if (live) { setOptions([]); setError(message(e)); } });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [field.options, value]);
  return <div className="ed-field"><label htmlFor={'co-' + field.key}>{field.label}{field.required && ' *'}</label>
    <input id={'co-' + field.key} className="input-field" list={'co-list-' + field.key} value={String(value ?? '')} onChange={e => change(e.target.value)} />
    <datalist id={'co-list-' + field.key}>{options.map(o => <option key={o} value={o}/>)}</datalist>
    {error && <small role="alert">{error}</small>}</div>;
}

export default function CompanySetup() {
  const [fields, setFields] = useState<MetaField[]>([]);
  const [values, setValues] = useState<Values>({});
  const [original, setOriginal] = useState<Values>({});
  const [rows, setRows] = useState<CompanyRow[]>([]);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [canCreate, setCanCreate] = useState(false);
  const [mode, setMode] = useState<'list' | 'new' | 'edit'>('list');
  const [name, setName] = useState('');
  const [tab, setTab] = useState('Details');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uncertain, setUncertain] = useState(false);

  async function loadList(p = 0, q = search) {
    setBusy(true); setError('');
    try {
      const [form, list] = await Promise.all([
        apiClient.get(base + '/form'),
        apiClient.get(base, { params: { start: p * 25, search: q } })
      ]);
      setFields(form.data.data.fields); setCanCreate(form.data.data.canCreate);
      setRows(list.data.data.rows); setMore(list.data.data.more); setPage(p); setMode('list');
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => { void loadList(0, ''); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function create() {
    const defaults: Values = {};
    for (const f of fields) if (f.default && !/^(__|eval:)/.test(f.default))
      defaults[f.key] = f.type === 'Check' ? Number(f.default) || 0 : f.default;
    setValues(defaults); setOriginal({}); setName(''); setTab('Details');
    setError(''); setNotice(''); setUncertain(false); setMode('new');
  }
  async function open(n: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await apiClient.get(base + '/' + encodeURIComponent(n));
      setValues(r.data.data.fields); setOriginal(r.data.data.fields);
      setName(n); setTab('Details'); setUncertain(false); setMode('edit');
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  const shown = useMemo(() => fields.filter(f => visible(f, values)), [fields, values]);
  const tabFields = shown.filter(f => tabOf(f) === tab);
  const availableTabs = tabs.filter(t => shown.some(f => tabOf(f) === t));
  function change(k: string, v: unknown) {
    setValues(old => ({ ...old, [k]: v, ...(k === 'country' ? { chart_of_accounts: '' } : {}) }));
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || uncertain || !canCreate) return;
    setError('');
    const missing = shown.find(f => f.required && f.type !== 'Check' && (values[f.key] == null || String(values[f.key]).trim() === ''));
    if (missing) { setTab(tabOf(missing)); setError('Complete ' + missing.label + '.'); return; }
    const payload = Object.fromEntries(shown.filter(f => values[f.key] != null && values[f.key] !== '' &&
      (mode === 'new' || (!['company_name','abbr'].includes(f.key) && values[f.key] !== original[f.key])))
      .map(f => [f.key, ['Int','Float','Currency','Percent'].includes(f.type) ? Number(values[f.key]) : values[f.key]]));
    setBusy(true);
    try {
      if (mode === 'new') await apiClient.post(base, { fields: payload });
      else await apiClient.put(base + '/' + encodeURIComponent(name), { fields: payload });
      setNotice(mode === 'new' ? 'Company created in ERPNext.' : 'Company updated in ERPNext.');
      await loadList(0, '');
    } catch (err: any) {
      setError(message(err));
      if (!err.response || err.response.status >= 500) {
        setUncertain(true);
        setError('Outcome uncertain. Check the company in ERPNext before retrying.');
      }
    } finally { setBusy(false); }
  }
  return <section className="erp-panel company-setup">
    <div className="erp-strip">
      <div><h2><Building2 size={20}/> ERPNext companies</h2><p>Manage legal entities on the connected ERPNext site.</p></div>
      {mode === 'list' ? <>
        <button className="btn-secondary" disabled={busy} onClick={() => void loadList(page)}><RefreshCw size={16}/> Refresh</button>
        <button className="btn-primary" disabled={busy || !canCreate} onClick={create}><Plus size={16}/> Create company</button>
      </> : <button className="btn-secondary" disabled={busy} onClick={() => void loadList(0, '')}>Back to companies</button>}
    </div>
    {error && <p role="alert" className="company-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {mode === 'list' ? <>
      <form className="erp-strip" onSubmit={e => { e.preventDefault(); void loadList(0); }}>
        <input className="input-field" placeholder="Search companies" value={search} onChange={e => setSearch(e.target.value)} />
        <button className="btn-secondary" disabled={busy}>Search</button>
      </form>
      <div className="erp-scroll"><table><thead><tr><th>Company</th><th>Abbreviation</th><th>Country</th><th>Currency</th><th></th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.name}><td>{r.name}</td><td>{r.abbr}</td><td>{r.country}</td><td>{r.default_currency}</td>
          <td><button className="btn-secondary" disabled={busy} onClick={() => void open(r.name)}>Open</button></td></tr>)}</tbody></table></div>
      {!busy && !rows.length && <p>No companies found.</p>}
      <div className="erp-strip"><button className="btn-secondary" disabled={busy || page === 0} onClick={() => void loadList(page-1)}><ChevronLeft size={16}/> Previous</button>
        <span>Page {page+1}</span><button className="btn-secondary" disabled={busy || !more} onClick={() => void loadList(page+1)}>Next <ChevronRight size={16}/></button></div>
    </> : <form onSubmit={save}>
      <h3>{mode === 'new' ? 'New company' : name}</h3>
      <nav className="company-tabs" aria-label="Company settings">{availableTabs.map(t =>
        <button type="button" key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</nav>
      <fieldset disabled={busy || uncertain || !canCreate}>
        <div className="erp-grid company-fields">{tabFields.map(f =>
          f.type === 'Link' && ['Country','Currency','Company'].includes(f.options)
            ? <CompanyLink key={f.key} field={f} value={values[f.key]} change={v => change(f.key, v)} />
            : <FieldInput key={f.key} f={f} value={values[f.key]} readOnly={mode === 'edit' && ['company_name','abbr'].includes(f.key)}
              onChange={v => change(f.key, v)} />)}</div>
        {mode === 'new' && tab === 'Details' && <p>Use a unique abbreviation and complete the required ERP and employee codes. ERPNext may create accounts and warehouses.</p>}
        <div className="erp-strip"><button className="btn-primary" type="submit"><Save size={16}/> {busy ? 'Saving…' : mode === 'new' ? 'Create company' : 'Save changes'}</button></div>
      </fieldset>
    </form>}
    <p>Company creation does not change the active portal company. Configure the connected company separately to use its transactions.</p>
  </section>;
}
