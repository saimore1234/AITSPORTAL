import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

const PALETTE = ['#1e3a8a', '#0f766e', '#7c3aed', '#b45309', '#be123c', '#0369a1', '#4d7c0f', '#a21caf'];
export const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join('');
export function Avatar({ name, photo, size = 40 }: { name: string; photo?: string | null; size?: number }) {
  const c = PALETTE[[...name].reduce((s, ch) => s + ch.charCodeAt(0), 0) % PALETTE.length];
  return photo ? <img className="org-avatar" src={photo} alt={name} style={{ width: size, height: size }} /> : <span className="org-avatar" aria-hidden style={{ width: size, height: size, background: c, fontSize: size * 0.38 }}>{initials(name)}</span>;
}
export const fmt = (d?: string | null) => (d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString() : '—');
export const fmtTime = (d?: string | null) => (d ? new Date(d.endsWith('Z') ? d : d + 'Z').toLocaleString() : '—');

export function Modal({ title, onClose, children, wide, footer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); ref.current?.querySelector<HTMLElement>('input,select,textarea,button')?.focus(); return () => document.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="org-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="org-modal" data-wide={wide || undefined} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header><h2>{title}</h2><button className="org-x" onClick={onClose} aria-label="Close"><X size={18} /></button></header>
        <div className="org-modal-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

export function Confirm({ title, children, confirm, danger, busy, onYes, onNo }: { title: string; children: ReactNode; confirm: string; danger?: boolean; busy?: boolean; onYes: () => void; onNo: () => void }) {
  return <Modal title={title} onClose={onNo} footer={<><button className="btn btn-secondary" onClick={onNo}>Cancel</button><button className={danger ? 'btn org-danger' : 'btn btn-primary'} disabled={busy} onClick={onYes}>{busy ? 'Working…' : confirm}</button></>}><p>{children}</p></Modal>;
}

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
  return <div className="org-scrim org-scrim-r" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><aside className="org-drawer" role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button className="org-x" onClick={onClose} aria-label="Close"><X size={18} /></button></header><div className="org-drawer-body">{children}</div></aside></div>;
}

export function Notice({ tone = 'bad', children }: { tone?: 'bad' | 'ok' | 'warn'; children: ReactNode }) { return <div className={`org-notice org-${tone}`} role={tone === 'bad' ? 'alert' : 'status'}>{children}</div>; }
export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) { return <label className="org-field" data-wide={wide || undefined}><span>{label}</span>{children}</label>; }
export const Pill = ({ children, tone }: { children: ReactNode; tone?: 'ok' | 'warn' | 'bad' | 'navy' | 'muted' }) => <span className={`org-pill org-pill-${tone ?? 'muted'}`}>{children}</span>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="org-empty">{children}</div>;
export function Skeleton() { return <div className="org-skel" aria-busy="true" aria-label="Loading"><i /><i /><i /></div>; }

/** Debounced value, so search boxes do not hit the API on every keystroke. */
export function useDebounced<T>(v: T, ms = 300) { const [d, set] = useState(v); useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v, ms]); return d; }
