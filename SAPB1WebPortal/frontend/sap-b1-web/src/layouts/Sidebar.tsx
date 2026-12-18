import {useEffect,useMemo,useRef,useState} from 'react'
import {NavLink,Link,useLocation} from 'react-router-dom'
import {ChevronDown,Search,Star,History,X,Settings2,Pin,PinOff} from 'lucide-react'
import {navItems as registry} from './navigation'
import {useAuth} from '../context/AuthContext'
import {filterNavigation} from '../permissions/navigation'
import {useShell} from './shell/ShellContext'
import {useSidebarStyle} from './SidebarSettings'
import NavTree from './NavTree'
import Avatar from '../components/ui/Avatar'

interface SidebarProps {open:boolean;onClose:()=>void}
const groups: Record<string,string>={dashboard:'Workspace',sales:'Commerce',ppc:'Operations',finance:'Business',administration:'Management'}
export default function Sidebar({open,onClose}:SidebarProps){
 const {user,access,canAccessPath}=useAuth()
 const shell=useShell()
 const {theme,logo}=useSidebarStyle()
 const swipe=useRef<[number,number]>([0,0])
 const {pathname}=useLocation()
 const nav=useMemo(()=>filterNavigation(registry,access).filter(i=>i.available),[access])
 const [query,setQuery]=useState('')
 const [pins,setPins]=useState(true)
 const [recent,setRecent]=useState(false)
 const [group,setGroup]=useState<string|null>(null)
 const input=useRef<HTMLInputElement>(null)
 const side=useRef<HTMLElement>(null)

 const company=user?.companyName||user?.company||'AITS Portal'
 const initials=company.split(/\s+/).filter(x=>/^[\p{L}\p{N}]/u.test(x)).slice(0,2).map(s=>s.charAt(0)).join('').toUpperCase()
 const active=nav.find(i=>i.children?.some(c=>pathname===c.to||pathname.startsWith(c.to+'/')))
 useEffect(()=>{setGroup(active?.key??null);setQuery('')},[pathname,active?.key])
 useEffect(()=>{if(!open)setQuery('')},[open])
 useEffect(()=>{
  if(!open)return
  const frame=requestAnimationFrame(()=>{
   const list=side.current?.querySelector('nav')
   const selected=list?.querySelector('[data-active=true],.side-row[aria-current=page]')
   if(list&&selected&&selected.getBoundingClientRect().bottom>list.getBoundingClientRect().bottom)
    list.scrollTop+=selected.getBoundingClientRect().top-list.getBoundingClientRect().top-58
  })
  return ()=>cancelAnimationFrame(frame)
 },[open,pathname])
 const term=query.toLowerCase().trim()
 const hits=nav.flatMap(i=>(i.children??(i.to?[{to:i.to,label:i.label}]:[])).map(c=>({to:c.to,label:c.label,parent:i.label,icon:i.icon,key:i.key})))
   .filter(c=>(c.parent+' '+c.label).toLowerCase().includes(term))
 const allowed=(x:{to:string})=>x.to.startsWith('/')&&!x.to.startsWith('//')&&canAccessPath(x.to.split('?')[0])
 const favorites=shell.favorites.filter(allowed)
 const history=shell.recent.filter(allowed).filter(x=>x.to!==pathname).slice(0,5)
 function finish(){
  setQuery('');onClose()
 }
 const pinned=shell.isFavorite(pathname)
 function pin(){shell.toggleFavorite(pathname);setPins(true)}
 return <>
  {open&&<div className="fixed inset-0 bg-slate-950/40 z-[61] lg:hidden" onClick={onClose} aria-hidden/>}
  <div className="nav-slot">
   <aside ref={side} className={'portal-side '+(open?'drawer-open ':'')+'full'} data-skin={theme}
    onTouchStart={e=>{swipe.current=[e.touches[0].clientX,e.touches[0].clientY]}}
    onTouchEnd={e=>{const t=e.changedTouches[0],dx=swipe.current[0]-t.clientX;if(dx>64&&dx>Math.abs(t.clientY-swipe.current[1])*1.5)finish()}}
    onKeyDown={e=>{if(e.key==='Escape'){if(query)setQuery('');else finish()}}}>
    <div className="company-block">
     <Link to="/" onClick={finish} title={company} className="company-mark">{logo?<img src={logo} alt={company}/>:initials}</Link>
     <><div><small>Company</small><strong>{company}</strong></div>
      <button className="lg:hidden" aria-label="Close navigation" onClick={onClose}><X size={19}/></button></>
    </div>
     <label className="side-find"><Search size={17}/><input ref={input} type="search" placeholder="Find a page" aria-label="Search sidebar" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <nav aria-label="Sidebar">
     {term?<div className="side-results">
      <small role="status">{hits.length} matching pages</small>
      {hits.map(({to,label,parent,icon:Icon,key})=><NavLink key={to} to={to} onClick={finish} className="side-row" data-module={key}><Icon size={18}/><span><small>{parent}</small>{label}</span></NavLink>)}
     </div>:<>
     <div className="shortcuts">
      <div className="short-head"><button aria-expanded={pins} onClick={()=>setPins(!pins)}><Star size={16}/>Favorites<ChevronDown size={14}/></button>
      <button title={pinned?'Unpin current page':'Pin current page'} aria-label={pinned?'Unpin current page':'Pin current page'} onClick={pin}>{pinned?<PinOff size={16}/>:<Pin size={16}/>}</button></div>
      {pins&&(favorites.length?favorites.map(x=><div key={x.to} className="shortcut"><Link to={x.to} onClick={finish}>{x.title}</Link><button aria-label={'Unpin '+x.title} onClick={()=>shell.toggleFavorite(x.to)}><X size={14}/></button></div>):<button className="empty-pin" onClick={pin}>+ Pin this page</button>)}
      <div className="short-head"><button aria-expanded={recent} onClick={()=>setRecent(!recent)}><History size={16}/>Recent pages<ChevronDown size={14}/></button></div>
      {recent&&(history.length?history.map(x=><div className="shortcut" key={x.to}><Link to={x.to} onClick={finish}>{x.title}</Link></div>):<small>Your next page will appear here.</small>)}
     </div>
     {nav.map(item=>{
      const Icon=item.icon, expanded=group===item.key
      const title=<><Icon size={19}/><span>{item.label}</span></>
      return <div key={item.key} data-module={item.key}>
       {groups[item.key]&&<div className="portal-group">{groups[item.key]}</div>}
       {item.children?<><button className="side-row" title={item.label} aria-label={item.label} data-active={active?.key===item.key} aria-expanded={expanded}
        onClick={()=>{setGroup(expanded?null:item.key)}}>{title}<ChevronDown size={15}/></button>
        {expanded&&<NavTree item={item} onNavigate={finish}/>}</>:
       <NavLink className="side-row" title={item.label} aria-label={item.label} to={item.to!} end={item.end} onClick={finish}>{title}</NavLink>}
      </div>
     })}
     </>}
    </nav>
    <div className="side-footer">
     <button className="side-person" aria-label="Open profile settings" onClick={()=>{onClose();shell.setPanel('user')}}>
      <Avatar name={user?.username||'?'} size="sm"/><><div><strong>{user?.username}</strong><small>{user?.role}</small></div><Settings2 size={17}/></>
     </button>

    </div>
   </aside>
  </div>
 </>
}
