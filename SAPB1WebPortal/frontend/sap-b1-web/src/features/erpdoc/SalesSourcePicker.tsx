import { useEffect, useState } from 'react';
import { erp, erpError } from '../../api/erp';

const sources: Record<string, string[]> = {
  'Sales Order': ['Quotation'],
  'Delivery Note': ['Sales Order'],
  'Sales Invoice': ['Sales Order', 'Delivery Note'],
};

export default function SalesSourcePicker({ doctype, returnDocument, onMapped }: {
  doctype: string; returnDocument: boolean;
  onMapped: (fields: Record<string, unknown>, source: string) => void;
}) {
  const options = doctype === 'Sales Invoice' && returnDocument ? ['Sales Invoice'] : sources[doctype] || [];
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState(options[0] || '');
  const [query, setQuery] = useState('');
  const [names, setNames] = useState<string[]>([]);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!open || !source) return;
    let live = true;
    setLoading(true); setError(''); setNames([]); setSelected('');
    const timer = window.setTimeout(() => {
      erp.list(source, { columns: ['name'], filters: [['docstatus', '=', '1']], search: query, start: 0, size: 30 })
        .then(r => { if (live) setNames(r.rows.map(x => x.fields.name)); })
        .catch(e => { if (live) setError(erpError(e)); })
        .finally(() => { if (live) setLoading(false); });
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [open, source, query]);
  if (!options.length) return null;
  async function apply() {
    if (!selected || !window.confirm('Replace the current form values with the selected document?')) return;
    setBusy(true); setError('');
    try {
      const r = await erp.createFrom(source, selected, returnDocument ? 'Credit Note' : doctype);
      onMapped(r.fields, r.source); setOpen(false);
    } catch (e) { setError(erpError(e)); } finally { setBusy(false); }
  }
  return <div className="ed-source-picker">
    <button type="button" className="doc-secondary" aria-expanded={open} onClick={() => setOpen(v => !v)}>Get Items From</button>
    {open && <div className="ed-source-panel">
      <label>Source type<select className="input" value={source} onChange={e => { setSource(e.target.value); setQuery(''); }}>
        {options.map(s => <option key={s}>{s}</option>)}
      </select></label>
      <label>Search submitted documents<input className="input" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <label>Source document<select className="input" value={selected} disabled={loading} onChange={e => setSelected(e.target.value)}>
        <option value="">{loading ? 'Loading…' : 'Select document'}</option>{names.map(n => <option key={n}>{n}</option>)}
      </select></label>
      <button type="button" className="doc-primary" disabled={!selected || busy} onClick={() => void apply()}>{busy ? 'Loading…' : 'Get items'}</button>
      {!loading && !names.length && !error && <p>No submitted documents found.</p>}
      {error && <p role="alert">{error}</p>}
    </div>}
  </div>;
}
