import { useEffect, useMemo, useRef, useState } from 'react';

export type ComboOption = { value: string; label?: string; hint?: string };

/** A dropdown the user can also type into: click to open the full list, type to narrow it (label, value or hint such as an ID), click or press Enter to choose. */
export function Combo({ label, value, onChange, options, allLabel }: { label: string; value: string; onChange: (v: string) => void; options: ComboOption[]; allLabel: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const chosen = options.find(o => o.value === value);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter(o => [o.label ?? o.value, o.value, o.hint ?? ''].join(' ').toLowerCase().includes(q)) : options;
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) { setOpen(false); setQuery(''); } };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  const pick = (v: string) => { onChange(v); setOpen(false); setQuery(''); };
  const items: ComboOption[] = [{ value: '', label: allLabel }, ...shown];

  return (
    <div ref={box} className="relative min-w-40 flex-1">
      <input
        className="ctl w-full" role="combobox" aria-label={label} aria-expanded={open} aria-autocomplete="list" autoComplete="off"
        placeholder={allLabel}
        value={open ? query : (chosen?.label ?? chosen?.value ?? '')}
        onClick={() => setOpen(true)}
        onFocus={() => { setOpen(true); setActive(0); }}
        onChange={e => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(items.length - 1, a + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
          else if (e.key === 'Enter') { e.preventDefault(); if (open) pick(items[Math.min(active, items.length - 1)]?.value ?? ''); else setOpen(true); }
          else if (e.key === 'Escape') { setOpen(false); setQuery(''); }
        }}
      />
      {open && (
        <ul role="listbox" aria-label={label} className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-auto rounded-lg border border-border bg-surface shadow-lg" style={{ background: 'var(--surface, #fff)' }}>
          {items.map((o, i) => (
            <li key={o.value || '__all'} role="option" aria-selected={o.value === value}
              className={'cursor-pointer px-3 py-2 text-sm ' + (i === active ? 'bg-surface-tertiary ' : '') + (o.value === value ? 'font-semibold' : '')}
              onMouseEnter={() => setActive(i)} onMouseDown={e => { e.preventDefault(); pick(o.value); }}>
              {o.label ?? o.value}{o.hint && <small className="ml-2 text-ink-secondary">{o.hint}</small>}
            </li>
          ))}
          {shown.length === 0 && <li className="px-3 py-2 text-sm text-ink-secondary">No match</li>}
        </ul>
      )}
    </div>
  );
}
