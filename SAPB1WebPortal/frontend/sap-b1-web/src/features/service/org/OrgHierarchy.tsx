import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { org, orgError, type Lookups } from './api';
import { OrgCtx } from './ctx';
import { Avatar, Notice, Skeleton, useDebounced } from './ui';
import { EmployeeDrawer, EmployeeForm } from './EmployeeForms';
import Overview from './Overview';
import './org.css';

const OrgChart = lazy(() => import('./OrgChart'));
const Departments = lazy(() => import('./Departments'));
const Directory = lazy(() => import('./Directory'));
const ProjectHierarchy = lazy(() => import('./ProjectHierarchy'));
const ExternalContacts = lazy(() => import('./ExternalContacts'));
const Relationships = lazy(() => import('./Relationships'));

const TABS: [string, string][] = [['overview', 'Organization Overview'], ['chart', 'Organization Chart'], ['departments', 'Departments'], ['directory', 'Employee Directory'], ['projects', 'Project Hierarchy'], ['contacts', 'External Contacts'], ['relationships', 'Relationship Management']];

/** Service → Hierarchy: organization structure, people, project teams, external contacts and the relationship engine on one screen. */
export default function OrgHierarchy() {
  const [sp, setSp] = useSearchParams(); const tab = TABS.some(([k]) => k === sp.get('tab')) ? sp.get('tab')! : 'overview';
  const [lk, setLk] = useState<Lookups>(); const [error, setError] = useState(''); const [changed, setChanged] = useState(0);
  const [drawer, setDrawer] = useState<number | null>(null); const [form, setForm] = useState<number | null | 'closed'>('closed'); const [focusProject, setFocusProject] = useState<number>();
  const setTab = useCallback((t: string, extra?: Record<string, string>) => { const n = new URLSearchParams(); n.set('tab', t); Object.entries(extra ?? {}).forEach(([k, v]) => n.set(k, v)); setSp(n); }, [setSp]);
  useEffect(() => { org.lookups().then(setLk).catch((e) => setError(orgError(e))); }, [changed]);
  const bump = useCallback(() => setChanged((x) => x + 1), []);
  // global search
  const [q, setQ] = useState(''); const dq = useDebounced(q, 250); const [res, setRes] = useState<Awaited<ReturnType<typeof org.search>>>(); const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (dq.trim().length < 2) { setRes(undefined); return; } org.search(dq.trim()).then(setRes).catch(() => setRes(undefined)); }, [dq]);
  useEffect(() => { const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setRes(undefined); }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  if (error) return <div className="org-page"><Notice>{error}</Notice></div>;
  if (!lk) return <div className="org-page"><Skeleton /></div>;
  const goProject = (id: number) => { setFocusProject(id); setDrawer(null); setRes(undefined); setTab('projects'); };
  const ctx = { lk, changed, bump, openEmployee: (id: number) => { setRes(undefined); setDrawer(id); }, editEmployee: (id: number | null) => setForm(id), goProject };
  return (
    <OrgCtx.Provider value={ctx}>
      <div className="org-page" data-testid="org-hierarchy">
        <div className="org-top">
          <div><h1>Organization &amp; Project Hierarchy</h1><p>Who belongs where, who reports to whom, and who works on which project.{!lk.manage && (lk.scoped ? ' You see your own department and projects.' : ' Read-only view.')} <Link to="/service/customer-hierarchy" className="org-link">Customer / branch tree</Link></p></div>
          <div className="org-search" ref={box} role="search"><Search size={15} /><input className="input-field" placeholder="Search people, projects, departments…" aria-label="Search the organization" value={q} onChange={(e) => setQ(e.target.value)} />
            {res && (res.employees.length + res.contacts.length + res.projects.length + res.departments.length > 0 ? (
              <div className="org-results">
                {res.employees.length > 0 && <><h4>Employees</h4>{res.employees.map((e) => <button key={'e' + e.id} onClick={() => { ctx.openEmployee(e.id); setQ(''); }}><Avatar name={e.name} size={28} /><span><b>{e.name}</b><br /><small>{e.designation ?? ''} {e.department ? `· ${e.department}` : ''}</small></span></button>)}</>}
                {res.contacts.length > 0 && <><h4>External contacts</h4>{res.contacts.map((c) => <button key={'c' + c.id} onClick={() => { setTab('contacts'); setQ(''); setRes(undefined); }}><Avatar name={c.name} size={28} /><span><b>{c.name}</b><br /><small>{c.category} · {c.company ?? ''}</small></span></button>)}</>}
                {res.projects.length > 0 && <><h4>Projects</h4>{res.projects.map((p) => <button key={'p' + p.id} onClick={() => { goProject(p.id); setQ(''); }}><span><b>{p.name}</b><br /><small>{p.customer ?? ''}</small></span></button>)}</>}
                {res.departments.length > 0 && <><h4>Departments</h4>{res.departments.map((d) => <button key={'d' + d.id} onClick={() => { setTab('departments'); setQ(''); setRes(undefined); }}><span><b>{d.name}</b> <small>{d.code}</small></span></button>)}</>}
              </div>) : <div className="org-results"><p className="org-muted" style={{ padding: 8, margin: 0 }}>No matches.</p></div>)}
          </div>
        </div>
        <nav className="org-tabs" role="tablist" aria-label="Hierarchy sections">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</nav>
        <Suspense fallback={<Skeleton />}>
          {tab === 'overview' && <Overview go={setTab} />}
          {tab === 'chart' && <OrgChart />}
          {tab === 'departments' && <Departments />}
          {tab === 'directory' && <Directory />}
          {tab === 'projects' && <ProjectHierarchy focus={focusProject} />}
          {tab === 'contacts' && <ExternalContacts />}
          {tab === 'relationships' && <Relationships />}
        </Suspense>
      </div>
      {drawer != null && <EmployeeDrawer id={drawer} onClose={() => setDrawer(null)} />}
      {form !== 'closed' && <EmployeeForm id={form} onClose={() => setForm('closed')} />}
    </OrgCtx.Provider>
  );
}
