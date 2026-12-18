import {useState} from 'react'
import {NavLink,useLocation} from 'react-router-dom'
import {LayoutDashboard,Users,Package,Menu,Wrench,CalendarDays,ClipboardList} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {Explore} from './Workspace'
const home=['/','Home',LayoutDashboard] as const
const field=[home,['/service','Service',Wrench],['/service/calls','Calls',ClipboardList],['/service/calendar','Calendar',CalendarDays]] as const
const general=[home,['/customers','Customers',Users],['/items','Items',Package]] as const
export default function MobileBottomNav(){
 const [open,show]=useState(false)
 const {canAccessPath}=useAuth()
 const {pathname}=useLocation();
 const tabs=canAccessPath('/service')?field:general
 return <>
  <nav aria-label="Primary" className="portal-dock lg:hidden">
   {tabs.filter(([to])=>canAccessPath(to)).map(([to,name,Icon])=><NavLink key={to} to={to} end data-selected={to==='/' ? pathname==='/sales'||pathname==='/dashboard': to==='/service' && pathname.startsWith('/service/') && !['/service/calls','/service/calendar'].includes(pathname)}><Icon size={21}/>{name}</NavLink>)}
   <button onClick={()=>show(true)} aria-expanded={open}><Menu size={21}/>More</button>
  </nav>
  {open&&<Explore close={()=>show(false)}/>}
 </>
}
