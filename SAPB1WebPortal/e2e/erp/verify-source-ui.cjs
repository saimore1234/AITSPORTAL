const root = require('node:path').resolve(__dirname, '../../frontend/sap-b1-web');
const esbuild = require(root + '/node_modules/esbuild');
const { chromium } = require(root + '/../../e2e/node_modules/playwright');
const assert = require('node:assert/strict');

(async () => {
  const build = await esbuild.build({
    absWorkingDir: root, write: false, bundle: true, jsx: 'automatic',
    stdin: { resolveDir: root, loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import {MemoryRouter} from 'react-router-dom';
      import UnifiedList from './src/features/erpdoc/UnifiedList';
      import PortalSourceList from './src/components/create/PortalSourceList';
      createRoot(document.getElementById('app')).render(<MemoryRouter>
        <UnifiedList title="Sales Orders" area="sales" kind="orders" doctype="Sales Order" module="Sales" />
        <PortalSourceList doctype="Item" module="Inventory" portalRows={[{key:'P',number:'P-ITEM'}]}>
          <p>Existing portal table</p>
        </PortalSourceList>
        <PortalSourceList doctype="Customer" module="Denied" portalRows={[]}>
          <p>Portal without ERP access</p>
        </PortalSourceList>
        <PortalSourceList doctype="Broken" module="Sales" portalRows={[{key:'B',number:'P-BROKEN'}]}>
          <p>Portal with unavailable ERP</p>
        </PortalSourceList>
      </MemoryRouter>);` },
    loader: { '.css': 'empty' },
    plugins: [{ name: 'offline-fixtures', setup(b) {
      b.onResolve({ filter: /(?:api\/erp|api\/client)$/ }, a => ({ path: a.path, namespace: 'fixture' }));
      b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ loader: 'js', contents: `
        export const canDo=(_site,module)=>module!=='Denied', erpError=()=> 'unavailable';
        export const erp={
          site:async()=>({enabled:true,mode:'ReadOnly',modules:[]}),
          meta:async()=>({fields:[{key:'customer',table:''}]}),
          list:async(dt)=>{if(dt==='Broken')throw Error('offline');return {rows:[{fields:{name:dt==='Item'?'ERP-ITEM':'ERP-SO',customer:'Customer',modified:'2026-01-01'}}],more:false}}
        };
        export const apiClient={get:async()=>({data:[{id:1,kind:'orders',payload:'{"cardName":"Portal customer"}',createdAt:'2026-01-01'}]})};
      ` }));
    }}]
  });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setContent('<div id="app"></div>');
    await page.addScriptTag({ content: build.outputFiles[0].text });
    const checks = page.getByRole('checkbox', { name: 'Include ERPNext data' });
    await checks.nth(0).waitFor();
    await page.getByText('Draft #1').waitFor();
    assert.equal(await checks.nth(0).isChecked(), false);
    assert.equal(await page.getByText('ERP-SO').count(), 0);
    await checks.nth(0).check();
    await page.getByText('ERP-SO').waitFor();
    assert.equal(await page.getByText('Draft #1').count(), 1);
    await checks.nth(0).uncheck();
    await page.getByText('ERP-SO').waitFor({state:'hidden'});
    await page.getByText('Existing portal table').waitFor();
    await checks.nth(1).check();
    await page.getByText('ERP-ITEM').waitFor();
    await page.getByText('P-ITEM', {exact:true}).waitFor();
    assert.equal(await page.getByRole('link', {name:'ERP-ITEM'}).getAttribute('href'), '/erp/docs/Item/ERP-ITEM?readonly=1');
    await checks.nth(1).uncheck();
    await page.getByText('Existing portal table').waitFor();
    assert.equal(await checks.nth(2).isDisabled(), true);
    await page.getByText('Portal without ERP access').waitFor();
    await checks.nth(3).check();
    await page.getByRole('alert').filter({hasText:/ERPNext could not be loaded/}).waitFor();
    await page.getByText('P-BROKEN', {exact:true}).waitFor();
    await checks.nth(3).uncheck();
    await page.getByText('Portal with unavailable ERP').waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: Portal defaults, combined records, read-only links, permissions, ERP failure isolation and toggle restoration');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

