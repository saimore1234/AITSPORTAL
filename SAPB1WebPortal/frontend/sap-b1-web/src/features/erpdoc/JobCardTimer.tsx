import { useEffect, useRef, useState } from 'react';

import './job-card-timer.css';
import { erpError } from '../../api/erp';

type Action = 'start' | 'pause' | 'resume' | 'complete' | 'submit';
type Props = {
  name: string; values: Record<string, unknown>; busy: boolean; transferReady: boolean; canUpdate: boolean; canSubmit: boolean;
  onAction: (action: Action, quantity?: number, employees?: string[]) => Promise<void>;
};
const text = (v: unknown) => v == null ? '' : String(v);
const records = (v: unknown): Record<string, unknown>[] => Array.isArray(v) ? v : [];

export default function JobCardTimer({ name, values, busy, transferReady, canUpdate, canSubmit, onAction }: Props) {
  const logs = records(values.time_logs);
  const open = logs.find(r => text(r.from_time) && !text(r.to_time));
  const paused = values.status === 'On Hold';
  const completed = values.status === 'Complete' || values.status === 'Completed';
  const [dialog, setDialog] = useState<Action | null>(null);
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = modal.current;
    if (dialog && el && !el.open) el.showModal();
  }, [dialog]);
  const [qty, setQty] = useState('');
  const [employees, setEmployees] = useState('');
  const [tick, setTick] = useState(Date.now());
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [open]);
  const base = Number(values.total_time_in_mins ?? 0) * 60;
  // AITS Portal stores site-local timestamps. The connected site uses Asia/Kolkata.
  const start = open ? Date.parse(text(open.from_time).replace(' ', 'T') + '+05:30') : NaN;
  const seconds = Math.max(0, Math.floor(base + (Number.isFinite(start) ? (tick - start) / 1000 : 0)));
  const timer = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
  const remaining = Math.max(0, Number(values.for_quantity ?? 0) - Number(values.total_completed_qty ?? 0));
  function show(action: Action) {
    setError(''); setQty(String(remaining)); setEmployees(''); setDialog(action);
  }
  async function run(action: Action) {
    const q = Number(qty);
    if (action === 'complete' && (qty.trim() === '' || !Number.isFinite(q) || q < 0 || q > remaining)) {
      setError('Enter a completed quantity between 0 and the remaining quantity.'); return;
    }
    try {
      await onAction(action, action === 'complete' ? q : undefined,
        action === 'start' || action === 'resume' ? employees.split(',').map(s => s.trim()).filter(Boolean) : undefined);
      setDialog(null);
    } catch (e) { setError(erpError(e) + ' Refresh the card before retrying if the connection was interrupted.'); }
  }
  const assigned = records(values.employee).some(r => text(r.employee));
  return <>
    <strong aria-label="Job elapsed time" style={{ fontVariantNumeric: 'tabular-nums' }}>{timer}</strong>
    {canUpdate && (transferReady || !!open || paused) && (!completed || remaining > 0) && (open ? <>
      <button type="button" className="doc-secondary" disabled={busy} onClick={() => show('pause')}>Pause Job</button>
      <button type="button" className="doc-primary" disabled={busy} onClick={() => show('complete')}>Complete Job</button>
    </> : paused ?
      <button type="button" className="doc-primary" disabled={busy} onClick={() => void run('resume')}>Resume Job</button>
      : (logs.length === 0 || (completed && remaining > 0)) && <button type="button" className="doc-primary" disabled={busy}
        onClick={() => assigned ? void run('start') : show('start')}>Start Job</button>)}
    {canSubmit && transferReady && !open && logs.length > 0 && remaining <= Number(values.process_loss_qty ?? 0) && <button type="button" className="doc-secondary" disabled={busy || !transferReady || !!open || !logs.length || remaining > Number(values.process_loss_qty ?? 0)}
      onClick={() => show('submit')}>Submit</button>}
    {dialog && <dialog ref={modal} className="job-card-action-dialog" aria-labelledby="job-card-dialog-title"
      onCancel={e => { e.preventDefault(); if (!busy) setDialog(null); }}>
      <header><b id="job-card-dialog-title">{dialog === 'complete' ? 'Complete Job' : dialog === 'start' ? 'Assign Job to Employee' : dialog === 'pause' ? 'Pause Job' : 'Submit Job Card'}</b></header>
      <div className="job-card-dialog-body">
        <p className="job-card-dialog-name">{name}</p>
        {dialog === 'complete' && <label>Completed Quantity
          <input autoFocus className="input-field" type="number" min="0" max={remaining} step="any" value={qty} onChange={e => setQty(e.target.value)} />
        </label>}
        {dialog === 'start' && <label>Employee IDs (comma separated)
          <input autoFocus className="input-field" value={employees} onChange={e => setEmployees(e.target.value)} placeholder="Employee ID" />
        </label>}
        {dialog === 'submit' && <p>Submit this Job Card in AITS Portal? The system will validate transferred material, time logs and completed quantity.</p>}
        {dialog === 'pause' && <p>Close the current time log and place this job on hold?</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer>
        <button type="button" className="doc-secondary" disabled={busy} onClick={() => setDialog(null)}>Cancel</button>
        <button type="button" className="doc-primary" disabled={busy} onClick={() => void run(dialog)}>
          {dialog === 'complete' ? 'Complete Job' : dialog === 'start' ? 'Start Job' : dialog === 'pause' ? 'Pause Job' : 'Submit'}
        </button>
      </footer>
    </dialog>}
  </>;
}
