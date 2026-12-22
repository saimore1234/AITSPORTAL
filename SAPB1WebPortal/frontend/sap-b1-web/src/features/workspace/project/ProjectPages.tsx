import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLoad } from '../../ppc/shared';
import {
  AddButton, Async, AutoChart, Card, Empty, ExportButton, FormModal, Kpi, KpiGrid, Modal, NotificationsBell, Notice, Pager, Pill, Screen, SearchBox, Table, Tabs, dateOf, dateTimeOf, human, money, people, today, useList, useToast,
  type Col, type FieldDef
} from '../kit';
import { Gantt, Kanban, TaskCalendar, TaskModal, TaskTable, Timeline, Workload, api, useLookups } from './Tasks';

const PROJECT_TYPES = ['Implementation', 'Development', 'Consulting', 'Installation', 'Support', 'Internal', 'Other'];
const BILLING = ['Fixed', 'Time & Material', 'Non-billable', 'Retainer'];

function projectFields(lk: any): FieldDef[] {
  return [
    { key: 'name', label: 'Project name', required: true }, { key: 'code', label: 'Project code', hint: 'Leave empty to use the project number' },
    { key: 'projectType', label: 'Type', type: 'select', options: PROJECT_TYPES }, { key: 'category', label: 'Category' },
    { key: 'customerName', label: 'Customer' }, { key: 'contactPerson', label: 'Contact person' },
    { key: 'managerUser', label: 'Project manager', type: 'select', options: people(lk.people) }, { key: 'ownerUser', label: 'Owner', type: 'select', options: people(lk.people) },
    { key: 'department', label: 'Department' }, { key: 'branch', label: 'Branch' },
    { key: 'priority', label: 'Priority', type: 'select', options: lk.priorities }, { key: 'status', label: 'Status', type: 'select', options: lk.projectStatuses },
    { key: 'startDate', label: 'Start date', type: 'date' }, { key: 'plannedEnd', label: 'Planned end', type: 'date' },
    { key: 'actualStart', label: 'Actual start', type: 'date' }, { key: 'actualEnd', label: 'Actual end', type: 'date' },
    { key: 'estimatedBudget', label: 'Estimated budget', type: 'number' }, { key: 'approvedBudget', label: 'Approved budget', type: 'number' },
    { key: 'currency', label: 'Currency' }, { key: 'billingType', label: 'Billing type', type: 'select', options: BILLING },
    { key: 'projectValue', label: 'Project value', type: 'number' }, { key: 'expectedRevenue', label: 'Expected revenue', type: 'number' },
    { key: 'tags', label: 'Tags' }, { key: 'description', label: 'Description', type: 'textarea' }, { key: 'notes', label: 'Notes', type: 'textarea' },
  ];
}
export const blankProject = (lk: any) => ({ id: 0, version: 0, priority: 'Normal', status: 'Planning', currency: 'INR', billingType: 'Fixed', projectType: 'Implementation', managerUser: lk.me, estimatedBudget: 0, approvedBudget: 0, projectValue: 0, expectedRevenue: 0 });

/* ---------------------------------------------------------------- dashboard */
export function ProjectDashboard() {
  const st = useLoad<any>(() => api.get('/dashboard'), 'pd'); const nav = useNavigate();
  return <Screen title="Project Dashboard" subtitle="Live figures from the projects, tasks, timesheets and budgets you can see." actions={<><Link className="btn-secondary" to="/adv-project/my-tasks">My tasks</Link><Link className="btn-primary" to="/adv-project/projects?new=1">New project</Link></>}>
    <Async state={st}>{(d) => <>
      <KpiGrid kpis={d.kpis} money={['approvedBudget', 'actualCost']} pct={['utilizationPct']} tones={{ delayedProjects: 'danger', overdueTasks: 'danger', atRiskProjects: 'warning', pendingApprovals: 'warning' }} />
      <div className="grid gap-4 lg:grid-cols-2">
        <AutoChart title="Project status distribution" data={d.charts.statusDistribution} kind="pie" />
        <AutoChart title="Task completion trend" data={d.charts.taskCompletionTrend} kind="line" />
        <AutoChart title="Monthly progress" data={d.charts.monthlyProgress} />
        <AutoChart title="Resource workload (hours, next weeks)" data={d.charts.resourceWorkload} />
        <AutoChart title="Budget utilization" data={d.charts.budgetUtilization} />
        <Card title="Delayed projects">{d.charts.delayedProjects?.length ? <Table cols={[{ key: 'code', label: 'Project' }, { key: 'name', label: 'Name' }, { key: 'plannedEnd', label: 'Planned end', render: (r) => dateOf(r.plannedEnd) }, { key: 'daysLate', label: 'Days late', align: 'right' }]} rows={d.charts.delayedProjects} onRow={(r) => nav(`/adv-project/projects/${r.id}`)} /> : <Empty text="Nothing is late." />}</Card>
      </div>
      <NotificationsBell api={api} /></>}</Async></Screen>;
}

/* ---------------------------------------------------------------- project list */
export function ProjectList({ mine }: { mine?: boolean }) {
  const lk = useLookups(); const nav = useNavigate(); const [sp, setSp] = useSearchParams();
  const [status, setStatus] = useState(''); const [archived, setArchived] = useState(false); const [priority, setPriority] = useState('');
  const list = useList<any>(api, '/projects', { status, priority, archived, mine }); const [form, setForm] = useState(false); const toast = useToast();
  useEffect(() => { if (sp.get('new')) { setForm(true); sp.delete('new'); setSp(sp, { replace: true }); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const cols: Col[] = [
    { key: 'projectNo', label: 'Project' }, { key: 'name', label: 'Name', render: (r) => <span className="font-medium">{r.name}<div className="text-xs font-normal text-ink-tertiary">{r.code} {r.customerName ? `· ${r.customerName}` : ''}</div></span> },
    { key: 'managerUser', label: 'Manager' }, { key: 'status', label: 'Status', render: (r) => <span className="flex items-center gap-1"><Pill text={r.status} />{r.delayed && <span className="badge-danger">Delayed</span>}</span> }, { key: 'priority', label: 'Priority', render: (r) => <Pill text={r.priority} /> },
    { key: 'plannedEnd', label: 'Planned end', render: (r) => dateOf(r.plannedEnd) },
    { key: 'progress', label: 'Progress', render: (r) => <div className="flex items-center gap-2"><div className="h-1.5 w-20 rounded bg-surface-tertiary"><div className="h-1.5 rounded bg-brand-600" style={{ width: `${Math.round(r.progress)}%` }} /></div><span className="text-xs">{Math.round(r.progress)}%</span></div> },
    { key: 'tasks', label: 'Tasks', align: 'right', render: (r) => `${r.doneCount}/${r.taskCount}` }, { key: 'actualCost', label: 'Cost / budget', align: 'right', render: (r) => `${money(r.actualCost)} / ${money(r.approvedBudget)}` },
  ];
  return <Screen title={mine ? 'My Projects' : 'All Projects'} actions={<><ExportButton onClick={() => toast.run(() => api.download('/projects', { status, priority, archived, mine, export: true }, 'projects.csv'))} /><AddButton label="New project" onClick={() => setForm(true)} /></>}>
    {toast.node}
    <Card>
      <div className="mb-3 flex flex-wrap gap-2"><div className="w-56"><SearchBox value={list.q} onChange={list.setQ} placeholder="Search projects" /></div>
        <select className="input-field w-40" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{lk.data?.projectStatuses.map((s) => <option key={s}>{s}</option>)}</select>
        <select className="input-field w-36" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority"><option value="">All priorities</option>{lk.data?.priorities.map((s) => <option key={s}>{s}</option>)}</select>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />Archived</label></div>
      <Async state={list}>{(d) => <><Table cols={cols} rows={d.items} onRow={(r) => nav(`/adv-project/projects/${r.id}`)} empty="No projects yet. Create the first one." /><Pager page={list.page} size={list.size} total={d.total} onPage={list.setPage} /></>}</Async>
    </Card>
    {form && lk.data && <FormModal title="New project" wide fields={projectFields(lk.data)} initial={blankProject(lk.data)} onClose={() => setForm(false)} onSave={async (v) => { const r = await api.post('/projects', v); nav(`/adv-project/projects/${r.id}`); }} />}
  </Screen>;
}

/* ---------------------------------------------------------------- project workspace */
export function ProjectWorkspace() {
  const { id } = useParams(); const pid = Number(id); const nav = useNavigate(); const lk = useLookups(); const toast = useToast();
  const [tab, setTab] = useState('overview'); const [view, setView] = useState('Kanban'); const [edit, setEdit] = useState(false); const [taskOpen, setTaskOpen] = useState<any>(null); const [newTask, setNewTask] = useState(false); const [bump, setBump] = useState(0);
  const st = useLoad<any>(() => api.get(`/projects/${pid}`), `pw-${pid}-${bump}`);
  const groups = useLoad<any[]>(() => api.get(`/projects/${pid}/groups`), `pg-${pid}`); const ms = useLoad<any[]>(() => api.get('/milestones', { projectId: pid }), `pm-${pid}-${bump}`);
  const changed = () => setBump((n) => n + 1);
  return <Async state={st}>{(d) => {
    const p = d.project; const w = d.canWrite; const lead = d.isLead;
    const act = (path: string, ok: string, body?: unknown, confirmText?: string) => async () => { if (confirmText && !confirm(confirmText)) return; const r = await toast.run(() => api.post(`/projects/${pid}${path}`, body ?? {}), ok); if (r !== undefined) changed(); };
    return <Screen title={`${p.projectNo} · ${p.name}`} subtitle={<span className="flex flex-wrap items-center gap-2"><Pill text={p.status} /><Pill text={p.priority} />{p.archivedAt && <span className="badge-neutral">Archived</span>}<span>{p.customerName}</span></span>}
      actions={<>
        {w && <button className="btn-secondary" onClick={() => setEdit(true)}>Edit</button>}
        <button className="btn-secondary" onClick={async () => { const r = await toast.run(() => api.post(`/projects/${pid}/duplicate`, {})); if (r) nav(`/adv-project/projects/${r.id}`); }}>Duplicate</button>
        {lead && !p.archivedAt && !['Closed', 'Cancelled'].includes(p.status) && <button className="btn-secondary" onClick={act('/close', 'Project closed.', { force: false, remarks: null }, 'Close this project?')}>Close</button>}
        {lead && (p.archivedAt ? <button className="btn-secondary" onClick={act('/restore', 'Project restored.')}>Restore</button> : <button className="btn-secondary" onClick={act('/archive', 'Project archived.', {}, 'Archive this project? It leaves the lists but nothing is deleted.')}>Archive</button>)}
        {lead && <button className="btn-ghost text-danger" onClick={async () => { if (!confirm('Delete this project? This only works for a project with nothing recorded.')) return; const r = await toast.run(() => api.del(`/projects/${pid}`)); if (r !== undefined) nav('/adv-project/projects'); }}>Delete</button>}
      </>}>
      {toast.node}
      {d.pendingApprovals?.length > 0 && <Notice error={`Waiting for approval: ${d.pendingApprovals.map((a: any) => a.title).join('; ')}`} />}
      <Tabs active={tab} onChange={setTab} tabs={['overview', 'board', 'tasks', 'timeline', 'gantt', 'milestones', 'calendar', 'team', 'timesheets', 'documents', 'discussions', 'activity', 'budget', 'reports'].map((k) => ({ key: k, label: human(k) }))} />
      {tab === 'overview' && <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid grid-cols-2 gap-3 lg:col-span-3 md:grid-cols-4"><Kpi label="Progress" value={`${Math.round(p.progress)}%`} /><Kpi label="Tasks done" value={`${p.doneCount}/${p.taskCount}`} /><Kpi label="Overdue tasks" value={p.overdueTasks} tone={p.overdueTasks ? 'danger' : undefined} /><Kpi label="Actual cost" value={money(p.actualCost, p.currency)} hint={`Budget ${money(p.approvedBudget, p.currency)}`} /></div>
        <Card title="Details" className="lg:col-span-2"><dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{[['Manager', p.managerUser], ['Owner', p.ownerUser], ['Type', p.projectType], ['Category', p.category], ['Department', p.department], ['Branch', p.branch], ['Start', dateOf(p.startDate)], ['Planned end', dateOf(p.plannedEnd)], ['Billing', p.billingType], ['Project value', money(p.projectValue, p.currency)], ['Expected revenue', money(p.expectedRevenue, p.currency)], ['Tags', p.tags]].map(([k, v]) => <div key={k as string}><dt className="text-xs text-ink-secondary">{k}</dt><dd>{(v as string) || '—'}</dd></div>)}</dl>{p.description && <p className="mt-3 whitespace-pre-wrap text-sm">{p.description}</p>}</Card>
        <Card title="Team"><ul className="space-y-1 text-sm">{d.members.map((m: any) => <li key={m.username} className="flex justify-between"><span>{m.displayName || m.username}</span><span className="text-ink-secondary">{m.role}</span></li>)}</ul></Card></div>}
      {tab === 'board' && <div className="space-y-3"><Tabs active={view} onChange={setView} tabs={['Table', 'Kanban', 'Timeline', 'Calendar', 'Gantt', 'Workload'].map((k) => ({ key: k, label: k }))} />
        {view === 'Table' && lk.data && <TaskTable params={{ projectId: pid }} lookups={lk.data} canWrite={w} onOpen={setTaskOpen} onNew={() => setNewTask(true)} hideProject reloadKey={bump} />}
        {view === 'Kanban' && <><div className="flex justify-end">{w && <AddButton label="New task" onClick={() => setNewTask(true)} />}</div>{groups.data && <Kanban projectId={pid} groups={groups.data} canWrite={w} onOpen={setTaskOpen} reloadKey={bump} onChanged={changed} />}</>}
        {view === 'Timeline' && <Timeline projectId={pid} />}{view === 'Calendar' && <TaskCalendar projectId={pid} canWrite={w} onOpen={setTaskOpen} />}{view === 'Gantt' && <Gantt projectId={pid} canWrite={w} onOpen={setTaskOpen} reloadKey={bump} />}{view === 'Workload' && <Workload />}</div>}
      {tab === 'tasks' && lk.data && <TaskTable params={{ projectId: pid }} lookups={lk.data} canWrite={w} onOpen={setTaskOpen} onNew={() => setNewTask(true)} hideProject reloadKey={bump} />}
      {tab === 'timeline' && <Card><Timeline projectId={pid} /></Card>}
      {tab === 'gantt' && <Card><Gantt projectId={pid} canWrite={w} onOpen={setTaskOpen} reloadKey={bump} /></Card>}
      {tab === 'milestones' && <MilestonesPanel projectId={pid} lookups={lk.data} canWrite={w} onChanged={changed} />}
      {tab === 'calendar' && <Card><TaskCalendar projectId={pid} canWrite={w} onOpen={setTaskOpen} /></Card>}
      {tab === 'team' && lk.data && <TeamPanel project={d} lookups={lk.data} onChanged={changed} />}
      {tab === 'timesheets' && lk.data && <TimesheetsPanel projectId={pid} lookups={lk.data} />}
      {tab === 'documents' && <DocumentsPanel projectId={pid} canWrite={w} />}
      {tab === 'discussions' && <Discussions projectId={pid} canWrite={w} />}
      {tab === 'activity' && <ActivityPanel projectId={pid} />}
      {tab === 'budget' && <BudgetPanel projectId={pid} />}
      {tab === 'reports' && <Card title="Project reports"><p className="mb-3 text-sm text-ink-secondary">Download this project's figures as a CSV file that opens in Excel.</p><div className="flex flex-wrap gap-2">{[['tasks-overdue', 'Overdue tasks'], ['hours-by-employee', 'Hours by person'], ['budget', 'Budget'], ['milestones', 'Milestones'], ['task-status', 'Task status']].map(([k, l]) => <button key={k} className="btn-secondary" onClick={() => toast.run(() => api.download(`/reports/${k}`, { projectId: pid, export: true }, `${k}.csv`))}>{l}</button>)}</div></Card>}
      {edit && lk.data && <FormModal title="Edit project" wide fields={projectFields(lk.data)} initial={p} onClose={() => setEdit(false)} onSave={async (v) => { const r = await api.put(`/projects/${pid}`, { ...v, id: pid, version: p.version }); changed(); if (r?.message) toast.setMsg({ ok: r.message }); }} />}
      {(taskOpen || newTask) && lk.data && groups.data && <TaskModal projectId={pid} task={taskOpen ?? undefined} lookups={lk.data} groups={groups.data} milestones={ms.data ?? []} onClose={() => { setTaskOpen(null); setNewTask(false); }} onSaved={() => { changed(); }} />}
    </Screen>; }}</Async>;
}

function TeamPanel({ project, lookups, onChanged }: { project: any; lookups: any; onChanged: () => void }) {
  const [user, setUser] = useState(''); const [role, setRole] = useState('Member'); const [rate, setRate] = useState('0'); const toast = useToast(); const lead = project.isLead;
  return <Card title="Team">{toast.node}<Table cols={[{ key: 'displayName', label: 'Person', render: (m) => m.displayName || m.username }, { key: 'role', label: 'Role' }, { key: 'costRate', label: 'Cost rate / h', align: 'right', render: (m) => money(m.costRate) }, { key: 'x', label: '', render: (m) => lead && m.role !== 'Manager' ? <button className="btn-ghost text-xs" onClick={async () => { await toast.run(() => api.del(`/projects/${project.project.id}/members/${encodeURIComponent(m.username)}`)); onChanged(); }}>Remove</button> : null }]} rows={project.members.map((m: any) => ({ ...m, id: m.username }))} />
    {lead && <form className="mt-3 flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); if (!user) return; await toast.run(() => api.post(`/projects/${project.project.id}/members`, { username: user, role, costRate: Number(rate) || 0 }), 'Member added.'); setUser(''); onChanged(); }}>
      <select className="input-field w-52" value={user} onChange={(e) => setUser(e.target.value)} aria-label="Person"><option value="">Add a person…</option>{lookups.people.map((p: any) => <option key={p.username} value={p.username}>{p.displayName}</option>)}</select>
      <select className="input-field w-36" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">{['Manager', 'Member', 'Reviewer', 'Viewer'].map((r) => <option key={r}>{r}</option>)}</select>
      <input className="input-field w-28" type="number" min="0" value={rate} onChange={(e) => setRate(e.target.value)} aria-label="Cost rate per hour" placeholder="Rate/h" /><button className="btn-primary">Add</button></form>}</Card>;
}

function ActivityPanel({ projectId }: { projectId: number }) {
  const st = useLoad<any[]>(() => api.get(`/projects/${projectId}/activity`), `act-${projectId}`);
  return <Card title="Activity log"><Async state={st}>{(rows) => rows.length ? <ul className="space-y-1 text-sm">{rows.map((r) => <li key={r.id}><span className="text-ink-tertiary">{dateTimeOf(r.at)} · {r.actor}</span> — {r.action} <span className="text-ink-secondary">{r.detail}</span></li>)}</ul> : <Empty text="No activity yet." />}</Async></Card>;
}
function Discussions({ projectId, canWrite }: { projectId: number; canWrite: boolean }) {
  const st = useLoad<any[]>(() => api.get('/comments', { entityType: 'Project', entityId: projectId }), `disc-${projectId}`); const [body, setBody] = useState(''); const [title, setTitle] = useState(''); const toast = useToast();
  return <Card title="Discussions">{toast.node}<Async state={st}>{(rows) => rows.length ? <ul className="space-y-2">{rows.map((c) => <li key={c.id} className="rounded-md bg-surface-secondary p-2 text-sm">{c.title && <div className="font-medium">{c.title}</div>}<div className="text-xs text-ink-tertiary">{c.createdBy} · {dateTimeOf(c.createdAt)}</div><div className="whitespace-pre-wrap">{c.body}</div></li>)}</ul> : <Empty text="No discussions yet." />}</Async>
    {canWrite && <form className="mt-3 space-y-2" onSubmit={async (e) => { e.preventDefault(); if (!body.trim()) return; await toast.run(() => api.post('/comments', { entityType: 'Project', entityId: projectId, body, title: title || null, parentId: null, isInternal: false })); setBody(''); setTitle(''); st.reload(); }}>
      <input className="input-field" placeholder="Topic (optional)" value={title} onChange={(e) => setTitle(e.target.value)} /><textarea className="input-field" placeholder="Write a message. Use @username to mention someone." value={body} onChange={(e) => setBody(e.target.value)} /><button className="btn-primary">Post</button></form>}</Card>;
}

function BudgetPanel({ projectId }: { projectId: number }) {
  const st = useLoad<any>(() => api.get(`/projects/${projectId}/budget`), `bud-${projectId}`); const [add, setAdd] = useState(false); const toast = useToast();
  return <Async state={st}>{(d) => <div className="space-y-3">{toast.node}
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5"><Kpi label="Approved budget" value={money(d.summary.approved, d.summary.currency)} /><Kpi label="Actual cost" value={money(d.summary.actualCost, d.summary.currency)} hint={`Labour ${money(d.summary.labourCost)} · Other ${money(d.summary.otherCost)}`} /><Kpi label="Remaining" value={money(d.summary.remaining, d.summary.currency)} tone={d.summary.remaining < 0 ? 'danger' : undefined} /><Kpi label="Used" value={d.summary.utilizationPct == null ? '—' : `${d.summary.utilizationPct}%`} /><Kpi label="Revenue booked" value={money(d.summary.actualRevenue, d.summary.currency)} /></div>
    <Card title="Cost and revenue entries" actions={d.canEdit && <AddButton label="Add entry" onClick={() => setAdd(true)} />}>
      <Table cols={[{ key: 'entryDate', label: 'Date', render: (r) => dateOf(r.entryDate) }, { key: 'kind', label: 'Kind' }, { key: 'category', label: 'Category' }, { key: 'description', label: 'Description' }, { key: 'amount', label: 'Amount', align: 'right', render: (r) => money(r.amount) }, { key: 'x', label: '', render: (r) => d.canEdit ? <button className="btn-ghost text-xs" onClick={async () => { if (!confirm('Remove this entry?')) return; await toast.run(() => api.del(`/projects/${projectId}/budget/${r.id}`)); st.reload(); }}>Remove</button> : null }]} rows={d.entries} empty="No entries yet." /></Card>
    {add && <FormModal title="Add budget entry" fields={[{ key: 'entryDate', label: 'Date', type: 'date', required: true }, { key: 'kind', label: 'Kind', type: 'select', options: ['Cost', 'Revenue'], required: true }, { key: 'category', label: 'Category', required: true }, { key: 'amount', label: 'Amount', type: 'number', required: true }, { key: 'reference', label: 'Reference' }, { key: 'description', label: 'Description', type: 'textarea' }]} initial={{ entryDate: today(), kind: 'Cost' }} onClose={() => setAdd(false)} onSave={async (v) => { await api.post(`/projects/${projectId}/budget`, v); st.reload(); }} />}</div>}</Async>;
}

export function MilestonesPanel({ projectId, lookups, canWrite, onChanged }: { projectId?: number; lookups: any; canWrite: boolean; onChanged?: () => void }) {
  const [status, setStatus] = useState(''); const st = useLoad<any[]>(() => api.get('/milestones', { projectId, status }), `ms-${projectId}-${status}`); const [form, setForm] = useState<any>(null); const toast = useToast();
  const projects = useLoad<any>(() => (projectId ? Promise.resolve(null) : api.get('/projects', { pageSize: 100 })), 'ms-projects');
  const fields: FieldDef[] = [...(projectId ? [] : [{ key: 'projectId', label: 'Project', type: 'select' as const, required: true, options: (projects.data?.items ?? []).map((p: any) => ({ value: p.id, label: `${p.code} · ${p.name}` })) }]),
    { key: 'name', label: 'Milestone', required: true }, { key: 'plannedDate', label: 'Planned date', type: 'date', required: true }, { key: 'actualDate', label: 'Actual date', type: 'date' }, { key: 'ownerUser', label: 'Owner', type: 'select', options: people(lookups?.people) },
    { key: 'status', label: 'Status', type: 'select', options: ['Pending', 'In Progress', 'Achieved', 'Missed', 'Cancelled'] }, { key: 'isCritical', label: 'Critical', type: 'checkbox' }, { key: 'description', label: 'Description', type: 'textarea' }, { key: 'remarks', label: 'Remarks', type: 'textarea' }];
  return <Card title="Milestones" actions={<div className="flex gap-2"><select className="input-field w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All</option>{['Pending', 'In Progress', 'Achieved', 'Missed', 'Cancelled'].map((s) => <option key={s}>{s}</option>)}</select>{canWrite && <AddButton label="New milestone" onClick={() => setForm({ id: 0, projectId, status: 'Pending', plannedDate: today() })} />}</div>}>{toast.node}
    <Async state={st}>{(rows) => <Table cols={[{ key: 'milestoneNo', label: 'No' }, { key: 'name', label: 'Milestone', render: (r) => <span>{r.isCritical && '★ '}{r.name}</span> }, ...(projectId ? [] : [{ key: 'projectCode', label: 'Project' } as Col]), { key: 'plannedDate', label: 'Planned', render: (r) => <span className={r.overdue ? 'text-danger' : ''}>{dateOf(r.plannedDate)}</span> }, { key: 'status', label: 'Status', render: (r) => <Pill text={r.status} /> }, { key: 'ownerUser', label: 'Owner' },
      { key: 'completion', label: 'Tasks', render: (r) => `${r.doneCount}/${r.taskCount} (${Math.round(r.completion)}%)` }, { key: 'x', label: '', render: (r) => canWrite ? <span className="flex gap-1"><button className="btn-ghost text-xs" onClick={() => setForm(r)}>Edit</button><button className="btn-ghost text-xs text-danger" onClick={async () => { if (!confirm('Delete this milestone?')) return; await toast.run(() => api.del(`/milestones/${r.id}`)); st.reload(); onChanged?.(); }}>Delete</button></span> : null }]} rows={rows} empty="No milestones yet." />}</Async>
    {form && <FormModal title={form.id ? 'Edit milestone' : 'New milestone'} fields={fields} initial={form} onClose={() => setForm(null)} onSave={async (v) => { const body = { ...v, projectId: Number(v.projectId ?? projectId), id: form.id ?? 0 }; if (form.id) await api.put(`/milestones/${form.id}`, body); else await api.post('/milestones', body); st.reload(); onChanged?.(); }} />}</Card>;
}

/* ---------------------------------------------------------------- timesheets */
export function TimesheetsPanel({ projectId, lookups, all }: { projectId?: number; lookups: any; all?: boolean }) {
  const [mine, setMine] = useState(!all); const [status, setStatus] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [sel, setSel] = useState<Set<any>>(new Set()); const [form, setForm] = useState<any>(null); const [week, setWeek] = useState(false);
  const st = useLoad<any>(() => api.get('/timesheets', { projectId, mine, status, from, to }), JSON.stringify(['ts', projectId, mine, status, from, to])); const toast = useToast();
  const projects = useLoad<any>(() => api.get('/projects', { pageSize: 100 }), 'ts-projects'); const tasks = useLoad<any>(() => (form?.projectId ? api.get('/tasks', { projectId: form.projectId, pageSize: 200 }) : Promise.resolve(null)), `ts-tasks-${form?.projectId}`);
  const decide = async (approve: boolean) => { let reason = ''; if (!approve) { reason = prompt('Why is this being rejected?') ?? ''; if (!reason) return; } const r = await toast.run(() => api.post('/timesheets/decision', { ids: [...sel], approve, reason }), approve ? 'Approved.' : 'Rejected.'); if (r !== undefined) { setSel(new Set()); st.reload(); } };
  const submit = async () => { const r = await toast.run(() => api.post('/timesheets/submit', { ids: [...sel] })); if (r) { toast.setMsg({ ok: `Submitted ${r.submitted}${r.autoApproved ? ` (${r.autoApproved} approved automatically)` : ''}.` }); setSel(new Set()); st.reload(); } };
  const fields = (): FieldDef[] => [{ key: 'projectId', label: 'Project', type: 'select', required: true, options: (projects.data?.items ?? []).map((p: any) => ({ value: p.id, label: `${p.code} · ${p.name}` })) }, { key: 'taskId', label: 'Task', type: 'select', options: (tasks.data?.items ?? []).map((t: any) => ({ value: t.id, label: `${t.taskNo} · ${t.title}` })) },
    { key: 'workDate', label: 'Date', type: 'date', required: true }, { key: 'startTime', label: 'Start time' }, { key: 'endTime', label: 'End time' }, { key: 'breakMinutes', label: 'Break (minutes)', type: 'number' }, { key: 'hours', label: 'Hours (if no times)', type: 'number', hint: 'Times and break give the hours' }, { key: 'billableHours', label: 'Billable hours', type: 'number' },
    ...(lookups.can ? [] : []), { key: 'description', label: 'Description', type: 'textarea' }];
  const cols: Col[] = [{ key: 'timesheetNo', label: 'No' }, { key: 'workDate', label: 'Date', render: (r) => dateOf(r.workDate) }, { key: 'displayName', label: 'Person', render: (r) => r.displayName || r.username }, { key: 'projectCode', label: 'Project' }, { key: 'taskNo', label: 'Task' }, { key: 'time', label: 'Time', render: (r) => r.startTime ? `${r.startTime}–${r.endTime}` : '—' }, { key: 'hours', label: 'Hours', align: 'right' }, { key: 'billableHours', label: 'Billable', align: 'right' }, { key: 'status', label: 'Status', render: (r) => <span><Pill text={r.status} />{r.rejectReason && <div className="text-xs text-danger">{r.rejectReason}</div>}</span> },
    { key: 'x', label: '', render: (r) => ['Draft', 'Rejected'].includes(r.status) ? <span className="flex gap-1"><button className="btn-ghost text-xs" onClick={() => setForm({ ...r, workDate: r.workDate.slice(0, 10) })}>Edit</button><button className="btn-ghost text-xs text-danger" onClick={async () => { if (!confirm('Delete this entry?')) return; await toast.run(() => api.del(`/timesheets/${r.id}`)); st.reload(); }}>Delete</button></span> : null }];
  return <Card title="Timesheets" actions={<div className="flex flex-wrap gap-2">
    {all && <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Only mine</label>}
    <select className="input-field w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{['Draft', 'Submitted', 'Approved', 'Rejected'].map((s) => <option key={s}>{s}</option>)}</select>
    <input className="input-field w-36" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" /><input className="input-field w-36" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
    <button className="btn-secondary" onClick={() => setWeek((w) => !w)}>{week ? 'Daily list' : 'Weekly view'}</button>
    <ExportButton onClick={() => toast.run(() => api.download('/timesheets', { projectId, mine, status, from, to, export: true }, 'timesheets.csv'))} /><AddButton label="Log time" onClick={() => setForm({ id: 0, projectId, workDate: today(), breakMinutes: 0 })} /></div>}>
    {toast.node}
    {sel.size > 0 && <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md bg-brand-50 p-2 text-sm"><b>{sel.size} selected</b><button className="btn-secondary" onClick={submit}>Submit</button><button className="btn-secondary" onClick={() => decide(true)}>Approve</button><button className="btn-secondary" onClick={() => decide(false)}>Reject</button></div>}
    <Async state={st}>{(d) => <>{week ? <WeekGrid rows={d.items} /> : <Table cols={cols} rows={d.items} selected={sel} onSelect={setSel} empty="No time recorded for this selection." />}<div className="mt-2 text-sm text-ink-secondary">Total {d.totalHours} h · billable {d.billableHours} h</div></>}</Async>
    {form && <FormModal title={form.id ? 'Edit time entry' : 'Log time'} fields={fields()} initial={form} onClose={() => setForm(null)} onSave={async (v) => { const body = { ...v, id: form.id ?? 0, projectId: Number(v.projectId), taskId: v.taskId ? Number(v.taskId) : null, username: null }; if (form.id) await api.put(`/timesheets/${form.id}`, body); else await api.post('/timesheets', body); st.reload(); }} />}</Card>;
}
function WeekGrid({ rows }: { rows: any[] }) {
  const days = [...new Set(rows.map((r) => r.workDate.slice(0, 10)))].sort(); const keys = [...new Set(rows.map((r) => `${r.username}|${r.projectCode}`))];
  if (!rows.length) return <Empty text="No time recorded." />;
  return <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-ink-secondary"><th className="p-2">Person · project</th>{days.map((d) => <th key={d} className="p-2 text-center">{dateOf(d).slice(0, 5)}</th>)}<th className="p-2 text-right">Total</th></tr></thead>
    <tbody>{keys.map((k) => { const [u, p] = k.split('|'); const mine = rows.filter((r) => r.username === u && r.projectCode === p); return <tr key={k} className="border-t border-border/60"><td className="p-2">{u} · {p}</td>{days.map((d) => { const h = mine.filter((r) => r.workDate.slice(0, 10) === d).reduce((s, r) => s + r.hours, 0); return <td key={d} className="p-2 text-center">{h || ''}</td>; })}<td className="p-2 text-right font-medium">{mine.reduce((s, r) => s + r.hours, 0)}</td></tr>; })}</tbody></table></div>;
}

/* ---------------------------------------------------------------- documents */
export function DocumentsPanel({ projectId, canWrite }: { projectId: number; canWrite: boolean }) {
  const st = useLoad<any[]>(() => api.get(`/projects/${projectId}/documents`), `docs-${projectId}`); const cats = useLoad<string[]>(() => api.get('/documents/categories'), 'doc-cats'); const toast = useToast();
  const [category, setCategory] = useState(''); const [name, setName] = useState(''); const [file, setFile] = useState<File | null>(null); const [versions, setVersions] = useState<any>(null);
  const upload = async (docKey?: string) => { if (!file) return; const f = new FormData(); f.append('file', file); f.append('category', category || cats.data?.[0] || ''); if (name) f.append('name', name); if (docKey) f.append('docKey', docKey); const r = await toast.run(() => api.upload(`/projects/${projectId}/documents`, f), 'Uploaded.'); if (r !== undefined) { setFile(null); setName(''); st.reload(); } };
  const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return <Card title="Project documents">{toast.node}
    {canWrite && <form className="mb-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); upload(); }}>
      <select className="input-field w-44" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">{(cats.data ?? []).map((c) => <option key={c}>{c}</option>)}</select><input className="input-field w-48" placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
      <input type="file" aria-label="File" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /><button className="btn-primary" disabled={!file}>Upload</button></form>}
    <Async state={st}>{(rows) => <Table cols={[{ key: 'name', label: 'Document', render: (r) => <button className="text-left text-brand-700 hover:underline" onClick={() => toast.run(() => api.download(`/projects/${projectId}/documents/${r.id}/download`, undefined, r.originalName))}>{r.name}</button> }, { key: 'category', label: 'Category' }, { key: 'version', label: 'Version', render: (r) => <button className="hover:underline" onClick={async () => setVersions({ doc: r, list: await api.get(`/projects/${projectId}/documents/${r.docKey}/versions`) })}>v{r.version}{r.versions > 1 ? ` (${r.versions})` : ''}</button> }, { key: 'size', label: 'Size', render: (r) => size(r.size) }, { key: 'uploadedBy', label: 'Uploaded by' }, { key: 'uploadedAt', label: 'On', render: (r) => dateOf(r.uploadedAt) },
      { key: 'x', label: '', render: (r) => canWrite ? <span className="flex gap-1"><label className="btn-ghost cursor-pointer text-xs">New version<input type="file" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const fd = new FormData(); fd.append('file', f); fd.append('category', r.category); fd.append('name', r.name); fd.append('docKey', r.docKey); const x = await toast.run(() => api.upload(`/projects/${projectId}/documents`, fd), 'New version uploaded.'); if (x !== undefined) st.reload(); }} /></label><button className="btn-ghost text-xs text-danger" onClick={async () => { if (!confirm('Remove this document? It is archived, not erased.')) return; await toast.run(() => api.del(`/projects/${projectId}/documents/${r.docKey}`)); st.reload(); }}>Remove</button></span> : null }]} rows={rows} empty="No documents yet." />}</Async>
    {versions && <Modal title={`Versions of ${versions.doc.name}`} onClose={() => setVersions(null)}><ul className="space-y-1 text-sm">{versions.list.map((v: any) => <li key={v.id} className="flex justify-between"><span>v{v.version} · {v.uploadedBy} · {dateOf(v.uploadedAt)}</span><button className="text-brand-700 hover:underline" onClick={() => toast.run(() => api.download(`/projects/${projectId}/documents/${v.id}/download`, undefined, v.originalName))}>Download</button></li>)}</ul></Modal>}</Card>;
}

/* ---------------------------------------------------------------- module level pages */
export function MyTasks() {
  const lk = useLookups(); const [sp] = useSearchParams(); const [filter, setFilter] = useState<'all' | 'overdue' | 'dueToday'>('all'); const [open, setOpen] = useState<any>(null); const [bump, setBump] = useState(0);
  const groups = useLoad<any[]>(() => (open ? api.get(`/projects/${open.projectId}/groups`) : Promise.resolve([])), `mt-g-${open?.projectId}`); const ms = useLoad<any[]>(() => (open ? api.get('/milestones', { projectId: open.projectId }) : Promise.resolve([])), `mt-m-${open?.projectId}`);
  const focus = Number(sp.get('task')); const one = useLoad<any>(() => (focus ? api.get(`/tasks/${focus}`) : Promise.resolve(null)), `mt-f-${focus}`); useEffect(() => { if (one.data?.task) setOpen(one.data.task); }, [one.data]);
  return <Screen title="My Tasks" subtitle="Everything assigned to you across projects.">
    <Tabs active={filter} onChange={(k) => setFilter(k as any)} tabs={[{ key: 'all', label: 'All open' }, { key: 'dueToday', label: 'Due today' }, { key: 'overdue', label: 'Overdue' }]} />
    {lk.data && <TaskTable params={{ mine: true, overdue: filter === 'overdue', dueToday: filter === 'dueToday' }} lookups={lk.data} canWrite={false} onOpen={setOpen} reloadKey={bump} />}
    {open && lk.data && <TaskModal projectId={open.projectId} task={open} lookups={lk.data} groups={groups.data ?? []} milestones={ms.data ?? []} onClose={() => setOpen(null)} onSaved={() => setBump((n) => n + 1)} />}</Screen>;
}
function ProjectPicker({ value, onChange }: { value: number | null; onChange: (id: number | null) => void }) {
  const st = useLoad<any>(() => api.get('/projects', { pageSize: 100 }), 'picker'); const [sp, setSp] = useSearchParams();
  useEffect(() => { const p = Number(sp.get('project')); if (p && p !== value) onChange(p); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <select className="input-field w-72" value={value ?? ''} onChange={(e) => { const v = e.target.value ? Number(e.target.value) : null; onChange(v); const n = new URLSearchParams(sp); v ? n.set('project', String(v)) : n.delete('project'); setSp(n, { replace: true }); }} aria-label="Project"><option value="">Choose a project…</option>{(st.data?.items ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select>;
}
function ProjectScoped({ title, children }: { title: string; children: (pid: number, canWrite: boolean, onOpen: (t: any) => void, lookups: any, bump: number, changed: () => void) => React.ReactNode }) {
  const [pid, setPid] = useState<number | null>(null); const lk = useLookups(); const [bump, setBump] = useState(0); const [open, setOpen] = useState<any>(null);
  const detail = useLoad<any>(() => (pid ? api.get(`/projects/${pid}`) : Promise.resolve(null)), `ps-${pid}-${bump}`); const groups = useLoad<any[]>(() => (pid ? api.get(`/projects/${pid}/groups`) : Promise.resolve([])), `psg-${pid}`); const ms = useLoad<any[]>(() => (pid ? api.get('/milestones', { projectId: pid }) : Promise.resolve([])), `psm-${pid}`);
  return <Screen title={title} actions={<ProjectPicker value={pid} onChange={setPid} />}>
    {!pid ? <Card><Empty text="Choose a project to continue." /></Card> : lk.data && <>{children(pid, !!detail.data?.canWrite, setOpen, lk.data, bump, () => setBump((n) => n + 1))}
      {open && groups.data && <TaskModal projectId={pid} task={open} lookups={lk.data} groups={groups.data} milestones={ms.data ?? []} onClose={() => setOpen(null)} onSaved={() => setBump((n) => n + 1)} />}</>}</Screen>;
}
export const ProjectBoards = () => <ProjectScoped title="Project Boards">{(pid, w, open, lk, bump, changed) => <BoardViews pid={pid} w={w} open={open} lk={lk} bump={bump} changed={changed} />}</ProjectScoped>;
function BoardViews({ pid, w, open, lk, bump, changed }: any) {
  const [view, setView] = useState('Kanban'); const groups = useLoad<any[]>(() => api.get(`/projects/${pid}/groups`), `bv-${pid}`); const [adding, setAdding] = useState(false); const ms = useLoad<any[]>(() => api.get('/milestones', { projectId: pid }), `bvm-${pid}`);
  return <div className="space-y-3"><Tabs active={view} onChange={setView} tabs={['Table', 'Kanban', 'Timeline', 'Calendar', 'Gantt', 'Workload'].map((k) => ({ key: k, label: k }))} />
    {view === 'Table' && <TaskTable params={{ projectId: pid }} lookups={lk} canWrite={w} onOpen={open} onNew={() => setAdding(true)} hideProject reloadKey={bump} />}
    {view === 'Kanban' && groups.data && <><div className="flex justify-end">{w && <AddButton label="New task" onClick={() => setAdding(true)} />}</div><Kanban projectId={pid} groups={groups.data} canWrite={w} onOpen={open} reloadKey={bump} onChanged={changed} /></>}
    {view === 'Timeline' && <Card><Timeline projectId={pid} /></Card>}{view === 'Calendar' && <Card><TaskCalendar projectId={pid} canWrite={w} onOpen={open} /></Card>}{view === 'Gantt' && <Card><Gantt projectId={pid} canWrite={w} onOpen={open} reloadKey={bump} /></Card>}{view === 'Workload' && <Card><Workload /></Card>}
    {adding && groups.data && <TaskModal projectId={pid} lookups={lk} groups={groups.data} milestones={ms.data ?? []} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); changed(); }} />}</div>;
}
export const ProjectGantt = () => <ProjectScoped title="Gantt Chart">{(pid, w, open, _lk, bump) => <Card><Gantt projectId={pid} canWrite={w} onOpen={open} reloadKey={bump} /></Card>}</ProjectScoped>;
export const ProjectDocuments = () => <ProjectScoped title="Project Documents">{(pid, w) => <DocumentsPanel projectId={pid} canWrite={w} />}</ProjectScoped>;
export function MilestonesPage() { const lk = useLookups(); return <Screen title="Milestones">{lk.data && <MilestonesPanel lookups={lk.data} canWrite />}</Screen>; }
export function CalendarPage() { const lk = useLookups(); const [mine, setMine] = useState(false); const [open, setOpen] = useState<any>(null); const groups = useLoad<any[]>(() => (open ? api.get(`/projects/${open.projectId}/groups`) : Promise.resolve([])), `cp-${open?.projectId}`);
  return <Screen title="Task Calendar" actions={<label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Only my tasks</label>}><Card><TaskCalendar mine={mine} canWrite onOpen={setOpen} /></Card>{open && lk.data && <TaskModal projectId={open.projectId} task={open} lookups={lk.data} groups={groups.data ?? []} milestones={[]} onClose={() => setOpen(null)} onSaved={() => undefined} />}</Screen>; }
export function TimesheetsPage() { const lk = useLookups(); return <Screen title="Timesheets" subtitle="Log your time, submit it for approval, and approve your team's time.">{lk.data && <TimesheetsPanel lookups={lk.data} all />}</Screen>; }

export function ResourcesPage() {
  const lk = useLookups(); const st = useLoad<any[]>(() => api.get('/resources'), 'res'); const projects = useLoad<any>(() => api.get('/projects', { pageSize: 100 }), 'res-p'); const [form, setForm] = useState<any>(null); const toast = useToast();
  const fields: FieldDef[] = [{ key: 'projectId', label: 'Project', type: 'select', required: true, options: (projects.data?.items ?? []).map((p: any) => ({ value: p.id, label: `${p.code} · ${p.name}` })) }, { key: 'username', label: 'Person', type: 'select', required: true, options: people(lk.data?.people) }, { key: 'role', label: 'Role' }, { key: 'department', label: 'Department' }, { key: 'allocationPct', label: 'Allocation %', type: 'number', required: true }, { key: 'plannedHours', label: 'Planned hours', type: 'number' }, { key: 'startDate', label: 'From', type: 'date', required: true }, { key: 'endDate', label: 'To', type: 'date', required: true }];
  return <Screen title="Resource Management" subtitle="Plan who works on what, and see over-allocation before it happens." actions={<AddButton label="Allocate person" onClick={() => setForm({ id: 0, allocationPct: 50, startDate: today(), endDate: today() })} />}>{toast.node}
    <Card title="Weekly workload"><Workload /></Card>
    <Card title="Allocations"><Async state={st}>{(rows) => <Table cols={[{ key: 'displayName', label: 'Person', render: (r) => r.displayName || r.username }, { key: 'projectCode', label: 'Project' }, { key: 'role', label: 'Role' }, { key: 'allocationPct', label: 'Allocation', align: 'right', render: (r) => `${r.allocationPct}%` }, { key: 'period', label: 'Period', render: (r) => `${dateOf(r.startDate)} → ${dateOf(r.endDate)}` }, { key: 'hours', label: 'Planned / actual h', align: 'right', render: (r) => `${r.plannedHours} / ${r.actualHours}` }, { key: 'x', label: '', render: (r) => <span className="flex gap-1"><button className="btn-ghost text-xs" onClick={() => setForm(r)}>Edit</button><button className="btn-ghost text-xs text-danger" onClick={async () => { if (!confirm('Remove this allocation?')) return; await toast.run(() => api.del(`/resources/${r.id}`)); st.reload(); }}>Remove</button></span> }]} rows={rows} empty="Nobody is allocated yet." />}</Async></Card>
    {form && <FormModal title={form.id ? 'Edit allocation' : 'Allocate person'} fields={fields} initial={form} onClose={() => setForm(null)} onSave={async (v) => { const body = { ...v, id: form.id ?? 0, projectId: Number(v.projectId) }; const r = form.id ? await api.put(`/resources/${form.id}`, body) : await api.post('/resources', body); if (r?.warning) toast.setMsg({ ok: r.warning }); st.reload(); }} />}</Screen>;
}

export function ProjectReports() {
  const [kind, setKind] = useState('projects'); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const toast = useToast();
  const st = useLoad<any>(() => api.get(`/reports/${kind}`, { from, to }), `rep-${kind}-${from}-${to}`);
  const kinds: [string, string][] = [['projects', 'Project summary'], ['tasks-overdue', 'Overdue tasks'], ['hours-by-project', 'Hours by project'], ['hours-by-employee', 'Hours by employee'], ['budget', 'Budget vs actual'], ['milestones', 'Milestones'], ['task-status', 'Task status']];
  return <Screen title="Project Reports" actions={<><ExportButton onClick={() => toast.run(() => api.download(`/reports/${kind}`, { from, to, export: true }, `${kind}.csv`))} /><button className="btn-secondary" onClick={() => window.print()}>Print / PDF</button></>}>{toast.node}
    <Card><div className="mb-3 flex flex-wrap gap-2"><select className="input-field w-56" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Report">{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><input className="input-field w-36" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" /><input className="input-field w-36" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" /></div>
      <Async state={st}>{(d) => <><h2 className="mb-2 text-sm font-semibold">{d.title}</h2><ReportTable columns={d.columns} rows={d.rows} /></>}</Async></Card></Screen>;
}
export function ReportTable({ columns, rows }: { columns: string[]; rows: any[][] }) {
  if (!rows.length) return <Empty text="No data for this report and period." />;
  return <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-secondary">{columns.map((c) => <th key={c} className="p-2">{c}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className="border-b border-border/60">{r.map((c, j) => <td key={j} className={`p-2 ${typeof c === 'number' ? 'text-right tabular-nums' : ''}`}>{c == null ? '—' : typeof c === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(c) ? dateOf(c) : typeof c === 'number' ? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(c) : String(c)}</td>)}</tr>)}</tbody></table></div>;
}

export function ProjectSettings() {
  const st = useLoad<any>(() => api.get('/settings'), 'pset'); const ap = useLoad<any>(() => api.get('/approvals'), 'papp'); const toast = useToast(); const [name, setName] = useState(''); const [kind, setKind] = useState('Open'); const [color, setColor] = useState('#2563eb');
  return <Screen title="Project Settings" subtitle="Approval rules and custom task statuses. Changing these needs the Configure permission.">{toast.node}
    <Card title="Approvals"><Async state={ap}>{(d) => d.items.length ? <Table cols={[{ key: 'title', label: 'Request' }, { key: 'detail', label: 'Detail' }, { key: 'requestedBy', label: 'From' }, { key: 'status', label: 'Status', render: (r) => <Pill text={r.status} /> }, { key: 'x', label: '', render: (r) => d.canDecide && r.status === 'Pending' ? <span className="flex gap-1"><button className="btn-secondary text-xs" onClick={async () => { await toast.run(() => api.post(`/approvals/${r.id}/decision`, { approve: true, comment: null }), 'Approved.'); ap.reload(); }}>Approve</button><button className="btn-ghost text-xs text-danger" onClick={async () => { const c = prompt('Reason for rejecting?'); if (!c) return; await toast.run(() => api.post(`/approvals/${r.id}/decision`, { approve: false, comment: c }), 'Rejected.'); ap.reload(); }}>Reject</button></span> : null }]} rows={d.items} /> : <Empty text="No approval requests." />}</Async></Card>
    <Async state={st}>{(d) => <><Card title="Rules"><div className="space-y-3">{d.settings.map((s: any) => <div key={s.key} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2"><div><div className="text-sm font-medium">{human(s.key)}</div><div className="text-xs text-ink-secondary">{s.help}</div></div>
      {s.options ? <select className="input-field w-32" value={s.value} onChange={async (e) => { await toast.run(() => api.put('/settings', { key: s.key, value: e.target.value }), 'Saved.'); st.reload(); }} aria-label={s.key}>{s.options.map((o: string) => <option key={o}>{o}</option>)}</select> : <input className="input-field w-32" type="number" defaultValue={s.value} aria-label={s.key} onBlur={async (e) => { if (e.target.value !== s.value) { await toast.run(() => api.put('/settings', { key: s.key, value: e.target.value }), 'Saved.'); st.reload(); } }} />}</div>)}</div></Card>
      <Card title="Task statuses"><div className="mb-3 flex flex-wrap gap-2">{d.standardStatuses.map((s: any) => <span key={s.name} className="badge-neutral" style={{ borderLeft: `3px solid ${s.color}` }}>{s.name}</span>)}{d.customStatuses.filter((s: any) => s.active).map((s: any) => <span key={s.id} className="badge-info">{s.name}<button className="ml-1 text-danger" aria-label={`Remove ${s.name}`} onClick={async () => { await toast.run(() => api.del(`/statuses/${s.id}`)); st.reload(); }}>×</button></span>)}</div>
        <form className="flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; await toast.run(() => api.post('/statuses', { name, color, kind, sortOrder: null }), 'Status added.'); setName(''); st.reload(); }}><input className="input-field w-48" placeholder="New status name" value={name} onChange={(e) => setName(e.target.value)} /><select className="input-field w-32" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Meaning">{['Open', 'Active', 'Review', 'Blocked', 'Hold', 'Done', 'Cancelled'].map((k) => <option key={k}>{k}</option>)}</select><input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Colour" /><button className="btn-primary">Add status</button></form></Card></>}</Async></Screen>;
}
