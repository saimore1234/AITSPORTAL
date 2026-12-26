import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {apiClient} from '../../../api/client'
import {Batch135Excel} from './Batch135Excel'

type Path={tank:string;receipt:number;withdrawal:number;lot:string;destination?:string;sourceOrder?:number;receivingOrder?:number;kg:number;at:string;receiptRef?:string;withdrawalRef?:string}
type Result={
 paths:Path[];issues:string[]
 pending:{tank:string;lot:string;receipt:number;kg:number}[]
 links:{id:number;sourceOrder:number;receivingOrder:number;stage:string;category:string;kg:number}[]
 genealogy:{id:number;inputItem:string;inputBatch:string;outputItem:string;outputBatch:string;quantity:number;uom:string;card?:number;receipt?:number}[]
 qc:{id:number;sample:string;stage:string;status:string;revision?:string}[]
 consumption:{id:number;item:string;label:string;lot?:string;qty:number;unit?:string;card?:number;warehouse?:string}[]
 time:{equipment:string;machineCost:number|null;overheadCost:number|null;labourCost:number|null;card:number;operation:string;workSeconds:number|null;downSeconds:number|null;entries:number;running:number}[]
}
function Order({id}:{id?:number}){
 return id?<Link className="font-semibold text-blue-700 underline" to={'/ppc/work-orders/'+id}>WO-{String(id).padStart(6,'0')}</Link>:<span>Order unknown</span>
}
const kg=(n:number)=>n.toLocaleString('en-IN',{maximumFractionDigits:3})+' kg'
const amount=(n:number|null)=>n==null?'Pending':'₹'+n.toLocaleString('en-IN',{minimumFractionDigits:2})
const hours=(n:number)=> (n/3600).toFixed(2)+' h'
export default function Batch135Trace({order}:{order:number}){
 const [data,set]=useState<Result>(),[retry,reload]=useState(0),[error,fail]=useState(false)
 const [q,search]=useState('')
 useEffect(()=>{
  let live=true
  fail(false);set(undefined)
  apiClient.get<Result>('/ppc/b135/trace/'+order).then(r=>{if(live)set(r.data)}).catch(()=>{if(live)fail(true)})
  return ()=>{live=false}
 },[order,retry])
 if(error)return <button type="button" className="btn-secondary" onClick={()=>reload(x=>x+1)}>Trace unavailable · Retry</button>
 if(!data)return <p>Loading order trace…</p>
 const closed=data.time.some(t=>t.entries>t.running)
 const duration=(field:'workSeconds'|'downSeconds')=>closed?hours(data.time.reduce((s,t)=>s+(t[field]??0),0)):'No closed logs'
 const matches=(row:object)=>Object.values(row).join(' ').toLowerCase().includes(q.trim().toLowerCase())
 return <section className="panel min-w-0 space-y-3 p-4 break-words">
 <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto text-lg font-semibold">Batch trace · WO-{String(order).padStart(6,'0')}</h3>
 <button type="button" className="btn-secondary" onClick={()=>reload(x=>x+1)}>Refresh trace</button>
 <Batch135Excel name={'Trace-WO-'+order} groups={{'Estimated transfers':data.paths,'Remaining by receipt':data.pending,Recycling:data.links,'Consumed lots':data.consumption,'Lot genealogy':data.genealogy,'QC samples':data.qc,'Card time in seconds':data.time,'Ledger alerts':data.issues.map(issue=>({issue}))}}/></div>
 <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{[['Work time',duration('workSeconds')],['Downtime',duration('downSeconds')],['Open time logs',data.time.reduce((s,t)=>s+t.running,0)],['QC samples',data.qc.length]].map(([k,v])=><div key={k} className="rounded-xl bg-slate-50 p-3 text-slate-800"><small>{k}</small><div className="font-semibold">{v}</div></div>)}</div>
 <details><summary className="cursor-pointer font-semibold">Time and overhead by Job Card</summary>
 <p>Hours are summed across cards. Overlapping work can exceed elapsed time. Amounts use closed work logs and configured rates. Pending means a log or rate is missing. These are breakdowns, not additional charges.</p>
 {data.time.map(t=><p key={t.card} className="border-b py-2"><Link className="text-blue-700" to={'/ppc/job-cards/'+t.card+'?tab=Batch+135'}>{t.operation} · #{t.card}</Link> · {t.entries>t.running?hours(t.workSeconds??0)+' work / '+hours(t.downSeconds??0)+' down':'No closed logs'} {t.running>0&&' · In progress'}<br/><small>{t.equipment} · Machine {amount(t.machineCost)} · Labour {amount(t.labourCost)} · Overhead {amount(t.overheadCost)}</small></p>)}</details>
 <details><summary className="cursor-pointer font-semibold">Raw material usage ({data.consumption.length})</summary>
 {!data.consumption.length&&<p>No posted consumption. Planned BOM quantities are excluded.</p>}
 {data.consumption.map(m=><p className="border-b py-2" key={m.id}>{m.item} · {m.label} · {m.lot||'Lot missing'} · {m.qty} {m.unit} · {m.warehouse} {m.card&&' · JC #'+m.card}</p>)}</details>
 <details open><summary className="cursor-pointer font-semibold">Sources, destinations and recycled lots</summary>
 <p className="my-2 text-slate-600">Shared tank withdrawals use estimated proportional mixing. A combined lot stays together. Open another work order to continue tracing. Only recorded links appear.</p>
 {data.issues.map((m,i)=><p role="alert" key={i}>{m} · Tank trace withheld until reconciled.</p>)}
 <input type="search" className="ctl w-full" placeholder="Filter by tank, lot, ticket or destination" aria-label="Filter links" value={q} onChange={e=>search(e.target.value)}/>
 {![...data.paths,...data.pending,...data.links,...data.genealogy].some(matches)&&<p className="py-3">{q?'No matching links.':'No confirmed transfers or genealogy links for this order. Unverified scans are excluded.'}</p>}
 {data.paths.filter(matches).map(p=><article key={p.receipt+'-'+p.withdrawal} className="my-2 rounded-lg border p-3">
 <Order id={p.sourceOrder}/> · {p.lot} → <b>{p.tank}</b> → {p.destination} · <Order id={p.receivingOrder}/>
 <p>Estimated {kg(p.kg)} · {new Date(p.at).toLocaleString()}</p><small>Receipt #{p.receipt} {p.receiptRef} → Withdrawal #{p.withdrawal} {p.withdrawalRef}</small></article>)}
 {data.pending.filter(matches).map(p=><p className="py-2" key={p.receipt}>{p.tank} · Lot {p.lot} · Receipt #{p.receipt} · Estimated remaining {kg(p.kg)}</p>)}
 {data.links.filter(matches).map(l=><p className="py-2" key={l.id}>Recycled · <Order id={l.sourceOrder}/> → <Order id={l.receivingOrder}/> · {l.stage} · {l.category} · {kg(l.kg)}</p>)}
 {data.genealogy.filter(matches).map(g=><p className="py-2" key={g.id}>{g.inputItem} · {g.inputBatch} → {g.outputItem} · {g.outputBatch} · {g.quantity} {g.uom}{g.receipt?' · Receipt #'+g.receipt:''}</p>)}
 </details>
 <details><summary className="cursor-pointer font-semibold">QC status by sample ({data.qc.length})</summary>{data.qc.map(s=><p key={s.id} className="border-b py-2">{s.sample} · {s.stage} · {s.status} · {s.revision||'No specification revision'}</p>)}</details>
 </section>
}
