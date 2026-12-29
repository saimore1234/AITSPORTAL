import {useCallback,useEffect,useState} from 'react'
import {Activity,History,RefreshCw,Save,ShieldAlert} from 'lucide-react'
import {isAxiosError} from 'axios'
import {apiClient} from '../../api/client'

type Mod={module:string,docTypes:string[],read:boolean,create:boolean,update:boolean,submit:boolean}
type Summary={pending:number,failed:number,unconfirmed:number,conflict:number,synced:number,lastSuccess?:string|null}
type Status={company:string,configured:boolean,enabled:boolean,mode:string,externalCompany?:string,version?:string|null,lastHealthAt?:string|null,lastHealthOk?:boolean|null,autoSyncMinutes:number,modules:Mod[],summary:Summary}
type Row={id:number,module:string,portalKind:string,portalId:string,erpDoctype:string,erpName?:string,state:string,remoteStatus?:string,retryCount:number,error?:string,updated:string}

const MODES=[
 ['PortalOnly','Portal only','Nothing is sent to AITS Portal. Documents stay in the portal.'],
 ['ReadOnly','Read only','Fetch and view linked records. Nothing is written.'],
 ['ReadWrite','Read and write','Module switches below decide what may be created, updated or submitted.'],
 ['Sap','Existing SAP B1 integration','The connection is not used for this company.']
] as const
const LABEL:Record<string,string>={CRM:'CRM',Sales:'Sales',Purchasing:'Purchasing',Inventory:'Inventory',Accounting:'Accounting & Finance',Manufacturing:'Manufacturing',FixedAssets:'Fixed Assets'}
const fail=(e:unknown)=>isAxiosError(e)?e.response?.data?.message||'Unable to reach the portal API.':'Request failed. Please retry.'
const when=(v?:string|null)=>v?new Date(v.endsWith('Z')?v:v+'Z').toLocaleString():'—'

export default function ErpModulesPanel({reload}:{reload?:number}){
 const [st,setSt]=useState<Status>(),[mods,setMods]=useState<Mod[]>([]),[mode,setMode]=useState('PortalOnly'),[auto,setAuto]=useState(0)
 const [rows,setRows]=useState<Row[]>(),[filter,setFilter]=useState(''),[busy,wait]=useState(''),[error,warn]=useState(''),[notice,say]=useState(''),[dirty,setDirty]=useState(false)
 const load=useCallback(async()=>{
  try{
   const s:Status=(await apiClient.get('/erp/status')).data.data
   setSt(s);setMods(s.modules);setMode(s.mode);setAuto(s.autoSyncMinutes);setDirty(false)
   setRows((await apiClient.get('/erp/sync',{params:{state:filter||undefined,size:15}})).data.data.rows)
  }catch(e){warn(fail(e))}
 },[filter])
 useEffect(()=>{void load()},[load,reload])

 const writable=mode==='ReadWrite',usable=mode==='ReadOnly'||mode==='ReadWrite'
 function patch(m:string,key:keyof Mod,value:boolean){
  setDirty(true);say('')
  setMods(list=>list.map(x=>{
   if(x.module!==m)return x
   const n={...x,[key]:value}
   if(!n.create&&!n.update)n.submit=false          // submit only makes sense once something can be sent
   return n
  }))
 }
 async function save(){
  const turningOn=mods.filter(m=>{const o=st?.modules.find(x=>x.module===m.module);return o&&((m.create&&!o.create)||(m.update&&!o.update)||(m.submit&&!o.submit))})
  if(writable&&turningOn.length&&!window.confirm('You are allowing the portal to write to AITS Portal for: '+turningOn.map(m=>LABEL[m.module]).join(', ')+'.\n\nSaving a document will create a DRAFT in the connected Connected company. Submit stays off unless you ticked it. Continue?'))return
  wait('save');warn('');say('')
  try{await apiClient.put('/erp/settings',{mode,autoSyncMinutes:auto,modules:mods.map(m=>({module:m.module,read:m.read,create:m.create,update:m.update,submit:m.submit}))});say('Integration settings saved.');await load()}
  catch(e){warn(fail(e))}finally{wait('')}
 }
 async function health(){
  wait('health');warn('');say('')
  try{const r=(await apiClient.post('/erp/health')).data.data;say(r.message+(r.version?' · '+r.version:''));if(!r.ok)warn(r.message);await load()}
  catch(e){warn(fail(e))}finally{wait('')}
 }
 async function act(id:number,what:'reconcile'|'retry'){
  wait(what+id);warn('');say('')
  try{const r=(await apiClient.post(`/erp/sync/${id}/${what}`)).data.data;say(r.message);await load()}
  catch(e){warn(fail(e))}finally{wait('')}
 }
 if(!st)return <section className="erp-panel">{error?<p role="alert">{error}</p>:<p>Loading integration controls…</p>}</section>
 const s=st.summary
 return <>
 <section className="erp-panel">
  <div className="erp-strip"><h2><Activity size={20}/> Integration mode &amp; health</h2>
   <span className="erp-state" data-on={st.lastHealthOk===true}>{st.lastHealthOk==null?'Not checked':st.lastHealthOk?'Healthy':'Unreachable'}</span>
   <button className="btn-secondary" disabled={!!busy||!st.configured} onClick={health}><RefreshCw size={16}/>{busy==='health'?'Checking…':'Check connection'}</button></div>
  <p>Company <b>{st.company}</b> → Connected company <b>{st.externalCompany||'(any permitted company)'}</b> · Version <b>{st.version||'not detected yet'}</b> · Last checked {when(st.lastHealthAt)}</p>
  <div className="erp-modes" role="radiogroup" aria-label="Integration mode">
   {MODES.map(([v,l,d])=><label key={v} data-on={mode===v}><input type="radio" name="erp-mode" checked={mode===v} onChange={()=>{setMode(v);setDirty(true);say('')}}/><b>{l}</b><small>{d}</small></label>)}
  </div>
  {!st.enabled&&<p role="alert">The AITS Portal connection above is disabled, so nothing is sent or fetched regardless of these settings.</p>}
  <div className="erp-grid"><label>Automatic synchronisation
   <select className="input-field" value={auto} onChange={e=>{setAuto(+e.target.value);setDirty(true)}}>{[[0,'Off (manual refresh only)'],[5,'Every 5 minutes'],[15,'Every 15 minutes'],[30,'Every 30 minutes'],[60,'Every hour']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label></div>
  {auto>0&&<p role="status">Interval saved. The background runner is not active yet, so records refresh when you press Refresh in a list.</p>}
 </section>

 <section className="erp-panel">
  <div className="erp-strip"><h2><ShieldAlert size={20}/> Module permissions</h2><span>Write switches are OFF until you turn them on</span>
   <button className="btn-primary" disabled={!dirty||!!busy||!st.configured} onClick={save}><Save size={16}/>{busy==='save'?'Saving…':'Save settings'}</button></div>
  {!usable&&<p role="status">Mode “{MODES.find(m=>m[0]===mode)?.[1]}” sends nothing to AITS Portal, so these switches have no effect until you choose a read or read/write mode.</p>}
  {mode==='ReadOnly'&&<p role="status">Read-only mode ignores Create, Update and Submit.</p>}
  <div className="erp-scroll"><table className="erp-matrix"><thead><tr><th>Module</th><th>Document types</th><th>Read</th><th>Create</th><th>Update</th><th>Submit</th></tr></thead>
  <tbody>{mods.map(m=><tr key={m.module}><td><b>{LABEL[m.module]||m.module}</b></td><td className="erp-doctypes" title={m.docTypes.join(', ')}>{m.docTypes.slice(0,4).join(', ')}{m.docTypes.length>4?` +${m.docTypes.length-4}`:''}</td>
   {(['read','create','update','submit'] as const).map(k=>{
    const off=!usable||(k!=='read'&&!writable)||(k==='submit'&&!m.create&&!m.update)
    return <td key={k}><input type="checkbox" aria-label={`${m.module} ${k}`} checked={m[k]} disabled={off||!!busy} onChange={e=>patch(m.module,k,e.target.checked)}/></td>})}</tr>)}</tbody></table></div>
  {error?<p role="alert">{error}</p>:notice&&<p role="status">{notice}</p>}
 </section>

 <section className="erp-panel">
  <div className="erp-strip"><h2><History size={20}/> Synchronisation</h2>
   <select className="input-field" aria-label="Filter by state" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All states</option>{['Failed','Unconfirmed','Conflict','Syncing','Synced'].map(x=><option key={x}>{x}</option>)}</select>
   <button className="btn-secondary" disabled={!!busy} onClick={()=>void load()}><RefreshCw size={16}/>Refresh</button></div>
  <div className="erp-tiles">
   {[['Pending',s.pending],['Failed',s.failed],['Unconfirmed',s.unconfirmed],['Conflict',s.conflict],['Synced',s.synced]].map(([l,n])=><div key={l as string} data-bad={(l==='Failed'||l==='Unconfirmed'||l==='Conflict')&&+n>0}><b>{n}</b><small>{l}</small></div>)}
   <div><b style={{fontSize:14}}>{when(s.lastSuccess)}</b><small>Last successful sync</small></div></div>
  {rows&&(rows.length?<div className="erp-scroll"><table><thead><tr><th>Portal document</th><th>AITS Portal</th><th>State</th><th>Detail</th><th>Updated</th><th/></tr></thead>
  <tbody>{rows.map(r=><tr key={r.id}><td>{r.portalKind} · {r.portalId}</td><td>{r.erpDoctype}{r.erpName?` · ${r.erpName}`:''}{r.remoteStatus?` (${r.remoteStatus})`:''}</td>
   <td><span className="erp-state" data-on={r.state==='Synced'}>{r.state}</span></td><td className="erp-detail" title={r.error||''}>{r.error||'—'}</td><td>{when(r.updated)}</td>
   <td>{r.state==='Unconfirmed'&&<button className="btn-secondary" disabled={!!busy} onClick={()=>act(r.id,'reconcile')}>Check connection</button>}{r.state==='Failed'&&<button className="btn-secondary" disabled={!!busy} onClick={()=>act(r.id,'retry')}>Retry</button>}</td></tr>)}</tbody></table></div>
  :<p>No synchronised documents yet. Records appear here the first time a portal document is sent to AITS Portal.</p>)}
 </section></>
}
