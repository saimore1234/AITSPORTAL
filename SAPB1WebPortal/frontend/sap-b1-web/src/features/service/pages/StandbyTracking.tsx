import {Link} from 'react-router-dom'
import type {FormEvent} from 'react'

type Loan={id:number,stage:string,due:string,customer:string,number:string,visitId:number,original:string,model:string,serial:string,finished:string|null}
type Event={id:number,action:string,note:string,actor:string,recorded:string}
type Unit={id:number,serial:string,model:string}
type Props={loan:Loan,history:Event[],units:Unit[],manage:boolean,edit:boolean,late:boolean,send:(e:FormEvent<HTMLFormElement>,action:string,id:number)=>void}
const stages=['Requested','Approved','Dispatched','On site','Collect standby','Inspection','Returned']
const descriptions:Record<string,string>={
 Requested:'Review the request and approve or reject it.',
 Approved:'Choose a standby serial and dispatch it to the customer.',
 Dispatched:'Record that the customer received the standby machine.',
 'On site':'Confirm the customer’s original machine has been reinstalled.',
 'Collect standby':'Confirm the temporary machine has been collected.',
 Inspection:'Inspect the collected machine. Release it if fit for reuse or send it for repair.',
 'Under repair':'Complete the standby repair, then return it for inspection.',
 Returned:'The loan is closed after inspection.',
 Rejected:'The request was rejected.',Cancelled:'The request was cancelled.'
}
const labels:Record<string,string>={Acknowledge:'Record customer receipt',Reinstall:'Original reinstalled',Return:'Receive standby',Pass:'Pass & release',Repair:'Send for repair',Retest:'Ready for inspection'}
const actions:Record<string,string[]>={Requested:['Approve','Reject'],Approved:['Dispatch','Cancel'],Dispatched:['Acknowledge'],'On site':['Reinstall'],'Collect standby':['Return'],Inspection:['Pass','Repair'],'Under repair':['Retest']}
export default function StandbyTracking({loan:l,history,units,manage,edit,late,send}:Props){
 const events=history.filter(h=>h.id===l.id&&['Request','Approve','Reject','Dispatch','Acknowledge','Reinstall','Return','Pass','Repair','Retest','Cancel'].includes(h.action)).slice().reverse()
 const current=stages.indexOf(l.stage==='Under repair'?'Inspection':l.stage)
 const terminal=['Rejected','Cancelled'].includes(l.stage)
 return <section className="standby-card">
  <header className="standby-card-head"><div><small>STANDBY REQUEST #{l.id}</small><h2>{l.customer}</h2><Link to={'/service/calls?id='+l.visitId}>{l.number} ↗</Link></div>
   <div className="standby-badges"><span data-stage={l.stage}>{l.stage}</span>{late&&<span data-stage="Overdue">Overdue</span>}</div></header>
  <dl className="standby-facts"><div><dt>Original machine</dt><dd>{l.original||'—'}</dd></div><div><dt>Standby machine</dt><dd>{l.serial?l.model+' · '+l.serial:'Not dispatched'}</dd></div><div><dt>Expected return</dt><dd>{l.due.slice(0,10)}</dd></div></dl>
  <ol className="standby-progress" aria-label="Loan progress">{stages.map((s,i)=><li key={s} data-state={terminal?'pending':i<current||l.stage==='Returned'?'done':i===current?'current':'pending'} aria-current={!terminal&&i===current?'step':undefined}><b>{!terminal&&(i<current||l.stage==='Returned')?'✓':i+1}</b><span>{s==='On site'?'Customer receipt':s==='Collect standby'?'Reinstall original':s==='Returned'?'Closed':s}</span></li>)}</ol>
  <div className="standby-next"><strong>{l.finished?'Outcome':'Next action'}</strong><p>{descriptions[l.stage]||l.stage}</p>
   {!l.finished&&(l.stage==='Requested'?manage:edit)&&<form className="standby-action" onSubmit={e=>send(e,((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value||'',l.id)}>
    {l.stage==='Approved'&&<label>Available standby unit<select className="ctl" name="target" required><option value="">Choose serial</option>{units.map(u=><option key={u.id} value={u.id}>{u.model} · {u.serial}</option>)}</select>{!units.length&&<small>No units available. Register equipment or wait for a return.</small>}</label>}
    <label>{l.stage==='Dispatched'?'Received by and time':'Action note'}<input className="ctl" name="note" required maxLength={400} placeholder="Add a short note"/></label>
    <div className="standby-buttons">{actions[l.stage]?.map((a,i)=><button key={a} value={a} disabled={a==='Dispatch'&&!units.length} formNoValidate={a==='Cancel'} className={i?'btn-secondary':'btn-primary'}>{labels[a]||a}</button>)}</div>
   </form>}
  </div>
  <details className="standby-history" open><summary>Full activity history · {events.length} event(s)</summary>
   {events.length?<ol>{events.map((h,i)=><li key={i}><b>{labels[h.action]||h.action}</b><small>{h.recorded.slice(0,16).replace('T',' ')} UTC · {h.actor}</small><p>{h.note}</p></li>)}</ol>:<p>No recorded events in the loaded history.</p>}
  </details>
 </section>
}
