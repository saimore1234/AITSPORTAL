import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CloudUpload, Eye, ExternalLink, History, Network, Printer, Save, Send, ListPlus } from 'lucide-react';
import { DocMenu } from '../../components/create/DocMenu';
import { apiClient } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { erp, erpError, canDo, type DraftLine, type DraftPayload, type Graph, type PushResult, type SiteInfo, type MissingMaster } from '../../api/erp';
import MasterRecovery from './MasterRecovery';
import DocumentLayout, { type DocTab } from './DocumentLayout';
import DocumentSidebar, { usePanel } from './DocumentSidebar';
import Activity from './Activity';
import ItemGrid, { type Col } from './ItemGrid';
import RelationshipMap from './RelationshipMap';
import DocTotals from './DocTotals';
import { SyncPanel } from './ErpDocument';
import { totals, taxRateOf, round2 } from './Totals';
import { Alert, ConfirmDialog, Section, Skeleton, fmtDate } from './ui';
import { NEXT_DRAFTS, erpDocPath, erpUrl } from './erpModules';

type Draft = Awaited<ReturnType<typeof erp.draft>>;
const TEXT_FIELDS: { key: string; label: string; type?: 'date' | 'number'; wide?: boolean }[] = [
  { key: 'docDate', label: 'Posting date', type: 'date' }, { key: 'dueDate', label: 'Due / delivery date', type: 'date' }, { key: 'taxDate', label: 'Document date', type: 'date' },
  { key: 'partnerReference', label: 'Customer / supplier reference' }, { key: 'docCurrency', label: 'Currency' }, { key: 'project', label: 'Project' },
  { key: 'discountPercent', label: 'Additional discount %', type: 'number' }, { key: 'freightAmount', label: 'Freight / charges', type: 'number' },
  { key: 'shipToCode', label: 'Shipping address' }, { key: 'payToCode', label: 'Billing address' }, { key: 'remarks', label: 'Remarks', wide: true },
];
const REQUEST_COLS: Col[] = [
  { key: 'itemCode', label: 'Item code', required: true, wide: true }, { key: 'quantity', label: 'Qty', type: 'number', required: true }, { key: 'warehouseCode', label: 'Warehouse', required: true },
  { key: 'requiredDate', label: 'Required by', type: 'date' }, { key: 'capitalOrRevenue', label: 'Type', type: 'select', options: ['Revenue', 'Capital'] }, { key: 'remarks', label: 'Line remarks' },
];
const LINE_COLS: Col[] = [
  { key: 'itemCode', label: 'Item code', required: true, wide: true }, { key: 'quantity', label: 'Qty', type: 'number', required: true },
  { key: 'unitPrice', label: 'Rate', type: 'number' }, { key: 'discountPercent', label: 'Disc %', type: 'number' }, { key: 'warehouseCode', label: 'Warehouse' },
  { key: 'taxCode', label: 'Tax code' }, { key: 'shipDate', label: 'Delivery date', type: 'date', hidden: true },
  { key: 'baseKind', label: 'Source type', readOnly: true, hidden: true }, { key: 'baseEntry', label: 'Source #', readOnly: true, hidden: true },
];

/** A portal draft (Sales or Purchase, saved by the existing Create screens) in the shared document frame, with ERPNext sync. */
export default function DraftDocument() {
  const { id: rawId = '' } = useParams();
  const id = Number(rawId);
  const nav = useNavigate();
  const toast = useToast();
  const [site, setSite] = useState<SiteInfo>();
  const [d, setD] = useState<Draft>();
  const [doc, setDoc] = useState<DraftPayload>({ lines: [] });
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PushResult>();
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState('details');
  const [graph, setGraph] = useState<Graph>();
  const [history, setHistory] = useState<Awaited<ReturnType<typeof erp.history>>>();
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof erp.preview>>>();
  const [recovery, setRecovery] = useState<{ masters: MissingMaster[]; submit: boolean }>();
  const [dlg, setDlg] = useState<'' | 'submit' | 'conflict'>('');
  const [others, setOthers] = useState<{ id: number; kind: string; payload: string }[]>([]);
  const docKey = d ? `${d.area}:${d.kind}:${d.id}` : undefined;
  const panelState = usePanel(docKey);
  const moduleKey = d?.area === 'sales' ? 'Sales' : 'Purchasing';

  const load = async () => {
    try {
      const [s, x] = await Promise.all([erp.site(), erp.draft(id)]);
      setSite(s); setD(x); setDoc(x.payload); setDirty(false);
      if (x.editable) apiClient.get<{ id: number; kind: string; payload: string }[]>('/portal-documents/' + x.area).then((r) => setOthers(r.data.filter((o) => o.id !== id).slice(0, 12))).catch(() => undefined);
    } catch (e) { setError(erpError(e)); }
  };
  useEffect(() => { if (!Number.isInteger(id) || id <= 0) { setError('Invalid draft.'); return; } void load(); }, [id]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (d && tab === 'connections' && !graph) erp.draftGraph(id).then(setGraph).catch((e) => setError(erpError(e))); }, [tab, d, graph, id]);
  useEffect(() => { if (d?.sync?.id && (tab === 'sync' || tab === 'activity')) erp.history(d.sync.id).then(setHistory).catch(() => undefined); }, [d?.sync?.id, tab, result]);

  const set = (k: string, v: unknown) => { setDoc((x) => ({ ...x, [k]: v })); setDirty(true); };
  const calc = useMemo(() => {
    const base = totals({ lines: doc.lines.map((l) => ({ qty: l.quantity, rate: l.unitPrice, discount: l.discountPercent })), docDiscountPct: doc.discountPercent, freight: doc.freightAmount });
    const k = 1 - (Number(doc.discountPercent) || 0) / 100;
    const byCode = new Map<string, number>();
    doc.lines.forEach((l) => { const code = l.taxCode ?? ''; if (!code) return; byCode.set(code, (byCode.get(code) ?? 0) + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) * (1 - (Number(l.discountPercent) || 0) / 100) * k); });
    const taxes = [...byCode.entries()].map(([code, amt]) => ({ description: code, rate: taxRateOf(code), amount: round2(amt * taxRateOf(code) / 100) }));
    const tax = round2(taxes.reduce((s, x) => s + x.amount, 0));
    const grand = round2(base.net - base.discount + tax + base.freight);
    return { ...base, taxes, tax, grand, rounded: Math.round(grand), roundOff: round2(Math.round(grand) - grand) };
  }, [doc]);

  async function save(): Promise<boolean> {
    if (doc.lines.length === 0 || doc.lines.some((l) => !l.itemCode || !(Number(l.quantity) > 0))) { setResult({ state: 'Invalid', message: 'Every line needs an item code and a quantity above zero.' }); setTab('details'); return false; }
    setBusy('save'); setResult(undefined);
    try {
      const clean: DraftPayload = { ...doc, lines: doc.lines.map((l) => ({ ...l, quantity: Number(l.quantity), unitPrice: l.unitPrice === undefined || String(l.unitPrice) === '' ? undefined : Number(l.unitPrice), discountPercent: l.discountPercent === undefined || String(l.discountPercent) === '' ? undefined : Number(l.discountPercent) })) };
      if (clean.discountPercent !== undefined) clean.discountPercent = Number(clean.discountPercent) || undefined;
      if (clean.freightAmount !== undefined) clean.freightAmount = Number(clean.freightAmount) || undefined;
      await erp.updateDraft(id, clean);
      setDirty(false); await load();
      toast.show({ variant: 'success', title: 'Draft saved in the portal', description: 'Nothing was sent to ERPNext.' });
      return true;
    } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); return false; } finally { setBusy(''); }
  }

  async function sync(submit: boolean, checked = false) {
    if (dirty && !(await save())) return;
    setBusy(submit ? 'submit' : 'sync'); setResult(undefined); setDlg('');
    try {
      if (!checked) {
        const p = await erp.preview(id);
        if (p.missingMasters?.length) { setRecovery({ masters: p.missingMasters, submit }); return; }
      }
      const r = await erp.send(id, submit); setResult(r);
      toast.show({ variant: r.state === 'Synced' ? 'success' : 'info', title: r.state === 'Synced' ? (submit ? 'Submitted in ERPNext' : 'Saved to ERPNext') : r.state, description: r.erpName ?? r.message });
      await load();
      if (r.state === 'Conflict') setDlg('conflict');
    } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); }
  }

  async function masterSaved() {
    if (!recovery) return;
    setBusy('check');
    try {
      const p = await erp.preview(id);
      if (p.missingMasters?.length) setRecovery({ ...recovery, masters: p.missingMasters });
      else {
        const submit = recovery.submit;
        setRecovery(undefined);
        await sync(submit, true);
      }
    } catch (e) { setRecovery(undefined); setResult({ state: 'Failed', message: 'Master saved. Recheck the document. ' + erpError(e) }); }
    finally { setBusy(''); }
  }

  async function doPreview() {
    setBusy('preview');
    try { setPreview(await erp.preview(id)); } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); }
  }

  async function resolve(keep: 'portal' | 'remote') {
    if (!d?.sync?.id) return; setBusy('resolve'); setDlg('');
    try { setResult(await erp.resolve(d.sync.id, keep)); await load(); } catch (e) { setResult({ state: 'Failed', message: erpError(e) }); } finally { setBusy(''); }
  }

  if (error && !d) return <div className="ed-page"><Alert>{error}</Alert></div>;
  if (!d) return <div className="ed-page"><Skeleton rows={8} /></div>;

  const editable = d.editable;
  const sync0 = d.sync;
  const writeAllowed = canDo(site, moduleKey, sync0?.erpName ? 'update' : 'create');
  const submitAllowed = canDo(site, moduleKey, 'submit') && sync0?.state === 'Synced' && sync0.remoteStatus === 'Draft';
  const next = NEXT_DRAFTS[`${d.area}:${d.kind}`] ?? [];
  const partyLabel = d.area === 'sales' ? 'Customer' : 'Supplier';
  const isReq = d.kind === 'requests';
  const raw = doc as Record<string, unknown>;
  const lineCount = doc.lines.length;

  const header = (
    <div className="ed-fields">
      {isReq ? <>
        <div className="ed-field"><label htmlFor="d-requester">Requester</label><input id="d-requester" className="input-field" value={String(raw.requester ?? '')} disabled={!editable} onChange={(e) => set('requester', e.target.value)} /></div>
        <div className="ed-field"><label htmlFor="d-requiredDate">Required date</label><input id="d-requiredDate" className="input-field" type="date" value={String(raw.requiredDate ?? '').slice(0, 10)} disabled={!editable} onChange={(e) => set('requiredDate', e.target.value)} /></div>
      </> : <><div className="ed-field"><label>{partyLabel}</label><input className="input-field" value={doc.cardName ? (doc.cardCode ? `${doc.cardName} (${doc.cardCode})` : doc.cardName) : (doc.cardCode ?? '')} disabled aria-readonly /></div>
      {TEXT_FIELDS.filter((f) => !['shipToCode', 'payToCode', 'remarks', 'docCurrency', 'project', 'discountPercent', 'freightAmount'].includes(f.key)).map((f) => (
        <div className="ed-field" key={f.key}><label htmlFor={`d-${f.key}`}>{f.label}</label>
          <input id={`d-${f.key}`} className="input-field" type={f.type === 'date' ? 'date' : 'text'} value={String((doc as Record<string, unknown>)[f.key] ?? '').slice(0, f.type === 'date' ? 10 : 200)} disabled={!editable} onChange={(e) => set(f.key, e.target.value)} /></div>
      ))}</>}
    </div>
  );
  const fieldsOf = (keys: string[]) => (
    <div className="ed-fields">{TEXT_FIELDS.filter((f) => keys.includes(f.key)).map((f) => (
      <div className="ed-field" key={f.key} data-wide={f.wide || undefined}><label htmlFor={`d-${f.key}`}>{f.label}</label>
        {f.wide ? <textarea id={`d-${f.key}`} className="input-field" rows={4} value={String((doc as Record<string, unknown>)[f.key] ?? '')} disabled={!editable} onChange={(e) => set(f.key, e.target.value)} />
          : <input id={`d-${f.key}`} className="input-field" inputMode={f.type === 'number' ? 'decimal' : undefined} value={String((doc as Record<string, unknown>)[f.key] ?? '')} disabled={!editable} onChange={(e) => set(f.key, e.target.value)} />}</div>
    ))}</div>
  );

  const tabs: DocTab[] = ([
    { key: 'details', label: 'Details', content: <>
        <Section title="Document">{header}</Section>
        <ItemGrid title="Items" rows={doc.lines as unknown as Record<string, unknown>[]} cols={isReq ? REQUEST_COLS : LINE_COLS} readOnly={!editable} minRows={1}
          newRow={() => ({ itemCode: '', quantity: 1 })} onChange={(rows) => set('lines', rows as unknown as DraftLine[])} emptyHint="Add at least one item." />
        {!isReq && <DocTotals t={calc} currency={doc.docCurrency} />}
      </> },
    { key: 'address', label: 'Address & Contact', content: <Section title="Shipping and billing">{fieldsOf(['shipToCode', 'payToCode'])}</Section> },
    { key: 'terms', label: 'Terms', hidden: d.area === 'sales', content: <Section title="Remarks and terms">{fieldsOf(['remarks'])}</Section> },
    { key: 'accounting', label: 'Accounting', content: <><Section title="Currency and discount">{fieldsOf(['docCurrency', 'discountPercent', 'freightAmount'])}</Section><Section title="Accounting dimensions">{fieldsOf(['project'])}</Section></> },
    { key: 'more', label: 'More Info', content: <Section title="Source and identifiers"><dl className="ed-facts ed-facts-row">
        <div><dt>Portal draft</dt><dd>#{d.id}</dd></div><div><dt>Type</dt><dd>{d.label}</dd></div><div><dt>Revision</dt><dd>{d.revision}</dd></div>
        <div><dt>Made from</dt><dd>{doc.portalSourceId ? `${doc.portalSourceKind} draft #${doc.portalSourceId}` : doc.lines.some((l) => l.baseKind) ? `SAP ${doc.lines.find((l) => l.baseKind)?.baseKind}` : 'No source document'}</dd></div>
        <div><dt>ERPNext type</dt><dd>{d.doctype ?? '—'}</dd></div></dl></Section> },
    { key: 'connections', label: 'Connections', content: graph ? <RelationshipMap graph={graph} /> : <Skeleton rows={3} /> },
    { key: 'sync', label: 'Sync history', content: <SyncPanel sync={sync0} history={history} busy={!!busy} onReconcile={async () => { if (sync0?.id) { setResult(await erp.reconcile(sync0.id)); await load(); } }} onRetry={async () => { if (sync0?.id) { setResult(await erp.retry(sync0.id)); await load(); } }} /> },
    { key: 'activity', label: 'Activities', content: <Activity docKey={docKey} panelState={panelState} history={history} canComment /> },
    { key: 'notes', label: 'Notes', hidden: d.area !== 'sales', content: <Section title="Document notes">{fieldsOf(['remarks'])}</Section> },
  ] as DocTab[]).filter((t) => !(isReq && ['address', 'accounting'].includes(t.key)));

  const toolbar = (
    <>
      {next.length > 0 && <DocMenu label="Create">{next.map((n) => <button key={n.kind} type="button" onClick={() => nav(`/${d.area}/${n.kind}/new?portalFrom=${d.id}`)}>{n.label}</button>)}</DocMenu>}
      {editable && others.length > 0 && <DocMenu label="Get items from">{others.map((o) => {
        let p: DraftPayload | undefined; try { p = JSON.parse(o.payload); } catch { /* skip */ }
        return p ? <button key={o.id} type="button" onClick={() => { set('lines', [...doc.lines, ...p!.lines.map((l) => ({ itemCode: l.itemCode, quantity: l.quantity, unitPrice: l.unitPrice, discountPercent: l.discountPercent, warehouseCode: l.warehouseCode, taxCode: l.taxCode }))]); }}><ListPlus size={13} /> {o.kind} #{o.id} · {p.cardName ?? p.cardCode} ({p.lines.length})</button> : null;
      })}</DocMenu>}
      <button type="button" className="doc-secondary" onClick={() => window.print()}><Printer size={15} /> Print</button>
      <DocMenu more>
        <button type="button" onClick={doPreview}><Eye size={14} /> Preview ERPNext document</button>
        <button type="button" onClick={() => setTab('connections')}><Network size={14} /> Relationship map</button>
        <button type="button" onClick={() => setTab('sync')}><History size={14} /> Synchronisation history</button>
        {site?.origin && sync0?.erpName && sync0.erpDoctype && <a href={erpUrl(site.origin, sync0.erpDoctype, sync0.erpName)} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> View in ERPNext</a>}
      </DocMenu>
      {editable && <button type="button" className="doc-secondary" disabled={!!busy || !dirty} onClick={() => void save()}><Save size={15} /> {busy === 'save' ? 'Saving…' : 'Save draft'}</button>}
      {submitAllowed && editable && <button type="button" className="doc-secondary" disabled={!!busy || dirty} onClick={() => setDlg('submit')}><Send size={15} /> Submit</button>}
      {editable && <button type="button" className="doc-primary" disabled={!!busy || !writeAllowed} onClick={() => sync(false)}
        title={!writeAllowed ? 'ERPNext writing is not enabled for this module. Ask an administrator.' : undefined}><CloudUpload size={15} /> {busy === 'sync' ? 'Syncing…' : 'Save & Sync'}</button>}
    </>
  );

  const statusText = sync0?.remoteStatus ?? 'Portal draft';
  const notice = (
    <>
      {!editable && <Alert tone="info" role="status">This draft belongs to another user, so it is read-only here.</Alert>}
      {editable && !writeAllowed && <Alert tone="warn" role="status">ERPNext write is off for {moduleKey}. Your draft stays in the portal. Save &amp; Sync becomes available when an administrator enables it.</Alert>}
      {result && <Alert tone={result.state === 'Synced' ? 'ok' : result.state === 'Blocked' ? 'warn' : result.state === 'Invalid' || result.state === 'Failed' || result.state === 'Conflict' || result.state === 'Unconfirmed' ? 'bad' : 'info'} role="status">
        {result.message}{result.issues && <ul>{result.issues.slice(0, 8).map((i) => <li key={i}>{i}</li>)}</ul>}</Alert>}
    </>
  );

  return (
    <>
      <DocumentLayout crumbs={[{ label: 'Home', to: '/' }, { label: d.area === 'sales' ? 'Sales' : 'Purchasing', to: `/${d.area}` }, { label: d.label, to: `/${d.area}/${d.kind}` }, { label: `Draft #${d.id}` }]}
        title={d.label} number={`Draft #${d.id}`} status={statusText} sync={sync0?.state ?? 'PortalOnly'} erpName={sync0?.erpName} onSyncClick={() => setTab('sync')}
        toolbar={toolbar} notice={notice} tab={tab} onTab={setTab} tabs={tabs}
        sidebar={<DocumentSidebar docKey={docKey} canEdit={editable} panelState={panelState} facts={[
          { label: 'Lines', value: lineCount }, { label: 'ERPNext document', value: sync0?.erpName ? <a href={erpDocPath(sync0.erpDoctype ?? '', sync0.erpName)}>{sync0.erpName}</a> : 'Not sent yet' },
          { label: 'Sync', value: sync0?.state ?? 'Portal only' }, { label: 'Last success', value: fmtDate(sync0?.lastSuccess) }, { label: 'Revision', value: d.revision },
        ]} />} />
      <ConfirmDialog open={dlg === 'submit'} title={`Submit ${d.label} ${sync0?.erpName ?? ''}?`} confirmLabel="Submit in ERPNext" busy={busy === 'submit'} onConfirm={() => sync(true)} onCancel={() => setDlg('')}>
        <p>Submitting is final in ERPNext and may post stock or accounting entries. It can only be undone by cancelling the document in ERPNext.</p>
      </ConfirmDialog>
      <ConfirmDialog open={dlg === 'conflict'} title="ERPNext changed after your last sync" confirmLabel="Keep my version (overwrite ERPNext)" danger busy={busy === 'resolve'} onConfirm={() => resolve('portal')} onCancel={() => setDlg('')}>
        <p>Someone edited this document in ERPNext. Overwriting replaces their changes with this draft.</p>
        <p><button type="button" className="doc-secondary" onClick={() => resolve('remote')}>Keep the ERPNext version instead</button></p>
      </ConfirmDialog>
      <ConfirmDialog open={!!preview} title={`ERPNext ${preview?.doctype ?? ''} preview`} confirmLabel="Close" onConfirm={() => setPreview(undefined)} onCancel={() => setPreview(undefined)}>
        {preview && <>
          {preview.partyName && <p>{partyLabel} in ERPNext: <b>{preview.partyName}</b>{preview.source ? <> · linked to <b>{preview.source}</b></> : null}</p>}
          {preview.issues.map((i) => <Alert key={i}>{i}</Alert>)}{preview.warnings.map((i) => <Alert key={i} tone="warn" role="status">{i}</Alert>)}
          {preview.issues.length === 0 && <Alert tone="ok" role="status">Ready to send. No blocking problems found.</Alert>}
          <pre className="ed-json">{JSON.stringify(preview.fields, null, 2)}</pre>
        </>}
      </ConfirmDialog>
      {recovery?.masters.length ? <MasterRecovery key={recovery.masters[0].doctype + ':' + recovery.masters[0].code}
        masters={recovery.masters} busy={!!busy} onClose={() => { setRecovery(undefined); setResult({ state: 'Blocked', message: 'Sync paused. Missing masters must be created before sending.' }); }}
        onSaved={() => void masterSaved()} /> : null}
    </>
  );
}
