import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { getMe } from '../../src/api/customer';
import { errorText } from '../../src/api/client';
import { Screen } from '../../src/components/Screen';
import { Button, Card, Chip, Empty, ErrorState, SkeletonCards } from '../../src/components/ui';
import { day } from '../../src/lib/format';
import { customerState, isActive, stateTone } from '../../src/lib/labels';
import { font, radius, useTheme } from '../../src/theme';

export default function Requests() {
  const { c } = useTheme();
  const router = useRouter();
  const [tab, setTab] = useState<'open' | 'closed'>('open');
  const q = useQuery({ queryKey: ['me'], queryFn: getMe, refetchInterval: 30_000 });
  const all = q.data?.tickets ?? [];
  const rows = all.filter(t => (tab === 'open') === isActive(t.state));
  return (
    <Screen title="Service requests" subtitle={q.data?.customer} refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: c.line, borderRadius: radius.pill, padding: 4 }}>
        {(['open', 'closed'] as const).map(k => (
          <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} onPress={() => setTab(k)} style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: tab === k ? c.card : 'transparent' }}>
            <Text style={{ fontFamily: tab === k ? font.bodyBold : font.bodyMedium, color: c.ink }}>{k === 'open' ? 'Active' : 'Closed'} ({all.filter(t => (k === 'open') === isActive(t.state)).length})</Text>
          </Pressable>
        ))}
      </View>
      <Button title="Raise a new request" kind="gold" onPress={() => router.push('/new-ticket')} />
      {q.isLoading ? <SkeletonCards /> : q.isError && !q.data ? <ErrorState message={errorText(q.error)} onRetry={() => void q.refetch()} />
        : rows.length === 0 ? <Empty title={tab === 'open' ? 'No active requests' : 'No closed requests yet'} />
        : rows.map((t, i) => (
          <Card key={t.id} index={i} onPress={() => router.push(`/ticket/${t.id}`)} accessibilityLabel={`${t.number}, ${customerState(t.state)}`}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontFamily: font.bodyBold, fontSize: 17, color: c.ink }}>{t.number}</Text>
              <Chip tone={stateTone(t.state)}>{customerState(t.state)}</Chip>
            </View>
            <Text style={{ fontFamily: font.body, fontSize: 15, color: c.ink }}>{t.kind === 'Preventive' ? 'Preventive maintenance visit' : `${t.category ?? 'Service'}${t.description ? ': ' + t.description : ''}`}</Text>
            <Text style={{ fontFamily: font.body, fontSize: 13, color: c.muted }}>{t.siteCode} · {day(t.visitDate)}{t.technician ? ` · ${t.technician}` : ''}</Text>
          </Card>
        ))}
    </Screen>
  );
}
