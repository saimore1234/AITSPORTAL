import { VisitCalendar, day as calendarDate } from './VisitCalendar'
import { locateDevice, reverseAddress } from '../../../native/location'
import { useToast } from '../../../context/ToastContext'
import { openReport } from './report'
import { AttachmentGallery } from '../kit/Attachments';
import { useAuth } from '../../../context/AuthContext';
import Customers, { Snapshot, type Customer, type Site } from './Customers';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { CalendarDays, ClipboardList, MapPin, MessageCircle, Plus, RefreshCw, Search, ShieldCheck, Wrench, ArrowUpRight, UserRound, Boxes, Check, CalendarCheck, SlidersHorizontal, ListChecks, Building2 } from 'lucide-react';
import { apiClient } from '../../../api/client';
import { ServicePage } from '../kit/parts';
import VisitParts from '../kit/VisitParts';
import {MyStandbyOffers,StandbyPanel} from './StandbyPanel';
import ServiceLines from './ServiceLines';
import { BillingPanel } from '../kit/BillingPanel';
import { OrderPicker } from '../kit/OrderPicker';
import { dayKey } from '../sample/data';
import './field.css';
import './schedule-studio.css';

type Asset = {
  id:number; customer:string; orderNo:string; mobile:string; site:string; code:string; serial:string;
  address:string; subLocation:string; model:string; coverage:string; starts:string; ends:string;
  item:string; itemGroup:string; assetType:string; capacity:string; description:string;
};
export type Call = {createdAt?:string;preferredTime?:string;preferredDate?:string;latestActivity?:string;equipment?:string;rejectedBy?:string;priority?:string;description?:string;subject?:string;contactPhone?:string;contactName?:string;serviceAddress?:string;assignedAt?:string;remarks?:string;latitude?:number;longitude?:number;code:string;id:number; number:string; site:string; customer:string; visitDate:string; kind:string; reason:string; technician:string; state:string; version:number; techResponse?:string|null; travelStatus?:string|null; customerConfirmedAt?:string|null};
export type Summary = {profile?:{name:string;phone:string;available:boolean};declined?:{number:string;reason:string;recorded:string}[];mode?:string;storage?:string;customers:Customer[];sites:Site[];assets:Asset[]; calls:Call[]; staff:string[]; me:string; create:boolean; assign:boolean; edit:boolean; approve?:boolean; demo:boolean; sandbox:boolean; channels:string[]};
type Line = Asset & {mobileSuffix:string; outcome:string; notes:string; followUp:string; frequency:string};
type Event = {eventName:string; actor:string; recorded:string; latitude?:number; longitude?:number; item:string; quantity:number; details:string};
type Delivery = {createdAt:string;channel:string; recipient:string; status:string; eventName:string};
type Detail = {lines:Line[]; history:Event[]; messages:Delivery[]};
type Settings = {start:string; end:string; frequency:string; count:number};
type Visit = {id?:number; number?:string; date:string; site:string; serials:string[]};
export type Run = (path:string, body:object, after?:(data:unknown)=>void)=>Promise<void>;
const dateLabel=(d:string)=>new Date(d.slice(0,10)+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const unique=(values:string[])=>Array.from(new Set(values));
const options=(values:string[])=>values.map(v=><option key={v} value={v}>{v}</option>);
const errorText=(e:unknown)=>isAxiosError(e) && e.response?.status===403 ? 'Access denied for this account.' :
  isAxiosError(e) && e.response?.data?.message || 'Service records are unavailable. Check the API and portal migration.';
const values=(form:HTMLFormElement)=>Object.fromEntries(new FormData(form).entries());

const stages=['New','Assigned','Accepted','In progress','Work completed','Awaiting OTP','Completed','Declined']
function stage(c:Call,tech=false){
  if(c.state==='Planned')return c.rejectedBy?'Declined':'New'
  if(c.state==='Assigned')return c.techResponse==='Accepted'?'Accepted':tech?'New':'Assigned'
  return c.state==='Closed'?'Completed':c.state
}
const stamp=(c:Call)=>c.createdAt?Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(c.createdAt)?c.createdAt:c.createdAt+'Z'):0
function byNewest(a:Call,b:Call){return stamp(b)-stamp(a)||b.id-a.id}
function byStage(a:Call,b:Call){
  const priority=(c:Call)=>['Low','Medium','High','Urgent','Critical'].indexOf(c.priority||'Medium')
  return stages.indexOf(stage(a))-stages.indexOf(stage(b)) || priority(b)-priority(a)
    || (b.latestActivity||'').localeCompare(a.latestActivity||'') || b.id-a.id
}
const prefTime=(t?:string)=>{const m=/^(\d{2}):(\d{2})$/.exec(t||'');if(!m)return t||'';const h=+m[1];return `${h%12||12}:${m[2]} ${h<12?'am':'pm'}`}
export function Preference({call,always}:{call:Call;always?:boolean}){
  if(!call.preferredDate)return always?<p className="visit-pref">Customer preferred · not specified</p>:null
  return <p className="visit-pref">Customer preferred · {dateLabel(call.preferredDate)}{call.preferredTime?' · '+prefTime(call.preferredTime)+' (India time)':''}</p>
}
export default function FieldService() {
  const {show}=useToast()
  const fieldUser=useAuth().user?.role.toLowerCase()==='service technician'
  const directory=useLocation().pathname.endsWith('/customers');
  const calls=useLocation().pathname.endsWith('/calls');
  const [params,setParams]=useSearchParams();
  const id=Number(params.get('id'));
  const [data,setData]=useState<Summary>();
  const [detail,setDetail]=useState<Detail>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [revision,reload]=useState(0);
  const [loadedId,markLoaded]=useState(-1)
  const [syncing,sync]=useState(true)
  const posting=useRef(false)
  const selected=data?.calls.find(c=>c.id===id);
  useEffect(()=>{
    let active=true;
    const controller=new AbortController()
    const config={signal:controller.signal,timeout:18000}
    sync(true)
    if(!fieldUser)setDetail(undefined);
    setError('');
    Promise.all([apiClient.get('/service',config),id ? apiClient.get('/service/'+id,config):null])
      .then(([list,one])=>{ if(active){markLoaded(id);setData(list.data.data); setDetail(one?.data.data);} })
      .catch(e=>{if(active)setError(errorText(e));}).finally(()=>{if(active)sync(false)});
    return ()=>{active=false;controller.abort()}; 
  },[id,revision,fieldUser]);
  const run:Run=useCallback(async(path,body,after)=>{
    if(posting.current)return; posting.current=true;
    setBusy(true);setError('');
    try{
      const res=await apiClient.post('/service/'+path,body);
      after?.(res.data.data);
      if('action' in body){
        const labels:Record<string,string>={Accept:'Assignment accepted',Reject:'Assignment declined',Assign:'Technician assigned','Check in':'Visit started','Check out':'Checked out',Verify:'OTP verified · Service completed'}
        show({variant:'success',title:labels[String(body.action)]||'Visit updated'})
      }
      if(!('preview' in body && body.preview)) reload(x=>x+1);
    }catch(e){show({variant:'error',title:errorText(e)});}
    finally{posting.current=false;setBusy(false);}
  },[]);
  const [search,setSearch]=useState('');
  const state=params.get('status')??'';
  const picked=data?.customers.find(c=>c.id===Number(params.get('customer')));
  const setState=(value:string)=>{const p=new URLSearchParams(params);p.set('status',value);setParams(p);};
  const list=data?.calls.filter(c=>(!picked||picked.name===c.customer)&&(!state||stage(c)===state||(state==='Closed'&&c.state==='Closed')||(state==='Planned'&&c.state==='Planned')) && [c.customer,c.site,c.number,c.technician,c.kind,c.subject,c.equipment].join(' ').toLowerCase().includes(search.toLowerCase().trim())).sort(byNewest)??[];
  useEffect(()=>{
    if(!fieldUser || id) return
    const timer=window.setInterval(()=>{if(!document.hidden)reload(x=>x+1)},30000)
    return ()=>window.clearInterval(timer)
  },[id,fieldUser])
  if(fieldUser) return <div className="tech-demo field-flow service-workspace max-w-5xl mx-auto p-4 space-y-4">
    <MyStandbyOffers/>
    {error && <div className="field-error" role="alert">{error} <button className="btn-secondary" onClick={()=>reload(x=>x+1)}>Retry</button>{!!id&&<button className="btn-secondary" onClick={()=>setParams({},{replace:true})}>All visits</button>}</div>}
    {busy && <p className="visit-busy" role="status">Saving visit…</p>}
    {!error && loadedId!==id && <p role="status">{id?'Opening visit…':'Loading assignments…'}</p>}
    {data && loadedId===id && <fieldset disabled={busy||!!id&&(syncing||!!error)} className="min-w-0">{id ? selected&&detail ? <Execution key={id} call={selected} detail={detail} data={data} run={run} back={()=>setParams({},{replace:true})}/> : <button className="btn-secondary" onClick={()=>setParams({})}>Return to assignments</button> :
      <TechnicianBoard data={data} open={n=>setParams({id:String(n)})} refresh={()=>{if(!syncing)reload(x=>x+1)}} syncing={syncing}/>}</fieldset>}
  </div>
  return <ServicePage title={directory?'Customer 360°':calls?'Service Calls':'AMC Maintenance Schedule'}
    subtitle={directory?'Service contacts, locations, installed equipment and visit history.':calls?'Review a site visit, assign a technician and record the outcome.':'Plan preventive visits for AMC and warranty equipment.'}
    actions={<div className="flex flex-wrap gap-2">
      {!directory&&<Link className="btn-secondary" to="/service/customers">Customer 360°</Link>}
      <button className="btn-secondary" aria-label="Refresh" onClick={()=>reload(x=>x+1)}><RefreshCw size={16}/><span className="hidden sm:inline">Refresh</span></button>
      <Link className="btn-primary" to={calls?'/service/schedule':'/service/calls'}>{calls?<CalendarDays size={16}/>:<ClipboardList size={16}/>}{calls?'Plan visits':'Service calls'}</Link>
    </div>}>
    <div className="field-flow service-workspace space-y-4">
      {data?.demo && data.mode && data.mode!=="SIMULATED" && <div className="svc-preview">{data.mode} · Demo recipients only. Check WhatsApp Notifications for failed or paused messages.</div>}
      {data?.demo && (!data.mode||data.mode==="SIMULATED") && <div className="svc-preview"><span><b>{data.storage??'Local demo'}</b> · {data.storage?'Saved in LocalDB.':'Temporary records.'} {data.sandbox?'Test phone enabled for WhatsApp OTP. Other messages simulated.':'SMS and WhatsApp are simulated. No messages leave this computer.'}</span>
        <button className="font-semibold inline-flex items-center gap-1" onClick={()=>setParams(id?{id:String(id),inbox:'Customer'}:{inbox:'Customer'})}><MessageCircle size={16}/>Demo inbox</button>
      </div>}
      {data && !data.demo && <p className="svc-preview">Messaging channels · {data.channels.join(', ')||'No provider configured'}</p>}
      {error && <div role="alert" className="field-error">{error}<button onClick={()=>setError('')} aria-label="Dismiss error">×</button></div>}
      {!data && !error && <p role="status">Loading service records…</p>}
      {data && <fieldset disabled={busy} className="min-w-0">
        {directory?<Customers data={data} run={run}/>:data.demo && data.mode==='SIMULATED' && params.has('inbox') ?
          <Inbox local={data.storage==="Portal test"} close={()=>setParams(id?{id:String(id)}:{})}/> : !calls ?
          data.create?<Planner data={data} run={run}/>:<p>Schedule creation requires Service.Create.</p> :
          selected && detail ? <Execution key={selected.id} call={selected} detail={detail} data={data} run={run} back={()=>setParams({})}/> :
          id ? <button className="btn-secondary" onClick={()=>setParams({})}>Back to calls</button> :
          <section className="panel call-list-panel">
            <div className="call-list-heading"><div className="call-heading-icon"><ClipboardList size={23}/></div>
              <div><h2>Service call register</h2><p>Find a visit and open its workspace.</p></div>
            </div>
            <div className="svc-filters">
              <select className="ctl" aria-label="Filter by customer" value={picked?.id??''} onChange={e=>setParams(e.target.value?{customer:e.target.value}:{})}>
                <option value="">All customers</option>{data.customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <Search size={16}/><input className="ctl flex-1" aria-label="Find a service call" placeholder="Service no., site, customer or technician" value={search} onChange={e=>setSearch(e.target.value)}/>
              <select className="ctl" aria-label="Call status" value={state} onChange={e=>setState(e.target.value)}><option value="">All statuses</option>{options(unique([...stages,...(state?[state]:[])]))}</select>
              <b>{list.length} visits</b>
            </div>
            {picked&&<div className="p-4"><Snapshot data={data} c={picked}/>{picked.active&&data.create&&<Link className="btn-primary mt-3" to={'/service/schedule?customer='+picked.id+'&repair=1'}>New corrective call</Link>}</div>}
            {!list.length && <div className="py-12 text-center space-y-3"><ClipboardList className="mx-auto" size={28}/><h2>{data.calls.length?'No matching service calls':'No visits scheduled'}</h2>
              <Link className="btn-primary" to="/service/schedule">Open schedule planner</Link></div>}
            <div className="call-card-grid">{list.map(c=><Link key={c.id} className="call-card" to={'/service/calls?id='+c.id}>
              <div className="call-card-top"><span className="call-ref"><ClipboardList size={16}/> {c.number}</span><span className="field-tag" data-state={stage(c)}>{stage(c)}</span></div>
              <strong>{c.customer}</strong>
              <span>{c.priority} · {c.subject||c.reason||c.kind}</span>
              {c.equipment&&<span>{c.equipment}</span>}<Preference call={c}/>
              <span className="call-meta"><MapPin size={15}/> {c.site}</span>
              <span className="call-meta"><CalendarDays size={15}/> {dateLabel(c.visitDate)} · {c.kind}</span>
              <div className="call-card-bottom"><span><UserRound size={15}/> {c.technician||'Unassigned'}</span><b>Open call <ArrowUpRight size={15}/></b></div>
            </Link>)}</div>
          </section>}
      </fieldset>}
    </div>
  </ServicePage>;
}

function Inbox({local,close}:{local:boolean;close:()=>void}){
  const [to,setTo]=useState('Customer');
  const [mail,setMail]=useState<{channel:string;text:string}[]>([]);
  const [refresh,setRefresh]=useState(0);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const ctrl=new AbortController();
    setMail([]);setFailed(false);
    (local?apiClient.get('/service/local-inbox',{params:{to},signal:ctrl.signal}).then(r=>r.data.data):fetch('/demo/service-inbox?to='+to,{signal:ctrl.signal,cache:'no-store'}).then(r=>r.json())).then(rows=>{
      if(!Array.isArray(rows)) throw Error();
      if(!ctrl.signal.aborted)setMail(rows);
    }).catch(()=>{if(!ctrl.signal.aborted)setFailed(true);});
    return ()=>ctrl.abort();
  },[to,refresh,local]);
  return <section className="panel p-5 space-y-4 max-w-xl mx-auto">
    <h2>Simulated phones</h2>
    <div className="flex gap-2 flex-wrap">{['Customer','Technician'].map(p=><button key={p} className={to===p?'btn-primary':'btn-secondary'} onClick={()=>setTo(p)}>{p}</button>)}
    <button className="btn-secondary" onClick={()=>setRefresh(n=>n+1)}>Reload</button><button onClick={close}>Back</button></div>
    {!mail.length&&<p>{failed?'Demo inbox unavailable.':'No simulated messages yet.'}</p>}
    {mail.map((m,i)=><article key={i} className="field-bubble"><strong>{m.channel}</strong><p>{m.text}</p></article>)}
  </section>;
}

function Defaults({value,onChange}:{value:Settings;onChange:(s:Settings)=>void}){
  return <div className="field-grid">
    <label>First visit<input className="ctl" type="date" value={value.start} onChange={e=>onChange({...value,start:e.target.value})}/></label>
    <label>Frequency<select className="ctl" value={value.frequency} onChange={e=>onChange({...value,frequency:e.target.value})}>{options(['Weekly','Monthly','Quarterly','Half yearly','Yearly'])}</select></label>
    <label>Visits per asset<input className="ctl" type="number" min="1" max="104" value={value.count||''} onChange={e=>onChange({...value,count:Number(e.target.value)})}/></label>
    <label>Plan ends<input className="ctl" type="date" value={value.end} onChange={e=>onChange({...value,end:e.target.value})}/></label>
  </div>;
}

function Planner({data,run}:{data:Summary;run:Run}){
  const [query]=useSearchParams();
  const [customer,setCustomer]=useState(data.customers.find(c=>c.active&&c.id===Number(query.get('customer')))?.name??'');
  const current=data.customers.find(c=>c.name===customer&&c.active);
  const sites=data.sites.filter(s=>s.customerId===current?.id);
  const [code,selectSite]=useState('');
  const site=sites.find(s=>s.code===code)??sites[0];
  const onlyOrder=(name:string)=>{ const refs=unique(data.assets.filter(a=>a.customer===name).map(a=>a.orderNo));return refs.length===1?refs[0]:''; };
  const [order,setOrder]=useState(()=>onlyOrder(customer));
  const [loaded,setLoaded]=useState<Asset[]>([]);
  const [ids,setIds]=useState<number[]>([]);
  const [extra,setExtra]=useState<Record<number,Settings>>({});
  const today=new Date();
  const [base,setBase]=useState<Settings>({start:dayKey(today),frequency:'Weekly',count:4,end:dayKey(new Date(today.getFullYear()+1,today.getMonth(),today.getDate()))});
  const [preview,setPreview]=useState<Visit[]>([]);
  const [register,setRegister]=useState(query.has("register")||!data.assets.length);
  const [catalog,setCatalog]=useState<{itemCode:string;name:string;pmFrequency?:string;amcMonths?:number;model:string|null;itemGroup:string|null;category:string|null;capacity:string|null;description:string|null}[]>([]);
  useEffect(()=>{apiClient.get('/service/items').then(r=>setCatalog(r.data.data.items??r.data.data??[])).catch(()=>setCatalog([]));},[]);
  /** Picking a Service item fills the equipment details from the item master; they can still be edited. */
  const fillFromItem=(form:HTMLFormElement,code:string)=>{
    const it=catalog.find(x=>x.itemCode.toLowerCase()===code.trim().toLowerCase());
    if(!it)return;
    const set=(n:string,v:string|null|undefined)=>{const el=form.elements.namedItem(n);if(el instanceof HTMLInputElement&&v)el.value=v;};
    set('model',it.model||it.name);set('itemGroup',it.itemGroup);set('assetType',it.category);set('capacity',it.capacity);set('description',it.description||it.name);
  };
  const [ruleNote,setRuleNote]=useState('');
  /** Builds each machine's plan from its Service Item (PM frequency and AMC months), kept inside the machine's own coverage dates. Every plan can still be edited with Customize. */
  const applyItemRules=()=>{
    const step:Record<string,number>={Weekly:0,Monthly:1,Quarterly:3,'Half yearly':6,HalfYearly:6,Yearly:12};
    const next:Record<number,Settings>={};const skipped:string[]=[];
    for(const a of loaded.filter(x=>ids.includes(x.id))){
      const it=catalog.find(x=>x.itemCode.toLowerCase()===a.item.trim().toLowerCase()||x.name.toLowerCase()===a.item.trim().toLowerCase());
      const months=it?.pmFrequency?step[it.pmFrequency]:undefined;
      if(!it||months===undefined){skipped.push(a.serial+' (no PM frequency on its item)');continue;}
      const cs=dayKey(new Date(a.starts.slice(0,10)+'T12:00:00')),ce=dayKey(new Date(a.ends.slice(0,10)+'T12:00:00'));
      const start=cs>base.start?cs:base.start;
      const planEnd=it.amcMonths?dayKey(new Date(new Date(start+'T12:00:00').setMonth(new Date(start+'T12:00:00').getMonth()+it.amcMonths))):ce;
      const end=planEnd<ce?planEnd:ce;
      let n=0;
      for(let i=0;i<104;i++){const d=new Date(start+'T12:00:00');if(months===0)d.setDate(d.getDate()+7*i);else d.setMonth(d.getMonth()+months*i);if(dayKey(d)>end)break;n++;}
      if(n<1){skipped.push(a.serial+' (coverage ends before the first visit)');continue;}
      next[a.id]={start,end,frequency:it.pmFrequency!,count:n};
    }
    setExtra(next);setPreview([]);
    setRuleNote((Object.keys(next).length?Object.keys(next).length+' machine(s) planned from their item rules. ':'')+(skipped.length?'Not planned: '+skipped.join('; ')+'.':''));
  };
  const [corrective,setCorrective]=useState(query.has('repair'));
  const [fault,setFault]=useState('');
  const orders=unique(data.assets.filter(a=>a.customer===customer).map(a=>a.orderNo));
  const saved=!!preview[0]?.id;
  const reviewRef=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(preview.length) reviewRef.current?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});
  },[preview]);
  function reset(){ setLoaded([]);setIds([]);setPreview([]);setExtra({}); }
  function replace(){return !loaded.length || saved || window.confirm('Replace the current asset selection and individual visit settings?');}
  function submit(isPreview:boolean){
    const lines=ids.map(assetId=>({assetId,...(corrective?{...base,count:1,end:base.start}:extra[assetId]??base)}));
    void run('schedule',{customer,orderNo:order,lines,preview:isPreview,fault:corrective?fault:null},out=>setPreview(out as Visit[]));
  }
  const stage=saved?3:preview.length?2:loaded.length?1:0;
  return <div className="schedule-studio space-y-4">
    <section className="schedule-guide" aria-label="Planning progress">
      <div className="schedule-guide-title"><span className="schedule-guide-icon"><CalendarCheck size={24}/></span>
        <div><small>VISIT PLANNER</small><h2>Plan a service visit</h2><p>Select equipment, set visit rules and review before generating.</p></div></div>
      <ol className="schedule-steps">{['Customer & order','Visit settings','Review','Scheduled'].map((label,i)=>
        <li key={label} data-current={i===stage} data-done={i<stage} aria-current={i===stage?'step':undefined}>
          <span>{i<stage?<Check size={16}/>:i+1}</span><b>{label}</b>
        </li>)}</ol>
    </section>
    <section className="panel schedule-panel space-y-4">
      <div className="field-title"><div className="schedule-heading"><Building2 size={20}/><div><h2>Customer & equipment</h2><p>Choose a customer and sales order to load installed assets.</p></div></div>
        {!current?<Link className="btn-secondary" to="/service/customers?edit=new">New customer</Link>:<button className="btn-secondary" onClick={()=>setRegister(!register)}><Plus size={14}/>{register?'Hide form':'Register asset'}</button>}</div>
      {current&&<details className="schedule-snapshot"><summary>Customer locations and equipment</summary><div className="mt-3"><Snapshot data={data} c={current}/></div></details>}
      {register && current && site && <form key={current.id} className="field-box space-y-3" onSubmit={e=>{
        e.preventDefault();
        if(!replace())return;
        const form={...values(e.currentTarget),customer,mobile:site.whatsApp,site:site.site,code:site.code,orderNo:String(values(e.currentTarget).orderNo)};
        void run('assets',form,()=>{reset();setCustomer(String(form.customer).trim());setOrder(String(form.orderNo).trim());setRegister(false);});
      }}>
        <OrderPicker customerId={current.id} onLine={code=>{const f=document.querySelector('form.field-box input[name="item"]');if(f instanceof HTMLInputElement){f.value=code;fillFromItem(f.form!,code);}}}/>
        <div className="field-grid">
          <label>Installed location<select className="ctl" value={site.code} onChange={e=>selectSite(e.target.value)}>
            {sites.map(s=><option key={s.code} value={s.code}>{s.site} · {s.code}</option>)}</select></label>
          <label>WhatsApp for OTP<input readOnly className="ctl" value={site.whatsApp}/></label>
          {Object.entries({orderNo:'Portal sales order ref.',address:'Asset address',subLocation:'Sub-location',serial:'Serial number',item:'Item code',model:'Model',itemGroup:'Item group',assetType:'Type',capacity:'Capacity',description:'Item description',starts:'Coverage starts',ends:'Coverage ends'}).map(([name,label])=>{
            return <label key={name==='address'?site.code+'-address':name}>{label}<input className="ctl" name={name} list={name==='item'?'service-item-codes':undefined} autoComplete={name==='item'?'off':undefined} onChange={name==='item'?e=>fillFromItem(e.currentTarget.form!,e.currentTarget.value):undefined} required={!['itemGroup','assetType','capacity','description','subLocation'].includes(name)}
              defaultValue={name==='orderNo'?order:name==='address'?site.address:undefined}
              type={['starts','ends'].includes(name)?'date':name==='mobile'?'tel':'text'} placeholder={name==='mobile'?'+91…':undefined}/></label>;
          })}
          <label>Coverage<select className="ctl" name="coverage">{options(['AMC','Warranty'])}</select></label>
        </div>
        <datalist id="service-item-codes">{catalog.map(i=>(<option key={i.itemCode} value={i.itemCode}>{i.name}</option>))}</datalist>
        <button className="btn-primary">Save installed asset</button>
      </form>}
      <div className="field-grid">
        <label>Customer<select className="ctl" value={customer} onChange={e=>{if(replace()){reset();setCustomer(e.target.value);selectSite('');setOrder(onlyOrder(e.target.value));}}}>
          <option value="">Choose customer</option>{options(data.customers.filter(c=>c.active).map(c=>c.name))}</select></label>
        <label>Sales order<select className="ctl" value={order} disabled={!customer} onChange={e=>{if(replace()){reset();setOrder(e.target.value);}}}>
          <option value="">Choose order</option>{options(orders)}</select></label>
        <label>Visit type<select className="ctl" value={corrective?'Corrective':'Preventive'} onChange={e=>{setCorrective(e.target.value==='Corrective');setPreview([]);}}>{options(['Preventive','Corrective'])}</select></label>
        <button className="btn-primary self-end" disabled={!order} onClick={()=>{
          if(!replace())return;
          reset();
          const rows=data.assets.filter(a=>a.customer===customer&&a.orderNo===order);
          setLoaded(rows);setIds(rows.map(a=>a.id));
        }}>Load installed assets</button>
      </div>
      {!loaded.length && <p className="text-ink-secondary">Choose a portal order to load its equipment.{data.storage==='Portal test'?' Try TEST - Pune Heights · TEST-1001.':data.demo?' Try Sample Housing Society · SO-1001 for three water purifiers.':''}</p>}
    </section>
    {loaded.length>0 && <>
      <section className="panel schedule-panel space-y-4">
        <div className="field-title"><div className="schedule-heading"><SlidersHorizontal size={20}/><div><h2>{corrective?'Corrective call':'Maintenance plan'}</h2><p>Set the visit details and select the equipment to include.</p></div></div>
          <span className="field-tag">{ids.length} of {loaded.length} assets</span></div>
        {corrective?<div className="field-grid">
          <label>Visit date<input className="ctl" type="date" value={base.start} onChange={e=>{setBase({...base,start:e.target.value});setPreview([]);}}/></label>
          <label className="sm:col-span-2">Reported fault<input className="ctl" value={fault} onChange={e=>{setFault(e.target.value);setPreview([]);}}/></label>
        </div>:<><Defaults value={base} onChange={s=>{setBase(s);setPreview([]);}}/>
          <div className="flex gap-3 items-center flex-wrap"><button type="button" className="btn-secondary" disabled={!ids.length} onClick={applyItemRules}>Plan from item rules (PM frequency and AMC months)</button>{ruleNote&&<small role="status">{ruleNote}</small>}</div></>}
        <div className="schedule-assets">
          {loaded.map(a=><div key={a.id} className="schedule-asset" data-selected={ids.includes(a.id)}>
            <div className="field-asset">
              <label className="flex items-center gap-3">
                <input type="checkbox" checked={ids.includes(a.id)} onChange={e=>{setIds(e.target.checked?[...ids,a.id]:ids.filter(x=>x!==a.id));setPreview([]);}}/>
                <span><b>{a.model}</b><small>{a.serial} · {a.item}</small></span>
              </label>
              <span>{a.site} · {a.address}<small>{a.subLocation}</small></span>
              <span><b>{a.coverage}</b><small>{dateLabel(a.starts)} – {dateLabel(a.ends)}</small></span>
              {!corrective && <button className="btn-secondary" onClick={()=>{
                const copy={...extra};if(copy[a.id])delete copy[a.id];else copy[a.id]={...base};setExtra(copy);setPreview([]);
              }}>{extra[a.id]?'Use defaults':'Customize'}</button>}
            </div>
            {!corrective && extra[a.id] && <div className="field-box mt-3"><Defaults value={extra[a.id]} onChange={s=>{setExtra({...extra,[a.id]:s});setPreview([]);}}/></div>}
          </div>)}
        </div>
        <button className="btn-primary schedule-primary" disabled={!ids.length||!base.start||saved||(corrective&&!fault.trim())} onClick={()=>submit(true)}><CalendarDays size={16}/>Preview schedule</button>
      </section>
      {!!preview.length && <section ref={reviewRef} className="panel schedule-panel schedule-review space-y-3">
        <div className="field-title"><div className="schedule-heading"><ListChecks size={20}/><div><h2>{saved?'Saved visits':'Review grouped visits'}</h2><p>{saved?'Your schedule has been saved.':'Check dates and equipment before generating.'}</p></div></div>
          <span className="field-tag">{preview.length} site visits · {preview.reduce((n,v)=>n+v.serials.length,0)} asset services</span>
        </div>
        {!saved && <button className="btn-primary schedule-primary" onClick={()=>submit(false)}><CalendarCheck size={16}/>Generate schedule</button>}
        {preview.map((v,i)=><div key={i} className="field-row schedule-review-row">
          <b>{dateLabel(v.date)}</b><span>{v.site}<small>{v.serials.join(' · ')}</small></span>
          <span>{v.number||'Preview'}</span>
          {v.id && <Link className="btn-secondary" to={'/service/calls?id='+v.id}>Open call</Link>}
        </div>)}
      </section>}
    </>}
  </div>;
}

function TechnicianBoard({data,open,refresh,syncing}:{syncing:boolean;data:Summary;open:(id:number)=>void;refresh:()=>void}){
  const [filter,choose]=useState('All')
  const [anchor,setAnchor]=useState(()=>new Date())
  const [view,setView]=useState('Week')
  const [selectedDay,selectDay]=useState('')
  function focusDay(date:Date){
    setAnchor(date)
    selectDay(calendarDate(date))
    choose('All')
  }
  const status=(c:Call)=>stage(c,true)
  const [panel,toggle]=useState('')
  const [alerts,setAlerts]=useState<{visitId:number;title:string;number:string;at:string;customer:string;isRead:boolean}[]>([])
  const [notice,setNotice]=useState('')
  useEffect(()=>{
    if(panel!=='Notifications')return
    setNotice('Loading…')
    apiClient.get('/service/notifications').then(r=>{setAlerts(r.data.data.items);setNotice(r.data.data.items.length?'':'No notifications.')}).catch(e=>setNotice(errorText(e)))
  },[panel,data])
  const records=data.calls.filter(c=>(!selectedDay || c.visitDate.startsWith(selectedDay)) && (filter==='All'||filter===status(c))).sort(byStage)
  return <div className="space-y-4">
    <section className="p-5 rounded-2xl text-white bg-gradient-to-r from-slate-900 to-blue-800 flex items-center justify-between">
      <div><small className="text-blue-100">AITS FIELD SERVICE</small><h1 className="text-2xl font-bold">My visits</h1><p>{data.me} · {data.calls.filter(c=>c.state!=='Closed').length} open</p></div>
      <button aria-label="Refresh assignments" disabled={syncing} onClick={refresh}><RefreshCw className={syncing?"animate-spin":""}/></button>
    </section>
    <div className="flex gap-2">{['Profile','Notifications'].map(x=><button key={x} className="btn-secondary" aria-expanded={panel===x} onClick={()=>toggle(panel===x?'':x)}>{x}</button>)}</div>
    {panel==='Profile'&&<section className="panel p-4"><h2>{data.profile?.name||data.me}</h2>{data.profile&&<p>{data.profile.phone} · {data.profile.available?'Available':'Unavailable'}</p>}</section>}
    {panel==='Notifications'&&<section className="panel p-4 space-y-2 max-h-80 overflow-auto">{notice}{alerts.map((n,i)=><button key={i} className="block text-left w-full border-b py-2" disabled={!data.calls.some(x=>x.id===n.visitId)} onClick={()=>open(n.visitId)}><b>{n.number} · {n.title}</b><p>{n.customer} · {dateLabel(n.at)}</p></button>)}</section>}
    <details className="tech-calendar panel p-3"><summary>Visit calendar</summary>
      <VisitCalendar anchor={anchor} move={focusDay} view={view} change={setView} rows={data.calls}/>
    </details>
      <div className="flex items-center justify-between gap-2 pt-3">
        <strong>{selectedDay ? dateLabel(selectedDay)+' · '+records.length+' visits' : 'All assignments'}</strong>
        {selectedDay && <button className="btn-secondary" onClick={()=>selectDay('')}>All dates</button>}
      </div>
    <div className="visit-tabs">{['All',...stages.filter(x=>x!=='Assigned')].map(x=><button className={filter===x?'btn-primary':'btn-secondary'} key={x} onClick={()=>{choose(x);selectDay("")}}>{x} · {x==='Declined'?data.declined?.length??0:data.calls.filter(c=>x==='All'||status(c)===x).length}</button>)}</div>
    {filter==='Declined' ? data.declined?.map(d=><section className="panel p-4" key={d.number+d.recorded}><b>{d.number}</b> · {dateLabel(d.recorded)}<p>{d.reason}</p></section>) :
    <div className="grid gap-3 md:grid-cols-2">{records.map(c=><button key={c.id} className="panel visit-card p-4 text-left space-y-2" onClick={()=>open(c.id)}>
      <div className="flex justify-between text-sm text-blue-700"><strong>{c.number}</strong><span className="field-tag" data-state={status(c)}>{status(c)}</span></div>
      <h2 className="font-semibold text-lg">{c.customer}</h2><p>{c.subject||c.reason||c.kind}</p><p>{c.serviceAddress||c.site}</p><p>{c.equipment}</p><Preference call={c} always/>
      <div className="text-sm text-slate-600">{c.priority} · Visit {dateLabel(c.visitDate)} · {c.contactPhone}</div>
      {c.assignedAt&&<small>Assigned {dateLabel(c.assignedAt)}</small>}
    </button>)}</div>}
    {!(filter==='Declined'?data.declined?.length:records.length)&&<p className="panel p-6 text-center">No visits in this view.</p>}
  </div>
}

function TechnicianSelect({id}:{id:number}){
  const [options,set]=useState<{username:string;displayName:string;mobile:string;callsThatDay:number;canTake:boolean}[]>([])
  const [note,message]=useState('Loading technicians…')
  useEffect(()=>{
    const load=()=>apiClient.get('/service/tickets/'+id+'/options').then(r=>{set(r.data.data.technicians);message('Choose an available technician')}).catch(e=>message(errorText(e)))
    void load()
    const refresh=()=>void load()
    window.addEventListener('focus',refresh)
    return ()=>window.removeEventListener('focus',refresh)
  },[id])
  return <label>Technician<select name="technician" className="ctl" required defaultValue=""><option value="">{note}</option>{options.map(t=><option key={t.username} value={t.username} disabled={!t.canTake}>{t.displayName} · {t.mobile} · {t.callsThatDay} visits {!t.canTake?'(unavailable)':''}</option>)}</select></label>
}

function km(a:number,b:number,c:number,d:number){const r=(x:number)=>x*Math.PI/180,h=Math.sin(r(c-a)/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(r(d-b)/2)**2;return 12742*Math.asin(Math.sqrt(h))}
function VisitLocation({call:c,history}:{call:Call;history:Event[]}){
  const marks=history.filter(h=>(h.eventName==='Check in'||h.eventName==='Check out')&&h.latitude!=null&&h.longitude!=null).reverse()
  const [addr,setAddr]=useState<Record<string,string>>({})
  useEffect(()=>{
    marks.forEach(h=>{const k=h.latitude+','+h.longitude;if(addr[k]!==undefined)return
      setAddr(a=>({...a,[k]:''}))
      reverseAddress({latitude:h.latitude!,longitude:h.longitude!}).then(s=>setAddr(a=>({...a,[k]:s}))).catch(()=>{})})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[history])
  if(!marks.length)return <section className="panel p-4"><b>Visit location</b><p className="text-ink-secondary">No check-in yet. The technician's location is recorded when the visit starts.</p></section>
  return <section className="panel p-4 space-y-3"><b>Visit location</b>
    {marks.map((h,i)=>{const k=h.latitude+','+h.longitude;const away=c.latitude!=null&&c.longitude!=null?km(h.latitude!,h.longitude!,c.latitude,c.longitude):null
      return <div key={i} className="field-log"><div>
        <b>{h.eventName==='Check in'?'Checked in':'Checked out'} · {new Date(h.recorded+'Z').toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true})}</b>
        <small>{h.actor}</small>
        <small>{addr[k]||'Address not available '+'·'+' coordinates below'}</small>
        <small>{h.latitude!.toFixed(5)}, {h.longitude!.toFixed(5)}{away!=null&&' · '+(away<1?Math.round(away*1000)+' m':away.toFixed(1)+' km')+' from the customer site'}</small>
      </div><a className="btn-secondary" target="_blank" rel="noreferrer" href={'https://maps.google.com/?q='+h.latitude+','+h.longitude}>Open in Maps</a></div>})}
  </section>
}
function Execution({call:c,detail:d,data,run,back}:{call:Call;detail:Detail;data:Summary;run:Run;back:()=>void}){
  const act=(action:string,fields:object={})=>run(c.id+'/action',{action,version:c.version,...fields});
  const [geo,setGeo]=useState('');
  const [finding,setFinding]=useState(false);
  const remarks='';
  const mine=c.technician?.toLowerCase()===data.me.toLowerCase() && data.edit;
  const active=c.state==='In progress';
  const canAssign=data.assign && ['Planned','Assigned'].includes(c.state);
  const remaining=d.lines.filter(l=>l.outcome!=='Serviced').length;
  const {show}=useToast()
  function report(download:boolean){
    void openReport('/service/'+c.id+'/report.pdf',download).catch(()=>show({variant:'error',title:'Unable to open report. Please retry.'}))
  }
  async function locate(){
    setFinding(true)
    try {
      const coords=await locateDevice()
      show({variant:'info',title:'GPS captured ±'+Math.round(coords.accuracy)+' m'})
      await act(active?'Check out':'Check in',{remarks,latitude:coords.latitude,longitude:coords.longitude})
    }catch(e){setGeo((e as Error).message);show({variant:'warning',title:(e as Error).message})}
    finally{setFinding(false)}
  }
  return <div className="call-workspace space-y-4">
    <div className="field-title">
      <button className="btn-secondary" onClick={back}>← All calls</button>
      <span className="field-tag" data-state={stage(c)}>{stage(c)}</span>
    </div>
    {mine && <div className="tech-jump">
      <button type="button" onClick={e=>e.currentTarget.closest('.call-workspace')?.querySelector('.call-actions')?.scrollIntoView({block:'start'})}>
        {active ? remaining?'Inspection & photos':'Finish visit' : c.state==='Assigned'?c.techResponse==='Accepted'?'Start visit':'Respond to call':c.state==='Closed'?'Service report':'Customer approval'} ↓
      </button>
      {active && !!d.lines.length && <button type="button" onClick={e=>e.currentTarget.closest('.call-workspace')?.querySelector('.part-entry')?.scrollIntoView({block:'start'})}>Spare parts ↓</button>}
    </div>}
    <section className="panel call-hero space-y-3">
      <div className="call-hero-label"><ClipboardList size={16}/> SERVICE CALL WORKSPACE</div>
      <div className="field-title"><div><h2>{c.customer}</h2><p className="call-ref">{c.number} · {c.kind}</p></div><b className="call-date"><CalendarDays size={17}/> {dateLabel(c.visitDate)}</b></div>
      <dl className="call-facts">
        <div><dt>Type</dt><dd>{c.kind}</dd></div>
        <div><dt>Technician</dt><dd>{c.technician??"Unassigned"}</dd></div>
        <div className="wide"><dt>Site</dt><dd>{c.site}</dd></div>
        {!!d.lines.length&&<div><dt>Serviced</dt><dd>{d.lines.length-remaining} of {d.lines.length}</dd></div>}
        <div className="wide"><dt>Machine</dt><dd>{c.equipment||"General service"}</dd></div>
        <div className="wide"><dt>Issue</dt><dd><span className="call-priority" data-p={c.priority}>{c.priority}</span> {c.subject}{(c.description||c.reason)?<small>{c.description||c.reason}</small>:null}</dd></div>
        <div className="wide"><dt>Contact</dt><dd>{c.contactName} {c.contactPhone&&<a href={"tel:"+String(c.contactPhone).replace(/[^+\d]/g,"")}>{c.contactPhone}</a>}</dd></div>
        <div className="wide"><dt>Address</dt><dd>{c.serviceAddress||c.site}</dd></div>
      </dl>
      <Preference call={c} always/>
      {c.latitude!=null&&c.longitude!=null&&<a className="btn-secondary" target="_blank" rel="noreferrer" href={'https://maps.google.com/?q='+c.latitude+','+c.longitude}>Navigate to customer</a>}
      <AttachmentGallery entityType="Ticket" entityId={c.id} category="Complaint" title="Customer photos" canUpload={false} canRemove={false}/>
      {c.remarks&&<p>Service remarks · {c.remarks}</p>}
      {!!d.lines.length&&<div className="call-progress" role="progressbar" aria-label="Assets serviced" aria-valuemin={0} aria-valuemax={d.lines.length} aria-valuenow={d.lines.length-remaining}><i style={{width:Math.round((d.lines.length-remaining)/(d.lines.length||1)*100)+"%"}}/></div>}
    </section>
    <VisitLocation call={c} history={d.history}/>
    <StandbyPanel visitId={c.id} date={c.visitDate} technician={c.technician}/>
    {data.customers.filter(x=>x.name===c.customer).map(x=><details key={x.id} className="panel call-site"><summary><MapPin size={17}/> Customer and site details</summary><div className="mt-3"><Snapshot data={data} c={x} siteCode={c.code}/></div></details>)}
    <div className={"field-columns call-columns"+(d.lines.length?"":" general-visit")}>
      <div className="call-assets space-y-4">
        {!!d.lines.length&&        <h2 className="call-section-heading"><Boxes size={21}/> Equipment on this visit <span>{d.lines.length}</span></h2>}
        {d.lines.map(l=><section key={l.id} className="panel p-4 space-y-3">
          <div className="field-title"><h2>{l.model} · {l.serial}</h2><span className="field-tag" data-state={l.outcome}>{l.outcome}</span></div>
          <p className="flex gap-1 items-center"><MapPin size={14}/>{l.address} · {l.subLocation}</p>
          <p className="text-ink-secondary">{l.orderNo} · {l.coverage} · {l.frequency} · {dateLabel(l.starts)} – {dateLabel(l.ends)}</p>
          <details><summary>Equipment details</summary><p>{[l.item,l.itemGroup,l.assetType,l.capacity,l.description].filter(Boolean).join(' · ')}</p></details>
          {mine && active && c.description ? <Link className="btn-secondary" to={'/service/inspection/'+c.id}>Inspect equipment</Link> : mine && active ? <form className="space-y-2" onSubmit={e=>{e.preventDefault();void act('Inspection',{...values(e.currentTarget),assetId:l.id});}}>
            <label>Inspection result<select name="outcome" className="ctl" defaultValue={l.outcome}>{options(['Pending','Serviced','Follow-up'])}</select></label>
            <label>Work performed<input name="notes" className="ctl" required maxLength={500} defaultValue={l.notes??''}/></label>
            <label>Follow-up<input name="followUp" className="ctl" maxLength={400} defaultValue={l.followUp??''}/></label>
            <button className="btn-secondary">Save inspection</button>
          </form>:<p>{l.notes} {l.followUp}</p>}
        </section>)}
        {!!d.lines.length && (active||c.state==='Closed'||c.state==='Completed') && <VisitParts visitId={c.id} canEdit={mine && active} machines={d.lines.map(l=>({id:l.id,serial:l.serial,model:l.model}))}/>}
        {(active||c.state==='Closed')&&<ServiceLines visitId={c.id} canEdit={mine&&active}/>}
        <BillingPanel callId={c.id} closed={c.state==='Closed'} canAct={mine||canAssign} canApprove={!!data.approve}/>
      </div>
      <div className="call-actions space-y-4">
        <div className="call-action-heading"><span className="call-heading-icon"><Wrench size={20}/></span><div><h2>Visit actions</h2><p>Manage the next step for this call.</p></div></div>
        {data.storage==='WhatsApp'&&canAssign&&<details className="panel p-4"><summary>Reschedule visit</summary><form onSubmit={e=>{e.preventDefault();void act('Reschedule',values(e.currentTarget))}}><label>New date<input type="date" name="visitDate" required className="ctl"/></label><label>Reason<input name="notes" required className="ctl"/></label><button className="btn-secondary">Save new date</button></form></details>}
        {data.storage==='WhatsApp'&&mine&&c.state==='Assigned'&&<button className="btn-secondary" onClick={()=>act('Dispatch')}>Confirm on the way</button>}
        {mine&&c.state==='Assigned'&&<section className="panel p-4 space-y-3">
          <h2>Your response</h2>
          <p className="text-ink-secondary">{c.travelStatus==='Arrived'?'You have arrived. Check in when you start the visit.':c.travelStatus==='OnTheWay'?'You are on the way.':c.techResponse==='Accepted'?'You accepted this call.':'Accept this call or decline it so the administrator can pick someone else.'}</p>
          <div className="flex gap-2 flex-wrap">
            {!c.techResponse&&!c.travelStatus&&<button className="btn-primary" onClick={()=>void act('Accept')}>Accept call</button>}
            {c.techResponse==='Accepted'&&!c.travelStatus&&<button className="btn-secondary" onClick={()=>void act('Start travel')}>I'm on the way</button>}
            {c.travelStatus==='OnTheWay'&&<button className="btn-secondary" onClick={()=>void act('Arrived')}>I've arrived</button>}
          </div>
          {!c.travelStatus&&<details><summary>Decline this call</summary>
            <form className="space-y-2 mt-2" onSubmit={e=>{e.preventDefault();void act('Reject',values(e.currentTarget));}}>
              <label>Reason<input name="notes" className="ctl" required maxLength={300} placeholder="Why can't you take this call?"/></label>
              <button className="btn-secondary">Decline and return to the queue</button>
            </form></details>}
        </section>}
        {canAssign && <form className="panel p-4 space-y-3" onSubmit={e=>{e.preventDefault();void act('Assign',values(e.currentTarget));}}>
          <TechnicianSelect id={c.id}/>
          <small>Signed in as {data.me}. Only the assigned account can perform the visit.</small>
          <button className="btn-primary"><Wrench size={15}/>{c.technician?'Reassign':'Assign technician'}</button>
        </form>}
        {c.state==='Closed'?<section className="panel p-4 space-y-3">
          <h2 className="flex items-center gap-2"><ShieldCheck size={18}/>Customer verified</h2>
          <div className="flex flex-wrap gap-2"><button className="btn-secondary" onClick={()=>report(false)}>Print service report</button><button className="btn-primary" onClick={()=>report(true)}>Download PDF</button></div>
        </section>:mine && (active||(c.state==='Assigned'&&c.techResponse==='Accepted'))?
          <section className="panel p-4 space-y-3">
            <h2>{active?'Finish visit':'Start visit'}</h2>
            {active&&remaining>0&&<Link className="btn-primary" to={'/service/inspection/'+c.id}>Complete equipment inspection</Link>}
            <p className="text-sm text-slate-600">{active?'Document the finished work':'Upload photos before checking in'}{d.lines.length?' for each item.':'.'}</p>
            {(d.lines.length?d.lines:[undefined]).map(l=><AttachmentGallery key={String(l?.id)+active} entityType="Ticket" entityId={c.id} equipmentId={l?.id} category={active?'AfterService':'BeforeService'} title={(active?'After photos':'Before photos')+' · '+(l?.serial||c.number)} canUpload canRemove={false}/>)}
            
            {active && remaining>0 ? <p>{remaining} outstanding. Save all inspections before check-out.</p>:<>
              <button className="btn-primary" disabled={finding} onClick={locate}>{finding?'Locating…':active?'Check out with GPS':'Check in with GPS'}</button>
              {geo && <p>{geo}</p>}
              <details open={!!geo}><summary>GPS unavailable</summary>
                <form className="space-y-2 mt-2" onSubmit={e=>{e.preventDefault();void act(active?'Check out':'Check in',{...values(e.currentTarget),remarks});}}>
                  <label>Reason<input className="ctl" required name="notes"/></label>
                  <button disabled={finding} className="btn-secondary">{active?'Check out':'Check in'} with reason</button>
                </form>
              </details>
            </>}
          </section>:mine && ['Work completed','Awaiting OTP'].includes(c.state)?
          <section className="panel p-4 space-y-3">
            <h2>Customer approval</h2>
            <p>{data.demo&&data.mode==='SIMULATED'&&!data.sandbox?'The simulated WhatsApp code appears in Demo inbox → Customer.':'Send a verification code to the registered customer via WhatsApp.'}</p>
            <button className="btn-secondary" disabled={data.mode==='MANUAL_WHATSAPP'||!data.channels.includes('WhatsApp')} onClick={()=>act('Request OTP')}>{c.state==='Awaiting OTP'?'Resend OTP':'Request WhatsApp OTP'}</button>
            {c.state==='Awaiting OTP' && <form className="space-y-3" onSubmit={e=>{e.preventDefault();void act('Verify',values(e.currentTarget));}}>
              <label>Customer OTP<input className="ctl" type="password" required autoComplete="one-time-code" inputMode="numeric" name="otp" maxLength={6} pattern="[0-9]{6}"/></label>
              <small>Expires in five minutes. Wait one minute to resend.</small>
              <button className="btn-primary">Verify and close</button>
            </form>}
            <details><summary>Customer requests rework</summary>
              <form className="space-y-2 mt-2" onSubmit={e=>{e.preventDefault();void act('Rework',values(e.currentTarget));}}>
                <label>Reason<input className="ctl" required name="notes"/></label><button className="btn-secondary">Reopen inspections</button>
              </form>
            </details>
          </section>:!canAssign && <p>Only the assigned employee can update this visit.</p>}
      </div>
    </div>
    <div className="visit-history">
      <div className="contents">
        <details className="panel p-4" open>
          <summary>WhatsApp & message timeline · {d.messages.length}</summary>
          {d.messages.map((m,i)=><div key={i} className="field-log"><div>{m.eventName}<small>{m.recipient} · {m.channel} · {new Date(m.createdAt.replace(/Z?$/,"Z")).toLocaleString()}</small></div><span className="field-tag" data-state={m.status}>{m.status}</span></div>)}
        </details>
        <section className="panel p-4"><h2>Activity</h2>
          {d.history.map((h,i)=><div key={i} className="field-log"><div><b>{h.eventName}</b>
            <small>{h.actor} · {new Date(h.recorded+'Z').toLocaleString()}</small>
            {h.details&&<small>{h.details}</small>}
            {h.latitude!=null&&<small>{h.latitude}, {h.longitude}</small>}
          </div>{h.item&&<b>{h.item} {h.quantity}</b>}</div>)}
        </section>
      </div>
    </div>
  </div>;
}
