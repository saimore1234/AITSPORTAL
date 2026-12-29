import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Bell, BellOff, Download, MessageSquare, Paperclip, Plus, Tag, Trash2, UserPlus, Users, X } from 'lucide-react';
import { erp, erpError, type Panel } from '../../api/erp';
import { Alert, fmtDate } from './ui';

export function usePanel(docKey: string | undefined) {
  const [panel, setPanel] = useState<Panel>();
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    if (!docKey) return;
    try { setPanel(await erp.panel(docKey)); setError(''); } catch (e) { setError(erpError(e)); }
  }, [docKey]);
  useEffect(() => { setPanel(undefined); void reload(); }, [reload]);
  return { panel, error, reload };
}

/** AITS Portal-style left panel: assigned to, attachments, tags, shared with, follow, ownership and sync facts. Every control calls the API. */
export default function DocumentSidebar({ docKey, canEdit, facts, extra, panelState }: {
  docKey?: string; canEdit: boolean; facts: { label: string; value: ReactNode }[]; extra?: ReactNode; panelState: ReturnType<typeof usePanel>;
}) {
  const { panel, error, reload } = panelState;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const file = useRef<HTMLInputElement>(null);

  async function act(work: () => Promise<unknown>) {
    setBusy(true); setMsg('');
    try { await work(); await reload(); } catch (e) { setMsg(erpError(e)); } finally { setBusy(false); }
  }
  if (!docKey) return <div className="ed-side-in"><p className="ed-muted">Save the document to use assignments, attachments and tags.</p>{extra}</div>;

  return (
    <div className="ed-side-in">
      {(error || msg) && <Alert>{error || msg}</Alert>}
      <Adder icon={<UserPlus size={15} />} title="Assigned to" docKey={docKey} users disabled={!canEdit || busy} placeholder="Search users…"
        items={panel?.assigned.map((a) => ({ id: a.id, label: a.value, hint: `by ${a.by}` })) ?? []}
        onAdd={(v) => act(() => erp.addNote(docKey, 'assign', v))} onRemove={(id) => act(() => erp.removeNote(docKey, id))} />

      <div className="ed-sb">
        <h3><Paperclip size={15} /> Attachments <small>{panel?.files.length ?? 0}</small></h3>
        <ul>
          {panel?.files.map((f) => (
            <li key={f.id}>
              <button type="button" className="ed-link" onClick={() => act(() => erp.downloadFile(docKey, f.id, f.name))} title={`Uploaded by ${f.by}, ${fmtDate(f.at)}`}><Download size={13} /> {f.name}</button>
              <small>{Math.max(1, Math.round(f.size / 1024))} KB</small>
              {canEdit && <button type="button" aria-label={`Remove ${f.name}`} className="ed-x" onClick={() => act(() => erp.removeFile(docKey, f.id))}><Trash2 size={13} /></button>}
            </li>
          ))}
          {panel && panel.files.length === 0 && <li className="ed-muted">No attachments yet.</li>}
        </ul>
        {canEdit && <>
          <input ref={file} type="file" hidden aria-label="Attach a file" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.docx,.csv,.txt"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void act(() => erp.upload(docKey, f)); }} />
          <button type="button" className="doc-secondary ed-wide" disabled={busy} onClick={() => file.current?.click()}><Plus size={14} /> Attach file</button>
          <small className="ed-muted">PDF, photo, XLSX, DOCX, CSV or TXT, up to 5 MB.</small>
        </>}
      </div>

      <Adder icon={<Tag size={15} />} title="Tags" docKey={docKey} disabled={!canEdit || busy} placeholder="Add a tag" chips
        items={panel?.tags.map((t) => ({ id: t.id, label: t.value })) ?? []}
        onAdd={(v) => act(() => erp.addNote(docKey, 'tag', v))} onRemove={(id) => act(() => erp.removeNote(docKey, id))} />

      <Adder icon={<Users size={15} />} title="Shared with" docKey={docKey} users disabled={!canEdit || busy} placeholder="Share with a user…"
        items={panel?.shared.map((s) => ({ id: s.id, label: s.value })) ?? []}
        onAdd={(v) => act(() => erp.addNote(docKey, 'share', v))} onRemove={(id) => act(() => erp.removeNote(docKey, id))} />

      <div className="ed-sb ed-row">
        <button type="button" className="doc-secondary" disabled={busy || !panel} aria-pressed={!!panel?.following}
          onClick={() => act(() => (panel?.following && panel.followId ? erp.removeNote(docKey, panel.followId) : erp.addNote(docKey, 'follow', '')))}>
          {panel?.following ? <><BellOff size={14} /> Unfollow</> : <><Bell size={14} /> Follow</>}
        </button>
        <span className="ed-muted" title="People following this document"><MessageSquare size={13} /> {panel?.comments.length ?? 0} comment{panel?.comments.length === 1 ? '' : 's'} · {panel?.followers ?? 0} following</span>
      </div>

      <dl className="ed-facts">{facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
      {extra}
    </div>
  );
}

function Adder({ icon, title, items, onAdd, onRemove, disabled, placeholder, users, docKey, chips }: {
  icon: ReactNode; title: string; items: { id: number; label: string; hint?: string }[]; onAdd: (v: string) => void; onRemove: (id: number) => void;
  disabled: boolean; placeholder: string; users?: boolean; docKey: string; chips?: boolean;
}) {
  const [v, setV] = useState('');
  const [found, setFound] = useState<{ username: string; displayName: string }[]>([]);
  const listId = `ed-ul-${title.replace(/\W/g, '')}`;
  useEffect(() => {
    if (!users || v.length < 1) { setFound([]); return; }
    const t = setTimeout(() => { erp.users(docKey, v).then(setFound).catch(() => setFound([])); }, 200);
    return () => clearTimeout(t);
  }, [v, users, docKey]);
  const submit = () => { const x = v.trim(); if (x) { onAdd(x); setV(''); } };
  return (
    <div className="ed-sb">
      <h3>{icon} {title} <small>{items.length}</small></h3>
      <ul className={chips ? 'ed-chips' : ''}>
        {items.map((i) => (
          <li key={i.id} title={i.hint}>
            <span>{i.label}</span>
            {!disabled && <button type="button" className="ed-x" aria-label={`Remove ${i.label}`} onClick={() => onRemove(i.id)}><X size={13} /></button>}
          </li>
        ))}
        {items.length === 0 && <li className="ed-muted">{title === 'Tags' ? 'No tags.' : 'Nobody yet.'}</li>}
      </ul>
      {!disabled && (
        <div className="ed-add">
          <input className="input-field" list={users ? listId : undefined} value={v} placeholder={placeholder} aria-label={title}
            onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} />
          {users && <datalist id={listId}>{found.map((u) => <option key={u.username} value={u.username}>{u.displayName}</option>)}</datalist>}
          <button type="button" className="doc-secondary" onClick={submit} aria-label={`Add to ${title}`}><Plus size={14} /></button>
        </div>
      )}
    </div>
  );
}
