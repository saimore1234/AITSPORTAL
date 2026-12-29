/** One table for every AITS Portal-backed module page, so navigation, routes and menu entries cannot drift apart. */
export type PageDef =
  | { kind: 'dashboard'; title: string }
  | { kind: 'list'; title: string; doctype: string; filters?: string[][] }
  | { kind: 'tree'; title: string; doctype: string }
  | { kind: 'bom'; title: string }
  | { kind: 'report'; title: string; report: string };
export type AreaKey = 'inventory' | 'accounting' | 'manufacturing' | 'assets';

export const AREAS: Record<AreaKey, { label: string; module: 'Inventory' | 'Accounting' | 'Manufacturing' | 'FixedAssets'; pages: Record<string, PageDef> }> = {
  inventory: {
    label: 'Inventory', module: 'Inventory', pages: {
      dashboard: { kind: 'dashboard', title: 'Inventory Dashboard' },
      items: { kind: 'list', title: 'Item Master', doctype: 'Item' },
      'item-groups': { kind: 'tree', title: 'Item Groups', doctype: 'Item Group' },
      brands: { kind: 'list', title: 'Brands', doctype: 'Brand' },
      'item-attributes': { kind: 'list', title: 'Item Attributes', doctype: 'Item Attribute' },
      'item-tax-templates': { kind: 'list', title: 'Item Tax Templates', doctype: 'Item Tax Template' },
      'stock-entry-types': { kind: 'list', title: 'Stock Entry Types', doctype: 'Stock Entry Type' },
      'quality-templates': { kind: 'list', title: 'Quality Inspection Templates', doctype: 'Quality Inspection Template' },
      'landed-cost': { kind: 'list', title: 'Landed Cost Vouchers', doctype: 'Landed Cost Voucher' },
      'material-requests': { kind: 'list', title: 'Material Requests', doctype: 'Material Request' },
      'warehouse-tree': { kind: 'tree', title: 'Warehouse Tree', doctype: 'Warehouse' },
      warehouses: { kind: 'list', title: 'Warehouses', doctype: 'Warehouse' },
      uom: { kind: 'list', title: 'Units of Measure', doctype: 'UOM' },
      'item-prices': { kind: 'list', title: 'Item Prices', doctype: 'Item Price' },
      'price-lists': { kind: 'list', title: 'Price Lists', doctype: 'Price List' },
      batches: { kind: 'list', title: 'Batches', doctype: 'Batch' },
      serials: { kind: 'list', title: 'Serial Numbers', doctype: 'Serial No' },
      'stock-entries': { kind: 'list', title: 'Stock Entries', doctype: 'Stock Entry' },
      'material-receipt': { kind: 'list', title: 'Material Receipts', doctype: 'Stock Entry', filters: [['stock_entry_type', '=', 'Material Receipt']] },
      'material-issue': { kind: 'list', title: 'Material Issues', doctype: 'Stock Entry', filters: [['stock_entry_type', '=', 'Material Issue']] },
      'material-transfer': { kind: 'list', title: 'Material Transfers', doctype: 'Stock Entry', filters: [['stock_entry_type', '=', 'Material Transfer']] },
      reconciliation: { kind: 'list', title: 'Stock Reconciliation', doctype: 'Stock Reconciliation' },
      quality: { kind: 'list', title: 'Quality Inspection', doctype: 'Quality Inspection' },
      'stock-balance': { kind: 'report', title: 'Stock Balance', report: 'stock-balance' },
      'stock-ledger': { kind: 'report', title: 'Stock Ledger', report: 'stock-ledger' },
      'stock-ageing': { kind: 'report', title: 'Stock Ageing', report: 'stock-ageing' },
      'stock-projected': { kind: 'report', title: 'Stock Projected Quantity', report: 'stock-projected' },
      'item-shortage': { kind: 'report', title: 'Item Shortage', report: 'item-shortage' },
      reorder: { kind: 'report', title: 'Reorder Management', report: 'stock-projected' },
    },
  },
  accounting: {
    label: 'Accounting', module: 'Accounting', pages: {
      dashboard: { kind: 'dashboard', title: 'Accounting Dashboard' },
      'chart-of-accounts': { kind: 'tree', title: 'Chart of Accounts', doctype: 'Account' },
      'cost-centres': { kind: 'tree', title: 'Cost Centres', doctype: 'Cost Center' },
      journals: { kind: 'list', title: 'Journal Entries', doctype: 'Journal Entry' },
      payments: { kind: 'list', title: 'Payment Entries', doctype: 'Payment Entry' },
      incoming: { kind: 'list', title: 'Incoming Payments', doctype: 'Payment Entry', filters: [['payment_type', '=', 'Receive']] },
      outgoing: { kind: 'list', title: 'Outgoing Payments', doctype: 'Payment Entry', filters: [['payment_type', '=', 'Pay']] },
      'bank-accounts': { kind: 'list', title: 'Bank Accounts', doctype: 'Bank Account' },
      'bank-transactions': { kind: 'list', title: 'Bank Transactions', doctype: 'Bank Transaction' },
      'bank-reconciliation': { kind: 'report', title: 'Bank Reconciliation', report: 'bank-reconciliation' },
      'general-ledger': { kind: 'report', title: 'General Ledger', report: 'general-ledger' },
      'trial-balance': { kind: 'report', title: 'Trial Balance', report: 'trial-balance' },
      'profit-loss': { kind: 'report', title: 'Profit and Loss', report: 'profit-loss' },
      'balance-sheet': { kind: 'report', title: 'Balance Sheet', report: 'balance-sheet' },
      'cash-flow': { kind: 'report', title: 'Cash Flow', report: 'cash-flow' },
      receivable: { kind: 'report', title: 'Accounts Receivable', report: 'receivable' },
      payable: { kind: 'report', title: 'Accounts Payable', report: 'payable' },
      'receivable-summary': { kind: 'report', title: 'Customer Ledger Summary', report: 'receivable-summary' },
      'payable-summary': { kind: 'report', title: 'Supplier Ledger Summary', report: 'payable-summary' },
      'gst-sales': { kind: 'report', title: 'GST Sales Register', report: 'gst-sales' },
      'gst-purchase': { kind: 'report', title: 'GST Purchase Register', report: 'gst-purchase' },
    },
  },
  manufacturing: {
    label: 'Manufacturing', module: 'Manufacturing', pages: {
      dashboard: { kind: 'dashboard', title: 'Manufacturing Dashboard' },
      boms: { kind: 'list', title: 'Bills of Material', doctype: 'BOM' },
      'bom-tree': { kind: 'bom', title: 'BOM Explorer (multi-level)' },
      operations: { kind: 'list', title: 'Operations', doctype: 'Operation' },
      routings: { kind: 'list', title: 'Routing', doctype: 'Routing' },
      workstations: { kind: 'list', title: 'Workstations', doctype: 'Workstation' },
      'production-plans': { kind: 'list', title: 'Production Plans', doctype: 'Production Plan' },
      'work-orders': { kind: 'list', title: 'Work Orders', doctype: 'Work Order' },
      'job-cards': { kind: 'list', title: 'Job Cards', doctype: 'Job Card' },
      'material-consumption': { kind: 'list', title: 'Material Consumption', doctype: 'Stock Entry', filters: [['stock_entry_type', '=', 'Material Consumption for Manufacture']] },
      'finished-goods': { kind: 'list', title: 'Finished Goods Receipt', doctype: 'Stock Entry', filters: [['stock_entry_type', '=', 'Manufacture']] },
      subcontracting: { kind: 'list', title: 'Subcontracting', doctype: 'Subcontracting Order' },
      'planning-report': { kind: 'report', title: 'Material Requirement Planning', report: 'production-planning' },
      'work-order-summary': { kind: 'report', title: 'Work Order Summary', report: 'work-order-summary' },
      'job-card-summary': { kind: 'report', title: 'Job Card Summary', report: 'job-card-summary' },
      'bom-stock': { kind: 'report', title: 'BOM Costing and Stock', report: 'bom-stock' },
      'production-analytics': { kind: 'report', title: 'Production Costing / Analytics', report: 'production-analytics' },
    },
  },
  assets: {
    label: 'Fixed Assets', module: 'FixedAssets', pages: {
      dashboard: { kind: 'dashboard', title: 'Fixed Assets Dashboard' },
      assets: { kind: 'list', title: 'Asset Master', doctype: 'Asset' },
      categories: { kind: 'list', title: 'Asset Categories', doctype: 'Asset Category' },
      locations: { kind: 'tree', title: 'Asset Locations', doctype: 'Location' },
      register: { kind: 'report', title: 'Asset Register', report: 'asset-register' },
      capitalization: { kind: 'list', title: 'Asset Capitalization', doctype: 'Asset Capitalization' },
      movements: { kind: 'list', title: 'Asset Movement / Assignment', doctype: 'Asset Movement' },
      maintenance: { kind: 'list', title: 'Asset Maintenance', doctype: 'Asset Maintenance' },
      repairs: { kind: 'list', title: 'Asset Repair', doctype: 'Asset Repair' },
      'value-adjustments': { kind: 'list', title: 'Asset Value Adjustment', doctype: 'Asset Value Adjustment' },
      'depreciation-ledger': { kind: 'report', title: 'Depreciation Schedule / Ledger', report: 'asset-depreciation-ledger' },
      'depreciation-balances': { kind: 'report', title: 'Depreciations and Balances', report: 'asset-depreciation-balances' },
      disposals: { kind: 'list', title: 'Asset Sale (Sales Invoices of assets)', doctype: 'Sales Invoice', filters: [['is_return', '=', '0']] },
    },
  },
};

export const areaPath = (area: AreaKey, page: string) => `/erp/m/${area}/${page}`;
