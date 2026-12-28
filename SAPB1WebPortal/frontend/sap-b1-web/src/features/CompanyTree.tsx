import {useState,type ReactNode} from 'react'
import {Building2,ChevronRight,GitFork,Search,MapPin} from 'lucide-react'
import './company-tree.css'

type Node={id:number,name:string,parentId:number|null}
export default function CompanyTree<T extends Node>({rows,detail}:{rows:T[],detail?:(node:T)=>ReactNode}){
 const [query,search]=useState('')
 const [closed,toggle]=useState<Set<number>>(new Set())
 const [focus,select]=useState<number|null>(null)
 const q=query.trim().toLowerCase()
 const ids=new Set(rows.map(r=>r.id))
 const children=new Map<number,T[]>()
 const roots:T[]=[]
 for(const r of rows){
  if(r.parentId==null||!ids.has(r.parentId)){roots.push(r);continue}
  const list=children.get(r.parentId)??[]
  list.push(r);children.set(r.parentId,list)
 }
 const matches=(r:T)=>r.name.toLowerCase().includes(q)
 const contains=(r:T):boolean=>matches(r)||!!children.get(r.id)?.some(contains)
 function branch(r:T,level=0,showAll=false):ReactNode{
  const all=showAll||matches(r)
  const items=(children.get(r.id)??[]).filter(child=>all||contains(child))
  const open=!!q||!closed.has(r.id)
  const Icon=level===0?Building2:items.length?GitFork:MapPin
  return <li key={r.id}>
   <div className="ct-node" data-root={level===0} data-match={!!q&&matches(r)}>
    {items.length>0&&!q?<button type="button" aria-label={(open?'Collapse ':'Expand ')+r.name} aria-expanded={open} onClick={()=>toggle(prev=>{const next=new Set(prev);if(open)next.add(r.id);else next.delete(r.id);return next})}><ChevronRight size={18}/></button>:null}
    <span className="ct-icon"><Icon size={18}/></span>
    <div className="ct-label"><strong>{r.name}</strong><small>{level===0?(items.length?'Parent company':'Company'):('Level '+(level+1))}{items.length?' · '+children.get(r.id)!.length+' direct '+(children.get(r.id)!.length===1?'branch':'branches'):''}</small></div>
    {detail&&<button type="button" aria-expanded={focus===r.id} onClick={()=>select(focus===r.id?null:r.id)}>{focus===r.id?'Hide':'View'}</button>}
   </div>
   {focus===r.id&&detail&&<div className="ct-info">{detail(r)}</div>}
   {open&&items.length>0&&<ul>{items.map(c=>branch(c,level+1,all))}</ul>}
  </li>
 }
 const connected=roots.filter(r=>children.has(r.id)&&contains(r))
 const other=roots.filter(r=>!children.has(r.id)&&contains(r))
 return <section className="ct-box" aria-label="Company structure">
  <div className="ct-tools"><label><Search size={17}/><input type="search" aria-label="Search companies and branches" placeholder="Search companies and branches" value={query} onChange={e=>search(e.target.value)}/></label>
  {q?<button type="button" onClick={()=>search('')}>Clear</button>:<><button type="button" onClick={()=>toggle(new Set())}>Expand all</button><button type="button" onClick={()=>toggle(new Set(children.keys()))}>Collapse all</button></>}</div>
  <div className="ct-count" role="status">{q?rows.filter(matches).length+' matching companies':rows.length+' companies · '+(rows.length-roots.length)+' linked branches'}</div>
  {connected.length>0&&<ul>{connected.map(r=>branch(r))}</ul>}
  {other.length>0&&(!connected.length||q||detail?<ul>{other.map(r=>branch(r))}</ul>:<details><summary>Standalone customers ({other.length})</summary><ul>{other.map(r=>branch(r))}</ul></details>)}
 </section>
}
