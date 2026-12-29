import { useState } from 'react';
import type { WorkOrder } from '../execution/api';
import BatchSheetTab from './BatchSheet';
import DistillationSheetTab from './DistillationSheet';
import { confirmLeaveSheet } from './unsaved';

// Sheets belong to the work order and are shared by its operations.
export default function JobCardSheets({ order }: { order: WorkOrder }) {
  const [kind, setKind] = useState<'batch' | 'distillation'>('batch');
  return <section className="space-y-4">
    <p className="text-sm text-ink-secondary">Sheets are maintained once per work order and shared across its job cards. Review the sheet before recording a new revision.</p>
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Manufacturing sheets">
      {(['batch', 'distillation'] as const).map(k => <button key={k} type="button" role="tab" aria-selected={kind === k}
        className={kind === k ? 'btn-primary' : 'btn-secondary'}
        onClick={() => { if (k !== kind && confirmLeaveSheet()) setKind(k); }}>
        {k === 'batch' ? 'Batch Sheet' : 'Distillation Sheet'}
      </button>)}
    </div>
    {kind === 'batch' ? <BatchSheetTab key={order.id} order={order} /> : <DistillationSheetTab key={order.id} order={order} />}
  </section>;
}
