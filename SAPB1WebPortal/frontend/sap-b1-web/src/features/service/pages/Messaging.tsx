import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { Dialog } from '../kit/Dialog';
import { errorMessage } from './Items';
import './field.css';

type Tpl = { eventKey: string; body: string; enabled: boolean; custom: boolean };
type Data = { autoNotifications: boolean; otpDelivery: boolean; version: number; demo: boolean; templates: Tpl[]; updatedBy?: string; updatedAt?: string;
  history: { id: number; visitId: number; channel: string; recipient: string; event_: string; status: string; createdAt: string }[] };
type Wa = { configured: boolean; reachable: boolean; state: string; account: string | null; qr: string | null; automatic: boolean;
  recipients: { id: number; phone: string; full: string; label: string | null; addedBy: string }[] };

const tone = (s: string) => /^(Accepted|Sent|Delivered|Simulated|Read)/i.test(s) ? 'ok' : /^(Failed|Rejected)/i.test(s) ? 'bad' : /^(Held)/i.test(s) ? 'hold' : 'wait';

function Step({ n, title, state, children }: { n: number; title: string; state: 'done' | 'todo' | 'blocked'; children: React.ReactNode }) {
  return (
    <li className="msg-step" data-state={state}>
      <span className="msg-n" aria-hidden>{state === 'done' ? '✓' : n}</span>
      <div className="msg-body"><h3>{title}<small>{state === 'done' ? 'Done' : state === 'blocked' ? 'Waiting for the step above' : 'To do'}</small></h3>{children}</div>
    </li>
  );
}

function WhatsAppPanel({ onMessage }: { onMessage: (m: string) => void }) {
  const [wa, setWa] = useState<Wa>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => { apiClient.get('/service/messaging/whatsapp').then(r => { setWa(r.data.data); setError(''); }).catch(e => setError(errorMessage(e))); }, []);
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [load]);
  async function run(key: string, call: () => Promise<unknown>, done?: string) {
    setError(''); setBusy(key);
    try { await call(); if (done) onMessage(done); load(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(''); }
  }
  const connected = wa?.state === 'Connected';
  const reach = !!wa?.reachable;
  return (
    <section className="msg-card" aria-labelledby="msg-wa">
      <header className="msg-head">
        <h2 id="msg-wa">WhatsApp connection</h2>
        <span className="msg-pill" data-tone={!wa ? 'wait' : connected ? 'ok' : reach ? 'hold' : 'bad'}>
          {!wa ? 'Checking…' : connected ? `Connected${wa.account ? ` · ${wa.account}` : ''}` : reach ? wa.state : 'Bridge not running'}</span>
      </header>
      {error && <p role="alert" className="msg-alert">{error}</p>}
      {wa && !wa.configured && <p className="msg-alert">The WhatsApp bridge is not switched on for this portal. Start the portal with <code>.\Start-ServicePortal.ps1 -Bridge</code>.</p>}
      <ol className="msg-steps">
        <Step n={1} title="Start the WhatsApp bridge" state={reach ? 'done' : 'todo'}>
          {!reach && <p>The bridge program is not answering. In a PowerShell window run <code>.\Start-WhatsAppBridge.ps1</code> (or start the portal with <code>-Bridge</code>). This page updates by itself.</p>}
          {reach && <p>The bridge is running.</p>}
        </Step>
        <Step n={2} title="Link the sender phone" state={connected ? 'done' : reach ? 'todo' : 'blocked'}>
          {reach && !connected && <>
            <p>Click <b>Connect</b>, then scan the code on the sender phone: WhatsApp → Linked devices → Link a device. Use a dedicated account.</p>
            <div className="msg-row"><button className="btn-primary" disabled={busy !== '' || wa?.state === 'Connecting'} onClick={() => void run('c', () => apiClient.post('/service/messaging/whatsapp/connect'))}>{busy === 'c' ? 'Starting…' : wa?.state === 'Connecting' ? 'Waiting for the code…' : 'Connect'}</button></div>
            {wa?.qr && <figure className="msg-qr"><img src={wa.qr} alt="WhatsApp link code" /><figcaption>Scan with the sender phone. It refreshes by itself.</figcaption></figure>}
          </>}
          {connected && <div className="msg-row"><span>Sender phone linked.</span><button className="btn" disabled={busy !== ''} onClick={() => void run('d', () => apiClient.post('/service/messaging/whatsapp/disconnect'))}>Disconnect</button></div>}
        </Step>
        <Step n={3} title="Approve the numbers that may be messaged" state={wa && wa.recipients.length ? 'done' : 'todo'}>
          <p>Only these numbers receive anything, including customer sign-in codes during testing. Nobody else is ever messaged.</p>
          <form className="msg-add" onSubmit={e => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
            void run('a', async () => { await apiClient.post('/service/messaging/whatsapp/recipients', { phone: String(f.get('phone')).trim(), label: String(f.get('label') ?? '').trim() || null }); form.reset(); }, 'Number approved.'); }}>
            <label>Number<input className="ctl" name="phone" required placeholder="+91XXXXXXXXXX" inputMode="tel" /></label>
            <label>Label<input className="ctl" name="label" maxLength={100} placeholder="e.g. My test phone" /></label>
            <button className="btn-primary" disabled={busy !== ''}>Approve number</button>
          </form>
          <ul className="msg-nums">
            {wa?.recipients.map(r => (
              <li key={r.id}><span className="msg-num"><b>•••• {r.phone.slice(-4)}</b>{r.label && <small>{r.label}</small>}<small>added by {r.addedBy}</small></span>
                <span className="msg-row">
                  <button className="btn" disabled={!connected || busy !== ''} title={connected ? 'Sends one test message to this number' : 'Connect WhatsApp first (step 2)'}
                    onClick={() => void run('t' + r.id, () => apiClient.post('/service/messaging/whatsapp/test', { phone: r.full }), 'Test message sent. Check the phone.')}>{busy === 't' + r.id ? 'Sending…' : 'Send test'}</button>
                  <button className="btn" disabled={busy !== ''} aria-label={`Remove number ending ${r.phone.slice(-4)}`} onClick={() => void run('r', () => apiClient.delete(`/service/messaging/whatsapp/recipients/${r.id}`))}>Remove</button>
                </span></li>))}
            {wa && wa.recipients.length === 0 && <li className="msg-none">No approved numbers yet.</li>}
          </ul>
          {!connected && wa && wa.recipients.length > 0 && <p className="msg-hint">“Send test” unlocks once step 2 shows Connected.</p>}
        </Step>
      </ol>
    </section>
  );
}

function Toggle({ label, help, on, disabled, onChange }: { label: string; help: string; on: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="msg-toggle">
      <span><b>{label}</b><small>{help}</small></span>
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      <i aria-hidden />
    </label>
  );
}

export default function Messaging() {
  const [d, setD] = useState<Data>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<{ auto: boolean; otp: boolean }>();
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => { apiClient.get('/service/messaging').then(r => setD(r.data.data)).catch(e => setError(errorMessage(e))); }, []);
  useEffect(load, [load]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(''), 5000); return () => clearTimeout(t); }, [note]);
  async function save(auto: boolean, otp: boolean) {
    setError(''); setNote(''); setSaving(true);
    try { await apiClient.post('/service/messaging', { autoNotifications: auto, otpDelivery: otp, version: d?.version ?? 0 }); setNote('Saved.'); load(); } catch (e) { setError(errorMessage(e)); } finally { setSaving(false); setPending(undefined); }
  }
  function change(auto: boolean, otp: boolean) { if (auto || otp) setPending({ auto, otp }); else void save(auto, otp); }
  async function saveTemplate(t: Tpl, body: string) {
    setError(''); setNote('');
    try { await apiClient.post('/service/messaging/templates', { eventKey: t.eventKey, body, enabled: t.enabled }); setNote(`Template “${t.eventKey}” saved.`); load(); } catch (e) { setError(errorMessage(e)); }
  }
  const anyOn = !!d && (d.autoNotifications || d.otpDelivery);
  return (
    <ServicePage title="Messaging" subtitle="WhatsApp setup, delivery switches and message templates" trail={['Settings']}>
      <div className="msg-wrap">
        <div className="msg-banner" data-on={anyOn}>{anyOn ? 'Real delivery is ON for this company.' : 'Everything is OFF. Nothing is sent to anyone until you switch it on below.'}</div>
        {error && <p role="alert" className="msg-alert">{error}</p>}{note && <p role="status" className="msg-ok">{note}</p>}
        <WhatsAppPanel onMessage={setNote} />
        {d && <>
          <section className="msg-card" aria-labelledby="msg-sw">
            <header className="msg-head"><h2 id="msg-sw">Delivery switches</h2></header>
            {d.demo && <p className="msg-hint">Demo mode: messages go to a test inbox, never to a real phone.</p>}
            <Toggle label="Ticket and assignment notifications" help="Acknowledgements, assignment, travel and arrival updates, reminders, feedback requests." on={d.autoNotifications} disabled={saving} onChange={v => change(v, d.otpDelivery)} />
            <Toggle label="Sign-in and closure codes" help="One-time codes for customer sign-in and for closing a visit." on={d.otpDelivery} disabled={saving} onChange={v => change(d.autoNotifications, v)} />
            <p className="msg-hint">Only users with the Approve permission can change these. {d.updatedBy ? `Last changed by ${d.updatedBy}.` : 'Never switched on.'} Old events are never sent.</p>
          </section>
          <section className="msg-card" aria-labelledby="msg-tp">
            <header className="msg-head"><h2 id="msg-tp">Message templates</h2></header>
            <div className="msg-tpls">
              {d.templates.map(t => <form key={t.eventKey} onSubmit={e => { e.preventDefault(); void saveTemplate(t, String(new FormData(e.currentTarget).get('body'))); }}>
                <label><b>{t.eventKey}</b>{t.custom && <em>edited</em>}<textarea className="ctl" name="body" defaultValue={t.body} maxLength={500} rows={3} /></label>
                <button className="btn">Save</button></form>)}
            </div>
            <p className="msg-hint">Codes are added by the system and can never be part of a template.</p>
          </section>
          <section className="msg-card" aria-labelledby="msg-hi">
            <header className="msg-head"><h2 id="msg-hi">Recent messages</h2></header>
            <div className="overflow-x-auto"><table className="msg-table"><thead><tr><th>When</th><th>Event</th><th>To</th><th>Status</th></tr></thead>
              <tbody>{d.history.map(h => <tr key={h.id}><td>{h.createdAt.slice(0, 16).replace('T', ' ')}</td><td>{h.event_}</td><td>{h.recipient}</td><td><span className="msg-pill" data-tone={tone(h.status)}>{h.status}</span></td></tr>)}
                {d.history.length === 0 && <tr><td colSpan={4} className="msg-none">No messages yet.</td></tr>}</tbody></table></div>
          </section>
        </>}
      </div>
      {pending && (
        <Dialog title="Switch on real message delivery?" busy={saving} onClose={() => setPending(undefined)}>
          <div className="dlg-grid">
            <p>Customers and technicians of this company will start receiving WhatsApp messages for <b>new</b> events. Old events and unapproved numbers are never messaged.</p>
            <dl className="dlg-facts"><dt>Notifications</dt><dd>{pending.auto ? 'ON' : 'OFF'}</dd><dt>Codes</dt><dd>{pending.otp ? 'ON' : 'OFF'}</dd></dl>
            <div className="dlg-actions"><button type="button" className="btn" disabled={saving} onClick={() => setPending(undefined)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={() => void save(pending.auto, pending.otp)}>{saving ? 'Saving…' : 'Switch on'}</button></div>
          </div>
        </Dialog>)}
    </ServicePage>
  );
}
