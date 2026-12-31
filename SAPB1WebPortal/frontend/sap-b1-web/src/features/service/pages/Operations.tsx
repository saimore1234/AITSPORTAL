import {useEffect,useState} from 'react';
import {Link,useSearchParams,useNavigate} from 'react-router-dom';
import {SlidersHorizontal,ClipboardList,AlertTriangle,ShieldCheck,CalendarDays,RefreshCw,UserRound} from 'lucide-react';
import {apiClient} from '../../../api/client';
import type {Summary,Call} from './FieldService';
import {Preference} from './FieldService';
import {ServicePage} from '../kit/parts';
import {TowerKpis} from './TowerKpis';
import './field.css';
import {Combo} from '../kit/Combo';
import {StandbyPanel} from './StandbyPanel';

import { VisitCalendar, calendarDays, day, add } from './VisitCalendar'
const opts=(list:string[])=>Array.from(new Set(list.filter(Boolean))).sort().map(x=>({value:x}));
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
 const [standby,setStandby]=useState<Record<number,{status:string;eta?:string;windowStart:string;windowEnd:string;windowConfirmed:boolean}>>({});
 useEffect(()=>{
  if(mode!=='assignment'||!data?.assign)return;
  const ctrl=new AbortController();
  apiClient.get('/service/standby-board',{signal:ctrl.signal}).then(r=>setStandby(Object.fromEntries(r.data.data.map((x:{id:number})=>[x.id,x])))).catch(()=>{});
  return ()=>ctrl.abort()
 },[mode,data,rev]);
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
 const made=(c:Call)=>c.createdAt?new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(c.createdAt)?c.createdAt:c.createdAt+'Z'):null;
 const created=(c:Call)=>{const d=made(c);return d&&!(d.getUTCHours()===0&&d.getUTCMinutes()===0&&d.getUTCSeconds()===0)?'Created '+d.toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}):''};
 const newest=(items:Call[])=>[...items].sort((a,b)=>(made(b)?.getTime()??0)-(made(a)?.getTime()??0)||b.id-a.id);
 const list=(items:Call[])=>items.length?items.map(c=><div key={c.id} className="field-row">
   <Link className="font-semibold underline" to={'/service/calls?id='+c.id}>{c.number}<small>{c.visitDate.slice(0,10)}</small>{created(c)&&<small>{created(c)}</small>}<Preference call={c}/></Link>
   <div>{c.customer}<small>{c.site} · {c.kind}</small></div>
   <div>{c.technician||'Unassigned'}<small data-state={c.state} className={overdue(c)?'!text-red-600':''}>{overdue(c)?'Overdue · ':''}{c.state}</small>
    {standby[c.id]&&<small>{standby[c.id].status}{standby[c.id].eta?' · ETA '+new Date(standby[c.id].eta!+'Z').toLocaleString():''}</small>}
    {mode==='assignment'&&<StandbyPanel visitId={c.id} date={c.visitDate} technician={c.technician}/>}
   </div>
   {mode==='assignment'&&data?.assign&&['Assigned','Planned'].includes(c.state)?
     <button className="btn-primary" onClick={()=>{select(c.id);window.scrollTo(0,0);document.querySelector('main')?.scrollTo(0,0)}}>{c.technician?'Reassign':'Assign'}</button>:
     <Link className="btn-secondary" to={'/service/calls?id='+c.id}>Open call</Link>}
 </div>):<p className="p-5 text-ink-secondary">No matching visits. Review the filters or plan maintenance.</p>;
 const days=calendarDays(anchor,view);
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
     <Combo label="Customer" allLabel="All customers" value={customer} onChange={v=>{pick(v);town('');nation('')}} options={data.customers.map(c=>({value:c.name,hint:'ID '+c.id}))}/>
     {mode!=="calendar"&&<>     <Combo label="Country" allLabel="All countries" value={country} onChange={v=>{nation(v);town('')}} options={opts(sites.map(s=>s.country))}/>
     <Combo label="City" allLabel="All cities" value={city} onChange={v=>town(v)} options={opts(sites.filter(s=>!country||s.country===country).map(s=>s.city))}/>
</>}
     <Combo label="Technician" allLabel="All technicians" value={tech} onChange={v=>staff(v)} options={opts([...data.staff,...data.calls.map(c=>c.technician)])}/>
     <Combo label="Status" allLabel="All statuses" value={filter} onChange={v=>status(v)} options={opts(['Overdue',...data.calls.map(c=>c.state)])}/>
     <input className="ctl flex-1 !min-w-32" aria-label="Search visits" placeholder="Service no. or site" value={search} onChange={e=>find(e.target.value)}/>
     {mode==="calendar"&&<details className="advanced"><summary className="btn-secondary"><SlidersHorizontal size={15}/>Advanced {[country,city].filter(Boolean).length||""}</summary><div>     <Combo label="Country" allLabel="All countries" value={country} onChange={v=>{nation(v);town('')}} options={opts(sites.map(s=>s.country))}/>
     <Combo label="City" allLabel="All cities" value={city} onChange={v=>town(v)} options={opts(sites.filter(s=>!country||s.country===country).map(s=>s.city))}/>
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
    {mode==='calendar'&&<VisitCalendar anchor={anchor} move={move} view={view} change={change} rows={rows}/>}
    {mode==="calendar"&&<section className="panel agenda"><div className="svc-heading"><h2>{view} agenda</h2><Link to="/service/calls">All calls →</Link></div>{list(rows.filter(c=>days.some(d=>day(d)===c.visitDate.slice(0,10)&&(view!=="Month"||d.getMonth()===anchor.getMonth()))).sort((a,b)=>a.visitDate.localeCompare(b.visitDate)))}</section>}
    <section className="panel visit-list"><div className="svc-heading"><h2>{mode==='calendar'?day(anchor):'Service calls'}</h2><Link to="/service/calls">All calls →</Link></div>
    {list(newest(rows.filter(c=>mode!=='calendar'||c.visitDate.startsWith(day(anchor)))))}</section>
  </div>}
 </ServicePage>
}
