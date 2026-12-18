import { useCallback, useEffect, useState } from 'react';
import axios, { isAxiosError } from 'axios';
import { apiClient } from '../../api/client';
import { compressImage } from '../service/kit/Attachments';

// Customer self-service. Separate from portal sign-in: a customer proves a registered WhatsApp number with a one-time code and receives a short-lived
// session that only ever reaches their own equipment and tickets. The session lives in this tab only (sessionStorage).
const http = axios.create({ baseURL: apiClient.defaults.baseURL, timeout: 60_000 });
const KEY = 'customer_session';
const authed = () => ({ headers: { 'X-Customer-Session': sessionStorage.getItem(KEY) ?? '' } });
const say = (e: unknown) => (isAxiosError(e) ? (e.response?.data as { message?: string } | undefined)?.message : undefined) ?? 'Something went wrong. Please try again.';

type Equip = { id: number; code: string; siteCode: string; item: string; serial: string; status: string; warrantyEnd: string | null; amcEnd: string | null; photo: number | null };
type TicketRow = { id: number; number: string; state: string; priority: string; category: string; description: string; technician: string | null; siteCode: string; kind: string; rating: number | null; visitDate: string };
type Contract = { amcNumber: string; contractType: string; status: string; startDate: string; endDate: string; frequency: string; siteCode: string; equipmentCount: number };
type Me = { customer: string; sites: { code: string; site: string; city: string | null }[]; equipment: Equip[]; tickets: TicketRow[]; contracts: Contract[]; upcoming: { number: string; visitDate: string; siteCode: string }[] };
const CATEGORIES = ['No power / not starting', 'Leakage', 'Noise / vibration', 'Poor performance', 'Error code / alarm', 'Breakdown', 'Other'];

function Photo({ id }: { id: number | null }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!id) return;
    let made: string | undefined; let stop = false;
    http.get(`/customer-portal/attachments/${id}/thumb`, { ...authed(), responseType: 'blob' }).then(r => { if (!stop) { made = URL.createObjectURL(r.data as Blob); setUrl(made); } }).catch(() => undefined);
    return () => { stop = true; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  return url ? <img src={url} alt="Equipment" className="h-14 w-14 rounded-md object-cover" /> : <span className="h-14 w-14 rounded-md bg-slate-100 inline-block" aria-hidden />;
}

function Rate({ ticket, done, say: tell }: { ticket: TicketRow; done: () => void; say: (m: string) => void }) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  async function send() {
    try { await http.post(`/customer-portal/tickets/${ticket.id}/feedback`, { rating: stars, comment: comment.trim() || null }, authed()); done(); }
    catch (err) { tell(say(err)); }
  }
  return (
    <div className="mt-2 space-y-2">
      <div role="radiogroup" aria-label="Rate this visit" className="flex gap-1">
        {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} out of 5`} className={`h-9 w-9 rounded-md border ${stars >= n ? 'bg-amber-400 border-amber-500' : 'bg-white'}`} onClick={() => setStars(n)}>{n}</button>)}
      </div>
      <input className="ctl" aria-label="Comment" placeholder="Comment (optional)" maxLength={500} value={comment} onChange={e => setComment(e.target.value)} />
      <button className="btn-primary" disabled={!stars} onClick={() => void send()}>Send feedback</button>
    </div>
  );
}

async function downloadReport(id: number) {
  const r = await http.get(`/customer-portal/tickets/${id}/report.pdf`, { ...authed(), responseType: 'blob' });
  const href = URL.createObjectURL(new Blob([r.data as Blob], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = href; a.download = `service-report-${id}.pdf`; a.click();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

export default function CustomerHome() {
  const [company, setCompany] = useState(new URLSearchParams(location.search).get('company') ?? '');
  const [mobile, setMobile] = useState('');
  const [asked, setAsked] = useState(false);
  const [me, setMe] = useState<Me>();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [site, setSite] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [files, setFiles] = useState<File[]>([]);

  const load = useCallback(async () => {
    if (!sessionStorage.getItem(KEY)) return;
    try { setMe((await http.get('/customer-portal/me', authed())).data.data); } catch { sessionStorage.removeItem(KEY); setMe(undefined); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function ask(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg('');
    try { await http.post('/customer-portal/otp/request', { company: company.trim(), mobile: mobile.trim() }); setAsked(true); setMsg('If this number is registered, a code has been sent to its WhatsApp. It is valid for 10 minutes.'); }
    catch (err) { setMsg(say(err)); } finally { setBusy(false); }
  }
  async function verify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setMsg('');
    try {
      const code = String(new FormData(e.currentTarget).get('code') ?? '');
      const r = await http.post('/customer-portal/otp/verify', { company: company.trim(), mobile: mobile.trim(), code });
      sessionStorage.setItem(KEY, r.data.data.token); setAsked(false); await load();
    } catch (err) { setMsg(say(err)); } finally { setBusy(false); }
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setMsg('');
    const f = new FormData(e.currentTarget); const s = (k: string) => String(f.get(k) ?? '').trim();
    try {
      const r = await http.post('/customer-portal/tickets', { customerId: 0, siteCode: site, equipmentIds: picked, category: s('category'), subcategory: null, priority: s('priority'), description: s('description'),
        preferredDate: s('preferredDate') || null, contactName: s('contactName') || null, contactPhone: s('contactPhone') || null }, authed());
      const { id, number } = r.data.data;
      if (files.length) {
        const form = new FormData();
        for (const file of files) form.append('files', await compressImage(file));
        await http.post(`/customer-portal/tickets/${id}/photos`, form, authed());
      }
      setMsg(`Request ${number} registered.`); setPicked([]); setFiles([]); (e.target as HTMLFormElement).reset(); await load();
    } catch (err) { setMsg(say(err)); } finally { setBusy(false); }
  }
  async function signOut() { try { await http.post('/customer-portal/logout', {}, authed()); } catch { /* ignore */ } sessionStorage.removeItem(KEY); setMe(undefined); }

  const machines = (me?.equipment ?? []).filter(a => a.siteCode === site && a.status === 'Active');
  return (
    <main className="mx-auto max-w-3xl p-4 space-y-4">
      <header className="flex justify-between items-center"><div><small>CUSTOMER CARE</small><h1 className="text-xl font-semibold">My service</h1></div>
        {me && <button className="btn" onClick={() => void signOut()}>Sign out</button>}</header>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {!me ? (
        <section className="panel p-5 space-y-3">
          <h2 className="font-semibold">Sign in with your registered WhatsApp number</h2>
          <p className="text-sm opacity-80">Never share the code with anyone, including our technicians.</p>
          <form className="space-y-3" onSubmit={e => void ask(e)}>
            <label className="block">Company code<input className="ctl" required value={company} onChange={e => setCompany(e.target.value)} maxLength={64} /></label>
            <label className="block">Registered mobile (with country code)<input className="ctl" type="tel" required pattern="\+[1-9][0-9]{7,14}" placeholder="+91…" value={mobile} onChange={e => setMobile(e.target.value)} /></label>
            <button className="btn-primary" disabled={busy}>Send code</button>
          </form>
          {asked && <form className="space-y-3" onSubmit={e => void verify(e)}>
            <label className="block">Six-digit code<input className="ctl" name="code" required inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" /></label>
            <button className="btn-primary" disabled={busy}>Sign in</button></form>}
        </section>
      ) : (
        <>
          <section className="panel p-5 space-y-2"><h2 className="font-semibold">{me.customer}</h2>
            {me.equipment.length === 0 && <p className="text-sm">No equipment is registered yet.</p>}
            {me.equipment.map(a => (
              <div key={a.id} className="flex gap-3 items-center"><Photo id={a.photo} /><div className="text-sm"><b>{a.item}</b> · {a.serial}<div className="opacity-70">{a.code} · {a.status}
                {a.warrantyEnd ? ` · Warranty to ${a.warrantyEnd.slice(0, 10)}` : ''}{a.amcEnd ? ` · AMC to ${a.amcEnd.slice(0, 10)}` : ''}</div></div></div>))}
          </section>
          <form className="panel p-5 space-y-3 field-flow" onSubmit={e => void submit(e)}>
            <h2 className="font-semibold">Report a problem</h2>
            <label>Location<select className="ctl" required value={site} onChange={e => { setSite(e.target.value); setPicked([]); }}>
              <option value="">Select…</option>{me.sites.map(s => <option key={s.code} value={s.code}>{s.site}{s.city ? ` · ${s.city}` : ''}</option>)}</select></label>
            <fieldset>{machines.map(a => <label key={a.id} className="flex gap-2 items-center"><input type="checkbox" checked={picked.includes(a.id)}
              onChange={e => setPicked(e.target.checked ? [...picked, a.id] : picked.filter(x => x !== a.id))} />{a.item} · {a.serial}</label>)}</fieldset>
            <label>Problem type<select className="ctl" name="category">{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
            <label>Priority<select className="ctl" name="priority" defaultValue="Medium">{['Critical', 'High', 'Medium', 'Low'].map(p => <option key={p}>{p}</option>)}</select></label>
            <label>Preferred date<input className="ctl" type="date" name="preferredDate" /></label>
            <label>Contact person<input className="ctl" name="contactName" maxLength={120} /></label>
            <label>Contact mobile<input className="ctl" name="contactPhone" placeholder="+91…" /></label>
            <label>Describe the problem<textarea className="ctl" name="description" required minLength={5} maxLength={1000} rows={3} /></label>
            <label>Photographs<input type="file" accept="image/*" multiple capture="environment" onChange={e => setFiles(Array.from(e.target.files ?? []).slice(0, 10))} /></label>
            <button className="btn-primary" disabled={busy || !picked.length}>Submit request</button>
          </form>
          {me.contracts.length > 0 && <section className="panel p-5 space-y-2"><h2 className="font-semibold">My maintenance contracts</h2>
            {me.contracts.map(c => <div key={c.amcNumber} className="text-sm border-t pt-2"><b>{c.amcNumber}</b> · {c.status} · {c.equipmentCount} machine(s)
              <div className="opacity-70">{c.startDate.slice(0, 10)} to {c.endDate.slice(0, 10)} · {c.frequency}</div></div>)}
            {me.upcoming.length > 0 && <div className="text-sm pt-2"><b>Upcoming visits</b>{me.upcoming.map(u => <div key={u.number} className="opacity-80">{u.visitDate.slice(0, 10)} · {u.number}</div>)}</div>}
          </section>}
          <section className="panel p-5 space-y-2"><h2 className="font-semibold">My requests</h2>
            {me.tickets.length === 0 && <p className="text-sm">No requests yet.</p>}
            {me.tickets.map(t => <div key={t.id} className="text-sm border-t pt-2"><b>{t.number}</b> · {t.state}{t.kind === 'Preventive' ? ' · Scheduled maintenance' : ` · ${t.priority}`}
              <div className="opacity-80">{t.kind === 'Preventive' ? `Visit on ${t.visitDate.slice(0, 10)}` : `${t.category}: ${t.description}`}</div>
              <div className="opacity-70">{t.technician ? `Technician: ${t.technician}` : 'Awaiting assignment'}</div>
              {t.state === 'Closed' && <div className="flex flex-wrap items-center gap-2 mt-1">
                <button className="btn-secondary" onClick={() => void downloadReport(t.id).catch(err => setMsg(say(err)))}>Download service report</button>
                {t.rating != null && <span>Your rating: {t.rating} / 5</span>}</div>}
              {t.state === 'Closed' && t.rating == null && <Rate ticket={t} done={() => void load()} say={setMsg} />}</div>)}
          </section>
        </>
      )}
    </main>
  );
}
