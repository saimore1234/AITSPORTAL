import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronsUpDown, Columns3, Copy, Download, Maximize2, Plus, Rows3, Trash2, Upload, X } from 'lucide-react';
import { Alert } from './ui';

export type Row = Record<string, unknown>;
export type Col = {
  key: string; label: string; type?: 'text' | 'number' | 'date' | 'select' | 'check'; options?: string[]; width?: number;
  required?: boolean; readOnly?: boolean; hidden?: boolean; lookup?: (q: string) => Promise<string[]>; wide?: boolean;
};

const cell = (v: unknown) => (v == null ? '' : String(v));

/**
 * The one editable line grid for every document (items, taxes, payment schedule, BOM rows …).
 * Select · row no. · inputs · add / add multiple / duplicate / delete selected · expand row (drawer, used on phones) ·
 * column chooser · Enter/Arrow keyboard movement · CSV import (validated) and export.
 */
export default function ItemGrid({ title, rows, cols, onChange, readOnly, newRow, onCellChange, canImport = true, minRows = 0, inlineBlank = false, emptyHint }: {
  title: string; rows: Row[]; cols: Col[]; onChange: (r: Row[]) => void; readOnly?: boolean; newRow: () => Row;
  onCellChange?: (row: Row, key: string) => Row; canImport?: boolean; minRows?: number; inlineBlank?: boolean; emptyHint?: string;
}) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(cols.filter((c) => c.hidden).map((c) => c.key)));
  const [colMenu, setColMenu] = useState(false);
  const [drawer, setDrawer] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const visible = useMemo(() => cols.filter((c) => !hidden.has(c.key)), [cols, hidden]);
  const gridRef = useRef<HTMLDivElement>(null);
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
  const del = () => { if (rows.length - sel.size < minRows) { setMsg(`At least ${minRows} row${minRows > 1 ? 's' : ''} required.`); return; } onChange(rows.filter((_, i) => !sel.has(i))); setSel(new Set()); setMsg(''); };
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
    if (c.type === 'select') return <select className="input-field" value={cell(v)} {...common} onChange={(e) => set(i, c.key, e.target.value)}><option value="" />{c.options?.map((o) => <option key={o}>{o}</option>)}</select>;
    if (c.type === 'check') return <input type="checkbox" checked={v === true || v === 1 || v === '1'} {...common} onChange={(e) => set(i, c.key, e.target.checked ? 1 : 0)} />;
    return <LookupInput col={c} value={cell(v)} extra={common} onChange={(x) => set(i, c.key, x)} />;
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
              {visible.map((c) => <th key={c.key} style={{ minWidth: c.width ?? (c.wide ? 220 : 110) }} data-num={c.type === 'number' || undefined}>{c.label}{c.required && <span aria-label="required"> *</span>}</th>)}
              <th className="ed-c-act"><ChevronsUpDown size={13} aria-label="Row actions" /></th>
            </tr>
          </thead>
          <tbody>
            {shownRows.map((r, i) => (
              <tr key={i} data-sel={sel.has(i) || undefined}>
                {!readOnly && <td className="ed-c-sel"><input type="checkbox" aria-label={`Select row ${i + 1}`} disabled={placeholder} checked={sel.has(i)} onChange={() => toggle(i)} /></td>}
                <td className="ed-c-no">{i + 1}</td>
                {visible.map((c) => <td key={c.key} data-num={c.type === 'number' || undefined}>{input(c, r, i)}</td>)}
                <td className="ed-c-act"><button type="button" className="ed-x" aria-label={`Edit row ${i + 1} in full`} onClick={() => { if (placeholder) onChange(shownRows); setDrawer(i); }}><Maximize2 size={14} /></button></td>
              </tr>
            ))}
            {shownRows.length === 0 && <tr><td colSpan={visible.length + 3} className="ed-grid-empty">{emptyHint ?? 'No rows yet.'}{!readOnly && <> <button type="button" className="ed-link" onClick={() => add()}>Add a row</button></>}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="ed-grid-footer">
        <div className="ed-grid-actions">
          {!readOnly && <button type="button" className="doc-secondary" onClick={() => add()}><Plus size={14} /> Add row</button>}
          <div className="ed-column-picker">
            <button type="button" className="doc-secondary" aria-expanded={colMenu} onClick={() => setColMenu(!colMenu)}><Columns3 size={14} /> Columns</button>
            {colMenu && <div className="ed-pop-p" role="group" aria-label="Choose columns">{cols.map((c) => (
              <label key={c.key}><input type="checkbox" checked={!hidden.has(c.key)} onChange={(e) => setHidden((h) => { const n = new Set(h); if (e.target.checked) n.delete(c.key); else n.add(c.key); return n; })} /> {c.label}</label>
            ))}</div>}
          </div>
          <details className="ed-grid-more">
            <summary>More</summary>
            <div>
              {!readOnly && <>
                <button type="button" onClick={() => { const n = Number(window.prompt('How many rows to add (1–50)?', '5')); if (n >= 1 && n <= 50) add(Math.floor(n)); }}><Rows3 size={14} /> Add multiple</button>
                <button type="button" disabled={!sel.size} onClick={dup}><Copy size={14} /> Duplicate selected</button>
                <button type="button" disabled={!sel.size} onClick={del}><Trash2 size={14} /> Delete selected</button>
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
      {drawer != null && rows[drawer] && (
        <div className="ed-drawer-wrap" role="dialog" aria-modal="true" aria-label={`Row ${drawer + 1}`}>
          <div className="ed-scrim" onClick={() => setDrawer(null)} />
          <div className="ed-drawer">
            <header><b>{title} · row {drawer + 1}</b><button type="button" className="ed-x" aria-label="Close" onClick={() => setDrawer(null)}><X size={18} /></button></header>
            <div className="ed-drawer-b">
              {cols.map((c) => <label key={c.key}><span>{c.label}{c.required && ' *'}</span>{input(c, rows[drawer], drawer, true)}</label>)}
            </div>
            <footer>
              <button type="button" className="doc-secondary" disabled={drawer === 0} onClick={() => setDrawer(drawer - 1)}>Previous</button>
              <button type="button" className="doc-secondary" disabled={drawer >= rows.length - 1} onClick={() => setDrawer(drawer + 1)}>Next</button>
              <button type="button" className="doc-primary" onClick={() => setDrawer(null)}>Done</button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}

function LookupInput({ col, value, onChange, extra }: { col: Col; value: string; onChange: (v: string) => void; extra: Record<string, unknown> }) {
  const [opts, setOpts] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const id = useId();
  return (
    <>
      <input className="input-field" list={col.lookup ? id : undefined} value={value} type={col.type === 'date' ? 'date' : 'text'} inputMode={col.type === 'number' ? 'decimal' : undefined}
        {...(extra as object)} onChange={(e) => {
          onChange(e.target.value);
          if (col.lookup && e.target.value.length >= 1) { clearTimeout(timer.current); const q = e.target.value; timer.current = setTimeout(() => { col.lookup!(q).then(setOpts).catch(() => setOpts([])); }, 220); }
        }} />
      {col.lookup && <datalist id={id}>{opts.map((o) => <option key={o} value={o} />)}</datalist>}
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
