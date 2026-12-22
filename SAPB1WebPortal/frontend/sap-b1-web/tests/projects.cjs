// Run from frontend/sap-b1-web with node tests/projects.cjs
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const code = ts.transpileModule(fs.readFileSync('src/features/projects/catalog.ts','utf8'), {
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText
const catalog={}
new Function('exports',code)(catalog)
const {projectSections,summary}=catalog
const links=projectSections.flatMap(g=>g.links.map(l=>l.to))
assert.equal(new Set(links).size,15)
const shell=fs.readFileSync('src/layouts/shell/catalog.ts','utf8')
assert.match(shell,/label: 'Manufacturing'[\s\S]*key: 'projects'[\s\S]*key: 'service'/)
const row=(kind,status,extra)=>({kind,fields:{project:'1',name:'Test',status,...extra}})
const time={employee:'Alex',date:'2026-04-01',hours:'2',cost:'5',billing:'8',billable:'Yes'}
const rows=[
 row('time','Submitted',time),row('time','Billed',time),row('time','Draft',time),
 row('time','Submitted',{...time,billable:'No'}),
 row('stock','Issue',{quantity:'4',price:'3'}),row('stock','Return',{quantity:'1',price:'3'}),
 row('task','Open',{due:'2026-04-02'}),row('task','Completed',{due:'2026-04-01',completed:'2026-04-03'}),
 row('task','Cancelled',{due:'2026-04-01'})]
const run=k=>summary(k,rows,()=> 'Project A',String,'2026-04-05').lines
assert.deepEqual(run('daily')[0].slice(3),[3,6,4,'30','32'])
assert.deepEqual(run('billingSummary')[0],['Project A',6,'30','32','16','16','2'])
assert.deepEqual(run('inventory')[0].slice(4),[4,1,3,'9'])
assert.deepEqual(run('delayed').map(l=>l[6]),[3,2])
console.log('Project links and four report checks passed')
