import { useEffect, useMemo, useState } from 'react';
import { Building2, Plus, RefreshCw } from 'lucide-react';
import { apiClient } from '../../api/client';
import type { MetaField } from '../../api/erp';
import FieldInput from '../../features/erpdoc/FieldInput';

const base = '/admin/erp/companies';
const identity = ['company_name', 'abbr', 'country', 'default_currency', 'is_group', 'parent_company'];
const message = (e: any) => e?.response?.data?.message || 'Could not reach the portal. Check the connection before retrying.';

// Handle common Frappe visibility expressions without executing server-supplied JavaScript.
function visible(f: MetaField, values: Record<string, unknown>) {
  const d = f.dependsOn?.replace(/^eval:/, '').trim() || '';
  if (d.includes('__islocal')) return false;
  if (!d) return true;
  const eq = d.match(/^doc\.([\w]+)\s*===?\s*["']([^"']*)["']$/);
  if (eq) return String(values[eq[1]] ?? '') === eq[2];
  const simple = d.match(/^(!?)doc\.([\w]+)$/);
  if (simple) return simple[1] ? !values[simple[2]] : !!values[simple[2]];
  return true;
}

function Lookup({ field, value, change }: { field: MetaField; value: unknown; change: (v: unknown) => void }) {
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
  return <div className="ed-field">
    <label htmlFor={'co-' + field.key}>{field.label}{field.required && ' *'}</label>
    <input id={'co-' + field.key} className="input-field" list={'co-list-' + field.key}
      value={String(value ?? '')} onChange={e => change(e.target.value)} />
    <datalist id={'co-list-' + field.key}>{options.map(o => <option key={o} value={o} />)}</datalist>
    {error && <small role="alert">{error}</small>}
  </div>;
}

function ChartSelect({ country, value, change }: { country: string; value: unknown; change: (v: unknown) => void }) {
  const [charts, setCharts] = useState<string[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setCharts([]); setError('');
    if (country) apiClient.get(base + '/charts', { params: { country } })
      .then(r => { if (live) setCharts(r.data.data.names); })
      .catch(e => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [country]);
  return <div className="ed-field"><label htmlFor="co-chart">Chart of accounts template</label>
    <select id="co-chart" className="input-field" value={String(value || '')} onChange={e => change(e.target.value)} disabled={!country}>
      <option value="">ERPNext default</option>{charts.map(c => <option key={c} value={c}>{c}</option>)}
    </select>{error && <small role="alert">{error}</small>}
  </div>;
}

export default function CompanySetup() {
  const [fields, setFields] = useState<MetaField[]>([]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [canCreate, setCanCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [created, setCreated] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [open, setOpen] = useState(false);
  function load() {
    setLoading(true); setError('');
    apiClient.get(base + '/form').then(r => {
      setFields(r.data.data.fields); setCanCreate(r.data.data.canCreate);
    }).catch(e => setError(message(e))).finally(() => setLoading(false));
  }
  useEffect(load, []);
  function reset() {
    const defaults: Record<string, unknown> = {};
    for (const f of fields) {
      if (f.default && !f.default.startsWith('__') && !f.default.startsWith('eval:'))
        defaults[f.key] = f.type === 'Check' ? Number(f.default) || 0 : f.default;
    }
    setValues(defaults); setCreated(''); setError(''); setUncertain(false); setOpen(true);
  }
  const shown = useMemo(() => fields.filter(f => visible(f, values)), [fields, values]);
  const first = identity.map(k => shown.find(f => f.key === k)).filter((f): f is MetaField => !!f);
  const sections = new Map<string, MetaField[]>();
  for (const f of shown.filter(f => !identity.includes(f.key))) {
    const group = sections.get(f.section || 'Additional settings') || [];
    group.push(f); sections.set(f.section || 'Additional settings', group);
  }
  const render = (f: MetaField) => {
    const change = (v: unknown) => setValues(old => ({ ...old, [f.key]: v, ...(f.key === 'country' ? { chart_of_accounts: '' } : {}) }));
    if (f.key === 'chart_of_accounts')
      return <ChartSelect key={f.key} country={String(values.country || '')} value={values[f.key]} change={change} />;
    return ['Country', 'Currency', 'Company'].includes(f.options) && f.type === 'Link'
      ? <Lookup key={f.key} field={f} value={values[f.key]} change={change} />
      : <FieldInput key={f.key} f={f} value={values[f.key]} onChange={change} />;
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || uncertain || !canCreate) return;
    setError('');
    for (const f of shown.filter(f => f.required)) {
      if (values[f.key] == null || String(values[f.key]).trim() === '') {
        setError('Complete ' + f.label + '.'); return;
      }
    }
    setBusy(true);
    const payload = Object.fromEntries(shown.filter(f => values[f.key] !== undefined && values[f.key] !== '')
      .map(f => [f.key, ['Int', 'Float', 'Currency', 'Percent'].includes(f.type) ? Number(values[f.key]) : values[f.key]]));
    try {
      const r = await apiClient.post(base, { fields: payload });
      setCreated(r.data.data.name); setOpen(false);
    } catch (e: any) {
      setError(message(e));
      if (!e.response || e.response.status >= 500) {
        setUncertain(true);
        setError('The outcome is uncertain. Check Companies in ERPNext for this name before creating it again.');
      }
    } finally { setBusy(false); }
  }
  return <section className="erp-panel">
    <div className="erp-strip"><h2><Building2 size={20} /> ERPNext companies</h2>
      {!open && <button type="button" className="btn-primary" disabled={!canCreate || loading} onClick={reset}><Plus size={16} /> Create company</button>}
      <button type="button" className="btn-secondary" disabled={busy || loading || open} onClick={load}><RefreshCw size={16} /> Refresh form</button></div>
    <p>Creates a legal entity on the connected ERPNext site. This does not create a portal login or change the active portal company.</p>
    {loading && <p>Loading ERPNext form…</p>}
    {!loading && !canCreate && <p>Creation requires an enabled ERPNext connection in ReadWrite mode and ERPNext Company create permission.</p>}
    {error && <p role="alert">{error}</p>}
    {created && <p role="status">Company created in ERPNext · {created}</p>}
    {open && <form onSubmit={submit}>
      <fieldset disabled={busy || uncertain}>
        <h3>Company details</h3><div className="erp-grid">{first.map(render)}</div>
        <p>Use a unique abbreviation. ERPNext may create accounts, cost centers and warehouses during setup.</p>
        {[...sections].map(([name, fs]) => <details key={name} className="my-3">
          <summary>{name}</summary><div className="erp-grid">{fs.map(render)}</div>
        </details>)}
        <div className="erp-strip"><button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
          <button type="submit" className="btn-primary">{busy ? 'Creating…' : 'Create in ERPNext'}</button></div>
      </fieldset>
      {uncertain && <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Close after checking ERPNext</button>}
    </form>}
  </section>;
}
