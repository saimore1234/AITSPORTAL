import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { useAuth } from '../../src/auth/AuthProvider';
import { errorText } from '../../src/api/client';
import { act, getCallDetail, getInspection, saveInspection, uploadAttachments } from '../../src/api/staff';
import type { Call, InspectionLine } from '../../src/api/types';
import { OtpBoxes } from '../../src/components/Otp';
import { PhotoPicker } from '../../src/components/Pickers';
import { Screen } from '../../src/components/Screen';
import { Sheet } from '../../src/components/Sheet';
import { Banner, Button, Card, Chip, ErrorState, Facts, Field, H2, P, Row, SkeletonCards } from '../../src/components/ui';
import { useHome } from '../../src/hooks/useHome';
import { toFormFile, openPdf, type Picked } from '../../src/lib/files';
import { day, stamp } from '../../src/lib/format';
import { failure, success } from '../../src/lib/haptics';
import { font, useTheme } from '../../src/theme';

type Notice = { tone: 'ok' | 'bad'; text: string } | null;
const RESULTS = ['Serviced', 'Follow-up', 'Pending'] as const;

/** One piece of equipment on the call: record what was found and done, and add the before and after photographs the checkout needs. */
function LineSheet({ id, line, onClose, onDone }: { id: number; line: InspectionLine | null; onClose: () => void; onDone: (m: Notice) => void }) {
  const { c } = useTheme();
  const [observed, setObserved] = useState(line?.observed ?? '');
  const [root, setRoot] = useState(line?.rootCause ?? '');
  const [work, setWork] = useState(line?.workPerformed ?? '');
  const [result, setResult] = useState<string>(line?.result && line.result !== 'Pending' ? line.result : 'Serviced');
  const [follow, setFollow] = useState('');
  const [before, setBefore] = useState<Picked[]>([]);
  const [after, setAfter] = useState<Picked[]>([]);
  const [err, setErr] = useState('');
  const save = useMutation({
    mutationFn: async () => {
      if (!line) return;
      await saveInspection(id, { assetId: line.assetId, observed, rootCause: root, workPerformed: work.trim(), result, followUp: follow || null, checklist: [], version: line.version ?? 0 });
      if (before.length) await uploadAttachments({ entityType: 'Ticket', entityId: id, category: 'BeforeService', equipmentId: line.assetId }, before.map(toFormFile));
      if (after.length) await uploadAttachments({ entityType: 'Ticket', entityId: id, category: 'AfterService', equipmentId: line.assetId }, after.map(toFormFile));
    },
    onSuccess: () => { success(); onDone({ tone: 'ok', text: 'Saved.' }); },
    onError: e => { failure(); setErr(errorText(e)); },
  });
  if (!line) return null;
  const needBefore = line.beforePhotos + before.length === 0, needAfter = line.afterPhotos + after.length === 0;
  return (
    <Sheet visible title={`${line.item} · ${line.serial}`} onClose={onClose}>
      <Row>{RESULTS.map(r => <Button key={r} title={r} kind={result === r ? 'gold' : 'ghost'} small full={false} onPress={() => setResult(r)} />)}</Row>
      <Field label="What was observed" value={observed} onChangeText={setObserved} multiline />
      <Field label="Root cause" value={root} onChangeText={setRoot} multiline />
      <Field label="Work performed (required)" value={work} onChangeText={setWork} multiline />
      {result === 'Follow-up' ? <Field label="Follow-up needed (required)" value={follow} onChangeText={setFollow} multiline /> : null}
      <Text style={{ fontFamily: font.bodyBold, color: c.ink }}>Before photos {line.beforePhotos ? `(${line.beforePhotos} saved)` : ''}</Text>
      <PhotoPicker photos={before} onChange={setBefore} max={5} label="Before photo" />
      <Text style={{ fontFamily: font.bodyBold, color: c.ink }}>After photos {line.afterPhotos ? `(${line.afterPhotos} saved)` : ''}</Text>
      <PhotoPicker photos={after} onChange={setAfter} max={5} label="After photo" />
      {err ? <Banner tone="bad">{err}</Banner> : null}
      <Button title="Save this machine" kind="gold" loading={save.isPending} onPress={() => { setErr(''); save.mutate(); }} disabled={work.trim().length < 3 || (result === 'Follow-up' && follow.trim().length < 3)}
        why={work.trim().length < 3 ? 'Describe the work performed.' : result === 'Follow-up' && follow.trim().length < 3 ? 'Say what follow-up is needed.' : undefined} />
      {needBefore || needAfter ? <P muted small>Checkout needs at least one before and one after photo for each machine.</P> : null}
    </Sheet>
  );
}

export default function Job() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = Number(raw);
  const { c } = useTheme();
  const { session } = useAuth();
  const qc = useQueryClient();
  const home = useHome();
  const call: Call | undefined = home.data?.calls.find(x => x.id === id);
  const detail = useQuery({ queryKey: ['call', id], queryFn: () => getCallDetail(id), refetchInterval: 20_000 });
  const insp = useQuery({ queryKey: ['inspection', id], queryFn: () => getInspection(id), enabled: !!call && call.state !== 'Planned', refetchInterval: 30_000, retry: 0 });
  const [msg, setMsg] = useState<Notice>(null);
  const [sheet, setSheet] = useState<'decline' | 'checkin' | 'checkout' | 'spare' | 'rework' | null>(null);
  const [note, setNote] = useState('');
  const [item, setItem] = useState('');
  const [qty, setQty] = useState('1');
  const [otp, setOtp] = useState('');
  const [line, setLine] = useState<InspectionLine | null>(null);
  const admin = session?.kind === 'staff' && session.mode === 'admin';
  const mine = !!call && (call.technician?.toLowerCase() === (home.data?.me ?? '').toLowerCase() || (admin && home.data?.edit));
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['home'] }); void qc.invalidateQueries({ queryKey: ['call', id] }); void qc.invalidateQueries({ queryKey: ['inspection', id] }); };

  const run = useMutation({
    mutationFn: (b: { action: string; [k: string]: unknown }) => act(id, { version: call!.version, ...b }),
    onSuccess: (_d, b) => { success(); setMsg({ tone: 'ok', text: `${b.action} done.` }); setSheet(null); setNote(''); setOtp(''); refresh(); },
    onError: e => { failure(); setMsg({ tone: 'bad', text: errorText(e) }); setOtp(''); refresh(); },
  });
  const go = (action: string, extra: Record<string, unknown> = {}) => { if (!run.isPending) { setMsg(null); run.mutate({ action, ...extra }); } };

  /** Check in / check out record where the technician is. If location is not allowed, a written reason is accepted instead (the server requires one or the other). */
  const withPosition = async (action: string) => {
    setMsg(null);
    try {
      const p = await Location.requestForegroundPermissionsAsync();
      if (p.granted) {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        return go(action, { latitude: pos.coords.latitude, longitude: pos.coords.longitude, notes: note.trim() || null });
      }
    } catch { /* fall through to the reason */ }
    if (note.trim().length < 3) { setMsg({ tone: 'bad', text: 'Location is not available. Enter a short reason below and try again.' }); return; }
    go(action, { notes: note.trim() });
  };

  const lines = insp.data?.lines ?? [];
  const noPhoto = lines.filter(l => l.beforePhotos === 0 || l.afterPhotos === 0).length;
  const notDone = lines.filter(l => !l.result || l.result === 'Pending' || !l.workPerformed).length;
  const st = call?.state;
  const awaitingReply = st === 'Assigned' && !call?.techResponse && !call?.travelStatus;

  return (
    <Screen title={call?.number ?? 'Call'} subtitle={call?.customer} back refreshing={home.isRefetching} onRefresh={() => { void home.refetch(); void detail.refetch(); }}>
      {home.isLoading ? <SkeletonCards n={2} /> : !call ? <ErrorState message={home.isError ? errorText(home.error) : 'This call is not available to you.'} onRetry={() => void home.refetch()} /> : (
        <>
          {msg ? <Banner tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Banner> : null}
          <Card>
            <Row style={{ justifyContent: 'space-between' }}><Chip tone={st === 'Closed' ? 'ok' : st === 'In progress' ? 'busy' : 'gold'}>{st}</Chip>{call.travelStatus ? <Chip tone="busy">{call.travelStatus === 'OnTheWay' ? 'On the way' : 'Arrived'}</Chip> : null}</Row>
            <Facts items={[['Customer', call.customer], ['Site', call.site], ['Visit date', day(call.visitDate)], ['Type', call.kind], ['Reason', call.reason], ['Technician', call.technician], ['Checked in', call.checkIn ? stamp(call.checkIn) : null], ['Checked out', call.checkOut ? stamp(call.checkOut) : null]]} />
            {st === 'Closed' ? <Button title="Service report (PDF)" kind="ghost" small full={false} onPress={() => openPdf(`/service/${id}/report.pdf`, `${call.number}.pdf`).catch(e => setMsg({ tone: 'bad', text: errorText(e) }))} /> : null}
          </Card>

          {/* actions: only the ones the call's current stage allows; each explains itself when it cannot be used */}
          {mine && st !== 'Closed' ? (
            <Card>
              <H2>Next step</H2>
              {st === 'Planned' ? <P muted small>This call has not been assigned yet.</P> : null}
              {awaitingReply ? (<><Button title="Accept this call" kind="gold" loading={run.isPending} onPress={() => go('Accept')} /><Button title="Decline" kind="ghost" onPress={() => setSheet('decline')} /></>) : null}
              {st === 'Assigned' && !call.travelStatus ? <Button title="Start travel" onPress={() => go('Start travel')} loading={run.isPending} /> : null}
              {st === 'Assigned' && call.travelStatus === 'OnTheWay' ? <Button title="I have arrived" onPress={() => go('Arrived')} loading={run.isPending} /> : null}
              {st === 'Assigned' ? <Button title="Check in at site" kind={call.travelStatus === 'Arrived' ? 'gold' : 'ghost'} onPress={() => setSheet('checkin')} /> : null}
              {st === 'In progress' ? (
                <>
                  <Button title="Add spare used" kind="ghost" onPress={() => setSheet('spare')} />
                  <Button title="Check out" kind="gold" onPress={() => setSheet('checkout')} disabled={notDone > 0 || noPhoto > 0}
                    why={notDone > 0 ? `${notDone} machine${notDone > 1 ? 's need' : ' needs'} an inspection record first.` : noPhoto > 0 ? `${noPhoto} machine${noPhoto > 1 ? 's need' : ' needs'} before and after photos.` : undefined} />
                </>
              ) : null}
              {st === 'Work completed' ? <Button title="Ask customer for confirmation code" kind="gold" loading={run.isPending} onPress={() => go('Request OTP')} /> : null}
              {st === 'Awaiting OTP' ? (
                <View style={{ gap: 10 }}>
                  <P muted small>Ask the customer for the six-digit code sent to their WhatsApp.</P>
                  <OtpBoxes value={otp} onChange={setOtp} onComplete={v => go('Verify', { otp: v })} invalid={run.isError} disabled={run.isPending} autoFocus={false} />
                  <Button title="Verify and close" kind="gold" loading={run.isPending} disabled={otp.length !== 6} onPress={() => go('Verify', { otp })} />
                  <Button title="Send a new code" kind="ghost" onPress={() => go('Request OTP')} />
                  <Button title="Customer wants rework" kind="ghost" onPress={() => setSheet('rework')} />
                </View>
              ) : null}
            </Card>
          ) : st !== 'Closed' ? <Banner tone="info">{admin ? 'You can follow this call here. Assign it from the Tickets tab.' : 'This call is assigned to someone else.'}</Banner> : null}

          {lines.length ? (
            <Card>
              <H2>Equipment</H2>
              {lines.map(l => (
                <View key={l.assetId} style={{ gap: 4, paddingVertical: 6 }}>
                  <Text style={{ fontFamily: font.bodyBold, color: c.ink, fontSize: 16 }}>{l.item} · {l.serial}</Text>
                  <Row><Chip tone={l.result === 'Serviced' ? 'ok' : l.result === 'Follow-up' ? 'wait' : 'neutral'}>{l.result ?? 'Not inspected'}</Chip><Chip tone={l.beforePhotos ? 'ok' : 'neutral'}>{`Before ${l.beforePhotos}`}</Chip><Chip tone={l.afterPhotos ? 'ok' : 'neutral'}>{`After ${l.afterPhotos}`}</Chip></Row>
                  {l.workPerformed ? <P muted small>{l.workPerformed}</P> : null}
                  {mine && insp.data?.canEdit ? <Button title={l.workPerformed ? 'Edit inspection and photos' : 'Record inspection and photos'} kind="ghost" small full={false} onPress={() => setLine(l)} /> : null}
                </View>
              ))}
              {mine && st === 'Assigned' ? <P muted small>You can record inspections after you check in.</P> : null}
            </Card>
          ) : (detail.data?.lines ?? []).length ? (
            <Card><H2>Equipment</H2>{detail.data!.lines.map(l => <View key={l.id}><Text style={{ fontFamily: font.bodyBold, color: c.ink }}>{l.item} · {l.serial}</Text><P muted small>{l.address}</P></View>)}</Card>
          ) : null}

          {(detail.data?.history ?? []).length ? (
            <Card>
              <H2>History</H2>
              {detail.data!.history.slice(0, 12).map((h, i) => <Text key={i} style={{ fontFamily: font.body, fontSize: 13, color: c.muted }}>{stamp(h.recorded)} · {h.eventName} · {h.actor}</Text>)}
            </Card>
          ) : null}
          {call.technician && admin ? <Button title="Call technician" kind="ghost" onPress={() => void Linking.openURL('tel:')} /> : null}
        </>
      )}

      <Sheet visible={sheet === 'decline'} title="Decline this call" onClose={() => setSheet(null)}>
        <P muted small>The call goes back to the service desk. Tell them why.</P>
        <Field label="Reason (required)" value={note} onChangeText={setNote} multiline maxLength={300} />
        <Button title="Decline call" kind="danger" loading={run.isPending} disabled={note.trim().length < 3} why={note.trim().length < 3 ? 'Give a short reason.' : undefined} onPress={() => go('Reject', { notes: note.trim() })} />
      </Sheet>
      <Sheet visible={sheet === 'checkin'} title="Check in at the site" onClose={() => setSheet(null)}>
        <P muted small>Your location is recorded with the check-in. If you cannot share it, write why.</P>
        <Field label="Note (needed only if location is off)" value={note} onChangeText={setNote} multiline maxLength={500} />
        <Button title="Check in now" kind="gold" loading={run.isPending} onPress={() => void withPosition('Check in')} />
      </Sheet>
      <Sheet visible={sheet === 'checkout'} title="Check out" onClose={() => setSheet(null)}>
        <P muted small>All machines are inspected and photographed. Checking out marks the work completed and asks the customer to confirm.</P>
        <Field label="Note (needed only if location is off)" value={note} onChangeText={setNote} multiline maxLength={500} />
        <Button title="Check out" kind="gold" loading={run.isPending} onPress={() => void withPosition('Check out')} />
      </Sheet>
      <Sheet visible={sheet === 'spare'} title="Spare used" onClose={() => setSheet(null)}>
        <Field label="Part name" value={item} onChangeText={setItem} maxLength={100} />
        <Field label="Quantity" value={qty} onChangeText={t => setQty(t.replace(/\D/g, ''))} keyboardType="number-pad" />
        <Button title="Record" kind="gold" loading={run.isPending} disabled={!item.trim() || !Number(qty)} onPress={() => go('Issue', { item: item.trim(), quantity: Number(qty) })} />
      </Sheet>
      <Sheet visible={sheet === 'rework'} title="Rework requested" onClose={() => setSheet(null)}>
        <Field label="What needs to be redone (required)" value={note} onChangeText={setNote} multiline maxLength={500} />
        <Button title="Reopen the call" kind="danger" loading={run.isPending} disabled={note.trim().length < 3} onPress={() => go('Rework', { notes: note.trim() })} />
      </Sheet>
      {line ? <LineSheet id={id} line={line} onClose={() => setLine(null)} onDone={m => { setLine(null); setMsg(m); refresh(); }} /> : null}
    </Screen>
  );
}
