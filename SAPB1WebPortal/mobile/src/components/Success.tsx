import { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { font, useTheme } from '../theme';
import { success as hapticSuccess } from '../lib/haptics';
import { Button, H1, P } from './ui';

/** An animated confirmation screen. */
export function SuccessView({ title, text, primary, secondary }: { title: string; text?: string; primary: { title: string; onPress: () => void }; secondary?: { title: string; onPress: () => void } }) {
  const { c } = useTheme();
  const reduce = useReducedMotion();
  const scale = useSharedValue(reduce ? 1 : 0);
  const fade = useSharedValue(reduce ? 1 : 0);
  useEffect(() => { hapticSuccess(); if (!reduce) { scale.value = withSpring(1, { damping: 9 }); fade.value = withDelay(250, withTiming(1, { duration: 350 })); } }, [reduce, scale, fade]);
  const badge = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const body = useAnimatedStyle(() => ({ opacity: fade.value }));
  return (
    <View accessibilityLiveRegion="polite" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 }}>
      <Animated.View style={[{ width: 96, height: 96, borderRadius: 48, backgroundColor: c.okSoft, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: c.ok }, badge]}>
        <Text style={{ fontFamily: font.bodyBold, fontSize: 44, color: c.ok }}>✓</Text>
      </Animated.View>
      <Animated.View style={[{ alignItems: 'center', gap: 8, alignSelf: 'stretch' }, body]}>
        <H1>{title}</H1>
        {text ? <P muted style={{ textAlign: 'center' }}>{text}</P> : null}
        <View style={{ height: 8 }} />
        <View style={{ alignSelf: 'stretch', gap: 10 }}>
          <Button title={primary.title} onPress={primary.onPress} kind="gold" />
          {secondary ? <Button title={secondary.title} onPress={secondary.onPress} kind="ghost" /> : null}
        </View>
      </Animated.View>
    </View>
  );
}
