import Animated,{FadeInDown,useReducedMotion} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, space, useTheme } from '../theme';
import { OfflineBanner } from './ui';

const logo = require('../../assets/logo.png');

/** The branded page shell: navy header with the AITS mark, optional back button and right-hand action, then a scrolling body with pull-to-refresh. */
export function Screen({ title, subtitle, back, right, children, refreshing, onRefresh, scroll = true, bodyPad = true }: {
  title: string; subtitle?: string; back?: boolean; right?: ReactNode; children: ReactNode; refreshing?: boolean; onRefresh?: () => void; scroll?: boolean; bodyPad?: boolean;
}) {
  const { c } = useTheme();
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const body = <Animated.View entering={reduce?undefined:FadeInDown.duration(320)} style={{alignSelf:"center",width:"100%",maxWidth:820, padding: bodyPad ? space.lg : 0, gap: space.md, paddingBottom: space.xxl * 2 }}>{children}</Animated.View>;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <LinearGradient colors={[c.navy, c.navy2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingTop: inset.top + 10, paddingHorizontal: space.lg, paddingBottom: 18, borderBottomLeftRadius: 26, borderBottomRightRadius: 26 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {back ? <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={12}
            style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 22, marginTop: -2 }}>‹</Text></Pressable>
            : <Image source={logo} accessibilityLabel="AITS" style={{ width: 40, height: 40, borderRadius: 20 }} />}
          <View style={{ flex: 1 }}>
            <Text numberOfLines={2} accessibilityRole="header" style={{ color: '#fff', fontFamily: font.heading, fontSize: 22 }}>{title}</Text>
            {subtitle ? <Text numberOfLines={2} style={{ color: '#C9D4E5', fontFamily: font.body, fontSize: 13 }}>{subtitle}</Text> : null}
          </View>
          {right}
        </View>
      </LinearGradient>
      <OfflineBanner />
      {scroll
        ? <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled" refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.gold} /> : undefined}>{body}</ScrollView>
        : body}
    </View>
  );
}
