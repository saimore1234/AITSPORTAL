import {useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowLeft, ChevronRight, Search, X} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {shellModules} from './shell/catalog'
import {navItems} from './navigation'
import {filterNavigation} from '../permissions/navigation'

export default function MobileHome(){
 const {user,access,canAccessPath,can}=useAuth()
 const [query,setQuery]=useState('')
 const [module,select]=useState('')
 const nav=filterNavigation(navItems,access).filter(n=>n.available)
 const term=query.trim().toLowerCase()
 const modules=shellModules.map(m=>{
   const pages=new Map<string,{label:string;group:string}>()
   function add(path:string|undefined,label:string,group=''){
     if(path&&canAccessPath(path.split('?')[0])&&!pages.has(path))pages.set(path,{label,group})
   }
   if(m.key==='home')add('/dashboard','Business dashboard')
   for(const n of nav){
     if(n.key!==m.key&&!(m.key==='inventory'&&n.key==='items'))continue
     if(n.to)add(n.to,n.key==='items'?n.label:'Dashboard')
     n.children?.forEach(c=>add(c.to,c.label,c.group))
   }
   if(!m.requiredPermission||can(m.requiredPermission))for(const s of m.sections)for(const l of s.links)
     if(!l.requiredPermission||can(l.requiredPermission))add(l.to,l.label,s.title)
   pages.delete('/')
   return {...m,pages:Array.from(pages).filter(([,p])=>[m.label,p.group,p.label].join(' ').toLowerCase().includes(term))}
 }).filter(m=>m.pages.length&&(!module||m.key===module))
 const current=shellModules.find(m=>m.key===module)
 return <div className="phone-home">
   <header>
     <small>{user?.companyName||user?.company}</small>
     <h1>{current?.label||'Your workspace'}</h1>
     <label><Search size={18}/><input type="search" aria-label="Search pages" placeholder={current?'Find a page':'Search modules and pages'} value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button aria-label="Clear search" onClick={()=>setQuery('')}><X size={18}/></button>}</label>
   </header>
   {current?<button className="phone-all" onClick={()=>{select('');setQuery('')}}><ArrowLeft size={16}/>All modules</button>:<h2>{term?'Matching pages':'All modules'}</h2>}
   {!modules.length&&<p>No matching pages</p>}
   {!term&&!module?<div className="phone-grid">{modules.map(({key,label,icon:Icon,pages})=>
    <button key={key} onClick={()=>select(key)}><span><Icon size={22}/></span><b>{key==='home'?'Dashboard':label}</b><small>{pages.length} {pages.length===1?'page':'pages'}</small></button>)}</div>:
   modules.map(m=><section key={m.key}>
     {!current&&<h2>{m.label}</h2>}
     {m.pages.map(([path,p],i)=><div key={path}>{p.group&&p.group!==m.pages[i-1]?.[1].group&&<small>{p.group}</small>}<Link to={path}>{p.label}<ChevronRight size={16}/></Link></div>)}
   </section>)}
 </div>
}
