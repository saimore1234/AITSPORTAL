import {useCallback,useEffect,useState} from 'react';
import {authed,http,say,stamp} from './api';
type Request={id:number;visitId:number;eta:string;windowEnd:string};
export function CustomerStandbyCard({visitId}:{visitId:number}){
 const [rows,set]=useState<Request[]>([]);const [msg,notice]=useState('');const [busy,lock]=useState(false);
 const load=useCallback(()=>http.get('/customer-portal/standby',authed()).then(r=>set(r.data.data.filter((x:Request)=>x.visitId===visitId))).catch(()=>{}),[visitId]);
 useEffect(()=>{void load();const t=window.setInterval(()=>void load(),10000);return()=>window.clearInterval(t)},[load]);
 async function decide(id:number,decision:string){
  lock(true);try{await http.post('/customer-portal/standby/'+id,{decision},authed());notice('Your response was recorded.');await load()}catch(e){notice(say(e))}finally{lock(false)}
 }
 if(!rows.length&&!msg)return null;
 return <section className="cx-card"><h2>Replacement arrival approval</h2>{msg&&<p role="status">{msg}</p>}
  {rows.map(r=><div key={r.id}><p>The proposed arrival is {stamp(r.eta)}, after your promised window ending {stamp(r.windowEnd)}.</p>
   <button className="cx-btn" disabled={busy} onClick={()=>void decide(r.id,'Approve')}>Approve later arrival</button>
   <button className="cx-btn ghost" disabled={busy} onClick={()=>void decide(r.id,'Decline')}>Decline</button></div>)}
 </section>;
}
