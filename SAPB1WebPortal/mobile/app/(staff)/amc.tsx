import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { errorText } from '../../src/api/client';
import { amcAction, getAmc } from '../../src/api/staff';
import type { Amc } from '../../src/api/types';
import { Screen } from '../../src/components/Screen';
import { Sheet } from '../../src/components/Sheet';
import { Banner, Button, Card, Chip, Empty, ErrorState, Field, Row, SkeletonCards } from '../../src/components/ui';
import { useHome } from '../../src/hooks/useHome';
import { openPdf } from '../../src/lib/files';
import { day, isoDate } from '../../src/lib/format';
import { failure, success } from '../../src/lib/haptics';
import { font, radius, useTheme } from '../../src/theme';

export default function Contracts() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'contracts' | 'calendar'>('contracts');
  const q = useQuery({ queryKey: ['amc'], queryFn: getAmc, refetchInterval: 60_000 });
  const home = useHome();
  const [rejecting, setRejecting] = useState<Amc | null>(null);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const run = useMutation({
    mutationFn: (p: { a: Amc; action: string; note?: string }) => amcAction(p.a.id, p.action, p.a.version, p.note),
    onSuccess: (_d, p) => { setRejecting(null); setNote(''); success(); setMsg({ tone: 'ok', text: `${p.a.amcNumber}: ${p.action} done.` }); void qc.invalidateQueries({ queryKey: ['amc'] }); void qc.invalidateQueries({ queryKey: ['overview'] }); },
    onError: e => { failure(); setMsg({ tone: 'bad', text: errorText(e) }); void qc.invalidateQueries({ queryKey: ['amc'] }); },
  });
  const upcoming = (home.data?.calls ?? []).filter(x => x.kind === 'Preventive' && x.state !== 'Closed').sort((a, b) => a.visitDate.localeCompare(b.visitDate));
  const todayIso = isoDate(new Date());
  return (
    <Screen title="Contracts" subtitle="AMC agreements and preventive visits" refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); void home.refetch(); }}>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: c.line, borderRadius: radius.pill, padding: 4 }}>
        {([['contracts', 'Contracts'], ['calendar', 'Preventive calendar']] as const).map(([k, l]) => <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} onPress={() => setTab(k)} style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: tab === k ? c.card : 'transparent' }}>
          <Text style={{ fontFamily: tab === k ? font.bodyBold : font.bodyMedium, color: c.ink }}>{l}</Text></Pressable>)}
      </View>
      {msg ? <Banner tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Banner> : null}
      {tab === 'contracts' ? (
        q.isLoading ? <SkeletonCards /> : q.isError && !q.data ? <ErrorState message={errorText(q.error)} onRetry={() => void q.refetch()} />
          : (q.data ?? []).length === 0 ? <Empty title="No contracts" /> : q.data!.map((a, i) => (
            <Card key={a.id} index={i}>
              <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontFamily: font.bodyBold, fontSize: 17, color: c.ink }}>{a.amcNumber}</Text><Chip tone={a.status === 'Active' ? 'ok' : a.status.startsWith('Pending') ? 'wait' : 'neutral'}>{a.status}</Chip></Row>
              <Text style={{ fontFamily: font.bodyMedium, color: c.ink }}>{a.customer} · {a.site}</Text>
              <Text style={{ fontFamily: font.body, color: c.muted, fontSize: 13 }}>{a.contractType} · {a.frequency} · {day(a.startDate)} – {day(a.endDate)} · {a.equipmentCount} machines{a.status === 'Active' ? ` · ${a.daysLeft} days left` : ''}</Text>
              <Row>
                {a.status.startsWith('Pending') ? <><Button title="Approve" kind="gold" small full={false} loading={run.isPending} onPress={() => run.mutate({ a, action: 'Approve' })} /><Button title="Reject" kind="ghost" small full={false} onPress={() => setRejecting(a)} /></> : null}
                <Button title="Agreement PDF" kind="ghost" small full={false} onPress={() => openPdf(`/service/amc/${a.id}/agreement.pdf`, `${a.amcNumber}.pdf`).catch(e => setMsg({ tone: 'bad', text: errorText(e) }))} />
              </Row>
            </Card>
          ))
      ) : (
        home.isLoading ? <SkeletonCards /> : upcoming.length === 0 ? <Empty title="No preventive visits planned" /> : upcoming.map((u, i) => (
          <Card key={u.id} index={i}>
            <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontFamily: font.bodyBold, color: c.ink, fontSize: 16 }}>{day(u.visitDate)}</Text><Chip tone={u.visitDate.slice(0, 10) < todayIso ? 'bad' : 'neutral'}>{u.visitDate.slice(0, 10) < todayIso ? 'Overdue' : u.state}</Chip></Row>
            <Text style={{ fontFamily: font.body, color: c.ink }}>{u.customer} · {u.site}</Text>
            <Text style={{ fontFamily: font.body, color: c.muted, fontSize: 13 }}>{u.number}{u.technician ? ` · ${u.technician}` : ' · Not assigned'}</Text>
          </Card>
        ))
      )}
      <Sheet visible={!!rejecting} title={rejecting ? `Reject ${rejecting.amcNumber}` : ''} onClose={() => setRejecting(null)}>
        <Field label="Reason (required)" value={note} onChangeText={setNote} multiline maxLength={300} />
        <Button title="Reject contract" kind="danger" loading={run.isPending} disabled={note.trim().length < 3} why={note.trim().length < 3 ? 'Give a short reason.' : undefined} onPress={() => run.mutate({ a: rejecting!, action: 'Reject', note: note.trim() })} />
      </Sheet>
    </Screen>
  );
}
