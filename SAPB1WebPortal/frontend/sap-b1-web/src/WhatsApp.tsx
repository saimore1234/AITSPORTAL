import {useState,useEffect} from 'react'
import {useAuth} from './context/AuthContext'
import {MessageCircle,ShieldCheck} from 'lucide-react'
import './whatsapp.css'

async function post(action:string,data:object={}){
 const res=await fetch('/demo/wa/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(localStorage.getItem('sapb1_token')||''),'X-Session':sessionStorage.getItem('customerSession')||''},body:JSON.stringify(data)})
 if(!res.ok)throw Error('Check the connection, permissions, registered number, code or date. Repeated requests may be limited.')
 return res.json()
}
type Row={Id:number;VisitId:number;CreatedAt:string;Number:string;Customer:string;Event:string;Status:string;Body:string;Suffix:string;CanOpen:number}
type Status={state:string;account:string;qr:string;mode:string;automatic:boolean;allowed:string[]}
const date=(s:string)=>s?new Date(s.endsWith('Z')?s:s+'Z').toLocaleString():'—'
export default function Messages(){
 const {user}=useAuth()
 const [status,set]=useState<Status>(),[error,warn]=useState(''),[notice,info]=useState('')
 const [items,rows]=useState<Row[]>([]),[q,search]=useState(''),[filter,choose]=useState('')
 const [formats,templates]=useState<Record<string,string>>({}),[key,pick]=useState('Registered'),[phone,number]=useState('')
 const admin=user?.role==='Administrator'
 async function load(){
  try{
   const h=await post('history');rows(h.rows);templates(h.templates)
   set(await post('status'));warn('')
  }catch{warn('Messaging offline. Service records remain saved. Check the local bridge.')}
 }
 useEffect(()=>{if(!admin)return;void load();const t=setInterval(load,4000);return()=>clearInterval(t)},[admin])
 async function act(a:string,data:object={}){
  try{
   const r=await post(a,data)
   if(a==='manual')window.open(r.url,'_blank','noopener,noreferrer')
   info(a==='manual'?'Manual opening requested. Delivery unconfirmed.':a==='test'?'Test submitted. Check its status in history.':a==='template'?'Template saved.':'')
   await load()
  }catch(e){info(String(e))}
 }
 if(!admin)return <p>Administrator access required.</p>
 const stats:Record<string,string[]>={Total:[],Queued:['Waiting','Queued','Sending'],Sent:['Sent'],Delivered:['Delivered'],Failed:['Failed','Blocked','Unconfirmed','Expired'],Pending:['Paused','Manual'],Simulated:['Simulated']}
 const visible=items.filter(r=>(!filter||stats[filter].includes(r.Status))&&JSON.stringify(r).toLowerCase().includes(q.toLowerCase()))
 return <div className="wa">
 <header><div><small>ADMINISTRATION / INTEGRATIONS</small><h1>WhatsApp notifications</h1></div><a className="btn-secondary" href="http://127.0.0.1:5281/my-service" target="_blank" rel="noreferrer">Customer portal ↗</a></header>
 {error&&<p role="alert">{error}</p>}
 <div className="wa-grid">
 <section className="card"><h2><MessageCircle size={19}/> WhatsApp Web</h2>
 <p className="wa-status" data-state={status?.state}>● {status?.state||'Disconnected'} · {status?.mode} {status?.account}</p>
 <p>Use only a dedicated demo account. In WhatsApp choose Linked devices → Link a device. This unofficial connection can disconnect or put the account at risk.</p>
 <div><button className="btn-primary" onClick={()=>act('connect')}>{status?.state==='Disconnected'?'Scan QR code':'Connect'}</button>
 <button className="btn-secondary" onClick={async()=>{await act('disconnect');await act('connect')}}>Reconnect</button>
 <button className="btn-secondary" onClick={()=>act('disconnect')}>Disconnect</button></div>
 {status?.qr&&<img alt="Scan using WhatsApp Linked devices" width={260} src={status.qr}/>}</section>
 <section className="card"><h2><ShieldCheck size={19}/> Demo safeguards</h2>
 <p>Consenting recipients · {status?.allowed.join(', ')||'None configured'}</p>
 <button className="btn-secondary" disabled={!status?.allowed.length||status.state!=='Connected'||status.mode!=='WHATSAPP_WEB'} onClick={()=>act('toggle',{enabled:!status?.automatic})}>Automatic notifications · {status?.automatic?'ON':'OFF'}</button>
 <p>Enable before registration. Paused messages require explicit retry. Request fresh codes after reconnecting.</p>
 <form onSubmit={e=>{e.preventDefault();act('test',{phone})}}><input required placeholder="+ country code and number" aria-label="Test phone" value={phone} onChange={e=>number(e.target.value)}/><button className="btn-primary" disabled={status?.mode!=='SIMULATED'&&(!status?.allowed.length||status.state!=='Connected'||status.mode==='MANUAL_WHATSAPP')}>Send test message</button></form>
 {notice&&<p role="status">{notice}</p>}</section></div>
 <details className="card"><summary>Message templates</summary>
 <form key={key+formats[key]} onSubmit={e=>{e.preventDefault();act('template',{key,text:new FormData(e.currentTarget).get('text')})}}>
 <select value={key} onChange={e=>pick(e.target.value)}>{Object.keys(formats).map(k=><option key={k}>{k}</option>)}</select>
 <textarea name="text" rows={5} defaultValue={formats[key]}/><button className="btn-primary">Save template</button></form>
 <p>CompanyName · CustomerName · TicketNumber · EquipmentName · Complaint · TechnicianName · TechnicianPhone · VisitDate · CurrentStatus · NextAction · Message · OTP (codes only). Wrap names in double braces.</p></details>
 <div className="wa-count">{Object.entries(stats).map(([k,v])=><button key={k} aria-pressed={filter===k} onClick={()=>choose(k==='Total'?'':k)}>{k}<b>{items.filter(r=>!v.length||v.includes(r.Status)).length}</b></button>)}</div>
 <section className="card"><header><h2>Message history · latest 500</h2><input type="search" placeholder="Search messages" onChange={e=>search(e.target.value)}/></header>
 <div style={{overflowX:'auto'}}><table><thead><tr>{['Time','Ticket','Customer','WhatsApp','Event','Details','Status','Actions'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.Id}><td>{date(r.CreatedAt)}</td><td>{r.Number||'—'}</td><td>{r.Customer}</td><td>{r.Suffix?'•••• '+r.Suffix:'—'}</td><td>{r.Event}</td><td><details><summary>{r.Body?.slice(0,32)||'Private'}</summary>{r.Body}</details></td><td>{r.Status}</td><td>{!!r.CanOpen&&<>{status?.automatic&&<button onClick={()=>act('retry',{id:r.Id})}>Retry</button>} <button onClick={()=>act('manual',{id:r.Id})}>Open WhatsApp</button></>}</td></tr>)}</tbody></table></div>
 {!visible.length&&<p>No matching messages.</p>}</section></div>
}
type Asset={id:number;model:string;serial:string;site:string}
type Ticket={Id:number;Number:string;Customer:string;Reason:string;Technician:string;TechPhone:string;State:string;VisitDate:string;Kind:string}
type Mine={assets:Asset[];visits:Ticket[];lines:{VisitId:number;Model:string;Serial:string;Notes:string;Outcome:string}[];events:{VisitId:number;Recorded:string;Event:string;Feedback:string}[]}
export function CustomerPortal(){
 const [mine,set]=useState<Mine>(),[phone,number]=useState(''),[sent,waiting]=useState(false),[busy,lock]=useState(false),[msg,info]=useState('')
 const refresh=async()=>set(await post('mine'))
 useEffect(()=>{if(sessionStorage.customerSession)refresh().catch(()=>sessionStorage.removeItem('customerSession'))},[])
 async function run(action:string,data:object){
  lock(true);info('')
  try{
   const result=await post(action,data)
   if(action==='request'){waiting(true);info('If eligible, check your registered WhatsApp. Wait 60 seconds before retrying.')}
   else if(action==='logout'){sessionStorage.removeItem('customerSession');set(undefined);waiting(false);number('')}
   else{
    if(action==='verify')sessionStorage.setItem('customerSession',result.ticket)
    await refresh()
    if(action==='create')info('Request registered · '+result[0].number)
    if(action==='feedback')info('Thank you for rating your service.')
   }
  }catch(e){info(String(e))}finally{lock(false)}
 }
 function form(action:string,id?:number){return (e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();void run(action,{phone,id,...Object.fromEntries(new FormData(e.currentTarget))})}}
 return <main className="wa wa-customer"><header><div><small>AITS PORTAL / CUSTOMER CARE</small><h1>My service</h1></div>
 {mine&&<div><button className="btn-secondary" onClick={()=>run('mine',{})}>Refresh</button><button className="btn-secondary" onClick={()=>run('logout',{})}>Sign out</button></div>}</header>
 {msg&&<p role="status">{msg}</p>}
 <fieldset disabled={busy}>{!mine?<section className="card"><h2>Verify your WhatsApp number</h2>
 <p>Use your registered service location number including country code. Never share a sign-in code with a technician.</p>
 <form onSubmit={form('request')}><input type="tel" required pattern="\+[1-9][0-9]{7,14}" aria-label="Registered WhatsApp" placeholder="+ country code and number" value={phone} onChange={e=>{waiting(false);number(e.target.value)}}/><button className="btn-primary">{sent?'Resend':'Request sign-in code'}</button></form>
 {sent&&<form onSubmit={form('verify')}><input required type="password" name="code" pattern="[0-9]{6}" inputMode="numeric" placeholder="Six-digit sign-in code"/><button className="btn-primary">Verify number</button></form>}</section>:<>
 <section className="card"><h2>Request a repair</h2>
 {mine.assets.length?<form onSubmit={form('create')}>
 <label>Equipment<select name="id" required>{mine.assets.map(a=><option key={a.id} value={a.id}>{a.model} · {a.serial} · {a.site}</option>)}</select></label>
 <label>Category<select name="category">{['Breakdown','Leakage','Noise','Performance','Other'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label>Preferred date<input required name="date" type="date"/></label>
 <textarea required minLength={3} maxLength={340} name="description" placeholder="Describe the fault"/><button className="btn-primary">Submit service request</button>
 </form>:<p>No equipment registered at this number.</p>}</section>
 {mine.visits.map(v=>{
  const events=mine.events.filter(x=>x.VisitId===v.Id),rating=events.find(x=>x.Event==='Feedback')
  return <section key={v.Id} className="card"><header><h2>{v.Number} · {v.Customer}</h2><b>{v.State}</b></header>
  <p>{v.Kind} · {v.Reason}</p><p>Visit {v.VisitDate.slice(0,10)} · {v.Technician||'Awaiting assignment'} {v.TechPhone}</p>
  {mine.lines.filter(l=>l.VisitId===v.Id).map(l=><p key={l.Serial}>{l.Model} · {l.Serial} · {l.Outcome} {l.Notes}</p>)}
  <ol>{events.map((e,i)=><li key={i}>✓ {e.Event==='Scheduled'?'Request registered':e.Event==='Verify'?'Customer verified and closed':e.Event} · {date(e.Recorded)}</li>)}</ol>
  <strong>{v.State==='Closed'?'Completed':v.State==='Awaiting OTP'?'Review the work. Share only the completion code if satisfied.':v.State==='In progress'?'Work in progress':'Please wait for the service team.'}</strong>
  {v.State==='Closed'&&(rating?<p>Your feedback · {rating.Feedback}</p>:<form onSubmit={form('feedback',v.Id)}><select aria-label="Rating" name="rating">{[5,4,3,2,1].map(n=><option key={n} value={n}>{n} / 5</option>)}</select><input name="notes" maxLength={350} placeholder="How was the visit?"/><button className="btn-primary">Send feedback</button></form>)}</section>
 })}</>}</fieldset></main>
}
