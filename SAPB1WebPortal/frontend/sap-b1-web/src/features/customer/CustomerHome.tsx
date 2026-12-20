import { lazy, Suspense, useEffect, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import CustomerNavigation from './CustomerNavigation';
import { CustomerIntro, PageMotion, shouldIntroduce, Skeleton } from './CustomerMotion';
import { authed, http, isSignedIn, SIGNED_OUT, endSession } from './api';
import './customer.css';
import './customer-polish.css';
import './customer-premium.css';
import Login from './Login';

const Dashboard = lazy(() => import('./Dashboard'));
const Track = lazy(() => import('./Track'));
const ContractPage = lazy(() => import('./ContractPage'));
const EquipmentPage = lazy(() => import('./EquipmentPage'));

// Customer self-service. Separate from portal sign-in: a customer proves a registered WhatsApp number with a one-time code and receives a short-lived session that only ever reaches their own
// equipment, tickets and contracts. The session lives in this tab only (sessionStorage).
export default function CustomerHome() {
  const [signedIn, setSignedIn] = useState(isSignedIn());
  const [intro, setIntro] = useState(() => !isSignedIn() && shouldIntroduce());
  const [account, setAccount] = useState({ name: '', count: 0 });
  const location = useLocation();
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!intro) return;
    try { sessionStorage.setItem('cx_intro_seen', '1'); } catch { /* storage unavailable */ }
    const t = window.setTimeout(() => setIntro(false), 1500);
    return () => window.clearTimeout(t);
  }, [intro]);
  useEffect(() => {
    const out = () => { setSignedIn(false); setAccount({ name: '', count: 0 }); };
    window.addEventListener(SIGNED_OUT, out);
    return () => window.removeEventListener(SIGNED_OUT, out);
  }, []);
  async function signOut() { try { await http.post('/customer-portal/logout', {}, authed()); } catch { /* the session expires by itself */ } endSession(); }

  return (
    <div className="cx">
      <CustomerNavigation signedIn={signedIn} name={account.name} count={account.count} signOut={() => void signOut()} />
      <AnimatePresence>{intro && !signedIn && <motion.div key="intro" className="cx-intro-layer" exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .5 }}><CustomerIntro /></motion.div>}</AnimatePresence>
      {!signedIn ? <main className="cx-wrap login"><Login onDone={() => setSignedIn(true)} /></main> : (
        <main className="cx-wrap"><PageMotion id={location.pathname}>
          <Suspense fallback={<Skeleton />}>
            <Routes>
              <Route index element={<Dashboard onAccount={setAccount} />} />
              <Route path="track/:id" element={<Track />} />
              <Route path="contract/:id" element={<ContractPage />} />
              <Route path="equipment/:id" element={<EquipmentPage />} />
              <Route path="*" element={<Dashboard onAccount={setAccount} />} />
            </Routes>
          </Suspense>
        </PageMotion></main>
      )}
    </div>
  );
}
