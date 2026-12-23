import { useEffect, useRef, useState } from 'react';
import { http, KEY, say } from './api';
import OtpInput from './OtpInput';
import ServiceArtwork from './ServiceArtwork';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, CheckCircle2, ClipboardCheck, ShieldCheck, Wrench } from 'lucide-react';
import { ease } from './CustomerMotion';

import CountryPhone, { international } from './CountryPhone';
import type { CountryCode } from 'libphonenumber-js/max';
const RESEND_SECONDS = 60;

/** Sign in with a registered WhatsApp number: ask for a code, then enter it in six boxes. The answer is the same whether or not the number is registered. */
export default function Login({ onDone }: { onDone: () => void }) {
  const [company, setCompany] = useState(() => new URLSearchParams(location.search).get('company')?.trim() || '');
  const companyEdited = useRef(false);
  const [options, setOptions] = useState<{code:string;name:string}[]>([]);
  useEffect(() => {
    if (companyEdited.current) return;
    const controller = new AbortController();
    http.get('/auth/companies', { signal: controller.signal }).then(({data}) => {
      if (controller.signal.aborted || companyEdited.current) return;
      const companies: {code:string;name:string}[] = data.data ?? [];
      setOptions(companies);
      const preferred = companies.find(c => c.code === 'AITS') ?? (companies.length === 1 ? companies[0] : undefined);
      if (preferred) setCompany(c => c || preferred.code);
    }).catch(() => { /* Keep manual company entry available if discovery fails. */ });
    return () => controller.abort();
  }, []);
  const [mobile, setMobile] = useState('');
  const [step, setStep] = useState<'mobile' | 'code'>('mobile');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'' | 'sending' | 'checking'>('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [wait, setWait] = useState(0);
  const [verified, setVerified] = useState(false);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait(w => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  const [country,setCountry] = useState<CountryCode>('IN');
  const clean = international(mobile,country);
  const valid = !!clean;

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    if (!valid || busy) return;
    setBusy('sending'); setError(''); setInfo('');
    try {
      await http.post('/customer-portal/otp/request', { company: company.trim(), mobile: clean });
      setStep('code'); setCode(''); setWait(RESEND_SECONDS);
      setInfo('If this number is registered, a code is on its way to WhatsApp. It is valid for 10 minutes.');
    } catch (err) {
      const m = say(err);
      setError(m);
      if (/wait a minute/i.test(m)) { setStep('code'); setWait(RESEND_SECONDS); }
    } finally { setBusy(''); }
  }

  async function verify(value: string) {
    if (busy || value.length !== 6) return;
    setBusy('checking'); setError('');
    try {
      const r = await http.post('/customer-portal/otp/verify', { company: company.trim(), mobile: clean, code: value });
      sessionStorage.setItem(KEY, r.data.data.token);
      setVerified(true);
      window.setTimeout(onDone, 900);
    } catch (err) {
      setError(say(err)); setCode('');
    } finally { setBusy(''); }
  }

  const masked = clean.length > 4 ? '•••• ' + clean.slice(-4) : 'your number';
  return <div className="cx-login cx-login-premium">
    <aside className="cx-hero cx-login-scene" aria-label="About AITS Service"
      onPointerMove={e => {
        if (reduced || e.pointerType !== 'mouse') return;
        const b = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--parallax-x', ((e.clientX - b.left) / b.width - .5) * 12 + 'px');
        e.currentTarget.style.setProperty('--parallax-y', ((e.clientY - b.top) / b.height - .5) * 12 + 'px');
      }} onPointerLeave={e => { e.currentTarget.style.setProperty('--parallax-x','0px'); e.currentTarget.style.setProperty('--parallax-y','0px'); }}>
      <div className="cx-scene-copy"><span className="cx-scene-label"><ShieldCheck size={15}/> AITS customer care</span>
        <h1>Service you can count on.</h1><p>Track visits, manage equipment and keep your service coverage in one place.</p></div>
      <div className="cx-scene-art"><div className="cx-scene-orbit" /><ServiceArtwork />
        <div className="cx-scene-float one"><CheckCircle2 size={17}/> Visit confirmed</div>
        <div className="cx-scene-float two"><Wrench size={17}/> Technician assigned</div>
        <small>Illustrative service preview</small>
      </div>
      <div className="cx-scene-foot"><ClipboardCheck size={18}/> Secure customer workspace</div>
    </aside>
    <section className="cx-auth" aria-live="polite">
      <motion.div className="cx-auth-inner" initial={reduced ? false : { opacity: 0, x: 40, scale: .97 }} animate={{ opacity: 1, x: 0, scale: 1 }} transition={{ duration: .5, ease }}>
        <div className="cx-auth-brand"><img src="/aits-logo.jpeg" alt="AITS logo"/><span>AITS Service<small>Customer sign-in</small></span></div>
        <div className="cx-step-label" aria-hidden><span>01 · Your number</span><span>02 · Verification</span></div>
        <div className="cx-steps" aria-hidden><span className="cx-step" data-on="true" /><span className="cx-step" data-on={step === 'code'} /></div>
        <AnimatePresence mode="wait" initial={false}>
          {verified ? <motion.div key="success" className="cx-success" initial={{ opacity: 0, scale: .92 }} animate={{ opacity: 1, scale: 1 }}>
            <span className="cx-check"><Check size={32}/></span><h1>You are signed in</h1><p>Opening your dashboard…</p>
          </motion.div> : <motion.div key={step} className="cx-auth-step" initial={reduced ? false : { opacity: 0, x: step === 'code' ? 24 : -24 }} animate={{ opacity: 1, x: 0 }} exit={reduced ? {} : { opacity: 0, x: step === 'code' ? -24 : 24 }} transition={{ duration: .25, ease }}>
            <h1>{step === 'mobile' ? 'Welcome back' : 'Verify your number'}</h1>
            <p>{step === 'mobile' ? 'Sign in to manage your service requests.' : 'Enter the six-digit code sent to ' + masked + '.'}</p>
            {error && <div role="alert" className="cx-error">{error}</div>}
            {info && !error && step === 'code' && <div role="status" className="cx-info">{info}</div>}
            {step === 'mobile' ? <form onSubmit={e => void send(e)} noValidate>
              <label className="cx-field"><span>Company code</span>{options.length > 1 ? <select className="cx-in" required value={company} onChange={e => { companyEdited.current = true; setCompany(e.target.value); }}><option value="">Select your company</option>{options.map(o => <option key={o.code} value={o.code}>{o.name} ({o.code})</option>)}</select> : <input className="cx-in" required value={company} onChange={e => { companyEdited.current = true; setCompany(e.target.value); }} maxLength={64} autoComplete="organization" />}</label>
              <div className="cx-field">
                <span><label htmlFor="cx-mobile">Registered WhatsApp number</label></span>
                <CountryPhone country={country} change={c=>{setCountry(c);setError('')}}>
                  <input id="cx-mobile" type="tel" inputMode="tel" required placeholder="Mobile number" value={mobile} onChange={e=>setMobile(e.target.value)} autoComplete="tel-national" aria-invalid={mobile !== '' && !valid}/>
                </CountryPhone>
                {mobile !== '' && !valid && <em className="cx-hint">Enter a valid number for the selected country.</em>}
              </div>
              <button className="cx-btn full" disabled={!valid || !company.trim() || busy !== ''}>{busy === 'sending' ? <><i className="cx-spin" /> Sending…</> : 'Send me a code'}</button>
            </form> : <div>
              <OtpInput value={code} onChange={setCode} onComplete={v => void verify(v)} disabled={busy !== ''} invalid={!!error} autoFocus />
              <button className="cx-btn full" style={{ marginTop: 18 }} disabled={code.length !== 6 || busy !== ''} onClick={() => void verify(code)}>{busy === 'checking' ? <><i className="cx-spin"/> Checking…</> : 'Sign in'}</button>
              <div className="cx-resend">{wait > 0 ? <span>Resend code in {wait}s</span> : <button type="button" className="cx-link" disabled={busy !== ''} onClick={() => void send()}>Resend code</button>}
                <span aria-hidden>·</span><button type="button" className="cx-link" onClick={() => { setStep('mobile'); setCode(''); setError(''); setInfo(''); }}>Change number</button></div>
            </div>}
            <p className="cx-safe"><ShieldCheck size={17}/><span>Never share your code with anyone. Our team will never ask for it.</span></p>
          </motion.div>}
        </AnimatePresence>
      </motion.div>
    </section>
  </div>;
}
