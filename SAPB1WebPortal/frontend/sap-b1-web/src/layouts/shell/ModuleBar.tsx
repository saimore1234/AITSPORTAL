import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import {Link,useLocation} from 'react-router-dom'
import {LayoutGrid,ChevronDown} from 'lucide-react'
import {useAuth} from '../../context/AuthContext'
import {useClickOutside} from '../../hooks/useClickOutside'
import {filterNavigation} from '../../permissions/navigation'
import {navItems} from '../navigation'
import {activeModuleKey,shellModules} from './catalog'
import {useShell} from './ShellContext'

const serviceTabs:Record<string,string>={'/service':'Overview','/service/customers':'Customers','/service/amc':'AMC','/service/assignment':'Assignments','/service/calls':'Calls','/service/calendar':'Calendar','/service/tickets':'Tickets','/service/technicians':'Technicians'}
type Page={to:string;label:string;group?:string}

function Row({name,children,more,force=false}:{name:string;children:ReactNode[];more:ReactNode;force?:boolean}){
 const ref=useRef<HTMLElement>(null)
 useLayoutEffect(()=>{
  const row=ref.current!
  const measure=()=>{
   const items=Array.from(row.children) as HTMLElement[]
   const last=items.pop()!
   const width=row.clientWidth
   items.forEach(el=>el.hidden=false)
   last.hidden=false
   let total=items.reduce((n,el)=>n+Math.ceil(el.getBoundingClientRect().width),0)
   if(!force&&total<=width){last.hidden=true;return}
   total+=last.offsetWidth
   while(total>width&&items.length){const el=items.pop()!;total-=el.offsetWidth;el.hidden=true}
  }
  measure()
  const observer=new ResizeObserver(measure)
  observer.observe(row)
  document.fonts.addEventListener('loadingdone',measure)
  return ()=>{observer.disconnect();document.fonts.removeEventListener('loadingdone',measure)}
 },[children,force])
 return <nav className="top-row" aria-label={name} ref={ref}>{children}{more}</nav>
}

export default function ModuleBar(){
 const {pathname}=useLocation()
 const {access,can,canAccessPath}=useAuth()
 const {modulesOpen,setModulesOpen}=useShell()
 const [pick,select]=useState('')
 const root=useRef<HTMLDivElement>(null!)
 const active=activeModuleKey(pathname)
 const nav=filterNavigation(navItems,access).filter(i=>i.available)
 const modules=shellModules.flatMap(m=>{
  const pages:Page[]=[]
  function add(p:Page){
   if(canAccessPath(p.to.split('?')[0])&&!pages.some(x=>x.to===p.to))pages.push(p)
  }
  for(const i of nav){
   const key=i.key==='dashboard'?'home':i.key==='items'?'inventory':i.key
   if(key!==m.key)continue
   if(i.children)i.children.forEach(add)
   else if(i.to)add(['crm','projects'].includes(i.key)?{to:i.to,label:'Dashboard',group:'Overview'}:{to:i.to,label:i.label})
  }
  if(!m.requiredPermission||can(m.requiredPermission)){
   for(const s of m.sections)for(const l of s.links)
    if(l.to&&(!l.requiredPermission||can(l.requiredPermission)))add({to:l.to,label:l.label,group:s.title})
   if(m.key==='home')add({to:'/dashboard',label:'All modules dashboard'})
  }
  return pages.length?[{...m,pages}]:[]
 })
 // Keep Accounting in the visible desktop header alongside Purchasing.
 const headerModules=modules.filter(m=>m.key!=='accounting')
 const accounting=modules.find(m=>m.key==='accounting')
 if(accounting) {
  const purchaseIndex=headerModules.findIndex(m=>m.key==='purchase')
  headerModules.splice(purchaseIndex>=0?purchaseIndex+1:0,0,accounting)
 }
 const here=modules.find(m=>m.key===active)??modules.find(m=>m.pages.some(p=>p.to===pathname))
 // The module you click is the selected one (highlighted, with its own pages row) while its menu is open; closing it returns to the page you are on.
 const current=(modulesOpen&&modules.find(m=>m.key===pick))||here
 const links=current?.pages??[]
 const tabs=current?.key==='service'?Object.keys(serviceTabs).flatMap(to=>links.filter(p=>p.to===to)):links.slice(0,7)
 function close(){setModulesOpen(false);select('')}
 function toggle(key:string){if(modulesOpen&&pick===key)close();else{select(key);setModulesOpen(true)}}
 useClickOutside(root,close,modulesOpen)
 useEffect(()=>{select('');setModulesOpen(false)},[pathname,setModulesOpen])
 useEffect(()=>{
  if(!modulesOpen){select('');return}
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){root.current.querySelector<HTMLElement>('[aria-expanded=true]')?.focus();setModulesOpen(false)}}
  const resize=()=>setModulesOpen(false)
  window.addEventListener('resize',resize)
  document.addEventListener('keydown',escape)
  return ()=>{window.removeEventListener('resize',resize);document.removeEventListener('keydown',escape)}
 },[modulesOpen,setModulesOpen])
 const groups=new Map<string,Page[]>()
 for(const m of modules.filter(m=>!pick||m.key===pick||(pick==='more'&&root.current?.querySelector('[data-key="'+m.key+'"]')?.hasAttribute('hidden')))){
  for(const p of m.pages){
   let title=pick===m.key?p.group||m.label:m.label
   if(pick==='service')title=p.group==='Quality and reporting'?p.group:p.group==='Contracts and customers'||p.to==='/service/assignment'?'Service management':p.group==='Operations'&&p.to!=='/service/calls'?'Field work':'Service operations'
   groups.set(title,[...(groups.get(title)||[]),p])
  }
 }
 const trigger=(key:string,label:string,icon?:ReactNode)=><button key={key} data-key={key} aria-expanded={modulesOpen&&key===pick} data-active={current?.key===key} onClick={()=>toggle(key)}>{icon}{label}{(!key||key==='more')&&<ChevronDown size={13}/>}</button>
 return <div className="horizon" ref={root} onKeyDown={e=>{
  if(!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key))return
  const nodes=Array.from(root.current.querySelectorAll<HTMLElement>('button,a')).filter(x=>x.offsetWidth)
  const index=nodes.indexOf(document.activeElement as HTMLElement)
  e.preventDefault()
  if(e.key==='ArrowDown'&&modulesOpen&&index>=0&&nodes[index].tagName==='BUTTON')root.current.querySelector<HTMLElement>('.mega a')?.focus()
  else nodes[(index+nodes.length+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1))%nodes.length]?.focus()
 }}>
  <Row name="Modules" more={trigger('more','More')}>
   {[trigger('','All Apps',<LayoutGrid size={16}/>),...headerModules.map(m=>trigger(m.key,m.label,<m.icon size={16}/>))]}
  </Row>
  {current&&links.length>1&&<Row name={current.label+' pages'} force={tabs.length<links.length} more={<button aria-expanded={modulesOpen&&pick===current.key} onClick={()=>toggle(current.key)}>More <ChevronDown size={13}/></button>}>
   {tabs.map(p=><Link key={p.to} to={p.to} onClick={close} aria-current={pathname===p.to?'page':undefined}>{serviceTabs[p.to]||p.label}</Link>)}
  </Row>}
  {modulesOpen&&<div className="mega" data-menu={pick} aria-label="Module pages">
   {Array.from(groups,([title,pages])=><section key={title}><h3>{title}</h3>{pages.map(p=><Link key={p.to} to={p.to} aria-current={pathname===p.to?'page':undefined} onClick={close}>{p.label}</Link>)}</section>)}
  </div>}
 </div>
}
