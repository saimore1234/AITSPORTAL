import { useEffect } from 'react';
import { EnvironmentBanner } from '../features/ppc/EnvironmentBanner';

import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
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
import { firstAccessibleRoute } from '../permissions/navigation';

import {useMediaQuery} from '../hooks/useMediaQuery'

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
    return <main className="h-dvh overflow-auto bg-slate-50 pb-16">
      <div className="flex flex-wrap items-center justify-between p-4 bg-slate-900 text-white">
        <button onClick={()=>navigate(detail?'/service/calls?id='+location.pathname.split('/').pop():'/service/calls')}>← {detail?'Return to call':'My assignments'}</button>
        <button onClick={()=>navigate("/login?mode=portal")}>Portal</button>
        <button onClick={()=>void logout()}>Sign out · {user.username}</button>
      </div><Outlet/>
    </main>
  }
  if (desktop && location.pathname === '/' && canAccessPath('/sales')) return <Navigate to="/sales" replace />;

  // Users who can't see the home page land on the first page they can open.
  if (desktop && location.pathname === '/' && denied) {
    const landing = firstAccessibleRoute(navItems, access);
    if (landing) return <Navigate to={landing} replace />;
  }

  return (
    <div className="portal-shell flex flex-col h-screen overflow-hidden bg-bg">
      <TopHeader />
      {desktop && <ModuleBar />}
      <div className="flex flex-1 min-h-0">
        {!desktop && <Sidebar open={shell.sidebarOpen} onClose={()=>shell.setSidebarOpen(false)}/>}
        <main className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 pb-20 lg:pb-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
              <EnvironmentBanner />
              {!denied && <SalesScopeBanner />}
              {!desktop && location.pathname==='/' ? <MobileHome/> : denied ? <AccessDenied /> : <Outlet />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <StatusBar />
      <MobileBottomNav />

      <CommandPalette open={shell.searchOpen} onClose={() => shell.setSearchOpen(false)} />
      <ShellDialogs />
    </div>
  );
}
