import { shareFile } from '../../native/files';
import axios, { isAxiosError } from 'axios';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '../../api/client';

// Customer self-service talks to the API with its own short-lived session (a WhatsApp one-time code), never with a staff token. The session lives in this tab only.
export const http = axios.create({ baseURL: apiClient.defaults.baseURL, timeout: 60_000 });
export const KEY = 'customer_session';
export const authed = () => ({ headers: { 'X-Customer-Session': sessionStorage.getItem(KEY) ?? '' } });
export const isSignedIn = () => !!sessionStorage.getItem(KEY);
export const say = (e: unknown) => (isAxiosError(e) ? (e.response?.data as { message?: string } | undefined)?.message : undefined) ?? 'Something went wrong. Please try again.';
export const unauthorized = (e: unknown) => isAxiosError(e) && e.response?.status === 401;
export const SIGNED_OUT = 'customer-signed-out';
export function endSession() { sessionStorage.removeItem(KEY); window.dispatchEvent(new Event(SIGNED_OUT)); }

export async function download(url: string, name: string) {
  const r = await http.get(url, { ...authed(), responseType: 'blob' });
  if (await shareFile(name, r.data as Blob)) return;
  const href = URL.createObjectURL(new Blob([r.data as Blob], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = href; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

export const day = (d?: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const stamp = (d?: string | null) => (d ? new Date(d.endsWith('Z') ? d : d + 'Z').toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
export function ago(d: string) {
  const s = Math.max(0, (Date.now() - new Date(d.endsWith('Z') ? d : d + 'Z').getTime()) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export type LiveState = 'live' | 'reconnecting' | 'offline';

/**
 * Keeps a view fresh by asking the server again every few seconds (the API has no push channel). It pauses while the tab is hidden, asks at once when the tab returns or the network comes back,
 * and backs off when the server cannot be reached. Nothing is guessed: the page only ever shows what the last successful answer said, and says when that answer is old.
 */
export function useLive<T>(fetcher: () => Promise<T>, everyMs: number, slowWhen?: (d: T) => boolean) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [state, setState] = useState<LiveState>('live');
  const [updatedAt, setUpdatedAt] = useState<Date>();
  const fetchRef = useRef(fetcher); fetchRef.current = fetcher;
  const slowRef = useRef(slowWhen); slowRef.current = slowWhen;
  const timer = useRef<number>();
  const failures = useRef(0);
  const alive = useRef(true);

  const tick = useCallback(async () => {
    window.clearTimeout(timer.current);
    let wait = everyMs;
    if (!document.hidden) {
      try {
        const d = await fetchRef.current();
        if (!alive.current) return;
        setData(d); setError(''); setState('live'); setUpdatedAt(new Date()); failures.current = 0;
        if (slowRef.current?.(d)) wait = 60_000;
      } catch (e) {
        if (!alive.current) return;
        if (unauthorized(e)) { endSession(); return; }
        failures.current += 1;
        setState(navigator.onLine ? 'reconnecting' : 'offline');
        setError(isAxiosError(e) && e.response?.status === 404 ? 'This request could not be found.' : say(e));
        wait = Math.min(everyMs * 2 ** failures.current, 60_000);
      }
    }
    timer.current = window.setTimeout(() => void tick(), wait);
  }, [everyMs]);

  useEffect(() => {
    alive.current = true;
    void tick();
    const wake = () => { if (!document.hidden) void tick(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => { alive.current = false; window.clearTimeout(timer.current); document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake); };
  }, [tick]);

  return { data, error, state, updatedAt, refresh: () => tick() };
}
