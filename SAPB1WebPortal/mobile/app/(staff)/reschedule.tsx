import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text } from 'react-native';
import { errorText } from '../../src/api/client';
import { decideResched, getResched } from '../../src/api/staff';
import type { Resched } from '../../src/api/types';
import { Screen } from '../../src/components/Screen';
import { Sheet } from '../../src/components/Sheet';
import { Banner, Button, Card, Empty, ErrorState, Field, P, Row, SkeletonCards } from '../../src/components/ui';
import { day } from '../../src/lib/format';
import { failure, success } from '../../src/lib/haptics';
import { font, useTheme } from '../../src/theme';

export default function Reschedules() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['resched'], queryFn: getResched, refetchInterval: 30_000 });
  const [pick, setPick] = useState<{ r: Resched; action: 'Approve' | 'Decline' } | null>(null);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const decide = useMutation({
    mutationFn: () => decideResched(pick!.r.id, pick!.action, note.trim()),
    onSuccess: () => { success(); setMsg({ tone: 'ok', text: pick!.action === 'Approve' ? 'Visit moved to the requested date.' : 'Request declined.' }); setPick(null); setNote(''); void qc.invalidateQueries(); },
    onError: e => { failure(); setMsg({ tone: 'bad', text: errorText(e) }); setPick(null); },
  });
  return (
    <Screen title="Reschedule requests" subtitle="Customers asking for another date" refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      {msg ? <Banner tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Banner> : null}
      {q.isLoading ? <SkeletonCards /> : q.isError && !q.data ? <ErrorState message={errorText(q.error)} onRetry={() => void q.refetch()} />
        : (q.data ?? []).length === 0 ? <Empty title="No pending requests" /> : q.data!.map((r, i) => (
          <Card key={r.id} index={i}>
            <Text style={{ fontFamily: font.bodyBold, fontSize: 16, color: c.ink }}>{r.number} · {r.customer}</Text>
            <Text style={{ fontFamily: font.body, color: c.muted }}>{r.site}</Text>
            <P>From {day(r.currentDate)} to <Text style={{ fontFamily: font.bodyBold }}>{day(r.requestedDate)}</Text></P>
            <P muted small>“{r.reason}”</P>
            <Row><View2><Button title="Approve" kind="gold" small onPress={() => setPick({ r, action: 'Approve' })} /></View2><View2><Button title="Decline" kind="ghost" small onPress={() => setPick({ r, action: 'Decline' })} /></View2></Row>
          </Card>
        ))}
      <Sheet visible={!!pick} title={pick ? `${pick.action} ${pick.r.number}` : ''} onClose={() => setPick(null)}>
        <P muted small>{pick?.action === 'Approve' ? 'The visit moves to the requested date and the customer is told. Weekly off days and holidays are refused by the server.' : 'The customer is told the date stays as planned.'}</P>
        <Field label={pick?.action === 'Decline' ? 'Reason (required)' : 'Note (optional)'} value={note} onChangeText={setNote} multiline />
        <Button title={pick?.action ?? 'Confirm'} kind={pick?.action === 'Decline' ? 'danger' : 'gold'} loading={decide.isPending} disabled={pick?.action === 'Decline' && note.trim().length < 3} why={pick?.action === 'Decline' && note.trim().length < 3 ? 'Give the customer a reason.' : undefined} onPress={() => decide.mutate()} />
      </Sheet>
    </Screen>
  );
}
import { View as View2 } from 'react-native';
