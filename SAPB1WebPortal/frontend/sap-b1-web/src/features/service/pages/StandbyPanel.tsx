import {useCallback,useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {isAxiosError} from 'axios';
import {apiClient} from '../../../api/client';
import './standby.css';

type Candidate={username:string;name:string};
type Offer={id:number;username:string;eta:string;expires:string;status:string;approvalNote?:string};
type Case={windowStart:string;windowEnd:string;windowConfirmed:boolean;eta?:string;status:string;reason:string;previousTech?:string};
type Detail={current:Case|null;offers:Offer[];candidates:Candidate[];history:{action:string;actor:string;note:string;recorded:string}[];updates:{action:string;status:string;recorded:string}[];dispatch:boolean;technician?:string};
type Mine=Offer & {visitId:number;number:string;customer:string;site:string;windowEnd:string};
const utc=(s:string)=>new Date(/[zZ]|[+-]\d\d:\d\d$/.test(s)?s:s+'Z');
const label=(s?:string|null)=>s?utc(s).toLocaleString():'—';
const inputDate=(s?:string)=>{if(!s)return '';const d=utc(s);return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)};
const iso=(s:FormDataEntryValue|null)=>s?new Date(String(s)).toISOString():null;
const message=(e:unknown)=>isAxiosError(e)?e.response?.data?.message||'Unable to update standby. Refresh and try again.':'Unable to update standby.';

export function StandbyPanel({visitId,date,technician}:{visitId:number;date:string;technician?:string}){
 const [data,set]=useState<Detail>();const [err,error]=useState('');const [busy,lock]=useState(false);
 const [open,toggle]=useState(false);
 const load=useCallback(async()=>{try{const r=await apiClient.get('/service/'+visitId+'/standby');set(r.data.data);error('')}catch(e){error(message(e))}},[visitId]);
 useEffect(()=>{if(open)void load()},[open,load]);
 async function change(action:string,fields:object={}){
  lock(true);error('');
  try{await apiClient.post('/service/standby-change',{action,visitId,...fields});await load()}
  catch(e){error(message(e))}finally{lock(false)}
 }
 return <section className="standby-panel">
  <button type="button" className="standby-toggle" aria-expanded={open} onClick={()=>toggle(!open)}>Assignment & standby <span>{open?'−':'+'}</span></button>
  {open&&<div className="standby-body">
   {err&&<p role="alert">{err}</p>}
   {!data&&!err&&<p>Loading assignment…</p>}
   {data&&<>
    <p><b>Current technician</b> · {data.technician||technician||'Unassigned'}</p>
    {data.current&&<p><b>{data.current.status}</b> · {data.current.windowConfirmed?
      `${label(data.current.windowStart)} – ${label(data.current.windowEnd)}`:'Promised window needs confirmation'}
      {data.current.eta&&` · ETA ${label(data.current.eta)}`}</p>}
    {data.dispatch&&<>
     <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void change('Window',{windowStart:iso(f.get('start')),windowEnd:iso(f.get('end'))})}}>
      <label>Promised window starts<input type="datetime-local" name="start" required defaultValue={inputDate(data.current?.windowConfirmed?data.current.windowStart:undefined)||date.slice(0,10)+'T09:00'}/></label>
      <label>Promised window ends<input type="datetime-local" name="end" required defaultValue={inputDate(data.current?.windowConfirmed?data.current.windowEnd:undefined)||date.slice(0,10)+'T11:00'}/></label>
      <button disabled={busy}>Save window</button>
     </form>
     {data.current?.status!=='Finding replacement'&&<form onSubmit={e=>{e.preventDefault();void change('Start',{note:new FormData(e.currentTarget).get('note')})}}>
      <label>Reason for replacement<input name="note" required maxLength={300} placeholder="Cancellation or missed check-in"/></label><button disabled={busy}>Find replacement</button>
     </form>}
     {data.current?.status==='Finding replacement'&&<>
      {!data.candidates.length&&<div><p>No eligible technicians. Reschedule or cancel the visit.</p>
       <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void change('Reschedule',{newDate:f.get('date'),note:f.get('note')})}}>
        <label>New visit date<input name="date" type="date" required/></label>
        <label>Reason<input name="note" required maxLength={300}/></label><button disabled={busy}>Reschedule</button>
       </form>
       <form onSubmit={e=>{e.preventDefault();if(window.confirm('Cancel this visit?'))void change('Cancel',{note:new FormData(e.currentTarget).get('note')})}}>
        <label>Cancellation reason<input name="note" required maxLength={300}/></label><button disabled={busy}>Cancel visit</button>
       </form></div>}
      {data.candidates.map(c=><form key={c.username} onSubmit={e=>{e.preventDefault();void change('Offer',{username:c.username,eta:iso(new FormData(e.currentTarget).get('eta'))})}}>
       <b>{c.name}</b><label>Estimated arrival<input type="datetime-local" name="eta" required/></label><button disabled={busy||!data.current?.windowConfirmed}>Send offer</button>
      </form>)}
     </>}
    </>}
    {data.offers.map(o=><div className="standby-offer" key={o.id}><b>{o.username}</b> · {o.status}<small>ETA {label(o.eta)} · Expires {label(o.expires)}</small>
     {data.dispatch&&o.status==='Customer approved'&&<button disabled={busy} onClick={()=>void change('Approve later',{offerId:o.id})}>Confirm approved assignment</button>}
    </div>)}
    {!data.dispatch&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void change('Delay',{eta:iso(f.get('eta')),note:f.get('note')})}}>
     <label>Revised ETA<input type="datetime-local" name="eta" required/></label><label>Delay reason<input name="note" required maxLength={300}/></label><button disabled={busy}>Report at-risk delay</button>
    </form>}
    <details><summary>Assignment history and customer updates</summary>{data.history.map((h,i)=><p key={i}><b>{h.action}</b> · {h.actor} · {label(h.recorded)}<small>{h.note}</small></p>)}</details>
    <details><summary>Customer notification delivery</summary>{data.updates.map((u,i)=><p key={i}>{u.action} · {u.status} · {label(u.recorded)}</p>)}</details>
   </>}
  </div>}
 </section>;
}

export function MyStandbyOffers(){
 const [offers,set]=useState<Mine[]>([]);const [err,error]=useState('');const [busy,lock]=useState(false);
 const load=useCallback(()=>apiClient.get('/service/standby-offers').then(r=>{set(r.data.data);error('')}).catch(e=>error(message(e))),[]);
 useEffect(()=>{void load();const t=window.setInterval(()=>void load(),30000);return()=>window.clearInterval(t)},[load]);
 async function respond(o:Mine,action:string){lock(true);try{await apiClient.post('/service/standby-change',{action,visitId:o.visitId,offerId:o.id});await load()}catch(e){error(message(e))}finally{lock(false)}}
 if(!offers.length&&!err)return null;
 return <section className="standby-panel"><div className="standby-body"><h2>My standby offers</h2>{err&&<p role="alert">{err}</p>}
  {offers.map(o=><article className="standby-offer" key={o.id}><b>{o.number} · {o.customer}</b><small>{o.site} · ETA {label(o.eta)} · {o.status}</small>
   <small>{utc(o.eta)>utc(o.windowEnd)?'Outside promised window — customer approval required':'Within promised window'} · Expires {label(o.expires)}</small>
   {o.status==='Offered'&&<div className="standby-actions"><button disabled={busy} onClick={()=>void respond(o,'Accept')}>Accept</button><button disabled={busy} onClick={()=>void respond(o,'Decline')}>Decline</button></div>}
   {o.status==='Accepted'&&<Link to={'/service/calls?id='+o.visitId}>Open job →</Link>}
  </article>)}
 </div></section>
}

