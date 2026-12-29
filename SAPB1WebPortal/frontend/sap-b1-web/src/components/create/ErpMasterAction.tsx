import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { erp, canDo, type SiteInfo } from '../../api/erp';
import { erpNewPath } from '../../features/erpdoc/erpModules';

/** Opens the metadata-driven master form for portal drafts when The connection is readable. */
export default function ErpMasterAction({ doctype, module, permission, fallback }: {
  doctype: string; module: string; permission: string; fallback: React.ReactNode;
}) {
  const { can } = useAuth();
  const [site, setSite] = useState<SiteInfo>();
  useEffect(() => {
    let live = true;
    erp.site().then(s => { if (live) setSite(s); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const enabled = !!site?.enabled && canDo(site, module, 'read') &&
    can(permission + '.View') && can(permission + '.Create');
  return enabled ? <div className="flex flex-wrap gap-2">
    <Link className="btn-primary inline-flex items-center gap-2" to={erpNewPath(doctype)}>
      <Plus size={16} /> New {doctype}
    </Link>
  </div> : <>{fallback}</>;
}
