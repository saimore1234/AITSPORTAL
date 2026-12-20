import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { request, setCredentials, ApiError } from '../api/client';
import type { ServiceHome, StaffLogin } from '../api/types';
import { onSessionExpired } from '../lib/events';
import { getItem, removeItem, setItem } from '../lib/storage';
import { staffMode } from '../lib/format';
import { registerForPush, revokePush } from '../lib/push';

export type StaffSession = { kind: 'staff'; token: string; username: string; company: string; companyName: string; role: string; mode: 'admin' | 'technician'; expiresAt: string };
export type CustomerSession = { kind: 'customer'; token: string; company: string; customer: string };
export type Session = StaffSession | CustomerSession;

const KEY = 'aits_session_v1';
type Ctx = {
  session: Session | null; ready: boolean; notice: string;
  signInStaff: (company: string, username: string, password: string, want: 'staff' | 'technician') => Promise<void>;
  signInCustomer: (company: string, token: string, customer: string) => Promise<void>;
  signOut: (reason?: string) => Promise<void>;
};
const AuthContext = createContext<Ctx>(null as unknown as Ctx);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState('');
  const queries = useQueryClient();
  const current = useRef<Session | null>(null);

  const apply = useCallback((s: Session | null) => {
    current.current = s;
    setCredentials(s ? { kind: s.kind, token: s.token } : null);
    setSession(s);
  }, []);

  const signOut = useCallback(async (reason?: string) => {
    const s = current.current;
    if (s) {
      // tell the server, best effort: the session also ends by itself when it expires
      try { await revokePush(s.kind); } catch { /* ignore */ }
      try { await request(s.kind === 'staff' ? '/auth/logout' : '/customer-portal/logout', { method: 'POST', body: {} }); } catch { /* ignore */ }
    }
    apply(null);
    await removeItem(KEY);
    await removeItem('aits_ticket_draft_v1');   // a half-written request belongs to the person who wrote it
    queries.clear();                        // nothing of the last person stays in memory
    setNotice(reason ?? '');
  }, [apply, queries]);

  useEffect(() => {
    (async () => {
      try {
        const raw = await getItem(KEY);
        if (raw) {
          const s = JSON.parse(raw) as Session;
          if (s.kind === 'staff' && new Date(s.expiresAt).getTime() <= Date.now()) await removeItem(KEY);
          else apply(s);
        }
      } catch { await removeItem(KEY); }
      setReady(true);
    })();
  }, [apply]);

  useEffect(() => onSessionExpired(() => { void signOut('Your session has ended. Please sign in again.'); }), [signOut]);
  useEffect(() => { if (session) void registerForPush(session.kind); }, [session]);

  const signInStaff: Ctx['signInStaff'] = useCallback(async (company, username, password, want) => {
    const login = await request<StaffLogin>('/auth/login', { method: 'POST', auth: false, body: { companyDb: company, username: username.trim(), password } });
    setCredentials({ kind: 'staff', token: login.token });
    try {
      const home = await request<ServiceHome>('/service');   // the server decides what this person may see; the app only picks a layout
      const mode = want === 'technician' ? 'technician' : staffMode(home);
      const s: StaffSession = { kind: 'staff', token: login.token, username: login.username, company: login.company, companyName: login.companyName, role: login.role, mode, expiresAt: login.expiresAtUtc };
      await setItem(KEY, JSON.stringify(s));
      apply(s); setNotice('');
    } catch (e) {
      setCredentials(null);
      try { await request('/auth/logout', { method: 'POST', body: {}, auth: false }); } catch { /* ignore */ }
      if (e instanceof ApiError && e.status === 403) throw new ApiError(403, 'This account has no access to the Service module. Ask an administrator.');
      throw e;
    }
  }, [apply]);

  const signInCustomer: Ctx['signInCustomer'] = useCallback(async (company, token, customer) => {
    const s: CustomerSession = { kind: 'customer', token, company, customer };
    await setItem(KEY, JSON.stringify(s));
    apply(s); setNotice('');
  }, [apply]);

  const value = useMemo(() => ({ session, ready, notice, signInStaff, signInCustomer, signOut }), [session, ready, notice, signInStaff, signInCustomer, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
