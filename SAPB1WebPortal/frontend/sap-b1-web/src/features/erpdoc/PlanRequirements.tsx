import { useRef, useState } from 'react';
import { erp, erpError } from '../../api/erp';

export default function PlanRequirements({ name }: { name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  async function open() {
    dialog.current?.showModal();
    setLoading(true); setError(''); setRows([]);
    try { setRows(await erp.planRequirements(name)); }
    catch (e) { setError(erpError(e)); }
    finally { setLoading(false); }
  }
  const columns = [
    ['item_code', 'Item'], ['item_name', 'Name'], ['warehouse', 'Warehouse'],
    ['required_bom_qty', 'BOM requirement'], ['actual_qty', 'Actual'], ['projected_qty', 'Projected'],
    ['quantity', 'Requested qty'], ['uom', 'UOM'], ['material_request_type', 'Request type'],
  ];
  return <>
    <button type="button" className="doc-secondary" onClick={open}>Check material requirements</button>
    <dialog ref={dialog} style={{ maxWidth: '90vw', maxHeight: '80vh', overflow: 'auto', border: '1px solid #cbd5e1', borderRadius: 12, padding: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20, alignItems: 'center' }}>
        <h2>Material requirements · {name}</h2>
        <button type="button" onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <p>Calculated by AITS Portal from the saved plan. No documents are created.</p>
      {loading ? <p>Calculating…</p> : error ? <p role="alert">{error}</p> : rows.length === 0 ? <p>No material requests are currently required.</p> :
        <div style={{ overflowX: 'auto' }}><table style={{ borderCollapse: 'collapse', textAlign: 'left' }}>
          <thead><tr>{columns.map(([key, label]) => <th key={key} style={{ padding: 8 }}>{label}</th>)}</tr></thead>
          <tbody>{rows.map((row, i) => <tr key={i}>{columns.map(([key]) =>
            <td key={key} style={{ padding: 8, borderTop: '1px solid #e2e8f0' }}>{String(row[key] ?? '—')}</td>)}</tr>)}</tbody>
        </table></div>}
    </dialog>
  </>;
}
