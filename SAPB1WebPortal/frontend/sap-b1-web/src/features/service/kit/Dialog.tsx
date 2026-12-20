import { useEffect, useRef, type ReactNode } from 'react';

type Props = { title: string; children: ReactNode; onClose: () => void; busy?: boolean };

/** An in-page modal dialog (replaces the browser's prompt): labelled, closes on Escape or a click outside, returns focus to what opened it, and keeps Tab inside. */
export function Dialog({ title, children, onClose, busy }: Props) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>('textarea,input,select,button:not([data-close])');
    (first ?? box.current)?.focus();
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab' || !box.current) return;
      const items = Array.from(box.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),textarea,input,select')).filter(x => x.offsetParent !== null);
      if (!items.length) return;
      const firstItem = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstItem) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); firstItem.focus(); }
    }
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); opener?.focus?.(); };
  }, [onClose, busy]);
  return (
    <div className="svc-dialog-back" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={box} className="svc-dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <div className="svc-dialog-head"><h3>{title}</h3><button type="button" data-close className="svc-dialog-x" aria-label="Close" disabled={busy} onClick={onClose}>×</button></div>
        {children}
      </div>
    </div>
  );
}
