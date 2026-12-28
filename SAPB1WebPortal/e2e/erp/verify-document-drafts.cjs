const root = require('node:path').resolve(__dirname, '../../frontend/sap-b1-web');
const esbuild = require(root + '/node_modules/esbuild');
const { chromium } = require(root + '/../../e2e/node_modules/playwright');
const assert = require('node:assert/strict');
(async () => {
  const b = await esbuild.build({ absWorkingDir: root, bundle: true, write: false, jsx: 'automatic',
    loader: { '.css': 'empty' }, define: { 'import.meta.env': '{}' },
    stdin: {resolveDir: root, loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import {MemoryRouter,Routes,Route} from 'react-router-dom';
      import Doc from './src/features/erpdoc/ErpDocument';
      createRoot(document.getElementById('app')).render(<MemoryRouter initialEntries={['/erp/docs/'+new URLSearchParams(location.search).get('dt')+'/new']}><Routes><Route path="/erp/docs/:doctype/:name" element={<Doc/>}/></Routes></MemoryRouter>);
    ` },
    plugins: [{name:'fixtures',setup(b) {
      b.onResolve({filter: /(?:api\/(client|erp)|context\/(AuthContext|ToastContext)|\.\/DocumentSidebar|\.\/Activity)$/},a=>({path:a.path,namespace:'fixture'}));
      b.onLoad({filter:/.*/,namespace:'fixture'},a=>{
        let contents;
        if(a.path.endsWith('AuthContext')) contents="export const useAuth=()=>({can:()=>true});";
        else if(a.path.endsWith('ToastContext')) contents="export const useToast=()=>({show:()=>{}});";
        else if(a.path.endsWith('DocumentSidebar')) contents="export const usePanel=()=>({}); export default ()=>null;";
        else if(a.path.endsWith('Activity')) contents="export default ()=>null;";
        else if(a.path.endsWith('/client')) contents="export const apiClient={get:async(url,opts)=>({data:{data:url.includes('stock-snapshot')?{actualQty:'7',valuationRate:'12',found:true}:{names:[]}}}),defaults:{baseURL:''}};";
        else contents=`
          export const canDo=(s,m,a)=>a==='read';
          export const insights={outstanding:async()=>[]};
          export const erpError=()=> 'fixture error';
          const f=(key,label,type='Data',table='',required=false)=>({key,label,type,table,required,options:'',default:'',dependsOn:'',section:'',readOnly:false,hidden:false,custom:false});
          export const erp={
            site:async()=>({enabled:true,mode:'ReadOnly',externalCompany:'TEST'}),
            meta:async dt=>({doctype:dt,unsupported:[],namingSeries:[],fields:dt==='Stock Reconciliation'
              ?[f('company','Company'),f('items','Items','Table','',true),f('item_code','Item code','Data','items',true),f('warehouse','Warehouse','Data','items',true),f('qty','Quantity','Float','items',true),f('current_qty','Current quantity','Float','items')]
              :[f('company','Company'),f('remarks','Remarks'),f('accounts','Accounts','Table'),f('account','Account','Data','accounts',true),f('debit','Debit','Currency','accounts')]}),
            saveLocal:async(kind,id,dt,fields)=>{globalThis.saved={kind,dt,fields};return {state:'Draft',syncId:1}},
            push:async()=>{globalThis.pushed=true;throw Error('forbidden')}
          };
        `;
        return {loader:'js',contents};
      });
    }}]
  });
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    for(const dt of ['Stock Reconciliation','Journal Entry']) {
      const page=await browser.newPage();
      await page.route('http://fixture.test/**',r=>r.fulfill({contentType:'text/html',body:'<div id="app"></div>'}));
      await page.goto('http://fixture.test/?'+new URLSearchParams({dt}));
      await page.addScriptTag({content:b.outputFiles[0].text});
      if(dt==='Stock Reconciliation') {
        await page.getByRole('button',{name:'Add row',exact:true}).click();
        await page.locator('[data-c="item_code"]').fill('TEST-ITEM');
        await page.locator('[data-c="warehouse"]').fill('TEST-WH');
        await page.locator('[data-c="qty"]').fill('12');
        await page.getByRole('button',{name:'Refresh current stock'}).click();
        await page.waitForFunction(()=>document.querySelector('[data-c="current_qty"]')?.value==='7');
      } else {
        await page.getByRole('button',{name:'Add row',exact:true}).click();
        await page.locator('[data-c="account"]').fill('TEST-ACCOUNT');
        await page.locator('[data-c="debit"]').fill('100');
      }
      await page.getByRole('button',{name:'Save draft'}).click();
      await page.waitForFunction(()=>globalThis.saved);
      const saved=await page.evaluate(()=>globalThis.saved);
      assert.equal(saved.dt,dt);
      assert.equal(saved.fields.company,'TEST');
      assert.equal(saved.fields[dt==='Stock Reconciliation'?'items':'accounts'].length,1);
      assert.equal(await page.evaluate(()=>!!globalThis.pushed),false);
      await page.close();
      console.log('PASS portal-only draft',dt);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
