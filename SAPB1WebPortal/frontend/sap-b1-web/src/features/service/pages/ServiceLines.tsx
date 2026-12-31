import {useCallback,useEffect,useRef,useState} from 'react';
import {isAxiosError} from 'axios';
import {apiClient} from '../../../api/client';
type Item={id:number;itemCode:string;name:string;uom:string;isNonStockService:boolean};
type Line=Item & {quantity:number;technician:string};
export default function ServiceLines({visitId,canEdit}:{visitId:number;canEdit:boolean}){
 const [rows,set]=useState<Line[]>([]),[items,choices]=useState<Item[]>([]),[q,search]=useState(''),[err,error]=useState(''),[busy,lock]=useState(false);
 const key=useRef((globalThis.crypto?.randomUUID?.() ?? (Date.now().toString(36)+Math.random().toString(36).slice(2))));
 const load=useCallback(()=>apiClient.get('/service/'+visitId+'/service-lines').then(r=>set(r.data.data)).catch(()=>error('Could not load service lines.')),[visitId]);
 useEffect(()=>{void load()},[load]);
 useEffect(()=>{
  if(!canEdit)return;
  const c=new AbortController();
  const timer=window.setTimeout(()=>apiClient.get('/service/items',{params:{q},signal:c.signal}).then(r=>choices(r.data.data.items.filter((i:Item)=>i.isNonStockService))).catch(()=>{}),250);
  return()=>{window.clearTimeout(timer);c.abort()}
 },[q,canEdit]);
 async function save(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;
  const f=new FormData(e.currentTarget);lock(true);error('');
  try{await apiClient.post('/service/'+visitId+'/service-lines',{itemId:Number(f.get('item')),quantity:Number(f.get('qty')),requestKey:key.current.replace(/-/g,'')});
   key.current=(globalThis.crypto?.randomUUID?.() ?? (Date.now().toString(36)+Math.random().toString(36).slice(2)));await load()
  }catch(e){error(isAxiosError(e)?e.response?.data?.message||'Could not save service.':'Could not save service.')}finally{lock(false)}
 }
 return <section className="panel p-4 space-y-3"><h2>Service lines</h2>{err&&<p role="alert">{err}</p>}
  {rows.map((l,i)=><p key={i}>{l.itemCode} · {l.name} · {l.quantity} {l.uom}</p>)}
  {!rows.length&&<p>No service lines recorded.</p>}
  {canEdit&&<form className="field-grid" onSubmit={e=>void save(e)}>
   <label>Search Item Master<input className="ctl" value={q} onChange={e=>search(e.target.value)}/></label>
   <label>Non-stock service<select className="ctl" name="item" required defaultValue=""><option value="">Choose service</option>{items.map(i=><option key={i.id} value={i.id}>{i.itemCode} · {i.name} · {i.uom}</option>)}</select></label>
   <label>Actual quantity<input className="ctl" name="qty" type="number" min=".001" step=".001" required defaultValue={1}/></label>
   <button className="btn-primary" disabled={busy}>Record service</button>
  </form>}
  <small>Non-stock services do not create inventory movements.</small>
 </section>
}

