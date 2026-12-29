import { Navigate, useLocation } from 'react-router-dom';
import { erpListPath } from './erpModules';

// Keep search parameters when users enter through an older PPC list link.
export default function ManufacturingListRedirect({ doctype }: { doctype: string }) {
  const { search } = useLocation();
  return <Navigate to={erpListPath(doctype) + search} replace />;
}
