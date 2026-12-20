import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
const on = Platform.OS !== 'web';
export const tap = () => { if (on) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); };
export const success = () => { if (on) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); };
export const warning = () => { if (on) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}); };
export const failure = () => { if (on) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}); };
