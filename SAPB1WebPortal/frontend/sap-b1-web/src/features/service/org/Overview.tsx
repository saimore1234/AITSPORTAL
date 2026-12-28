import { useEffect, useState } from 'react';
import { org, orgError } from './api';
import { Empty, Notice, Skeleton, fmtTime } from './ui';
import { useOrg } from './ctx';

/* eslint-disable @typescript-eslint/no-explicit-any */
const KPIS: [string, string][] = [['companies', 'Companies'], ['departments', 'Departments'], ['employees', 'Employees'], ['heads', 'Department heads'], ['activeProjects', 'Active projects'], ['projectManagers', 'Project managers'], ['contractors', 'Contractors'], ['externalContacts', 'External contacts']];

function Bars({ rows, unit }: { rows: { name: string; value: number }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return rows.length === 0 ? <p className="org-muted">Nothing to show yet.</p> : <>{rows.map((r) => <div className="org-bar" key={r.name}><span title={r.name}>{r.name}</span><i style={{ width: `${Math.max(3, r.value / max * 100)}%` }} /><b>{r.value}{unit}</b></div>)}</>;
}

export default function Overview({ go }: { go: (tab: string) => void }) {
  const { openEmployee, goProject, changed } = useOrg();
  const [d, setD] = useState<any>(); const [error, setError] = useState('');
  useEffect(() => { org.overview().then(setD).catch((e) => setError(orgError(e))); }, [changed]);
  if (error) return <Notice>{error}</Notice>;
  if (!d) return <Skeleton />;
  const none = d.kpis.employees === 0 && d.kpis.departments === 0;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="org-overview">
      <div className="org-kpis">{KPIS.map(([k, l]) => <div className="org-kpi" key={k}><span>{l}</span><b>{d.kpis[k]}</b></div>)}</div>
      {none && <Empty>No organization data yet. Start with <button className="org-link" onClick={() => go('departments')}>Departments</button> and then add employees in the <button className="org-link" onClick={() => go('directory')}>Employee Directory</button>.</Empty>}
      <div className="org-grid2">
        <section className="org-card"><h3>Employees by department</h3><Bars rows={d.byDepartment} /></section>
        <section className="org-card"><h3>Project team distribution</h3>
          {d.byProject.length === 0 ? <p className="org-muted">No project has a team yet.</p> : d.byProject.map((p: any) => <div className="org-bar" key={p.name}><span title={p.name}>{p.name}</span><i style={{ width: `${Math.max(3, (p.employees + p.contacts) / Math.max(1, ...d.byProject.map((x: any) => x.employees + x.contacts)) * 100)}%` }} /><b>{p.employees}+{p.contacts}</b></div>)}
          <p className="org-muted" style={{ marginTop: 6 }}>Employees + external contacts</p></section>
        <section className="org-card"><h3>Recently added employees</h3>{d.recent.length === 0 ? <p className="org-muted">None yet.</p> : <ul className="org-list">{d.recent.map((r: any) => <li key={r.id}><span><button className="org-link" onClick={() => openEmployee(r.id)}>{r.name}</button><br /><small className="org-muted">{r.designation} · {r.department ?? 'No department'}</small></span><small>{fmtTime(r.createdAt)}</small></li>)}</ul>}</section>
        <section className="org-card"><h3>Recent hierarchy changes</h3>{d.changes.length === 0 ? <p className="org-muted">No changes yet.</p> : <ul className="org-list">{d.changes.map((c: any, i: number) => <li key={i}><span>{c.action}<br /><small className="org-muted">{c.entity} #{c.entityId} · {c.detail} · {c.actor}</small></span><small>{fmtTime(c.at)}</small></li>)}</ul>}</section>
        <section className="org-card"><h3>Employees without a reporting manager <span className="org-pill org-pill-warn">{d.employeesWithoutManager.length}</span></h3>{d.employeesWithoutManager.length === 0 ? <p className="org-muted">Everyone below director level has a manager.</p> : <ul className="org-list">{d.employeesWithoutManager.map((r: any) => <li key={r.id}><button className="org-link" onClick={() => openEmployee(r.id)}>{r.name}</button><small className="org-muted">{r.designation ?? r.type}</small></li>)}</ul>}</section>
        <section className="org-card"><h3>Projects without a manager <span className="org-pill org-pill-warn">{d.projectsWithoutManager.length}</span></h3>{d.projectsWithoutManager.length === 0 ? <p className="org-muted">Every active project has a project manager.</p> : <ul className="org-list">{d.projectsWithoutManager.map((r: any) => <li key={r.id}><button className="org-link" onClick={() => goProject(r.id)}>{r.name}</button><small className="org-muted">{r.customer}</small></li>)}</ul>}</section>
        <section className="org-card"><h3>Departments without a head <span className="org-pill org-pill-warn">{d.departmentsWithoutHead.length}</span></h3>{d.departmentsWithoutHead.length === 0 ? <p className="org-muted">All departments have a head.</p> : <ul className="org-list">{d.departmentsWithoutHead.map((r: any) => <li key={r.id}>{r.name}</li>)}</ul>}</section>
        <section className="org-card"><h3>People on several projects</h3>{d.multiProject.length === 0 ? <p className="org-muted">Nobody is on more than one project.</p> : <ul className="org-list">{d.multiProject.map((r: any) => <li key={r.id}><button className="org-link" onClick={() => openEmployee(r.id)}>{r.name}</button><span className="org-pill org-pill-navy">{r.projects} projects</span></li>)}</ul>}</section>
      </div>
    </div>
  );
}
