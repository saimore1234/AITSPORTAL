import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, Loader2, Plus, Search, X } from 'lucide-react';
import { apiClient } from '../../api/client';
import { PageHeader, useDebounced, useLoad } from '../ppc/shared';

/** One small API helper per module. Every call unwraps the portal's ApiResponse and throws the server's own message. */
export function errMsg(e: unknown): string {
  const r = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
  return r || (e as Error)?.message || 'Something went wrong.';
}
export function wfApi(module: 'project' | 'crm') {
  const base = `/adv-${module}`;
  const un = async <T,>(p: Promise<{ data: { success: boolean; data: T; message?: string } }>): Promise<T> => {
    try { const { data } = await p; if (!data.success) throw new Error(data.message || 'Request failed.'); return data.data; } catch (e) { const x: any = new Error(errMsg(e)); x.data = (e as any)?.response?.data?.data; x.status = (e as any)?.response?.status; throw x; }
  };
  return {
    get: <T = any,>(path: string, params?: Record<string, unknown>) => un<T>(apiClient.get(base + path, { params: clean(params) })),
    post: <T = any,>(path: string, body?: unknown) => un<T>(apiClient.post(base + path, body ?? {})),
    put: <T = any,>(path: string, body?: unknown) => un<T>(apiClient.put(base + path, body ?? {})),
    del: <T = any,>(path: string) => un<T>(apiClient.delete(base + path)),
    upload: <T = any,>(path: string, form: FormData) => un<T>(apiClient.post(base + path, form, { headers: { 'Content-Type': 'multipart/form-data' } })),
    /** Downloads a file the signed-in user is allowed to get (the token travels in the header, never in the address). */
    download: async (path: string, params: Record<string, unknown> | undefined, name: string) => {
      try {
        const r = await apiClient.get(base + path, { params: clean(params), responseType: 'blob' });
        const url = URL.createObjectURL(r.data); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
      } catch (e) {
        const blob = (e as { response?: { data?: Blob } })?.response?.data;
        let m = errMsg(e); if (blob && typeof blob.text === 'function') { try { m = JSON.parse(await blob.text()).message || m; } catch { /* keep message */ } }
        throw new Error(m);
      }
    }
  };
}
function clean(p?: Record<string, unknown>) { if (!p) return undefined; const o: Record<string, unknown> = {}; for (const [k, v] of Object.entries(p)) if (v !== '' && v !== undefined && v !== null && v !== false) o[k] = v; return o; }

export const money = (n: number | null | undefined, cur = '') => n == null ? '—' : `${cur ? cur + ' ' : ''}${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n)}`;
export const dateOf = (s?: string | null) => (s ? s.slice(0, 10).split('-').reverse().join('-') : '—');
export const dateTimeOf = (s?: string | null) => (s ? `${dateOf(s)} ${s.slice(11, 16)}` : '—');
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const dayNo = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
export const human = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).replace(/\b(\d+)d\b/, '($1 days)');

const TONE: Record<string, string> = {
  Active: 'badge-info', Planning: 'badge-info', Open: 'badge-info', New: 'badge-info', Planned: 'badge-info', Draft: 'badge-neutral', Pending: 'badge-warning', 'Pending Approval': 'badge-warning', Submitted: 'badge-warning',
  'In Progress': 'badge-info', 'Under Review': 'badge-warning', 'On Hold': 'badge-warning', Contacted: 'badge-info', Qualified: 'badge-success', Nurturing: 'badge-neutral',
  Completed: 'badge-success', Closed: 'badge-neutral', Approved: 'badge-success', Won: 'badge-success', Converted: 'badge-success', Achieved: 'badge-success', Accepted: 'badge-success', Sent: 'badge-info',
  Rejected: 'badge-danger', Lost: 'badge-danger', Cancelled: 'badge-neutral', Unqualified: 'badge-danger', Declined: 'badge-danger', Missed: 'badge-danger', Critical: 'badge-danger', Urgent: 'badge-danger', High: 'badge-warning', Normal: 'badge-neutral', Low: 'badge-neutral'
};
export const Pill = ({ text, className = '' }: { text?: string | null; className?: string }) => text ? <span className={`${TONE[text] ?? 'badge-neutral'} ${className}`}>{text}</span> : <span className="text-ink-tertiary">—</span>;

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 ${className}`}>
      {(title || actions) && <div className="mb-3 flex flex-wrap items-center justify-between gap-2">{title && <h2 className="text-sm font-semibold text-ink-primary">{title}</h2>}{actions}</div>}
      {children}
    </section>
  );
}
export const Kpi = ({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: 'danger' | 'warning' | 'success' }) => (
  <div className="card p-3">
    <div className="text-xs text-ink-secondary">{label}</div>
    <div className={`mt-1 text-xl font-semibold ${tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : tone === 'success' ? 'text-success' : 'text-ink-primary'}`}>{value}</div>
    {hint && <div className="mt-0.5 text-xs text-ink-tertiary">{hint}</div>}
  </div>
);
export const Notice = ({ error, ok }: { error?: string | null; ok?: string | null }) => error ? <div role="alert" className="rounded-md border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">{error}</div> : ok ? <div role="status" className="rounded-md border border-success/30 bg-success-bg px-3 py-2 text-sm text-success">{ok}</div> : null;
export const Loading = () => <div className="flex items-center gap-2 p-6 text-sm text-ink-secondary"><Loader2 className="h-4 w-4 animate-spin" />Loading…</div>;
export const Empty = ({ text }: { text: string }) => <div className="p-6 text-center text-sm text-ink-secondary">{text}</div>;
export function Async<T>({ state, children }: { state: { data: T | null; error: string | null; loading: boolean; reload: () => void }; children: (d: T) => ReactNode }) {
  if (state.loading && !state.data) return <Loading />;
  if (state.error) return <div className="space-y-2"><Notice error={state.error} /><button className="btn-secondary" onClick={state.reload}>Try again</button></div>;
  return state.data ? <>{children(state.data)}</> : null;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-2 sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`w-full ${wide ? 'max-w-4xl' : 'max-w-xl'} rounded-lg bg-surface shadow-xl`}>
        <div className="flex items-center justify-between border-b border-border px-4 py-3"><h2 className="font-semibold text-ink-primary">{title}</h2><button className="btn-ghost" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button></div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export const Fld = ({ label, children, span }: { label: string; children: ReactNode; span?: boolean }) => <label className={`block ${span ? 'sm:col-span-2' : ''}`}><span className="ctl-label">{label}</span>{children}</label>;

export type Option = string | { value: string | number; label: string };
export interface FieldDef { key: string; label: string; type?: 'text' | 'textarea' | 'number' | 'date' | 'datetime' | 'select' | 'checkbox' | 'email'; options?: Option[]; required?: boolean; span?: boolean; blank?: string; step?: string; hint?: string; disabled?: (v: any) => boolean }
const optVal = (o: Option) => (typeof o === 'string' ? o : o.value); const optLab = (o: Option) => (typeof o === 'string' ? o : o.label);

/** A form made from field definitions. Empty values go to the server as null; numbers as numbers. */
export function FormModal({ title, fields, initial, onClose, onSave, saveLabel = 'Save', wide, extra }: { title: string; fields: FieldDef[]; initial: Record<string, any>; onClose: () => void; onSave: (v: Record<string, any>) => Promise<void>; saveLabel?: string; wide?: boolean; extra?: ReactNode }) {
  const [v, setV] = useState<Record<string, any>>(initial);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      const out: Record<string, any> = { ...v };
      for (const f of fields) { const x = out[f.key]; if (f.type === 'number') out[f.key] = x === '' || x == null ? (f.required ? 0 : null) : Number(x); else if (f.type === 'checkbox') out[f.key] = !!x; else if (x === '') out[f.key] = null; }
      await onSave(out); onClose();
    } catch (ex) { setErr(errMsg(ex)); } finally { setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose} wide={wide}>
      <form onSubmit={submit} className="space-y-3">
        <Notice error={err} />
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map((f) => (
            <Fld key={f.key} label={f.label + (f.required ? ' *' : '')} span={f.span || f.type === 'textarea'}>
              {f.type === 'textarea' ? <textarea className="input-field min-h-[72px]" value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
                : f.type === 'select' ? <select className="input-field" value={v[f.key] ?? ''} disabled={f.disabled?.(v)} onChange={(e) => setV({ ...v, [f.key]: e.target.value })}><option value="">{f.blank ?? '—'}</option>{(f.options ?? []).map((o) => <option key={String(optVal(o))} value={optVal(o)}>{optLab(o)}</option>)}</select>
                  : f.type === 'checkbox' ? <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={!!v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.checked })} />
                    : <input className="input-field" required={f.required} step={f.step ?? (f.type === 'number' ? 'any' : undefined)} disabled={f.disabled?.(v)} type={f.type === 'datetime' ? 'datetime-local' : f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : f.type === 'email' ? 'email' : 'text'}
                      value={f.type === 'date' ? String(v[f.key] ?? '').slice(0, 10) : f.type === 'datetime' ? String(v[f.key] ?? '').slice(0, 16) : v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />}
              {f.hint && <span className="text-xs text-ink-tertiary">{f.hint}</span>}
            </Fld>
          ))}
        </div>
        {extra}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : saveLabel}</button></div>
      </form>
    </Modal>
  );
}

export const people = (list?: { username: string; displayName: string }[]): Option[] => (list ?? []).map((p) => ({ value: p.username, label: p.displayName || p.username }));

export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size)); if (total <= size) return <div className="px-1 pt-2 text-xs text-ink-secondary">{total} record{total === 1 ? '' : 's'}</div>;
  return <div className="flex items-center justify-between px-1 pt-3 text-sm"><span className="text-ink-secondary">{total} records</span><div className="flex items-center gap-2"><button className="btn-secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button><span>Page {page} of {pages}</span><button className="btn-secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button></div></div>;
}

export interface Col<R = any> { key: string; label: string; render?: (r: R) => ReactNode; align?: 'right'; className?: string }
export function Table({ cols, rows, onRow, selected, onSelect, empty = 'Nothing to show.' }: { cols: Col<any>[]; rows: any[]; onRow?: (r: any) => void; selected?: Set<any>; onSelect?: (s: Set<any>) => void; empty?: string }) {
  if (!rows.length) return <Empty text={empty} />;
  const all = !!selected && rows.every((r) => selected.has(r.id));
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead><tr className="border-b border-border text-left text-xs text-ink-secondary">
        {onSelect && <th className="w-8 p-2"><input type="checkbox" aria-label="Select all" checked={all} onChange={(e) => onSelect(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>}
        {cols.map((c) => <th key={c.key} className={`p-2 font-medium ${c.align === 'right' ? 'text-right' : ''}`}>{c.label}</th>)}
      </tr></thead>
      <tbody>{rows.map((r, i) => (
        <tr key={String(r.id ?? i)} className={`border-b border-border/60 hover:bg-surface-secondary ${onRow ? 'cursor-pointer' : ''}`} onClick={() => onRow?.(r)}>
          {onSelect && <td className="p-2" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label="Select row" checked={!!selected?.has(r.id)} onChange={(e) => { const s = new Set(selected); e.target.checked ? s.add(r.id) : s.delete(r.id); onSelect(s); }} /></td>}
          {cols.map((c) => <td key={c.key} className={`p-2 align-top ${c.align === 'right' ? 'text-right tabular-nums' : ''} ${c.className ?? ''}`}>{c.render ? c.render(r) : String((r as any)[c.key] ?? '—')}</td>)}
        </tr>))}</tbody>
    </table></div>
  );
}

export function Tabs({ tabs, active, onChange }: { tabs: { key: string; label: string; count?: number }[]; active: string; onChange: (k: string) => void }) {
  return <div className="flex gap-1 overflow-x-auto border-b border-border" role="tablist">{tabs.map((t) => <button key={t.key} role="tab" aria-selected={active === t.key} onClick={() => onChange(t.key)} className={`whitespace-nowrap px-3 py-2 text-sm ${active === t.key ? 'border-b-2 border-brand-600 font-medium text-brand-700' : 'text-ink-secondary hover:text-ink-primary'}`}>{t.label}{t.count != null && <span className="ml-1 text-xs text-ink-tertiary">{t.count}</span>}</button>)}</div>;
}

export function SearchBox({ value, onChange, placeholder = 'Search' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <div className="relative"><Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-ink-tertiary" /><input className="input-field pl-8" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} aria-label={placeholder} /></div>;
}
export const AddButton = ({ label, onClick }: { label: string; onClick: () => void }) => <button className="btn-primary inline-flex items-center gap-1" onClick={onClick}><Plus className="h-4 w-4" />{label}</button>;
export const ExportButton = ({ onClick }: { onClick: () => void }) => <button className="btn-secondary inline-flex items-center gap-1" onClick={onClick}><Download className="h-4 w-4" />Export</button>;

/** A page of a module with a heading and quick links. */
export function Screen({ title, subtitle, actions, children }: { title: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <div className="space-y-4"><PageHeader title={title} subtitle={subtitle}>{actions}</PageHeader>{children}</div>;
}

export function useToast() {
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  useEffect(() => { if (msg?.ok) { const t = setTimeout(() => setMsg(null), 4000); return () => clearTimeout(t); } }, [msg]);
  const run = async <T,>(f: () => Promise<T>, ok?: string): Promise<T | undefined> => { try { const r = await f(); if (ok) setMsg({ ok }); else setMsg(null); return r; } catch (e) { setMsg({ error: errMsg(e) }); return undefined; } };
  return { msg, run, node: <Notice error={msg?.error} ok={msg?.ok} />, setMsg };
}

/** Lists of records (search, filters, paging, export, bulk selection) driven by a column list. */
export function useList<R>(api: ReturnType<typeof wfApi>, path: string, params: Record<string, unknown>, size = 25) {
  const [page, setPage] = useState(1); const [q, setQ] = useState(''); const dq = useDebounced(q, 350);
  const key = JSON.stringify([path, params, page, dq]);
  const st = useLoad<{ total: number; items: R[]; [k: string]: any }>(() => api.get(path, { ...params, q: dq, page, pageSize: size }), key);
  useEffect(() => setPage(1), [dq, JSON.stringify(params)]);
  return { ...st, page, setPage, q, setQ, size };
}

/* ---------- charts (every chart is fed by the server; nothing is made up) ---------- */
const PALETTE = ['#1e3a8a', '#2563eb', '#0ea5e9', '#14b8a6', '#f59e0b', '#ef4444', '#8b5cf6', '#64748b'];
export function AutoChart({ title, data, kind }: { title: string; data?: any[]; kind?: 'bar' | 'line' | 'pie' }) {
  const rows = data ?? []; const sample = rows[0] ?? {};
  const cat = Object.keys(sample).find((k) => typeof sample[k] === 'string' && !/color/i.test(k)) ?? Object.keys(sample)[0];
  const nums = Object.keys(sample).filter((k) => typeof sample[k] === 'number' && !/sortorder|id$/i.test(k));
  const k = kind ?? (/trend|month|forecast/i.test(title) ? 'line' : /status|source|distribution/i.test(title) ? 'pie' : 'bar');
  return (
    <Card title={title}>
      {!rows.length || !cat || !nums.length ? <Empty text="No data yet." /> : (
        <div className="h-64" role="img" aria-label={title}><ResponsiveContainer width="100%" height="100%">
          {k === 'pie' ? <PieChart><Pie data={rows} dataKey={nums[0]} nameKey={cat} outerRadius={80} label={(p: any) => p.name}>{rows.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}</Pie><Tooltip /></PieChart>
            : k === 'line' ? <LineChart data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey={cat} fontSize={11} /><YAxis fontSize={11} /><Tooltip /><Legend />{nums.slice(0, 3).map((n, i) => <Line key={n} dataKey={n} name={human(n)} stroke={PALETTE[i]} dot={false} />)}</LineChart>
              : <BarChart data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey={cat} fontSize={11} interval={0} /><YAxis fontSize={11} /><Tooltip /><Legend />{nums.slice(0, 3).map((n, i) => <Bar key={n} dataKey={n} name={human(n)} fill={PALETTE[i]} />)}</BarChart>}
        </ResponsiveContainer></div>)}
    </Card>
  );
}
export function KpiGrid({ kpis, money: moneyKeys = [], pct = [], tones = {} }: { kpis: Record<string, any>; money?: string[]; pct?: string[]; tones?: Record<string, 'danger' | 'warning' | 'success'> }) {
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">{Object.entries(kpis).map(([k, v]) => <Kpi key={k} label={human(k)} tone={Number(v) > 0 ? tones[k] : undefined} value={v == null ? '—' : moneyKeys.includes(k) ? money(v) : pct.includes(k) ? `${v}%` : typeof v === 'number' ? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(v) : String(v)} />)}</div>;
}

export function NotificationsBell({ api }: { api: ReturnType<typeof wfApi> }) {
  const st = useLoad<{ unread: number; items: any[] }>(() => api.get('/notifications'), 'n');
  return (
    <Card title={`Notifications${st.data?.unread ? ` (${st.data.unread} new)` : ''}`} actions={st.data?.unread ? <button className="btn-ghost" onClick={async () => { await api.post('/notifications/read', {}); st.reload(); }}>Mark all read</button> : undefined}>
      <Async state={st}>{(d) => d.items.length ? <ul className="divide-y divide-border/60 text-sm">{d.items.slice(0, 8).map((n) => <li key={n.id} className="py-2"><div className={n.read ? 'text-ink-secondary' : 'font-medium text-ink-primary'}>{n.link ? <Link className="hover:underline" to={n.link}>{n.title}</Link> : n.title}</div><div className="text-xs text-ink-tertiary">{n.body}</div></li>)}</ul> : <Empty text="You are all caught up." />}</Async>
    </Card>
  );
}
export const memo = useMemo;
