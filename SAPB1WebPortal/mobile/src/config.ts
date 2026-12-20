import Constants from 'expo-constants';
import { Platform } from 'react-native';

/** The API address. From EXPO_PUBLIC_API_URL; in development it falls back to the machine that serves the app (so a real phone finds the PC without typing). */
export function resolveApiUrl(): string {
  const fromEnv = (Constants.expoConfig?.extra?.apiUrl as string | undefined)?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  if (__DEV__) {
    const host = (Constants.expoConfig?.hostUri ?? '').split(':')[0];
    if (host) return `http://${host}:5122/api`;
    return Platform.OS === 'android' ? 'http://10.0.2.2:5122/api' : 'http://localhost:5122/api';
  }
  return '';
}
export const API_URL = resolveApiUrl();
export const DEFAULT_COMPANY = (Constants.expoConfig?.extra?.defaultCompany as string | undefined) ?? '';
export const EAS_PROJECT_ID = (Constants.expoConfig?.extra?.eas?.projectId as string | undefined) ?? '';
/** Production builds must use https. */
export const apiIsSecure = (url = API_URL) => url.startsWith('https://') || __DEV__;
