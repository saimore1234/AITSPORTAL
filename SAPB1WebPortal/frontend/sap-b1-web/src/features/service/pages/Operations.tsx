import {useEffect,useState} from 'react';
import {Link,useSearchParams,useNavigate} from 'react-router-dom';
import {SlidersHorizontal,ClipboardList,AlertTriangle,ShieldCheck,CalendarDays,ChevronLeft,ChevronRight,RefreshCw,UserRound} from 'lucide-react';
import {apiClient} from '../../../api/client';
import type {Summary,Call} from './FieldService';
import {ServicePage} from '../kit/parts';
import {TowerKpis} from './TowerKpis';
import './field.css';

const day=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const add=(d:Date,n:number)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const choices=(list:string[])=>Array.from(new Set(list.filter(Boolean))).sort().map(x=><option key={x}>{x}</option>);
export default function Operations({mode}:{mode:'tower'|'calendar'|'assignment'|'tickets'}){
 const navigate=useNavigate();
 const [expanded,expand]=useState(false);
 const [params]=useSearchParams();
 const [data,set]=useState<Summary>();
 const [err,error]=useState('');
 const [customer,pick]=useState(params.get('customer')||'');
 const [city,town]=useState('');
 const [country,nation]=useState('');
 const [tech,staff]=useState('');
 const [search,find]=useState('');
 const [filter,status]=useState(params.get('filter')||'');
 const [anchor,move]=useState(()=>{const d=new Date(params.get('date')+'T12:00:00');return isNaN(+d)?new Date():d});
 const [view,change]=useState('Month');
 const [selected,select]=useState(0);
 const [busy,lock]=useState(false);
 const [rev,refresh]=useState(0);
 useEffect(()=>{
  let ok=true;
  const get=()=>apiClient.get('/service').then(r=>{if(ok){set(r.data.data);error('')}}).catch(()=>{if(ok)error('Unable to load service records. Check permissions and migrations 043–045.')});
  get();window.addEventListener('focus',get);return ()=>{ok=false;window.removeEventListener('focus',get)};
 },[rev]);
 const clients=data?.customers.filter(x=>!customer||x.name===customer)??[];
 const sites=data?.sites.filter(s=>clients.some(c=>c.id===s.customerId))??[];
 const locations=sites.filter(s=>(!city||s.city===city)&&(!country||s.country===country));
 const matches=(x:{customer:string;code:string})=>locations.some(s=>s.code===x.code&&clients.some(c=>c.name===x.customer&&c.id===s.customerId));
 const assets=data?.assets.filter(matches)??[];
 const today=day(new Date());
 const calls=(data?.calls??[]).filter(c=>matches(c)&&(!tech||c.technician===tech)&&[c.number,c.customer,c.site,c.technician,c.reason].join(' ').toLowerCase().includes(search.toLowerCase()));
 const overdue=(c:Call)=>c.state!=='Closed'&&c.visitDate.slice(0,10)<today;
 const rows=calls.filter(c=>!filter||(filter==='Overdue'?overdue(c):c.state===filter));
 const count=[customer,country,city,tech,filter,search].filter(Boolean).length;
 const week=Array.from({length:7},(_,i)=>add(new Date(),i)).map(date=>({date,n:rows.filter(c=>c.visitDate.startsWith(day(date))).length}));
 const peak=Math.max(1,...week.map(x=>x.n));
 const chosen=rows.find(c=>c.id===selected);
 const list=(items:Call[])=>items.length?items.map(c=><div key={c.id} className="field-row">
   <Link className="font-semibold underline" to={'/service/calls?id='+c.id}>{c.number}<small>{c.visitDate.slice(0,10)}</small></Link>
   <div>{c.customer}<small>{c.site} · {c.kind}</small></div>
   <div>{c.technician||'Unassigned'}<small data-state={c.state} className={overdue(c)?'!text-red-600':''}>{overdue(c)?'Overdue · ':''}{c.state}</small></div>
   {mode==='assignment'&&data?.assign&&['Assigned','Planned'].includes(c.state)?
     <button className="btn-primary" onClick={()=>{select(c.id);window.scrollTo(0,0);document.querySelector('main')?.scrollTo(0,0)}}>{c.technician?'Reassign':'Assign'}</button>:
     <Link className="btn-secondary" to={'/service/calls?id='+c.id}>Open call</Link>}
 </div>):<p className="p-5 text-ink-secondary">No matching visits. Review the filters or plan maintenance.</p>;
 const start=view==='Month'?new Date(anchor.getFullYear(),anchor.getMonth(),1):anchor;
 const first=add(start,-((start.getDay()+6)%7));
 const days=Array.from({length:view==='Week'?7:42},(_,i)=>add(first,i));
 const step=(n:number)=>move(view==='Month'?new Date(anchor.getFullYear(),anchor.getMonth()+n,1):add(anchor,7*n));
 return <ServicePage title={{tower:'Service Control Tower',assignment:'Assignment Board',calendar:'Maintenance Calendar',tickets:'Service requests'}[mode]}
  subtitle="Customer sites, maintenance visits and corrective calls"
  actions={<div className="flex flex-wrap gap-2"><button aria-label="Refresh records" className="btn-secondary" onClick={()=>refresh(rev+1)}><RefreshCw size={15}/></button><Link className="btn-secondary" to="/service/customers">Customers</Link><Link className="btn-primary" to="/service/amc">AMC contracts</Link></div>}>
  {!data&&!err&&<div role="status" aria-label="Loading visits" className="skeleton h-40"/>}{err&&<div role="alert" className="field-error">{err}</div>}
  {data&&mode==='tower'&&<TowerKpis/>}
  {data&&<div className={mode==="calendar"?"field-flow":"field-flow space-y-4"} data-screen={mode}>
    <div className="filter-wrap"><div className="ops-filter-head"><button className="btn-secondary" aria-expanded={expanded} onClick={()=>expand(!expanded)}><SlidersHorizontal size={16}/>Filters {count>0?'('+count+')':''}</button>
     <span>{rows.length} of {data.calls.length} visits</span>
     {count>0&&<button className="btn-secondary" onClick={()=>{pick('');town('');nation('');staff('');status('');find('')}}>Clear all</button>}</div>
    <section className={'panel svc-filters ops-filters '+(expanded?'expanded':'')}>
     <select aria-label="Customer" className="ctl" value={customer} onChange={e=>{pick(e.target.value);town('');nation('')}}><option value="">All customers</option>{choices(data.customers.map(c=>c.name))}</select>
     {mode!=="calendar"&&<>     <select aria-label="Country" className="ctl" value={country} onChange={e=>{nation(e.target.value);town('')}}><option value="">All countries</option>{choices(sites.map(s=>s.country))}</select>
     <select aria-label="City" className="ctl" value={city} onChange={e=>town(e.target.value)}><option value="">All cities</option>{choices(sites.filter(s=>!country||s.country===country).map(s=>s.city))}</select>
</>}
     <select aria-label="Technician" className="ctl" value={tech} onChange={e=>staff(e.target.value)}><option value="">All technicians</option>{choices([...data.staff,...data.calls.map(c=>c.technician)])}</select>
     <select aria-label="Status" className="ctl" value={filter} onChange={e=>status(e.target.value)}><option value="">All statuses</option>{choices(['Overdue',...data.calls.map(c=>c.state)])}</select>
     <input className="ctl flex-1 !min-w-32" aria-label="Search visits" placeholder="Service no. or site" value={search} onChange={e=>find(e.target.value)}/>
     {mode==="calendar"&&<details className="advanced"><summary className="btn-secondary"><SlidersHorizontal size={15}/>Advanced {[country,city].filter(Boolean).length||""}</summary><div>     <select aria-label="Country" className="ctl" value={country} onChange={e=>{nation(e.target.value);town('')}}><option value="">All countries</option>{choices(sites.map(s=>s.country))}</select>
     <select aria-label="City" className="ctl" value={city} onChange={e=>town(e.target.value)}><option value="">All cities</option>{choices(sites.filter(s=>!country||s.country===country).map(s=>s.city))}</select>
</div></details>}
    </section></div>
    {data.demo&&<small>{data.storage||'Temporary'} · Local records · {data.mode||"SIMULATED"}</small>}
    <div data-mode={mode} className="service-metrics grid grid-cols-2 md:grid-cols-4 gap-3">{['Planned','Assigned','Overdue','Awaiting OTP'].map((x,index)=>
     <button key={x} aria-pressed={filter===x} className="panel svc-metric text-left aria-pressed:!border-blue-500" onClick={()=>status(filter===x?'':x)}>
      <span className="ops-icon">{[<ClipboardList/>,<UserRound/>,<AlertTriangle/>,<ShieldCheck/>][index]}</span><span className="text-xs font-semibold">{x==='Planned'?'Awaiting assignment':x}</span><div className={'text-2xl font-semibold '+(x==='Overdue'?'text-red-600':'')}>{calls.filter(c=>x==='Overdue'?overdue(c):c.state===x).length}</div>
     </button>)}</div>
    {mode==='tower'&&<section className="panel p-4 space-y-3">
      <div className="field-title"><div><h2>Next seven days</h2><small>{week.reduce((sum,w)=>sum+w.n,0)} scheduled</small></div><Link to="/service/calendar" className="btn-secondary"><CalendarDays size={16}/>Calendar</Link></div>
      <div className="svc-bars">{week.map(({date:d,n})=>{
       return <button key={day(d)} onClick={()=>{move(d);status('');find('');navigate('/service/calendar?date='+day(d))}}><b>{n}</b><span className="svc-stack svc-Preventive" style={{height:n?Math.max(5,96*n/peak):0}}/>{d.toLocaleDateString('en',{weekday:'short'})}</button>
      })}</div>
      <div className="field-title"><span>{locations.length} {locations.length===1?"site":"sites"} · {assets.length} {assets.length===1?"asset":"assets"} · {assets.filter(a=>a.coverage==='AMC'&&a.starts.slice(0,10)<=today&&a.ends.slice(0,10)>=today).length} under AMC</span>
      <Link className="btn-primary" to="/service/assignment"><UserRound size={16}/>Assignment board</Link></div>
    </section>}
    {mode==='assignment'&&chosen&&data.assign&&<form className="panel p-4 field-grid" key={chosen.id} onSubmit={async e=>{
      e.preventDefault();lock(true);
      try{await apiClient.post('/service/'+chosen.id+'/action',{version:chosen.version,action:'Assign',...Object.fromEntries(new FormData(e.currentTarget))});select(0);refresh(rev+1)}
      catch{error('Could not assign. Check the technician number and refresh the visit.')}finally{lock(false)}
    }}><b>{chosen.number} · {chosen.customer}</b>
    <label>Assign employee<select required className="ctl" name="technician"><option value="">Choose employee</option>{data.staff.map(t=><option key={t} value={t}>{t} · {data.calls.filter(c=>c.technician===t&&c.state!=='Closed').length} open</option>)}</select></label>
    <label>Technician mobile<input className="ctl" name="mobile" type="tel" required placeholder="+91…"/></label><button disabled={busy} className="btn-primary">Confirm assignment</button></form>}
    {mode==='calendar'&&<section className="panel planner">
      <div className="calendar-controls"><button aria-label="Previous period" onClick={()=>step(-1)}><ChevronLeft/></button><b>{anchor.toLocaleDateString('en-GB',{month:'long',year:'numeric',day:'numeric'})}</b><button aria-label="Next period" onClick={()=>step(1)}><ChevronRight/></button><button className="btn-secondary" onClick={()=>move(new Date())}>Today</button>{['Week','Month'].map(x=><button key={x} aria-pressed={view===x} className={view===x?'btn-primary':'btn-secondary'} onClick={()=>change(x)}>{x}</button>)}</div>
      <input aria-label="Jump to date" className="ctl mt-2 md:hidden" type="date" value={day(anchor)} onChange={e=>{if(e.target.value)move(new Date(e.target.value+"T12:00:00"))}}/>
      <div className="visit-calendar grid grid-cols-7" data-view={view}>
       {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(label=><strong key={label}>{label}</strong>)}
       {days.map(d=>{const entries=rows.filter(c=>c.visitDate.startsWith(day(d)));return <button aria-label={day(d)+' · '+entries.length+' visits'} aria-pressed={day(d)===day(anchor)} data-outside={view==="Month"&&d.getMonth()!==anchor.getMonth()} data-today={day(d)===today} key={day(d)} className={'min-w-0 border border-border p-1 min-h-16 text-left '+(day(d)===day(anchor)?'bg-brand-600 text-white':'')} onClick={()=>move(d)}><b>{d.getDate()}</b>
       {entries.length>0&&<span className="visit-count">{entries.length}</span>}
       {entries.slice(0,2).map(c=><span key={c.id} data-kind={c.kind} title={c.number+" · "+c.customer+" · "+c.kind} className="visit-event">{c.kind} · {c.customer}</span>)}
       {entries.length>2&&<span className="visit-event">+{entries.length-2} more</span>}
       </button>})}</div>
    </section>}
    {mode==="calendar"&&<section className="panel agenda"><div className="svc-heading"><h2>{view} agenda</h2><Link to="/service/calls">All calls →</Link></div>{list(rows.filter(c=>days.some(d=>day(d)===c.visitDate.slice(0,10)&&(view!=="Month"||d.getMonth()===anchor.getMonth()))).sort((a,b)=>a.visitDate.localeCompare(b.visitDate)))}</section>}
    <section className="panel visit-list"><div className="svc-heading"><h2>{mode==='calendar'?day(anchor):'Service calls'}</h2><Link to="/service/calls">All calls →</Link></div>
    {list(rows.filter(c=>mode!=='calendar'||c.visitDate.startsWith(day(anchor))))}</section>
  </div>}
 </ServicePage>
}
