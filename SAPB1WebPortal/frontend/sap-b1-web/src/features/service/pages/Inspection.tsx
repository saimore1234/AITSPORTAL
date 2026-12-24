import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { AttachmentGallery } from '../kit/Attachments';
import { errorMessage } from './Items';
import './field.css';

type Line = { assetId: number; equipmentCode: string | null; item: string; serial: string; template: string | null; observed: string | null; rootCause: string | null; workPerformed: string | null;
  checklist: string | null; result: string | null; version: number | null; beforePhotos: number; afterPhotos: number };
type Check = { item: string; result: 'Pass' | 'Fail' | 'NA'; note: string | null };

function LineForm({ id, line, canEdit, reload, saved }: { id: string; line: Line; canEdit: boolean; reload: () => void; saved: (message: string) => void }) {
  const initial: Check[] = line.checklist ? JSON.parse(line.checklist) : (line.template ?? '').split('\n').map(x => x.trim()).filter(Boolean).map(item => ({ item, result: 'Pass', note: null }));
  const [list, setList] = useState<Check[]>(initial);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [saving,setSaving]=useState(false);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); if(saving)return;setSaving(true); setError(''); setNote('');
    const f = new FormData(e.currentTarget); const s = (k: string) => String(f.get(k) ?? '').trim();
    try {
      await apiClient.post(`/service/${id}/inspection`, { assetId: line.assetId, observed: s('observed'), rootCause: s('rootCause'), workPerformed: s('work'), result: s('result'),
        followUp: s('followUp') || null, checklist: list, version: line.version ?? 0 });
      setNote('Saved.'); saved(`Inspection saved for ${line.item} · ${line.serial}. Add the before and after photographs, then check out.`); reload();
    } catch (err) { setError(errorMessage(err)); } finally {setSaving(false)}
  }
  return (
    <form className="panel p-5 space-y-3" onSubmit={e => void save(e)}>
      <h3 className="font-semibold">{line.item} · {line.serial} <span className="opacity-60 text-sm">{line.equipmentCode}</span></h3>
      <fieldset className="space-y-1" disabled={!canEdit}><legend className="text-sm">Checklist</legend>
        {list.map((c, i) => <div key={i} className="flex gap-2 items-center"><span className="flex-1">{c.item}</span>
          <select className="ctl w-24" value={c.result} onChange={e => setList(list.map((x, j) => j === i ? { ...x, result: e.target.value as Check['result'] } : x))}><option>Pass</option><option>Fail</option><option>NA</option></select></div>)}
        {list.length === 0 && <p className="text-sm opacity-70">This item has no checklist template.</p>}
      </fieldset>
      <fieldset className="space-y-2" disabled={!canEdit}>
        <label>Observed issue<textarea className="ctl" name="observed" defaultValue={line.observed ?? ''} maxLength={1000} rows={2} /></label>
        <label>Root cause<input className="ctl" name="rootCause" defaultValue={line.rootCause ?? ''} maxLength={500} /></label>
        <label>Work performed<textarea className="ctl" name="work" required defaultValue={line.workPerformed ?? ''} maxLength={1000} rows={2} /></label>
        <label>Result<select className="ctl" name="result" defaultValue={line.result && line.result !== 'Pending' ? line.result : 'Serviced'}><option>Serviced</option><option>Follow-up</option><option>Pending</option></select></label>
        <label>Follow-up needed (if any)<input className="ctl" name="followUp" maxLength={400} /></label>
      </fieldset>
      <AttachmentGallery entityType="Ticket" entityId={id} category="BeforeService" equipmentId={line.assetId} title={`Before photographs (${line.beforePhotos})`} canUpload={false} canRemove={false} onChange={reload} />
      <AttachmentGallery entityType="Ticket" entityId={id} category="AfterService" equipmentId={line.assetId} title={`After photographs (${line.afterPhotos})`} canUpload={canEdit} canRemove={false} onChange={reload} />
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}{note && <p role="status" className="text-sm">{note}</p>}
      {canEdit && <button disabled={saving} className="btn-primary">{saving?'Saving…':'Save inspection'}</button>}
    </form>
  );
}

export default function Inspection() {
  const { id = '' } = useParams();
  const [d, setD] = useState<{ number: string; state: string; canEdit: boolean; lines: Line[] }>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const load = useCallback(() => { apiClient.get(`/service/${id}/inspection`).then(r => setD(r.data.data)).catch(e => setError(errorMessage(e))); }, [id]);
  useEffect(load, [load]);
  return (
    <ServicePage title={d ? `Inspection · ${d.number}` : 'Inspection'} subtitle={d ? `Status: ${d.state}. Check in at the site to edit; each item needs a record plus before and after photographs before checkout.` : undefined} trail={['Tickets']}>
      {!d&&!error&&<p role="status">Loading inspection…</p>}
      {error && <p role="alert">{error} <button className="btn-secondary" onClick={()=>{setError('');load()}}>Retry</button></p>}
      {saved && <p role="status" className="rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-800">{saved}</p>}
      {d?.lines.map(l => <LineForm key={`${l.assetId}-${l.version}`} id={id} line={l} canEdit={d.canEdit} reload={load} saved={setSaved} />)}
      <Link className="btn-secondary" replace to={'/service/calls?id='+id}>Return to visit</Link>
    </ServicePage>
  );
}
