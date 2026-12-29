import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { erpError } from '../../api/erp';
import { useAuth } from '../../context/AuthContext';
import { resolveRoute } from '../../permissions/registry';
import { BatchSheetForm } from '../ppc/sheets/BatchSheet';
import { DistillationSheetForm } from '../ppc/sheets/DistillationSheet';
import type { BatchSheet, DistillationSheet } from '../ppc/sheets/api';
import { confirmLeaveSheet, useUnsavedGuard } from '../ppc/sheets/unsaved';
import { erpDocPath } from './erpModules';

type Kind = 'batch' | 'distillation';
type Sheet = BatchSheet | DistillationSheet;
type Entry = { sheetKey: string; kind: Kind; version: number; revision: number; status: string; payload: Sheet; actor: string; submittedBy?: string; approvedBy?: string; createdAt: string };
type Context = { order: Record<string, unknown>; history: Entry[] };
const endpoint = '/erp/manufacturing/sheets';

function initial(kind: Kind, order: Record<string, unknown>): Sheet {
  const common = { id: 0, workOrderId: 0, sheetNo: 1, revisionNo: 0, number: '', batchNo: String(order.batch_no || '') || null,
    batchQty: Number(order.qty) || 0, uom: String(order.stock_uom || '') || null, remarks: null,
    preparedBy: null, checkedBy: null, approvedBy: null, submittedBy: null, submittedAt: null, approvedAt: null,
    createdBy: '', createdAt: '', updatedBy: null, updatedAt: null, version: 0, status: 'Draft', workOrder: null,
    balance: [], balanceResult: null };
  if (kind === 'batch') {
    const items = Array.isArray(order.required_items) ? order.required_items as Record<string, unknown>[] : [];
    return { ...common, batchSheetNumber: 'Batch sheet', batchDate: null, reactorNo: null, sapReference: null,
      formRevisionNo: null, formRevisionDate: null, safety: [], parameters: [], process: [],
      materials: items.map((r, i) => ({ rowNo: i + 1, itemCode: String(r.item_code || ''), itemName: String(r.item_name || r.item_code || ''),
        uom: String(r.stock_uom || r.uom || '') || null, perUnit: null, bomQty: r.required_qty == null ? null : Number(r.required_qty),
        toleranceQty: null, actualQty: null, difference: null, outOfTolerance: false, remarks: null })) } as BatchSheet;
  }
  return { ...common, number: 'Distillation sheet', distillationDate: null, vesselCode: null, vesselName: null, distilledBy: null,
    heatingGivenAt: null, heatingStoppedAt: null, distillationStartedAt: null, distillationCompletedAt: null,
    vacuumApplied: false, vacuumUnit: null, vacuumStartedAt: null, vacuumStoppedAt: null, totalCycleMinutes: null,
    chargeMaterial: null, chargeBy: null, vacuumPumpNo: null, boilerSetting: null, vacuumGivenAt: null, vacuumLockedAt: null,
    chargeStartedAt: null, chargeEndedAt: null, dropChecked: null, residueUnloadedAt: null, readings: [], fractions: [] } as DistillationSheet;
}

export default function ConnectedManufacturingSheets({ card }: { card: string }) {
  const { hasPermission } = useAuth();
  const route = resolveRoute('/ppc/work-orders');
  const canEdit = !!route && hasPermission(route.module.key, route.page?.key, 'Edit');
  const canCreate = !!route && hasPermission(route.module.key, route.page?.key, 'Create');
  const canApprove = !!route && hasPermission(route.module.key, route.page?.key, 'Approve');
  const safety = resolveRoute('/ppc/batch-safety-instructions');
  const mayAdd = !!safety && hasPermission(safety.module.key, safety.page?.key, 'Create');
  const [kind, setKind] = useState<Kind>('batch');
  const [sheetKey, setSheetKey] = useState<string>(() => crypto.randomUUID());
  const [ctx, setCtx] = useState<Context>();
  const [draft, setDraft] = useState<Sheet>();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selectedVersion, setSelectedVersion] = useState<number>();
  useUnsavedGuard(dirty);
  const entries = useMemo(() => (ctx?.history ?? []).filter(r => r.kind === kind && r.sheetKey === sheetKey).sort((a, b) => b.version - a.version), [ctx, kind, sheetKey]);
  const sheets = useMemo(() => Array.from(new Map((ctx?.history ?? []).filter(r => r.kind === kind).sort((a, b) => a.version - b.version).map(r => [r.sheetKey, r])).values()), [ctx, kind]);
  const latest = entries[0];
  const selected = selectedVersion == null ? latest : entries.find(r => r.version === selectedVersion);
  async function load() {
    const r = await apiClient.get<{ data: Context }>(endpoint, { params: { card } });
    setCtx(r.data.data);
    return r.data.data;
  }
  useEffect(() => {
    let live = true;
    setCtx(undefined); setDraft(undefined); setDirty(false); setError(''); setSelectedVersion(undefined);
    apiClient.get<{ data: Context }>(endpoint, { params: { card } }).then(r => { if (live) { setCtx(r.data.data); const first = r.data.data.history.find(h => h.kind === 'batch'); if (first) setSheetKey(first.sheetKey); } })
      .catch(e => { if (live) setError(erpError(e)); });
    return () => { live = false; };
  }, [card]);
  useEffect(() => {
    if (ctx) setDraft(selected ? structuredClone(selected.payload) : initial(kind, ctx.order));
  }, [ctx, kind, selected, sheetKey]);
  const editable = canEdit && (!!latest || canCreate) && (!latest || latest.status === 'Draft') && selectedVersion == null && !busy;
  const patch = (p: Partial<Sheet>) => { setDraft(d => d ? { ...d, ...p } as Sheet : d); setDirty(true); };
  async function action(action: 'save' | 'submit' | 'approve' | 'revise') {
    if (!draft || busy) return;
    if (action !== 'save' && dirty) { setError('Save the draft before continuing.'); return; }
    if (action === 'submit' && !window.confirm('Submit this sheet for approval?')) return;
    setBusy(true); setError('');
    try {
      await apiClient.post(endpoint, { card, kind, action, sheetKey, version: latest?.version ?? 0, payload: draft });
      await load();
      setDirty(false); setSelectedVersion(undefined);
    } catch (e) { setError(erpError(e)); } finally { setBusy(false); }
  }
  function changeKind(k: Kind) {
    if (k === kind || !confirmLeaveSheet()) return;
    setDirty(false); setSelectedVersion(undefined); setError(''); setKind(k);
    setSheetKey(ctx?.history.find(h => h.kind === k)?.sheetKey ?? crypto.randomUUID());
  }
  return <section className="space-y-4">
    <p className="text-sm text-ink-secondary">These sheets are shared by the linked Work Order and its Job Cards. Saving a sheet does not transfer or consume stock.</p>
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Manufacturing sheets">
      {(['batch', 'distillation'] as const).map(k => <button type="button" role="tab" aria-selected={kind === k} key={k}
        className={kind === k ? 'btn-primary' : 'btn-secondary'} onClick={() => changeKind(k)}>{k === 'batch' ? 'Batch Sheet' : 'Distillation Sheet'}</button>)}
    </div>
    {error && <p role="alert" className="text-danger">{error}</p>}
    {!ctx && !error && <p role="status">Loading sheets…</p>}
    {!ctx && error && <button className="btn-secondary" onClick={() => { setError(''); void load().catch(e => setError(erpError(e))); }}>Retry</button>}
    {ctx && <p>Work Order <Link className="text-brand-600" to={erpDocPath('Work Order', String(ctx.order.name))}>{String(ctx.order.name)}</Link> · {String(ctx.order.production_item || '')}</p>}
    {ctx && <div className="flex flex-wrap items-center gap-2">
      <label>Sheet <select className="ctl" value={sheetKey} onChange={e => {
        if (confirmLeaveSheet()) { setDirty(false); setSelectedVersion(undefined); setSheetKey(e.target.value); }
      }}>
        {!sheets.some(r => r.sheetKey === sheetKey) && <option value={sheetKey}>New draft</option>}
        {sheets.map(r => <option key={r.sheetKey} value={r.sheetKey}>{r.payload.batchNo || 'Batch'} � {r.status} � {r.sheetKey.slice(0, 8)}</option>)}
      </select></label>
      {canCreate && <button type="button" className="btn-secondary" disabled={busy} onClick={() => {
        if (confirmLeaveSheet()) { setDirty(false); setSelectedVersion(undefined); setSheetKey(crypto.randomUUID()); }
      }}>New sheet</button>}
    </div>}
    {draft && ctx && <>
      <div className="flex flex-wrap items-center gap-2">
        <b>{selected?.status ?? 'New draft'}</b><span>Revision {selected?.revision ?? 0}</span>{dirty && <span>Unsaved changes</span>}
        {entries.length > 0 && <select className="ctl" aria-label="Sheet history" value={selectedVersion ?? ''} onChange={e => {
          if (confirmLeaveSheet()) { setDirty(false); setSelectedVersion(e.target.value ? Number(e.target.value) : undefined); }
        }}><option value="">Current version</option>{entries.map(r => <option key={r.version} value={r.version}>Version {r.version} · {r.status} · {r.actor}</option>)}</select>}
      </div>
      {kind === 'batch' ? <BatchSheetForm draft={draft as BatchSheet} set={patch} readOnly={!editable} mayAddInstructions={mayAdd} />
        : <DistillationSheetForm draft={draft as DistillationSheet} set={patch} readOnly={!editable} />}
      <div className="flex flex-wrap gap-2">
        {editable && <button className="btn-primary" disabled={busy || (!!latest && !dirty)} onClick={() => void action('save')}>Save draft</button>}
        {canEdit && selectedVersion == null && latest?.status === 'Draft' && <button className="btn-secondary" disabled={busy || dirty} onClick={() => void action('submit')}>Submit</button>}
        {canApprove && selectedVersion == null && latest?.status === 'Submitted' && <button className="btn-primary" disabled={busy} onClick={() => void action('approve')}>Approve</button>}
        {canEdit && selectedVersion == null && latest && latest.status !== 'Draft' && <button className="btn-secondary" disabled={busy} onClick={() => void action('revise')}>New revision</button>}
      </div>
    </>}
  </section>;
}
