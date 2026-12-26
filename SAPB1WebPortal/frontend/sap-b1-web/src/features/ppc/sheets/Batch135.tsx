import Batch135Trace from './Batch135Trace'
import Batch135NewOrder from './Batch135NewOrder'
import {Batch135Fields} from './Batch135Forms'
import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {apiClient} from '../../../api/client'
import type {JobCard} from '../execution/api'

type Row={id:number;card:number;kind:string;actor:string;atTime:string;detail:string;evidence?:string}
type Data={lot:string;qty:number;rate:number;category:string;reference:string;notes:string;values:Record<string,string>}
const fmt=(v:number)=>v.toLocaleString('en-IN',{maximumFractionDigits:3})
const data=(r:Row):Data=>JSON.parse(r.detail)
export default function Batch135({order,card,cards=[]}:{order:number;card?:JobCard;cards?:JobCard[]}){
 const base='/ppc/batch135/'+order
 const [rows,set]=useState<Row[]>([]),[ready,loaded]=useState(false),[error,fail]=useState(''),[busy,lock]=useState(false)
 const [kind,choose]=useState('Interval')
 const [key,renew]=useState(()=>crypto.randomUUID())
 async function load(){try{const r=await apiClient.get<Row[]>(base);if(!Array.isArray(r.data))throw Error();set(r.data);loaded(true);fail('')}catch{loaded(false);fail('Batch log unavailable. Check the updated API and PPC access.')}}
 useEffect(()=>{void load()},[order])
 const dynamic=kind==='Interval'||kind==='QC'
 async function save(form:HTMLFormElement){
  if(!card||busy)return
  lock(true);fail('')
  try{
   const f=new FormData(form),values:Record<string,string>={}
   if(dynamic&&!f.get('templateId')){fail('Choose an active template before recording.');return}
   f.forEach((v,k)=>{if(k.startsWith('reading:')&&String(v).trim())values[k.slice(8)]=String(v).trim()})
   const file=f.get('file')
   if(file instanceof File && file.size){
    if(file.size>6000000){fail('Choose a file up to 6 MB.');return}
    values._file=await new Promise<string>((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(String(reader.result));reader.onerror=no;reader.readAsDataURL(file)})
   }
   await apiClient.post(base,{key,card:card.id,version:rows[rows.length-1]?.id||0,kind,at:new Date(String(f.get('at'))).toISOString(),reference:f.get('ref'),notes:f.get('notes'),lot:f.get('lot'),values,qty:Number(f.get('qty')),rate:Number(f.get('rate')),category:f.get('category')||kind,templateId:dynamic?Number(f.get('templateId')):null})
   renew(crypto.randomUUID());await load()
  }catch(e){const msg=(e as {response?:{data?:unknown}}).response?.data;fail(typeof msg==='string'?msg:'Could not confirm save. Refresh the log before retrying.')}finally{lock(false)}
 }
 async function download(r:Row){try{const b=await apiClient.get(base+'/'+r.id+'/file',{responseType:'blob'});const a=document.createElement('a');a.href=URL.createObjectURL(b.data);a.download='QC-'+r.id+'.'+r.evidence;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}catch{fail('Cannot download evidence.')}}
 return <section className="space-y-4 text-sm">
 <div className="rounded-xl bg-slate-900 p-5 text-white"><small>HISTORICAL DEMO · REVIEW ONLY</small><h2 className="text-xl font-semibold">Strawberry aldehyde · Batch 135</h2>
 <p>{card?card.operationName+' / '+card.workstationName:'BOM TEST-AITS-135 · Reference output 2,900 kg · Route unconfirmed'}</p></div>
 {!card&&<Batch135NewOrder/>}
 {card?<Link className="text-blue-600" to={'/ppc/work-orders/'+order+'?tab=Batch+135'}>← All job cards and batch record</Link>:<div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{[...cards].sort((a,b)=>a.sequence-b.sequence).map(c=><Link className="panel p-3" key={c.id} to={'/ppc/job-cards/'+c.id+'?tab=Batch+135'}><b>{c.workstationName} · {c.operationName}</b><p>{c.number} · {rows.filter(r=>r.card===c.id).length} entries</p></Link>)}</div>}
 {error&&<p role="alert" className="text-red-600">{error}</p>}
 <button type="button" className="btn-secondary" onClick={()=>void load()}>Refresh log</button>
 {!card&&<Batch135Trace key={order} order={order}/>}
 <p className="panel p-3">Record transfers in <Link className="text-blue-700 underline" to={'/ppc/work-orders/'+order+'?tab=Batch+135'}>Work order → Plant records</Link> under the shared tank section. Use Release &amp; cost for consolidated costing.</p>
 {card&&ready&&<form key={key} className="panel p-4 space-y-3" onSubmit={e=>{e.preventDefault();void save(e.currentTarget)}}>
 <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
 <label>Record<select className="ctl w-full" value={kind} onChange={e=>choose(e.target.value)}>{['Interval','QC','Cost','Released kg'].map(k=><option key={k}>{k}</option>)}</select></label>
 <label>Event time · local<input required name="at" type="datetime-local" className="ctl w-full"/></label>
 <label>Batch / campaign<input className="ctl w-full" name="lot" required placeholder="135 or 134 + 135"/></label>
 <label>Source sheet / page or ticket<input className="ctl w-full" required name="ref"/></label>
 {dynamic&&<Batch135Fields key={order+":"+card.id+":"+kind} order={order} card={card.id} qc={kind==='QC'}/>}
 {kind==='Cost'&&<><label>Allocated cost<select className="ctl w-full" name="category">{['Materials','Labour','Equipment','Utilities','Overhead','Credit'].map(k=><option key={k}>{k}</option>)}</select></label><label>Rate ₹ per unit<input name="rate" className="ctl w-full" type="number" step="any" min="0" required/></label></>}
 {(kind==='Released kg'||kind==='Cost')&&<label>{kind==='Cost'?'Actual units or hours':'Verified mass kg'}<input type="number" min="0.000001" step="any" className="ctl w-full" name="qty" required/></label>}

 {kind==='QC'&&<label>QC evidence<input className="w-full" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png"/></label>}
 <label>Remarks<input className="ctl w-full" name="notes"/></label>
 </fieldset><button className="btn-primary" disabled={busy}>{busy?'Recording…':'Record '+kind.toLowerCase()}</button></form>}
 <h3>Batch history · {rows.length} entries</h3>
 {[...rows].reverse().map(r=>{const a=data(r);return <article key={r.id} className="panel p-3 break-words"><b>{r.kind} · {a.lot} · {a.category} · JC #{r.card}</b> · {new Date(r.atTime).toLocaleString()} · {r.actor}
 <p>{a.reference} · {a.notes} {a.qty>0&&(r.kind==='Cost'?a.qty+' × ₹'+a.rate:fmt(a.qty)+' kg')}</p>
 {Object.entries(a.values).map(([k,v])=><span key={k} className="mr-4">{k} <b>{v}</b> </span>)}
 {(r.kind==='Receipt'||r.kind==='Withdrawal')&&<small>Historical order log only · verify against the shared ledger</small>}
 {r.evidence&&<button type="button" className="btn-secondary" onClick={()=>void download(r)}>Download QC evidence</button>}</article>})}
 </section>
}


