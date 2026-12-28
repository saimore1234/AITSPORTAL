const root = require('node:path').resolve(__dirname, '../../frontend/sap-b1-web');
const esbuild = require(root + '/node_modules/esbuild');
const {chromium} = require(root + '/../../e2e/node_modules/playwright');
const assert = require('node:assert/strict');
(async () => {
  const build = await esbuild.build({
    absWorkingDir: root, write:false, bundle:true, jsx:'automatic', loader:{'.css':'empty'},
    stdin:{resolveDir:root,loader:'tsx',contents:`
      import {useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {PaymentAllocation} from './src/features/erpmod/PaymentAllocation';
      function Test(){
        const [v,set]=useState({payment_type:'Pay',party_type:'Supplier',party:'A',paid_amount:1000,received_amount:100,
          party_account_currency:'USD',references:[{reference_name:'OLD',allocated_amount:20}]});
        return <><button onClick={()=>set(x=>({...x,party:'B'}))}>Change party</button>
          <PaymentAllocation vals={v} rows={v.references} readOnly={false} setVal={(k,val)=>set(x=>({...x,[k]:val}))}/>
          <pre data-testid="state">{JSON.stringify(v.references)}</pre></>;
      }
      createRoot(document.getElementById('app')).render(<Test/>);`},
    plugins:[{name:'fixture',setup(b){
      b.onResolve({filter:/api\/erp$/},a=>({path:a.path,namespace:'fixture'}));
      b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'js',contents:`
        export const erpError=()=> 'failed';
        export const insights={outstanding:async(_type,party)=>{
          await new Promise(r=>setTimeout(r,150));
          return {rows:[{name:party+'-INV',type:'Purchase Invoice',date:'2026-01-01',dueDate:'2026-01-02',total:200,outstanding:200,currency:'USD'},
            {name:party+'-EUR',type:'Purchase Invoice',date:'2026-01-01',dueDate:'2026-01-02',total:50,outstanding:50,currency:'EUR'}]};
        }};`}));
    }}]
  });
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    const page=await browser.newPage();
    await page.setContent('<div id="app"></div>');
    await page.addScriptTag({content:build.outputFiles[0].text});
    await page.getByRole('button',{name:/Get outstanding/}).click();
    await page.getByRole('spinbutton',{name:'Allocate to A-INV'}).fill('200');
    const read=async()=>JSON.parse(await page.getByTestId('state').textContent());
    let rows=await read();
    assert.equal(rows.find(r=>r.reference_name==='OLD').allocated_amount,20);
    assert.equal(rows.find(r=>r.reference_name==='A-INV').allocated_amount,80);
    assert.equal(await page.getByRole('spinbutton',{name:'Allocate to A-EUR'}).count(),0);
    await page.getByRole('button',{name:'Change party'}).click();
    assert.deepEqual(await read(),[]);
    await page.getByRole('button',{name:/Get outstanding/}).click();
    await page.getByRole('spinbutton',{name:'Allocate to B-INV'}).waitFor();
    assert.equal(await page.getByRole('spinbutton',{name:'Allocate to A-INV'}).count(),0);
    console.log('PASS: outgoing party currency amount, allocation cap, preserved references, party change and currency filtering');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});

