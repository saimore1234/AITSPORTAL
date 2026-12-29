import { useMemo, useState } from 'react';
import { History, MessageSquare, Send, Trash2 } from 'lucide-react';
import { erp, erpError } from '../../api/erp';
import { Alert, Empty, fmtDate } from './ui';
import type { usePanel } from './DocumentSidebar';

type Entry = { at: string; kind: 'comment' | 'sync' | 'panel'; title: string; detail?: string; by?: string; id?: number; tone?: string };

/** Comments box + a single chronological timeline of comments, assignment/tag/share events and synchronisation history. */
export default function Activity({ docKey, panelState, history, canComment }: {
  docKey?: string; panelState: ReturnType<typeof usePanel>; history?: { at: string; action: string; outcome: string; detail?: string; actedBy: string }[]; canComment: boolean;
}) {
  const { panel, reload } = panelState;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    panel?.comments.forEach((c) => out.push({ at: c.at, kind: 'comment', title: c.by, detail: c.value, by: c.by, id: c.id }));
    panel?.assigned.forEach((a) => out.push({ at: a.at, kind: 'panel', title: `${a.by} assigned this to ${a.value}` }));
    history?.forEach((h) => out.push({ at: h.at, kind: 'sync', title: `${h.action} · ${h.outcome}`, detail: h.detail, by: h.actedBy, tone: h.outcome === 'ok' ? 'ok' : 'bad' }));
    return out.sort((a, b) => +new Date(b.at) - +new Date(a.at));
  }, [panel, history]);

  async function post() {
    const v = text.trim();
    if (!docKey || !v) return;
    setBusy(true); setErr('');
    try { await erp.addNote(docKey, 'comment', v); setText(''); await reload(); } catch (e) { setErr(erpError(e)); } finally { setBusy(false); }
  }
  async function remove(id: number) {
    if (!docKey) return;
    try { await erp.removeNote(docKey, id); await reload(); } catch (e) { setErr(erpError(e)); }
  }

  return (
    <div className="ed-activity">
      <h2><MessageSquare size={17} /> Comments &amp; activity</h2>
      {!docKey && <Alert tone="info" role="status">Save the document to add comments.</Alert>}
      {docKey && canComment && (
        <div className="ed-comment-box">
          <textarea className="input-field" rows={2} maxLength={1000} value={text} placeholder="Add a comment…" aria-label="Add a comment" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void post(); } }} />
          <button type="button" className="doc-primary" disabled={busy || !text.trim()} onClick={post}><Send size={14} /> Comment</button>
        </div>
      )}
      {err && <Alert>{err}</Alert>}
      {entries.length === 0 ? <Empty title="No activity yet">Comments, assignments and AITS Portal synchronisation events will appear here.</Empty> : (
        <ol className="ed-timeline">
          {entries.map((e, i) => (
            <li key={i} data-kind={e.kind} data-tone={e.tone}>
              <span className="ed-dot" aria-hidden>{e.kind === 'comment' ? <MessageSquare size={11} /> : <History size={11} />}</span>
              <div>
                <b>{e.title}</b> <small>{fmtDate(e.at)}</small>
                {e.detail && <p>{e.detail}</p>}
                {e.kind === 'comment' && e.by === panel?.me && e.id != null && <button type="button" className="ed-x" aria-label="Delete comment" onClick={() => remove(e.id!)}><Trash2 size={12} /></button>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
