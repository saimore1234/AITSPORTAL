/** Which portal module owns each AITS Portal DocType, its list title, and where Create ▼ for portal drafts leads. Mirrors the backend whitelist. */
export type ErpModuleKey = 'CRM' | 'Sales' | 'Purchasing' | 'Inventory' | 'Accounting' | 'Manufacturing' | 'FixedAssets';

export const ERP_DOCS: Record<ErpModuleKey, { shell: string; label: string; docs: string[] }> = {
  CRM: { shell: 'crm', label: 'CRM', docs: ['Lead', 'Opportunity', 'Prospect', 'Campaign', 'Contract'] },
  Sales: { shell: 'sales', label: 'Sales', docs: ['Customer', 'Quotation', 'Sales Order', 'Delivery Note', 'Sales Invoice', 'Payment Request', 'Price List', 'Item Price', 'Sales Person', 'Territory', 'Customer Group', 'Blanket Order'] },
  Purchasing: { shell: 'purchase', label: 'Purchasing', docs: ['Supplier', 'Material Request', 'Request for Quotation', 'Supplier Quotation', 'Purchase Order', 'Purchase Receipt', 'Purchase Invoice', 'Supplier Group', 'Subcontracting Order'] },
  Inventory: { shell: 'inventory', label: 'Inventory', docs: ['Item', 'Item Group', 'Warehouse', 'Brand', 'UOM', 'Stock Entry', 'Stock Reconciliation', 'Batch', 'Serial No', 'Quality Inspection', 'Landed Cost Voucher', 'Item Attribute', 'Item Tax Template', 'Stock Entry Type', 'Quality Inspection Template'] },
  Accounting: { shell: 'finance', label: 'Accounting', docs: ['Payment Entry', 'Journal Entry', 'Account', 'Cost Center', 'Fiscal Year', 'Mode of Payment', 'Bank Account', 'Budget'] },
  Manufacturing: { shell: 'ppc', label: 'Manufacturing', docs: ['BOM', 'Work Order', 'Job Card', 'Production Plan', 'Workstation', 'Operation', 'Routing'] },
  FixedAssets: { shell: 'finance', label: 'Fixed Assets', docs: ['Asset', 'Asset Category', 'Asset Movement', 'Asset Maintenance', 'Asset Repair', 'Asset Value Adjustment', 'Location'] },
};

export function moduleOfDoctype(doctype: string): ErpModuleKey | undefined {
  return (Object.keys(ERP_DOCS) as ErpModuleKey[]).find((m) => ERP_DOCS[m].docs.some((d) => d.toLowerCase() === doctype.toLowerCase()));
}

export const erpListPath = (doctype: string) => `/erp/docs/${encodeURIComponent(doctype)}`;
export const erpDocPath = (doctype: string, name: string) => `/erp/docs/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`;
export const erpNewPath = (doctype: string, q = '') => `/erp/docs/${encodeURIComponent(doctype)}/new${q}`;

/** "Open in AITS Portal": Frappe route for a document. */
export const erpUrl = (origin: string, doctype: string, name: string) => `${origin}/app/${doctype.toLowerCase().replace(/ /g, '-')}/${encodeURIComponent(name)}`;

/** Create ▼ choices for a portal (SAP-shaped) draft: the next documents in the chain, using the existing Create screens (they carry the source reference). */
export const NEXT_DRAFTS: Record<string, { label: string; kind: string }[]> = {
  'sales:quotations': [{ label: 'Sales Order', kind: 'orders' }],
  'sales:orders': [{ label: 'Delivery Note', kind: 'deliveries' }, { label: 'Sales Invoice', kind: 'invoices' }],
  'sales:deliveries': [{ label: 'Sales Invoice', kind: 'invoices' }],
  'sales:invoices': [{ label: 'Credit Note', kind: 'credit-memos' }],
  'purchase:requests': [{ label: 'Supplier Quotation', kind: 'quotations' }, { label: 'Purchase Order', kind: 'orders' }],
  'purchase:quotations': [{ label: 'Purchase Order', kind: 'orders' }],
  'purchase:orders': [{ label: 'Purchase Receipt', kind: 'grpo' }, { label: 'Purchase Invoice', kind: 'invoices' }],
  'purchase:grpo': [{ label: 'Purchase Invoice', kind: 'invoices' }],
  'purchase:invoices': [{ label: 'Debit Note', kind: 'credit-memos' }],
};

/** Which tab a section of an Document form belongs to (AITS Portal keeps these in sections; we group them into the standard tabs). */
export function tabOfSection(section: string): 'details' | 'address' | 'terms' | 'accounting' | 'more' {
  const s = section.toLowerCase();
  if (/address|contact|billing|shipping|delivery to|dispatch/.test(s)) return 'address';
  if (/terms|condition|print|letter/.test(s)) return 'terms';
  if (/account|cost|project|dimension|currency|price list|tax|discount|payment|finance|gst|tds/.test(s)) return 'accounting';
  if (/more|additional|other|info|source|campaign|status|reference/.test(s)) return 'more';
  return 'details';
}
