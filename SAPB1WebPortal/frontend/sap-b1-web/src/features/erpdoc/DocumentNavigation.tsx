import './DocumentNavigation.css';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import type { Meta } from '../../api/erp';
import { erpDocPath, erpListPath, moduleOfDoctype } from './erpModules';

const references: Record<string, string> = {
  quotation: 'Quotation', quotation_no: 'Quotation', sales_order: 'Sales Order', against_sales_order: 'Sales Order',
  delivery_note: 'Delivery Note', sales_invoice: 'Sales Invoice', against_sales_invoice: 'Sales Invoice',
  material_request: 'Material Request', purchase_order: 'Purchase Order', purchase_receipt: 'Purchase Receipt',
  supplier_quotation: 'Supplier Quotation', purchase_invoice: 'Purchase Invoice',
  work_order: 'Work Order', job_card: 'Job Card', bom_no: 'BOM', bom: 'BOM', production_plan: 'Production Plan',
  return_against: '', amended_from: '',
};
const documentTypes = new Set(['Lead','Opportunity','Quotation','Sales Order','Delivery Note','Sales Invoice',
  'Material Request','Request for Quotation','Supplier Quotation','Purchase Order','Purchase Receipt','Purchase Invoice',
  'Payment Entry','Journal Entry','Stock Entry','Stock Reconciliation','BOM','Work Order','Job Card','Production Plan',
  'Quality Inspection','Landed Cost Voucher','Asset','Asset Movement','Asset Maintenance','Asset Repair',
  'Asset Value Adjustment','Subcontracting Order','Payment Request','Routing']);

export default function DocumentNavigation({ doctype, values, meta, dirty = false }: {
  doctype: string; values: Record<string, unknown>; meta?: Meta; dirty?: boolean;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const links: { type: string; name: string }[] = [];
  const canonical = (t: string) => [...documentTypes].find(x => x.toLowerCase() === t.toLowerCase());
  const add = (type: string | undefined, value: unknown) => {
    const dt = type && canonical(type);
    if (!dt || !moduleOfDoctype(dt) || typeof value !== 'string' || !value.trim()) return;
    if (dt === doctype && (value === values.name || value === decodeURIComponent(location.pathname.split('/').pop() || ''))) return;
    if (!links.some(l => l.type === dt && l.name === value)) links.push({ type: dt, name: value });
  };
  const scan = (row: Record<string, unknown>, table: string) => {
    for (const [key, value] of Object.entries(row)) {
      if (typeof value !== 'string') continue;
      const field = meta?.fields.find(f => f.table === table && f.key === key);
      if (field?.type === 'Link') add(field.options, value);
      else if (references[key]) add(references[key], value);
    }
    add(String(row.reference_doctype || row.reference_type || row.voucher_type || ''), row.reference_name || row.voucher_no);
    add(doctype, row.return_against || row.amended_from);
  };
  scan(values, '');
  for (const [key, rows] of Object.entries(values)) {
    if (Array.isArray(rows)) rows.forEach(row => {
      if (row && typeof row === 'object') scan(row as Record<string, unknown>, key);
    });
  }
  const state = location.state as { documentReturn?: string; documentReturnLabel?: string } | null;
  const returnTo = state?.documentReturn;
  const validReturn = returnTo?.startsWith('/erp/docs/') && !returnTo.startsWith('//');
  const origin = location.pathname + location.search;
  const checkLeave = (e: React.MouseEvent<HTMLAnchorElement>) => { if (dirty && !e.ctrlKey && !e.metaKey && !e.shiftKey && !window.confirm("Leave this document without saving your changes?")) e.preventDefault(); };
  return <nav className="manufacturing-navigation" aria-label="Document navigation">
    <Link onClick={checkLeave} to={validReturn ? returnTo! : erpListPath(doctype)} className="document-back-link">
      <ArrowLeft size={15} /> {validReturn ? `Back to ${state?.documentReturnLabel || 'previous document'}` : `Back to ${doctype} list`}
    </Link>
    {links.length > 0 && <><span>Related documents</span>
      {links.map(l => <Link onClick={checkLeave} key={l.type + ':' + l.name} to={erpDocPath(l.type, l.name)}
        state={{ documentReturn: origin, documentReturnLabel: doctype }}>
        <span>{l.type}</span><b>{l.name}</b><ArrowUpRight size={14} aria-hidden />
      </Link>)}</>}
  </nav>;
}

