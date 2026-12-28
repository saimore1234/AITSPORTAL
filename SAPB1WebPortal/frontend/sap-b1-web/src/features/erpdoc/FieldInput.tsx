import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { erp, type MetaField } from '../../api/erp';
import { moduleOfDoctype } from './erpModules';

/** One ERPNext field rendered from its metadata (DocumentField). Link fields search the linked DocType when the portal may read it. */
export default function FieldInput({ f, value, onChange, readOnly, error, parentType }: { f: MetaField; value: unknown; onChange: (v: unknown) => void; readOnly?: boolean; error?: string; parentType?: string }) {
  const id = `f-${f.key}`;
  const dis = readOnly || f.readOnly;
  const v = value == null ? '' : String(value);
  const wide = f.type === 'Text' || f.type === 'Small Text' || f.type === 'Long Text' || f.type === 'Text Editor' || f.type === 'HTML Editor' || f.type === 'Markdown Editor';
  const [opts, setOpts] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);
  const [lookupError, setLookupError] = useState(false);
  const linkable = f.type === 'Link' && (!!parentType || !!moduleOfDoctype(f.options));
  useEffect(() => {
    if (!linkable || !focused || dis) return;
    let live = true;
    const timer = setTimeout(() => {
      const call = parentType
        ? apiClient.get('/erp/link-options', {params:{parent:parentType, field:f.key, table:f.table, q:v}})
            .then(r => r.data.data.names as string[])
        : erp.list(f.options, {columns:['name'], search:v || undefined, start:0, size:8})
            .then(r => r.rows.map(x => x.fields.name));
      call.then(names => { if (live) { setOpts(names); setLookupError(false); } })
        .catch(() => { if (live) { setOpts([]); setLookupError(true); } });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [linkable, focused, dis, parentType, f.key, f.table, f.options, v]);

  let control;
  if (f.type === 'Check') {
    control = <input id={id} type="checkbox" checked={v === '1' || v === 'true' || value === 1 || value === true} disabled={dis} onChange={(e) => onChange(e.target.checked ? 1 : 0)} />;
  } else if (f.type === 'Select') {
    const options = f.options.split('\n').map((o) => o.trim()).filter(Boolean);
    control = <select id={id} className="input-field" value={v} disabled={dis} onChange={(e) => onChange(e.target.value)}><option value="" />{options.map((o) => <option key={o}>{o}</option>)}</select>;
  } else if (wide) {
    control = <textarea id={id} className="input-field" rows={3} value={v} disabled={dis} onChange={(e) => onChange(e.target.value)} />;
  } else {
    const type = f.type === 'Date' ? 'date' : f.type === 'Datetime' ? 'datetime-local' : f.type === 'Time' ? 'time' : 'text';
    const numeric = ['Int', 'Float', 'Currency', 'Percent', 'Rating'].includes(f.type);
    control = (
      <>
        <input id={id} className="input-field" type={type} inputMode={numeric ? 'decimal' : undefined} value={f.type === 'Date' ? v.slice(0, 10) : f.type === 'Datetime' ? v.replace(' ', 'T').slice(0, 16) : v}
          list={linkable ? `${id}-l` : undefined} disabled={dis} aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-e` : undefined}
          onFocus={() => setFocused(true)} onChange={(e) => onChange(e.target.value)} />
        {linkable && lookupError && <small className="ed-muted">Suggestions unavailable. Enter the exact ERPNext name.</small>}
        {linkable && <datalist id={`${id}-l`}>{opts.map((o) => <option key={o} value={o} />)}</datalist>}
      </>
    );
  }
  return (
    <div className="ed-field" data-wide={wide || undefined} data-check={f.type === 'Check' || undefined}>
      <label htmlFor={id}>{f.label}{f.required && <span className="ed-req" aria-label="required"> *</span>}{f.custom && <em title="Custom field from your ERPNext">custom</em>}</label>
      {control}
      {error && <small id={`${id}-e`} className="ed-err">{error}</small>}
    </div>
  );
}
