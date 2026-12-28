const root = require('node:path').resolve(__dirname, '../../frontend/sap-b1-web');
const esbuild = require(root + '/node_modules/esbuild');
const { chromium } = require(root + '/../../e2e/node_modules/playwright');
const assert = require('node:assert/strict');
(async () => {
  const b = await esbuild.build({
    absWorkingDir: root, bundle: true, write: false, jsx: 'automatic',
    stdin: { resolveDir: root, loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import {MemoryRouter} from 'react-router-dom';
      import Action from './src/components/create/ErpMasterAction';
      createRoot(document.getElementById('app')).render(<MemoryRouter><Action doctype="Customer" module="Sales" permission="Sales" fallback={<span>Fallback</span>}/></MemoryRouter>);
    ` },
    plugins: [{ name: 'fixture', setup(b) {
      b.onResolve({ filter: /context\/AuthContext$|api\/erp$/ }, a => ({ path: a.path, namespace: 'fixture' }));
      b.onLoad({ filter: /.*/, namespace: 'fixture' }, a => ({ loader: 'js', contents: a.path.includes('AuthContext')
        ? 'export const useAuth=()=>({can:()=>true});'
        : "export const erp={site:async()=>({enabled:true,mode:'ReadOnly',modules:[{module:'Sales',read:true,create:false}]})}; export const canDo=(s,m,a)=>a==='read';" }));
    }}]
  });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="app"></div>');
    await page.addScriptTag({ content: b.outputFiles[0].text });
    assert.equal(await page.getByRole('link', { name: 'New Customer' }).getAttribute('href'), '/erp/docs/Customer/new');
    console.log('PASS: read-only ERPNext permits portal master draft navigation');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
