import { Link } from 'react-router-dom';
import { ERP_DOCS, erpListPath, moduleOfDoctype } from './erpModules';

/** Quick switcher between the DocTypes of the same module (the AITS Portal-side counterpart of the module menu). */
export function ErpModulesNav({ current }: { current: string }) {
  const m = moduleOfDoctype(current);
  if (!m) return null;
  return (
    <nav className="ed-modnav" aria-label={`${ERP_DOCS[m].label} documents in AITS Portal`}>
      {ERP_DOCS[m].docs.map((d) => <Link key={d} to={erpListPath(d)} aria-current={d.toLowerCase() === current.toLowerCase() ? 'page' : undefined}>{d}</Link>)}
    </nav>
  );
}
