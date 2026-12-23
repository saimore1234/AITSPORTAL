import { apiClient } from './client';
import type { PrintDocumentType } from './print';

/** A built-in, plain print layout for every document type. It is used when no SAP Business One (Crystal) layout is available, and it also works for portal-only documents such as service invoices. */
const SOURCE: Record<PrintDocumentType, { path: string; title: string }> = {
  'purchase-request': { path: '/purchase/requests', title: 'Purchase Request' },
  'purchase-quotation': { path: '/purchase/quotations', title: 'Purchase Quotation' },
  'purchase-order': { path: '/purchase/orders', title: 'Purchase Order' },
  grpo: { path: '/purchase/grpo', title: 'Goods Receipt PO' },
  'ap-invoice': { path: '/purchase/invoices', title: 'A/P Invoice' },
  'ap-credit-memo': { path: '/purchase/credit-memos', title: 'A/P Credit Memo' },
  'sales-quotation': { path: '/sales/quotations', title: 'Sales Quotation' },
  'sales-order': { path: '/sales/orders', title: 'Sales Order' },
  delivery: { path: '/sales/deliveries', title: 'Delivery' },
  'ar-invoice': { path: '/sales/invoices', title: 'A/R Invoice' },
  'ar-credit-memo': { path: '/sales/credit-memos', title: 'A/R Credit Memo' },
  'production-order': { path: '/production/orders', title: 'Production Order' },
  'incoming-payment': { path: '/sales/payments', title: 'Incoming Payment' },
  'outgoing-payment': { path: '/purchase/payments', title: 'Outgoing Payment' }
};

type Rec = Record<string, unknown>;
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const first = (d: Rec, keys: string[]) => keys.map(k => d[k]).find(v => v !== undefined && v !== null && v !== '');
const day = (v: unknown) => { if (!v) return ''; const t = new Date(String(v)); return Number.isNaN(t.getTime()) ? String(v) : t.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
const money = (v: unknown, cur: unknown) => (typeof v === 'number' ? `${cur ? cur + ' ' : ''}${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '');

export async function basicLayoutHtml(type: PrintDocumentType, docEntry: number): Promise<string> {
  const src = SOURCE[type];
  const d = (await apiClient.get(`${src.path}/${docEntry}`)).data.data as Rec;
  const cur = d.currency;
  const number = first(d, ['docLabel', 'docNum', 'docEntry']);
  const party = first(d, ['customerName', 'vendorName', 'supplierName', 'cardName', 'requester', 'customerCode', 'vendorCode']);
  const partyCode = first(d, ['customerCode', 'vendorCode', 'supplierCode', 'cardCode']);
  const fields: [string, unknown][] = [
    ['Date', day(first(d, ['postingDate', 'documentDate', 'docDate', 'paymentDate', 'orderDate']))], ['Due date', day(d.dueDate)], ['Status', d.status], ['Payment status', d.paymentStatus],
    ['Reference', first(d, ['customerReference', 'vendorReference', 'partnerReference'])], ['Payment terms', d.paymentTerms], ['Sales employee', d.salesEmployee], ['Currency', cur], ['Remarks', d.remarks]
  ];
  const lines = Array.isArray(d.lines) ? (d.lines as Rec[]) : [];
  const totals: [string, unknown][] = [['Subtotal', d.subtotal], ['Discount', d.discount], ['Tax', d.tax], ['Total', first(d, ['grandTotal', 'total', 'amount'])], ['Paid', d.paid], ['Balance', d.balance]];
  const shownTotals = totals.filter(([, v]) => typeof v === 'number');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(src.title)} ${esc(number)}</title><style>
body{font:13px/1.45 Arial,Helvetica,sans-serif;color:#111;margin:28px}h1{font-size:20px;margin:0}small{color:#555}.top{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:14px}
table{border-collapse:collapse;width:100%;margin-top:12px}th,td{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left}th{background:#f2f2f2}td.n,th.n{text-align:right}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:4px 24px}.grid div b{display:inline-block;min-width:110px;color:#444}.tot{margin-left:auto;width:280px;margin-top:12px}.tot div{display:flex;justify-content:space-between;padding:3px 0}.tot .g{font-weight:700;border-top:2px solid #111}
.note{margin-top:22px;color:#777;font-size:11px}@media print{body{margin:10mm}}</style></head><body>
<div class="top"><div><h1>${esc(src.title)}</h1><small>AITS Portal</small></div><div style="text-align:right"><b>No. ${esc(number)}</b><br>${esc(day(first(d, ['postingDate', 'documentDate', 'docDate', 'paymentDate'])))}</div></div>
<div class="grid"><div><b>${esc(src.path.startsWith('/purchase') ? 'Vendor' : 'Customer')}</b> ${esc(party)}${partyCode && partyCode !== party ? ` (${esc(partyCode)})` : ''}</div>
${fields.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `<div><b>${esc(k)}</b> ${esc(v)}</div>`).join('')}</div>
${lines.length ? `<table><thead><tr><th>#</th><th>Item</th><th>Description</th><th class="n">Qty</th><th class="n">Price</th><th>Tax</th><th class="n">Line total</th></tr></thead><tbody>${lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(first(l, ['itemCode']))}</td><td>${esc(first(l, ['itemName', 'description', 'dscription']))}</td><td class="n">${esc(first(l, ['quantity']))}</td><td class="n">${esc(money(first(l, ['price', 'unitPrice']) as number, ''))}</td><td>${esc(first(l, ['taxCode']))}</td><td class="n">${esc(money(first(l, ['lineTotal', 'amount']) as number, ''))}</td></tr>`).join('')}</tbody></table>` : ''}
${shownTotals.length ? `<div class="tot">${shownTotals.map(([k, v]) => `<div class="${k === 'Total' ? 'g' : ''}"><span>${esc(k)}</span><span>${esc(money(v, cur))}</span></div>`).join('')}</div>` : ''}
<p class="note">Basic layout generated by AITS Portal${String(number).startsWith('TEST-') ? ' · TEST document, simulated, not posted to SAP' : ''}.</p>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`;
}
