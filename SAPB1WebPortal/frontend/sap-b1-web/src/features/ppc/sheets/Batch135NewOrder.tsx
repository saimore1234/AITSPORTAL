import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiClient } from '../../../api/client'
import { usePermissions } from '../../../permissions/usePermissions'

interface Preview {
  quantity:number
  materials:{code:string;label:string;qty:number;unit:string}[]
  steps:string[]
}
const base='/ppc/b135/demo-orders'

export default function Batch135NewOrder(){
  const {canCreate}=usePermissions()
  const navigate=useNavigate()
  const [amount,setAmount]=useState('2900')
  const [preview,setPreview]=useState<Preview>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [key,setKey]=useState(()=>crypto.randomUUID())
  if(!canCreate)return null
  async function run(){
    setBusy(true);setError('')
    try{
      if(!preview){
        const {data}=await apiClient.get<Preview>(base+'/preview',{params:{quantity:amount}})
        if(!Array.isArray(data.materials)||!data.steps.length)throw Error()
        setPreview(data)
      }else{
        const {data}=await apiClient.post<{orderId:number}>(base,{quantity:preview.quantity,key})
        if(!data.orderId)throw Error()
        navigate('/ppc/work-orders/'+data.orderId+'?tab=Batch+135')
      }
    }catch(e){
      const msg=(e as {response?:{data?:unknown}}).response?.data
      setError(typeof msg==='string'&&msg.length<200?msg:'Check the demo API, BOM and your PPC permissions. Retry with the same quantity.')
    }finally{setBusy(false)}
  }
  return <details className="panel p-4">
    <summary className="cursor-pointer font-semibold">New portal demo work order</summary>
    <p className="my-2">TEST-AITS-135 · Revision 1 · Draft only. No SAP, stock or production posting.</p>
    <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();void run()}}>
      <label>Planned output (kg)<input className="ctl w-full" required type="number" min="0.001" max="100000" step="0.001" disabled={busy} value={amount} onChange={e=>{setPreview(undefined);setAmount(e.target.value);setKey(crypto.randomUUID())}}/></label>
      <button type="submit" className="btn-primary" disabled={busy}>{busy?'Working…':preview?'Create draft and '+preview.steps.length+' Job Cards':'Preview BOM'}</button>
    </form>
    {error&&<p role="alert" className="text-red-600">{error}</p>}
    {preview&&<div className="my-3 grid gap-4 sm:grid-cols-2"><div><b>Planned materials</b>
      {preview.materials.map(m=><p key={m.code}>{m.label} · {m.qty} {m.unit}</p>)}</div>
      <div><b>Provisional operations</b><p>{preview.steps.join(' → ')}</p></div></div>}
  </details>
}
