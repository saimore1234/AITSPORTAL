import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { http, say } from './api';
import './customer.css';

type Link = { mode: string; amount: number; currency: string; invoice: string; number: string; status: string; testable: boolean };
const money = (n: number, c: string) => n.toLocaleString('en-IN', { style: 'currency', currency: c });

/** The page behind the payment link in the WhatsApp message. It shows the amount and status only. */
export default function PayPage() {
  const { token = '' } = useParams();
  const [d, setD] = useState<Link>();
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState(false);
  useEffect(() => { void http.get(`/service-payments/link/${token}`).then(r => setD(r.data.data)).catch(e => setMsg(say(e))); }, [token]);
  async function simulate() {
    try { await http.post(`/service-payments/test-pay/${token}`); setDone(true); } catch (e) { setMsg(say(e)); }
  }
  return (
    <main className="cx-shell" style={{ maxWidth: 480, margin: '40px auto', padding: 16 }}>
      <section className="cx-card">
        <h1>Service payment</h1>
        {!d && !msg && <p>Loading…</p>}
        {d && <>
          <p>Service call {d.number} · Invoice {d.invoice}</p>
          <p style={{ fontSize: 28, fontWeight: 700 }}>{money(d.amount, d.currency)}</p>
          {done || d.status === 'Paid' ? <p>Payment received. Thank you.</p>
            : d.status !== 'Created' && d.status !== 'Sent' ? <p>This payment link is {d.status.toLowerCase()}. Ask your service engineer for a new one.</p>
            : d.testable ? <><p><b>Test mode.</b> No money moves.</p><button className="cx-btn" onClick={() => void simulate()}>Simulate payment</button></>
            : <p>Pay using the QR code or UPI request sent to you on WhatsApp. This page confirms the amount only.</p>}
        </>}
        {msg && <p role="alert" className="cx-error">{msg}</p>}
      </section>
    </main>
  );
}
