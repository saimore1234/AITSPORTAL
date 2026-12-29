import { useEffect, useState } from 'react';
import { canDo, erp } from '../../api/erp';

let permission: Promise<boolean> | undefined;
let checkedAt = 0;
function mayCreateItem() {
  if (!permission || Date.now() - checkedAt > 30000) {
    checkedAt = Date.now();
    permission = erp.site().then(site => canDo(site, 'Inventory', 'create')).catch(() => false);
  }
  return permission;
}
export function useCreateItemPermission(enabled: boolean) {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    mayCreateItem().then(result => { if (live) setAllowed(result); });
    return () => { live = false; };
  }, [enabled]);
  return enabled && allowed;
}
