import { onlineManager, focusManager, useQuery, type QueryKey } from '@tanstack/react-query';
import NetInfo from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { shouldRetry } from '../api/client';

/** Wire TanStack Query to the phone: refetch when the app returns to the foreground, pause while offline, resume when the network is back. */
export function useQueryLifecycle() {
  useEffect(() => {
    const net = NetInfo.addEventListener(s => onlineManager.setOnline(!!s.isConnected && s.isInternetReachable !== false));
    const app = AppState.addEventListener('change', st => { if (Platform.OS !== 'web') focusManager.setFocused(st === 'active'); });
    return () => { net(); app.remove(); };
  }, []);
}

export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => NetInfo.addEventListener(s => setOnline(!!s.isConnected && s.isInternetReachable !== false)), []);
  return online;
}

/** A read that refreshes itself. `every` in ms; stops by itself when `until(data)` is true (for example a closed ticket). */
export function useLive<T>(key: QueryKey, fetcher: () => Promise<T>, every: number, until?: (d: T) => boolean, enabled = true) {
  const q = useQuery({
    queryKey: key, queryFn: fetcher, enabled, retry: shouldRetry, retryDelay: n => Math.min(1000 * 2 ** n, 8000),
    staleTime: Math.min(every, 15_000), refetchInterval: query => (query.state.data !== undefined && until?.(query.state.data as T) ? false : every), refetchIntervalInBackground: false,
  });
  const state: 'live' | 'reconnecting' | 'offline' = !onlineManager.isOnline() ? 'offline' : q.isRefetchError ? 'reconnecting' : 'live';
  return { ...q, state };
}
