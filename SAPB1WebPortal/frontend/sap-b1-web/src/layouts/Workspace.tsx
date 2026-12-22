import { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, ChevronRight, Search, X, Moon, Sun, LogOut, CalendarDays, ClipboardList, Wrench, Users, ChartNoAxesCombined } from 'lucide-react'
import {useShell} from './shell/ShellContext'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import { filterNavigation } from '../permissions/navigation'
import {shellModules} from './shell/catalog'
import { navItems } from './navigation'
import Modal from '../components/ui/Modal'

export function Brand(){
 return <span className="portal-brand"><img className="aits-brand-logo" src="/aits-logo.jpeg" alt="" /><span>AITS<span> Portal</span></span></span>
}
export function Explore({close}:{close:()=>void}){
 const {user,access,logout,canAccessPath,can}=useAuth()
 const {theme,toggleTheme}=useTheme()
 const [q,search]=useState('')
 const {pathname}=useLocation()
 const items=useMemo(()=>filterNavigation(navItems,access).filter(i=>i.available),[access])
 const term=q.trim().toLowerCase()
 return <Modal open onClose={close} variant="sheet" labelledBy="browse-title">
  <div className="browse-head"><div><small>{user?.companyName||user?.company}</small><h2 id="browse-title">All modules</h2></div><button onClick={close} aria-label="Close menu"><X/></button></div>
  <label className="browse-search"><Search size={18}/><input type="search" value={q} onChange={e=>search(e.target.value)} placeholder="Find a page or module" aria-label="Find a page or module"/></label>
  <div className="browse-list">{items.map(i=>{
    const Icon=i.icon
    const extra=shellModules.find(m=>m.key===i.key)
    const pages=[...(i.children||[])]
    if(extra&&(!extra.requiredPermission||can(extra.requiredPermission))){
      for(const section of extra.sections)for(const link of section.links){
        if(link.to&&(!link.requiredPermission||can(link.requiredPermission))&&canAccessPath(link.to.split('?')[0])&&!pages.some(p=>p.to===link.to))
          pages.push({to:link.to,label:link.label,group:section.title})
      }
    }
    if(i.to&&pages.length&&!pages.some(p=>p.to===i.to))pages.unshift({to:i.to,label:'Dashboard'})
    const links=pages.length?pages.filter(c=>(i.label+' '+(c.group||'')+' '+c.label).toLowerCase().includes(term)):undefined
    if(links&&!links.length)return null
    const title=<><Icon size={19}/>{i.label}</>
    if(links)return <details key={i.key} open={term!==''||links.some(c=>c.to===pathname)}>
     <summary>{title}<ChevronRight size={17}/></summary>
     {links.map((c,n)=><div key={c.to}>{c.group&&links[n-1]?.group!==c.group&&<small>{c.group}</small>}<Link className={pathname===c.to?'current':''} onClick={close} to={c.to}>{c.label}</Link></div>)}
    </details>
    return i.to&&i.label.toLowerCase().includes(term)?<Link key={i.key} to={i.to} onClick={close}>{title}{!i.available&&<small>Coming soon</small>}</Link>:null
  })}<p className="browse-none">No matching pages. Try another search.</p></div>
  <div className="browse-foot"><span>{user?.username}</span><button onClick={toggleTheme}>{theme==='dark'?<Sun/>:<Moon/>}Theme</button><button onClick={()=>logout()}><LogOut/>Log out</button></div>
 </Modal>
}
const actions=[
 ['/service/calls','Service calls',ClipboardList],['/service/calendar','Calendar',CalendarDays],['/service/amc','Plan visits',Wrench],['/service/customers','Customers',Users],['/sales/analytics','Analytics',ChartNoAxesCombined]
] as const
export function RecentWork(){
 const {recent}=useShell()
 const {canAccessPath}=useAuth()
 const {pathname}=useLocation()
 const items=recent.filter(x=>x.to!==pathname&&canAccessPath(x.to.split('?')[0])).slice(0,5)
 return items.length?<section className="panel work-history"><h2>Recently opened</h2>{items.map(x=><Link to={x.to} key={x.to}><ArrowUpRight size={16}/>{x.title}<time>{new Date(x.at).toLocaleDateString(undefined,{day:'numeric',month:'short'})}</time></Link>)}</section>:null
}
export function WorkspaceActions(){
 const {canAccessPath}=useAuth()
 const {pathname}=useLocation();
 const permitted=actions.filter(([to])=>canAccessPath(to)&&!(pathname==="/sales"&&to==="/sales/analytics"))
 if(!permitted.length)return null
 return <nav className="workspace-actions" aria-label="Quick actions">{permitted.map(([to,name,Icon])=><Link to={to} key={to}><Icon size={18}/>{name}<ArrowUpRight size={14}/></Link>)}</nav>
}
