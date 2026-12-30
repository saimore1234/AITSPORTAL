import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { useAnchoredList } from './useAnchoredList';

export default function PortalSelect({ id, value, options, disabled, onChange, label, row, column }: {
  id?: string; value: string; options: string[]; disabled?: boolean;
  onChange: (value: string) => void; label?: string; row?: number; column?: string;
}) {
  const uid = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rect = useAnchoredList(button, list, open);
  const choices = ['', ...options.filter(Boolean)];
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!button.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => {
    if (!open || !list.current) return;
    const menu = list.current;
    const item = menu.querySelector<HTMLElement>('[data-active="true"]');
    if (!item) return;
    const bounds = menu.getBoundingClientRect(), row = item.getBoundingClientRect();
    if (row.top < bounds.top) menu.scrollTop -= bounds.top - row.top;
    else if (row.bottom > bounds.bottom) menu.scrollTop += row.bottom - bounds.bottom;
  }, [active, open]);
  function show() { setActive(Math.max(0, choices.indexOf(value))); setOpen(true); }
  function choose(i: number) { onChange(choices[i] ?? ''); setOpen(false); button.current?.focus(); }
  function keys(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      if (!open) show();
      else setActive(i => Math.max(0, Math.min(choices.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if ((e.key === 'Enter' || e.key === ' ') && open) { e.preventDefault(); e.stopPropagation(); choose(active); }
    else if (e.key === 'Home' && open) { e.preventDefault(); setActive(0); }
    else if (e.key === 'End' && open) { e.preventDefault(); setActive(choices.length - 1); }
    else if (e.key === 'Tab') setOpen(false);
    else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey) {
      const i = choices.findIndex(s => s.toLowerCase().startsWith(e.key.toLowerCase()));
      if (i >= 0) { e.preventDefault(); setActive(i); setOpen(true); }
    }
  }
  return <>
    <button id={id} ref={button} type="button" className="portal-select" disabled={disabled} data-r={row} data-c={column}
      role="combobox" aria-label={label} aria-expanded={open} aria-controls={open ? uid : undefined}
      aria-activedescendant={open ? uid + '-' + active : undefined} aria-haspopup="listbox"
      onClick={() => open ? setOpen(false) : show()} onKeyDown={keys}>
      <span className="portal-select-value">{value || 'Select…'}</span><ChevronDown size={17} className={open ? 'portal-select-arrow is-open' : 'portal-select-arrow'} />
    </button>
    {open && createPortal(<div ref={list} id={uid} role="listbox" className="portal-select-list" style={{position:'fixed', ...rect}}>
      {choices.map((option, i) => <div key={i} id={uid + '-' + i} role="option" aria-selected={value === option}
        data-active={active === i} className="portal-select-option" onMouseEnter={() => setActive(i)}
        onMouseDown={e => e.preventDefault()} onClick={() => choose(i)}>
        <span>{option || 'Select…'}</span>{value === option && <Check size={16} />}
      </div>)}
    </div>, button.current?.closest('dialog') ?? document.body)}
  </>;
}
