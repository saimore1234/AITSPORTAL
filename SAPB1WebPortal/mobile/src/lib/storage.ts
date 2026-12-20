import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// Sign-in sessions and unsent drafts live in the device's secure store (Keychain / Android Keystore), never in plain AsyncStorage.
// The browser preview (web) has no secure store, so it falls back to sessionStorage: that is for development only.
const web = Platform.OS === 'web';
const store = () => (typeof sessionStorage === 'undefined' ? null : sessionStorage);

export async function getItem(key: string): Promise<string | null> {
  if (web) return store()?.getItem(key) ?? null;
  try { return await SecureStore.getItemAsync(key); } catch { return null; }
}
export async function setItem(key: string, value: string): Promise<void> {
  if (web) { store()?.setItem(key, value); return; }
  await SecureStore.setItemAsync(key, value);
}
export async function removeItem(key: string): Promise<void> {
  if (web) { store()?.removeItem(key); return; }
  try { await SecureStore.deleteItemAsync(key); } catch { /* already gone */ }
}
