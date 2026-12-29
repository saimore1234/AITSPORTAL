import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { erp, canDo } from '../../api/erp';
import ErpDocument from '../../features/erpdoc/ErpDocument';
import DocumentCreate from './DocumentCreate';

const types: Record<string, string> = {
  quotations: 'Quotation', orders: 'Sales Order', deliveries: 'Delivery Note',
  invoices: 'Sales Invoice', 'credit-memos': 'Sales Invoice',
};
export default function SalesCreateRoute({ kind }: { kind: string }) {
  const [query, setQuery] = useSearchParams();
  const legacy = ['portalFrom', 'copyFrom', 'crmOpp', 'serviceCustomer'].some(k => query.has(k)) || query.get('portal') === '1';
  const [state, setState] = useState<'loading' | 'erp' | 'portal'>('loading');
  useEffect(() => {
    if (legacy) return;
    let live = true;
    erp.site().then(async site => {
      if (!canDo(site, 'Sales', 'read')) { if (live) setState('portal'); return; }
      await erp.meta(types[kind]);
      if (live) setState('erp');
    }).catch(() => { if (live) setState('portal'); });
    return () => { live = false; };
  }, [kind, legacy]);
  if (legacy || state === 'portal') return <>
    {!legacy && <p role="status">Document form unavailable. You are using the portal draft form.</p>}
    <DocumentCreate module="sales" kind={kind} />
  </>;
  if (state === 'loading') return <p role="status">Loading sales form…</p>;
  return <>
    {!query.has('draft') && <button type="button" className="doc-secondary" onClick={() => { const next = new URLSearchParams(query); next.set('portal', '1'); setQuery(next); }}>Use portal draft form</button>}
    <ErpDocument newDoctype={types[kind]} returnDocument={kind === 'credit-memos'} />
  </>;
}
