import { useRef, useState } from 'react';
import { erp, erpError } from '../../api/erp';

const actions: Record<string, string[]> = {
  BOM: ['Work Order'],
  'Work Order': ['Material Transfer for Manufacture', 'Material Consumption for Manufacture', 'Manufacture'],
  'Job Card': ['Material Request', 'Stock Entry'],
};

type Preview = { doctype: string; source: string; fields: Record<string, unknown> };

export default function ManufacturingActions({ doctype, name, busy, onOpen, onError, transferAgainst, skipTransfer, hasOperations, transferOnly, finishOnly, finishQuantity, plannedQuantity, producedQuantity, transferredQuantity }: {
  doctype: string; name: string; busy: boolean; transferAgainst?: string; skipTransfer?: boolean; hasOperations?: boolean; transferOnly?: boolean; finishOnly?: boolean; finishQuantity?: number; plannedQuantity?: number; producedQuantity?: number; transferredQuantity?: number; onOpen: (r: Preview) => void; onError: (s: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [action, setAction] = useState('');
  const [qty, setQty] = useState('1');
  const [loading, setLoading] = useState(false);
  const options = (finishOnly ? ['Manufacture'] : (actions[doctype] ?? []).filter(a => !(doctype === 'Work Order' && a === 'Manufacture'))).filter(a => !(doctype === 'Work Order' && a === 'Material Transfer for Manufacture' && (skipTransfer || (transferAgainst === 'Job Card' && hasOperations))));
  if (!options.length) return null;
  function defaultQuantity(selected: string) {
    if (finishOnly) return finishQuantity ?? 0;
    if (doctype !== 'Work Order') return 1;
    if (selected === 'Material Transfer for Manufacture')
      return Math.max(0, (plannedQuantity ?? 0) - (transferredQuantity ?? 0));
    return Math.max(0, (plannedQuantity ?? 0) - (producedQuantity ?? 0));
  }
  function show() {
    const selected = doctype === 'Job Card' ? 'Stock Entry' : options[0];
    setAction(selected);
    setQty(String(defaultQuantity(selected)));
    dialog.current?.showModal();
  }
  async function open() {
    const quantity = doctype === 'BOM' || doctype === 'Work Order' ? Number(qty) : undefined;
    if (quantity !== undefined && (!Number.isFinite(quantity) || quantity <= 0)) {
      onError('Enter a quantity above zero.'); return;
    }
    if (finishOnly && quantity !== undefined && quantity > (finishQuantity ?? 0)) {
      onError('Quantity exceeds the available quantity to finish.'); return;
    }
    setLoading(true);
    try {
      const preview = await erp.manufacturingPreview(doctype, name, action, quantity);
      dialog.current?.close();
      onOpen(preview);
    } catch (e) { dialog.current?.close(); onError(erpError(e)); }
    finally { setLoading(false); }
  }
  return <>
    <button type="button" className={finishOnly ? "doc-primary" : "doc-secondary"} disabled={busy} onClick={show}>
      {finishOnly ? 'Finish' : doctype === 'BOM' ? 'Create Work Order' : doctype === 'Job Card' ? (transferOnly ? 'Create Material Transfer' : 'Create from Job Card') : 'Manufacturing actions'}
    </button>
    <dialog ref={dialog} style={{ color: '#17263c', background: '#fff', border: '1px solid #cbd5e1',
      borderRadius: 12, padding: 24, width: 380, maxWidth: '90vw' }}>
      <h2 style={{ color: '#17263c', fontSize: 20, fontWeight: 600 }}>
        {finishOnly ? 'Finish Work Order' : doctype === 'BOM' ? 'Create Work Order' : 'Create manufacturing draft'}
      </h2>
      <p style={{ margin: '10px 0', color: '#475569' }}>Source: {name}</p>
      {options.length > 1 && !transferOnly && !finishOnly && <fieldset style={{ display: 'grid', gap: 8, margin: '12px 0' }}>
        <legend>Document type</legend>
        {options.map(a => <label key={a} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="radio" name="manufacturing-action" checked={action === a} onChange={() => { setAction(a); setQty(String(defaultQuantity(a))); }} /> {doctype === 'Job Card' && a === 'Stock Entry' ? 'Material Transfer' : a}
        </label>)}
      </fieldset>}
      {(doctype === 'BOM' || doctype === 'Work Order') && <label style={{ display: 'grid', gap: 6, margin: '12px 0' }}>
        {finishOnly ? 'Quantity produced' : 'Quantity'}
        <input type="number" min="0.000001" max={finishOnly ? finishQuantity : undefined} step="any" value={qty} onChange={e => setQty(e.target.value)}
          style={{ border: '1px solid #94a3b8', borderRadius: 6, padding: 8, color: '#17263c', background: '#fff' }} />
      </label>}
      {finishOnly && <p style={{ color: '#475569', fontSize: 13 }}>Enter the actual finished quantity for this entry. The system will calculate the material and finished-item rows.</p>}
      {doctype === 'Work Order' && !finishOnly && transferAgainst === 'Job Card' && hasOperations && <p>For material transfer, open the relevant Job Card from Connections.</p>}
      <p style={{ color: '#475569', fontSize: 13 }}>Review the draft before saving. This action does not submit it.</p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
        <button type="button" className="doc-secondary" disabled={loading} onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" className="doc-primary" disabled={loading || !action} onClick={open}>{loading ? 'Loading…' : 'Open draft'}</button>
      </div>
    </dialog>
  </>;
}
