import { useEffect, useState } from 'react';
import { authed, day, http, say } from './api';

export type Equip = { itemCode?:string; id: number; code: string; siteCode: string; item: string; serial: string; status: string; warrantyEnd: string | null; amcEnd: string | null; photo: number | null };
export type TicketRow = { id: number; number: string; state: string; priority: string; category: string; description: string; technician: string | null; siteCode: string; kind: string; rating: number | null; visitDate: string; confirmedAt?: string | null; requestedDate?: string | null; travelStatus?: string | null };
export type Contract = { id: number; amcNumber: string; contractType: string; status: string; startDate: string; endDate: string; frequency: string; siteCode: string; equipmentCount: number };
export type Upcoming = { id: number; number: string; state: string; visitDate: string; siteCode: string; confirmedAt?: string | null; requestedDate?: string | null };
export type Activity = { id: number; ev: string; visitId: number; number: string; at: string };
export type Attention = { kind: 'confirm' | 'code' | 'rate' | 'renew'; id: number; label: string; date: string | null };
export type Health = { openCalls: number; overdueVisits: number; closed90: number; lastServiceAt: string | null; nextVisit: string | null; avgRating: number | null; uncovered: number };
export type Me = { customer: string; sites: { address?:string; code: string; site: string; city: string | null }[]; equipment: Equip[]; tickets: TicketRow[]; contracts: Contract[]; upcoming: Upcoming[]; activity: Activity[]; attention: Attention[]; health: Health };

export const EVENT_LABEL: Record<string, string> = {
  Registered: 'Request registered', Scheduled: 'Visit scheduled', Assign: 'Technician assigned', Accept: 'Technician accepted', 'Start travel': 'Technician on the way', Arrived: 'Technician arrived',
  'Check in': 'Visit started', 'Check out': 'Work finished', Verify: 'Visit closed', Reschedule: 'Visit date changed', 'Reschedule requested': 'Date change requested', 'Reschedule declined': 'Date change declined',
  'Customer confirmed': 'You confirmed the date',
};
export const tone = (s: string) => s === 'Closed' ? 'ok' : ['In progress', 'Awaiting OTP', 'Work completed'].includes(s) ? 'busy' : 'wait';
export const stateLabel = (s: string) => ({ Planned: 'Registered', Assigned: 'Technician assigned', 'Work completed': 'Work completed', 'Awaiting OTP': 'Awaiting your code' } as Record<string, string>)[s] ?? s;
export const Chip = ({ t, children }: { t: string; children: React.ReactNode }) => <span className="cx-chip" data-tone={t}>{children}</span>;

export function Photo({ id }: { id: number | null }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!id) return;
    let made: string | undefined; let stop = false;
    http.get(`/customer-portal/attachments/${id}/thumb`, { ...authed(), responseType: 'blob' }).then(r => { if (!stop) { made = URL.createObjectURL(r.data as Blob); setUrl(made); } }).catch(() => undefined);
    return () => { stop = true; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  return url ? <img src={url} alt="Equipment" className="cx-photo" /> : <span className="cx-photo cx-photo-empty" aria-hidden>▣</span>;
}

/** One rating per closed visit. */
export function Rate({ id, done, say: tell }: { id: number; done: () => void; say: (m: string) => void }) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  async function send() {
    try { await http.post(`/customer-portal/tickets/${id}/feedback`, { rating: stars, comment: comment.trim() || null }, authed()); tell('Thank you for your feedback.'); done(); }
    catch (err) { tell(say(err)); }
  }
  return (
    <div className="cx-form" style={{ marginTop: 10 }}>
      <b>How was this visit?</b>
      <div role="radiogroup" aria-label="Rate this visit" className="cx-stars">
        {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" role="radio" aria-checked={stars === n} data-lit={stars >= n} aria-label={`${n} out of 5`} className="cx-star" onClick={() => setStars(n)}>{n}</button>)}
      </div>
      <input className="cx-in" aria-label="Comment" placeholder="Comment (optional)" maxLength={500} value={comment} onChange={e => setComment(e.target.value)} />
      <div><button className="cx-btn small" disabled={!stars} onClick={() => void send()}>Send feedback</button></div>
    </div>
  );
}

/** A visit that has not started: confirm the planned date, or ask for another. Nothing moves until the service team approves. */
export function VisitChoices({ v, done, say: tell }: { v: { id: number; visitDate: string; confirmedAt?: string | null; requestedDate?: string | null }; done: () => void; say: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [why, setWhy] = useState('');
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  async function confirm() { try { await http.post(`/customer-portal/tickets/${v.id}/confirm`, {}, authed()); tell('Thank you. The date is confirmed.'); done(); } catch (err) { tell(say(err)); } }
  async function ask() {
    try { await http.post(`/customer-portal/tickets/${v.id}/reschedule`, { date, reason: why }, authed()); setOpen(false); tell('Your request was sent. The date changes only after the service team approves it.'); done(); }
    catch (err) { tell(say(err)); }
  }
  return (
    <div style={{ marginTop: 10 }}>
      {v.requestedDate ? <Chip t="wait">Change to {day(v.requestedDate)} requested, waiting for approval</Chip> : <div className="cx-acts" style={{ marginTop: 0 }}>
        {v.confirmedAt ? <Chip t="ok">You confirmed {day(v.visitDate)}</Chip> : <button className="cx-btn small" onClick={() => void confirm()}>Confirm this date</button>}
        <button className="cx-btn ghost small" onClick={() => setOpen(!open)}>Ask for another date</button></div>}
      {open && !v.requestedDate && <div className="cx-form" style={{ marginTop: 12 }}>
        <div className="cx-grid">
          <label className="cx-field"><span>New date</span><input className="cx-in" type="date" min={tomorrow} value={date} onChange={e => setDate(e.target.value)} /></label>
          <label className="cx-field"><span>Reason</span><input className="cx-in" maxLength={300} value={why} onChange={e => setWhy(e.target.value)} placeholder="Why do you need another date?" /></label>
        </div>
        <div><button className="cx-btn small" disabled={!date || why.trim().length < 3} onClick={() => void ask()}>Send request</button></div></div>}
    </div>
  );
}

export function Notice({ text, onClose }: { text: string; onClose: () => void }) {
  if (!text) return null;
  return <div role="status" className="cx-notice"><span>{text}</span><button className="cx-link" onClick={onClose} aria-label="Dismiss">Dismiss</button></div>;
}
