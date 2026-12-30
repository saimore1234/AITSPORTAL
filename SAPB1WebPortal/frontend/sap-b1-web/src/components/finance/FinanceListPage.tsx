import './finance-list-layout.css';
import PortalSourceList, {type SourceRow} from '../create/PortalSourceList';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import SearchBar from '../SearchBar';
import Pagination from '../Pagination';
import { ErrorState, EmptyState } from '../StateViews';
import { TableSkeleton } from '../ui/Skeleton';
import ResponsiveTable, { type ColumnDef } from '../ui/ResponsiveTable';
import FinanceFilterBar, { emptyFinanceFilters, type FinanceFilters, type FinanceFilterField } from './FinanceFilterBar';
import type { PagedResult } from '../../types';

interface FinanceListPageProps<T, Q> {
  source?: {doctype:string; module:string; filters?:string[][]; row:(r:T)=>SourceRow};
  title: string;
  fetchFn: (query: Q) => Promise<PagedResult<T>>;
  buildQuery: (base: { page: number; pageSize: number; search?: string }, filters: FinanceFilters) => Q;
  columns: ColumnDef<T>[];
  keyField: (row: T, index: number) => string;
  routeBase?: string;
  docEntryField?: (row: T) => string | number;
  searchPlaceholder: string;
  filterFields: FinanceFilterField[];
  renderMobileCard: (row: T) => React.ReactNode;
  emptyMessage: string;
  /** Rendered above the table, e.g. summary/ageing cards. */
  headerExtra?: React.ReactNode;
}

export default function FinanceListPage<T, Q>({
  source,
  title,
  fetchFn,
  buildQuery,
  columns,
  keyField,
  routeBase,
  docEntryField,
  searchPlaceholder,
  filterFields,
  renderMobileCard,
  emptyMessage,
  headerExtra
}: FinanceListPageProps<T, Q>) {
  const navigate = useNavigate();
  const [result, setResult] = useState<PagedResult<T> | null>(null);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<FinanceFilters>(emptyFinanceFilters);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function load() {
    setLoading(true);
    setError(null);
    fetchFn(buildQuery({ page, pageSize: 10, search: search || undefined }, filters))
      .then(setResult)
      .catch((err) => setError(err?.response?.data?.message || err.message || 'Unable to load financial data.'))
      .finally(() => setLoading(false));
  }

  useEffect(load, [page, filters]);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      load();
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const clickable = Boolean(routeBase && docEntryField);

  return (
    <div className="finance-list-layout">
      <header className="finance-page-heading">
        <div><p className="finance-eyebrow">Finance</p><h1>{title}</h1>
          {result && <p className="finance-count">{result.totalCount.toLocaleString()} records</p>}
        </div>
      </header>
      <section className="finance-filter-panel" aria-label="Search and filters">
        <div className="finance-search"><SearchBar value={search} onChange={setSearch} placeholder={searchPlaceholder} /></div>
        {filterFields.length > 0 && <FinanceFilterBar value={filters} onApply={f => { setFilters(f); setPage(1); }} fields={filterFields} />}
      </section>

      {headerExtra}

      {source ? <PortalSourceList doctype={source.doctype} module={source.module} filters={source.filters}
        portalLabel="Portal · SAP B1" search={search} portalRows={(result?.items ?? []).map(source.row)}
        portalPage={result && <Pagination page={result.page} totalPages={result.totalPages} onPageChange={setPage} />}>
              <div className="card finance-results p-0 overflow-hidden"><div className="finance-results-heading"><h2>Records</h2><span>Search and filter results</span></div>
        {loading && <TableSkeleton cols={columns.length} />}
        {!loading && error && <ErrorState message={error} onRetry={load} />}
        {!loading && !error && result && result.items.length === 0 && (
          <EmptyState message={emptyMessage} description="Try adjusting your search or filters." />
        )}

        {!loading && !error && result && result.items.length > 0 && (
          <>
            <ResponsiveTable
              columns={columns}
              rows={result.items}
              keyField={keyField}
              onRowClick={clickable ? (row) => navigate(`${routeBase}/${docEntryField!(row)}`) : undefined}
              renderMobileCard={renderMobileCard}
            />
            <Pagination page={result.page} totalPages={result.totalPages} onPageChange={setPage} />
          </>
        )}
      </div>
      </PortalSourceList> : (      <div className="card finance-results p-0 overflow-hidden"><div className="finance-results-heading"><h2>Records</h2><span>Search and filter results</span></div>
        {loading && <TableSkeleton cols={columns.length} />}
        {!loading && error && <ErrorState message={error} onRetry={load} />}
        {!loading && !error && result && result.items.length === 0 && (
          <EmptyState message={emptyMessage} description="Try adjusting your search or filters." />
        )}

        {!loading && !error && result && result.items.length > 0 && (
          <>
            <ResponsiveTable
              columns={columns}
              rows={result.items}
              keyField={keyField}
              onRowClick={clickable ? (row) => navigate(`${routeBase}/${docEntryField!(row)}`) : undefined}
              renderMobileCard={renderMobileCard}
            />
            <Pagination page={result.page} totalPages={result.totalPages} onPageChange={setPage} />
          </>
        )}
      </div>)}
    </div>
  );
}

