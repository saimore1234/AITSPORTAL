import { useEffect, useState } from 'react';
import { erp, erpError } from '../../api/erp';
import JobCardTimer from './JobCardTimer';
import ManufacturingActions from './ManufacturingActions';

type Values = Record<string, unknown>;
type Props = {
  name: string; values: Values; busy: boolean; canUpdate: boolean; canSubmit: boolean;
  onAction: (action: 'start' | 'pause' | 'resume' | 'complete' | 'submit', quantity?: number, employees?: string[]) => Promise<void>;
  onOpen: (r: { doctype: string; source: string; fields: Values }) => void;
  onError: (s: string) => void; onOrder: (name: string) => void;
};
const rows = (v: unknown): Values[] | undefined => Array.isArray(v) ? v : undefined;
export function transferState(card: Values, order: Values): 'ready' | 'pending' | 'unknown' {
  if (Number(order.skip_transfer) === 1) return 'ready';
  const mode = String(order.transfer_material_against ?? '');
  if (mode !== 'Job Card' && mode !== 'Work Order') return 'unknown';
  const items = rows(mode === 'Job Card' ? card.items : order.required_items);
  if (!items) return 'unknown';
  if (items.some(r => r.required_qty == null || r.transferred_qty == null)) return 'unknown';
  return items.every(r => Number(r.transferred_qty) + 0.000001 >= Number(r.required_qty)) ? 'ready' : 'pending';
}

export default function JobCardWorkflow({ name, values, busy, canUpdate, canSubmit, onAction, onOpen, onError, onOrder }: Props) {
  const orderName = String(values.work_order ?? '');
  const [order, setOrder] = useState<Values>();
  const [failure, setFailure] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setOrder(undefined); setFailure('');
    if (orderName) erp.doc('Work Order', orderName).then(d => { if (active) setOrder(d.doc); })
      .catch(e => { if (active) setFailure(erpError(e)); });
    return () => { active = false; };
  }, [orderName, revision]);
  const state = order ? transferState(values, order) : 'unknown';
  return <div className="job-card-workflow">
    {state === 'pending' && order?.transfer_material_against === 'Job Card' &&
      <ManufacturingActions doctype="Job Card" name={name} busy={busy} transferOnly onOpen={onOpen} onError={onError} />}
    {state === 'pending' && order?.transfer_material_against === 'Work Order' &&
      <button type="button" className="doc-secondary" onClick={() => onOrder(orderName)}>Open Work Order to transfer</button>}
    <JobCardTimer name={name} values={values} busy={busy} canUpdate={canUpdate} canSubmit={canSubmit}
      transferReady={state === 'ready'} onAction={onAction} />
    <span className="job-card-clock-status" title={failure || undefined}>
      {state === 'ready' ? 'Materials ready' : state === 'pending' ? 'Material transfer pending' : failure ? 'Transfer check failed' : 'Checking material transfer'}
    </span>
    {state === 'unknown' && <button type="button" className="doc-secondary" onClick={() => setRevision(r => r + 1)}>Recheck</button>}
  </div>;
}
