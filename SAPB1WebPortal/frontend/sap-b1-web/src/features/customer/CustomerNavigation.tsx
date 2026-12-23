import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell, CalendarDays, ClipboardList, Headphones, Home, Layers3, Menu, Plus, ShieldCheck, UserRound, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ease } from './CustomerMotion';

const links = [
  { label: 'Home', hash: '', icon: Home },
  { label: 'My Equipment', hash: '#equipment', icon: Layers3 },
  { label: 'My Tickets', hash: '#requests', icon: ClipboardList },
  { label: 'Service Calendar', hash: '#visits', icon: CalendarDays },
  { label: 'AMC & Warranty', hash: '#contracts', icon: ShieldCheck },
  { label: 'Notifications', hash: '#notifications', icon: Bell },
];
export default function CustomerNavigation({ signedIn, name, count, signOut }: { signedIn: boolean; name: string; count: number; signOut: () => void }) {
  const location = useLocation();
  const reduced = useReducedMotion();
  const [panel, setPanel] = useState<'menu' | 'profile' | 'support' | null>(null);
  useEffect(() => { setPanel(null); }, [location.pathname, location.hash]);
  useEffect(() => {
    if (!panel) return;
    const overflow=document.body.style.overflow
    document.body.style.overflow='hidden'
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanel(null); };
    window.addEventListener('keydown', close); return () => {document.body.style.overflow=overflow;window.removeEventListener('keydown', close)};
  }, [panel]);
  const active = (hash: string) => location.pathname === '/customer' && location.hash === hash;
  const link = (item: typeof links[number]) => <Link key={item.label} to={'/customer' + item.hash} className="cx-nav-link" aria-current={active(item.hash) ? 'page' : undefined} onClick={() => setPanel(null)}>
    <item.icon size={17} />{item.label}{item.label === 'Notifications' && count > 0 && <span className="cx-nav-count">{count}</span>}
  </Link>;
  return <>
    <header className="cx-bar"><div className="cx-bar-in">
      {signedIn && <button className="cx-menu-trigger" aria-label="Open navigation" aria-expanded={panel === 'menu'} onClick={() => setPanel('menu')}><Menu size={22} /></button>}
      <Link to="/customer" className="cx-brand"><img className="cx-mark" src="/aits-logo.jpeg" alt="AITS logo" /><div><small>Customer care</small><b>AITS Service</b></div></Link>
      {signedIn && <nav className="cx-desktop-nav" aria-label="Customer navigation">{links.map(link)}
        <button className="cx-nav-link" onClick={() => setPanel('support')}><Headphones size={17}/>Help &amp; support</button></nav>}
      <div className="cx-grow" />
      {signedIn && <>
        <Link className="cx-menu-trigger cx-mobile-bell" aria-label="Notifications" to="/customer#notifications"><Bell size={20} />{count > 0 && <i />}</Link>
        <Link className="cx-nav-link" to="/login?mode=portal">Portal</Link><button className="cx-profile" aria-label="Customer profile" aria-expanded={panel === 'profile'} onClick={() => setPanel('profile')}><UserRound size={19} /><span>{name || 'Profile'}</span></button>
      </>}
    </div></header>
    {createPortal(<div className="cx service-overlay" style={{display:"contents"}}><AnimatePresence>{panel && <motion.div className={'cx-overlay cx-overlay-' + panel} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setPanel(null)}>
      <motion.aside role="dialog" aria-modal="true" aria-label={panel === 'menu' ? 'Customer navigation' : panel === 'support' ? 'Help and support' : 'Customer profile'} className={panel === 'menu' ? 'cx-drawer' : 'cx-drawer cx-compact-panel'}
        initial={reduced ? false : panel === 'menu' ? { x: -32, opacity: 0 } : { y: 16, opacity: 0, scale: .97 }} animate={{ x: 0, y: 0, opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: .25, ease }} onClick={e => e.stopPropagation()}>
        <div className="cx-drawer-head"><b>{panel === 'menu' ? 'Navigation' : panel === 'support' ? 'Help & support' : 'Customer profile'}</b><button className="cx-menu-trigger" aria-label="Close menu" onClick={() => setPanel(null)}><X size={20}/></button></div>
        {panel === 'menu' ? <nav className="cx-drawer-links">{links.map(link)}
          <button className="cx-nav-link" onClick={()=>setPanel('profile')}><UserRound size={17}/>Profile</button>
          <button className="cx-nav-link" onClick={()=>setPanel('support')}><Headphones size={17}/>Help &amp; support</button>
          <Link to="/login?mode=portal" className="cx-nav-link">← Back to portal</Link></nav> :
          panel === 'support' ? <><p>For equipment or service assistance, raise a ticket with your registered equipment and a description of the issue.</p>
            <Link className="cx-btn" to="/customer#new" onClick={() => setPanel(null)}>Raise a ticket</Link></> :
          <><div className="cx-account-card"><span className="cx-account-avatar">{(name || 'C').trim().split(/\s+/).slice(0, 2).map(n => n[0]).join('').toUpperCase()}</span><div><small>Customer account</small><strong>{name || 'Customer account'}</strong></div></div>
            <nav className="cx-account-links" aria-label="Account shortcuts">
              <Link to="/customer#equipment" onClick={() => setPanel(null)}><Layers3 size={18}/> My equipment <span>→</span></Link>
              <Link to="/customer#notifications" onClick={() => setPanel(null)}><Bell size={18}/> Notifications <span>{count || '→'}</span></Link>
              <button onClick={() => setPanel('support')}><Headphones size={18}/> Help &amp; support <span>→</span></button>
            </nav><button className="cx-btn ghost cx-signout" onClick={() => { setPanel(null); signOut(); }}>Sign out</button></>}
      </motion.aside>
    </motion.div>}</AnimatePresence></div>,document.body)}
    {signedIn && <nav className="cx-bottom-nav" aria-label="Mobile customer navigation">
      {links.slice(0,3).map(item => <Link key={item.label} to={'/customer'+item.hash} aria-current={active(item.hash) ? 'page' : undefined}><item.icon size={20}/><span>{item.label === 'My Tickets' ? 'Tickets' : item.label === 'My Equipment' ? 'Equipment' : 'Home'}</span></Link>)}
      <Link className="cx-bottom-add" to="/customer#new"><Plus size={21}/><span>Raise</span></Link>
      <button onClick={() => setPanel('profile')}><UserRound size={20}/><span>Profile</span></button>
    </nav>}
  </>;
}
