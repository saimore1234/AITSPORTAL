import { ShieldAlert, ArrowLeft, RefreshCw } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { resolveRoute } from '../permissions/registry';

/** Explain the same permission decision used by the route guard. */
export default function AccessDenied({ action = 'View' }: { action?: string }) {
  const { access, hasPermission, canAccessPath } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const route = resolveRoute(pathname);
  const module = route?.module;
  const page = route?.page;
  const moduleAllowed = module ? hasPermission(module.key, null, action) : false;
  const required = module ? [module.key, page?.key, action].filter(Boolean).join('.') : '';
  const rolesPath = '/administration/roles';
  return (
    <div className="portal-state flex flex-col items-center justify-center py-24 text-center px-4" role="alert">
      <div className="h-12 w-12 rounded-2xl bg-danger-bg text-danger flex items-center justify-center mb-4"><ShieldAlert className="h-5 w-5" /></div>
      <h1 className="text-xl font-semibold text-ink-primary mb-1.5">Access Denied</h1>
      <p className="text-ink-secondary text-sm">{module ? `Your role does not allow ${action.toLowerCase()} access to ${page?.label || module.label}.` : 'Your role cannot open this page.'}</p>
      {required && <p className="text-ink-secondary text-sm mt-2">Required permission <strong>{required}</strong></p>}
      {module && !moduleAllowed && <p className="text-ink-secondary text-sm mt-1">The module permission is also required.</p>}
      <div className="flex flex-wrap gap-2 justify-center mt-5">
        <button type="button" className="btn-secondary" onClick={() => window.history.length > 1 ? navigate(-1) : navigate('/')}><ArrowLeft size={15} /> Back</button>
        <button type="button" className="btn-secondary" onClick={() => window.location.reload()}><RefreshCw size={15} /> Refresh access</button>
        {access.fullAccess || canAccessPath(rolesPath) && hasPermission('Administration', null, 'View') ? <Link className="btn-secondary" to={rolesPath}>Manage roles</Link> : null}
      </div>
      <p className="text-ink-secondary text-sm mt-4">Ask your administrator to review the role permissions if you need access.</p>
    </div>
  );
}
