import CompanyTree from '../../CompanyTree'
import {useEffect,useState} from 'react'
import {Link,useLocation} from 'react-router-dom'
import {apiClient} from '../../../api/client'
import './field.css'

type Customer={id:number,name:string,parentId:number|null}
type Loan={id:number,stage:string,due:string,customer:string,number:string,visitId:number,original:string,model:string,serial:string,finished:string|null}
type Desk={customers:Customer[],units:{id:number,serial:string,model:string}[],calls:{id:number,assetId:number,label:string}[],loans:Loan[],history:{id:number,action:string,note:string,actor:string,recorded:string}[],manage:boolean,edit:boolean}
const steps:Record<string,string[]>={Requested:['Approve','Reject'],Approved:['Dispatch','Cancel'],Dispatched:['Acknowledge'],'On site':['Reinstall'],'Collect standby':['Return'],Inspection:['Pass','Repair'],'Under repair':['Retest']}
const labels:Record<string,string>={Acknowledge:'Record customer receipt',Reinstall:'Original reinstalled',Return:'Receive standby',Pass:'Pass & release',Repair:'Send for repair',Retest:'Ready for inspection'}
export default function SupportDesk(){
 const hierarchy=useLocation().pathname.endsWith('hierarchy')
 const [d,set]=useState<Desk>(),[busy,wait]=useState(false),[error,warn]=useState(''),[filter,choose]=useState('Active')
 async function load(){
  warn('')
  try{set((await apiClient.get('/service/standby')).data.data)}catch{warn('Could not load service records. Check your service permissions and retry.')}
 }
 useEffect(()=>{void load()},[])
 async function send(e:React.FormEvent<HTMLFormElement>,action:string,id=0){
  e.preventDefault()
  if(busy)return
  const form=e.currentTarget,f=new FormData(form),[visit,asset]=String(f.get('visit')||'').split('/').map(Number)
  const target=asset||Number(f.get('target'))
  if(action==='Link'&&!window.confirm(target?'Allow the parent and its ancestors to view this customer and all its branches?':'Remove the existing parent link?'))return
  wait(true);warn('')
  try{
   await apiClient.post('/service/standby',{action,id:visit||id||Number(f.get('child')),target,note:f.get('note')||'',serial:f.get('serial')||'',due:f.get('due')||null})
   form.reset();if(action==='Link'){setChild(0);setParent('')}await load()
  }catch(err){warn((err as {response?:{data?:{message?:string}}}).response?.data?.message||'Could not save. Check the current status and retry.');window.scrollTo(0,0)}
  finally{wait(false)}
 }
 const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)
 const late=(l:Loan)=>!l.finished&&l.due.slice(0,10)<today&&!['Inspection','Under repair'].includes(l.stage)
 const [child,setChild]=useState(0)
 const [parent,setParent]=useState('')
 const selected=d?.customers.find(c=>c.id===child)
 const existing=d?.customers.find(c=>c.id===selected?.parentId)
 const options=d?.customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)
 return <div className="service-workspace field-flow p-4 space-y-4">
 <div className="field-title"><h1 className="text-2xl font-bold">{hierarchy?'Customer hierarchy':'Standby service'}</h1><div className="flex gap-2 flex-wrap"><Link className="btn-secondary" to={hierarchy?'/service/standby':'/service/hierarchy'}>{hierarchy?'Standby service':'Customer hierarchy'}</Link><button className="btn-secondary" disabled={busy} onClick={load}>Refresh</button></div></div>
 {error&&<p role="alert" className="field-error">{error}</p>}
 {!d&&!error&&<p>Loading service records…</p>}
 {d&&<fieldset disabled={busy} className="space-y-4 min-w-0">
 {hierarchy?<><section className="panel p-4 space-y-3"><div className="field-title flex-wrap gap-2"><h2>Build your customer tree</h2>{d.manage&&<Link className="btn-primary" to="/service/customers?edit=new">+ New customer</Link>}</div>
 <ol className="grid gap-3 md:grid-cols-3 text-sm">
 <li className="rounded-xl bg-slate-50 p-3 text-slate-800"><b>1. Create the customer</b><p>Save the head office first. Create each branch as a separate customer. For another address under the same account, use Add location instead.</p></li>
 <li className="rounded-xl bg-slate-50 p-3 text-slate-800"><b>2. Choose who reports to whom</b><p>Select the child first, then its immediate parent. For example, link TEST Nova Pune to TEST Nova West Region.</p></li>
 <li className="rounded-xl bg-slate-50 p-3 text-slate-800"><b>3. Save and check the tree</b><p>Confirm the relationship, then search below. To detach a branch, choose Remove parent and save.</p></li>
 </ol><p>Parents can view descendant locations, equipment and visit status. Billing and sign-in remain separate.</p>
 {d.manage&&<form className="field-grid" onSubmit={e=>send(e,'Link')}>
 <label>Child company or branch<select className="ctl" name="child" value={child||''} onChange={e=>{setChild(Number(e.target.value));setParent('')}} required><option value="">Choose customer</option>{options}</select></label>
 <label>Parent company<select name="target" value={parent} onChange={e=>setParent(e.target.value)} disabled={!child} className="ctl" required><option value="">Choose parent</option><option value="0">Remove parent</option>{d.customers.filter(c=>c.id!==child).map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label><button disabled={!child||!parent||Number(parent)===(selected?.parentId??0)} className="btn-primary">Save relationship</button></form>}
 {selected&&<p role="status"><b>{selected.name}</b> · Current parent: {existing?.name??'None'}{parent&&' → '+(d.customers.find(c=>c.id===Number(parent))?.name??'Standalone customer')}</p>}</section>
 <CompanyTree rows={d.customers}/>
 </>:<>
 <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[['Available',d.units.length],['Active',d.loans.filter(l=>!l.finished).length],['Overdue',d.loans.filter(late).length],['Under repair',d.loans.filter(l=>l.stage==='Under repair').length]].map(([k,v])=><div className="panel p-4" key={k}>{k}<strong className="block text-2xl">{v}</strong></div>)}</div>
 <details className="panel p-4"><summary>Available equipment · {d.units.length}</summary>{d.units.map(u=><p key={u.id}>{u.model} · {u.serial}</p>)}
 {d.manage&&<form className="field-grid mt-3" onSubmit={e=>send(e,'Register')}><label>Model<input className="ctl" name="note" maxLength={150} required/></label><label>Serial number<input name="serial" className="ctl" required/></label><button className="btn-secondary">Register standby unit</button></form>}</details>
 {d.edit&&<form className="panel p-4 space-y-3" onSubmit={e=>send(e,'Request')}><h2>Request temporary equipment</h2><label>Service call and original machine<select className="ctl" name="visit" required><option value="">Select an open visit</option>{d.calls.map(c=><option key={c.id+'/'+c.assetId} value={c.id+'/'+c.assetId}>{c.label}</option>)}</select></label><div className="field-grid"><label>Expected return<input className="ctl" name="due" type="date" min={today} required/></label><label>Repair reason<input name="note" className="ctl" required/></label><button className="btn-primary">Request standby</button></div></form>}
 <div className="flex gap-2 flex-wrap">{['Active','Overdue','Finished'].map(f=><button key={f} onClick={()=>choose(f)} className={filter===f?'btn-primary':'btn-secondary'}>{f}</button>)}</div>
 {[...d.loans].sort((x,y)=>y.id-x.id).filter(l=>filter==='Overdue'?late(l):filter==='Finished'?!!l.finished:!l.finished).map(l=><section key={l.id} className="panel p-4 space-y-3"><div className="field-title"><h2>#{l.id} · {l.customer}</h2><strong>{l.stage}{late(l)?' · Overdue':''}</strong></div>
 <Link className="text-blue-700" to={'/service/calls?id='+l.visitId}>{l.number}</Link> · Original {l.original} · Due {l.due.slice(0,10)}
 {l.serial&&<p>Standby · {l.model} / {l.serial}</p>}
 <details className="text-sm"><summary>Tracking · {d.history.filter(h=>h.id===l.id&&h.action!=='Link'&&h.action!=='Register').length} step(s)</summary><ol className="mt-2 space-y-1">{d.history.filter(h=>h.id===l.id&&h.action!=='Link'&&h.action!=='Register').slice().reverse().map((h,i)=><li key={i}>{h.recorded.slice(0,16).replace('T',' ')} UTC · <b>{h.action}</b> · {h.actor} · {h.note}</li>)}</ol></details>
 {!l.finished&&(l.stage==='Requested'?d.manage:d.edit)&&<form className="field-grid" onSubmit={e=>send(e,((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value||'',l.id)}>
 {l.stage==='Approved'&&<label>Available unit<select className="ctl" name="target" required><option value="">Choose serial</option>{d.units.map(u=><option key={u.id} value={u.id}>{u.model} · {u.serial}</option>)}</select></label>}
 <label>{l.stage==='Dispatched'?'Received by and time':'Action note'}<input className="ctl" name="note" required/></label>
 {steps[l.stage]?.map((a,i)=><button key={a} value={a} formNoValidate={a==='Cancel'} className={i?'btn-secondary':'btn-primary'}>{labels[a]||a}</button>)}</form>}</section>)}
 {!d.loans.length&&<p>No standby requests yet.</p>}</>}
 <details className="panel p-4"><summary>Recent activity</summary>{d.history.filter(h=>(h.action==='Link')===hierarchy).map((h,i)=><p className="py-2" key={i}>{h.recorded.slice(0,16).replace('T',' ')} UTC · {h.actor} · {h.action} #{h.id} · {h.note}</p>)}</details>
 </fieldset>}</div>
}
