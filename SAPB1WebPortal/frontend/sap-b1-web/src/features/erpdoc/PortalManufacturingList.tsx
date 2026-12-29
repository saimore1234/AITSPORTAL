import { lazy, Suspense } from 'react';
import { Skeleton } from './ui';

// Existing PPC records remain available on demand from the shared document list.
const lists = {
  'Work Order': lazy(() => import('../ppc/pages/PpcWorkOrders')),
  'Job Card': lazy(() => import('../ppc/pages/PpcJobCards').then(m => ({ default: () => <m.PpcJobCards embedded /> }))),
  'BOM': lazy(() => import('../ppc/pages/PpcBomList')),
  'Production Plan': lazy(() => import('../ppc/pages/PpcPlans')),
  'Operation': lazy(() => import('../ppc/pages/PpcMasters').then(m => ({ default: m.PpcOperations }))),
  'Workstation': lazy(() => import('../ppc/pages/PpcMasters').then(m => ({ default: m.PpcWorkstations }))),
  'Routing': lazy(() => import('../ppc/pages/PpcRoutings')),
  'Item': lazy(() => import('../ppc/pages/PpcItems')),
} as const;

export const hasPpcList = (doctype: string): doctype is keyof typeof lists => Object.prototype.hasOwnProperty.call(lists, doctype);

export default function PortalManufacturingList({ doctype }: { doctype: keyof typeof lists }) {
  if (doctype === 'Work Order') {
    const WorkOrders = lists['Work Order'];
    return <Suspense fallback={<Skeleton rows={4} />}><WorkOrders embedded /></Suspense>;
  }
  const List = lists[doctype] as React.LazyExoticComponent<React.ComponentType>;
  return <Suspense fallback={<Skeleton rows={4} />}><List /></Suspense>;
}
