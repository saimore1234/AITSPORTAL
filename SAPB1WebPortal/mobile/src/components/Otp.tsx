import type { ElementRef } from 'react';
import { useEffect, useRef } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { font, radius, useTheme } from '../theme';
import { onlyDigits } from '../lib/format';

/**
 * Six boxes driven by one hidden input, so typing, deleting, pasting a whole code and the phone's one-time-code autofill all work.
 * `invalid` shakes the boxes once.
 */
export function OtpBoxes({ value, onChange, onComplete, invalid, disabled, autoFocus = true }: { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; invalid?: boolean; disabled?: boolean; autoFocus?: boolean }) {
  const { c } = useTheme();
  const reduce = useReducedMotion();
  const input = useRef<ElementRef<typeof TextInput>>(null);
  const shake = useSharedValue(0);
  useEffect(() => { if (invalid && !reduce) shake.value = withSequence(withTiming(-8, { duration: 50 }), withTiming(8, { duration: 80 }), withTiming(-6, { duration: 80 }), withTiming(0, { duration: 50 })); }, [invalid, reduce, shake]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));
  const change = (t: string) => { const v = onlyDigits(t); onChange(v); if (v.length === 6) onComplete?.(v); };
  return (
    <Pressable accessibilityRole="none" onPress={() => input.current?.focus()}>
      <Animated.View style={[{ flexDirection: 'row', gap: 8, justifyContent: 'space-between' }, a]}>
        {Array.from({ length: 6 }, (_, i) => {
          const ch = value[i] ?? '';
          const active = i === Math.min(value.length, 5);
          return (
            <View key={i} style={{ flex: 1, aspectRatio: 0.9, maxHeight: 64, borderRadius: radius.md, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.field,
              borderColor: invalid ? c.bad : active ? c.gold : ch ? c.navy2 : c.line }}>
              <Text style={{ fontFamily: font.bodyBold, fontSize: 24, color: c.ink }}>{ch}</Text>
            </View>
          );
        })}
      </Animated.View>
      <TextInput ref={input} value={value} onChangeText={change} editable={!disabled} autoFocus={autoFocus} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp"
        maxLength={6} accessibilityLabel="Six digit verification code" caretHidden style={{ position: 'absolute', opacity: 0.01, height: '100%', width: '100%' }} />
    </Pressable>
  );
}
