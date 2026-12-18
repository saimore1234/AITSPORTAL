import {useEffect,useMemo,useRef,useState} from 'react'
import {NavLink,Link,useLocation} from 'react-router-dom'
import {ChevronDown,PanelLeftClose,PanelLeftOpen,Search,Star,History,X,Settings2,Pin,PinOff} from 'lucide-react'
import {navItems as registry} from './navigation'
import {useMediaQuery} from '../hooks/useMediaQuery'
import {useAuth} from '../context/AuthContext'
import {filterNavigation} from '../permissions/navigation'
import {useShell} from './shell/ShellContext'
import {useSidebarStyle} from './SidebarSettings'
import NavTree from './NavTree'
import Avatar from '../components/ui/Avatar'

interface SidebarProps {open:boolean;onClose:()=>void;collapsed:boolean;onToggleCollapsed:()=>void}
const groups: Record<string,string>={dashboard:'Workspace',sales:'Commerce',ppc:'Operations',finance:'Business',administration:'Management'}
export default function Sidebar({open,onClose,collapsed,onToggleCollapsed}:SidebarProps){
 const {user,access,canAccessPath}=useAuth()
 const shell=useShell()
 const {theme,logo}=useSidebarStyle()
 const desktop=useMediaQuery('(min-width: 1024px)')
 const {pathname}=useLocation()
 const nav=useMemo(()=>filterNavigation(registry,access),[access])
 const [hover,setHover]=useState(false)
 const [query,setQuery]=useState('')
 const [pins,setPins]=useState(true)
 const [recent,setRecent]=useState(false)
 const [group,setGroup]=useState<string|null>(null)
 const input=useRef<HTMLInputElement>(null)
 const side=useRef<HTMLElement>(null)
 const mini=desktop&&collapsed&&!hover
 const company=user?.companyName||user?.company||'AITS Portal'
 const initials=company.split(/\s+/).filter(x=>/^[\p{L}\p{N}]/u.test(x)).slice(0,2).map(s=>s.charAt(0)).join('').toUpperCase()
 const active=nav.find(i=>i.children?.some(c=>pathname===c.to||pathname.startsWith(c.to+'/')))
 useEffect(()=>{setGroup(active?.key??null);setQuery('');setHover(false)},[pathname,active?.key])
 useEffect(()=>{if(!open)setQuery('')},[open])
 useEffect(()=>{
  if(!desktop&&!open)return
  const frame=requestAnimationFrame(()=>{
   const list=side.current?.querySelector('nav')
   const selected=list?.querySelector('[data-active=true],.side-row[aria-current=page]')
   if(list&&selected&&selected.getBoundingClientRect().bottom>list.getBoundingClientRect().bottom)
    list.scrollTop+=selected.getBoundingClientRect().top-list.getBoundingClientRect().top-58
  })
  return ()=>cancelAnimationFrame(frame)
 },[desktop,open,pathname,mini])
 const term=query.toLowerCase().trim()
 const hits=nav.flatMap(i=>(i.children??(i.to?[{to:i.to,label:i.label}]:[])).map(c=>({to:c.to,label:c.label,parent:i.label,icon:i.icon,key:i.key})))
   .filter(c=>(c.parent+' '+c.label).toLowerCase().includes(term))
 const allowed=(x:{to:string})=>x.to.startsWith('/')&&!x.to.startsWith('//')&&canAccessPath(x.to.split('?')[0])
 const favorites=shell.favorites.filter(allowed)
 const history=shell.recent.filter(allowed).filter(x=>x.to!==pathname).slice(0,5)
 function finish(){
  setHover(false);setQuery('');onClose()
  if(desktop&&!collapsed)onToggleCollapsed()
 }
 const pinned=shell.isFavorite(pathname)
 function pin(){shell.toggleFavorite(pathname);setPins(true)}
 function expandSearch(){
  if(mini)onToggleCollapsed()
  requestAnimationFrame(()=>input.current?.focus())
 }
 return <>
  {open&&<div className="fixed inset-0 bg-slate-950/40 z-20 lg:hidden" onClick={onClose} aria-hidden/>}
  <div className={'nav-slot '+(collapsed?'is-rail':'')}>
   <aside ref={side} className={'portal-side '+(open?'drawer-open ':'')+(mini?'mini':'full')} data-skin={theme}
    onPointerEnter={e=>{if(desktop&&collapsed&&e.pointerType==='mouse')setHover(true)}}
    onPointerLeave={()=>{if(document.activeElement!==input.current)setHover(false)}}
    onBlur={e=>{if(!side.current?.contains(e.relatedTarget as Node)&&!side.current?.matches(':hover'))setHover(false)}}
    onKeyDown={e=>{if(e.key==='Escape'){if(query)setQuery('');else finish()}}}>
    <div className="company-block">
     <Link to="/" onClick={finish} title={company} className="company-mark">{logo?<img src={logo} alt={company}/>:initials}</Link>
     {!mini&&<><div><small>Company</small><strong>{company}</strong></div>
      <button className="lg:hidden" aria-label="Close navigation" onClick={onClose}><X size={19}/></button></>}
    </div>
    {mini?<button className="rail-search" aria-label="Search sidebar" onClick={expandSearch}><Search size={19}/></button>:
     <label className="side-find"><Search size={17}/><input ref={input} type="search" placeholder="Find a page" aria-label="Search sidebar" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
    <nav aria-label="Sidebar">
     {!mini&&term?<div className="side-results">
      <small role="status">{hits.length} matching pages</small>
      {hits.map(({to,label,parent,icon:Icon,key})=><NavLink key={to} to={to} onClick={finish} className="side-row" data-module={key}><Icon size={18}/><span><small>{parent}</small>{label}</span></NavLink>)}
     </div>:<>
     {!mini&&<div className="shortcuts">
      <div className="short-head"><button aria-expanded={pins} onClick={()=>setPins(!pins)}><Star size={16}/>Favorites<ChevronDown size={14}/></button>
      <button title={pinned?'Unpin current page':'Pin current page'} aria-label={pinned?'Unpin current page':'Pin current page'} onClick={pin}>{pinned?<PinOff size={16}/>:<Pin size={16}/>}</button></div>
      {pins&&(favorites.length?favorites.map(x=><div key={x.to} className="shortcut"><Link to={x.to} onClick={finish}>{x.title}</Link><button aria-label={'Unpin '+x.title} onClick={()=>shell.toggleFavorite(x.to)}><X size={14}/></button></div>):<button className="empty-pin" onClick={pin}>+ Pin this page</button>)}
      <div className="short-head"><button aria-expanded={recent} onClick={()=>setRecent(!recent)}><History size={16}/>Recent pages<ChevronDown size={14}/></button></div>
      {recent&&(history.length?history.map(x=><div className="shortcut" key={x.to}><Link to={x.to} onClick={finish}>{x.title}</Link></div>):<small>Your next page will appear here.</small>)}
     </div>}
     {nav.map(item=>{
      const Icon=item.icon, expanded=!mini&&group===item.key
      const title=<><Icon size={19}/>{!mini&&<span>{item.label}</span>}</>
      return <div key={item.key} data-module={item.key}>
       {!mini&&groups[item.key]&&<div className="portal-group">{groups[item.key]}</div>}
       {item.children?<><button className="side-row" title={item.label} aria-label={item.label} data-active={active?.key===item.key} aria-expanded={expanded}
        onClick={()=>{if(mini)onToggleCollapsed();setGroup(expanded?null:item.key)}}>{title}{!mini&&<ChevronDown size={15}/>}</button>
        {expanded&&<NavTree item={item} onNavigate={finish}/>}</>:
       <NavLink className="side-row" title={item.label} aria-label={item.label} to={item.to!} end={item.end} onClick={finish}>{title}{!item.available&&!mini&&<small>Soon</small>}</NavLink>}
      </div>
     })}
     </>}
    </nav>
    <div className="side-footer">
     <button className="side-person" aria-label="Open profile settings" onClick={()=>{onClose();setHover(false);shell.setPanel('user')}}>
      <Avatar name={user?.username||'?'} size="sm"/>{!mini&&<><div><strong>{user?.username}</strong><small>{user?.role}</small></div><Settings2 size={17}/></>}
     </button>
     <button className="side-toggle" onClick={()=>{setHover(false);onToggleCollapsed()}} aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} title={collapsed?'Expand sidebar':'Collapse sidebar'}>
      {collapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}{!mini&&(collapsed?'Keep expanded':'Collapse sidebar')}
     </button>
    </div>
   </aside>
  </div>
 </>
}
