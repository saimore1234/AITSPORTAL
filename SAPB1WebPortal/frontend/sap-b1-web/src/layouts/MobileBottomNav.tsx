import {useState} from 'react'
import {NavLink,useLocation} from 'react-router-dom'
import {LayoutGrid,Handshake,FolderKanban,Menu,Wrench,ShoppingCart,ClipboardList,CalendarDays,Users,Package} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {Explore} from './Workspace'
const shortcuts=[['/crm','CRM',Handshake],['/projects','Project',FolderKanban],['/service','Service',Wrench],['/sales','Sales',ShoppingCart],['/service/calls','Calls',ClipboardList],['/service/calendar','Calendar',CalendarDays],['/customers','Customers',Users],['/items','Items',Package]] as const
export default function MobileBottomNav(){
 const [open,show]=useState(false)
 const {canAccessPath}=useAuth()
 const {pathname}=useLocation()
 const tabs=shortcuts.filter(([path])=>canAccessPath(path)).slice(0,3)
 return <>
  <nav aria-label="Primary" className="portal-dock lg:hidden">
   <NavLink to="/" end><LayoutGrid size={21}/>Home</NavLink>
   {tabs.map(([path,name,Icon])=><NavLink key={path} to={path} end data-selected={pathname===path||pathname.startsWith(path+'/')&&!tabs.some(([other])=>other===pathname)}><Icon size={21}/>{name}</NavLink>)}
   <button onClick={()=>show(true)} aria-expanded={open}><Menu size={21}/>More</button>
  </nav>
  {open&&<Explore close={()=>show(false)}/>}
 </>
}
