const root = require('node:path').resolve(__dirname, '../../frontend/sap-b1-web');
const esbuild = require(root + '/node_modules/esbuild');
const { chromium } = require(root + '/../../e2e/node_modules/playwright');
const assert = require('node:assert/strict');
(async () => {
  const b = await esbuild.build({ absWorkingDir: root, bundle: true, write: false, jsx: 'automatic',
    loader: { '.css': 'empty' }, define: { 'import.meta.env': '{}' },
    stdin: { resolveDir: root, loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import {MemoryRouter} from 'react-router-dom';
      import DocumentCreate from './src/components/create/DocumentCreate';
      const area = new URLSearchParams(location.search).get('area');
      const kind = new URLSearchParams(location.search).get('kind');
      createRoot(document.getElementById('app')).render(<MemoryRouter initialEntries={['/' + area + '/' + kind + '/new?portalFrom=123']}><DocumentCreate module={area} kind={kind}/></MemoryRouter>);
    ` },
    plugins: [{name:'fixtures',setup(b) {
      b.onResolve({filter: /(?:api\/(client|erp|warehouses)|context\/(AuthContext|ToastContext))$/}, a => ({path:a.path,namespace:'fixture'}));
      b.onLoad({filter:/.*/,namespace:'fixture'}, a => {
        let contents;
        if (a.path.endsWith('AuthContext')) contents = "export const useAuth=()=>({can:()=>true});";
        else if (a.path.endsWith('ToastContext')) contents = "export const useToast=()=>({show:()=>{}});";
        else if (a.path.endsWith('warehouses')) contents = "export const getWarehouses=async()=>[];";
        else if (a.path.endsWith('/erp')) contents = `
          export const erp={draft:async id=>{
            globalThis.sourceId=id;
            const p=new URLSearchParams(location.search);
            return {area:p.get('area'),kind:p.get('source'),payload:{cardCode:'TEST-PARTY',cardName:'Test Party',
              lines:[{itemCode:'TEST-ITEM',quantity:2,unitPrice:4300,warehouseCode:'TEST-WH'}]}};
          }};
        `;
        else contents = `
          const response={data:{data:{items:[]},items:[],rows:[]}};
          export const apiClient={get:async()=>response,post:async()=>response,put:async()=>response,defaults:{baseURL:''}};
        `;
        return {loader:'js',contents};
      });
    }}] });
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    for(const [area,kind,source] of [
      ['sales','orders','quotations'],['sales','deliveries','orders'],['sales','invoices','deliveries'],
      ['purchase','grpo','orders'],['purchase','invoices','grpo']
    ]) {
      const page=await browser.newPage();
      await page.route('http://fixture.test/**',r=>r.fulfill({contentType:'text/html',body:'<div id="app"></div>'}));
      await page.goto('http://fixture.test/?'+new URLSearchParams({area,kind,source}));
      await page.addScriptTag({content:b.outputFiles.find(f=>f.path.endsWith('.js'))?.text || b.outputFiles[0].text});
      await page.getByText('Copied from portal draft #123.').waitFor({timeout:10000});
      assert.equal(await page.evaluate(()=>globalThis.sourceId),123);
      assert.match(await page.getByRole('button',{name:'Choose item for line 1'}).innerText(),/TEST-ITEM/);
      assert.equal(await page.getByLabel('Quantity line 1').inputValue(),'2');
      assert.equal(await page.getByLabel('Unit price line 1').inputValue(),'4300');
      await page.close();
      console.log('PASS',area,source,'→',kind);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
