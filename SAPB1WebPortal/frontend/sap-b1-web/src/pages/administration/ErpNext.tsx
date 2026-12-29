import CompanySetup from './CompanySetup'
import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {Database,ShieldCheck,PlugZap,ArrowRight,RefreshCw} from 'lucide-react'
import {isAxiosError} from 'axios'
import {apiClient} from '../../api/client'
import ErpModulesPanel from './ErpModulesPanel'
import './erp.css'

const base='/admin/erp'
const kinds=['Customer','Supplier','Item','Warehouse','Quotation','Sales Order','Delivery Note','Sales Invoice','Purchase Order','Purchase Receipt','Purchase Invoice']
const empty={origin:'',loginName:'',externalCompany:'',apiKey:'',secret:'',enabled:false}
const failure=(e:unknown)=>isAxiosError(e)?e.response?.data?.message||'Unable to reach the portal API. Check your connection and access.':'Request failed. Please retry.'
type Result={rows:Record<string,unknown>[],more:boolean}

export function DataPreview({source}:{source:'sap'|'erpnext'}){
 const [kind,pick]=useState(kinds[0]),[result,set]=useState<Result>(),[page,go]=useState(0),[busy,wait]=useState(false),[error,warn]=useState('')
 async function fetchPage(next:number){
  wait(true);warn('')
  try{const r=await apiClient.get(base+'/records',{params:{source,kind,page:next}});set(r.data.data);go(next)}
  catch(e){warn(failure(e));set(undefined)}
  finally{wait(false)}
 }
 const headers=Object.keys(result?.rows[0]||{})
 return <section className="erp-panel">
  <div className="erp-strip"><div><h2><Database size={18}/> {source==='sap'?'SAP Business One':'AITS Portal'} data</h2><p>Read-only · 25 records per page · {source==='sap'?'Current portal company':'Saved connection'}</p></div>
  <select className="input-field" aria-label="Document type" disabled={busy} value={kind} onChange={e=>{pick(e.target.value);set(undefined);warn('');go(0)}}>{kinds.map(k=><option key={k}>{k}</option>)}</select>
  <button className="btn-primary" disabled={busy} onClick={()=>fetchPage(0)}><RefreshCw size={16}/>{busy?'Fetching…':'Fetch data'}</button></div>
  {error&&<p role="alert">{error}</p>}
  {result&&(result.rows.length?<><div className="erp-scroll"><table><thead><tr>{headers.map(h=><th key={h}>{h.replace(/_/g,' ')}</th>)}</tr></thead>
  <tbody>{result.rows.map((r,i)=><tr key={i}>{headers.map(h=><td key={h}>{String(r[h]??'—')}</td>)}</tr>)}</tbody></table></div>
  <div className="erp-strip"><span>Page {page+1} · {result.rows.length} records</span><button className="btn-secondary" disabled={busy||page===0} onClick={()=>fetchPage(page-1)}>Previous</button><button className="btn-secondary" disabled={busy||!result.more} onClick={()=>fetchPage(page+1)}>Next</button></div></>:<p>No accessible records found.</p>)}
 </section>
}
export default function ErpNext(){
 const [tab,setTab]=useState<'connection'|'companies'>('connection')
 const [form,set]=useState(empty),[saved,mark]=useState(false),[enabled,activate]=useState(false),[company,scope]=useState(''),[busy,wait]=useState('load'),[error,warn]=useState(''),[notice,say]=useState(''),[revision,bump]=useState(0)
 async function load(){
  wait('load');warn('')
  try{const {data:s}=(await apiClient.get(base)).data;scope(s.company);mark(s.configured);activate(s.enabled);set({...empty,origin:s.origin||'',loginName:s.loginName||'',externalCompany:s.externalCompany||'',enabled:s.enabled})}
  catch(e){warn(failure(e))}finally{wait('')}
 }
 useEffect(()=>{void load()},[])
 async function action(what:'test'|'save'|'disable'){
  if(busy)return
  wait(what);warn('');say('')
  try{const r=await apiClient.post(base+'/'+what,what==='disable'?{}:form)
   if(what==='test'){say('Connection verified for '+r.data.data.user+'. Save to apply these settings.');return}
   activate(false);bump(v=>v+1);set({...empty});await load()
   say(what==='disable'?'Integration disabled. Credentials retained.':form.enabled?'Verified and enabled. Choose a document type below.':'Verified and saved. Integration remains off.')
  }catch(e){warn(failure(e))}finally{wait('')}
 }
 return <div className="erp-page">
 <header><div><small>ADMINISTRATION　 /　 INTEGRATIONS</small><h1>Connection configuration</h1><p>{company||'Portal'} · Frappe REST API · Read-only previews and confirmed CRM saves</p></div>
 <Link to="/administration/server-configuration">SAP Business One <ArrowRight size={16}/></Link></header>
 <nav className="erp-strip" aria-label="AITS Portal settings"><button type="button" className={tab==="connection"?"btn-primary":"btn-secondary"} aria-pressed={tab==="connection"} onClick={()=>setTab("connection")}>Connection & permissions</button><button type="button" className={tab==="companies"?"btn-primary":"btn-secondary"} aria-pressed={tab==="companies"} onClick={()=>setTab("companies")}>Companies</button></nav>
 {tab==="companies"?<CompanySetup/>:<>
 <section className="erp-panel"><div className="erp-strip"><h2><PlugZap size={20}/> Site connection</h2><span className="erp-state" data-on={enabled}>{enabled?'Enabled':saved?'Disabled':'Not configured'}</span>
 {enabled&&<button disabled={!!busy} className="btn-secondary" onClick={()=>action('disable')}>Disable now</button>}</div>
 {company?<form autoComplete="off" onSubmit={e=>{e.preventDefault();void action('save')}}><fieldset disabled={!!busy}>
 <div className="erp-grid">{([['origin','Site URL','https://erp.example.com'],['loginName','Connection user','user@example.com'],['apiKey','API key','API key'],['secret','API secret','API secret'],['externalCompany','Connected company (optional)','Exact company name']] as const).map(([id,label,hint])=>{
 const credential=id==='apiKey'||id==='secret'
 return <label key={id}>{label}<input className="input-field" type={credential?'password':id==='origin'?'url':'text'} autoComplete={credential?'new-password':'off'} required={id!=='externalCompany'&&(!credential||!saved)} placeholder={credential&&saved?'Leave both blank to reuse':hint} value={form[id]} onChange={e=>{set({...form,[id]:e.target.value});say('');warn('')}}/></label>
 })}<label className="erp-toggle"><input type="checkbox" checked={form.enabled} onChange={e=>set({...form,enabled:e.target.checked})}/> Enable connection on save</label></div>
 <p>Company filters apply to transactions and warehouses. Without a filter, the API user’s permissions determine which companies are visible. For CRM sync, grant the API user only the required document permissions.</p>
 <div className="erp-strip"><p><ShieldCheck size={16}/> Credentials stay encrypted on the server.</p><button type="button" className="btn-secondary" onClick={()=>action('test')}>{busy==='test'?'Testing…':'Test connection'}</button><button className="btn-primary">{busy==='save'?'Verifying…':form.enabled?'Save & enable':'Save configuration'}</button></div>
 </fieldset></form>:busy?<p>Loading configuration…</p>:<button onClick={load}>Retry</button>}
 {error?<p role="alert">{error}</p>:notice&&<p role="status">{notice}</p>}</section>
 {saved&&<ErpModulesPanel reload={revision}/>}
 {enabled&&<DataPreview key={revision} source="erpnext"/>}</>}
 </div>
}

