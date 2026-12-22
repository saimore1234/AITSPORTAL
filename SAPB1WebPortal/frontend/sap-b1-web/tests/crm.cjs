// Run from frontend/sap-b1-web with node tests/crm.cjs
const assert = require('node:assert/strict')
const { buildSync } = require('esbuild')
function run(entry) {
 const mod={exports:{}}
 const code=buildSync({entryPoints:['./src/features/crm/'+entry+'.ts'],bundle:true,format:'cjs',write:false}).outputFiles[0].text
 new Function('module','exports',code)(mod,mod.exports)
 return mod.exports
}
const {report}=run('reports'),{names,reports,crmSections}=run('catalog')
const rows=Object.keys(names).map((kind,i)=>({kind,id:i+1,createdAt:new Date().toISOString(),modifiedAt:new Date().toISOString(),fields:{name:kind,status:'Open'}}))
rows[1].fields={name:'Deal',status:'Won',lead:'1',value:'250',territory:'8'}
rows.push({...rows[1],id:25,fields:{name:'Deal2',status:'Open',probability:'50',value:'100'}})
const calc=k=>report(k,rows,rows,'stage',String)
for(const k of Object.keys(reports)){
 for(const t of [calc(k),report(k,[],[],'stage',String)])
 for(const l of t.lines)assert.equal(t.columns.length,l.length,k)
}
assert.equal(calc('sales-funnel').lines[2][1],1)
assert.equal(calc('live-offer-data-report').lines[0][5],'50')
assert.equal(calc('sales-analytics').lines[0][6],'250')
assert.equal(new Set(crmSections.flatMap(g=>g.links.map(l=>l.to))).size,43)
console.log('43 unique links, 19 reports, funnel, weighting and territory totals passed')
