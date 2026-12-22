import { Ionicons } from '@expo/vector-icons';
import type { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, useTheme } from '../theme';
import { tap } from '../lib/haptics';

const ICONS: Record<string, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
  index: ['home-outline', 'home'], requests: ['construct-outline', 'construct'], alerts: ['notifications-outline', 'notifications'], profile: ['person-outline', 'person'],
  jobs: ['briefcase-outline', 'briefcase'], tower: ['speedometer-outline', 'speedometer'], tickets: ['list-outline', 'list'], reschedule: ['calendar-outline', 'calendar'],
  amc: ['document-text-outline', 'document-text'], calendar: ['calendar-number-outline', 'calendar-number'],
};

/** A tab bar with a gold pill that glides to the chosen tab. Tabs the current role does not use (href: null) are not drawn. */
type BarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];
export function TabBar({ state, descriptors, emitter, navigateToTab, badges = {} }: BarProps & { badges?: Record<string, number> }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const reduce = useReducedMotion();
  // expo-router hides a tab declared with href: null by styling it display:none, so the custom bar has to skip those itself
  const visible = state.routes.filter(r => (descriptors[r.key].options.tabBarItemStyle as { display?: string } | undefined)?.display !== 'none');
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);
  const idx = Math.max(0, visible.findIndex(r => r.key === state.routes[state.index].key));
  const each = width / Math.max(visible.length, 1);
  useEffect(() => { x.value = reduce ? each * idx : withSpring(each * idx, { damping: 18, stiffness: 180 }); }, [idx, each, reduce, x]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }], opacity: withTiming(width ? 1 : 0) }));
  return (
    <View onLayout={e => setWidth(e.nativeEvent.layout.width - 24)} style={{ backgroundColor: c.card, paddingHorizontal: 12, paddingTop: 8, paddingBottom: Math.max(inset.bottom, 8), borderTopWidth: 1, borderTopColor: c.line }}>
      <View style={{ flexDirection: 'row' }}>
        <Animated.View style={[{ position: 'absolute', width: each, height: 52, alignItems: 'center' }, pill]}><View style={{ width: Math.max(0, Math.min(each - 6, 82)), height: 52, borderRadius: 23, backgroundColor: c.goldSoft }} /></Animated.View>
        {visible.map((route, i) => {
          const focused = i === idx;
          const o = descriptors[route.key].options;
          const label = (o.tabBarLabel as string) ?? o.title ?? route.name;
          const iconKey = route.name === 'index' ? (label === 'Jobs' ? 'jobs' : label === 'Tower' ? 'tower' : 'index') : route.name;
          const [off, on] = ICONS[iconKey] ?? ['ellipse-outline', 'ellipse'];
          const n = badges[route.name] ?? 0;
          return (
            <Pressable key={route.key} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={n ? `${label}, ${n} unread` : label} style={{ flex: 1, height: 52, alignItems: 'center', justifyContent: 'center' }}
              onPress={() => { tap(); const ev = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true }); if (!focused && !ev.defaultPrevented) navigateToTab(route.key); }}>
              <View>
                <Ionicons name={focused ? on : off} size={23} color={focused ? c.ink : c.muted} />
                {n > 0 ? <View style={{ position: 'absolute', right: -10, top: -5, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: c.bad, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}><Text style={{ color: '#fff', fontSize: 11, fontFamily: font.bodyBold }}>{n > 9 ? '9+' : n}</Text></View> : null}
              </View>
              <Text numberOfLines={1} style={{ fontFamily: focused ? font.bodyBold : font.bodyMedium, fontSize: 11, color: focused ? c.ink : c.muted, marginTop: 2 }}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
