import { useColorScheme } from 'react-native';

export const palette = {
  light: { bg: '#F4F6FA', card: '#FFFFFF', ink: '#14202E', muted: '#5A6779', line: '#E2E8F1', navy: '#0B1F3A', navy2: '#16345C', gold: '#C8963E', goldSoft: '#F7ECD6',
    ok: '#157347', okSoft: '#E3F4EA', warn: '#9A6700', warnSoft: '#FDF1D8', bad: '#B42318', badSoft: '#FDE7E4', info: '#1D4F86', infoSoft: '#E4EEFB', onNavy: '#FFFFFF', field: '#FFFFFF' },
  dark: { bg: '#0A1424', card: '#101E33', ink: '#EAF0F8', muted: '#9DAAC0', line: '#1E3150', navy: '#0B1F3A', navy2: '#16345C', gold: '#D9A94F', goldSoft: '#3A2F17',
    ok: '#4CC38A', okSoft: '#12302A', warn: '#E5B04A', warnSoft: '#3A2F17', bad: '#FF8A7E', badSoft: '#3A1D1A', info: '#7FB0EE', infoSoft: '#142B4A', onNavy: '#FFFFFF', field: '#0D1A2D' },
};
export type Palette = typeof palette.light;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 };
export const font = { heading: 'PlayfairDisplay_700Bold', body: 'Inter_400Regular', bodyMedium: 'Inter_500Medium', bodyBold: 'Inter_700Bold' };
export const MIN_TOUCH = 48;   // smallest comfortable touch target, in points

export function useTheme() {
  const scheme = useColorScheme();
  const dark = scheme === 'dark';
  return { dark, c: dark ? palette.dark : palette.light };
}
