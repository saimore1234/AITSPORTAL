import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { erp, erpError, canDo, type SiteInfo } from '../../api/erp';
import { Alert } from './ui';
import { erpDocPath, erpNewPath } from './erpModules';
import { useAuth } from '../../context/AuthContext';

/** Customer/Supplier master: shows whether the party exists in AITS Portal and lets a permitted user create it there (draft master, no documents). */
export default function PartyErpCard({ doctype, code, name }: { doctype: 'Customer' | 'Supplier'; code: string; name: string }) {
  const [site, setSite] = useState<SiteInfo>();
  const [found, setFound] = useState<string | null | undefined>();
  const { can } = useAuth();
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const module = doctype === 'Customer' ? 'Sales' : 'Purchasing';
  const on = !!site && site.enabled && site.mode !== 'PortalOnly' && site.mode !== 'Sap' && canDo(site, module, 'read');

  useEffect(() => { erp.site().then(setSite).catch(() => undefined); }, []);
  useEffect(() => {
    if (!on) return;
    let live = true;
    setFound(undefined); setMsg(undefined);
    const f = doctype === 'Customer' ? 'customer_name' : 'supplier_name';
    (async () => {
      try {
        const byCode = await erp.list(doctype, { columns: ['name'], filters: [['name', '=', code]], start: 0, size: 1 });
        if (!live) return;
        if (byCode.rows[0]) return setFound(byCode.rows[0].fields.name);
        if (!name.trim()) return setFound(null);
        const byName = await erp.list(doctype, { columns: ['name'], filters: [[f, '=', name]], start: 0, size: 2 });
        if (live) setFound(byName.rows.length === 1 ? byName.rows[0].fields.name : null);
      } catch (e) { if (live) setMsg({ ok: false, text: erpError(e) }); }
    })();
    return () => { live = false; };
  }, [on, doctype, code, name]);

  if (!site || !site.configured || site.mode === 'PortalOnly' || site.mode === 'Sap') return null;
  const canCreate = on && can((doctype === 'Customer' ? 'Sales' : 'Purchase') + '.Create');
  return (
    <div className="card" aria-label="Linked records">
      <h2 className="text-base font-semibold mb-2">AITS Portal</h2>
      {!on ? <p className="text-sm text-ink-secondary">Reading The connection is switched off for {module}.</p>
        : found === undefined ? <p className="text-sm text-ink-secondary">{msg ? 'Document lookup failed.' : 'Checking AITS Portal…'}</p>
        : found ? <p className="text-sm">This {doctype.toLowerCase()} exists in AITS Portal as <Link className="text-brand-600" to={erpDocPath(doctype, found)}>{found}</Link>.</p>
        : (
          <div className="space-y-2">
            <p className="text-sm text-ink-secondary">No unique AITS Portal match was found. {canCreate ? 'Review the fields and save a portal draft.' : 'You do not have permission to create a draft.'}</p>
            {canCreate && <Link className="btn-secondary inline-flex gap-2 items-center" to={erpNewPath(doctype)}
              state={{prefill:{fields:name.trim() ? (doctype==='Customer'?{customer_name:name}:{supplier_name:name}) : {},
                source:'Portal / SAP B1 '+code}}}>
              Complete AITS Portal {doctype} form <ArrowRight size={15} />
            </Link>}

          </div>)}
      {msg && <div className="mt-2"><Alert tone={msg.ok ? 'ok' : 'bad'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</Alert></div>}
    </div>
  );
}
