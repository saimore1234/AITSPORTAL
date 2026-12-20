import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { errorText } from '../../src/api/client';
import { act, getTechnicians, getTickets } from '../../src/api/staff';
import type { Ticket } from '../../src/api/types';
import { Screen } from '../../src/components/Screen';
import { Sheet } from '../../src/components/Sheet';
import { Banner, Button, Card, Chip, Empty, ErrorState, Row, SkeletonCards } from '../../src/components/ui';
import { useHome } from '../../src/hooks/useHome';
import { day } from '../../src/lib/format';
import { failure, success } from '../../src/lib/haptics';
import { priorityTone } from '../../src/lib/labels';
import { font, radius, useTheme } from '../../src/theme';

const QUEUES = [['unassigned', 'Unassigned'], ['incoming', 'Incoming'], ['all', 'All']] as const;

export default function Tickets() {
  const { c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const [queue, setQueue] = useState<(typeof QUEUES)[number][0]>('unassigned');
  const q = useQuery({ queryKey: ['tickets', queue], queryFn: () => getTickets(queue), refetchInterval: 30_000 });
  const home = useHome();
  const techs = useQuery({ queryKey: ['technicians'], queryFn: getTechnicians });
  const [target, setTarget] = useState<Ticket | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const version = (id: number) => home.data?.calls.find(x => x.id === id)?.version;
  const assign = useMutation({
    mutationFn: (p: { t: Ticket; tech: string; mobile: string }) => act(p.t.id, { version: version(p.t.id) ?? 0, action: 'Assign', technician: p.tech, mobile: p.mobile }),
    onSuccess: (_d, p) => { success(); setMsg({ tone: 'ok', text: `${p.t.number} assigned to ${p.tech}.` }); setTarget(null); void qc.invalidateQueries(); },
    onError: e => { failure(); setMsg({ tone: 'bad', text: errorText(e) }); setTarget(null); void qc.invalidateQueries({ queryKey: ['home'] }); },
  });
  const rows = q.data ?? [];
  return (
    <Screen title="Tickets" subtitle="Assign and follow up" refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); void home.refetch(); }}>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: c.line, borderRadius: radius.pill, padding: 4 }}>
        {QUEUES.map(([k, l]) => <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: queue === k }} onPress={() => setQueue(k)} style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: queue === k ? c.card : 'transparent' }}>
          <Text style={{ fontFamily: queue === k ? font.bodyBold : font.bodyMedium, color: c.ink }}>{l}</Text></Pressable>)}
      </View>
      {msg ? <Banner tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Banner> : null}
      {q.isLoading ? <SkeletonCards /> : q.isError && !q.data ? <ErrorState message={errorText(q.error)} onRetry={() => void q.refetch()} />
        : rows.length === 0 ? <Empty title="Nothing here" text="No tickets in this queue." />
        : rows.map((t, i) => (
          <Card key={t.id} index={i} onPress={() => router.push(`/job/${t.id}`)} accessibilityLabel={`${t.number}, ${t.customer}`}>
            <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontFamily: font.bodyBold, fontSize: 17, color: c.ink }}>{t.number}</Text><Row><Chip tone={priorityTone(t.priority)}>{t.priority}</Chip><Chip tone="neutral">{t.state}</Chip></Row></Row>
            <Text style={{ fontFamily: font.bodyMedium, color: c.ink }}>{t.customer} · {t.site}</Text>
            <Text style={{ fontFamily: font.body, color: c.muted, fontSize: 13 }}>{t.category ?? t.kind} · {day(t.visitDate)}{t.region ? ` · ${t.region}` : ''}</Text>
            {t.slaBreached ? <Chip tone="bad">SLA breached</Chip> : null}
            {t.rejectedBy ? <Text style={{ color: c.warn, fontFamily: font.body, fontSize: 13 }}>Declined by {t.rejectedBy}: {t.rejectReason}</Text> : null}
            {t.state !== 'Closed' && (t.state === 'Planned' || t.state === 'Assigned') ? <Button title={t.technician ? `Reassign (now ${t.technician})` : 'Assign technician'} kind="ghost" small full={false} onPress={() => setTarget(t)} /> : null}
          </Card>
        ))}
      <Sheet visible={!!target} title={target ? `Assign ${target.number}` : ''} onClose={() => setTarget(null)}>
        {(techs.data ?? []).length === 0 ? <Banner tone="wait">No technicians are available for this region.</Banner> : null}
        {(techs.data ?? []).map(t => (
          <Card key={t.username} onPress={() => target && !assign.isPending && assign.mutate({ t: target, tech: t.username, mobile: t.mobile })} accessibilityLabel={`Assign to ${t.displayName}`}>
            <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontFamily: font.bodyBold, color: c.ink, fontSize: 16 }}>{t.displayName}</Text><Chip tone={t.available ? 'ok' : 'neutral'}>{t.available ? 'Available' : 'Unavailable'}</Chip></Row>
            <Text style={{ fontFamily: font.body, color: c.muted }}>{t.openCalls} open · max {t.maxVisitsPerDay}/day</Text>
          </Card>
        ))}
        {assign.isPending ? <Banner tone="info">Assigning…</Banner> : null}
      </Sheet>
    </Screen>
  );
}
