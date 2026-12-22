import {useState} from 'react'
import {ArrowRight, Layers3, Link2, ShieldCheck, LoaderCircle} from 'lucide-react'
import {isNative} from './platform'
import './mobile.css'

const key='aits.server'
export const mobile = isNative && !import.meta.env.VITE_API_BASE_URL
export const server=mobile ? localStorage.getItem(key) : null
export function changeServer(){
  sessionStorage.removeItem('customer_session')
  localStorage.removeItem('b1_remember')
  localStorage.removeItem(key)
  location.replace('/login')
}
export default function Connect({destination,back}:{destination:string;back:()=>void}){
 const [value,set]=useState('')
 const [error,fail]=useState('')
 const [busy,wait]=useState(false)
 async function check(){
  let base=''
  try {
   const raw=value.trim()
   const u=new URL(raw.includes('://')?raw:'https://'+raw)
   if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!/^\/(api\/?)?$/.test(u.pathname)||(!u.hostname.includes('.') && u.origin!=='https://localhost:7010'))throw Error()
   base=u.origin+'/api'
  } catch {fail('Enter the HTTPS address from your administrator, without a page name.');return}
  wait(true);fail('')
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),12000)
  try{
   const r=await fetch(base+'/auth/companies',{credentials:'omit',redirect:'error',cache:'no-store',signal:controller.signal})
   const result=await r.json()
   if(!r.ok||!result.success||!Array.isArray(result.data))throw Error()
   if(!result.data.length){fail('Connected, but no company is configured. Contact your administrator.');return}
   localStorage.setItem(key,base)
   location.replace(destination)
  }catch{fail('Cannot reach the portal. Check Tailscale on both devices, the address and the PC server.')}
  finally{clearTimeout(timer);wait(false)}
 }
 return <main className="aits-connect">
  <div className="aits-mast"><Layers3 size={27}/> AITS <span>PORTAL</span></div>
  <section><div className="aits-art" aria-hidden><i/><i/><i/><Layers3 size={44}/></div>
  <h1>Connect to AITS</h1><p>Turn on Tailscale and enter the private HTTPS address shown on your office PC. This device will remember it.</p>
  <form onSubmit={e=>{e.preventDefault();void check()}}>
   <label htmlFor="host">Portal address</label>
   <div className="aits-url"><Link2 size={20}/><input id="host" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="https://your-pc.your-network.ts.net" inputMode="url" required value={value} disabled={busy} onChange={e=>set(e.target.value)}/></div>
   {error&&<div role="alert">{error}</div>}
   <button disabled={busy}>{busy?'Checking connection':'Continue'}{busy?<LoaderCircle className="animate-spin"/>:<ArrowRight size={19}/>}</button>
  </form>
  <button type="button" style={{background:'transparent',color:'#c8dcff',border:'1px solid #637eae',minHeight:44,marginTop:12,fontSize:14}} disabled={busy} onClick={back}>Back to sign-in</button>
  <aside><ShieldCheck size={21}/>Use only an address supplied by your administrator. Sign-in details go to that server.</aside></section>
 </main>
}
