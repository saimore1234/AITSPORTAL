import {useEffect,useState} from 'react'
import {apiClient} from '../../../api/client'

/* Batch 135 quality records: e-signature, deviations, olfactory approval, downtime classification + CAPA.
   Demo records only. Every approval must come from a different person; the server enforces it. */
type Any=Record<string,any> // eslint-disable-line @typescript-eslint/no-explicit-any
const B='/ppc/b135'
const when=(v?:string|null)=>v?new Date(v).toLocaleString():'—'
const errText=(e:unknown)=>{const d=(e as {response?:{data?:unknown}}).response?.data;return typeof d==='string'?d:'Request failed. Check access and try again.'}
function useGet<T>(url:string){const [data,set]=useState<T>();const [error,fail]=useState('');const [n,bump]=useState(0)
 useEffect(()=>{let live=true;apiClient.get<T>(url).then(r=>{if(live){set(r.data);fail('')}}).catch(e=>{if(live)fail(errText(e))});return()=>{live=false}},[url,n])
 return {data,error,reload:()=>bump(x=>x+1)}}
const Pill=({children,tone='slate'}:{children:React.ReactNode;tone?:string})=><span className={`inline-block rounded px-2 py-0.5 text-xs ${tone==='green'?'bg-emerald-100 text-emerald-800':tone==='amber'?'bg-amber-100 text-amber-800':tone==='red'?'bg-red-100 text-red-800':'bg-slate-100 text-slate-700'}`}>{children}</span>
const Err=({t}:{t:string})=>t?<p role="alert" className="text-red-600">{t}</p>:null
function useRun(reload:()=>void){const [msg,setMsg]=useState('');return {msg,run:async(f:()=>Promise<unknown>)=>{try{await f();setMsg('');reload()}catch(e){setMsg(errText(e))}}}}

export function Signoffs({order}:{order:number}){
 const {data,error,reload}=useGet<Any>(`${B}/signoffs/${order}`);const {msg,run}=useRun(reload);const [pw,setPw]=useState('')
 const sign=(card:number|null,role:string)=>{if(!pw){window.alert('Enter your password to sign.');return};void run(()=>apiClient.post(`${B}/signoffs/${order}`,{jobCardId:card,role,password:pw}))}
 const act=(card:number|null)=>(data?.signoffs??[]).filter((s:Any)=>s.status==='Active'&&(s.jobCardId??null)===card)
 return <div className="space-y-3"><Err t={error||msg}/><p className="text-slate-600">{data?.note}</p>
  <label className="block max-w-sm">Your password (re-entered for every signature)<input type="password" autoComplete="current-password" className="ctl w-full" value={pw} onChange={e=>setPw(e.target.value)}/></label>
  <div className="overflow-x-auto panel p-3"><table className="w-full text-left"><thead><tr><th>Card</th><th>Operation</th><th>Operator</th><th>Supervisor</th></tr></thead><tbody>
  {(data?.cards??[]).map((c:Any)=>{const a=act(c.id);const op=a.find((s:Any)=>s.role==='Operator'),su=a.find((s:Any)=>s.role==='Supervisor')
   const cell=(s:Any|undefined,role:string)=>s?<span><Pill tone={s.stale?'amber':'green'}>{s.stale?'Stale':'Signed'}</Pill> {s.signedBy}<br/><small>{when(s.signedAt)}</small> <button type="button" className="btn-secondary" onClick={()=>{const r=window.prompt('Reason for revoking (only the signer can revoke)');if(r)void run(()=>apiClient.post(`${B}/signoffs/${order}/${s.id}/revoke`,{reason:r}))}}>Revoke</button></span>:<button type="button" className="btn-primary" disabled={role==='Supervisor'&&!op} onClick={()=>sign(c.id,role)}>Sign as {role.toLowerCase()}</button>
   return <tr key={c.id} className="border-t align-top"><td>#{c.id}</td><td>{c.sequence}. {c.operationName}</td><td>{cell(op,'Operator')}</td><td>{cell(su,'Supervisor')}</td></tr>})}</tbody></table></div>
  <div className="panel p-3"><b>QA sign-off for the whole batch record</b>{act(null).map((s:Any)=><p key={s.id}><Pill tone={s.stale?'amber':'green'}>{s.stale?'Stale':'Signed'}</Pill> {s.signedBy} · {when(s.signedAt)}</p>)}
   {act(null).length===0&&<div><button type="button" className="btn-primary" onClick={()=>sign(null,'QA')}>Sign as QA</button></div>}</div>
  <details><summary>History ({(data?.signoffs??[]).length})</summary>{(data?.signoffs??[]).map((s:Any)=><p key={s.id} className="border-t"><small>#{s.id} {s.role} card {s.jobCardId??'—'} · {s.signedBy} · {when(s.signedAt)} · {s.status}{s.revokeReason?` (${s.revokeReason})`:''} · {s.snapshotNote}</small></p>)}</details></div>
}

export function Deviations({order}:{order:number}){
 const {data,error,reload}=useGet<Any[]>(`${B}/deviations/${order}`);const {msg,run}=useRun(reload)
 const [f,setF]=useState({devType:'Temperature',severity:'Minor',description:'',observedValue:'',limitText:'',limitSource:''});const [capa,setCapa]=useState<Any|null>(null)
 return <div className="space-y-3"><Err t={error||msg}/>
  <form className="panel p-3 grid gap-2 sm:grid-cols-3" aria-label="Raise deviation" onSubmit={e=>{e.preventDefault();void run(async()=>{await apiClient.post(`${B}/deviations/${order}`,{...f});setF({...f,description:'',observedValue:''})})}}>
   <label>Type<select className="ctl w-full" value={f.devType} onChange={e=>setF({...f,devType:e.target.value})}>{['Temperature','Pressure','Time','Yield','Sensory','Other'].map(x=><option key={x}>{x}</option>)}</select></label>
   <label>Severity<select className="ctl w-full" value={f.severity} onChange={e=>setF({...f,severity:e.target.value})}>{['Minor','Major','Critical'].map(x=><option key={x}>{x}</option>)}</select></label>
   <label>Observed value<input className="ctl w-full" value={f.observedValue} onChange={e=>setF({...f,observedValue:e.target.value})}/></label>
   <label className="sm:col-span-2">What happened<input required className="ctl w-full" value={f.description} onChange={e=>setF({...f,description:e.target.value})}/></label>
   <label>Limit and where it comes from (none is approved yet; leave blank rather than guess)<input className="ctl w-full" value={f.limitText} onChange={e=>setF({...f,limitText:e.target.value})}/></label>
   <div><button className="btn-primary" type="submit">Raise deviation</button></div></form>
  {(data??[]).map(d=><article key={d.id} className="panel p-3 break-words"><div className="flex flex-wrap gap-2 items-center"><b>#{d.id} {d.devType}</b><Pill tone={d.severity==='Critical'?'red':d.severity==='Major'?'amber':'slate'}>{d.severity}</Pill><Pill tone={d.status==='Closed'?'green':d.status==='Rejected'?'red':'amber'}>{d.status}</Pill></div>
   <p>{d.description}{d.observedValue&&` · observed ${d.observedValue}`}{d.limitText&&` · limit ${d.limitText}`}</p>
   <small>raised by {d.raisedBy} {when(d.raisedAt)}{d.qaDecisionBy&&` · QA ${d.qaDecisionBy}: ${d.qaNote??''}`}{d.rootCause&&` · root cause: ${d.rootCause}`}{d.capa&&` · CAPA: ${d.capa}`}{d.sopRevisionNeeded&&' · SOP revision needed'}</small>
   <div className="mt-2 flex flex-wrap gap-2">
    {d.status==='Open'&&<><button className="btn-primary" type="button" onClick={()=>void run(()=>apiClient.post(`${B}/deviations/${order}/${d.id}/decide`,{approve:true,note:window.prompt('QA note (optional)')??''}))}>QA: allow to continue</button><button className="btn-secondary" type="button" onClick={()=>{const n=window.prompt('Reason');if(n)void run(()=>apiClient.post(`${B}/deviations/${order}/${d.id}/decide`,{approve:false,note:n}))}}>QA: reject</button></>}
    {d.status!=='Closed'&&<button className="btn-secondary" type="button" onClick={()=>setCapa({id:d.id,rootCause:d.rootCause??'',capa:d.capa??'',owner:d.capaOwner??'',sopRevisionNeeded:!!d.sopRevisionNeeded})}>Root cause / CAPA</button>}
    {(d.status==='Approved'||d.status==='Rejected')&&<button className="btn-secondary" type="button" onClick={()=>void run(()=>apiClient.post(`${B}/deviations/${order}/${d.id}/close`,{}))}>Close</button>}</div></article>)}
  {capa&&<form className="panel p-3 space-y-2" aria-label="Root cause and CAPA" onSubmit={e=>{e.preventDefault();void run(async()=>{await apiClient.post(`${B}/deviations/${order}/${capa.id}/capa`,capa);setCapa(null)})}}><b>Root cause and CAPA for #{capa.id}</b>
   <label className="block">Root cause<textarea required className="ctl w-full" value={capa.rootCause} onChange={e=>setCapa({...capa,rootCause:e.target.value})}/></label>
   <label className="block">Corrective / preventive action<textarea required className="ctl w-full" value={capa.capa} onChange={e=>setCapa({...capa,capa:e.target.value})}/></label>
   <label className="block">Owner<input className="ctl w-full" value={capa.owner} onChange={e=>setCapa({...capa,owner:e.target.value})}/></label>
   <label><input type="checkbox" checked={capa.sopRevisionNeeded} onChange={e=>setCapa({...capa,sopRevisionNeeded:e.target.checked})}/> SOP revision needed</label>
   <div className="flex gap-2"><button className="btn-primary" type="submit">Save</button><button className="btn-secondary" type="button" onClick={()=>setCapa(null)}>Cancel</button></div></form>}</div>
}

export function Olfactory({order}:{order:number}){
 const {data,error,reload}=useGet<Any[]>(`${B}/olfactory/${order}`);const {msg,run}=useRun(reload)
 const [f,setF]=useState({fractionRef:'',referenceSample:'',odour:'',verdict:'Pass'})
 return <div className="space-y-3"><Err t={error||msg}/>
  <form className="panel p-3 grid gap-2 sm:grid-cols-2" aria-label="Olfactory evaluation" onSubmit={e=>{e.preventDefault();void run(async()=>{await apiClient.post(`${B}/olfactory/${order}`,f);setF({...f,fractionRef:'',odour:''})})}}>
   <label>Fraction / cut<input required className="ctl w-full" value={f.fractionRef} onChange={e=>setF({...f,fractionRef:e.target.value})}/></label>
   <label>Master reference sample<input className="ctl w-full" value={f.referenceSample} onChange={e=>setF({...f,referenceSample:e.target.value})}/></label>
   <label className="sm:col-span-2">Odour profile<input required className="ctl w-full" value={f.odour} onChange={e=>setF({...f,odour:e.target.value})}/></label>
   <label>Verdict<select className="ctl w-full" value={f.verdict} onChange={e=>setF({...f,verdict:e.target.value})}>{['Pass','Fail','Hold'].map(x=><option key={x}>{x}</option>)}</select></label>
   <div className="flex items-end"><button className="btn-primary" type="submit">Record evaluation</button></div></form>
  {(data??[]).map(o=><article key={o.id} className="panel p-3 break-words"><div className="flex flex-wrap gap-2 items-center"><b>#{o.id} {o.fractionRef}</b><Pill tone={o.verdict==='Pass'?'green':o.verdict==='Fail'?'red':'amber'}>{o.verdict}</Pill><Pill tone={o.status==='Approved'?'green':o.status==='Rejected'?'red':'amber'}>{o.status}</Pill>{o.frozenAt&&<Pill tone="green">Frozen</Pill>}</div>
   <p>{o.odour}{o.referenceSample&&` · vs ${o.referenceSample}`}</p><small>evaluated by {o.evaluatedBy} {when(o.evaluatedAt)}{o.panelBy&&` · panel ${o.panelBy}: ${o.panelNote??''}`}{o.frozenBy&&` · frozen by ${o.frozenBy}`}</small>
   <div className="mt-2 flex flex-wrap gap-2">{o.status==='Evaluated'&&<><button className="btn-primary" type="button" onClick={()=>void run(()=>apiClient.post(`${B}/olfactory/${order}/${o.id}/decide`,{approve:true,note:window.prompt('Panel note')??''}))}>Panel: approve</button><button className="btn-secondary" type="button" onClick={()=>{const n=window.prompt('Reason');if(n)void run(()=>apiClient.post(`${B}/olfactory/${order}/${o.id}/decide`,{approve:false,note:n}))}}>Panel: reject</button></>}
    {o.status==='Approved'&&!o.frozenAt&&<button className="btn-primary" type="button" onClick={()=>void run(()=>apiClient.post(`${B}/olfactory/${order}/${o.id}/freeze`,{}))}>Freeze fraction</button>}</div></article>)}</div>
}

const CLASSES=['Mechanical','ProcessDeviation','RmQuality','UtilityFailure','Manpower','Cleaning','Idle','Planned']
export function Downtime({order}:{order:number}){
 const {data,error,reload}=useGet<Any>(`${B}/downtime/${order}`);const {msg,run}=useRun(reload);const [edit,setEdit]=useState<Any|null>(null)
 return <div className="space-y-3"><Err t={error||msg}/><p className="text-slate-600">{data?.note}</p>
  {(data?.rows??[]).length===0&&<p>No downtime recorded on these job cards.</p>}
  {(data?.rows??[]).map((r:Any)=><article key={r.timeLogId} className="panel p-3 break-words"><div className="flex flex-wrap gap-2 items-center"><b>Card #{r.jobCardId} · {r.minutes} min</b><small>{when(r.startedAt)} → {r.endedAt?when(r.endedAt):'running'} · {r.reason??'no reason'}</small>{r.class?<Pill tone={r.status==='Closed'?'green':'amber'}>{r.class} · {r.status}</Pill>:<Pill tone="red">Unclassified</Pill>}</div>
   {r.rootCause&&<p><small>Root cause: {r.rootCause} · CAPA: {r.capa} · owner {r.capaOwner??'—'}</small></p>}{r.effectivenessNote&&<p><small>Effectiveness: {r.effectivenessNote} ({r.closedBy})</small></p>}
   <div className="mt-2 flex gap-2">{r.status!=='Closed'&&<button type="button" className="btn-secondary" onClick={()=>setEdit({timeLogId:r.timeLogId,class:r.class??'Mechanical',rootCause:r.rootCause??'',capa:r.capa??'',owner:r.capaOwner??''})}>Classify / CAPA</button>}
    {r.status==='CapaOpen'&&<button type="button" className="btn-secondary" onClick={()=>{const n=window.prompt('How was effectiveness checked? (a different person from the classifier)');if(n)void run(()=>apiClient.post(`${B}/downtime/${order}/${r.timeLogId}/close`,{note:n}))}}>Close CAPA</button>}</div></article>)}
  {edit&&<form className="panel p-3 space-y-2" aria-label="Classify downtime" onSubmit={e=>{e.preventDefault();void run(async()=>{await apiClient.post(`${B}/downtime/${order}/${edit.timeLogId}/classify`,{class:edit.class,rootCause:edit.rootCause,capa:edit.capa,owner:edit.owner});setEdit(null)})}}><b>Classify pause #{edit.timeLogId}</b>
   <label className="block">Class<select className="ctl w-full" value={edit.class} onChange={e=>setEdit({...edit,class:e.target.value})}>{CLASSES.map(c=><option key={c}>{c}</option>)}</select></label>
   <label className="block">Root cause (required for mechanical, deviation, RM quality, utility, manpower)<textarea className="ctl w-full" value={edit.rootCause} onChange={e=>setEdit({...edit,rootCause:e.target.value})}/></label>
   <label className="block">Corrective / preventive action<textarea className="ctl w-full" value={edit.capa} onChange={e=>setEdit({...edit,capa:e.target.value})}/></label>
   <label className="block">Owner<input className="ctl w-full" value={edit.owner} onChange={e=>setEdit({...edit,owner:e.target.value})}/></label>
   <div className="flex gap-2"><button className="btn-primary" type="submit">Save</button><button className="btn-secondary" type="button" onClick={()=>setEdit(null)}>Cancel</button></div></form>}</div>
}

export function Handover({order}:{order:number}){
 const {data,error,reload}=useGet<Any[]>(`${B}/handover/${order}`);const {msg,run}=useRun(reload);const [shift,setShift]=useState('A');const [notes,setNotes]=useState('')
 return <div className="space-y-3"><Err t={error||msg}/><p className="text-slate-600">The open items (missed readings, deviations, downtime, QC, tank balances) are captured by the server at the moment of handover. The incoming person acknowledges; it must be a different person.</p>
  <form className="panel p-3 grid gap-2 sm:grid-cols-4" aria-label="Start handover" onSubmit={e=>{e.preventDefault();void run(async()=>{await apiClient.post(`${B}/handover/${order}`,{shift,notes});setNotes('')})}}>
   <label>Shift handing over<select className="ctl w-full" value={shift} onChange={e=>setShift(e.target.value)}>{['A','B','C','General'].map(x=><option key={x}>{x}</option>)}</select></label>
   <label className="sm:col-span-2">Notes for the next shift<input className="ctl w-full" value={notes} onChange={e=>setNotes(e.target.value)}/></label><div className="flex items-end"><button className="btn-primary" type="submit">Hand over</button></div></form>
  {(data??[]).map(h=>{const s=JSON.parse(h.snapshot) as Any;return <article key={h.id} className="panel p-3 break-words"><div className="flex flex-wrap gap-2 items-center"><b>Shift {h.shift} · {h.fromUser}</b><small>{when(h.fromAt)}</small><Pill tone={h.ackAt?'green':'amber'}>{h.ackAt?`Acknowledged by ${h.toUser}`:'Waiting for acknowledgement'}</Pill></div>
   {h.notes&&<p>{h.notes}</p>}
   <p><small>Missed readings: {(s.missedIntervals??[]).length} · open deviations: {(s.openDeviations??[]).length} · unclassified downtime: {s.unclassifiedDowntime} · open CAPA: {s.openCapa} · QC pending: {(s.qcPending??[]).length} · cards: {(s.cards??[]).map((c:Any)=>`${c.n} ${c.status}`).join(', ')||'none'}{(s.tankBalancesKg??[]).length>0&&` · tanks: ${(s.tankBalancesKg as Any[]).map(t=>`${t.code} ${t.kg} kg`).join(', ')}`}</small></p>
   {!h.ackAt&&<button className="btn-primary" type="button" onClick={()=>void run(()=>apiClient.post(`${B}/handover/${order}/${h.id}/acknowledge`,{note:window.prompt('Acknowledgement note (optional)')??''}))}>Acknowledge as incoming shift</button>}{h.ackNote&&<small> · {h.ackNote}</small>}</article>})}</div>
}

/** In-app missed-interval alerts for the whole company. Nothing is sent outside the portal. */
export function AlertBanner(){
 const {data,reload}=useGet<Any>(`${B}/alerts`)
 useEffect(()=>{const t=window.setInterval(reload,60000);return()=>window.clearInterval(t)},[]) // eslint-disable-line react-hooks/exhaustive-deps
 const n=(data?.missedIntervals??[]).length,h=(data?.handoversAwaitingAcknowledgement??[]).length
 if(!data||(n===0&&h===0))return null
 return <div role="status" className="panel border-l-4 border-amber-500 p-3 text-sm" data-testid="b135-alerts"><b>Batch 135 alerts</b>
  {n>0&&<p>{n} running job card(s) missed an interval reading: {(data.missedIntervals as Any[]).slice(0,6).map(m=>`${m.number} (${m.minutesLate} min late, WO ${m.workOrderId})`).join('; ')}</p>}
  {h>0&&<p>{h} shift handover(s) waiting for acknowledgement.</p>}<small className="text-slate-600">{data.note}</small></div>
}
