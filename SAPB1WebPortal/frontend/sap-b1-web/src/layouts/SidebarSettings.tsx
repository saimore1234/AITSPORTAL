import { useState, useSyncExternalStore } from 'react'
import { useAuth } from '../context/AuthContext'

const themes = [
 ['indigo','Midnight Indigo','#4f46e5'],['ocean','Deep Ocean','#0369a1'],
 ['graphite','Charcoal','#7c3aed'],['pine','Emerald Navy','#047857'],['snow','Soft White','#e2e8f0']
] as const
function listen(notify:()=>void){
 window.addEventListener('storage',notify)
 window.addEventListener('sidebar-change',notify)
 return ()=>{window.removeEventListener('storage',notify);window.removeEventListener('sidebar-change',notify)}
}
function usePreference(name:string){
 const {user}=useAuth()
 const key='aits.nav.'+JSON.stringify([user?.company,user?.username,name])
 const current=useSyncExternalStore(listen,()=>{try{return localStorage.getItem(key)||''}catch{return ''}})
 return [current,(value:string)=>{
   if(value)localStorage.setItem(key,value);else localStorage.removeItem(key)
   window.dispatchEvent(new Event('sidebar-change'))
 }] as const
}
export function useSidebarStyle(){
 const [theme,setTheme]=usePreference('theme')
 const [logo,setLogo]=usePreference('logo')
 return {theme:themes.some(t=>t[0]===theme)?theme:'indigo',setTheme,logo,setLogo}
}
export function SidebarSettings(){
 const {theme,setTheme,logo,setLogo}=useSidebarStyle()
 const [error,fail]=useState('')
 async function upload(file:File){
  try{
   if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>3000000)throw Error()
   const img=await createImageBitmap(file)
   const canvas=document.createElement('canvas')
   canvas.width=canvas.height=128
   const scale=128/Math.max(img.width,img.height)
   const w=img.width*scale,h=img.height*scale
   canvas.getContext('2d')!.drawImage(img,(128-w)/2,(128-h)/2,w,h)
   img.close()
   setLogo(canvas.toDataURL('image/png')); fail('')
  }catch{fail('Choose a PNG, JPEG or WebP under 3 MB and allow local storage.')}
 }
 return <div className="side-settings">
  <label>Sidebar theme<select value={theme} onChange={e=>{try{setTheme(e.target.value);fail('')}catch{fail('Allow local storage to save your theme.')}}}>
   {themes.map(([id,name])=><option key={id} value={id}>{name}</option>)}
  </select></label>
  <div><label>Company logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value=''}}/></label>
  {logo&&<button onClick={()=>setLogo('')}>Remove logo</button>}</div>
  <small>Saved for your account on this device.</small>
  {error&&<p role="alert">{error}</p>}
 </div>
}
