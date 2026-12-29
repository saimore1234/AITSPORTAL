import { useEffect, useRef, useState, type ReactNode, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen, PanelBottomOpen, X } from 'lucide-react';
import { StatusBadge, SyncBadge } from './ui';

export type DocTab = { key: string; label: string; badge?: number | string; content: ReactNode; hidden?: boolean };

/**
 * The one document frame every module uses (ERPNext-style): breadcrumbs, title/number/status/sync badge,
 * a sticky right-aligned toolbar, a collapsible left document panel (a bottom sheet on phones) and standard tabs.
 * Only the content of the tabs and the toolbar items differ between documents.
 */
export default function DocumentLayout({ crumbs, title, number, status, sync, erpName, onSyncClick, toolbar, notice, sidebar, tabs, tab, onTab, bottom }: {
  crumbs: { label: string; to?: string }[]; title: string; number?: string; status?: string; sync?: string; erpName?: string; onSyncClick?: () => void;
  toolbar: ReactNode; notice?: ReactNode; sidebar?: ReactNode; tabs: DocTab[]; tab?: string; onTab?: (k: string) => void; bottom?: ReactNode;
}) {
  const visible = tabs.filter((t) => !t.hidden);
  const [own, setOwn] = useState(visible[0]?.key);
  const active = tab ?? own;
  const [open, setOpen] = useState(() => localStorage.getItem('ed-panel') === 'open');
  const [sheet, setSheet] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const pick = (k: string) => { setOwn(k); onTab?.(k); };
  useEffect(() => { localStorage.setItem('ed-panel', open ? 'open' : 'closed'); }, [open]);
  useEffect(() => { if (!sheet) return; const h = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setSheet(false); document.addEventListener('keydown', h); return () => document.removeEventListener('keydown', h); }, [sheet]);

  function key(e: KeyboardEvent) {
    const i = visible.findIndex((t) => t.key === active);
    const go = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? visible.length - 1 : -1;
    if (go < 0) return;
    e.preventDefault();
    const t = visible[(go + visible.length) % visible.length];
    pick(t.key);
    list.current?.querySelector<HTMLElement>(`[data-tab="${t.key}"]`)?.focus();
  }
  const current = visible.find((t) => t.key === active) ?? visible[0];

  return (
    <div className="ed-page ed-document">
      <nav className="ed-crumbs" aria-label="Breadcrumb">
        {crumbs.map((c, i) => <span key={i}>{c.to ? <Link to={c.to}>{c.label}</Link> : c.label}{i < crumbs.length - 1 && <i aria-hidden>›</i>}</span>)}
      </nav>
      <header className="ed-head">
        <div className="ed-title">
          {sidebar && (
            <>
              <button type="button" className="doc-secondary ed-only-wide" aria-label={open ? 'Hide document panel' : 'Show document panel'} aria-pressed={open} onClick={() => setOpen(!open)}>
                {open ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
              </button>
              <button type="button" className="doc-secondary ed-only-narrow" aria-label="Open document panel" onClick={() => setSheet(true)}><PanelBottomOpen size={17} /></button>
            </>
          )}
          <h1>{title}</h1>
          {number && <span className="ed-number">{number}</span>}
          <StatusBadge status={status} />
          <SyncBadge state={sync} erpName={erpName} onClick={onSyncClick} />
        </div>
        <div className="ed-toolbar">{toolbar}</div>
      </header>
      {notice}
      <div className="ed-body" data-panel={sidebar && open ? 'open' : 'closed'}>
        {sidebar && (
          <>
            <aside className="ed-side" aria-label="Document panel" data-sheet={sheet}>
              <button type="button" className="ed-side-x ed-only-narrow" aria-label="Close document panel" onClick={() => setSheet(false)}><X size={18} /></button>
              {sidebar}
            </aside>
            {sheet && <div className="ed-scrim" onClick={() => setSheet(false)} />}
          </>
        )}
        <main className="ed-main">
          <div className="ed-tabs" role="tablist" aria-label="Document sections" ref={list} onKeyDown={key}>
            {visible.map((t) => (
              <button key={t.key} type="button" role="tab" id={`edt-${t.key}`} data-tab={t.key} aria-selected={t.key === current?.key} aria-controls={`edp-${t.key}`} tabIndex={t.key === current?.key ? 0 : -1} onClick={() => pick(t.key)}>
                {t.label}{t.badge != null && t.badge !== 0 && <em>{t.badge}</em>}
              </button>
            ))}
          </div>
          {current && <div role="tabpanel" id={`edp-${current.key}`} aria-labelledby={`edt-${current.key}`} className="ed-panel">{current.content}</div>}
          {bottom}
        </main>
      </div>
    </div>
  );
}
