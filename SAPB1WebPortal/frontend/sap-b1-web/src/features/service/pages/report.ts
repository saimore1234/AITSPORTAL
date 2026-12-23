import { apiClient } from '../../../api/client'
import { isNative } from '../../../native/platform'
import { shareFile } from '../../../native/files'

export async function openReport(url:string, download=false) {
  const viewer = !download && !isNative ? window.open('', '_blank') : null
  if(viewer){viewer.opener=null;viewer.document.body.textContent='Preparing service report…'}
  try {
    const {data}=await apiClient.get<Blob>(url,{responseType:'blob'})
    if(await data.slice(0,5).text()!=='%PDF-') throw Error('Invalid report')
    const name='service-'+url.split('/').slice(-2,-1).join('')+'-'+Date.now()+'.pdf'
    if(await shareFile(name,data,'Open or save service report'))return
    const href=URL.createObjectURL(new Blob([data],{type:'application/pdf'}))
    if(viewer && !viewer.closed)viewer.location.replace(href)
    else {
      const a=document.createElement('a')
      a.href=href;a.download=name;a.click()
    }
    setTimeout(()=>URL.revokeObjectURL(href),300000)
  } catch(error){viewer?.close();throw error}
}
