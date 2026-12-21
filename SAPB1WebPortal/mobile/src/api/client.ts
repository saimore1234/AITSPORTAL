import { API_URL } from '../config';
import { emitSessionExpired } from '../lib/events';

export type Credentials = { kind: 'staff'; token: string } | { kind: 'customer'; token: string } | null;

export class ApiError extends Error {
  constructor(public status: number, message: string, public network = false) { super(message); }
}
const friendly = (status: number) => status === 401 ? 'Your session has ended. Please sign in again.' : status === 403 ? 'You do not have access to this.'
  : status === 404 ? 'That record was not found.' : status === 429 ? 'Too many attempts. Please wait a little and try again.' : status >= 500 ? 'The server had a problem. Please try again.' : 'Something went wrong.';

let current: Credentials = null;
/** The auth provider sets this after sign-in and clears it on sign-out. */
export const setCredentials = (c: Credentials) => { current = c; };
export const getCredentials = () => current;

export function authHeaders(c: Credentials = current): Record<string, string> {
  if (!c) return {};
  return c.kind === 'staff' ? { Authorization: `Bearer ${c.token}` } : { 'X-Customer-Session': c.token };
}

type Options = { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; form?: FormData; auth?: boolean; timeoutMs?: number; signal?: AbortSignal };

/** One place that talks to the API: timeouts, the {success,data,message} envelope, friendly errors, and sign-out on 401. */
export async function request<T = any>(path: string, opt: Options = {}): Promise<T> {
  if (!API_URL) throw new ApiError(0, 'The app has no server address. Set EXPO_PUBLIC_API_URL (see .env.example).', true);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opt.timeoutMs ?? 20_000);
  opt.signal?.addEventListener('abort', () => ctl.abort());
  try {
    const headers: Record<string, string> = { Accept: 'application/json', ...(opt.auth === false ? {} : authHeaders()) };
    let body: BodyInit | undefined;
    if (opt.form) body = opt.form;
    else if (opt.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opt.body); }
    const res = await fetch(API_URL + path, { method: opt.method ?? (body ? 'POST' : 'GET'), headers, body, signal: ctl.signal });
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (!res.ok) {
      if (res.status === 401 && opt.auth !== false && current) emitSessionExpired();
      throw new ApiError(res.status, (json?.message as string | undefined) || friendly(res.status));
    }
    return (json && 'data' in json ? json.data : json) as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const aborted = (e as Error)?.name === 'AbortError';
    throw new ApiError(0, aborted ? 'The server took too long to answer. Check your connection and try again.' : 'Cannot reach the server. Check your connection.' + (opt.form && (e as Error)?.message ? ' (' + String((e as Error).message).slice(0, 80) + ')' : ''), true);
  } finally { clearTimeout(timer); }
}

export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
/** Safe to repeat automatically: reads, and only network failures or 5xx. Writes are never replayed blindly. */
export const shouldRetry = (count: number, e: unknown) => count < 2 && e instanceof ApiError && (e.network || e.status >= 500) && e.status !== 501;
