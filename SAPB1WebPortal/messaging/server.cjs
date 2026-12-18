// Loopback-only bridge. No browser CORS, public routes, session exports or message logs.
const http=require('node:http'), fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto')
const {Client,LocalAuth}=require('whatsapp-web.js'), QR=require('qrcode')
const {parsePhoneNumberFromString}=require('libphonenumber-js/max')
const secret=process.env.AITS_WA_SECRET, root=path.join(process.env.LOCALAPPDATA,'AITS-WhatsApp')
if(!secret||secret.length<40)throw Error('Use Start-WhatsAppDemo.ps1')
fs.mkdirSync(root,{recursive:true})
const mode=process.env.AITS_WA_MODE
const phone=s=>{if(!/^\+[1-9]\d{7,14}$/.test(s))return '';const n=parsePhoneNumberFromString(s);return n?.isValid()&&n.number===s?s:''}
const allowed=new Set((process.env.AITS_WA_ALLOW||'').split(',').map(phone).filter(Boolean))
let client,qr='',state='Disconnected',account='',automatic=false,attempts=0,timer,active=false
const seen=path.join(root,'receipts')
fs.mkdirSync(seen,{recursive:true})
async function stop(){
 clearTimeout(timer);active=false;automatic=false;state='Disconnected';qr=account=''
 const old=client;client=null
 if(old)await old.destroy().catch(()=>{})
}
async function connect(){
 if(client||state==='Connecting')return
 active=true;state='Connecting'
 const c=client=new Client({authStrategy:new LocalAuth({dataPath:process.env.AITS_WA_SESSION||path.join(root,'session')}),puppeteer:{headless:true,executablePath:process.env.AITS_BROWSER},authTimeoutMs:90000})
 const lost=async()=>{
  if(client!==c)return
  client=null;state='Disconnected';account=qr='';automatic=false
  await c.destroy().catch(()=>{})
  if(active&&attempts++<3)timer=setTimeout(connect,15000)
 }
 c.on('qr',async value=>{console.error(new Date().toISOString(),'qr event');const image=await QR.toDataURL(value,{width:280,margin:3});if(client===c&&state==='Connecting')qr=image})
 c.on('authenticated',()=>{if(c===client)qr=''})
 c.on('ready',()=>{if(client===c){account=c.info.pushname+' Â· â€¢â€¢â€¢â€¢ '+c.info.wid.user.slice(-4);state='Connected';attempts=0;qr=''}})
 c.on('auth_failure',m=>{console.error('auth_failure',String(m).slice(0,200));lost()});c.on('disconnected',m=>{console.error('disconnected',String(m).slice(0,200));lost()})
 c.initialize().catch(e=>{console.error('init failed',String(e).slice(0,300));lost()})
}
const status=()=>({state,account,automatic,mode,qr,allowed:[...allowed].map(x=>'â€¢â€¢â€¢â€¢ '+x.slice(-4))})
let chain=Promise.resolve()
async function send(d){
 const number=phone(d.phone)
 if(!number||!allowed.has(number))return {status:'Blocked'}
 if(mode!=='WHATSAPP_WEB'||(!automatic&&!d.test))return {status:'Paused'}
 if(state!=='Connected'||!client)return {status:'Failed'}
 if(Date.now()>d.deadline)return {status:'Expired'}
 const file=path.join(seen,crypto.createHash('sha256').update(d.id).digest('hex'))
 if(fs.existsSync(file))return {status:fs.readFileSync(file,'utf8')||'Unconfirmed'}
 const target=await client.getNumberId(number.slice(1)).catch(()=>null)
 if(!target)return {status:'Failed'}
 if(Date.now()>d.deadline||!client||(!automatic&&!d.test))return {status:'Expired'}
 fs.writeFileSync(file,'Unconfirmed',{flag:'wx'})
 try{
  const message=await client.sendMessage(target._serialized,d.text,{linkPreview:false,sendSeen:false})
  if(message?.id)fs.writeFileSync(file,'Sent')
 }catch{}
 return {status:fs.readFileSync(file,'utf8')}
}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store')
 if(req.method!=='POST'||req.headers.origin||req.headers.authorization!=='Bearer '+secret){res.writeHead(403);return res.end('{}')}
 try{
  let body='';for await(const chunk of req.setEncoding('utf8')){body+=chunk;if(body.length>32000)throw Error()}
  const d=JSON.parse(body)
  switch(req.url){
   case '/status':break
   case '/connect':attempts=0;await connect();break
   case '/disconnect':await stop();break
   case '/allow':allowed.clear();for(const x of Array.isArray(d.phones)?d.phones.slice(0,50):[]){const n=phone(x);if(n)allowed.add(n)};if(!allowed.size)automatic=false;break
   case '/toggle':automatic=!!d.enabled&&state==='Connected'&&mode==='WHATSAPP_WEB'&&allowed.size>0;break
   case '/send':{
    const job=chain.then(()=>send(d));chain=job.catch(()=>{})
    return res.end(JSON.stringify(await job))
   }
   default:throw Error()
  }
  res.end(JSON.stringify(status()))
 }catch{res.writeHead(400);res.end('{}')}
})
const port=Number(process.env.AITS_WA_PORT)||5279
server.listen(port,'127.0.0.1',()=>console.log('AITS messaging ready on loopback port '+port+'. Automatic sending OFF.'))
process.on('SIGINT',async()=>{await stop();process.exit()})
if(mode==='WHATSAPP_WEB')connect().catch(()=>{state='Disconnected'})

