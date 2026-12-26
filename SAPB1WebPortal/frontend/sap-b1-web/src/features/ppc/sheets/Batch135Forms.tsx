import {useEffect,useState} from 'react'
import {apiClient} from '../../../api/client'

type Field={key:string;label:string;unit?:string;type:'text'|'number'|'time'|'check';required:boolean}
type Template={id:number;code:string;title:string;version:number;kind:string;fields:string;intervalMinutes?:number;formRef?:string}

export function Batch135Fields({order,card,qc}:{order:number;card:number;qc:boolean}){
 const [templates,set]=useState<Template[]>()
 const [failed,fail]=useState(false)
 const [suggested,suggest]=useState<string>()
 const [selected,select]=useState(0)
 const [attempt,retry]=useState(0)
 useEffect(()=>{
  let live=true
  Promise.all([
   apiClient.get<Template[]>('/ppc/b135/templates?status=Active'),
   qc?Promise.resolve(null):apiClient.get<{cards:{card:number;sheetCode?:string}[]}>('/ppc/b135/intervals/'+order)
  ]).then(([{data},mapping])=>{
   if(!live)return
   if(!Array.isArray(data))throw Error()
   const items=data.filter(t=>qc?t.kind==='QC':['Interval','Sheet','Checklist'].includes(t.kind))
   if(!items.length||items.some(t=>!Array.isArray(JSON.parse(t.fields))))throw Error()
   suggest(mapping?.data.cards.find(c=>c.card===card)?.sheetCode)
   set(items)
  }).catch(()=>{if(live)fail(true)})
  return ()=>{live=false}
 },[qc,attempt,order,card])
 if(!templates)return <div className="col-span-full">
  <input aria-label="Waiting for template" required className="sr-only" value="" onChange={()=>{}}/>
  {failed?<button type="button" className="btn-secondary" onClick={()=>{fail(false);retry(attempt+1)}}>Active templates unavailable · Retry</button>:'Loading active templates…'}
 </div>
 const matched=templates.find(x=>x.code===suggested)
 const t=templates.find(x=>x.id===selected)??matched??(qc?templates[0]:undefined)
 if(!t)return <label className="col-span-full">Active logsheet
 <select required className="ctl w-full" value="" onChange={e=>select(Number(e.target.value))}><option value="">Choose a logsheet</option>{templates.map(x=><option key={x.id} value={x.id}>{x.title} · v{x.version}</option>)}</select>
 <small>{suggested?'Mapped logsheet '+suggested+' is inactive.':'No default logsheet configured for this BOM operation.'}</small></label>
 const fields=JSON.parse(t.fields) as Field[]
 return <>
 <label className="col-span-full">Active logsheet
 <select className="ctl w-full" value={t.id} onChange={e=>select(Number(e.target.value))}>{templates.map(x=><option value={x.id} key={x.id}>{x.title} · v{x.version}</option>)}</select>
 <small>{t.formRef} · {t.code} {t.intervalMinutes?'· Every '+t.intervalMinutes+' min':''}</small></label>
 <input type="hidden" name="templateId" value={t.id}/>
 {fields.map(f=><label className="min-w-0" key={t.id+':'+f.key}>{f.label}{f.unit?' ('+f.unit+')':''}{f.required?' *':''}
 {f.type==='check'?<select required={f.required} name={'reading:'+f.key} className="ctl w-full" defaultValue=""><option value="">Choose</option><option>Yes</option><option>No</option></select>:
 <input required={f.required} name={'reading:'+f.key} type={f.type} step={f.type==='number'?'any':undefined} className="ctl w-full"/>}</label>)}
 </>
}
