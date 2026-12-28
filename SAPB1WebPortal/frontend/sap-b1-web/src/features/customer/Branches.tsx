import CompanyTree from '../CompanyTree'
import {authed,http,useLive} from './api'
type Branch={name:string,id:number,depth:number,parentId:number,sites:string,equipment:string,visits:string}
export default function Branches({parent}:{parent:string}){
 const {data, state}=useLive<Branch[]>(async()=>(await http.get('/customer-portal/branches',authed())).data.data,30000)
 if(state!=='live'||!data?.length)return null
 return <section className="cx-card"><h2>Companies & branches · {data.length}</h2>
 <p>Read-only service overview</p>
 <CompanyTree rows={[{name:parent,id:data.find(b=>b.depth===1)!.parentId,parentId:null,depth:0,sites:'[]',equipment:'[]',visits:'[]'},...data]} detail={b=>b.depth===0?<p>Your own locations and equipment appear on the dashboard.</p>:
 <div className="space-y-2 py-3">
 <h3>Locations</h3>{JSON.parse(b.sites||'[]').map((s:Record<string,string>,i:number)=><p key={i}>{[s.code,s.site,s.city,s.address].filter(Boolean).join(' · ')}</p>)}
 <h3>Equipment</h3>{JSON.parse(b.equipment||'[]').map((a:Record<string,string>,i:number)=><p key={i}>{[a.siteCode,a.item,a.serial,a.status].filter(Boolean).join(' · ')}</p>)}
 <h3>Service visits</h3>{JSON.parse(b.visits||'[]').map((v:Record<string,string>,i:number)=><p key={i}>{v.number} · {v.visitDate?.slice(0,10)} · {v.state}{v.stage&&<small> · Standby {v.standby} · {v.stage} · Due {v.due?.slice(0,10)}</small>}</p>)}
 </div>} /></section>
}
