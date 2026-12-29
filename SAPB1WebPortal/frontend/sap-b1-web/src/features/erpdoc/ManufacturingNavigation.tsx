import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { erpDocPath } from './erpModules';

export default function ManufacturingNavigation({ doctype, values }: { doctype: string; values: Record<string, unknown> }) {
  const links: { type: string; name: string }[] = [];
  const add = (type: string, value: unknown) => {
    if (typeof value === 'string' && value.trim() && !links.some(l => l.type === type && l.name === value))
      links.push({ type, name: value });
  };
  if (doctype === 'Stock Entry') {
    add('Job Card', values.job_card);
    if (Array.isArray(values.items)) values.items.forEach(r => add('Job Card', r.job_card));
    add('Work Order', values.work_order);
  } else if (doctype === 'Job Card') {
    add('Work Order', values.work_order);
    add('BOM', values.bom_no);
  } else if (doctype === 'Work Order') {
    add('BOM', values.bom_no);
  }
  if (!links.length) return null;
  return <nav className="manufacturing-navigation" aria-label="Related manufacturing documents">
    <span>Related documents</span>
    {links.map(l => <Link key={l.type + l.name} to={erpDocPath(l.type, l.name)}>
      <span>{l.type}</span><b>{l.name}</b><ArrowUpRight size={14} aria-hidden />
    </Link>)}
  </nav>;
}
