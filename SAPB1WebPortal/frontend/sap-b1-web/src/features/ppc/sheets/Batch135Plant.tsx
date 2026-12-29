import {Batch135Excel} from './Batch135Excel'
import {useCallback,useEffect,useState} from 'react'
import {apiClient} from '../../../api/client'
import {Signoffs,Deviations,Olfactory,Downtime,Handover,AlertBanner} from './Batch135Quality'

/* Batch 135 plant extension: transcription register, templates + intervals, QC, shared tank ST-17, mass balance, release/costing, BMR, reports.
   Portal demo records only. Nothing here posts to SAP/AITS Portal or releases production. */
const fmt=(v:unknown,d=3)=>v==null||v===''?'—':typeof v==='number'?v.toLocaleString('en-IN',{maximumFractionDigits:d}):String(v)
const when=(v?:string|null)=>v?new Date(v).toLocaleString():'—'
const errText=(e:unknown)=>{const d=(e as {response?:{data?:unknown}}).response?.data;return typeof d==='string'?d:'Request failed. Check access and try again.'}
type Any=Record<string,any> // eslint-disable-line @typescript-eslint/no-explicit-any
const SECTIONS=['Source scans','Templates & intervals','QC samples','Tanks','Mass balance','Sign-off','Deviations','Olfactory','Downtime','Handover','Release & cost','BMR','Reports'] as const
const B='/ppc/b135'

function useGet<T>(url:string|null,deps:unknown[]=[]){
 const [data,set]=useState<T>();const [error,fail]=useState('');const [n,bump]=useState(0)
 useEffect(()=>{if(!url)return;let live=true;apiClient.get<T>(url).then(r=>{if(live){set(r.data);fail('')}}).catch(e=>{if(live)fail(errText(e))});return()=>{live=false}},[url,n,...deps]) // eslint-disable-line react-hooks/exhaustive-deps
 return {data,error,reload:()=>bump(x=>x+1)}
}
const Err=({t}:{t:string})=>t?<p role="alert" className="text-red-600">{t}</p>:null
const Pill=({children,tone='slate'}:{children:React.ReactNode;tone?:string})=><span className={`inline-block rounded px-2 py-0.5 text-xs ${tone==='green'?'bg-emerald-100 text-emerald-800':tone==='amber'?'bg-amber-100 text-amber-800':tone==='red'?'bg-red-100 text-red-800':'bg-slate-100 text-slate-700'}`}>{children}</span>

export default function Batch135Plant({order}:{order:number}){
 const [tab,setTab]=useState<typeof SECTIONS[number]>('Source scans')
 return <section className="space-y-3 text-sm" data-testid="b135-plant">
  <h2 className="text-lg font-semibold">Plant records · scans, QC, shared tank, balance, cost, BMR</h2>
  <p className="text-slate-600">Demo records. Values from handwritten scans stay <b>Unverified</b> until a different person verifies them, and are never used as actuals. Release, SAP/AITS Portal posting and messaging are off.</p>
  <AlertBanner key={tab}/>
  <div role="tablist" aria-label="Plant record sections" className="panel p-1 flex flex-wrap gap-1">{SECTIONS.map(s=><button key={s} role="tab" aria-selected={tab===s} type="button" className={`rounded-lg px-3 py-1.5 ${tab===s?'bg-brand-600 text-white':'hover:bg-surface-tertiary'}`} onClick={()=>setTab(s)}>{s}</button>)}</div>
  {tab==='Source scans'&&<Scans/>}
  {tab==='Templates & intervals'&&<Templates order={order}/>}
  {tab==='QC samples'&&<Qc order={order}/>}
  {tab==='Tanks'&&<Tanks order={order}/>}
  {tab==='Sign-off'&&<Signoffs order={order}/>}
  {tab==='Deviations'&&<Deviations order={order}/>}
  {tab==='Olfactory'&&<Olfactory order={order}/>}
  {tab==='Downtime'&&<Downtime order={order}/>}
  {tab==='Handover'&&<Handover order={order}/>}
  {tab==='Mass balance'&&<Balance order={order}/>}
  {tab==='Release & cost'&&<Release order={order}/>}
  {tab==='BMR'&&<Bmr order={order}/>}
  {tab==='Reports'&&<Reports/>}
 </section>
}

function Scans(){
 const {data,error,reload}=useGet<Any[]>(B+'/pages');const [open,setOpen]=useState<Any|null>(null);const [msg,setMsg]=useState('')
 async function view(id:number){try{const r=await apiClient.get<Any>(`${B}/pages/${id}`);setOpen({...r.data,content:JSON.parse(r.data.content)})}catch(e){setMsg(errText(e))}}
 async function review(id:number,status:string){const note=window.prompt('Review note (required for Rejected)')??'';if(status==='Rejected'&&!note.trim())return;try{await apiClient.post(`${B}/pages/${id}/review`,{status,note});setMsg('');setOpen(null);reload()}catch(e){setMsg(errText(e))}}
 const by:Record<string,Any[]>={};(data??[]).forEach(p=>(by[p.sourceFile]??=[]).push(p))
 return <div className="space-y-3"><Err t={error||msg}/>
  <p>{data?.length??0} scanned pages · {(data??[]).filter(p=>p.duplicateOf).length} flagged as repeat photographs (never counted twice) · {(data??[]).filter(p=>p.status==='Verified').length} verified</p>
  {Object.entries(by).map(([f,ps])=><div key={f} className="panel p-3"><b>{f}</b>
   <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th>Page</th><th>Form / content</th><th>Status</th><th>Confidence</th><th/></tr></thead><tbody>
   {ps.map(p=><tr key={p.id} className="border-t"><td>{p.page}</td><td>{p.duplicateOf?<>Repeat of {p.duplicateOf}</>:p.form}<br/><small className="text-slate-500">{p.kind}</small></td><td><Pill tone={p.status==='Verified'?'green':p.status==='Rejected'?'red':'amber'}>{p.status}</Pill>{p.reviewedBy&&<small className="block">by {p.reviewedBy}</small>}</td><td className="max-w-xs break-words"><small>{p.confidence??''}</small></td><td><button type="button" className="btn-secondary" onClick={()=>void view(p.id)}>Open</button></td></tr>)}</tbody></table></div></div>)}
  {open&&<div className="panel p-4 space-y-2" role="dialog" aria-label="Scan page"><div className="flex justify-between"><b>{open.sourceFile} page {open.page} · {open.status}</b><button className="btn-secondary" type="button" onClick={()=>setOpen(null)}>Close</button></div>
   <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-3 text-xs">{JSON.stringify(open.content,null,1)}</pre>
   <div className="flex flex-wrap gap-2"><button className="btn-primary" type="button" onClick={()=>void review(open.id,'Verified')}>Verify (not the importer)</button><button className="btn-secondary" type="button" onClick={()=>void review(open.id,'Rejected')}>Reject</button><button className="btn-secondary" type="button" onClick={()=>void review(open.id,'Unverified')}>Reset</button></div></div>}</div>
}

function Templates({order}:{order:number}){
 const t=useGet<Any[]>(B+'/templates');const iv=useGet<Any>(`${B}/intervals/${order}`)
 return <div className="space-y-3"><Err t={t.error||iv.error}/>
  <div className="panel p-3"><b>Versioned log templates</b><p className="text-slate-600">Every field comes from a scanned form. A new version never changes entries already recorded on an older one.</p>
   <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th>Template</th><th>Form</th><th>Version</th><th>Interval</th><th>Fields</th><th>Status</th></tr></thead><tbody>{(t.data??[]).map(x=>{const f=JSON.parse(x.fields) as Any[];return <tr key={x.id} className="border-t align-top"><td>{x.title}<br/><small>{x.code}</small></td><td>{x.formRef}<br/><small>{x.sourcePages}</small></td><td>v{x.version}</td><td>{x.intervalMinutes?`${x.intervalMinutes} min`:'—'}</td><td className="max-w-md"><small>{f.map(a=>a.label+(a.unit?` (${a.unit})`:'')).join(' · ')}</small></td><td><Pill tone={x.status==='Active'?'green':'slate'}>{x.status}</Pill></td></tr>})}</tbody></table></div></div>
  <div className="panel p-3"><b>Interval status · this work order</b>
   <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th>Job card</th><th>Operation</th><th>Card</th><th>Interval</th><th>Last reading</th><th>Next due</th><th>State</th></tr></thead><tbody>{(iv.data?.cards??[]).map((c:Any)=><tr key={c.card} className="border-t"><td>{c.number}</td><td>{c.operation}</td><td>{c.cardStatus}</td><td>{c.intervalMinutes?`${c.intervalMinutes} min`:'—'}</td><td>{when(c.lastRecordedAt)}</td><td>{when(c.dueAt)}</td><td>{c.alert&&<Pill tone="red">ALERT</Pill>} <Pill tone={c.state==='Overdue'?'red':c.state==='On time'?'green':'amber'}>{c.state}</Pill></td></tr>)}</tbody></table></div></div></div>
}

function Qc({order}:{order:number}){
 const {data,error,reload}=useGet<Any[]>(`${B}/qc/${order}`);const [msg,setMsg]=useState('');const [name,setName]=useState('');const [stage,setStage]=useState('')
 const [edit,setEdit]=useState<Any|null>(null);const [vals,setVals]=useState('');const [spec,setSpec]=useState('');const [file,setFile]=useState<File|null>(null)
 const run=async(f:()=>Promise<unknown>)=>{try{await f();setMsg('');reload()}catch(e){setMsg(errText(e))}}
 async function submit(){if(!edit)return;const values:Record<string,string>={};vals.split('\n').forEach(l=>{const i=l.indexOf('=');if(i>0)values[l.slice(0,i).trim()]=l.slice(i+1).trim()})
  let f:string|undefined;if(file){if(file.size>6_000_000){setMsg('Choose a file up to 6 MB.');return}f=await new Promise<string>((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result));r.onerror=no;r.readAsDataURL(file)})}
  await run(async()=>{await apiClient.post(`${B}/qc/${order}/${edit.id}/result`,{values,specRevision:spec,file:f});setEdit(null);setVals('');setSpec('');setFile(null)})}
 async function download(q:Any){try{const b=await apiClient.get(`${B}/qc/${order}/${q.id}/file`,{responseType:'blob'});const a=document.createElement('a');a.href=URL.createObjectURL(b.data);a.download=`QC-${q.id}.${q.fileType}`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}catch(e){setMsg(errText(e))}}
 return <div className="space-y-3"><Err t={error||msg}/>
  <form className="panel p-3 grid gap-2 sm:grid-cols-3" onSubmit={e=>{e.preventDefault();void run(async()=>{await apiClient.post(`${B}/qc/${order}`,{key:crypto.randomUUID(),sampleName:name,stage,analysis:'GC',drawnAt:new Date().toISOString()});setName('');setStage('')})}}>
   <label>Sample name<input className="ctl w-full" required value={name} onChange={e=>setName(e.target.value)}/></label><label>Stage<input className="ctl w-full" value={stage} onChange={e=>setStage(e.target.value)}/></label><div className="flex items-end"><button className="btn-primary" type="submit">Request QC sample</button></div></form>
  {(data??[]).map(q=><article key={q.id} className="panel p-3 break-words"><div className="flex flex-wrap items-center gap-2"><b>#{q.id} {q.sampleName}</b><Pill tone={q.status==='Approved'?'green':q.status==='Rejected'?'red':'amber'}>{q.status}</Pill><small>{q.stage} · drawn {when(q.drawnAt)} · {q.sourceRef??''}</small></div>
   {q.results&&<p>{Object.entries(JSON.parse(q.results) as Record<string,string>).map(([k,v])=><span key={k} className="mr-3">{k} <b>{v}</b></span>)} · spec <b>{q.specRevision}</b></p>}
   <small>requested by {q.requestedBy}{q.resultedBy&&` · results by ${q.resultedBy}`}{q.approvedBy&&` · decided by ${q.approvedBy} ${when(q.approvedAt)}`}</small>
   <div className="mt-2 flex flex-wrap gap-2">
    {q.status==='Requested'&&<button className="btn-secondary" type="button" onClick={()=>void run(()=>apiClient.post(`${B}/qc/${order}/${q.id}/receive`,{}))}>Mark received by QC</button>}
    {['Requested','Received','Resulted'].includes(q.status)&&<button className="btn-secondary" type="button" onClick={()=>{setEdit(q);setVals('')}}>Enter results</button>}
    {q.status==='Resulted'&&<><button className="btn-primary" type="button" onClick={()=>void run(()=>apiClient.post(`${B}/qc/${order}/${q.id}/decide`,{approve:true}))}>Approve (not the person who entered results)</button><button className="btn-secondary" type="button" onClick={()=>void run(()=>apiClient.post(`${B}/qc/${order}/${q.id}/decide`,{approve:false,note:window.prompt('Reason')??''}))}>Reject</button></>}
    {q.fileType&&<button className="btn-secondary" type="button" onClick={()=>void download(q)}>Download evidence</button>}</div></article>)}
  {edit&&<form className="panel p-3 space-y-2" aria-label="QC results" onSubmit={e=>{e.preventDefault();void submit()}}><b>Results for #{edit.id}</b>
   <label className="block">One result per line as <code>name = value unit</code><textarea className="ctl w-full" rows={5} required value={vals} onChange={e=>setVals(e.target.value)}/></label>
   <label className="block">Specification revision judged against (required; not invented here)<input className="ctl w-full" required value={spec} onChange={e=>setSpec(e.target.value)}/></label>
   <label className="block">Evidence (PDF/JPEG/PNG, max 6 MB)<input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e=>setFile(e.target.files?.[0]??null)}/></label>
   <div className="flex gap-2"><button className="btn-primary" type="submit">Save results</button><button className="btn-secondary" type="button" onClick={()=>setEdit(null)}>Cancel</button></div></form>}</div>
}

function Tanks({order}:{order:number}){
 const {data,error,reload}=useGet<Any[]>(B+'/tanks');const [code,setCode]=useState('ST-17');const [msg,setMsg]=useState('');const [nt,setNt]=useState({code:'',name:'',kind:'Intermediate',capacityKg:''})
 const cur=(data??[]).find(t=>t.code===code)
 return <div className="space-y-3"><Err t={error||msg}/>
  <div className="panel p-3 flex flex-wrap items-end gap-2"><label>Tank<select className="ctl" value={code} onChange={e=>setCode(e.target.value)}>{(data??[]).map(t=><option key={t.code} value={t.code}>{t.code} · {t.name} ({t.kind}){t.active?'':' · off'}</option>)}</select></label>
   {cur&&<small>{cur.kind}{cur.capacityKg?` · capacity ${fmt(cur.capacityKg)} kg`:' · capacity not set'} · {cur.events} entries</small>}
   {cur&&<button type="button" className="btn-secondary" onClick={()=>void apiClient.post(`${B}/tanks/${code}/active`,{active:!cur.active}).then(reload).catch(e=>setMsg(errText(e)))}>{cur.active?'Switch off':'Switch on'}</button>}</div>
  <form className="panel p-3 grid gap-2 sm:grid-cols-5" aria-label="Add tank" onSubmit={e=>{e.preventDefault();void apiClient.post(B+'/tanks',{code:nt.code,name:nt.name,kind:nt.kind,capacityKg:nt.capacityKg?Number(nt.capacityKg):null}).then(()=>{setCode(nt.code.trim().toUpperCase());setNt({...nt,code:'',name:'',capacityKg:''});reload()}).catch(er=>setMsg(errText(er)))}}>
   <label>New tank code<input required className="ctl w-full" value={nt.code} onChange={e=>setNt({...nt,code:e.target.value})}/></label><label>Name<input required className="ctl w-full" value={nt.name} onChange={e=>setNt({...nt,name:e.target.value})}/></label>
   <label>Kind<select className="ctl w-full" value={nt.kind} onChange={e=>setNt({...nt,kind:e.target.value})}>{['Storage','Intermediate','Recovery','Feed','FinishedGoods','Day'].map(k=><option key={k}>{k}</option>)}</select></label>
   <label>Capacity kg (optional)<input type="number" min="1" step="any" className="ctl w-full" value={nt.capacityKg} onChange={e=>setNt({...nt,capacityKg:e.target.value})}/></label><div className="flex items-end"><button className="btn-primary" type="submit">Add tank</button></div></form>
  <Tank key={code} code={code} order={order} onChanged={reload}/></div>
}

function Tank({order,code,onChanged}:{order:number;code:string;onChanged:()=>void}){
 const {data,error,reload}=useGet<Any>(`${B}/tanks/${code}`);const [msg,setMsg]=useState('');const [kind,setKind]=useState('Receipt');const [subject,setSubject]=useState('');const [trace,setTrace]=useState<Any|null>(null)
 const [cal,setCal]=useState('');const [calSrc,setCalSrc]=useState('')
 const L=data?.ledger
 async function add(f:HTMLFormElement){const x=new FormData(f);const body:Any={at:new Date(String(x.get('at'))).toISOString(),kind,lot:x.get('lot')||null,destination:x.get('dest')||null,transferRef:x.get('ref')||null,sourceRef:x.get('src')||null,massBasis:x.get('basis')||undefined,workOrderId:kind==='Withdrawal'?order:null}
  if(x.get('mass'))body.massKg=Number(x.get('mass'));if(x.get('level'))body.levelCm=Number(x.get('level'))
  try{await apiClient.post(`${B}/tanks/${code}/events`,body);setMsg('');f.reset();reload()}catch(e){setMsg(errText(e))}}
 async function doTrace(){try{const r=await apiClient.get<Any>(`${B}/tanks/${code}/trace`,{params:{subject}});setTrace(r.data)}catch(e){setMsg(errText(e))}}
 return <div className="space-y-3"><Err t={error||msg}/>
  <div className="panel p-3"><b>{code} · company ledger across work orders</b>
   <p>Book balance <b>{fmt(L?.balance)} kg</b> · calibration {data?.calibrationVersion?`v${data.calibrationVersion} approved`:'none approved (mass cannot be derived from cm)'}</p>
   {L?.contents?.length>0?<p>Contents: {L.contents.map((c:Any)=><span key={c.lot} className="mr-3">{c.lot} · {fmt(c.kg)} kg</span>)}</p>:<p className="text-slate-600">No verified opening heel or receipt is recorded yet, so the book is empty. Handwritten figures below are Unverified references only.</p>}
   {(L?.errors??[]).map((e:string)=><p key={e} role="alert" className="text-red-600">{e}</p>)}<small>{data?.note}</small></div>
  <form className="panel p-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-4" onSubmit={e=>{e.preventDefault();void add(e.currentTarget)}} aria-label="Tank movement">
   <label>Entry<select className="ctl w-full" value={kind} onChange={e=>setKind(e.target.value)}>{['Opening','Receipt','Withdrawal','Level'].map(k=><option key={k}>{k}</option>)}</select></label>
   <label>Event time<input required name="at" type="datetime-local" className="ctl w-full"/></label>
   {kind!=='Level'&&<label>Mass kg (measured)<input name="mass" type="number" step="0.001" min="0.001" className="ctl w-full"/></label>}
   {(kind==='Level'||kind==='Receipt'||kind==='Opening')&&<label>Level cm<input name="level" type="number" step="0.01" min="0" className="ctl w-full"/></label>}
   {kind!=='Level'&&kind!=='Withdrawal'&&<label>Lot / campaign (use “134+135” when split unknown)<input name="lot" className="ctl w-full"/></label>}
   {kind==='Withdrawal'&&<label>Destination (batch / vessel)<input name="dest" required className="ctl w-full"/></label>}
   {kind!=='Level'&&<label>Transfer ticket (unique)<input name="ref" className="ctl w-full"/></label>}
   {kind!=='Level'&&<label>Mass basis<select name="basis" className="ctl w-full"><option>Measured</option><option>Calibrated</option></select></label>}
   <label>Source<input name="src" className="ctl w-full"/></label><div className="flex items-end"><button className="btn-primary" type="submit">Record {kind.toLowerCase()}</button></div></form>
  <div className="panel p-3"><b>Traceability</b><div className="flex flex-wrap gap-2"><input className="ctl" aria-label="Lot or destination" placeholder="Lot (e.g. 134+135) or destination (e.g. DS-04 #135 Dist-2)" value={subject} onChange={e=>setSubject(e.target.value)}/><button className="btn-secondary" type="button" onClick={()=>void doTrace()}>Trace both ways</button></div>
   {trace&&<div><p>Sources into “{trace.subject}”: {trace.sources?.length?trace.sources.map((s:Any)=>`${s.lot} ${fmt(s.kg)} kg`).join(' / '):'none recorded'}</p><p>Downstream of lot “{trace.subject}”: {trace.downstream?.length?trace.downstream.map((s:Any)=>`${s.destination} ${fmt(s.kg)} kg`).join(' / '):'none recorded'}</p></div>}</div>
  <div className="panel p-3 space-y-2"><b>Calibration (needs a certificate or chart reference; approver must differ from author)</b>
   {(data?.calibrations??[]).map((c:Any)=><p key={c.id}>v{c.version} {c.method} {c.kgPerCm?`${c.kgPerCm} kg/cm`:''} · {c.source} · <Pill tone={c.status==='Approved'?'green':'amber'}>{c.status}</Pill> {c.status==='Draft'&&<button className="btn-secondary" type="button" onClick={()=>void apiClient.post(`${B}/tanks/${code}/calibration/${c.id}/approve`,{}).then(reload).catch(e=>setMsg(errText(e)))}>Approve</button>}</p>)}
   <div className="flex flex-wrap gap-2"><input className="ctl" type="number" step="any" placeholder="kg per cm" aria-label="kg per cm" value={cal} onChange={e=>setCal(e.target.value)}/><input className="ctl grow" placeholder="Calibration document / certificate" aria-label="Calibration source" value={calSrc} onChange={e=>setCalSrc(e.target.value)}/><button className="btn-secondary" type="button" onClick={()=>void apiClient.post(`${B}/tanks/${code}/calibration`,{method:'Linear',kgPerCm:Number(cal),source:calSrc}).then(()=>{setCal('');setCalSrc('');reload()}).catch(e=>setMsg(errText(e)))}>Add draft calibration</button></div></div>
  <div className="panel p-3 overflow-x-auto"><b>Events</b><table className="w-full text-left"><thead><tr><th>Time</th><th>Kind</th><th>kg</th><th>cm</th><th>Lot / destination</th><th>Ticket</th><th>Status</th><th>Source</th></tr></thead><tbody>{(data?.events??[]).map((e:Any)=><tr key={e.id} className="border-t"><td>{when(e.eventTime)}</td><td>{e.kind}</td><td>{fmt(e.massKg)}</td><td>{fmt(e.levelCm)}</td><td>{e.lot??e.destination??'—'}</td><td>{e.transferRef??'—'}</td><td><Pill tone={e.status==='Active'?'green':e.status==='Voided'?'red':'amber'}>{e.status}</Pill></td><td className="max-w-xs break-words"><small>{e.sourceRef}</small></td></tr>)}</tbody></table></div></div>
}

function Balance({order}:{order:number}){
 const {data,error}=useGet<Any>(`${B}/balance/${order}`)
 return <div className="space-y-3"><Err t={error}/><p className="text-slate-600">{data?.note}</p>
  {(data?.stages??[]).map((s:Any)=><div key={s.stage} className="panel p-3"><div className="flex flex-wrap items-center gap-2"><b>{s.stage}</b><Pill tone={s.closed?'green':'amber'}>{s.closed?'Closed':'Open'}</Pill></div>
   <p>Verified input {fmt(s.inputKg)} · output {fmt(s.outputKg)} · loss {fmt(s.lossKg)} · recycle {fmt(s.recycleKg)} · unaccounted <b>{fmt(s.unaccountedKg)}</b> kg (tolerance {s.tolerancePct}%) · unverified on sheet {fmt(s.unverifiedKg)} kg</p>
   <small>{((data?.rows??[]) as Any[]).filter((r:Any)=>r.stage===s.stage).map((r:Any)=>`${r.direction}: ${r.category} ${fmt(r.massKg)}${r.status==='Unverified'?' (unverified)':''}`).join(' · ')}</small></div>)}</div>
}

function Release({order}:{order:number}){
 const rel=useGet<Any>(`${B}/release/${order}`);const cost=useGet<Any>(`${B}/costing/${order}`)
 return <div className="space-y-3"><Err t={rel.error||cost.error}/>
  <div className="panel p-3"><b>Release hold</b>{rel.data&&<><p><Pill tone="red">Release not allowed</Pill></p><ul className="list-disc pl-5">{rel.data.blockers.map((b:string)=><li key={b}>{b}</li>)}</ul></>}</div>
  <div className="panel p-3 space-y-2"><b>Cost from actual usage</b>{cost.data&&<>
   <p>{cost.data.complete?<>Total ₹{fmt(cost.data.total,2)} on {fmt(cost.data.releasedKg)} kg = <b>₹{fmt(cost.data.perKg,2)}/kg</b></>:<Pill tone="amber">Incomplete: no cost per kg is shown</Pill>}</p>
   <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th>Category</th><th>Planned</th><th>PPC actual</th><th>Manual allocation</th><th>Counted</th><th>Source</th></tr></thead><tbody>{cost.data.lines.map((l:Any)=><tr key={l.category} className="border-t"><td>{l.category}</td><td>{fmt(l.planned,2)}</td><td>{fmt(l.ppcActual,2)}</td><td>{fmt(l.manualAllocation,2)}</td><td>{fmt(l.counted,2)}</td><td>{l.source}</td></tr>)}</tbody></table></div>
   <b>Time from job cards (hours)</b><p>{(cost.data.time??[]).length===0?'No time logged.':(cost.data.time as Any[]).map((t:Any)=>`${t.cls} ${fmt(t.hours,2)} h`).join(' · ')}{cost.data.lossKg!=null&&` · recorded loss ${fmt(cost.data.lossKg)} kg`}</p>
   {cost.data.missing.length>0&&<><b>Missing inputs</b><ul className="list-disc pl-5">{cost.data.missing.map((m:string)=><li key={m}>{m}</li>)}</ul></>}
   {cost.data.warnings.map((w:string)=><p key={w} className="text-amber-700">{w}</p>)}<small>{cost.data.note}</small></>}</div></div>
}

function Bmr({order}:{order:number}){
 const {data,error}=useGet<Any>(`${B}/bmr/${order}`)
 const parse=(s?:string)=>{try{return JSON.parse(s??'{}') as Any}catch{return {}}}
 return <div className="space-y-3"><style>{`@media print{body *{visibility:hidden}.b135-bmr,.b135-bmr *{visibility:visible}.b135-bmr{position:absolute;left:0;top:0;width:100%}.no-print{display:none!important}}`}</style>
  <Err t={error}/><div className="no-print flex gap-2"><button className="btn-primary" type="button" onClick={()=>window.print()}>Print / Save as PDF</button><small className="self-center text-slate-600">Use “Save as PDF” in the print dialog.</small></div>
  {data&&<article className="b135-bmr panel p-4 space-y-3" data-testid="bmr"><h2 className="text-lg font-semibold">Batch Manufacturing Record (draft) · {data.order.number}</h2>
   <p>{data.order.itemName} · BOM {data.order.bomCode} v{data.order.bomVersion} · {fmt(data.order.quantity)} kg reference · status {data.order.status}<br/><small>Generated {when(data.generatedAt)} by {data.generatedBy}. {data.note}</small></p>
   <h3 className="font-semibold">1. Materials (reference quantities from the BOM copy, not actuals)</h3><table className="w-full text-left"><tbody>{data.materials.map((m:Any)=><tr key={m.itemCode} className="border-t"><td>{m.itemName}</td><td>{fmt(m.requiredQty)} {m.uom}</td><td>op {m.operationSeq}</td></tr>)}</tbody></table>
   <h3 className="font-semibold">2. Operations</h3><table className="w-full text-left"><tbody>{data.operations.map((o:Any)=><tr key={o.sequence} className="border-t"><td>{o.sequence}</td><td>{o.operationName}</td><td>{o.workstationName}</td><td>{o.status}</td></tr>)}</tbody></table>
   <h3 className="font-semibold">3. Recorded readings and events ({data.log.length})</h3>{data.log.map((l:Any)=>{const a=parse(l.detail);return <p key={l.id} className="break-words border-t"><b>{l.kind}</b> {when(l.eventTime)} · {l.actor} · JC {l.jobCard} · {a.reference} · {a.lot} {Object.entries(a.values??{}).map(([k,v])=>`${k}=${v}`).join(', ')}</p>})}
   <h3 className="font-semibold">4. QC samples</h3>{data.qc.length===0?<p>None.</p>:data.qc.map((q:Any)=><p key={q.id} className="break-words border-t">#{q.id} {q.sampleName} · {q.status} · spec {q.specRevision??'—'} · {q.results??'no results'} · requested {q.requestedBy}{q.approvedBy&&`, approved ${q.approvedBy}`}</p>)}
   <h3 className="font-semibold">5. Mass balance</h3>{data.balance.map((b:Any,i:number)=><p key={i} className="border-t">{b.stage} · {b.direction} {b.category} {fmt(b.massKg)} kg · {b.basis}{b.status==='Unverified'?' · UNVERIFIED':''}</p>)}
   <h3 className="font-semibold">6. Shared tank movements for this work order</h3>{data.tankMovements.length===0?<p>None recorded.</p>:data.tankMovements.map((t:Any,i:number)=><p key={i} className="border-t">{t.tank} {when(t.eventTime)} {t.kind} {fmt(t.massKg)} kg {t.lot??t.destination??''}</p>)}
   <h3 className="font-semibold">7. Electronic signatures</h3>{(data.signoffs??[]).length===0?<p>None.</p>:data.signoffs.map((x:Any,i:number)=><p key={i} className="border-t">{x.role} · card {x.jobCardId??'batch'} · {x.signedBy} · {when(x.signedAt)} · {x.status} · {x.statement}</p>)}
   <h3 className="font-semibold">8. Deviations</h3>{(data.deviations??[]).length===0?<p>None recorded.</p>:data.deviations.map((x:Any)=><p key={x.id} className="border-t break-words">#{x.id} {x.devType} {x.severity} · {x.status} · {x.description} · raised {x.raisedBy}{x.qaDecisionBy&&`, QA ${x.qaDecisionBy}`}{x.rootCause&&` · cause ${x.rootCause}`}{x.capa&&` · CAPA ${x.capa}`}</p>)}
   <h3 className="font-semibold">9. Olfactory evaluation</h3>{(data.olfactory??[]).length===0?<p>None recorded.</p>:data.olfactory.map((x:Any,i:number)=><p key={i} className="border-t">{x.fractionRef} · {x.verdict} · {x.status} · {x.evaluatedBy}{x.panelBy&&`, panel ${x.panelBy}`}{x.frozenAt&&' · frozen'}</p>)}
   <h3 className="font-semibold">10. Downtime</h3>{(data.downtime??[]).length===0?<p>None.</p>:data.downtime.map((x:Any,i:number)=><p key={i} className="border-t break-words">card {x.jobCardId} · {when(x.startedAt)} · {x.reason??''} · {x.class??'UNCLASSIFIED'} {x.status??''}{x.rootCause&&` · cause ${x.rootCause}`}{x.capa&&` · CAPA ${x.capa}`}</p>)}
   <h3 className="font-semibold">11. Audit trail (latest)</h3>{data.audit.slice(0,25).map((a:Any,i:number)=><p key={i} className="border-t"><small>{when(a.at)} · {a.actor} · {a.entity} {a.action} {a.detail}</small></p>)}
   <div className="grid grid-cols-3 gap-6 pt-8"><p className="border-t pt-1">Prepared by</p><p className="border-t pt-1">QC approval</p><p className="border-t pt-1">Production head approval</p></div></article>}</div>
}

function Reports(){
 const today=new Date().toISOString().slice(0,10);const [day,setDay]=useState('2026-12-20');const [from,setFrom]=useState(today.slice(0,8)+'01');const [to,setTo]=useState(today);const [ym,setYm]=useState(today.slice(0,7))
 const dpr=useGet<Any>(`${B}/reports/dpr?date=${day}`);const fac=useGet<Any>(`${B}/reports/factory?from=${from}&to=${to}`);const tg=useGet<Any>(`${B}/reports/target?year=${+ym.slice(0,4)}&month=${+ym.slice(5,7)}`)
 const csv=useCallback((name:string,rows:Any[])=>{if(!rows.length)return;const k=Object.keys(rows[0]).filter(c=>typeof rows[0][c]!=='object'||rows[0][c]===null);const q=(v:unknown)=>`"${String(v??'').replace(/"/g,'""')}"`;const t=[k.join(','),...rows.map(r=>k.map(c=>q(r[c])).join(','))].join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([t],{type:'text/csv'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)},[])
 const T=({rows,cols}:{rows?:Any[];cols:[string,string][]})=>!rows?.length?<p className="text-slate-600">No rows.</p>:<div className="overflow-x-auto"><table className="w-full text-left"><thead><tr>{cols.map(c=><th key={c[0]}>{c[1]}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i} className="border-t">{cols.map(c=><td key={c[0]}>{typeof r[c[0]]==='string'&&/T\d\d:/.test(r[c[0]])?when(r[c[0]]):fmt(r[c[0]])}</td>)}</tr>)}</tbody></table></div>
 return <div className="space-y-4"><Err t={dpr.error||fac.error||tg.error}/>
  <div className="panel p-3 space-y-2"><div className="flex flex-wrap items-end gap-2"><b>Daily Production &amp; Break Down report</b><input type="date" className="ctl" aria-label="DPR date" value={day} onChange={e=>setDay(e.target.value)}/><button className="btn-secondary" type="button" onClick={()=>csv(`DPR-${day}.csv`,[...(dpr.data?.newBatches??[]),...(dpr.data?.inProcess??[]),...(dpr.data?.completed??[])])}>Export CSV</button><Batch135Excel name={`DPR-${day}`} groups={dpr.data&&{'New batches':dpr.data.newBatches??[],'In process':dpr.data.inProcess??[],Completed:dpr.data.completed??[],Breakdowns:dpr.data.breakdowns??[]}}/></div>
   <h4 className="font-medium">New batches</h4><T rows={dpr.data?.newBatches} cols={[['workOrder','Work order'],['product','Product'],['batchSize','Batch size'],['startedAt','Started'],['status','Status']]}/>
   <h4 className="font-medium">Process in progress</h4><T rows={dpr.data?.inProcess} cols={[['workOrder','Work order'],['product','Product'],['batchSize','Batch size'],['currentStage','Current stage']]}/>
   <h4 className="font-medium">Completed</h4><T rows={dpr.data?.completed} cols={[['workOrder','Work order'],['product','Product'],['plannedQty','Planned'],['receivedKg','Received kg'],['completedAt','Completed']]}/>
   <h4 className="font-medium">Breakdowns</h4><T rows={dpr.data?.breakdowns} cols={[['jobCard','Job card'],['equipment','Equipment'],['startedAt','From'],['minutes','Minutes'],['reason','Reason']]}/><small>{dpr.data?.note}</small></div>
  <div className="panel p-3 space-y-2"><div className="flex flex-wrap items-end gap-2"><b>Factory report</b><input type="date" className="ctl" aria-label="From" value={from} onChange={e=>setFrom(e.target.value)}/><input type="date" className="ctl" aria-label="To" value={to} onChange={e=>setTo(e.target.value)}/><button className="btn-secondary" type="button" onClick={()=>csv(`factory-${from}-${to}.csv`,fac.data?.materialMovement??[])}>Export CSV</button><Batch135Excel name={`Factory-${from}-${to}`} groups={fac.data&&{'Material movement':fac.data.materialMovement??[],Production:fac.data.production??[],Downtime:fac.data.downtime??[]}}/></div>
   <h4 className="font-medium">Material movement</h4><T rows={fac.data?.materialMovement} cols={[['itemCode','Item'],['itemName','Name'],['transferred','Transferred'],['issued','Issued'],['consumed','Consumed'],['returned','Returned']]}/>
   <h4 className="font-medium">Production</h4><T rows={fac.data?.production} cols={[['itemCode','Item'],['producedKg','Produced kg'],['lossKg','Loss kg'],['receipts','Receipts']]}/>
   <h4 className="font-medium">Downtime</h4><T rows={fac.data?.downtime} cols={[['equipment','Equipment'],['minutes','Minutes']]}/><small>{fac.data?.note}</small></div>
  <div className="panel p-3 space-y-2"><div className="flex flex-wrap items-end gap-2"><b>Target vs actual</b><input type="month" className="ctl" aria-label="Month" value={ym} onChange={e=>setYm(e.target.value)}/><button className="btn-secondary" type="button" onClick={()=>csv(`target-${ym}.csv`,tg.data?.items??[])}>Export CSV</button><Batch135Excel name={`Target-${ym}`} groups={tg.data&&{'Target vs actual':tg.data.items??[],Unplanned:tg.data.unplanned??[]}}/></div>
   <T rows={(tg.data?.items as Any[]|undefined)?.map((i:Any)=>({...i,...Object.fromEntries((i.weeks as Any[]).flatMap((w:Any)=>[[`w${w.week}t`,w.target],[`w${w.week}a`,w.actual]]))}))} cols={[['itemCode','Item'],['itemName','Name'],['plannedQty','Target'],['actualQty','Actual'],['w1t','W1 target (1–7)'],['w1a','W1 actual'],['w2t','W2 target (8–15)'],['w2a','W2 actual'],['w3t','W3 target (16–23)'],['w3a','W3 actual'],['w4t','W4 target (24–end)'],['w4a','W4 actual'],['variance','Variance'],['achievementPct','Achieved %']]}/>
   {(tg.data?.unplanned?.length??0)>0&&<><h4 className="font-medium">Produced without a plan line</h4><T rows={tg.data?.unplanned} cols={[['itemCode','Item'],['actualQty','Actual']]}/></>}<small>{tg.data?.note}</small></div></div>
}
