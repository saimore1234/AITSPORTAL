import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { request } from '../api/client';
import { EAS_PROJECT_ID } from '../config';
import { getItem, removeItem, setItem } from './storage';

const TOKEN_KEY = 'aits_push_token_v1';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
});

export type PushStatus = 'registered' | 'denied' | 'unsupported' | 'no-project' | 'failed';

/**
 * Asks for notification permission (iOS prompt / Android 13+), creates the Android channel, gets an Expo push token and registers it with the server for
 * the signed-in person. Never throws: a phone without push still works, the in-app inbox is always there.
 */
export async function registerForPush(kind: 'staff' | 'customer'): Promise<PushStatus> {
  try {
    if (Platform.OS === 'web' || !Device.isDevice) return 'unsupported';
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('service', { name: 'Service updates', importance: Notifications.AndroidImportance.HIGH, lightColor: '#C8963E', vibrationPattern: [0, 200, 100, 200] });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return 'denied';
    if (!EAS_PROJECT_ID) return 'no-project';
    const token = (await Notifications.getExpoPushTokenAsync({ projectId: EAS_PROJECT_ID })).data;
    await request(kind === 'staff' ? '/service/devices' : '/customer-portal/devices', { method: 'POST', body: { token, platform: Platform.OS } });
    await setItem(TOKEN_KEY, token);
    return 'registered';
  } catch { return 'failed'; }
}

/** On sign-out: tell the server to stop pushing to this phone for this person. */
export async function revokePush(kind: 'staff' | 'customer'): Promise<void> {
  const token = await getItem(TOKEN_KEY);
  if (!token) return;
  try { await request(kind === 'staff' ? '/service/devices/revoke' : '/customer-portal/devices/revoke', { method: 'POST', body: { token, platform: Platform.OS } }); }
  finally { await removeItem(TOKEN_KEY); }
}
