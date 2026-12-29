import { useRef, useState } from 'react';

import { createPortal } from 'react-dom';
import { ArrowUpRight } from 'lucide-react';
import { erpDocPath } from './erpModules';

import './StockEntryBatches.css';

import { apiClient } from '../../api/client';

import { erpError } from '../../api/erp';

import type { Row } from './ItemGrid';
import { useAnchoredList } from './useAnchoredList';



type Batch = { batchNo: string; qty: string };



export default function StockEntryBatchField({ row, value, disabled, extra, onChange, allowCreate }: {

  allowCreate?: boolean; row: Row; value: string; disabled?: boolean; extra: Record<string, unknown>; onChange: (value: string) => void;

}) {

  const field = useRef<HTMLInputElement>(null);

  const [batches, setBatches] = useState<Batch[]>([]);

  const [error, setError] = useState('');

  const [loading, setLoading] = useState(false);

  const popup = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState(false);
  const [active, setActive] = useState(-1);
  const position = useAnchoredList(field, popup, opened);

  const [creating, setCreating] = useState(false);

  const [batchId, setBatchId] = useState('');

  const [manufactured, setManufactured] = useState('');

  const [expiry, setExpiry] = useState('');

  const [saving, setSaving] = useState(false);

  const [createError, setCreateError] = useState('');

  const item = String(row.item_code ?? '');

  const warehouse = String(row.s_warehouse || row.source_warehouse || '');

  const canCreate = allowCreate && !!item && !disabled;

  async function open() {

    if (!item || disabled || !field.current) return;

    setOpened(true); setActive(-1);

    setLoading(true); setError(''); setBatches([]);

    try {

      const res = await apiClient.get(warehouse ? '/erp/insights/stock-batches' : '/erp/insights/item-batches',

        { params: warehouse ? { item, warehouse } : { item } });

      setBatches(res.data.data as Batch[]);

    } catch (e) { setError(erpError(e)); }

    finally { setLoading(false); }

  }

  async function createBatch() {

    if (!batchId.trim() || saving) return;

    setSaving(true); setCreateError('');

    try {

      const r = await apiClient.post('/erp/manufacturing/batches', { item, batchId: batchId.trim(), manufacturingDate: manufactured || null, expiryDate: expiry || null });

      const name = String(r.data.data.batchNo ?? '');

      if (!name) throw new Error('Check connection for the batch before retrying.');

      onChange(name); setCreating(false); setBatchId(''); setManufactured(''); setExpiry('');

    } catch (e) { setCreateError(erpError(e)); }

    finally { setSaving(false); }

  }

  const choices = batches.filter(b => !value || b.batchNo.toLowerCase().includes(value.toLowerCase()));

  return <>

    <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
    <input ref={field} className="input-field" style={{ minWidth: 0, width: '100%', flex: '1 1 auto' }} value={value} {...extra} disabled={disabled}

      role="combobox" aria-expanded={opened} autoComplete="off"
      onFocus={() => void open()} onClick={() => { if (!opened) void open(); }}
      onBlur={e => { if (!popup.current?.contains(e.relatedTarget as Node | null)) setOpened(false); }}
      onKeyDown={e => {
        if (e.key === 'Escape') { setOpened(false); e.stopPropagation(); }
        else if (opened && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          e.preventDefault(); e.stopPropagation();
          setActive(i => Math.max(0, Math.min(choices.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
        } else if (opened && e.key === 'Enter' && choices[active]) {
          e.preventDefault(); e.stopPropagation(); onChange(choices[active].batchNo); setOpened(false);
        } else (extra.onKeyDown as ((e: React.KeyboardEvent<HTMLInputElement>) => void) | undefined)?.(e);
      }}
      onChange={e => { onChange(e.target.value); if (!opened) void open(); }} />
    {value.trim() && <a className="item-master-link" href={erpDocPath('Batch', value.trim())}
      target="_blank" rel="noopener noreferrer" title={`Open Batch: ${value.trim()}`}
      aria-label={`Open Batch ${value.trim()} in a new tab`}
      onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
      <ArrowUpRight size={15} />
    </a>}
    </div>
    {opened && createPortal(<div ref={popup} className="portal-select-list" role="listbox"
      style={{ position:'fixed', ...position, display:'flex', flexDirection:'column', padding:5, zIndex:10020 }}
      onMouseDown={e => e.preventDefault()}>
      <div style={{ minHeight: 0, overflowY: 'auto' }}>

        {loading ? <small>Loading batchesâ€¦</small> : error ? <div role="alert"><small>{error}</small><button type="button" onClick={() => void open()}>Retry</button></div> :

          choices.length ? choices.map((b, i) => <button type="button" role="option" aria-selected={value === b.batchNo} key={b.batchNo}
            className="portal-select-option" data-active={active === i} style={{ width:'100%', textAlign:'left', border:0 }}
            onMouseEnter={() => setActive(i)} onClick={() => { onChange(b.batchNo); setOpened(false); }}>
              {b.batchNo}{warehouse ? ' · Available ' + b.qty : ''}</button>) : <small>No matching batches</small>}

      </div>

      <div style={{ borderTop: '1px solid #ddd', paddingTop: 6, marginTop: 6 }}>

        <small>Item: {item}{warehouse ? ' Â· ' + warehouse : ''}</small>

        {canCreate && <button type="button" style={{ display: 'block', padding: 7, border: 0, background: 'transparent', cursor: 'pointer', color: 'inherit' }}

          onClick={() => { setOpened(false); setCreateError(''); setCreating(true); }}>+ Create a new Batch</button>}

      </div>

    </div>, document.body)}

    {creating && createPortal(<div className="batch-overlay">

      <div role="dialog" aria-modal="true" aria-labelledby="batch-dialog-title" className="batch-dialog">

        <header className="batch-dialog-header">

          <div><h2 id="batch-dialog-title">New Batch</h2><p>Create a batch for this item.</p></div>

          <button type="button" className="batch-close" aria-label="Close" disabled={saving} onClick={() => setCreating(false)}>×</button>

        </header>

        <div className="batch-dialog-body">

          <label>Batch ID <span>*</span><input className="input-field" autoFocus maxLength={140} value={batchId} onChange={e => setBatchId(e.target.value)} /></label>

          <label>Item <span>*</span><input className="input-field" value={item} readOnly /></label>

          <div className="batch-date-grid">

            <label>Manufacturing date<input className="input-field" type="date" value={manufactured} onChange={e => setManufactured(e.target.value)} /></label>

            <label>Expiry date<input className="input-field" type="date" value={expiry} onChange={e => setExpiry(e.target.value)} /></label>

          </div>

          {createError && <div className="batch-error" role="alert">{createError}</div>}

        </div>

        <footer className="batch-dialog-footer">

          <button type="button" className="batch-cancel" disabled={saving} onClick={() => setCreating(false)}>Cancel</button>

          <button type="button" className="batch-save" disabled={saving || !batchId.trim()} onClick={() => void createBatch()}>{saving ? 'Creating…' : 'Create batch'}</button>

        </footer>

      </div>

    </div>, document.body)}

  </>;

}

