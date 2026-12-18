import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useClickOutside } from '../../hooks/useClickOutside';
import { shellModules } from './catalog';
import { useShell } from './ShellContext';

interface MenuItem {
  label: string;
  shortcut?: string;
  onClick?: () => void;
  /** No onClick = disabled with a "Soon" tag; nothing is faked. */
  separator?: boolean;
}

interface Menu {
  label: string;
  items: MenuItem[];
}

/** Runs a native edit command against whatever field currently has focus. */
function edit(cmd: 'undo' | 'redo' | 'cut' | 'copy' | 'selectAll') {
  document.execCommand(cmd);
}

export default function TopMenuBar() {
  const navigate = useNavigate();
  const { can, logout, canAccessPath } = useAuth();
  const shell = useShell();
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null!);
  useClickOutside(ref, () => setOpen(null), open !== null);

  const menus = useMemo<Menu[]>(() => {
    const canCreatePr = can('Purchase.Create');
    return [
      {
        label: 'File',
        items: [
          canCreatePr
            ? { label: 'New Purchase Request', onClick: () => navigate('/purchase/requests/new') }
            : { label: 'New' },
          { label: 'Open…', onClick: () => shell.setSearchOpen(true) },
          { label: 'Save' },
          { label: 'Save As' },
          { label: 'Close', onClick: () => navigate(-1) },
          { separator: true, label: '' },
          { label: 'Print', onClick: () => window.print() },
          { label: 'Export' },
          { separator: true, label: '' },
          { label: 'Exit (Sign out)', onClick: () => void logout() }
        ]
      },
      {
        label: 'Edit',
        items: [
          { label: 'Undo', shortcut: 'Ctrl+Z', onClick: () => edit('undo') },
          { label: 'Redo', shortcut: 'Ctrl+Y', onClick: () => edit('redo') },
          { separator: true, label: '' },
          { label: 'Cut', shortcut: 'Ctrl+X', onClick: () => edit('cut') },
          { label: 'Copy', shortcut: 'Ctrl+C', onClick: () => edit('copy') },
          {
            label: 'Paste',
            shortcut: 'Ctrl+V',
            onClick: () => {
              navigator.clipboard
                ?.readText()
                .then((t) => document.execCommand('insertText', false, t))
                .catch(() => undefined);
            }
          },
          { label: 'Select All', shortcut: 'Ctrl+A', onClick: () => edit('selectAll') },
          { separator: true, label: '' },
          { label: 'Find', shortcut: 'Ctrl+F', onClick: () => shell.setSearchOpen(true) }
        ]
      },
      {
        label: 'View',
        items: [
          { label: 'Dashboard', shortcut: 'Alt+H', onClick: () => navigate('/') },
          { label: 'Navigation', onClick: () => shell.setSidebarOpen(true) },
          { label: 'Favorites', onClick: () => shell.setPanel('favorites') },
          { label: 'Recent Documents', onClick: () => shell.setPanel('recent') },
          { separator: true, label: '' },
          { label: shell.fullscreen ? 'Exit Full Screen' : 'Full Screen', onClick: shell.toggleFullscreen },
          { label: 'Refresh', onClick: () => window.location.reload() }
        ]
      },
      {
        label: 'Modules',
        items: [
          ...shellModules
            .filter((m) => !m.requiredPermission || can(m.requiredPermission))
            .filter(m=>canAccessPath(m.to)).map((m) => ({ label: m.label, onClick: () => navigate(m.to) })),
          { separator: true, label: '' },
          { label: 'All Modules…', shortcut: 'Alt+M', onClick: () => shell.setModulesOpen(true) }
        ]
      },
      {
        label: 'Tools',
        items: [
          { label: 'Global Search', shortcut: 'Ctrl+K', onClick: () => shell.setSearchOpen(true) },
          { label: 'Approval Requests' },
          { label: 'Messages' },
          { label: 'Notifications', onClick: () => shell.setPanel('notifications') },
          { label: 'Tasks' },
          { label: 'Alerts', onClick: () => shell.setPanel('notifications') },
          { separator: true, label: '' },
          { label: 'Settings' }
        ]
      },
      {
        label: 'Window',
        items: [
          { label: 'Tile' },
          { label: 'Cascade' },
          { label: 'Close All', onClick: () => navigate('/') },
          { separator: true, label: '' },
          { label: 'Recently Opened', onClick: () => shell.setPanel('recent') }
        ]
      },
      {
        label: 'Help',
        items: [
          { label: 'Documentation' },
          { label: 'Keyboard Shortcuts', onClick: () => shell.openDialog('shortcuts') },
          { separator: true, label: '' },
          { label: 'About', onClick: () => shell.openDialog('about') }
        ]
      }
    ];
  }, [can, canAccessPath, logout, navigate, shell]);

  return <div className="app-commands hidden lg:block" ref={ref} onKeyDown={e=>{if(e.key==='Escape'){setOpen(null);ref.current?.querySelector('button')?.focus()}}}>
    <button aria-expanded={open!==null} onClick={()=>setOpen(open===null?0:null)}>Application ▾</button>
    {open!==null&&<div className="command-grid">
      {menus.map(m=><section key={m.label}><h3>{m.label}</h3>
       {m.items.filter(item=>item.onClick).map(item=><button key={item.label} onClick={()=>{setOpen(null);item.onClick?.()}}>{item.label} <small>{item.shortcut}</small></button>)}
      </section>)}
    </div>}
  </div>
}
