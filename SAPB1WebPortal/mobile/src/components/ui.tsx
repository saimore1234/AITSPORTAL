import type { ElementRef } from 'react';
import { forwardRef, useEffect, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { font, MIN_TOUCH, radius, space, useTheme } from '../theme';
import { tap } from '../lib/haptics';
import { useOnline } from '../hooks/useLive';

export function useEnter(i = 0) {
  const reduce = useReducedMotion();
  return reduce ? undefined : FadeInDown.delay(Math.min(i, 8) * 50).duration(320);
}

export function Card({ children, style, index = 0, onPress, accessibilityLabel }: { children: ReactNode; style?: StyleProp<ViewStyle>; index?: number; onPress?: () => void; accessibilityLabel?: string }) {
  const { c, dark } = useTheme();
  const body = [s.card, { backgroundColor: c.card, borderColor: c.line, shadowOpacity: dark ? 0 : 0.07 }, style];
  const entering = useEnter(index);
  if (onPress) return (
    <Animated.View entering={entering}>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={() => { tap(); onPress(); }} style={({ pressed }) => [body, pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]}>{children}</Pressable>
    </Animated.View>);
  return <Animated.View entering={entering} style={body}>{children}</Animated.View>;
}

export function H1({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) { const { c } = useTheme(); return <Text accessibilityRole="header" style={[{ fontFamily: font.heading, fontSize: 28, color: c.ink, lineHeight: 34, textAlign: 'center' }, style]}>{children}</Text>; }
export function H2({ children }: { children: ReactNode }) { const { c } = useTheme(); return <Text accessibilityRole="header" style={{ fontFamily: font.bodyBold, fontSize: 17, color: c.ink, marginTop: 6 }}>{children}</Text>; }
export function P({ children, muted, small, style }: { children: ReactNode; muted?: boolean; small?: boolean; style?: any }) {
  const { c } = useTheme();
  return <Text style={[{ fontFamily: font.body, fontSize: small ? 14 : 16, lineHeight: small ? 20 : 23, color: muted ? c.muted : c.ink }, style]}>{children}</Text>;
}
export function Label({ children }: { children: ReactNode }) { const { c } = useTheme(); return <Text style={{ fontFamily: font.bodyMedium, fontSize: 13, color: c.muted, letterSpacing: 0.4, textTransform: 'uppercase' }}>{children}</Text>; }

type BtnProps = { title: string; onPress: () => void; kind?: 'primary' | 'gold' | 'ghost' | 'danger'; loading?: boolean; disabled?: boolean; why?: string; icon?: string; full?: boolean; small?: boolean };
/** A button. When it is disabled it can say why (`why`), so no action is ever a silent dead end. */
export function Button({ title, onPress, kind = 'primary', loading, disabled, why, full = true, small }: BtnProps) {
  const { c } = useTheme();
  const off = disabled || loading;
  const bg = kind === 'primary' ? c.navy2 : kind === 'gold' ? c.gold : kind === 'danger' ? c.bad : 'transparent';
  const fg = kind === 'ghost' ? c.info : kind === 'gold' ? '#1B1303' : '#fff';
  return (
    <View style={full ? undefined : { alignSelf: 'flex-start' }}>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!off, busy: !!loading }} accessibilityLabel={title} disabled={off}
        onPress={() => { tap(); onPress(); }}
        style={({ pressed }) => [s.btn, small && { minHeight: 40, paddingHorizontal: 14 }, { backgroundColor: bg, opacity: off ? 0.5 : pressed ? 0.88 : 1, borderColor: kind === 'ghost' ? c.line : bg, borderWidth: kind === 'ghost' ? 1.5 : 0 }]}>
        {loading ? <ActivityIndicator color={fg} /> : <Text style={{ fontFamily: font.bodyBold, fontSize: small ? 14 : 16, color: fg }}>{title}</Text>}
      </Pressable>
      {disabled && why ? <Text style={{ fontFamily: font.body, fontSize: 13, color: c.muted, marginTop: 4 }}>{why}</Text> : null}
    </View>
  );
}

export function Chip({ tone = 'neutral', children }: { tone?: 'ok' | 'busy' | 'wait' | 'bad' | 'neutral' | 'gold'; children: ReactNode }) {
  const { c } = useTheme();
  const map = { ok: [c.okSoft, c.ok], busy: [c.infoSoft, c.info], wait: [c.warnSoft, c.warn], bad: [c.badSoft, c.bad], gold: [c.goldSoft, c.gold], neutral: [c.line, c.muted] } as const;
  const [bg, fg] = map[tone];
  return <View style={{ backgroundColor: bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' }}><Text style={{ fontFamily: font.bodyBold, fontSize: 12, color: fg }}>{children}</Text></View>;
}

export const Field = forwardRef<ElementRef<typeof TextInput>, TextInputProps & { label: string; error?: string; hint?: string }>(function Field({ label, error, hint, style, ...rest }, ref) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontFamily: font.bodyMedium, fontSize: 14, color: c.muted }}>{label}</Text>
      <TextInput ref={ref} accessibilityLabel={label} placeholderTextColor={c.muted} {...rest}
        style={[s.input, { backgroundColor: c.field, borderColor: error ? c.bad : c.line, color: c.ink }, rest.multiline && { minHeight: 96, textAlignVertical: 'top' }, style]} />
      {error ? <Text accessibilityRole="alert" style={{ fontFamily: font.body, fontSize: 13, color: c.bad }}>{error}</Text> : hint ? <Text style={{ fontFamily: font.body, fontSize: 13, color: c.muted }}>{hint}</Text> : null}
    </View>
  );
});

export function Banner({ tone = 'info', children, onClose }: { tone?: 'info' | 'bad' | 'ok' | 'wait'; children: ReactNode; onClose?: () => void }) {
  const { c } = useTheme();
  const map = { info: [c.infoSoft, c.info], bad: [c.badSoft, c.bad], ok: [c.okSoft, c.ok], wait: [c.warnSoft, c.warn] } as const;
  const [bg, fg] = map[tone];
  return (
    <View accessibilityRole={tone === 'bad' ? 'alert' : undefined} style={{ backgroundColor: bg, borderRadius: radius.md, padding: space.md, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={{ flex: 1, fontFamily: font.bodyMedium, fontSize: 14, color: fg, lineHeight: 20 }}>{children}</Text>
      {onClose ? <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onClose} hitSlop={12}><Text style={{ color: fg, fontSize: 18 }}>×</Text></Pressable> : null}
    </View>
  );
}

/** Shown at the top of every screen when the phone has no connection. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm }}><Banner tone="wait">You are offline. Showing what was loaded last; changes need a connection.</Banner></View>;
}

export function Skeleton({ height = 16, width = '100%', style }: { height?: number; width?: number | `${number}%`; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const reduce = useReducedMotion();
  const o = useSharedValue(0.5);
  useEffect(() => { if (!reduce) o.value = withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0.5, { duration: 700 })), -1); }, [reduce, o]);
  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no" style={[{ height, width, borderRadius: radius.sm, backgroundColor: c.line }, a, style]} />;
}
export function SkeletonCards({ n = 3 }: { n?: number }) {
  return <View style={{ gap: space.md }} accessibilityLabel="Loading">{Array.from({ length: n }, (_, i) => <Card key={i}><Skeleton height={18} width="55%" /><Skeleton height={14} style={{ marginTop: 10 }} /><Skeleton height={14} width="80%" style={{ marginTop: 8 }} /></Card>)}</View>;
}
export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return <View style={{ alignItems: 'center', gap: 8, paddingVertical: space.xl }}><H2>{title}</H2>{text ? <P muted small style={{ textAlign: 'center' }}>{text}</P> : null}{action}</View>;
}
export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <Card><P>{message}</P><View style={{ height: 8 }} /><Button title="Try again" kind="ghost" onPress={onRetry} /></Card>;
}
export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) { return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }, style]}>{children}</View>; }
export function Facts({ items }: { items: [string, string | null | undefined][] }) {
  const { c } = useTheme();
  return <View style={{ gap: 10 }}>{items.filter(([, v]) => v).map(([k, v]) => <View key={k}><Text style={{ fontFamily: font.bodyMedium, fontSize: 12, color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{k}</Text><Text style={{ fontFamily: font.bodyMedium, fontSize: 16, color: c.ink }}>{v}</Text></View>)}</View>;
}

const s = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: 6, shadowColor: '#0B1F3A', shadowOffset: { width: 0, height: 4 }, shadowRadius: 14, elevation: 2 },
  btn: { minHeight: MIN_TOUCH, borderRadius: radius.md, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: MIN_TOUCH, borderRadius: radius.md, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 10, fontFamily: font.body, fontSize: 16 },
});
