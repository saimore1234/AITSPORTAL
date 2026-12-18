import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../../api/client';
import { FlowPage as ServicePage } from '../kit/FlowPage';
import { errorMessage } from './Items';
import './field.css';

type Tpl = { eventKey: string; body: string; enabled: boolean; custom: boolean };
type Data = { autoNotifications: boolean; otpDelivery: boolean; version: number; demo: boolean; templates: Tpl[]; updatedBy?: string; updatedAt?: string;
  history: { id: number; visitId: number; channel: string; recipient: string; event_: string; status: string; createdAt: string }[] };

type Wa = { configured: boolean; reachable: boolean; state: string; account: string | null; qr: string | null; automatic: boolean;
  recipients: { id: number; phone: string; full: string; label: string | null; addedBy: string }[] };

function WhatsAppPanel() {
  const [wa, setWa] = useState<Wa>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(() => { apiClient.get('/service/messaging/whatsapp').then(r => setWa(r.data.data)).catch(e => setError(errorMessage(e))); }, []);
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [load]);
  async function run(call: () => Promise<unknown>, done?: string) {
    setError(''); setNote('');
    try { await call(); if (done) setNote(done); load(); } catch (e) { setError(errorMessage(e)); }
  }
  return (
    <section className="panel p-5 space-y-3">
      <h2 className="font-semibold">WhatsApp connection</h2>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}{note && <p role="status" className="text-sm">{note}</p>}
      {wa && !wa.configured && <p className="text-sm">The WhatsApp bridge is not switched on for this portal. Start it with <code>Start-WhatsAppBridge.ps1</code> and start the portal with <code>WhatsApp__BridgeEnabled=true</code>.</p>}
      {wa?.configured && !wa.reachable && <p className="text-sm">The bridge does not answer. Run <code>Start-WhatsAppBridge.ps1</code>.</p>}
      {wa?.reachable && <>
        <p className="text-sm">Status: <b>{wa.state}</b>{wa.account ? ` · ${wa.account}` : ''}{wa.automatic ? ' · automatic sending ON' : ' · automatic sending OFF'}</p>
        {wa.qr && <div><img src={wa.qr} alt="WhatsApp QR code" className="h-56 w-56" /><p className="text-xs opacity-70">On the sender phone: WhatsApp → Linked devices → Link a device. Use a dedicated account.</p></div>}
        <div className="flex gap-2">
          <button className="btn" onClick={() => void run(() => apiClient.post('/service/messaging/whatsapp/connect'))} disabled={wa.state === 'Connected' || wa.state === 'Connecting'}>Connect</button>
          <button className="btn" onClick={() => void run(() => apiClient.post('/service/messaging/whatsapp/disconnect'))}>Disconnect</button>
        </div>
        <h3 className="font-medium">Approved numbers</h3>
        <p className="text-xs opacity-70">Messages can only go to these numbers. Nobody else, including existing customers, is ever messaged.</p>
        <form className="flex gap-2 items-end" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(() => apiClient.post('/service/messaging/whatsapp/recipients', { phone: String(f.get('phone')).trim(), label: String(f.get('label') ?? '') }), 'Number approved.'); e.currentTarget.reset(); }}>
          <label>Number<input className="ctl" name="phone" required placeholder="+91…" /></label><label>Label<input className="ctl" name="label" maxLength={100} /></label><button className="btn-primary">Approve</button>
        </form>
        {wa.recipients.map(r => (
          <div key={r.id} className="flex gap-2 items-center text-sm"><span>{r.phone}{r.label ? ` · ${r.label}` : ''}</span>
            <button className="btn" disabled={wa.state !== 'Connected'} onClick={() => void run(() => apiClient.post('/service/messaging/whatsapp/test', { phone: r.full }), 'Test message sent. Check the phone.')}>Send test</button>
            <button className="btn" onClick={() => void run(() => apiClient.delete(`/service/messaging/whatsapp/recipients/${r.id}`))}>Remove</button></div>))}
      </>}
    </section>
  );
}

export default function Messaging() {
  const [d, setD] = useState<Data>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(() => { apiClient.get('/service/messaging').then(r => setD(r.data.data)).catch(e => setError(errorMessage(e))); }, []);
  useEffect(load, [load]);
  async function save(auto: boolean, otp: boolean) {
    if ((auto || otp) && !window.confirm('Switch ON real message delivery for this company? Customers and technicians will start receiving WhatsApp messages for new events (never for old ones).')) return;
    setError(''); setNote('');
    try { await apiClient.post('/service/messaging', { autoNotifications: auto, otpDelivery: otp, version: d?.version ?? 0 }); setNote('Saved.'); load(); } catch (e) { setError(errorMessage(e)); }
  }
  async function saveTemplate(t: Tpl, body: string) {
    setError(''); setNote('');
    try { await apiClient.post('/service/messaging/templates', { eventKey: t.eventKey, body, enabled: t.enabled }); setNote('Template saved.'); load(); } catch (e) { setError(errorMessage(e)); }
  }
  return (
    <ServicePage title="Messaging" subtitle="Everything is OFF until you switch it on here" trail={['Settings']}>
      {error && <p role="alert" className="text-red-700 text-sm">{error}</p>}{note && <p role="status" className="text-sm">{note}</p>}
      <WhatsAppPanel />
      {d && <>
        <section className="panel p-5 space-y-3">
          <h2 className="font-semibold">Delivery switches</h2>
          {d.demo && <p className="text-sm">Demo mode: messages go to a test inbox, never to a real phone.</p>}
          <label className="flex gap-2 items-center"><input type="checkbox" checked={d.autoNotifications} onChange={e => void save(e.target.checked, d.otpDelivery)} />Send ticket and assignment notifications</label>
          <label className="flex gap-2 items-center"><input type="checkbox" checked={d.otpDelivery} onChange={e => void save(d.autoNotifications, e.target.checked)} />Send sign-in and closure codes</label>
          <p className="text-xs opacity-70">Only users with the Approve permission can change these. {d.updatedBy ? `Last changed by ${d.updatedBy}.` : 'Never switched on.'}</p>
        </section>
        <section className="panel p-5 space-y-3"><h2 className="font-semibold">Templates</h2>
          {d.templates.map(t => <form key={t.eventKey} className="space-y-1" onSubmit={e => { e.preventDefault(); void saveTemplate(t, String(new FormData(e.currentTarget).get('body'))); }}>
            <label>{t.eventKey}<textarea className="ctl" name="body" defaultValue={t.body} maxLength={500} rows={2} /></label>
            <button className="btn">Save</button></form>)}
          <p className="text-xs opacity-70">Codes are added by the system and can never be part of a template.</p>
        </section>
        <section className="panel p-0 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left"><th className="p-3">When</th><th>Event</th><th>To</th><th>Status</th></tr></thead>
          <tbody>{d.history.map(h => <tr key={h.id} className="border-t"><td className="p-3">{h.createdAt.slice(0, 16).replace('T', ' ')}</td><td>{h.event_}</td><td>{h.recipient}</td><td>{h.status}</td></tr>)}
            {d.history.length === 0 && <tr><td colSpan={4} className="p-6 text-center opacity-70">No messages yet.</td></tr>}</tbody></table></section>
      </>}
    </ServicePage>
  );
}
