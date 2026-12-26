import {useState} from 'react'
type Rows=Record<string,unknown>[]
export async function reportBook(name:string,groups:Record<string,Rows>){
 const {Workbook}=await import('exceljs')
 const book=new Workbook()
 for(const [label,rows] of Object.entries(groups)){
  const sheet=book.addWorksheet(label,{views:[{state:'frozen',ySplit:2}]})
  const keys=Array.from(new Set(rows.flatMap(r=>Object.keys(r))))
  sheet.addRow([name+' · '+label])
  if(!keys.length){sheet.getColumn(1).width=52;sheet.addRow(['No records in this period']);continue}
  if(keys.length>1)sheet.mergeCells(1,1,1,keys.length)
  sheet.addRow(keys.map(k=>k.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase())))
  for(const row of rows)sheet.addRow(keys.map(k=>typeof row[k]==='number'?row[k]:String(row[k]??'')))
  keys.forEach((k,i)=>{sheet.getColumn(i+1).width=Math.max(i===0?35:18,Math.min(48,k.length+6))})
  sheet.autoFilter={from:{row:2,column:1},to:{row:2,column:keys.length}}
  for(const i of [1,2])sheet.getRow(i).eachCell(c=>{c.font={bold:true,color:{argb:'FFFFFFFF'}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:i===1?'FF102849':'FF2355AB'}}})
 }
 return book.xlsx.writeBuffer()
}
export function Batch135Excel({name,groups}:{name:string;groups?:Record<string,Rows>}){
 const [busy,set]=useState(false),[error,fail]=useState(false)
 async function save(){
  if(!groups)return
  set(true);fail(false)
  try{
   const buf=await reportBook(name,groups)
   const a=document.createElement('a')
   a.href=URL.createObjectURL(new Blob([buf],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))
   a.download=name+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }catch{fail(true)}finally{set(false)}
 }
 return <><button type="button" className="btn-secondary" disabled={!groups||busy} onClick={()=>void save()}>{busy?'Preparing…':'Export Excel'}</button>{error&&<span role="alert">Excel export failed. Retry after refreshing.</span>}</>
}
