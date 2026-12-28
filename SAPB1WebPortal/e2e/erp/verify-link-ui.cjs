const root=require('node:path').resolve(__dirname,'../../frontend/sap-b1-web');
const esbuild=require(root+'/node_modules/esbuild');
const {chromium}=require(root+'/../../e2e/node_modules/playwright');
const assert=require('node:assert/strict');
(async()=>{
  const b=await esbuild.build({absWorkingDir:root,bundle:true,write:false,jsx:'automatic',stdin:{resolveDir:root,loader:'tsx',contents:`
    import {useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import FieldInput from './src/features/erpdoc/FieldInput';
    function App(){
      const [v,set]=useState('');
      return <FieldInput parentType="Customer" f={{key:'country',table:'',label:'Country',type:'Link',options:'Country'}} value={v} onChange={set}/>;
    }
    createRoot(document.getElementById('app')).render(<App/>);`},
    plugins:[{name:'fixture',setup(b){
      b.onResolve({filter:/api\/(client|erp)$/},a=>({path:a.path,namespace:'fixture'}));
      b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'js',contents:`
        export const erp={list:async()=>({rows:[]})};
        export const apiClient={get:async(url,{params})=>{
          globalThis.lastLookup={url,...params};
          if(params.q==='fail')throw Error('offline');
          return {data:{data:{names:params.q==='Ind'?['India']:['United States']}}};
        }};
      `}));
    }}]});
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    const page=await browser.newPage();
    await page.setContent('<div id="app"></div>');
    await page.addScriptTag({content:b.outputFiles[0].text});
    const input=page.getByLabel('Country');
    await input.fill('Ind');
    await page.waitForFunction(()=>document.querySelector('datalist option[value="India"]'));
    assert.deepEqual(await page.evaluate(()=>globalThis.lastLookup),{url:'/erp/link-options',parent:'Customer',field:'country',table:'',q:'Ind'});
    await input.fill('fail');
    await page.getByText('Suggestions unavailable. Enter the exact ERPNext name.').waitFor();
    console.log('PASS: scoped link lookup, suggestions and offline fallback');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});

