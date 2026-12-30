import './page-fit.css';
import { useEffect } from 'react';
import { PortalDrafts } from '../components/create/PortalDrafts';

import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, LayoutGrid, LogOut } from 'lucide-react';
import Sidebar from './Sidebar';
import MobileHome from './MobileHome';
import MobileBottomNav from './MobileBottomNav';
import CommandPalette from '../components/CommandPalette';
import TopHeader from './shell/TopHeader';
import ModuleBar from './shell/ModuleBar';
import StatusBar from './shell/StatusBar';
import ShellDialogs from './shell/ShellDialogs';
import { ShellProvider, useShell } from './shell/ShellContext';
import { useAuth } from '../context/AuthContext';
import AccessDenied from '../components/AccessDenied';
import SalesScopeBanner from '../components/SalesScopeBanner';
import { navItems } from './navigation';

import {useMediaQuery} from '../hooks/useMediaQuery'
import TableEnhancer from "../components/TableEnhancer";
import ChatBot from "../components/ChatBot";

export default function MainLayout() {
  return (
    <ShellProvider>
      <Shell />
    </ShellProvider>
  );
}

function Shell() {
  const shell = useShell();
  const navigate = useNavigate();
  const location = useLocation();
  const desktop=useMediaQuery('(min-width: 1024px)');
  const { user,logout,access, canAccessPath } = useAuth();

  // Generic route guard: the path is resolved through the navigation registry to its
  // module/page and checked by the central permission service.
  useEffect(()=>{document.querySelector('main')?.scrollTo(0,0)},[location.pathname])
  const denied = !canAccessPath(location.pathname);

  useEffect(()=>{shell.setSidebarOpen(false)},[desktop,location.pathname,shell.setSidebarOpen]);

  // Global shortcuts. Save/New/Print/Reload are deliberately left to the browser.
  const { setSearchOpen, setModulesOpen, modulesOpen } = shell;
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === 'k' || key === 'f') && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.altKey && !e.ctrlKey && key === 'm') {
        e.preventDefault();
        if(desktop)setModulesOpen(!modulesOpen); else shell.setSidebarOpen(true);
      } else if (e.altKey && !e.ctrlKey && key === 'h') {
        e.preventDefault();
        navigate('/');
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [setSearchOpen, setModulesOpen, modulesOpen, navigate, desktop, shell.setSidebarOpen]);

  // Default landing: signing in (or opening the app root) opens the Sales Dashboard for anyone who can access Sales. The
  // all-modules home page stays available at /dashboard, and every Sales route (incl. Sales Overview) is unchanged. Users without
  // Sales access fall through to the existing rule below.
  if(user?.role.toLowerCase()==='service technician'){
    const detail=location.pathname.startsWith('/service/inspection/')
    if(!detail && location.pathname!=='/service/calls') return <Navigate to="/service/calls" replace/>
    return <><main key={location.pathname+location.search} className="tech-screen h-dvh overflow-auto bg-slate-50 pb-16">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-gradient-to-r from-[#0b1b3a] via-[#12306b] to-[#1d4ed8] text-white shadow-lg shadow-slate-900/20 backdrop-blur">
        <div className="mx-auto flex max-w-[1100px] items-center gap-3 px-4 py-3">
          {detail
            ? <button aria-label="Return to call" onClick={()=>navigate('/service/calls?id='+location.pathname.split('/').pop(),{replace:true})} className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 ring-1 ring-white/15 transition hover:bg-white/20"><ArrowLeft size={18}/></button>
            : <img src="/aits-logo.jpeg" alt="AITS" className="h-10 w-10 rounded-xl bg-white object-cover ring-2 ring-white/30"/>}
          <div className="min-w-0 flex-1 leading-tight">
            <small className="block text-[10px] font-semibold uppercase tracking-[0.18em] text-sky-200/80">AITS Field Service · b{__BUILD_ID__}</small>
            <b className="block truncate text-base font-semibold">{detail?'Inspection':location.search.includes('id=')?'Service call':'My assignments'}</b>
          </div>
          <div className="hidden items-center gap-2 rounded-full bg-white/10 py-1 pl-1 pr-3 ring-1 ring-white/15 sm:flex">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-sky-400/90 text-xs font-bold uppercase text-slate-900">{user.username.slice(0,2)}</span>
            <span className="text-sm font-medium">{user.username}</span>
          </div>
          <button aria-label="Open portal" title="Portal" onClick={()=>navigate("/login?mode=portal")} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/10 px-3 text-sm font-medium ring-1 ring-white/15 transition hover:bg-white/20"><LayoutGrid size={16}/><span className="hidden sm:inline">Portal</span></button>
          <button aria-label="Sign out" title="Sign out" onClick={()=>void logout()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-rose-500/90 px-3 text-sm font-semibold shadow transition hover:bg-rose-500"><LogOut size={16}/><span className="hidden sm:inline">Sign out</span></button>
        </div>
      </header><Outlet/>
    </main><ChatBot mode="technician"/></>
  }
  if (desktop && location.pathname === '/' && canAccessPath('/sales')) return <Navigate to="/sales" replace />;

  // Users who can't see the home page land on the first page they can open.
  if (location.pathname === '/' && denied) {
    const landing = navItems.filter(item => item.available).flatMap(item =>
      item.children ? item.children.map(child => child.to) : item.to ? [item.to] : []
    ).find(path => path !== '/' && path.startsWith('/') && !path.startsWith('//') && canAccessPath(path.split('?')[0]));
    if (landing) return <Navigate to={landing} replace />;
    return <MobileHome />;
  }

  return (
    <div className="portal-shell flex flex-col h-dvh overflow-hidden bg-bg">
      <TopHeader />
      {desktop && <ModuleBar />}
      <div className="flex flex-1 min-h-0">
        {!desktop && <Sidebar open={shell.sidebarOpen} onClose={()=>shell.setSidebarOpen(false)}/>}
        <main className={'flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 pb-20 lg:pb-6 '+(/^\/(sales|purchase|crm|adv-crm)(\/|$)/.test(location.pathname)?'doc-workspace':'')}>
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
              {!denied && !/^\/(sales|purchase)\/(quotations|orders|deliveries|invoices|credit-memos|requests|grpo|payments)\/?$/.test(location.pathname) && <PortalDrafts key={location.pathname+location.search} />}
              {!denied && <SalesScopeBanner />}
              {!desktop && location.pathname==='/' ? <MobileHome/> : denied ? <AccessDenied /> : <Outlet />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <StatusBar />
      <MobileBottomNav />
      <TableEnhancer />
      <ChatBot />

      <CommandPalette open={shell.searchOpen} onClose={() => shell.setSearchOpen(false)} />
      <ShellDialogs />
    </div>
  );
}
