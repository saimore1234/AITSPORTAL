import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { erpNewPath } from './erpModules';
import { useCreateItemPermission } from './ItemMasterShortcut';
import PortalSelect from './PortalSelect';
import { useAnchoredList } from './useAnchoredList';
import ItemMasterLink from './ItemMasterLink';
import { Copy, Download, Pencil, Plus, Rows3, Settings, Trash2, Upload, X } from 'lucide-react';
import ColumnConfigurator, { readColumns, type ColumnSetting } from './ColumnConfigurator';
import { Alert, ConfirmDialog } from './ui';
import StockEntryBatchField from './StockEntryBatches';

export type Row = Record<string, unknown>;
export type Col = {
  key: string; label: string; type?: 'text' | 'number' | 'date' | 'select' | 'check'; options?: string[]; width?: number;
  required?: boolean; readOnly?: boolean; hidden?: boolean; lookup?: (q: string) => Promise<string[]>; wide?: boolean; itemLink?: boolean;
};

const cell = (v: unknown) => (v == null ? '' : String(v));

/**
 * The one editable line grid for every document (items, taxes, payment schedule, BOM rows …).
 * Select · row no. · inputs · add / add multiple / duplicate / delete selected · expand row (drawer, used on phones) ·
 * column chooser · Enter/Arrow keyboard movement · CSV import (validated) and export.
 */
export default function ItemGrid({ title, rows, cols, onChange, readOnly, newRow, onCellChange, onLookupSelect, canImport = true, minRows = 0, inlineBlank = false, emptyHint, stockBatches = false, allowCreateBatch = false, allowCreateItem }: {
  title: string; rows: Row[]; cols: Col[]; onChange: (r: Row[]) => void; readOnly?: boolean; newRow: () => Row;
  onCellChange?: (row: Row, key: string) => Row; onLookupSelect?: (index: number, key: string, value: string) => void; canImport?: boolean; minRows?: number; inlineBlank?: boolean; emptyHint?: string; stockBatches?: boolean; allowCreateBatch?: boolean; allowCreateItem?: boolean;
}) {
  const itemPermission = useCreateItemPermission(!readOnly && allowCreateItem === undefined);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const storageKey = 'portal.grid.columns.v1:' + title + ':' + cols.map(c => c.key).join('|');
  const [settings, setSettings] = useState<ColumnSetting[]>(() => readColumns(storageKey, cols));
  useEffect(() => { setSettings(readColumns(storageKey, cols)); }, [storageKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [colMenu, setColMenu] = useState(false);
  const [drawer, setDrawer] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const visible = useMemo(() => settings.flatMap(s => {
    const c = cols.find(x => x.key === s.key);
    return c ? [{ ...c, displayWidth: Math.max(100, s.width * 70) }] : [];
  }), [cols, settings]);
  function saveColumns(next: ColumnSetting[]) {
    setSettings(next); setColMenu(false);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* browser storage may be unavailable */ }
  }
  const gridRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const editTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (drawer === null) return;
    const previous = document.activeElement as HTMLElement | null;
    drawerRef.current?.focus();
    const keydown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.portal-select-list')) { e.preventDefault(); setDrawer(null); }
      if (e.key !== 'Tab' || !drawerRef.current?.contains(document.activeElement)) return;
      const items = Array.from(drawerRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]'));
      if (!items.length) return;
      if (e.shiftKey && (document.activeElement === items[0] || document.activeElement === drawerRef.current)) { e.preventDefault(); items[items.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === items[items.length - 1]) { e.preventDefault(); items[0].focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('keydown', keydown); (editTrigger.current || previous)?.focus(); };
  }, [drawer]);
  const placeholder = inlineBlank && !readOnly && rows.length === 0;
  const shownRows = placeholder ? [newRow()] : rows;
  const focusRow = (i: number) => requestAnimationFrame(() => {
    gridRef.current?.querySelector<HTMLElement>(`[data-r="${i}"]:not([disabled])`)?.focus();
  });

  const set = (i: number, key: string, value: unknown) => {
    const next = shownRows.map((r, j) => (j === i ? { ...r, [key]: value } : r));
    onChange(onCellChange ? next.map((r, j) => (j === i ? onCellChange(r, key) : r)) : next);
  };
  const add = (n = 1) => {
    const start = shownRows.length;
    onChange([...shownRows, ...Array.from({ length: n }, () => newRow())]);
    setMsg(''); focusRow(start);
  };
  const dup = () => { const copies = [...sel].sort((a, b) => a - b).map((i) => {
    const copy = { ...rows[i] };
    delete copy.name;
    return copy;
  }); if (copies.length) onChange([...rows, ...copies]); };
  const del = () => {
    const remaining = rows.filter((_, i) => !sel.has(i));
    onChange(remaining); setSel(new Set()); setDrawer(null); setConfirmDelete(false);
    setMsg(remaining.length < minRows ? `Add at least ${minRows} row${minRows === 1 ? '' : 's'} before saving.` : '');
  };
  const toggle = (i: number) => setSel((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });

  function move(e: KeyboardEvent<HTMLElement>, i: number, key: string) {
    const dir = e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey) ? 1 : e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 0;
    if (!dir) return;
    if ((e.target as HTMLElement).tagName === 'SELECT' && e.key !== 'Enter') return;
    e.preventDefault();
    const t = i + dir;
    if (t >= shownRows.length) { if (!readOnly && e.key === 'Enter') { add(); requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>(`[data-r="${t}"][data-c="${key}"]`)?.focus()); } return; }
    gridRef.current?.querySelector<HTMLElement>(`[data-r="${t}"][data-c="${key}"]`)?.focus();
  }

  function exportCsv() {
    const esc = (v: unknown) => `"${cell(v).replace(/"/g, '""')}"`;
    const text = [cols.map((c) => esc(c.label)).join(','), ...rows.map((r) => cols.map((c) => esc(r[c.key])).join(','))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' }));
    a.download = `${title.toLowerCase().replace(/\W+/g, '-')}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  async function importCsv(f: File) {
    setMsg('');
    if (f.size > 1_000_000) { setMsg('The file is too large (limit 1 MB).'); return; }
    const lines = parseCsv(await f.text());
    if (lines.length < 2) { setMsg('The file needs a header row and at least one data row.'); return; }
    const head = lines[0].map((h) => h.trim().toLowerCase());
    const idx = cols.map((c) => head.findIndex((h) => h === c.key.toLowerCase() || h === c.label.toLowerCase()));
    if (!cols.some((c, i) => c.required && idx[i] >= 0)) { setMsg('No required column was found. Use the exported file as the template.'); return; }
    const out: Row[] = []; const issues: string[] = [];
    lines.slice(1).filter((l) => l.some((x) => x.trim())).slice(0, 500).forEach((l, n) => {
      const r = newRow();
      cols.forEach((c, i) => {
        if (idx[i] < 0) return;
        const raw = (l[idx[i]] ?? '').trim();
        if (c.type === 'number') { if (raw !== '' && Number.isNaN(Number(raw))) issues.push(`Row ${n + 2}: ${c.label} must be a number.`); r[c.key] = raw === '' ? '' : raw; }
        else if (c.type === 'select' && c.options && raw && !c.options.includes(raw)) issues.push(`Row ${n + 2}: ${c.label} '${raw}' is not allowed.`);
        else r[c.key] = raw;
      });
      cols.forEach((c) => { if (c.required && cell(r[c.key]) === '') issues.push(`Row ${n + 2}: ${c.label} is required.`); });
      out.push(r);
    });
    if (issues.length) { setMsg(`Nothing was imported. ${issues.slice(0, 4).join(' ')}${issues.length > 4 ? ` (+${issues.length - 4} more)` : ''}`); return; }
    onChange([...rows.filter((r) => cols.some((c) => cell(r[c.key]) !== '')), ...out]);
    setMsg(`Imported ${out.length} row${out.length === 1 ? '' : 's'}.`);
  }

  const input = (c: Col, r: Row, i: number, drawerMode = false) => {
    const v = r[c.key];
    const dis = readOnly || c.readOnly;
    const common = { 'data-r': i, 'data-c': c.key, 'aria-label': `${c.label}, row ${i + 1}`, disabled: dis, onKeyDown: (e: KeyboardEvent<HTMLElement>) => !drawerMode && move(e, i, c.key) };
    if (stockBatches && c.key === 'batch_no') return <StockEntryBatchField
      key={`${String(r.item_code ?? '')}:${String(r.s_warehouse ?? r.source_warehouse ?? '')}`}
      allowCreate={allowCreateBatch} row={r} value={cell(v)} disabled={dis} extra={common} onChange={x => set(i, c.key, x)} />;
    if (c.type === 'select') return <PortalSelect value={cell(v)} options={c.options ?? []} disabled={dis} label={`${c.label}, row ${i + 1}`} row={i} column={c.key} onChange={v => set(i, c.key, v)} />;
    if (c.type === 'check') return <input type="checkbox" checked={v === true || v === 1 || v === '1'} {...common} onChange={(e) => set(i, c.key, e.target.checked ? 1 : 0)} />;
    const showCreateItem = (allowCreateItem ?? itemPermission) && (c.itemLink || c.key === 'item_code') && !dis;
    const itemField = c.itemLink || c.key === 'item_code';
    const control = showCreateItem && !c.lookup
      ? <input className="input-field" value={cell(v)} {...common} onChange={e => set(i, c.key, e.target.value)} />
      : <LookupInput col={c} createItem={showCreateItem} value={cell(v)} extra={common} onChange={(x) => set(i, c.key, x)} onSelect={x => onLookupSelect?.(i, c.key, x)} />;
    return itemField ? <div className="item-master-field">{control}<ItemMasterLink code={cell(v)} /></div> : control;
  };

  return (
    <div className="ed-grid" ref={gridRef}>
      <div className="ed-grid-heading"><b>{title}</b><small>{shownRows.length} row{shownRows.length === 1 ? '' : 's'}</small></div>
      {msg && <Alert tone={msg.startsWith('Imported') ? 'ok' : 'bad'} role="status">{msg}</Alert>}
      <div className="ed-grid-scroll">
        <table>
          <thead>
            <tr>
              {!readOnly && <th className="ed-c-sel"><input type="checkbox" aria-label="Select all rows" checked={rows.length > 0 && sel.size === rows.length} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((_, i) => i)) : new Set())} /></th>}
              <th className="ed-c-no">#</th>
              {visible.map((c) => <th key={c.key} style={{ minWidth: c.displayWidth }} data-num={c.type === 'number' || undefined}>{c.label}{c.required && <span aria-label="required"> *</span>}</th>)}
              <th className="ed-c-act"><button type="button" className="ed-config-trigger" title="Configure columns" aria-label={`Configure ${title} columns`} onClick={() => setColMenu(true)}><Settings size={16}/></button></th>
            </tr>
          </thead>
          <tbody>
            {shownRows.map((r, i) => (
              <tr key={i} data-sel={sel.has(i) || undefined}>
                {!readOnly && <td className="ed-c-sel"><input type="checkbox" aria-label={`Select row ${i + 1}`} disabled={placeholder} checked={sel.has(i)} onChange={() => toggle(i)} /></td>}
                <td className="ed-c-no">{i + 1}</td>
                {visible.map((c) => <td key={c.key} data-num={c.type === 'number' || undefined}>{input(c, r, i)}</td>)}
                <td className="ed-c-act"><button type="button" className="ed-row-edit" aria-label={`${readOnly ? 'View' : 'Edit'} row ${i + 1}`} onClick={e => { editTrigger.current = e.currentTarget; if (placeholder) onChange(shownRows); setDrawer(i); }}><Pencil size={15} /></button></td>
              </tr>
            ))}
            {shownRows.length === 0 && <tr><td colSpan={visible.length + 3} className="ed-grid-empty">{emptyHint ?? 'No rows yet.'}{!readOnly && <> <button type="button" className="ed-link" onClick={() => add()}>Add a row</button></>}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="ed-grid-footer">
        <div className="ed-grid-actions">
          {!readOnly && <button type="button" className="doc-secondary" onClick={() => add()}><Plus size={14} /> Add row</button>}
          {!readOnly && sel.size > 0 && <button type="button" className="doc-secondary ed-delete-selected" onClick={() => setConfirmDelete(true)}><Trash2 size={14} /> Delete selected ({sel.size})</button>}
          <details className="ed-grid-more">
            <summary>More</summary>
            <div>
              {!readOnly && <>
                <button type="button" onClick={() => { const n = Number(window.prompt('How many rows to add (1–50)?', '5')); if (n >= 1 && n <= 50) add(Math.floor(n)); }}><Rows3 size={14} /> Add multiple</button>
                <button type="button" disabled={!sel.size} onClick={dup}><Copy size={14} /> Duplicate selected</button>
                <button type="button" disabled={!sel.size} onClick={() => setConfirmDelete(true)}><Trash2 size={14} /> Delete selected</button>
              </>}
              {canImport && !readOnly && <>
                <input ref={file} type="file" hidden accept=".csv,text/csv" aria-label={`Import ${title} from CSV`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importCsv(f); }} />
                <button type="button" onClick={() => file.current?.click()}><Upload size={14} /> Import CSV</button>
              </>}
              <button type="button" disabled={!rows.length} onClick={exportCsv}><Download size={14} /> Export CSV</button>
            </div>
          </details>
        </div>
      </div>
      {colMenu && <ColumnConfigurator cols={cols} value={settings} onClose={() => setColMenu(false)} onSave={saveColumns}/>}
      <ConfirmDialog open={confirmDelete} title={`Delete ${sel.size} selected row${sel.size === 1 ? '' : 's'}?`} confirmLabel="Delete rows" danger
        onConfirm={del} onCancel={() => setConfirmDelete(false)}>
        <p>Remove the selected rows from {title}? Changes will be saved with the document.</p>
      </ConfirmDialog>
      {drawer != null && shownRows[drawer] && createPortal(
        <div className="ed-drawer-wrap" onMouseDown={e => { if (e.target === e.currentTarget) setDrawer(null); }}>
          <div className="ed-drawer" ref={drawerRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Row ${drawer + 1}`}>
            <header><b>{title} · row {drawer + 1}</b><button type="button" className="ed-x" aria-label="Close" onClick={() => setDrawer(null)}><X size={18} /></button></header>
            <div className="ed-drawer-b">
              {cols.map((c) => <label key={c.key}><span>{c.label}{c.required && ' *'}</span>{input(c, shownRows[drawer], drawer, true)}</label>)}
            </div>
            <footer>
              <button type="button" className="doc-secondary" disabled={drawer === 0} onClick={() => setDrawer(drawer - 1)}>Previous</button>
              <button type="button" className="doc-secondary" disabled={drawer >= rows.length - 1} onClick={() => setDrawer(drawer + 1)}>Next</button>
              <button type="button" className="doc-primary" onClick={() => setDrawer(null)}>Done</button>
            </footer>
          </div>
        </div>, document.body
      )}
    </div>
  );
}

export function LookupInput({ col, value, onChange, onSelect, extra, createItem }: { col: Col; value: string; onChange: (v: string) => void; onSelect?: (v: string) => void; extra: Record<string, unknown>; createItem?: boolean }) {
  const [opts, setOpts] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const position = useAnchoredList(input, popup, open);
  const cache = useRef(new Map<string, {at: number; names: string[]}>());
  const id = useId();
  const lookup = col.lookup;
  useEffect(() => {
    if (!open || !lookup) return;
    let live = true;
    const query = value.trim();
    const hit = cache.current.get(query);
    setActive(-1);
    if (hit && Date.now() - hit.at < 30000) { setOpts(hit.names); setState('ready'); return; }
    setState('loading');
    const timer = setTimeout(() => {
      lookup(query).then(names => { if (live) { cache.current.set(query, {at: Date.now(), names}); setOpts(names); setState('ready'); } })
        .catch(() => { if (live) { setOpts([]); setState('error'); } });
    }, query ? 90 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [open, lookup, value]);
  const select = (name: string) => { onChange(name); onSelect?.(name); setOpen(false); };
  return (
    <>
      <input ref={input} autoComplete="off" autoCorrect="off" spellCheck={false} className="input-field" value={value} type={col.type === 'date' ? 'date' : 'text'} inputMode={col.type === 'number' ? 'decimal' : undefined}
        {...(extra as object)} role={lookup ? 'combobox' : undefined} aria-expanded={lookup ? open : undefined}
        aria-controls={open ? id : undefined} aria-autocomplete={lookup ? 'list' : undefined}
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        onFocus={() => { if (lookup) setOpen(true); }} onClick={() => { if (lookup) setOpen(true); }}
        onBlur={e => { if (!popup.current?.contains(e.relatedTarget as Node | null)) { setOpen(false); if (value.trim()) onSelect?.(value.trim()); } }}
        onKeyDown={e => {
          const gridKeyDown = extra.onKeyDown as ((e: React.KeyboardEvent<HTMLElement>) => void) | undefined;
          if (!lookup) { gridKeyDown?.(e); return; }
          if (e.key === 'Escape') { setOpen(false); e.stopPropagation(); }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault(); e.stopPropagation(); setOpen(true);
            setActive(n => Math.max(0, Math.min(opts.length - 1, n + (e.key === 'ArrowDown' ? 1 : -1))));
          }
          if (e.key === 'Enter' && open && active >= 0 && opts[active]) {
            e.preventDefault(); e.stopPropagation(); select(opts[active]); return;
          }
          if (e.key === 'Enter' && open && active >= 0) return;
          gridKeyDown?.(e);
        }} onChange={(e) => { onChange(e.target.value); if (lookup) setOpen(true); }} />
      {lookup && open && createPortal(
        <div ref={popup} className="portal-select-list" onBlur={e => { if (!popup.current?.contains(e.relatedTarget as Node | null) && e.relatedTarget !== input.current) setOpen(false); }}
          style={{position:'fixed', ...position, display:'flex', flexDirection:'column', overflow:'hidden', zIndex:10020}}>
          <div id={id} role="listbox" style={{overflowY:'auto', minHeight:0}}>
          {state !== 'ready' ? <div style={{padding:12}}>{state === 'loading' ? 'Loading suggestions…' : 'Suggestions unavailable. Check connection or permissions.'}</div>
            : opts.length === 0 ? <div style={{padding:12}}>No matching records</div>
            : opts.map((name,i) => <div key={name} id={`${id}-${i}`} role="option" aria-selected={active === i}
                onMouseDown={e => e.preventDefault()} onClick={() => select(name)}
                className="portal-select-option" data-active={active === i}>{name}</div>)}
          </div>
          {createItem && <a href={erpNewPath('Item')} target="_blank" rel="noopener noreferrer"
            onMouseDown={e => e.preventDefault()}
            style={{padding:'10px 12px', flexShrink:0, borderTop:'1px solid rgb(var(--border, 228 231 236))',
              color:'rgb(var(--brand-600, 45 75 138))', fontWeight:600, textDecoration:'none'}}>+ Create new item ↗</a>}
        </div>, input.current?.closest('dialog') ?? document.body)}
    </>
  );
}

/** Minimal RFC-4180 CSV reader (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  const src = text.replace(/^\ufeff/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
