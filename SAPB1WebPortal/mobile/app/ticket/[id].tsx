import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { askAnotherDate, confirmVisit, getTicket, getWork, rate } from '../../src/api/customer';
import { errorText } from '../../src/api/client';
import { Screen } from '../../src/components/Screen';
import { DateChips } from '../../src/components/Pickers';
import { Sheet } from '../../src/components/Sheet';
import { Timeline } from '../../src/components/Timeline';
import { Banner, Button, Card, Chip, Empty, ErrorState, Facts, Field, H2, P, Row, SkeletonCards } from '../../src/components/ui';
import { useLive } from '../../src/hooks/useLive';
import { attachmentSource, openPdf } from '../../src/lib/files';
import { ago, day, stamp } from '../../src/lib/format';
import { failure, success } from '../../src/lib/haptics';
import { customerState, stateTone } from '../../src/lib/labels';
import { font, radius, useTheme } from '../../src/theme';

const CONN = { live: 'Live', reconnecting: 'Reconnecting…', offline: 'Offline' } as const;

export default function TicketScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = Number(raw);
  const { c } = useTheme();
  const qc = useQueryClient();
  const q = useLive(['ticket', id], () => getTicket(id), 8000, t => t.state === 'Closed');
  const work = useQuery({ queryKey: ['work', id], queryFn: () => getWork(id), enabled: !!q.data, refetchInterval: q.data?.state === 'Closed' ? false : 20_000 });
  const t = q.data;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [move, setMove] = useState(false);
  const [date, setDate] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['ticket', id] }); void qc.invalidateQueries({ queryKey: ['me'] }); };
  const fail = (e: unknown) => { failure(); setMsg({ tone: 'bad', text: errorText(e) }); };
  const ok = (text: string) => { success(); setMsg({ tone: 'ok', text }); refresh(); };

  const confirm = useMutation({ mutationFn: () => confirmVisit(id), onSuccess: () => ok('Thank you. The visit is confirmed.'), onError: fail });
  const ask = useMutation({ mutationFn: () => askAnotherDate(id, date!, reason.trim()), onSuccess: () => { setMove(false); setDate(null); setReason(''); ok('Your request was sent. The service desk will confirm the new date.'); }, onError: e => { setMove(false); fail(e); } });
  const send = useMutation({ mutationFn: () => rate(id, stars, comment.trim()), onSuccess: () => ok('Thank you for your feedback.'), onError: fail });

  const upcoming = t && (t.state === 'Planned' || t.state === 'Assigned');
  const photos = (work.data?.photos ?? []).filter(p => p.category !== 'Complaint');
  const before = photos.filter(p => p.category === 'BeforeService'), after = photos.filter(p => p.category === 'AfterService');
  const mine = (t?.equipment ?? []).length;

  return (
    <Screen title={t?.number ?? 'Request'} subtitle={t ? t.site : undefined} back refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      {q.isLoading ? <SkeletonCards n={3} /> : !t ? <ErrorState message={q.error ? errorText(q.error) : 'Not found.'} onRetry={() => void q.refetch()} /> : (
        <>
          {msg ? <Banner tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Banner> : null}
          <Card>
            <Row style={{ justifyContent: 'space-between' }}><Chip tone={stateTone(t.state)}>{customerState(t.state)}</Chip><Chip tone={q.state === 'live' ? 'ok' : 'wait'}>{CONN[q.state]}</Chip></Row>
            <Facts items={[['Problem', t.kind === 'Preventive' ? 'Preventive maintenance visit' : [t.category, t.description].filter(Boolean).join(': ')], ['Scheduled for', day(t.visitDate)], ['Technician', t.technician?.name ?? null], ['Equipment', t.equipment.map(e => `${e.item} (${e.serial})`).join(', ')]]} />
            <Text style={{ fontFamily: font.body, fontSize: 12, color: c.muted }}>Last updated {q.dataUpdatedAt ? ago(new Date(q.dataUpdatedAt).toISOString()) : '—'} · {t.next}</Text>
          </Card>

          {upcoming ? (
            <Card>
              <H2>Your visit</H2>
              {t.confirmedAt ? <Chip tone="ok">{`You confirmed on ${day(t.confirmedAt)}`}</Chip> : <Button title="Confirm this visit" kind="gold" onPress={() => confirm.mutate()} loading={confirm.isPending} />}
              {t.requestedDate ? <Banner tone="info">You asked for {day(t.requestedDate)}. Waiting for the service desk.</Banner>
                : <Button title="Ask for another date" kind="ghost" onPress={() => setMove(true)} />}
            </Card>
          ) : null}

          {t.state === 'Awaiting OTP' ? <Banner tone="wait">The work is complete. A confirmation code was sent to your WhatsApp. Give it to the technician only when you are satisfied with the work.</Banner> : null}

          <Card><H2>Progress</H2><Timeline steps={t.timeline} /></Card>

          {(before.length || after.length) ? (
            <Card>
              <H2>Photos from the visit</H2>
              {[['Before', before], ['After', after]].map(([label, list]) => (list as typeof before).length ? (
                <View key={label as string} style={{ gap: 6 }}><Text style={{ fontFamily: font.bodyMedium, color: c.muted }}>{label as string}</Text>
                  <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>{(list as typeof before).map(p => <Image key={p.id} source={attachmentSource('customer', p.id)} accessibilityLabel={`${label} photo`} style={{ width: 120, height: 120, borderRadius: radius.md }} contentFit="cover" />)}</ScrollView></View>
              ) : null)}
            </Card>
          ) : null}

          {(work.data?.work ?? []).length ? (
            <Card>
              <H2>What was done</H2>
              {work.data!.work.map(w => (
                <View key={w.assetId} style={{ gap: 2, paddingVertical: 4 }}>
                  <Text style={{ fontFamily: font.bodyBold, color: c.ink }}>{w.item} · {w.serial}</Text>
                  {w.result ? <Chip tone={w.result === 'Serviced' ? 'ok' : 'wait'}>{w.result}</Chip> : null}
                  {w.workPerformed ? <P small>{w.workPerformed}</P> : null}
                  {w.recordedAt ? <Text style={{ fontFamily: font.body, fontSize: 12, color: c.muted }}>{stamp(w.recordedAt)}</Text> : null}
                </View>
              ))}
            </Card>
          ) : null}

          {(work.data?.parts ?? []).length ? (
            <Card>
              <H2>Parts fitted</H2>
              {work.data!.parts!.map(p => (
                <View key={p.id} style={{ gap: 2, paddingVertical: 4 }}>
                  <Text style={{ fontFamily: font.bodyBold, color: c.ink }}>{p.description} × {p.quantity}</Text>
                  <P small muted>{p.equipment ?? ''} · {p.serial}</P>
                  {p.oldSerial ? <P small>Serial {p.oldSerial} → {p.newSerial}</P> : null}
                  <P small>{p.reason}</P>
                  <Chip tone={p.chargeable ? 'wait' : 'ok'}>{p.chargeable ? 'Chargeable' : `Covered · ${p.coverage}`}</Chip>
                  {p.chargeable && p.amount != null ? <P small>Amount {p.amount.toFixed(2)}</P> : null}
                </View>
              ))}
            </Card>
          ) : null}

          {t.state === 'Closed' ? (
            <Card>
              <H2>Service report</H2>
              <Button title="Download report (PDF)" kind="ghost" onPress={() => openPdf(`/customer-portal/tickets/${id}/report.pdf`, `${t.number}.pdf`).catch(fail)} />
              {t.rating ? <Row><Text style={{ fontFamily: font.bodyMedium, color: c.ink }}>Your rating</Text><Text style={{ fontSize: 20, color: c.gold }}>{'★'.repeat(t.rating)}{'☆'.repeat(5 - t.rating)}</Text></Row> : (
                <View style={{ gap: 10 }}>
                  <H2>How was the service?</H2>
                  <Row>
                    {[1, 2, 3, 4, 5].map(n => <Pressable key={n} accessibilityRole="radio" accessibilityState={{ selected: stars === n }} accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`} onPress={() => setStars(n)} style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontSize: 34, color: n <= stars ? c.gold : c.line }}>★</Text></Pressable>)}
                  </Row>
                  <Field label="Comment (optional)" value={comment} onChangeText={setComment} multiline maxLength={500} />
                  <Button title="Submit feedback" kind="gold" onPress={() => send.mutate()} loading={send.isPending} disabled={stars === 0} why={stars === 0 ? 'Choose a rating first.' : undefined} />
                </View>
              )}
            </Card>
          ) : null}
          {mine === 0 ? <Empty title="No equipment listed" /> : null}
        </>
      )}
      <Sheet visible={move} title="Ask for another date" onClose={() => setMove(false)}>
        <P muted small>Pick the day you would prefer. The service desk will confirm it. Non-working days are declined.</P>
        <DateChips value={date} onChange={setDate} />
        <Field label="Reason" value={reason} onChangeText={setReason} multiline maxLength={300} hint="At least 3 characters." />
        <Button title="Send request" kind="gold" onPress={() => ask.mutate()} loading={ask.isPending} disabled={!date || reason.trim().length < 3} why={!date ? 'Choose a date.' : reason.trim().length < 3 ? 'Add a short reason.' : undefined} />
      </Sheet>
    </Screen>
  );
}
