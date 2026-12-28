import { open, OUT, BASE } from '../erp/lib.mjs';
const inv = 'dashboard items item-groups warehouse-tree warehouses uom item-prices price-lists batches serials stock-entries material-receipt material-issue material-transfer reconciliation quality stock-balance stock-ledger stock-ageing reorder'.split(' ');
const acc = 'dashboard chart-of-accounts cost-centres journals payments incoming outgoing bank-accounts bank-transactions bank-reconciliation general-ledger trial-balance profit-loss balance-sheet cash-flow receivable payable receivable-summary payable-summary gst-sales gst-purchase'.split(' ');
const list = [...inv.map(p => ['inventory', p]), ...acc.map(p => ['accounting', p])];
for (const [w, h, tag] of [[1366, 768, 'desktop'], [390, 844, 'mobile']]) {
  const { browser, page, issues } = await open({ width: w, height: h });
  let bad = 0;
  for (const [a, p] of list) {
    issues.length = 0;
    await page.goto(`${BASE}/erp/m/${a}/${p}`).catch(() => {}); await page.waitForTimeout(2600);
    const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    const rows = await page.locator('table tbody tr').count(); const cards = await page.locator('.erpm-card, [class*=kpi], [class*=chart]').count();
    const over = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    const err = /could not|failed|unavailable|something went wrong|not found|error/i.exec(body.slice(0, 3000));
    const flag = (!over || err || issues.some(i => /http 5|http 4/.test(i)));
    if (flag) { bad++; console.log(`${tag} ${a}/${p}: rows=${rows} overflow=${over ? 'no' : 'YES'} ${err ? 'TEXT:' + body.slice(Math.max(0, err.index - 40), err.index + 120) : ''} ${[...new Set(issues)].slice(0, 2).join(' | ').slice(0, 200)}`); }
    else console.log(`${tag} ${a}/${p}: ok rows=${rows}`);
  }
  console.log(tag, 'problem pages:', bad, 'of', list.length);
  await browser.close();
}
