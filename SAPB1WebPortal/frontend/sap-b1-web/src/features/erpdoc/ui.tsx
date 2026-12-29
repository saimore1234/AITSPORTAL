import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, CloudCheck, CloudOff, CloudUpload, TriangleAlert, Loader2, FileClock, X, ShieldCheck } from 'lucide-react';
import './erpdoc.css';

const STATUS_TONE: Record<string, string> = {
  Draft: 'draft', 'Portal draft': 'portal', Submitted: 'ok', Completed: 'ok', Paid: 'ok', Closed: 'ok', 'To Bill': 'warn', 'To Deliver': 'warn', 'To Deliver and Bill': 'warn',
  Overdue: 'bad', Cancelled: 'bad', Stopped: 'bad', Unpaid: 'warn', Return: 'warn', 'Credit Note Issued': 'warn',
};

export function StatusBadge({ status }: { status?: string }) {
  if (!status) return null;
  return <span className="ed-badge" data-tone={STATUS_TONE[status] ?? 'draft'}>{status}</span>;
}

const SYNC: Record<string, { label: string; tone: string; icon: typeof CloudCheck }> = {
  PortalOnly: { label: 'Portal only', tone: 'portal', icon: FileClock },
  Remote: { label: 'Available', tone: 'ok', icon: CloudCheck },
  Pending: { label: 'Waiting to sync', tone: 'warn', icon: CloudUpload },
  Syncing: { label: 'Syncing…', tone: 'warn', icon: Loader2 },
  Synced: { label: 'Synced', tone: 'ok', icon: CloudCheck },
  Failed: { label: 'Sync failed', tone: 'bad', icon: CloudOff },
  Conflict: { label: 'Conflict', tone: 'bad', icon: TriangleAlert },
  Unconfirmed: { label: 'Unconfirmed', tone: 'bad', icon: TriangleAlert },
};

/** The AITS Portal synchronisation badge shown on every document. */
export function SyncBadge({ state, erpName, onClick }: { state?: string; erpName?: string; onClick?: () => void }) {
  const s = SYNC[state ?? 'PortalOnly'] ?? SYNC.PortalOnly;
  const Icon = s.icon;
  const inner = <><Icon size={13} className={state === 'Syncing' ? 'ed-spin' : ''} />{s.label}{erpName ? <b> · {erpName}</b> : null}</>;
  return onClick
    ? <button type="button" className="ed-badge ed-sync" data-tone={s.tone} onClick={onClick} title="Open synchronisation history">{inner}</button>
    : <span className="ed-badge ed-sync" data-tone={s.tone}>{inner}</span>;
}

export function Section({ title, defaultOpen = true, children, hint }: { title: string; defaultOpen?: boolean; children: ReactNode; hint?: string }) {
  const [open, set] = useState(defaultOpen);
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const reveal = (event: Event) => {
      const target = (event as CustomEvent<HTMLElement>).detail;
      if (target && sectionRef.current?.contains(target)) set(true);
    };
    document.addEventListener('ed-reveal-field', reveal);
    return () => document.removeEventListener('ed-reveal-field', reveal);
  }, []);
  return (
    <section ref={sectionRef} className="ed-section" data-open={open}>
      <button type="button" className="ed-section-h" aria-expanded={open} onClick={() => set(!open)}>
        <span>{title}{hint && <small>{hint}</small>}</span><ChevronDown size={16} />
      </button>
      <div className="ed-section-b" hidden={!open}>{children}</div>
    </section>
  );
}

export function Skeleton({ rows = 5 }: { rows?: number }) {
  return <div className="ed-skel" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} style={{ width: `${60 + ((i * 17) % 40)}%` }} />)}</div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="ed-empty"><b>{title}</b>{children && <p>{children}</p>}</div>;
}

export function Alert({ tone = 'bad', children, role = 'alert' }: { tone?: 'bad' | 'ok' | 'warn' | 'info'; children: ReactNode; role?: string }) {
  return <p className="ed-alert" data-tone={tone} role={role}>{children}</p>;
}

/** Accessible modal for consequential actions (submit, resolve conflict, overwrite). */
export function ConfirmDialog({ open, title, children, confirmLabel, danger, busy, onConfirm, onCancel }:
  { open: boolean; title: string; children: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) d.showModal(); else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="ed-dialog" onCancel={(e) => { e.preventDefault(); if (!busy) onCancel(); }} aria-labelledby={titleId}>
      <header className="ed-dialog-head">
        <div className="ed-dialog-icon" data-danger={!!danger}>{danger ? <TriangleAlert size={21} /> : <ShieldCheck size={21} />}</div>
        <div className="ed-dialog-heading"><small>{danger ? 'Confirm action' : 'Confirmation'}</small><h2 id={titleId}>{title}</h2></div>
        <button type="button" className="ed-dialog-close" aria-label="Close dialog" onClick={onCancel} disabled={busy}><X size={18} /></button>
      </header>
      <div className="ed-dialog-body">{children}</div>
      <footer className="ed-dialog-f">
        <button type="button" className="doc-secondary" autoFocus onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className={danger ? 'ed-danger' : 'doc-primary'} onClick={onConfirm} disabled={busy}>{busy ? 'Working�' : confirmLabel}</button>
      </footer>
    </dialog>
  );
}

export const fmtDate = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T00:00:00').toLocaleDateString() : v ? new Date(v.includes('T') || v.endsWith('Z') ? v : v.replace(' ', 'T') + 'Z').toLocaleString() : '—');
export const money = (n: number | undefined | null, cur?: string) => (n == null || Number.isNaN(n) ? '—' : `${cur ? cur + ' ' : ''}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
