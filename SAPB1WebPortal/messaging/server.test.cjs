// No external browser or network. Capture only the internal listener and substitute a test sender.
const test=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const {EventEmitter}=require('node:events')
test('allowlist, paused, disconnected, expiry, idempotency and uncertain outcomes',async()=>{
 const phone='+12025550141'
 let count=0, connected
 class Fake extends EventEmitter{
  constructor(){super();connected=this;this.info={wid:{user:'1234'}}}
  async initialize(){}
  async destroy(){}
  async getNumberId(){return {_serialized:'test'}}
  async sendMessage(){if(++count>1)throw Error();return {id:'ok'}}
 }
 const files=new Map()
 const modules={
  'node:http':{createServer:()=>({listen(){}})},
  'whatsapp-web.js':{Client:Fake,LocalAuth:class{}},
  'node:fs':{mkdirSync(){},existsSync:f=>files.has(f),writeFileSync:(f,t)=>files.set(f,t),readFileSync:f=>files.get(f)}
 }
 const ctx={process:{on(){},env:{LOCALAPPDATA:'test',AITS_WA_ALLOW:phone,AITS_WA_SECRET:'X'.repeat(45),AITS_WA_MODE:'WHATSAPP_WEB'}},require:n=>modules[n]||require(n),clearTimeout,setTimeout}
 vm.runInNewContext(fs.readFileSync(__dirname+'/server.cjs','utf8'),ctx)
 const send=(params={})=>ctx.send({phone,id:'a',deadline:Date.now()+5000,...params}).then(x=>x.status)
 assert.equal(await send({phone:'+123'}),'Blocked')
 assert.equal(await send({phone:'+12025550140'}),'Blocked')
 assert.equal(await send(),'Paused')
 assert.equal(await send({test:true}),'Failed')
 connected.emit('ready')
 vm.runInNewContext('automatic=true',ctx)
 assert.equal(await send({deadline:1}),'Expired')
 assert.equal(await send(),'Sent')
 assert.equal(await send(),'Sent')
 assert.equal(count,1)
 assert.equal(await send({id:'b'}),'Unconfirmed')
 assert.equal(await send({id:'b'}),'Unconfirmed')
 assert.equal(count,2)
})
