import { useRef, useState } from 'react';
import { useLoad } from '../../ppc/shared';
import { Async, Card, Empty, Modal, Notice, Pill, Table, Tabs, addDays, dateOf, dayNo, errMsg, people, today, useToast, wfApi, type Col, type FieldDef } from '../kit';

export const api = wfApi('project');
export const PRIORITIES = ['Low', 'Normal', 'High', 'Urgent', 'Critical'];

export function useLookups() {
  return useLoad<{ priorities: string[]; projectStatuses: string[]; taskStatuses: { name: string; kind: string; color: string }[]; people: { username: string; displayName: string }[]; me: string }>(() => api.get('/lookups'), 'prj-lookups');
}

/** Create or change a task. When it exists it also shows the checklist, dependencies, subtasks, comments and history. */
export function TaskModal({ projectId, task, lookups, groups, milestones, parentId, onClose, onSaved }: { projectId: number; task?: any; lookups: any; groups: any[]; milestones: any[]; parentId?: number | null; onClose: () => void; onSaved: () => void }) {
  const [tab, setTab] = useState('details');
  const detail = useLoad<any>(() => (task ? api.get(`/tasks/${task.id}`) : Promise.resolve(null)), `task-${task?.id}`);
  const t = detail.data?.task ?? task; const toast = useToast();
  const [comment, setComment] = useState(''); const [item, setItem] = useState(''); const [dep, setDep] = useState('');
  const comments = useLoad<any[]>(() => (task ? api.get('/comments', { entityType: 'Task', entityId: task.id }) : Promise.resolve([])), `task-c-${task?.id}`);
  const siblings = useLoad<any>(() => api.get('/tasks', { projectId, pageSize: 200 }), `sib-${projectId}`);
  const writable = !task || detail.data?.canWrite !== false;
  const fields: FieldDef[] = [
    { key: 'title', label: 'Title', required: true, span: true },
    { key: 'description', label: 'Description', type: 'textarea' },
    { key: 'assigneeUser', label: 'Assignee', type: 'select', options: people(lookups.people) },
    { key: 'reviewerUser', label: 'Reviewer', type: 'select', options: people(lookups.people) },
    { key: 'priority', label: 'Priority', type: 'select', options: PRIORITIES },
    { key: 'status', label: 'Status', type: 'select', options: lookups.taskStatuses.map((s: any) => s.name) },
    { key: 'groupId', label: 'Group', type: 'select', options: groups.map((g) => ({ value: g.id, label: g.name })) },
    { key: 'milestoneId', label: 'Milestone', type: 'select', options: milestones.map((m) => ({ value: m.id, label: m.name })) },
    { key: 'startDate', label: 'Start', type: 'date' }, { key: 'dueDate', label: 'Due', type: 'date' },
    { key: 'estimatedHours', label: 'Estimated hours', type: 'number' }, { key: 'progress', label: 'Progress %', type: 'number' },
    { key: 'taskType', label: 'Type', type: 'select', options: ['Task', 'Bug', 'Feature', 'Review', 'Approval'] }, { key: 'labels', label: 'Labels' },
    { key: 'reminderAt', label: 'Reminder', type: 'datetime' },
  ];
  const initial = task ? { ...t } : { id: 0, version: 0, projectId, parentId: parentId ?? null, title: '', priority: 'Normal', status: lookups.taskStatuses[0]?.name ?? 'To Do', taskType: 'Task', estimatedHours: 0 };
  const save = async (v: Record<string, any>) => {
    const body = { ...v, projectId, id: task?.id ?? 0, version: t?.version ?? 0, assignees: v.assigneeUser ? [v.assigneeUser] : [], groupId: v.groupId ? Number(v.groupId) : null, milestoneId: v.milestoneId ? Number(v.milestoneId) : null, progress: v.progress == null ? null : Number(v.progress), parentId: v.parentId ?? parentId ?? null };
    if (task) await api.put(`/tasks/${task.id}`, body); else await api.post('/tasks', body);
    onSaved();
  };
  const refresh = () => { detail.reload(); comments.reload(); onSaved(); };
  return (
    <Modal title={task ? `${task.taskNo} · ${task.title}` : parentId ? 'New subtask' : 'New task'} onClose={onClose} wide>
      {task && <Tabs active={tab} onChange={setTab} tabs={[{ key: 'details', label: 'Details' }, { key: 'work', label: 'Checklist & dependencies' }, { key: 'sub', label: 'Subtasks', count: detail.data?.subtasks?.length }, { key: 'talk', label: 'Comments', count: comments.data?.length }, { key: 'history', label: 'History' }]} />}
      <div className="pt-3">
        {tab === 'details' && (writable ? <InlineForm fields={fields} initial={initial} onSave={save} onClose={onClose} /> : <Notice error="You can view this task but not change it." />)}
        {task && tab === 'work' && <Async state={detail}>{(d) => (
          <div className="space-y-4">{toast.node}
            <div><h3 className="mb-1 text-sm font-semibold">Checklist</h3>
              {d.checklist.map((c: any) => <label key={c.id} className="flex items-center gap-2 py-0.5 text-sm"><input type="checkbox" disabled={!writable} checked={c.done} onChange={async (e) => { await toast.run(() => api.put(`/tasks/${task.id}/checklist/${c.id}`, { done: e.target.checked })); refresh(); }} /><span className={c.done ? 'line-through text-ink-tertiary' : ''}>{c.text}</span>{writable && <button type="button" className="btn-ghost ml-auto text-xs" onClick={async () => { await toast.run(() => api.del(`/tasks/${task.id}/checklist/${c.id}`)); refresh(); }}>Remove</button>}</label>)}
              {writable && <form className="mt-1 flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (!item.trim()) return; await toast.run(() => api.post(`/tasks/${task.id}/checklist`, { text: item })); setItem(''); refresh(); }}><input className="input-field" placeholder="Add a checklist item" value={item} onChange={(e) => setItem(e.target.value)} /><button className="btn-secondary">Add</button></form>}</div>
            <div><h3 className="mb-1 text-sm font-semibold">Depends on</h3>
              {d.dependsOn.length ? d.dependsOn.map((x: any) => <div key={x.id} className="flex items-center gap-2 py-0.5 text-sm"><span>{x.taskNo} · {x.title}</span><Pill text={x.status} />{x.lagDays ? <span className="text-xs text-ink-tertiary">+{x.lagDays} d</span> : null}{writable && <button type="button" className="btn-ghost ml-auto text-xs" onClick={async () => { await toast.run(() => api.del(`/tasks/${task.id}/dependencies/${x.id}`)); refresh(); }}>Remove</button>}</div>) : <p className="text-sm text-ink-secondary">No predecessors.</p>}
              {writable && <form className="mt-1 flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (!dep) return; await toast.run(() => api.post(`/tasks/${task.id}/dependencies`, { dependsOnId: Number(dep), lagDays: 0 })); setDep(''); refresh(); }}>
                <select className="input-field" value={dep} onChange={(e) => setDep(e.target.value)}><option value="">Choose a task…</option>{(siblings.data?.items ?? []).filter((s: any) => s.id !== task.id).map((s: any) => <option key={s.id} value={s.id}>{s.taskNo} · {s.title}</option>)}</select><button className="btn-secondary">Add</button></form>}
              {d.blocks.length > 0 && <p className="mt-2 text-xs text-ink-secondary">Blocks: {d.blocks.map((b: any) => b.taskNo).join(', ')}</p>}</div>
          </div>)}</Async>}
        {task && tab === 'sub' && <Async state={detail}>{(d) => <SubtaskList parent={task} list={d.subtasks} canAdd={writable} lookups={lookups} groups={groups} milestones={milestones} projectId={projectId} onChanged={refresh} />}</Async>}
        {task && tab === 'talk' && <div className="space-y-3">{toast.node}
          <Async state={comments}>{(rows) => rows.length ? <ul className="space-y-2">{rows.map((c) => <li key={c.id} className="rounded-md bg-surface-secondary p-2 text-sm"><div className="text-xs text-ink-tertiary">{c.createdBy} · {dateOf(c.createdAt)}</div><div className="whitespace-pre-wrap">{c.body}</div></li>)}</ul> : <Empty text="No comments yet. Use @username to notify someone." />}</Async>
          <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (!comment.trim()) return; await toast.run(() => api.post('/comments', { entityType: 'Task', entityId: task.id, body: comment, parentId: null, title: null, isInternal: false })); setComment(''); comments.reload(); }}><input className="input-field" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Write a comment" /><button className="btn-primary">Post</button></form></div>}
        {task && tab === 'history' && <Async state={detail}>{(d) => d.history.length ? <ul className="space-y-1 text-sm">{d.history.map((h: any, i: number) => <li key={i}><span className="text-ink-tertiary">{dateOf(h.at)} · {h.actor}</span> — {h.action} {h.detail}</li>)}</ul> : <Empty text="No history yet." />}</Async>}
      </div>
    </Modal>
  );
}
function SubtaskList({ parent, list, canAdd, lookups, groups, milestones, projectId, onChanged }: any) {
  const [add, setAdd] = useState(false);
  return <div className="space-y-2">{list.length ? list.map((s: any) => <div key={s.id} className="flex items-center gap-2 text-sm"><span>{s.taskNo} · {s.title}</span><Pill text={s.status} /><span className="ml-auto text-xs text-ink-tertiary">{s.assigneeUser ?? ''} {dateOf(s.dueDate)}</span></div>) : <Empty text="No subtasks." />}
    {canAdd && <button className="btn-secondary" onClick={() => setAdd(true)}>Add subtask</button>}
    {add && <TaskModal projectId={projectId} parentId={parent.id} lookups={lookups} groups={groups} milestones={milestones} onClose={() => setAdd(false)} onSaved={() => { setAdd(false); onChanged(); }} />}</div>;
}
function InlineForm({ fields, initial, onSave, onClose }: { fields: FieldDef[]; initial: any; onSave: (v: any) => Promise<void>; onClose: () => void }) {
  const [v, setV] = useState<Record<string, any>>(initial); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const go = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setErr(null); try { const o = { ...v }; for (const f of fields) { if (f.type === 'number') o[f.key] = o[f.key] === '' || o[f.key] == null ? null : Number(o[f.key]); else if (o[f.key] === '') o[f.key] = null; } await onSave(o); onClose(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); } };
  return <form onSubmit={go} className="space-y-3"><Notice error={err} /><div className="grid gap-3 sm:grid-cols-2">{fields.map((f) => (
    <label key={f.key} className={`block ${f.span || f.type === 'textarea' ? 'sm:col-span-2' : ''}`}><span className="ctl-label">{f.label}{f.required ? ' *' : ''}</span>
      {f.type === 'textarea' ? <textarea className="input-field min-h-[64px]" value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
        : f.type === 'select' ? <select className="input-field" value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })}><option value="">—</option>{(f.options ?? []).map((o) => typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          : <input className="input-field" required={f.required} step={f.type === 'number' ? 'any' : undefined} type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : f.type === 'datetime' ? 'datetime-local' : 'text'} value={f.type === 'date' ? String(v[f.key] ?? '').slice(0, 10) : f.type === 'datetime' ? String(v[f.key] ?? '').slice(0, 16) : v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />}
    </label>))}</div><div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save task'}</button></div></form>;
}

/** Table view with filters, sorting, bulk changes and export. */
export function TaskTable({ params, lookups, canWrite, onOpen, onNew, hideProject, reloadKey = 0 }: { params: Record<string, unknown>; lookups: any; canWrite: boolean; onOpen: (t: any) => void; onNew?: () => void; hideProject?: boolean; reloadKey?: number }) {
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [assignee, setAssignee] = useState(''); const [sel, setSel] = useState<Set<any>>(new Set());
  const [sort, setSort] = useState('');
  const st = useLoad<any>(() => api.get('/tasks', { ...params, q, status, assignee, sort, pageSize: 200 }), JSON.stringify([params, q, status, assignee, sort, reloadKey]));
  const toast = useToast();
  const bulk = async (action: string, value: string) => { const r = await toast.run(() => api.post('/tasks/bulk', { ids: [...sel], action, value, groupId: null })); if (r) { toast.setMsg({ ok: r.skipped?.length ? `Updated ${r.updated}. Skipped ${r.skipped.length}.` : `Updated ${r.updated ?? sel.size} tasks.` }); setSel(new Set()); st.reload(); } };
  const cols: Col[] = [
    { key: 'taskNo', label: 'Task' }, { key: 'title', label: 'Title', render: (r) => <span style={{ paddingLeft: r.parentId ? 14 : 0 }}>{r.parentId ? '↳ ' : ''}{r.title}</span> },
    ...(hideProject ? [] : [{ key: 'projectCode', label: 'Project' } as Col]),
    { key: 'status', label: 'Status', render: (r) => <Pill text={r.status} /> }, { key: 'priority', label: 'Priority', render: (r) => <Pill text={r.priority} /> },
    { key: 'assignees', label: 'Assigned to' }, { key: 'dueDate', label: 'Due', render: (r) => <span className={r.dueDate && r.dueDate.slice(0, 10) < today() && !['Completed', 'Cancelled'].includes(r.status) ? 'text-danger' : ''}>{dateOf(r.dueDate)}</span> },
    { key: 'progress', label: 'Progress', render: (r) => <div className="flex items-center gap-2"><div className="h-1.5 w-16 rounded bg-surface-tertiary"><div className="h-1.5 rounded bg-brand-600" style={{ width: `${r.progress}%` }} /></div><span className="text-xs">{r.progress}%</span></div> },
    { key: 'actualHours', label: 'Hours', align: 'right', render: (r) => `${r.actualHours}/${r.estimatedHours}` },
  ];
  return (
    <Card title="Tasks" actions={<div className="flex flex-wrap gap-2">
      <input className="input-field w-40" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tasks" />
      <select className="input-field w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{lookups.taskStatuses.map((s: any) => <option key={s.name}>{s.name}</option>)}</select>
      <select className="input-field w-36" value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Assignee"><option value="">Anyone</option>{lookups.people.map((p: any) => <option key={p.username} value={p.username}>{p.displayName}</option>)}</select>
      <select className="input-field w-36" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort"><option value="">Board order</option><option value="due">Due date</option><option value="priority">Priority</option></select>
      <button className="btn-secondary" onClick={() => toast.run(() => api.download('/tasks', { ...params, q, status, assignee, export: true }, 'tasks.csv'))}>Export</button>
      {canWrite && onNew && <button className="btn-primary" onClick={onNew}>New task</button>}</div>}>
      {toast.node}
      {sel.size > 0 && canWrite && <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md bg-brand-50 p-2 text-sm"><b>{sel.size} selected</b>
        <select className="input-field w-40" value="" onChange={(e) => e.target.value && bulk('status', e.target.value)}><option value="">Set status…</option>{lookups.taskStatuses.map((s: any) => <option key={s.name}>{s.name}</option>)}</select>
        <select className="input-field w-40" value="" onChange={(e) => e.target.value && bulk('priority', e.target.value)}><option value="">Set priority…</option>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>
        <select className="input-field w-40" value="" onChange={(e) => e.target.value && bulk('assign', e.target.value)}><option value="">Assign to…</option>{lookups.people.map((p: any) => <option key={p.username} value={p.username}>{p.displayName}</option>)}</select>
        <button className="btn-secondary" onClick={() => confirm('Archive the selected tasks?') && bulk('archive', '')}>Archive</button></div>}
      <Async state={st}>{(d) => <Table cols={cols} rows={d.items} onRow={onOpen} selected={canWrite ? sel : undefined} onSelect={canWrite ? setSel : undefined} empty="No tasks match." />}</Async>
    </Card>
  );
}

/** Kanban: lanes are the project's groups; dropping a card moves it and sets the lane's status. */
export function Kanban({ projectId, groups, canWrite, onOpen, reloadKey, onChanged }: { projectId: number; groups: any[]; canWrite: boolean; onOpen: (t: any) => void; reloadKey: number; onChanged: () => void }) {
  const st = useLoad<any>(() => api.get('/tasks', { projectId, topLevel: true, pageSize: 500 }), `kb-${projectId}-${reloadKey}`);
  const toast = useToast(); const [drag, setDrag] = useState<any>(null); const [over, setOver] = useState<number | null>(null);
  const drop = async (g: any, index: number) => { if (!drag) return; const t = drag; setDrag(null); setOver(null); const r = await toast.run(() => api.post(`/tasks/${t.id}/move`, { groupId: g.id, status: null, index, version: t.version })); if (r) { st.reload(); onChanged(); } else st.reload(); };
  return <div className="space-y-2">{toast.node}<Async state={st}>{(d) => (
    <div className="grid gap-3 overflow-x-auto md:grid-cols-3 xl:grid-cols-5">{groups.map((g) => {
      const cards = d.items.filter((t: any) => t.groupId === g.id);
      return <div key={g.id} onDragOver={(e) => { if (canWrite) { e.preventDefault(); setOver(g.id); } }} onDrop={() => drop(g, cards.length)} onDragLeave={() => setOver(null)}
        className={`min-h-[160px] min-w-[210px] rounded-lg border p-2 ${over === g.id ? 'border-brand-500 bg-brand-50' : 'border-border bg-surface-secondary'}`}>
        <div className="mb-2 flex items-center justify-between"><div className="flex items-center gap-2 text-sm font-semibold"><span className="h-2.5 w-2.5 rounded-full" style={{ background: g.color }} />{g.name}</div><span className="text-xs text-ink-tertiary">{cards.length}</span></div>
        <div className="space-y-2">{cards.map((t: any, i: number) => (
          <div key={t.id} draggable={canWrite} onDragStart={() => setDrag(t)} onDragEnd={() => { setDrag(null); setOver(null); }} onDrop={(e) => { e.stopPropagation(); drop(g, i); }} onClick={() => onOpen(t)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(t)}
            className="cursor-pointer rounded-md border border-border bg-surface p-2 text-sm shadow-sm hover:border-brand-400">
            <div className="font-medium text-ink-primary">{t.title}</div>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-ink-secondary"><span>{t.taskNo}</span><Pill text={t.priority} />{t.assignees && <span>{String(t.assignees).split(',')[0]}</span>}{t.dueDate && <span className={t.dueDate.slice(0, 10) < today() && t.status !== 'Completed' ? 'text-danger' : ''}>{dateOf(t.dueDate)}</span>}</div>
            <div className="mt-1 h-1 rounded bg-surface-tertiary"><div className="h-1 rounded bg-brand-600" style={{ width: `${t.progress}%` }} /></div></div>))}
          {!cards.length && <p className="py-4 text-center text-xs text-ink-tertiary">No tasks</p>}</div></div>;
    })}</div>)}</Async></div>;
}

/** Gantt: bars from the real start and due dates; drag a bar to move it, drag its right edge to change the due date. Dependencies are drawn as arrows. */
export function Gantt({ projectId, canWrite, onOpen, reloadKey }: { projectId: number; canWrite: boolean; onOpen?: (t: any) => void; reloadKey?: number }) {
  const [scale, setScale] = useState<'day' | 'week' | 'month'>('week'); const [zoom, setZoom] = useState(1);
  const st = useLoad<any>(() => api.get('/gantt', { projectId }), `gantt-${projectId}-${reloadKey ?? 0}`); const toast = useToast();
  const px = (scale === 'day' ? 28 : scale === 'week' ? 8 : 3) * zoom;
  const dragRef = useRef<{ id: number; mode: 'move' | 'end'; x: number; start: string; due: string; version: number } | null>(null);
  const [live, setLive] = useState<Record<number, { s: string; e: string }>>({});
  return <div className="space-y-2">{toast.node}
    <div className="flex flex-wrap items-center gap-2"><Tabs active={scale} onChange={(k) => setScale(k as any)} tabs={[{ key: 'day', label: 'Day' }, { key: 'week', label: 'Week' }, { key: 'month', label: 'Month' }]} />
      <button className="btn-secondary" onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))}>Zoom out</button><button className="btn-secondary" onClick={() => setZoom((z) => Math.min(4, z * 1.25))}>Zoom in</button>
      <span className="text-xs text-ink-secondary">Red = critical path · dark red = overdue{canWrite ? ' · drag bars to reschedule' : ''}</span></div>
    <Async state={st}>{(d) => {
      const tasks = d.tasks.filter((t: any) => t.startDate || t.dueDate).map((t: any) => ({ ...t, s: (t.startDate ?? t.dueDate).slice(0, 10), e: (t.dueDate ?? t.startDate).slice(0, 10) }));
      if (!tasks.length) return <Empty text="No tasks with dates yet. Give tasks a start and due date to see them here." />;
      const min = tasks.reduce((m: string, t: any) => (t.s < m ? t.s : m), tasks[0].s); const max = tasks.reduce((m: string, t: any) => (t.e > m ? t.e : m), tasks[0].e);
      const from = addDays(min, -3); const total = dayNo(max) - dayNo(from) + 10; const rowH = 28; const w = total * px; const pos = (iso: string) => (dayNo(iso) - dayNo(from)) * px;
      const eff = (t: any) => live[t.id] ?? { s: t.s, e: t.e }; const idx = new Map<number, number>(tasks.map((t: any, i: number) => [t.id, i]));
      const ticks: { x: number; label: string }[] = []; for (let i = 0; i < total; i++) { const iso = addDays(from, i); const dt = new Date(iso + 'T00:00:00Z'); if (scale === 'day' || (scale === 'week' && dt.getUTCDay() === 1) || (scale === 'month' && dt.getUTCDate() === 1)) ticks.push({ x: i * px, label: scale === 'month' ? dt.toLocaleString('en', { month: 'short', year: '2-digit', timeZone: 'UTC' }) : iso.slice(5) }); }
      const onMove = (e: React.MouseEvent) => { const g = dragRef.current; if (!g) return; const dd = Math.round((e.clientX - g.x) / px); setLive((l) => ({ ...l, [g.id]: g.mode === 'move' ? { s: addDays(g.start, dd), e: addDays(g.due, dd) } : { s: g.start, e: addDays(g.due, Math.max(dd, dayNo(g.start) - dayNo(g.due))) } })); };
      const onUp = async () => { const g = dragRef.current; dragRef.current = null; if (!g) return; const cur = live[g.id]; if (!cur || (cur.s === g.start && cur.e === g.due)) { setLive({}); return; }
        await toast.run(() => api.put(`/tasks/${g.id}/dates`, { startDate: cur.s, dueDate: cur.e, version: g.version }), 'Dates updated.'); setLive({}); st.reload(); };
      return <div className="overflow-auto rounded-lg border border-border" onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}>
        <div className="flex" style={{ width: 230 + w }}>
          <div className="sticky left-0 z-10 w-[230px] shrink-0 border-r border-border bg-surface"><div className="h-7 border-b border-border px-2 text-xs leading-7 text-ink-secondary">Task</div>{tasks.map((t: any) => <div key={t.id} className="truncate border-b border-border/50 px-2 text-xs leading-7 hover:bg-surface-secondary" style={{ height: rowH, paddingLeft: t.parentId ? 16 : 8 }} title={t.title}><button onClick={() => onOpen?.(t)} className="text-left hover:underline">{t.taskNo} {t.title}</button></div>)}</div>
          <div className="relative" style={{ width: w }}>
            <div className="relative h-7 border-b border-border">{ticks.map((k) => <span key={k.x} className="absolute top-0 border-l border-border/60 pl-1 text-[10px] leading-7 text-ink-tertiary" style={{ left: k.x }}>{k.label}</span>)}</div>
            <svg width={w} height={tasks.length * rowH} className="absolute left-0 top-7" aria-hidden="true">
              <defs><marker id="arr" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#64748b" /></marker></defs>
              <line x1={pos(today())} x2={pos(today())} y1={0} y2={tasks.length * rowH} stroke="#2563eb" strokeDasharray="3 3" />
              {d.dependencies.map((dp: any, i: number) => { const a = idx.get(dp.dependsOnId), b = idx.get(dp.taskId); if (a == null || b == null) return null; const ta = eff(tasks[a]), tb = eff(tasks[b]); const x1 = pos(ta.e) + px, y1 = a * rowH + rowH / 2, x2 = pos(tb.s), y2 = b * rowH + rowH / 2; return <path key={i} d={`M${x1},${y1} C${x1 + 12},${y1} ${x2 - 12},${y2} ${x2},${y2}`} fill="none" stroke="#64748b" strokeWidth={1} markerEnd="url(#arr)" />; })}
            </svg>
            {tasks.map((t: any, i: number) => { const c = eff(t); const left = pos(c.s); const width = Math.max(px, (dayNo(c.e) - dayNo(c.s) + 1) * px); const colour = t.status === 'Completed' ? '#16a34a' : t.overdue ? '#991b1b' : t.critical ? '#ef4444' : '#1e3a8a';
              return <div key={t.id} className="absolute" style={{ top: 28 + i * rowH + 5, left, width, height: rowH - 10 }}>
                <div className="relative h-full overflow-hidden rounded" style={{ background: colour, opacity: 0.9, cursor: canWrite ? 'grab' : 'default' }} title={`${t.title}: ${dateOf(c.s)} → ${dateOf(c.e)} · ${t.progress}%`}
                  onMouseDown={(e) => { if (!canWrite) return; dragRef.current = { id: t.id, mode: 'move', x: e.clientX, start: t.s, due: t.e, version: t.version }; }}>
                  <div className="h-full bg-white/30" style={{ width: `${100 - t.progress}%`, marginLeft: `${t.progress}%` }} />
                  {canWrite && <span className="absolute right-0 top-0 h-full w-2 cursor-ew-resize" onMouseDown={(e) => { e.stopPropagation(); dragRef.current = { id: t.id, mode: 'end', x: e.clientX, start: t.s, due: t.e, version: t.version }; }} />}</div></div>; })}
            {d.milestones.filter((m: any) => m.plannedDate).map((m: any) => <div key={m.id} className="absolute top-7 h-full border-l-2 border-dashed border-amber-500" style={{ left: pos(m.plannedDate.slice(0, 10)) }} title={`Milestone: ${m.name}`}><span className="absolute left-1 top-0 whitespace-nowrap text-[10px] text-amber-600">◆ {m.name}</span></div>)}
          </div></div></div>; }}</Async></div>;
}

/** Calendar of due dates and milestones for a month. A task can be dragged to another day. */
export function TaskCalendar({ projectId, mine, canWrite, onOpen }: { projectId?: number; mine?: boolean; canWrite: boolean; onOpen: (t: any) => void }) {
  const [month, setMonth] = useState(() => today().slice(0, 7)); const toast = useToast();
  const first = month + '-01'; const dow = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7; const start = addDays(first, -dow); const end = addDays(start, 41);
  const st = useLoad<any>(() => api.get('/calendar', { from: start, to: end, projectId, mine }), `cal-${month}-${projectId}-${mine}`);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i)); const shift = (n: number) => { const d = new Date(first + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); setMonth(d.toISOString().slice(0, 7)); };
  const move = async (t: any, day: string) => { const span = t.startDate && t.dueDate ? dayNo(t.dueDate.slice(0, 10)) - dayNo(t.startDate.slice(0, 10)) : 0; await toast.run(() => api.put(`/tasks/${t.id}/dates`, { startDate: t.startDate ? addDays(day, -span) : null, dueDate: day, version: t.version }), 'Task moved.'); st.reload(); };
  return <div className="space-y-2">{toast.node}<div className="flex items-center gap-2"><button className="btn-secondary" onClick={() => shift(-1)} aria-label="Previous month">‹</button><b className="w-40 text-center">{new Date(first + 'T00:00:00Z').toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b><button className="btn-secondary" onClick={() => shift(1)} aria-label="Next month">›</button><button className="btn-ghost" onClick={() => setMonth(today().slice(0, 7))}>Today</button></div>
    <Async state={st}>{(d) => <div className="grid grid-cols-7 overflow-hidden rounded-lg border border-border text-xs">
      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n) => <div key={n} className="border-b border-border bg-surface-secondary p-1 text-center font-medium">{n}</div>)}
      {days.map((day) => { const items = d.tasks.filter((t: any) => t.dueDate?.slice(0, 10) === day); const ms = d.milestones.filter((m: any) => m.plannedDate?.slice(0, 10) === day);
        return <div key={day} onDragOver={(e) => canWrite && e.preventDefault()} onDrop={(e) => { const id = Number(e.dataTransfer.getData('text/plain')); const t = d.tasks.find((x: any) => x.id === id); if (t && canWrite) move(t, day); }} className={`min-h-[84px] border-b border-r border-border/60 p-1 ${day.slice(0, 7) !== month ? 'bg-surface-secondary/60 text-ink-tertiary' : ''} ${day === today() ? 'bg-brand-50' : ''}`}>
          <div className="text-right">{+day.slice(8)}</div>
          {ms.map((m: any) => <div key={'m' + m.id} className="truncate text-amber-600">◆ {m.name}</div>)}
          {items.slice(0, 4).map((t: any) => <div key={t.id} draggable={canWrite} onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.id))} onClick={() => onOpen(t)} className={`mb-0.5 cursor-pointer truncate rounded px-1 py-0.5 ${t.overdue ? 'bg-danger-bg text-danger' : t.status === 'Completed' ? 'bg-success-bg text-success' : 'bg-info-bg text-info'}`} title={t.title}>{t.title}</div>)}
          {items.length > 4 && <div className="text-ink-tertiary">+{items.length - 4} more</div>}</div>; })}</div>}</Async></div>;
}

/** Timeline: one row per person with their scheduled tasks placed on a common time scale. */
export function Timeline({ projectId }: { projectId: number }) {
  const st = useLoad<any>(() => api.get('/gantt', { projectId }), `tl-${projectId}`);
  return <Async state={st}>{(d) => {
    const tasks = d.tasks.filter((t: any) => t.startDate && t.dueDate); if (!tasks.length) return <Empty text="No scheduled tasks yet." />;
    const who = (t: any) => String(t.assignees ?? t.assigneeUser ?? 'Unassigned').split(',')[0];
    const names = [...new Set<string>(tasks.map(who))];
    const min = tasks.reduce((m: string, t: any) => (t.startDate < m ? t.startDate : m), tasks[0].startDate).slice(0, 10); const max = tasks.reduce((m: string, t: any) => (t.dueDate > m ? t.dueDate : m), tasks[0].dueDate).slice(0, 10); const span = Math.max(1, dayNo(max) - dayNo(min) + 1);
    return <div className="space-y-2">{names.map((p) => <div key={p} className="flex items-center gap-2"><div className="w-28 shrink-0 truncate text-sm">{p}</div><div className="relative h-8 flex-1 rounded bg-surface-secondary">{tasks.filter((t: any) => who(t) === p).map((t: any) => <div key={t.id} title={`${t.title} ${dateOf(t.startDate)}–${dateOf(t.dueDate)}`} className="absolute top-1 h-6 overflow-hidden rounded bg-brand-700 px-1 text-[10px] leading-6 text-white" style={{ left: `${((dayNo(t.startDate.slice(0, 10)) - dayNo(min)) / span) * 100}%`, width: `${Math.max(1.5, ((dayNo(t.dueDate.slice(0, 10)) - dayNo(t.startDate.slice(0, 10)) + 1) / span) * 100)}%` }}>{t.title}</div>)}</div></div>)}
      <div className="flex justify-between pl-[7.5rem] text-xs text-ink-tertiary"><span>{dateOf(min)}</span><span>{dateOf(max)}</span></div></div>; }}</Async>;
}

/** Workload: weekly allocation per person from resource planning. */
export function Workload({ weeks = 8 }: { weeks?: number }) {
  const st = useLoad<any>(() => api.get('/resources/workload', { weeks }), `wl-${weeks}`);
  return <Async state={st}>{(d) => !d.people.length ? <Empty text="No resource allocations yet. Plan people on the Resource Management page." /> : (
    <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-ink-secondary"><th className="p-2">Person</th>{(d.people[0]?.weeks ?? []).map((w: any) => <th key={w.weekStart} className="p-2 text-center">{dateOf(w.weekStart).slice(0, 5)}</th>)}</tr></thead>
      <tbody>{d.people.map((p: any) => <tr key={p.username} className="border-t border-border/60"><td className="p-2">{p.displayName}<div className="text-xs text-ink-tertiary">{(p.projects ?? []).join(', ')}</div></td>{p.weeks.map((c: any, i: number) => <td key={i} className="p-1 text-center"><div title={`Logged ${c.loggedHours} h · tasks due ${c.taskHours} h`} className={`rounded px-1 py-1 text-xs ${c.over ? 'bg-danger-bg text-danger' : c.allocationPct >= 80 ? 'bg-warning-bg text-warning' : c.allocationPct > 0 ? 'bg-info-bg text-info' : 'text-ink-tertiary'}`}>{c.allocationPct ? `${c.allocationPct}%` : '—'}</div></td>)}</tr>)}</tbody></table>
      <p className="mt-2 text-xs text-ink-secondary">Red means more than 100% allocated that week. Hours in a full week: {d.hoursPerWeek}.</p></div>)}</Async>;
}
