import { useEffect, useRef, useState } from 'react';
import { erp, erpError, type Meta, type MissingMaster } from '../../api/erp';
import FieldInput from './FieldInput';
import { Section } from './ui';

type Values = Record<string, unknown>;

/** Review one missing master at a time using the same metadata controls as ERP documents. */
export default function MasterRecovery({ masters, busy, onClose, onSaved }: {
  masters: MissingMaster[]; busy: boolean; onClose: () => void; onSaved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [meta, setMeta] = useState<Meta>();
  const [values, setValues] = useState<Values>({});
  const [section, select] = useState('');
  const [error, fail] = useState('');
  const [saving, setSaving] = useState(false);
  const master = masters[0];
  useEffect(() => {
    const el = dialog.current; el?.showModal();
    return () => el?.close();
  }, []);
  useEffect(() => {
    let live = true;
    setMeta(undefined); fail(''); select(''); setValues({});
    Promise.all([erp.masterForm(master), erp.meta(master.doctype), erp.site()]).then(([seed, m, site]) => {
      if (!live) return;
      const defaults: Values = {};
      for (const f of m.fields.filter(f => !f.table && !f.hidden && !f.readOnly)) {
        if (f.key === 'company' && site.externalCompany) defaults[f.key] = site.externalCompany;
        else if (f.default === 'Today') defaults[f.key] = new Date().toLocaleDateString('sv-SE');
        else if (f.default && !f.default.startsWith(':') && !f.default.startsWith('__') && f.default !== 'Now') defaults[f.key] = f.default;
      }
      setValues({ ...defaults, ...seed.fields }); setMeta(m);
    }).catch(e => { if (live) fail(erpError(e)); });
    return () => { live = false; };
  }, [master.doctype, master.code]);
  const fields = (meta?.fields ?? []).filter(f => !f.hidden && !f.readOnly && !f.table && !['Table','Table MultiSelect'].includes(f.type));
  const tables = (meta?.fields ?? []).filter(f => !f.hidden && !f.readOnly && !f.table && ['Table','Table MultiSelect'].includes(f.type));
  const groups = [...new Set([...fields.map(f => f.section || 'Details'), ...tables.map(f => f.section || 'Details')])];
  const active = section || groups[0];
  const change = (key: string, v: unknown) => setValues(old => ({ ...old, [key]: v }));
  async function save() {
    const missing = fields.filter(f => f.required && f.type !== 'Check' && (values[f.key] == null || String(values[f.key]).trim() === '') && !f.default);
    if (missing.length) {
      select(missing[0].section || 'Details'); fail('Complete the required fields: ' + missing.map(f => f.label).join(', ')); return;
    }
    if (!window.confirm('Create ' + master.doctype + ' ' + master.code + ' in the configured AITS Portal site and link it to this portal company?')) return;
    setSaving(true); fail('');
    try {
      const result = await erp.saveMasterForm(master, values);
      if (result.state !== 'Synced') { fail(result.message); return; }
      onSaved();
    } catch (e) { fail(erpError(e)); } finally { setSaving(false); }
  }
  return <dialog ref={dialog} className="ed-recovery" style={{position:'fixed', inset:0, margin:'auto', width:'min(900px, 95vw)', maxHeight:'90vh', overflow:'auto', borderRadius:16, padding:24, color:'var(--ink-primary)', background:'var(--surface, white)'}} onCancel={e => { e.preventDefault(); if (!saving && !busy) onClose(); }}>
    <div className="ed-recovery-inner space-y-4">
      <header><h2>Create {master.doctype} · {master.code}</h2>
        <p>Missing in AITS Portal. Review the prefilled company master and complete required fields.</p></header>
      <div className="document-tabs" role="group" aria-label="Master fields sections">
        {groups.map(g => <button key={g} type="button" aria-pressed={active === g} onClick={() => select(g)}>{g}</button>)}
      </div>
      {!meta && !error && <p>Loading master form…</p>}
      {meta && <div className="space-y-4">
        <div className="ed-fields">{fields.filter(f => (f.section || 'Details') === active).map(f =>
          <FieldInput key={f.key} f={f} parentType={master.doctype} value={values[f.key]} readOnly={saving || busy || (master.doctype === 'Item' && f.key === 'item_code')} onChange={v => change(f.key, v)} />)}</div>
        {tables.filter(f => (f.section || 'Details') === active).map(t => {
          const rows = Array.isArray(values[t.key]) ? values[t.key] as Values[] : [];
          return <Section key={t.key} title={t.label}>
            {rows.map((row, i) => <div key={i} className="ed-fields">
              {(meta.fields ?? []).filter(f => f.table === t.key && !f.hidden && !f.readOnly).map(f =>
                <FieldInput key={f.key} f={f} parentType={master.doctype} value={row[f.key]} readOnly={saving || busy} onChange={v => change(t.key, rows.map((r,j) => i === j ? { ...r, [f.key]: v } : r))} />)}
              <button type="button" disabled={saving || busy} onClick={() => change(t.key, rows.filter((_,j) => j !== i))}>Remove row</button>
            </div>)}
            <button type="button" disabled={saving || busy} onClick={() => change(t.key, [...rows, {}])}>Add row</button>
          </Section>;
        })}
      </div>}
      {error && <div role="alert"><p>{error}</p>
        {!meta && <p>Check the source master or permissions. <a target="_blank" rel="noreferrer"
          href={(master.doctype === 'Customer' ? '/customers/' : master.doctype === 'Supplier' ? '/suppliers/' : '/items/') + encodeURIComponent(master.code)}>
          Open {master.doctype} master in a new tab
        </a> and return here after resolving the issue.</p>}
      </div>}
      <footer><button type="button" className="doc-secondary" disabled={saving || busy} onClick={onClose}>Return to document</button>
        <button type="button" className="doc-primary" disabled={!meta || saving || busy} onClick={() => void save()}>{saving || busy ? 'Working…' : 'Save & Sync master'}</button>
      </footer>
    </div>
  </dialog>;
}
