// Local production bundle + API only. Tailscale Serve terminates HTTPS.
const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')
const base = path.join(__dirname, 'dist')
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.webp':'image/webp','.ico':'image/x-icon','.wasm':'application/wasm'}
if (!fs.existsSync(path.join(base,'index.html'))) throw Error('Build the web app first.')
http.createServer((req,res)=>{
 const fail=code=>{if(!res.headersSent)res.writeHead(code);res.end()}
 if(!req.url.startsWith('/') || req.url.startsWith('//'))return fail(400)
 let route
 try{route=decodeURIComponent(req.url.split('?')[0])}catch{return fail(400)}
 if(route.includes('\\')||route.includes(':')||route.includes('\0')||route.split('/').includes('..'))return fail(400)
 if(route==='/mobile-ready'){res.end('AITS mobile');return}
 if(route.startsWith('/api/')){
   const headers={...req.headers,host:'localhost:5122'}
   for(const key of Object.keys(headers))if(key.startsWith('tailscale-')||key.startsWith('x-forwarded-')||['forwarded','upgrade','connection'].includes(key))delete headers[key]
   const proxy=http.request({hostname:'127.0.0.1',port:5122,method:req.method,path:req.url,headers},response=>{
     res.writeHead(response.statusCode,{...response.headers,'cache-control':'no-store'})
     response.pipe(res)
   })
   proxy.on('error',()=>fail(502))
   req.on('aborted',()=>proxy.destroy())
   req.pipe(proxy)
   return
 }
 if(!['GET','HEAD'].includes(req.method))return fail(405)
 if(route==='/AITS-Portal.apk'){
   const apk=path.join(__dirname,'android/app/build/outputs/apk/debug/app-debug.apk')
   fs.stat(apk,(err,stat)=>{
     if(err||!stat.isFile())return fail(404)
     res.writeHead(200,{'Content-Type':'application/vnd.android.package-archive','Content-Disposition':'attachment; filename="AITS-Portal.apk"','Content-Length':stat.size,'Cache-Control':'no-store'})
     fs.createReadStream(apk).on('error',()=>res.destroy()).pipe(res)
   })
   return
 }
 const file=path.join(base,path.extname(route)?route:'index.html')
 const ext=path.extname(file)
 if(!file.startsWith(base+path.sep)||!types[ext])return fail(404)
 fs.stat(file,(err,stat)=>{
   if(err||!stat.isFile())return fail(404)
   res.writeHead(200,{'Content-Type':types[ext],'Content-Length':stat.size,'X-Content-Type-Options':'nosniff','Cache-Control':route.startsWith('/assets/')?'public,max-age=31536000,immutable':'no-cache'})
   if(req.method==='HEAD')return res.end()
   fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res)
 })
}).listen(5394,'127.0.0.1')
