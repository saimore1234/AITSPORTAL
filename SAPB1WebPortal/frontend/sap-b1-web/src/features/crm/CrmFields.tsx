import {useState,useEffect} from 'react'
import {Paperclip,UserPlus,Tag,Link2} from 'lucide-react'
import {apiClient} from '../../api/client'
import {useToast} from '../../context/ToastContext'
import type {Row,Fields,Data} from './catalog'
import FieldInput from '../erpdoc/FieldInput'
import type {MetaField} from '../../api/erp'
import {bindings,portalValue,portalReference,sectionFor} from './crmFormLayout'
import './crm-fields.css'
type F={key:string,label:string,type:string,options:string,default:string,required:boolean,section:string,table:string}
type Schema={fields?:F[],type?:string,destination?:string,externalCompany?:string,files:{id:number,filename:string}[],state?:{state:string,info:string,remoteName:string,syncedRevision:number},error?:string}
type Values=Record<string,string|Fields[]>
function parse(s:string){try{return JSON.parse(s||'{}') as Values}catch{return {}}}
const keymap:Record<string,string>={lead:'first_name',customer:'customer_name',contact:'first_name',prospect:'company_name',campaign:'campaign_name',group:'customer_group_name',territory:'territory_name',stage:'stage_name',source:'source_name',owner:'sales_person_name',newsletter:'subject',emailGroup:'title',appointment:'customer_name',warranty:'subject',opportunity:'title'}
function mapped(kind:string,v:Fields,data:Data){
 const ref=(key:string)=>{const r=data.rows.find(x=>x.id===Number(v[key]));return r?.erpName||r?.fields.name||''}
 const party=v.customer?'Customer':v.prospect?'Prospect':v.lead?'Lead':''
 return {[keymap[kind]||'subject']:v.name,company_name:v.organization||(kind==='prospect'?v.name:''),email_id:v.email,mobile_no:v.phone,phone:v.phone,source:ref('source'),campaign:ref('campaign'),campaign_name:ref('campaign'),territory:ref('territory'),customer_group:ref('group'),sales_stage:ref('stage'),customer:ref('customer'),opportunity_from:party,party_name:ref('customer')||ref('prospect')||ref('lead'),opportunity_amount:v.value,probability:v.probability,expected_closing:v.closeDate,start_date:v.start,end_date:v.end,contract_terms:v.terms,scheduled_time:v.startTime,customer_email:v.email,complaint:v.notes,complaint_date:v.date,serial_no:v.serial,designation:v.designation,content:v.body,disabled:v.status==='Inactive'?'1':'0'}
}
function control(f:F,value:string,onChange:(v:string)=>void){
 const opts=f.options.split('\n').filter(Boolean)
 const common={value,onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>)=>onChange(e.target.value)}
 const type=({Date:'date',Datetime:'datetime-local',Time:'time',Int:'number',Float:'number',Percent:'number',Currency:'number',Phone:'tel'} as Record<string,string>)[f.type]||'text'
 return <label key={f.key}><span>{f.label}{f.required?' *':''}</span>
 {f.type==='Check'?<input type="checkbox" checked={value==='1'} onChange={e=>onChange(e.target.checked?'1':'0')}/>:f.type==='Select'?<select {...common}><option value="">Choose…</option>{opts.map(o=><option key={o}>{o}</option>)}</select>:f.type.includes('Text')||f.type==='HTML Editor'?<textarea {...common}/>:<input {...common} type={type} step={type==='number'?'any':undefined} placeholder={f.type==='Link'?f.options+' · exact AITS Portal ID':''}/>}</label>
}
export function useCrmFields(kind:string,row:Row|undefined,values:Fields,data:Data,change:(k:string,v:string)=>void,practice:boolean,locked:boolean){
 const [schema,setSchema]=useState<Schema>(),[send,setSend]=useState(false),[page,tab]=useState('Portal'),[file,attach]=useState<File>(),[extra,setExtra]=useState<Values>(()=>parse(values.erpFields))
 const toast=useToast()
 useEffect(()=>{
  if(practice)return
  const ctrl=new AbortController()
  apiClient.get('/crm/schema/'+kind,{params:{id:row?.id||0},signal:ctrl.signal}).then(r=>{setSchema(r.data);setSend(!!r.data.type&&(!row||!!r.data.state)&&!['Uncertain','Sending'].includes(r.data.state?.state))}).catch(()=>{if(!ctrl.signal.aborted)setSchema({files:[],error:'CRM details unavailable. Save locally or reopen to retry.'})})
  return ()=>ctrl.abort()
 },[kind,row?.id,practice])
 const fields=schema?.fields||[],top=fields.filter(f=>!f.table)
 const base:Values={},auto=mapped(kind,values,data)
 for(const f of top){
  let value=auto[f.key]||''
  if(f.key==='company'&&f.options==='Company')value=schema?.externalCompany||''
  if(!value&&(f.default==='Today'||f.key==='transaction_date'))value=new Date().toLocaleDateString('sv-SE')
  if(!value&&f.default&&!f.default.startsWith(':')&&f.default!=='Now'&&f.default!=='__user'&&['Select','Check','Int','Percent','Float'].includes(f.type))value=f.default
  if(!value&&f.key==='naming_series')value=f.options.split('\n').find(Boolean)||''
  if(value)base[f.key]=value
 }
 const bound=bindings(kind,top,data)
 for(const [portalKey,erpKey] of Object.entries(bound))base[erpKey]=portalValue(portalKey,values,data)
 const all={...base,...extra}
 const ownerKey=data.forms[kind].fields.split(' ').includes('owner')?'owner':'assignee'
 const upload=async(id:number)=>{
  if(!file)return
  const form=new FormData();form.append('file',file)
  try{await apiClient.post('/crm/'+id+'/file',form,{headers:{'Content-Type':'multipart/form-data'}})}
  catch{toast.show({variant:'error',title:'Record saved. Attachment failed. Reopen the record to retry.'})}
 }
 async function download(id:number,name:string){
  try{const res=await apiClient.get('/crm/file/'+id,{responseType:'blob'});const a=document.createElement('a');a.href=URL.createObjectURL(res.data);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
  catch{toast.show({variant:'error',title:'Cannot download this file.'})}
 }
 const aside=<aside className="crm-rail">
  <strong>Portal record</strong>
  <label><span><UserPlus size={16}/>Assigned to</span><select disabled={locked} value={values[ownerKey]||''} onChange={e=>change(ownerKey,e.target.value)}><option value="">Unassigned</option>{data.rows.filter(r=>r.kind==='owner').map(r=><option value={r.id} key={r.id}>{r.fields.name}</option>)}</select></label>
  <label><span><Paperclip size={16}/>Attachments</span>{!locked&&<input type="file" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.csv" onChange={e=>{const item=e.target.files?.[0];if(item&&item.size>5242880){e.target.value='';attach(undefined);toast.show({variant:'error',title:'Choose a file up to 5 MB'})}else attach(item)}}/>}</label>
  {schema?.files.map(f=><button key={f.id} type="button" onClick={()=>download(f.id,f.filename)}>{f.filename}</button>)}
  <label><span><Tag size={16}/>Tags</span><input disabled={locked} value={values.tags||''} placeholder="Separate with commas" onChange={e=>change('tags',e.target.value)}/></label>
  {row&&<button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(location.origin+'/crm/'+kind+'?record='+row.id);toast.show({variant:'success',title:'Record link copied'})}catch{toast.show({variant:'error',title:'Clipboard unavailable'})}}}><Link2 size={16}/> Copy link</button>}
  {schema?.state&&<p>{schema.state.state} · {schema.state.info}{schema.state.syncedRevision&&row?.revision!==schema.state.syncedRevision?' · Local changes':''}</p>}
 </aside>
 const unifiedReady=!!schema&&!practice
 const compoundName=['lead','contact'].includes(kind)&&bound.name==='first_name'
 function unifiedChange(f:F,value:unknown){
  const v=String(value??'')
  if(compoundName&&['first_name','middle_name','last_name'].includes(f.key)){
   const parts={...all,[f.key]:v}
   setExtra({...extra,first_name:String(parts.first_name??''),middle_name:String(parts.middle_name??''),last_name:String(parts.last_name??'')})
   change('name',['first_name','middle_name','last_name'].map(k=>String(parts[k]??'').trim()).filter(Boolean).join(' ').slice(0,180))
   return
  }
  setExtra({...extra,[f.key]:v})
  const portalKey=Object.keys(bound).find(k=>bound[k]===f.key)
  if(portalKey)change(portalKey,portalReference(portalKey,v,data))
 }
 function changePortal(key:string,value:string){
  if(bound[key]){
   const next={...extra}; delete next[bound[key]]; setExtra(next)
  } else if(['lead','prospect','customer'].includes(key)){
   const next={...extra}; delete next.party_name; delete next.opportunity_from; setExtra(next)
  }
  change(key,value)
 }
 const unifiedTop=top.filter(f=>f.type!=='Table'&&f.type!=='Table MultiSelect')
 const sectionsUnified=[...new Set(unifiedTop.map(f=>sectionFor(f,kind)))]
 const unifiedFields=unifiedReady&&<div className="crm-lead-fields">
  {sectionsUnified.map(section=><details key={section} open><summary>{section}</summary><fieldset disabled={locked}>
   {unifiedTop.filter(f=>sectionFor(f,kind)===section).map(f=>{
    const field:MetaField={...f,required:f.required||(compoundName&&f.key==='first_name'),readOnly:false,hidden:false,dependsOn:'',custom:false}
    return <FieldInput key={f.key} f={field} parentType={schema?.type} value={all[f.key]} readOnly={locked} onChange={v=>unifiedChange(f,v)}/>
   })}
  </fieldset></details>)}
  {fields.filter(f=>f.table==='').filter(f=>f.type==='Table'||f.type==='Table MultiSelect').map(f=>{
   const rows=Array.isArray(all[f.key])?all[f.key] as Fields[]:[]
   return <details key={f.key} open><summary>{f.label}</summary>
    {rows.map((r,i)=><div className="crm-sub" key={i}>{fields.filter(c=>c.table===f.key).map(c=>control(c,r[c.key]||'',v=>setExtra({...extra,[f.key]:rows.map((x,j)=>j===i?{...x,[c.key]:String(v)}:x)})))}
     <button type="button" disabled={locked} onClick={()=>setExtra({...extra,[f.key]:rows.filter((_,j)=>j!==i)})}>Remove row</button></div>)}
    <button type="button" disabled={locked} onClick={()=>setExtra({...extra,[f.key]:[...rows,{}]})}>Add row</button>
   </details>
  })}
 </div>
 const tabs=unifiedReady?<>{schema?.error&&<p role="alert">{schema.error}</p>}{schema?.type&&<label className="crm-send"><input disabled={locked||['Sending','Uncertain'].includes(schema?.state?.state||'')} type="checkbox" checked={send} onChange={e=>setSend(e.target.checked)}/> {schema?.state?.remoteName?'Update '+schema.state.remoteName:'Create '+schema?.type} in AITS Portal on save · {schema?.destination}</label>}</>:<>{schema?.error&&<p role="alert">{schema.error}</p>}
 {schema?.type&&<><label className="crm-send"><input disabled={locked||['Sending','Uncertain'].includes(schema.state?.state||'')} type="checkbox" checked={send} onChange={e=>setSend(e.target.checked)}/> {schema.state?.remoteName?'Update '+schema.state.remoteName:'Create '+schema.type} in AITS Portal on save · {schema.destination}</label>
 <div className="crm-switch">{['Portal','AITS Portal fields'].map(k=><button key={k} type="button" aria-pressed={page===k} onClick={()=>tab(k)}>{k}</button>)}</div></>}</>
 const sections=[...new Set(top.map(f=>f.section))]
 const panel=<div className="crm-extra" hidden={page==='Portal'}>
 <p>Check required fields (*) and linked document IDs before saving. Explicit changes here override mapped portal values.</p>
 {sections.map(section=><details key={section} open><summary>{section}</summary><fieldset disabled={locked}>{top.filter(f=>f.section===section).map(f=>{
  const update=(v:string|Fields[])=>setExtra({...extra,[f.key]:v})
  if(f.type==='Table'||f.type==='Table MultiSelect'){
   const rows=Array.isArray(all[f.key])?all[f.key] as Fields[]:[]
   return <div key={f.key} className="wide"><strong>{f.label}{f.required?' *':''}</strong>{rows.map((r,i)=><div key={i} className="crm-sub">{fields.filter(c=>c.table===f.key).map(c=>control(c,r[c.key]||'',v=>update(rows.map((x,j)=>i===j?{...x,[c.key]:v}:x))))}<button type="button" onClick={()=>update(rows.filter((_,j)=>i!==j))}>Remove row</button></div>)} <button type="button" onClick={()=>update([...rows,{}])}>+ Add row</button></div>
  }
  if(f.key==='company'&&f.options==='Company'&&schema?.externalCompany)return <label key={f.key}>Company<input disabled value={schema.externalCompany}/></label>
  return control(f,String(all[f.key]??''),update)
 })}</fieldset></details>)}</div>
 const trackingKeys=[...(kind==='crmSettings'||kind==='smsSettings'?[]:['name']),...(data.forms[kind].states?['status!']:[]),...data.forms[kind].fields.split(' ').filter(Boolean)]
  .filter(k=>!bound[k.replace(/!$/,'')])
 function unifiedIssues(){
  if(!unifiedReady)return []
  const issues=trackingKeys.filter(k=>k.endsWith('!')||k==='name').filter(k=>!values[k.replace(/!$/,'')]?.trim()).map(k=>k.replace(/!$/,'')+' is required.')
  if(kind!=='crmSettings'&&kind!=='smsSettings'&&!values.name?.trim())issues.push('Name is required.')
  if(send||compoundName)issues.push(...unifiedTop.filter(f=>(compoundName&&f.key==='first_name'||send&&f.required)&&String(all[f.key]??'').trim()==='').map(f=>f.label+' is required.'))
  return [...new Set(issues)]
 }
 return {aside,tabs,panel,page,tab,send,unifiedReady,unifiedFields,unifiedIssues,trackingKeys,changePortal,loading:!schema&&!practice,destination:send?schema?.destination:null,fields:{...values,erpFields:JSON.stringify(extra)},payload:JSON.stringify(all),upload,notify:(msg:string)=>toast.show({variant:msg.startsWith('AITS Portal ·')?'success':'warning',title:msg})}
}
