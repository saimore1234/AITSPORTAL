import Branches from './Branches'
import { locateDevice, reverseAddress } from '../../native/location'
import CountryPhone, { international } from './CountryPhone'
import type { CountryCode } from 'libphonenumber-js/max'
import { useToast } from '../../context/ToastContext'
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Counter, ease, Skeleton } from './CustomerMotion';
import { Activity, CalendarDays, ClipboardList, FileCheck2, Layers3, Plus } from 'lucide-react';
import ServiceArtwork from './ServiceArtwork';
import { compressImage } from '../service/kit/Attachments';
import { ago, authed, day, download, http, say, useLive } from './api';
import { Chip, EVENT_LABEL, Photo, Rate, stateLabel, tone, VisitChoices, type Me } from './ui';

const CATEGORIES = ['No power / not starting', 'Leakage', 'Noise / vibration', 'Poor performance', 'Error code / alarm', 'Breakdown', 'Other'];

export default function Dashboard({ onAccount }: { onAccount: React.Dispatch<React.SetStateAction<{ name: string; count: number }>> }) {
  const location = useLocation();
  const navigate = useNavigate();
  const views: Record<string, string> = { visits: 'Service calendar', requests: 'My tickets', contracts: 'AMC & warranty', equipment: 'My equipment', notifications: 'Notifications', new: 'Raise a service ticket' };
  const view = Object.keys(views).includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  const reduced = useReducedMotion();
  const { data: me, refresh, state } = useLive<Me>(async () => (await http.get('/customer-portal/me', authed())).data.data, 30_000);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const setWizardError=(title:string)=>{if(title)show({variant:'warning',title})}
  const [created, setCreated] = useState<{ id: number; number: string }>();
  const [previews, setPreviews] = useState<string[]>([]);
  const [site, setSite] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  useEffect(() => {
    const urls = files.map(f => URL.createObjectURL(f));
    setPreviews(urls); return () => urls.forEach(u => URL.revokeObjectURL(u));
  }, [files]);
  const [tab, setTab] = useState<'all' | 'open' | 'closed'>('all');
  const form = useRef<HTMLFormElement>(null);
  const visits = useRef<HTMLElement>(null);
  const requests = useRef<HTMLElement>(null);

  const hasAccount = !!me;
  useEffect(() => {
    if (me) onAccount(prev => prev.name === me.customer && prev.count === me.attention.length ? prev : { name: me.customer, count: me.attention.length });
  }, [me, onAccount]);
  useEffect(() => {
    if (hasAccount) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [hasAccount, location.hash]);
  const [position,setPosition]=useState<{latitude:number;longitude:number}>()
  const [geoNote,setGeoNote]=useState('')
  const {show}=useToast()
  useEffect(()=>{if(msg){show({title:msg,variant:'info'});setMsg('')}},[msg,show])
  const [address,setAddress]=useState('')
  const [country,setCountry]=useState<CountryCode>('IN')
  const [mobile,setMobile]=useState('')
  const savedAddress=me?.sites.find(x=>x.code===site)?.address?.trim() || ''
  useEffect(()=>{
    setAddress(savedAddress);setPosition(undefined);setGeoNote('')
  },[site,savedAddress])
  useEffect(()=>{
    if(step!==2 || !site || address || savedAddress || position || geoNote==='Using your address only') return
    let current=true
    setGeoNote('Finding your location…')
    void (async()=>{
      try {
        const coords=await locateDevice()
        if(!current)return
        const point={latitude:coords.latitude,longitude:coords.longitude}
        const name=await reverseAddress(point).catch(()=>'')
        if(!current)return
        setPosition(point)
        if(name)setAddress(name.slice(0,300))
        setGeoNote('GPS ±'+Math.round(coords.accuracy)+' m. '+(name?'Confirm the detected address.':'Enter the address manually.'))
        show({variant:'success',title:'Location captured'})
      } catch(e){
        if(current)setGeoNote((e as Error).message+' Enter your address manually.')
      }
    })()
    return ()=>{current=false}
  },[step,site,savedAddress,address,position])
  function appendPhotos(input:HTMLInputElement){
    const photos=Array.from(input.files || []).filter(x=>x.type.startsWith('image/'))
    if(photos.length+files.length>10)show({variant:'warning',title:'Only the first 10 photos will be attached.'})
    setFiles(prev=>[...prev,...photos].slice(0,10))
    input.value=''
  }
  if (!me) return state === 'live' ? <Skeleton /> : <div className="cx-card" role="status">Trying to reach the service portal…</div>;

  const machines = me.equipment.filter(a => a.siteCode === site && a.status === 'Active');
  const open = me.tickets.filter(t => t.state !== 'Closed' && t.kind !== 'Preventive');
  const live = me.contracts.filter(c => c.status === 'Active');
  const h = me.health;
  const needs = h.overdueVisits > 0 || h.uncovered > 0 || me.attention.some(a => a.kind === 'code');
  const first = me.customer.split(' ')[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const city = [...new Set(me.sites.map(x => x.city).filter(Boolean))].join(' · ');
  const shown = me.tickets.filter(t => tab === 'all' || (tab === 'open' ? t.state !== 'Closed' : t.state === 'Closed'));
  const jump = (r: React.RefObject<HTMLElement | HTMLFormElement | null>) => {
    const target = r === form ? 'new' : r === visits ? 'visits' : 'requests';
    navigate('/customer#' + target);
  };

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (busy || created) return; if(step<3){nextStep();return} setBusy(true); setMsg('');
    const f = new FormData(e.currentTarget); const s = (k: string) => String(f.get(k) ?? '').trim();
    try {
      const r = await http.post('/customer-portal/tickets', { customerId: 0, subject:s('subject'), address:s('address'), ...position, siteCode: site, equipmentIds: picked, category: s('category'), subcategory: null, priority: s('priority'), description: s('description'),
        preferredDate: s('preferredDate') || null, contactName: s('contactName') || null, preferredTime:s('preferredTime'), contactPhone: mobile.trim()?international(mobile,country):null }, authed());
      const { id, number } = r.data.data;
      setCreated({ id, number });
      if (files.length) {
        const upload = new FormData();
        for (const file of files) upload.append('files', await compressImage(file));
        await http.post(`/customer-portal/tickets/${id}/photos`, upload, authed());
      }
      setAddress(savedAddress);setMobile("");show({variant:"success",title:"Service request created"});setStep(0); setPicked([]); setFiles([]); form.current?.reset(); await refresh(); jump(form);
    } catch (err) { show({variant:"error",title:say(err)}); } finally { setBusy(false); }
  }

  function nextStep() {
    setWizardError('');
    if (step === 0 && !site) { setWizardError('Choose a service location.'); return; }
    if(step===1 && machines.length && !picked.length){setWizardError('Select the affected equipment.');return}
    if(step===2 && mobile.trim() && !international(mobile,country)){setWizardError('Enter a valid contact number.');return}
    const fields = form.current?.querySelectorAll('fieldset');
    for (const field of Array.from(fields?.[step]?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea') ?? [])) {
      if (!field.checkValidity()) {
        const label = field.closest('label')?.querySelector('span')?.textContent?.trim() || 'This field';
        const msg = field.validity.valueMissing ? `${label} is required.` : field.validity.tooShort ? `${label} must be at least ${(field as HTMLInputElement).minLength} characters.` : field.validationMessage;
        show({ variant: 'warning', title: msg });
        field.focus(); return;
      }
    }
    setStep(s => Math.min(3, s + 1));
  }
  const act = (a: Me['attention'][number]) => a.kind === 'rate' || a.kind === 'code' || a.kind === 'confirm' ? `/customer/track/${a.id}` : `/customer/contract/${a.id}`;
  const actText = (a: Me['attention'][number]) => a.kind === 'confirm' ? `Confirm the date for ${a.label} (${day(a.date)})` : a.kind === 'code' ? `${a.label} is waiting for your completion code` : a.kind === 'rate' ? `Rate your visit ${a.label}` : `Contract ${a.label} ends on ${day(a.date)}`;

  return (
    <div className="cx-dashboard" data-view={view}>
      {view !== 'home' && <div className="cx-view-heading"><Link to="/customer" className="cx-back-link">← Overview</Link><h1>{views[view]}</h1><p>Customer service workspace</p></div>}

      <section className="cx-welcome">
        <div className="cx-welcome-copy"><span className="cx-kicker"><Activity size={15} /> Customer service workspace</span>
          <h1>{greeting}, {first} <span className="cx-wave" aria-hidden>👋</span></h1><p>{me.customer}{city ? " · " + city : ""} · Your service overview</p>
          <button className="cx-btn cx-hero-action" onClick={() => jump(form)}><Plus size={17}/> Raise a ticket</button>
          <div className="cx-hero-status"><i /> {needs ? 'Some items need your attention' : 'No urgent items need your attention'}</div>
        </div>
        <ServiceArtwork />
      </section>
      {open.length > 0 && <section className="cx-card cx-feature-track" aria-label="Track an open request">
        <div><span className="cx-feature-label"><Activity size={16}/> Service tracking</span><h2>{open[0].number}</h2>
          <p>{open[0].category} · {stateLabel(open[0].state)}</p>
          {open[0].technician && <p className="cx-track-technician">Technician · {open[0].technician}</p>}</div>
        <Link className="cx-btn" to={'/customer/track/' + open[0].id}>View tracking →</Link>
      </section>}
      <motion.div className="cx-tiles cx-metrics" initial="hidden" animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: reduced ? 0 : .08 } } }}>
        <button className="cx-tile" onClick={() => { setTab('open'); jump(requests); }}><i className="cx-tile-icon" aria-hidden><ClipboardList size={20} /></i><b><Counter value={open.length}/></b><span>Open tickets</span></button>
        <button className="cx-tile" onClick={() => jump(visits)}><i className="cx-tile-icon" aria-hidden><CalendarDays size={20} /></i><b><Counter value={me.upcoming.length}/></b><span>Upcoming visits</span></button>
        <Link className="cx-tile" to="/customer#contracts"><i className="cx-tile-icon" aria-hidden><FileCheck2 size={20} /></i><b><Counter value={live.length}/></b><span>Active AMC contracts</span></Link>
        <Link className="cx-tile" to="/customer#equipment"><i className="cx-tile-icon" aria-hidden><Layers3 size={20} /></i><b><Counter value={me.equipment.length}/></b><span>Registered machines</span></Link>
        <button className="cx-tile" onClick={() => { setTab('closed'); jump(requests); }}><i className="cx-tile-icon" aria-hidden><ClipboardList size={20}/></i><b><Counter value={h.closed90}/></b><span>Services closed · 90 days</span></button>
        <Link className="cx-tile" to="/customer#equipment"><i className="cx-tile-icon" aria-hidden><FileCheck2 size={20}/></i><b><Counter value={me.equipment.filter(a => a.warrantyEnd && Date.parse(a.warrantyEnd) >= Date.now() && Date.parse(a.warrantyEnd) <= Date.now() + 60 * 86400000).length}/></b><span>Warranty ending in 60 days</span></Link>
      </motion.div>

      <div className="cx-two">
        <section className="cx-card" aria-label="Service health">
          <h2>Service health <Chip t={needs ? 'wait' : 'ok'}>{needs ? 'Needs attention' : 'All good'}</Chip></h2>
          <dl className="cx-dl">
            <div><dt>Open tickets</dt><dd>{h.openCalls}</dd></div>
            <div><dt>Overdue visits</dt><dd className={h.overdueVisits ? 'bad' : ''}>{h.overdueVisits}</dd></div>
            <div><dt>Visits closed (90 days)</dt><dd>{h.closed90}</dd></div>
            <div><dt>Last service</dt><dd>{day(h.lastServiceAt)}</dd></div>
            <div><dt>Next visit</dt><dd>{day(h.nextVisit)}</dd></div>
            <div><dt>Average rating</dt><dd>{h.avgRating == null ? '—' : `${Number(h.avgRating).toFixed(1)} / 5`}</dd></div>
            <div><dt>Machines without cover</dt><dd className={h.uncovered ? 'bad' : ''}>{h.uncovered}</dd></div>
          </dl>
        </section>

        <section className="cx-card" id="notifications" aria-label="Notifications">
          <h2>Notifications <span className="cx-count">{me.attention.length}</span></h2>
          {me.attention.length === 0 && <p className="cx-empty">Nothing needs your attention right now.</p>}
          <div className="cx-list">{me.attention.map(a => <Link key={`${a.kind}${a.id}`} className="cx-note" to={act(a)}><span className="cx-dot" data-kind={a.kind} aria-hidden />{actText(a)}</Link>)}</div>
        </section>
      </div>

      <section className="cx-card" id="visits" ref={visits} aria-label="Upcoming visits"><h2>Upcoming visits <span className="cx-count">{me.upcoming.length}</span></h2>
        {me.upcoming.length === 0 && <p className="cx-empty">No visits are scheduled.</p>}
        <div className="cx-list">{me.upcoming.map(u => {
          const d = new Date(u.visitDate);
          return <div key={u.number} className="cx-row">
            <div className="cx-date"><div className="cx-day"><b>{d.getDate()}</b><span>{d.toLocaleString(undefined, { month: 'short' })}</span></div>
              <div><b>Scheduled maintenance</b><div className="cx-sub">{u.number} · {d.toLocaleDateString(undefined, { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</div>
                <Link className="cx-link" to={`/customer/track/${u.id}`}>Track this visit</Link></div></div>
            <VisitChoices v={u} done={() => void refresh()} say={setMsg} /></div>;
        })}</div></section>

      <Branches parent={me.customer} />
<section className="cx-card cx-recent" aria-label="Recent activity"><h2>Recent activity</h2>
        {me.activity.length === 0 && <p className="cx-empty">Activity on your requests will appear here.</p>}
        <ol className="cx-feed">{me.activity.map(a => <li key={a.id}><Link to={`/customer/track/${a.visitId}`}><b>{EVENT_LABEL[a.ev] ?? a.ev}</b> <span className="cx-sub">· {a.number} · {ago(a.at)}</span></Link></li>)}</ol></section>

      <section className="cx-card" id="requests" ref={requests} aria-label="My requests"><h2>My requests <span className="cx-count">{me.tickets.length}</span></h2>
        <div className="cx-tabs" role="tablist">{(['all', 'open', 'closed'] as const).map(t => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t === 'all' ? 'All' : t === 'open' ? 'Open' : 'Closed'}</button>)}</div>
        {shown.length === 0 && <p className="cx-empty">No requests here yet.</p>}
        <div className="cx-list">{shown.map(t => <div key={t.id} className="cx-row">
          <div className="cx-row-top"><b>{t.number}{t.kind === 'Preventive' ? ' · Scheduled maintenance' : ''}</b><Chip t={tone(t.state)}>{stateLabel(t.state)}</Chip></div>
          <div className="cx-sub">{t.kind === 'Preventive' ? `Visit on ${day(t.visitDate)}` : `${t.category}: ${t.description}`}</div>
          <div className="cx-sub">{t.technician ? `Technician: ${t.technician}${t.travelStatus === 'OnTheWay' ? ' · on the way' : t.travelStatus === 'Arrived' ? ' · arrived' : ''}` : t.state === 'Closed' ? '' : 'Waiting for a technician to be assigned'}</div>
          <div className="cx-acts"><Link className="cx-btn ghost small" to={`/customer/track/${t.id}`}>Track</Link>
            {t.state === 'Closed' && <button className="cx-btn ghost small" onClick={() => void download(`/customer-portal/tickets/${t.id}/report.pdf`, `service-report-${t.number}.pdf`).catch(err => setMsg(say(err)))}>Download report</button>}
            {t.rating != null && <Chip t="ok">Your rating: {t.rating} / 5</Chip>}</div>
          {t.kind !== 'Preventive' && ['Planned', 'Assigned'].includes(t.state) && <VisitChoices v={t} done={() => void refresh()} say={setMsg} />}
          {t.state === 'Closed' && t.rating == null && <Rate id={t.id} done={() => void refresh()} say={setMsg} />}</div>)}</div></section>

      <section className="cx-card" id="new" aria-label="Raise a service ticket">
        <h2>Raise a service ticket</h2>
        {created ? <div className="cx-created" role="status"><div className="cx-check">✓</div><h3>Request registered</h3>
          <p>{created.number}</p>{msg && <p role="alert" className="cx-error">{msg}</p>}<div className="cx-acts"><Link className="cx-btn" to={"/customer/track/" + created.id}>Track ticket</Link>
          <button className="cx-btn ghost" onClick={() => {setCreated(undefined);setPosition(undefined);setGeoNote('');setStep(0);setPicked([]);setFiles([])}}>Raise another ticket</button></div></div> :
        <form className="cx-form" ref={form} noValidate onSubmit={e => { if (step < 3) { e.preventDefault(); nextStep(); } else void submit(e); }}>
          <ol className="cx-wizard-steps">{['Location','Problem','Visit','Review'].map((label, i) => <li key={label} data-active={i <= step} aria-current={i === step ? 'step' : undefined}><span>{i + 1}</span>{label}</li>)}</ol>

          <fieldset hidden={step !== 0} className="cx-wizard-panel"><legend>Service location</legend>
            <label className="cx-field"><span>Location</span><select className="cx-in" required value={site} onChange={e => { setSite(e.target.value); setPicked([]); }}>
              <option value="">Select a location…</option>{me.sites.map(s => <option key={s.code} value={s.code}>{s.site}{s.city ? ' · ' + s.city : ''}</option>)}</select></label>
          </fieldset>
          <fieldset hidden={step !== 1} className="cx-wizard-panel"><legend>Describe the problem</legend>
            <label className="cx-field"><span>Subject</span><input className="cx-in" required name="subject" maxLength={120} placeholder="Short summary of the issue"/></label>
            <strong>Select machine / equipment</strong>
            <div className="cx-picks">{site ? machines.length ? machines.map(a => <label key={a.id} className="cx-pick" data-selected={picked.includes(a.id)}><input type="checkbox" checked={picked.includes(a.id)}
              onChange={e => setPicked(e.target.checked ? [...picked, a.id] : picked.filter(x => x !== a.id))}/><span><b>{a.item}</b> · {a.itemCode || a.code} · {a.serial}</span></label>) : <p className="cx-empty">No active machines at this location. Continue with a general request to contact the service team.</p> : <p className="cx-empty">Choose a location first.</p>}</div>

            <div className="cx-grid"><label className="cx-field"><span>Problem type</span><select className="cx-in" name="category">{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
            <label className="cx-field"><span>Priority</span><select className="cx-in" name="priority" defaultValue="Medium">{['Critical','High','Medium','Low'].map(p => <option key={p}>{p}</option>)}</select></label></div>
            <label className="cx-field"><span>Describe the problem</span><textarea className="cx-in" name="description" required minLength={5} maxLength={1000} rows={3} placeholder="What is happening? When did it start?"/></label>
            <b>Photographs · {files.length}/10</b>
            <div className="cx-acts">
              <label className="cx-btn ghost">Gallery<input hidden type="file" accept="image/*" multiple onChange={e=>appendPhotos(e.target)}/></label>
              <label className="cx-btn">Take photo<input hidden type="file" accept="image/*" capture="environment" onChange={e=>appendPhotos(e.target)}/></label>
            </div>
            <div className="cx-upload-previews">{previews.map((url,i)=><button key={url} type="button" onClick={()=>setFiles(files.filter((_,j)=>j!==i))}><img src={url} alt={'Photograph '+(i+1)}/>Remove</button>)}</div>
          </fieldset>
          <fieldset hidden={step !== 2} className="cx-wizard-panel"><legend>Visit preferences</legend>
            <div role="status" className="text-sm text-slate-600">{geoNote} {position && <button type="button" className="cx-link" onClick={()=>{setGeoNote('Using your address only');setPosition(undefined);}}>Remove GPS</button>}</div>
            <label className="cx-field"><span>Service address</span><input className="cx-in" name="address" required value={address} onChange={e=>{setAddress(e.target.value);setPosition(undefined);setGeoNote("Using your address only") }} maxLength={300} placeholder="Building, street, city and landmark"/></label>
            <div className="cx-grid"><label className="cx-field"><span>Preferred date</span><input className="cx-in" type="date" name="preferredDate" required/></label>
            <label className="cx-field"><span>Preferred time</span><input className="cx-in" type="time" name="preferredTime" required/></label>
            <label className="cx-field"><span>Contact person (optional)</span><input className="cx-in" name="contactName" maxLength={120}/></label>
            <div className="cx-field"><span>Contact mobile (optional)</span><CountryPhone country={country} change={setCountry}><input type="tel" aria-label="Contact mobile" placeholder="Mobile number" value={mobile} onChange={e=>setMobile(e.target.value)}/></CountryPhone></div></div>
          </fieldset>
          <fieldset hidden={step !== 3} className="cx-wizard-panel"><legend>Review your request</legend>
            <dl className="cx-dl"><div><dt>Location</dt><dd>{me.sites.find(s => s.code === site)?.site}</dd></div>
            <div><dt>Address</dt><dd>{address}</dd></div>
            <div><dt>Preferred visit</dt><dd>{form.current && ['preferredDate','preferredTime'].map(k=>new FormData(form.current!).get(k)).join(' ')}</dd></div>
            <div><dt>Equipment</dt><dd>{me.equipment.filter(a => picked.includes(a.id)).map(a => a.serial).join(', ')}</dd></div>
            <div><dt>Problem</dt><dd>{String(new FormData(form.current ?? undefined).get('category') ?? '')}</dd></div>
            <div><dt>Priority</dt><dd>{String(new FormData(form.current ?? undefined).get('priority') ?? '')}</dd></div></dl>
            <p>{String(new FormData(form.current ?? undefined).get('description') ?? '')}</p>
          </fieldset>
          <div className="cx-wizard-actions">{step > 0 && <button type="button" className="cx-btn ghost" onClick={() => { setWizardError(''); setStep(s => s-1); }}>Back</button>}
            {step < 3 ? <button type="button" className="cx-btn" onClick={nextStep}>Continue →</button> : <button className="cx-btn" disabled={busy}>{busy ? 'Submitting…' : 'Submit request'}</button>}</div>
        </form>}
      </section>

      <section className="cx-card" id="contracts" aria-label="AMC contracts"><h2>My AMC contracts <span className="cx-count">{me.contracts.length}</span></h2>
        {me.contracts.length === 0 && <p className="cx-empty">You have no maintenance contract yet.</p>}
        <div className="cx-list">{me.contracts.map(c => <div key={c.id} className="cx-row">
          <div className="cx-row-top"><b>{c.amcNumber}</b><Chip t={c.status === 'Active' ? 'ok' : 'wait'}>{c.status}</Chip></div>
          <div className="cx-sub">{c.equipmentCount} machine(s) · {c.frequency} visits · {day(c.startDate)} to {day(c.endDate)}</div>
          <div className="cx-acts"><Link className="cx-btn ghost small" to={`/customer/contract/${c.id}`}>View cover</Link>
            <button className="cx-btn ghost small" onClick={() => void download(`/customer-portal/contracts/${c.id}/agreement.pdf`, `amc-agreement-${c.amcNumber}.pdf`).catch(err => setMsg(say(err)))}>Download agreement</button></div></div>)}</div></section>

      <section className="cx-card" id="equipment" aria-label="Equipment"><h2>My equipment <span className="cx-count">{me.equipment.length}</span></h2>
        {me.equipment.length === 0 && <p className="cx-empty">No equipment is registered yet.</p>}
        <div className="cx-eq">{me.equipment.map(a => <Link key={a.id} to={`/customer/equipment/${a.id}`} className="cx-eqc"><Photo id={a.photo} />
          <div><b>{a.item}</b><div className="cx-sub">{a.serial} · {a.status}</div>
            <div className="cx-sub">{a.warrantyEnd ? `Warranty to ${day(a.warrantyEnd)}` : ''}{a.warrantyEnd && a.amcEnd ? ' · ' : ''}{a.amcEnd ? `AMC to ${day(a.amcEnd)}` : ''}</div></div></Link>)}</div></section>
    </div>
  );
}
