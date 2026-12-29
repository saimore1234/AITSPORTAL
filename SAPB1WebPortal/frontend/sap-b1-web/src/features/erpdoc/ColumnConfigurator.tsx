import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, GripVertical, Trash2, X } from 'lucide-react';
import type { Col } from './ItemGrid';
import './ColumnConfigurator.css';

export type ColumnSetting = { key: string; width: number };
export function defaultColumns(cols: Col[]): ColumnSetting[] {
  return cols.filter(c => !c.hidden || c.required).map(c => ({ key: c.key, width: c.wide ? 3 : c.type === 'number' || c.type === 'check' ? 1 : 2 }));
}
export function readColumns(storageKey: string, cols: Col[]): ColumnSetting[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null') as ColumnSetting[] | null;
    if (!Array.isArray(saved)) return defaultColumns(cols);
    const seen = new Set<string>();
    const valid = saved.filter(s => s && cols.some(c => c.key === s.key) && !seen.has(s.key) && !!seen.add(s.key))
      .map(s => ({ key: s.key, width: Math.max(1, Math.min(6, Number(s.width) || 2)) }));
    for (const c of cols.filter(c => c.required)) if (!seen.has(c.key)) valid.push({ key: c.key, width: 2 });
    return valid.length ? valid : defaultColumns(cols);
  } catch { return defaultColumns(cols); }
}
export default function ColumnConfigurator({ cols, value, onClose, onSave }: {
  cols: Col[]; value: ColumnSetting[]; onClose: () => void; onSave: (v: ColumnSetting[]) => void;
}) {
  const [draft, setDraft] = useState<ColumnSetting[]>(value.map(c => ({ ...c })));
  const [adding, setAdding] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  function move(from: number, to: number) {
    if (to < 0 || to >= draft.length) return;
    setDraft(old => { const n = [...old]; const [v] = n.splice(from, 1); n.splice(to, 0, v); return n; });
  }
  const available = cols.filter(c => !draft.some(d => d.key === c.key));
  return createPortal(<div className="column-config-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="column-config" role="dialog" aria-modal="true" aria-labelledby="column-config-title">
      <header><h2 id="column-config-title">Configure columns</h2><button type="button" aria-label="Close" onClick={onClose}><X size={20}/></button></header>
      <div className="column-config-body">
        <div className="column-config-label"><span>Field name</span><span>Width</span></div>
        {draft.map((s, i) => {
          const c = cols.find(x => x.key === s.key);
          if (!c) return null;
          return <div className="column-config-row" key={s.key} draggable
            onDragStart={() => setDrag(i)} onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); if (drag != null) move(drag, i); setDrag(null); }} onDragEnd={() => setDrag(null)}>
            <GripVertical size={16} className="column-grip"/><span>{c.label}{c.required && ' *'}</span>
            <input type="number" min={1} max={6} aria-label={c.label + ' width'} value={s.width}
              onChange={e => setDraft(old => old.map(d => d.key === s.key ? { ...d, width: Math.max(1, Math.min(6, Number(e.target.value) || 1)) } : d))}/>
            <div className="column-config-tools">
              <button type="button" aria-label={'Move ' + c.label + ' up'} disabled={!i} onClick={() => move(i, i-1)}><ArrowUp size={14}/></button>
              <button type="button" aria-label={'Move ' + c.label + ' down'} disabled={i === draft.length-1} onClick={() => move(i, i+1)}><ArrowDown size={14}/></button>
              <button type="button" aria-label={'Remove ' + c.label} disabled={c.required} onClick={() => setDraft(old => old.filter(d => d.key !== s.key))}><Trash2 size={15}/></button>
            </div>
          </div>;
        })}
        <button type="button" className="column-add" onClick={() => setAdding(!adding)}>+ Add / remove columns</button>
        {adding && <div className="column-available">{available.length ? available.map(c =>
          <button type="button" key={c.key} onClick={() => setDraft(old => [...old, { key: c.key, width: 2 }])}>+ {c.label}</button>) : <small>All columns are shown.</small>}</div>}
      </div>
      <footer><button type="button" onClick={() => setDraft(defaultColumns(cols))}>Reset to default</button>
        <button type="button" className="column-update" onClick={() => onSave(draft)}>Update</button></footer>
    </section>
  </div>, document.body);
}
