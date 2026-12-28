import { Suspense, type ComponentType } from 'react';
import UnifiedList, { type UnifiedProps } from './UnifiedList';

const wrap = (cfg: Omit<UnifiedProps, 'sap'>, Sap?: ComponentType) => function Unified() {
  return <UnifiedList {...cfg} sap={Sap ? <Suspense fallback={null}><Sap /></Suspense> : undefined} />;
};
export const unified = {
  salesQuotations: (S: ComponentType) => wrap({ title: 'Sales Quotations', area: 'sales', kind: 'quotations', doctype: 'Quotation', module: 'Sales', newTo: '/sales/quotations/new', newLabel: 'New Quotation' }, S),
  salesOrders: (S: ComponentType) => wrap({ title: 'Sales Orders', area: 'sales', kind: 'orders', doctype: 'Sales Order', module: 'Sales', newTo: '/sales/orders/new', newLabel: 'New Sales Order' }, S),
  salesDeliveries: (S: ComponentType) => wrap({ title: 'Deliveries', area: 'sales', kind: 'deliveries', doctype: 'Delivery Note', module: 'Sales', newTo: '/sales/deliveries/new', newLabel: 'New Delivery' }, S),
  salesInvoices: (S: ComponentType) => wrap({ title: 'A/R Invoices', area: 'sales', kind: 'invoices', doctype: 'Sales Invoice', module: 'Sales', baseFilters: [['is_return', '=', '0']], newTo: '/sales/invoices/new', newLabel: 'New Invoice' }, S),
  salesCredit: (S: ComponentType) => wrap({ title: 'A/R Credit Memos (Sales Returns)', area: 'sales', kind: 'credit-memos', doctype: 'Sales Invoice', module: 'Sales', baseFilters: [['is_return', '=', '1']], newTo: '/sales/credit-memos/new', newLabel: 'New Credit Note' }, S),
  salesPayments: (S: ComponentType) => wrap({ title: 'Incoming Payments', area: 'sales', doctype: 'Payment Entry', module: 'Sales', baseFilters: [['payment_type', '=', 'Receive']], newTo: '/erp/docs/Payment%20Entry/new?type=Receive', newLabel: 'New Incoming Payment' }, S),
  purchRequests: (S: ComponentType) => wrap({ title: 'Purchase Requests', area: 'purchase', kind: 'requests', doctype: 'Material Request', module: 'Purchasing', baseFilters: [['material_request_type', '=', 'Purchase']], newTo: '/purchase/requests/new', newLabel: 'New Purchase Request' }, S),
  purchQuotations: (S: ComponentType) => wrap({ title: 'Purchase Quotations', area: 'purchase', kind: 'quotations', doctype: 'Supplier Quotation', module: 'Purchasing', newTo: '/purchase/quotations/new', newLabel: 'New Quotation' }, S),
  purchOrders: (S: ComponentType) => wrap({ title: 'Purchase Orders', area: 'purchase', kind: 'orders', doctype: 'Purchase Order', module: 'Purchasing', newTo: '/purchase/orders/new', newLabel: 'New Purchase Order' }, S),
  purchGrpo: (S: ComponentType) => wrap({ title: 'Goods Receipts (GRPO)', area: 'purchase', kind: 'grpo', doctype: 'Purchase Receipt', module: 'Purchasing', newTo: '/purchase/grpo/new', newLabel: 'New Receipt' }, S),
  purchInvoices: (S: ComponentType) => wrap({ title: 'A/P Invoices', area: 'purchase', kind: 'invoices', doctype: 'Purchase Invoice', module: 'Purchasing', baseFilters: [['is_return', '=', '0']], newTo: '/purchase/invoices/new', newLabel: 'New Invoice' }, S),
  purchCredit: (S: ComponentType) => wrap({ title: 'A/P Credit Memos (Purchase Returns)', area: 'purchase', kind: 'credit-memos', doctype: 'Purchase Invoice', module: 'Purchasing', baseFilters: [['is_return', '=', '1']], newTo: '/purchase/credit-memos/new', newLabel: 'New Debit Note' }, S),
  purchPayments: (S: ComponentType) => wrap({ title: 'Outgoing Payments', area: 'purchase', doctype: 'Payment Entry', module: 'Purchasing', baseFilters: [['payment_type', '=', 'Pay']], newTo: '/erp/docs/Payment%20Entry/new?type=Pay', newLabel: 'New Outgoing Payment' }, S),
};
