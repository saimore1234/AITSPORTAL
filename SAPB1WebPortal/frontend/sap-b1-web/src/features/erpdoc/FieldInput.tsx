import { useCallback } from 'react';
import { apiClient } from '../../api/client';
import { erp, type MetaField } from '../../api/erp';
import { moduleOfDoctype } from './erpModules';
import { useCreateItemPermission } from './ItemMasterShortcut';
import PortalSelect from './PortalSelect';
import ItemMasterLink from './ItemMasterLink';
import { LookupInput } from './ItemGrid';

/** One AITS Portal field rendered from its metadata (DocumentField). Link fields search the linked DocType when the portal may read it. */
export default function FieldInput({ f, value, onChange, readOnly, error, parentType, dynamicTarget, contactParty, onBlur }: { f: MetaField; value: unknown; onChange: (v: unknown) => void; readOnly?: boolean; error?: string; parentType?: string; dynamicTarget?: string; onBlur?: () => void; contactParty?: { type: string; name: string } }) {
  const id = `f-${f.key}`;
  const dis = readOnly || f.readOnly;
  const createItem = useCreateItemPermission(f.type === 'Link' && f.options === 'Item' && !dis);
  const v = value == null ? '' : String(value);
  const wide = f.type === 'Text' || f.type === 'Small Text' || f.type === 'Long Text' || f.type === 'Text Editor' || f.type === 'HTML Editor' || f.type === 'Markdown Editor';
  const quotationParty = parentType === 'Quotation' && f.key === 'party_name' && f.type === 'Dynamic Link';
  const linkable = (f.type === 'Link' && (!!parentType || !!moduleOfDoctype(f.options))) || quotationParty;
  const lookup = useCallback((q: string) => {
      return parentType
        ? apiClient.get('/erp/link-options', {params:{parent:parentType, field:f.key, table:f.table, q, ...(quotationParty ? {linkType:dynamicTarget} : {}),
            ...(f.key === 'contact_person' && f.options === 'Contact' ? {partyType:contactParty?.type, partyName:contactParty?.name} : {})}})
            .then(r => r.data.data.names as string[])
        : erp.list(f.options, {columns:['name'], search:q || undefined, start:0, size:8})
            .then(r => r.rows.map(x => x.fields.name));
  }, [parentType, f.key, f.table, f.options, quotationParty, dynamicTarget, contactParty?.type, contactParty?.name]);

  let control;
  if (f.type === 'Check') {
    control = <input id={id} type="checkbox" checked={v === '1' || v === 'true' || value === 1 || value === true} disabled={dis} onChange={(e) => onChange(e.target.checked ? 1 : 0)} />;
  } else if (parentType === 'Quotation' && f.key === 'quotation_to') {
    control = <PortalSelect id={id} value={v} options={['Customer', 'Lead']} disabled={dis} onChange={onChange} />;
  } else if (f.type === 'Select') {
    const options = f.options.split('\n').map((o) => o.trim()).filter(Boolean);
    control = <PortalSelect id={id} value={v} options={options} disabled={dis} onChange={onChange} />;
  } else if (linkable) {
    control = <LookupInput col={{key:f.key, label:f.label, lookup}} value={v}
      createItem={createItem} extra={{id, disabled:dis, 'aria-invalid':!!error || undefined}}
      onChange={onChange} />;
  } else if (wide) {
    control = <textarea id={id} autoComplete="off" className="input-field" rows={3} value={v} disabled={dis} onChange={(e) => onChange(e.target.value)} />;
  } else {
    const type = f.type === 'Date' ? 'date' : f.type === 'Datetime' ? 'datetime-local' : f.type === 'Time' ? 'time' : 'text';
    const numeric = ['Int', 'Float', 'Currency', 'Percent', 'Rating'].includes(f.type);
    control = (
      <>
        <input id={id} onBlur={onBlur} autoComplete="off" className="input-field" type={type} inputMode={numeric ? 'decimal' : undefined} value={f.type === 'Date' ? v.slice(0, 10) : f.type === 'Datetime' ? v.replace(' ', 'T').slice(0, 16) : v}
          disabled={dis} aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-e` : undefined}
          onChange={(e) => onChange(e.target.value)} />
      </>
    );
  }
  return (
    <div className="ed-field" data-wide={wide || undefined} data-check={f.type === 'Check' || undefined}>
      {f.type === 'Check' ? <label className="ed-check-label" htmlFor={id}>{control}<span>{f.label}{f.required && <span className="ed-req" aria-label="required"> *</span>}</span></label> : <>
        <label htmlFor={id}>{f.label}{f.required && <span className="ed-req" aria-label="required"> *</span>}</label>
        {f.type === 'Link' && f.options === 'Item' && v
          ? <div className="item-master-field">{control}<ItemMasterLink code={v} /></div> : control}
      </>}
      {error && <small id={`${id}-e`} className="ed-err">{error}</small>}
    </div>
  );
}
