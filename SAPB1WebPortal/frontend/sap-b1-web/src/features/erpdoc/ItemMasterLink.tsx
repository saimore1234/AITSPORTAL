import { ArrowUpRight } from 'lucide-react';
import { erpDocPath } from './erpModules';

export default function ItemMasterLink({ code }: { code: string }) {
  const item = code.trim();
  if (!item) return null;
  return <a className="item-master-link" href={erpDocPath('Item', item)} target="_blank" rel="noopener noreferrer"
    title={`Open Item Master: ${item}`} aria-label={`Open Item Master for ${item} in a new tab`}
    onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
    <ArrowUpRight size={15} />
  </a>;
}
