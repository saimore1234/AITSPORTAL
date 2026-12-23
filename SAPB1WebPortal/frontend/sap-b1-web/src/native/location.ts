import { Capacitor, registerPlugin } from '@capacitor/core'

type Point = {latitude:number; longitude:number}
const native = registerPlugin<{reverse(point:Point):Promise<{address:string}>}>('SiteAddress')

export function locateDevice(){
  return new Promise<GeolocationCoordinates>((resolve,reject)=>{
    if(!window.isSecureContext) return reject(new Error('Location requires HTTPS. Open the secure portal.'))
    if(!navigator.geolocation) return reject(new Error('This device does not support location.'))
    navigator.geolocation.getCurrentPosition(p=>resolve(p.coords),e=>reject(new Error(
      e.code===1?'Location denied. Allow location access in app or browser settings.':
      e.code===3?'Location timed out. Move outdoors and retry.':'Location unavailable. Check your device location settings.'
    )),{enableHighAccuracy:true,timeout:20000,maximumAge:0})
  })
}

export async function reverseAddress(point:Point){
  if(Capacitor.getPlatform()==='android') return (await native.reverse(point)).address
  const endpoint=import.meta.env.VITE_REVERSE_GEOCODE_URL
  if(!endpoint) return ''
  const url=new URL(endpoint,location.origin)
  url.searchParams.set('lat',String(point.latitude))
  url.searchParams.set('lon',String(point.longitude))
  url.searchParams.set('format','json')
  const response=await fetch(url,{signal:AbortSignal.timeout(8000)})
  return response.ok ? String((await response.json()).display_name || '') : ''
}
