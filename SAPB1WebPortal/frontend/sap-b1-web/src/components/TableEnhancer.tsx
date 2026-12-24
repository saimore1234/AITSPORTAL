import { useEffect } from 'react';

/**
 * One place that gives EVERY table in the portal the same two behaviours:
 *  1. click a column heading to sort ascending, click again for descending, a third time to restore the original order;
 *  2. date / date-time cells show how long ago (or how far ahead) they are, e.g. "· 5 min ago", "· 3 d ago", "· in 2 d".
 * It works on the rows already loaded on the page and never touches the data or the server. Sorting only moves existing rows;
 * the "ago" text is drawn by CSS from a data attribute, so React-owned content is never edited.
 */

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Returns [timestamp, hasTime] for a cell that is clearly a date, otherwise null. Day comes before month (dd-mm-yyyy), as in the portal. */
export function parseDateCell(raw: string): [number, boolean] | null {
  const t = raw.replace(/\s+/g, ' ').trim();
  if (t.length < 8 || t.length > 40) return null;
  let m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?)?$/);
  if (m) {
    let h = m[4] ? +m[4] : 0; const ap = m[7]?.toLowerCase();
    if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
    const d = new Date(+m[3], +m[2] - 1, +m[1], h, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
    return Number.isNaN(d.getTime()) || +m[2] > 12 ? null : [d.getTime(), !!m[4]];
  }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/);
  if (m) {
    const d = m[7] ? new Date(t.replace(' ', 'T')) : new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
    return Number.isNaN(d.getTime()) ? null : [d.getTime(), !!m[4]];
  }
  m = t.match(/^(\d{1,2}) ([A-Za-z]{3,9}),? (\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?)?$/);
  if (m && MON.includes(m[2].slice(0, 3).toLowerCase())) {
    let h = m[4] ? +m[4] : 0; const ap = m[7]?.toLowerCase();
    if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
    return [new Date(+m[3], MON.indexOf(m[2].slice(0, 3).toLowerCase()), +m[1], h, m[5] ? +m[5] : 0).getTime(), !!m[4]];
  }
  return null;
}

export function ago(ts: number, hasTime: boolean, now = Date.now()): string {
  const diff = now - ts, abs = Math.abs(diff), future = diff < 0;
  const wrap = (s: string) => (future ? `in ${s}` : `${s} ago`);
  if (hasTime) {
    if (abs < 60_000) return 'just now';
    if (abs < 3_600_000) return wrap(`${Math.round(abs / 60_000)} min`);
    if (abs < 86_400_000) return wrap(`${Math.round(abs / 3_600_000)} h`);
  } else {
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((day(new Date(now)) - day(new Date(ts))) / 86_400_000);
    if (days === 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days === -1) return 'tomorrow';
  }
  const days = Math.round(abs / 86_400_000);
  if (days < 30) return wrap(`${days} d`);
  if (days < 365) return wrap(`${Math.round(days / 30)} mo`);
  return wrap(`${(days / 365).toFixed(days < 730 ? 1 : 0).replace(/\.0$/, '')} y`);
}

const clean = (td: HTMLElement) => (td.innerText ?? td.textContent ?? '').replace(/\s+/g, ' ').trim();
const EMPTY = /^(?:[—–-]|n\/a|null)?$/i;

function numberOf(s: string): number | null {
  if (!/\d/.test(s) || /[A-Za-z]{3,}/.test(s)) return null;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /\bCr\b/i.test(s);
  const n = parseFloat(s.replace(/[^0-9.]/g, ''));
  return Number.isNaN(n) ? null : neg ? -n : n;
}

function key(td: HTMLElement): { kind: 'empty' | 'date' | 'num' | 'text'; v: number | string } {
  const s = clean(td);
  if (EMPTY.test(s)) return { kind: 'empty', v: 0 };
  const d = parseDateCell(s); if (d) return { kind: 'date', v: d[0] };
  const n = numberOf(s); if (n !== null && /^[\s₹$€£()+\-.,\d%A-Za-z]*$/.test(s) && s.length < 30) return { kind: 'num', v: n };
  return { kind: 'text', v: s.toLowerCase() };
}

type State = { col: number; dir: 'asc' | 'desc'; original: HTMLElement[] };
const states = new WeakMap<HTMLTableElement, State>();

const sortable = (t: HTMLTableElement) => {
  const head = t.tHead?.rows[t.tHead.rows.length - 1];
  const body = t.tBodies[0];
  if (!head || !body || body.rows.length < 2 || t.closest('[data-no-sort]')) return null;
  // Tables with merged cells (expanded detail rows, group headers) cannot be re-ordered safely.
  if (Array.from(body.rows).some((r) => Array.from(r.cells).some((c) => c.colSpan > 1))) return null;
  return { head, body };
};

function mark(t: HTMLTableElement) {
  const s = sortable(t); if (!s) return;
  const st = states.get(t);
  Array.from(s.head.cells).forEach((th, i) => {
    const interactive = th.querySelector('button,a,input,select,[role=button]');
    const label = (th.textContent ?? '').trim();
    const ok = !interactive && label.length > 0 && !/^(actions?|#|select)$/i.test(label) && i < (s.body.rows[0]?.cells.length ?? 0);
    if (ok) { th.setAttribute('data-sortable', '1'); th.setAttribute('aria-sort', st && st.col === i ? (st.dir === 'asc' ? 'ascending' : 'descending') : 'none'); }
    if (st && st.col === i) th.setAttribute('data-sort', st.dir); else th.removeAttribute('data-sort');
  });
}

/** On a phone, plain tables (up to 8 columns, no merged cells) are shown one record per card; the cell labels come from the column headings. */
const phone = () => window.matchMedia("(max-width: 640px)").matches;
function cardify(t: HTMLTableElement) {
  const head = t.tHead?.rows[t.tHead.rows.length - 1];
  const body = t.tBodies[0];
  const ok = phone() && !!head && !!body && head.cells.length > 1 && head.cells.length <= 8 && !t.closest(".crm,[data-no-cards],[data-gantt],.gantt") &&
    !Array.from(t.rows).some((r) => Array.from(r.cells).some((x) => x.colSpan > 1));
  if (!ok) { if (t.hasAttribute("data-cards")) t.removeAttribute("data-cards"); return; }
  t.setAttribute("data-cards", "1");
  const labels = Array.from(head!.cells).map((h) => (h.textContent ?? "").trim());
  Array.from(body.rows).forEach((r) => Array.from(r.cells).forEach((td, i) => {
    const l = labels[i] ?? ""; if (td.getAttribute("data-label") !== l) td.setAttribute("data-label", l);
  }));
}

function stamp(root: ParentNode) {
  const now = Date.now();
  root.querySelectorAll<HTMLTableCellElement>('tbody td').forEach((td) => {
    if (td.childElementCount > 3) return;
    const d = parseDateCell(td.textContent ?? '');
    if (d) { const a = ago(d[0], d[1], now); if (td.getAttribute('data-ago') !== a) td.setAttribute('data-ago', a); }
    else if (td.hasAttribute('data-ago')) td.removeAttribute('data-ago');
  });
}

function sortBy(table: HTMLTableElement, col: number) {
  const s = sortable(table); if (!s) return;
  const rows = Array.from(s.body.rows) as HTMLElement[];
  let st = states.get(table);
  if (!st || rows.some((r) => !st!.original.includes(r)) || rows.length !== st.original.length) st = undefined; // new data was loaded
  if (!st) st = { col: -1, dir: 'asc', original: rows };
  if (st.col !== col) { st.col = col; st.dir = 'asc'; }
  else if (st.dir === 'asc') st.dir = 'desc';
  else { states.delete(table); st.original.forEach((r) => s.body.appendChild(r)); mark(table); return; }
  const keyed = st.original.map((r) => ({ r, k: key((r as HTMLTableRowElement).cells[col] as HTMLElement) }));
  const sign = st.dir === 'asc' ? 1 : -1;
  keyed.sort((a, b) => {
    if (a.k.kind === 'empty' || b.k.kind === 'empty') return a.k.kind === b.k.kind ? 0 : a.k.kind === 'empty' ? 1 : -1; // blanks always last
    if (typeof a.k.v === 'number' && typeof b.k.v === 'number') return (a.k.v - b.k.v) * sign;
    return String(a.k.v).localeCompare(String(b.k.v), undefined, { numeric: true }) * sign;
  });
  keyed.forEach(({ r }) => s.body.appendChild(r));
  states.set(table, st);
  mark(table);
}

export default function TableEnhancer() {
  useEffect(() => {
    const root = document.querySelector('main') ?? document.body;
    let raf = 0;
    const run = () => {
      raf = 0;
      document.querySelectorAll<HTMLTableElement>('main table').forEach((t) => { mark(t); cardify(t); });
      stamp(document);
      mo.takeRecords();
    };
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(run); });
    mo.observe(document.body, { childList: true, subtree: true });
    const click = (e: MouseEvent) => {
      const th = (e.target as HTMLElement).closest?.('thead th[data-sortable]') as HTMLTableCellElement | null;
      if (!th) return;
      const table = th.closest('table') as HTMLTableElement | null;
      if (table) { sortBy(table, th.cellIndex); mo.takeRecords(); }
    };
    root.ownerDocument.addEventListener('click', click);
    window.addEventListener('resize', run);
    const tick = window.setInterval(() => stamp(document), 60_000);
    run();
    return () => { mo.disconnect(); document.removeEventListener('click', click); window.removeEventListener('resize', run); window.clearInterval(tick); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return null;
}
