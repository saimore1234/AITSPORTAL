import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { erp, erpError, canDo, type SiteInfo } from '../../api/erp';
import ErpList from './ErpList';
import { erpDocPath } from './erpModules';

// Keep the existing inventory source available for companies without a connected item catalogue.
export default function InventoryItemRoute({ legacy, detail = false }: { legacy: ReactNode; detail?: boolean }) {
  const [site, setSite] = useState<SiteInfo>();
  const [error, setError] = useState('');
  const { itemCode = '' } = useParams();
  useEffect(() => {
    let live = true;
    erp.site().then(s => { if (live) setSite(s); }).catch(e => { if (live) setError(erpError(e)); });
    return () => { live = false; };
  }, []);
  if (error) return <><p role="alert">Could not check inventory connection. {error}</p>
    <button type="button" onClick={() => window.location.reload()}>Retry</button></>;
  if (!site) return <p role="status">Loading inventory…</p>;
  if (!site.enabled || !['ReadOnly', 'ReadWrite'].includes(site.mode)) return <>{legacy}</>;
  if (!canDo(site, 'Inventory', 'read')) return <p role="alert">You do not have permission to view items.</p>;
  return detail ? <Navigate replace to={erpDocPath('Item', itemCode)} /> : <ErpList doctype="Item" title="Items" />;
}
