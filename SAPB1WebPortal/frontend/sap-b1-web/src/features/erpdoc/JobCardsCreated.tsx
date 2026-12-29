import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ClipboardList, ExternalLink, RefreshCw } from 'lucide-react';
import { erp, erpError } from '../../api/erp';
import './JobCardsCreated.css';

export default function JobCardsCreated({ order, onClose, onOpen }: { order: string; onClose: () => void; onOpen: (name: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [cards, setCards] = useState<{ name: string; status: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { const d = dialog.current; d?.showModal(); return () => { if (d?.open) d.close(); }; }, []);
  useEffect(() => {
    let active = true;
    const delay = () => new Promise<void>(resolve => window.setTimeout(resolve, 1200));
    async function load() {
      setLoading(true); setError('');
      try {
        for (let i = 0; i < 4; i++) {
          const page = await erp.list('Job Card', { columns: ['name', 'status'], filters: [['work_order', '=', order]], orderBy: 'name asc', start: 0, size: 100 });
          if (!active) return;
          const found = page.rows.map(r => ({ name: r.fields.name, status: r.fields.status })).filter(r => r.name);
          setCards(found);
          if (found.length || i === 3) break;
          await delay();
          if (!active) return;
        }
      } catch (e) { if (active) setError(erpError(e)); }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [order, attempt]);
  return <dialog ref={dialog} className="job-created-dialog" onCancel={e => { e.preventDefault(); onClose(); }} aria-labelledby="job-created-title">
    <header><div className="job-created-icon"><CheckCircle2 size={25} /></div><div><small>Submission successful</small><h2 id="job-created-title">Work Order submitted</h2></div></header>
    <p>Work Order <b>{order}</b></p>
    <section aria-live="polite">
      <h3><ClipboardList size={16} /> Linked Job Cards {cards.length > 0 && <span>{cards.length}</span>}</h3>
      {loading && <p className="job-created-loading">Checking AITS Portal for Job Cards…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && !cards.length && <p>No linked Job Cards were returned yet. Check the Work Order connections or refresh.</p>}
      <div className="job-created-list">{cards.map((card, i) => <button type="button" key={card.name} style={{ animationDelay: `${i * 90}ms` }} onClick={() => onOpen(card.name)}>
        <ClipboardList size={16} /><span><b>{card.name}</b><small>{card.status || 'Job Card'}</small></span><ExternalLink size={15} />
      </button>)}</div>
    </section>
    <footer><button type="button" className="doc-secondary" disabled={loading} onClick={() => setAttempt(n => n + 1)}><RefreshCw size={14} /> Refresh</button>
      <button type="button" className="doc-primary" onClick={onClose}>Done</button></footer>
  </dialog>;
}
