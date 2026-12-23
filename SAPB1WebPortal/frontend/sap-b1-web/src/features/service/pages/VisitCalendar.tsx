import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Call } from './FieldService'

export const day=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
export const add=(d:Date,n:number)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);

export function calendarDays(anchor:Date,view:string){
 const start=view==='Month'?new Date(anchor.getFullYear(),anchor.getMonth(),1):anchor;
 const first=add(start,-((start.getDay()+6)%7));
 const days=Array.from({length:view==='Week'?7:42},(_,i)=>add(first,i));
 return days
}

type Props = {
  anchor: Date
  view: string
  rows: Call[]
  move: (date:Date)=>void
  change: (view:string)=>void
}
export function VisitCalendar({anchor,view,rows,move,change}:Props) {
 const today=day(new Date())
 const days=calendarDays(anchor,view)
 const step=(n:number)=>move(view==='Month'?new Date(anchor.getFullYear(),anchor.getMonth()+n,1):add(anchor,7*n));
 return <section className="panel planner">
      <div className="calendar-controls"><button aria-label="Previous period" onClick={()=>step(-1)}><ChevronLeft/></button><b>{anchor.toLocaleDateString('en-GB',{month:'long',year:'numeric',day:'numeric'})}</b><button aria-label="Next period" onClick={()=>step(1)}><ChevronRight/></button><button className="btn-secondary" onClick={()=>move(new Date())}>Today</button>{['Week','Month'].map(x=><button key={x} aria-pressed={view===x} className={view===x?'btn-primary':'btn-secondary'} onClick={()=>change(x)}>{x}</button>)}</div>
      <input aria-label="Jump to date" className="ctl mt-2 md:hidden" type="date" value={day(anchor)} onChange={e=>{if(e.target.value)move(new Date(e.target.value+"T12:00:00"))}}/>
      <div className="visit-calendar grid grid-cols-7" data-view={view}>
       {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(label=><strong key={label}>{label}</strong>)}
       {days.map(d=>{const entries=rows.filter(c=>c.visitDate.startsWith(day(d)));return <button aria-label={day(d)+' · '+entries.length+' visits'} aria-pressed={day(d)===day(anchor)} data-outside={view==="Month"&&d.getMonth()!==anchor.getMonth()} data-today={day(d)===today} key={day(d)} className={'min-w-0 border border-border p-1 min-h-16 text-left '+(day(d)===day(anchor)?'bg-brand-600 text-white':'')} onClick={()=>move(d)}><b>{d.getDate()}</b>
       {entries.length>0&&<span className="visit-count">{entries.length}</span>}
       {entries.slice(0,2).map(c=><span key={c.id} data-kind={c.kind} title={c.number+" · "+c.customer+" · "+c.kind} className="visit-event">{c.kind} · {c.customer}</span>)}
       {entries.length>2&&<span className="visit-event">+{entries.length-2} more</span>}
       </button>})}</div>
    </section>
}
