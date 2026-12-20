import { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import type { Step } from '../api/types';
import { font, useTheme } from '../theme';
import { stamp } from '../lib/format';

function Dot({ status, index }: { status: Step['status']; index: number }) {
  const { c } = useTheme();
  const reduce = useReducedMotion();
  const scale = useSharedValue(reduce ? 1 : 0.4);
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (!reduce) scale.value = withDelay(index * 70, withTiming(1, { duration: 260 }));
    if (status === 'current' && !reduce) pulse.value = withRepeat(withSequence(withTiming(1.18, { duration: 800 }), withTiming(1, { duration: 800 })), -1);
    else pulse.value = 1;
  }, [status, index, reduce, scale, pulse]);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: scale.value * pulse.value }] }));
  const done = status === 'done', cur = status === 'current', skip = status === 'skipped';
  return (
    <Animated.View style={[{ width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center',
      backgroundColor: done ? c.ok : cur ? c.infoSoft : c.card, borderColor: done ? c.ok : cur ? c.info : skip ? c.muted : c.line }, a]}>
      <Text style={{ color: done ? '#fff' : skip ? c.muted : c.info, fontFamily: font.bodyBold, fontSize: 14 }}>{done ? '✓' : skip ? '–' : cur ? '•' : ''}</Text>
    </Animated.View>
  );
}

/** The real progress of a ticket. Every step shows exactly what the server recorded: a step nobody recorded is "skipped", never "done", and has no time. */
export function Timeline({ steps }: { steps: Step[] }) {
  const { c } = useTheme();
  return (
    <View accessibilityRole="list">
      {steps.map((st, i) => {
        const last = i === steps.length - 1;
        const label = st.status === 'done' ? 'completed' : st.status === 'current' ? 'in progress' : st.status === 'skipped' ? 'not recorded' : 'pending';
        return (
          <View key={st.key} accessible accessibilityLabel={`${st.label}, ${label}${st.at ? ', ' + stamp(st.at) : ''}`} style={{ flexDirection: 'row', gap: 14 }}>
            <View style={{ alignItems: 'center' }}>
              <Dot status={st.status} index={i} />
              {!last && <View style={{ width: 2, flex: 1, minHeight: 22, backgroundColor: st.status === 'done' ? c.ok : c.line }} />}
            </View>
            <View style={{ flex: 1, paddingBottom: last ? 0 : 16 }}>
              <Text style={{ fontFamily: st.status === 'pending' || st.status === 'skipped' ? font.bodyMedium : font.bodyBold, fontSize: 16, color: st.status === 'pending' || st.status === 'skipped' ? c.muted : c.ink }}>{st.label}</Text>
              <Text style={{ fontFamily: font.body, fontSize: 13, color: c.muted }}>{st.at ? stamp(st.at) : st.status === 'current' ? 'In progress' : st.status === 'skipped' ? 'Not recorded' : 'Pending'}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}
