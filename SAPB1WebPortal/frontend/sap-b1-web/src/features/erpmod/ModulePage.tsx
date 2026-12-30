import { Link, useParams } from 'react-router-dom';
import ErpList from '../erpdoc/ErpList';
import { Alert } from '../erpdoc/ui';
import Dashboard from './Dashboards';
import ReportView from './ReportView';
import TreeBrowser, { BomExplorer } from './TreeBrowser';
import { AREAS, type AreaKey } from './modules';
import './chart-of-accounts.css';

/** One route for every Inventory / Accounting / Manufacturing / Fixed Assets page: /erp/m/:area/:page. The page table lives in modules.ts. */
export default function ModulePage() {
  const { area = '', page = 'dashboard' } = useParams();
  const a = AREAS[area as AreaKey]; const def = a?.pages[page];
  if (!a || !def) return <div className="ed-page"><Alert>This page does not exist. <Link to="/">Back to the dashboard</Link></Alert></div>;
  if (def.kind === 'list') return <ErpList key={page} doctype={def.doctype} baseFilters={def.filters ?? []} title={def.title} />;
  return (
    <div className={`ed-page${area === 'accounting' && ['chart-of-accounts', 'cost-centres'].includes(page) ? ' accounting-tree-page' : ''}`} data-testid={`modpage-${area}-${page}`}>
      <div className="ed-crumbs"><span>{a.label}</span><span>/</span><b>{def.title}</b></div>
      <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>{def.title}</h1>
      {def.kind === 'dashboard' && <Dashboard area={area as AreaKey} />}
      {def.kind === 'tree' && <TreeBrowser doctype={def.doctype} />}
      {def.kind === 'bom' && <BomExplorer />}
      {def.kind === 'report' && <ReportView key={def.report} report={def.report} title={def.title} />}
    </div>
  );
}
