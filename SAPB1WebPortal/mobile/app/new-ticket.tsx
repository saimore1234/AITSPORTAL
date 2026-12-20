import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { createTicket, getMe, uploadPhotos } from '../src/api/customer';
import { errorText } from '../src/api/client';
import { Screen } from '../src/components/Screen';
import { DateChips, PhotoPicker } from '../src/components/Pickers';
import { SuccessView } from '../src/components/Success';
import { Banner, Button, Card, Chip, Field, H2, P, Row, SkeletonCards } from '../src/components/ui';
import { getItem, removeItem, setItem } from '../src/lib/storage';
import { toFormFile, type Picked } from '../src/lib/files';
import { day } from '../src/lib/format';
import { failure } from '../src/lib/haptics';
import { CATEGORIES, PRIORITIES } from '../src/lib/labels';
import { font, radius, useTheme } from '../src/theme';

export const DRAFT_KEY = 'aits_ticket_draft_v1';
const STEPS = ['Site', 'Equipment', 'Problem', 'Photos', 'Review'] as const;
type Draft = { site: string; equipment: number[]; category: string; priority: string; description: string; date: string | null };
const empty: Draft = { site: '', equipment: [], category: CATEGORIES[0], priority: 'Medium', description: '', date: null };

function Choice({ on, title, sub, onPress }: { on: boolean; title: string; sub?: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}
      style={{ minHeight: 56, borderRadius: radius.md, borderWidth: 2, padding: 12, justifyContent: 'center', borderColor: on ? c.gold : c.line, backgroundColor: on ? c.goldSoft : c.card }}>
      <Text style={{ fontFamily: font.bodyBold, color: c.ink, fontSize: 15 }}>{on ? '✓ ' : ''}{title}</Text>
      {sub ? <Text style={{ fontFamily: font.body, color: c.muted, fontSize: 13 }}>{sub}</Text> : null}
    </Pressable>
  );
}

export default function NewTicket() {
  const router = useRouter();
  const qc = useQueryClient();
  const { c } = useTheme();
  const me = useQuery({ queryKey: ['me'], queryFn: getMe });
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Draft>(empty);
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [made, setMade] = useState<{ id: number; number: string } | null>(null);
  const [photoFail, setPhotoFail] = useState(false);
  const flight = useRef(false);            // one submission at a time: a double tap can never make two tickets
  const loaded = useRef(false);

  // a half-filled request survives leaving the screen or the app being closed; it lives in secure storage and is removed on sign-out
  useEffect(() => { (async () => { try { const r = await getItem(DRAFT_KEY); if (r) setD({ ...empty, ...(JSON.parse(r) as Draft) }); } catch { /* ignore */ } loaded.current = true; })(); }, []);
  useEffect(() => { if (loaded.current && !made) void setItem(DRAFT_KEY, JSON.stringify(d)); }, [d, made]);

  const sites = me.data?.sites ?? [];
  const machines = (me.data?.equipment ?? []).filter(e => e.siteCode === d.site);
  useEffect(() => { if (me.data && !d.site && sites.length === 1) setD(x => ({ ...x, site: sites[0].code })); }, [me.data]);   // eslint-disable-line react-hooks/exhaustive-deps

  const why = [
    !d.site && 'Choose the site.', 
    d.equipment.length === 0 && 'Choose at least one machine.',
    d.description.trim().length < 5 && 'Describe the problem in a few words.',
  ].filter(Boolean) as string[];
  const canNext = step === 0 ? !!d.site : step === 1 ? d.equipment.length > 0 : step === 2 ? d.description.trim().length >= 5 : true;

  const send = async () => {
    if (flight.current) return;
    flight.current = true; setBusy(true); setError(''); setPhotoFail(false);
    try {
      let ticket = made;
      if (!ticket) {
        ticket = await createTicket({ siteCode: d.site, equipmentIds: d.equipment, category: d.category, priority: d.priority, description: d.description.trim(), preferredDate: d.date });
        setMade(ticket);
        await removeItem(DRAFT_KEY);
      }
      if (photos.length) {
        try { await uploadPhotos(ticket.id, photos.map(toFormFile)); setPhotos([]); }
        catch (e) { setPhotoFail(true); failure(); setError(`Your request ${ticket.number} was created, but the photos did not upload: ${errorText(e)}`); return; }
      }
      void qc.invalidateQueries({ queryKey: ['me'] });
      setStep(5);
    } catch (e) { failure(); setError(errorText(e)); }
    finally { flight.current = false; setBusy(false); }
  };

  if (step === 5 && made) return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <SuccessView title="Request sent" text={`Your request ${made.number} was created. You will be notified as it progresses.`}
        primary={{ title: 'Track this request', onPress: () => router.replace(`/ticket/${made.id}`) }} secondary={{ title: 'Back to home', onPress: () => router.replace('/(customer)') }} />
    </View>
  );

  return (
    <Screen title="New service request" subtitle={`Step ${step + 1} of ${STEPS.length} · ${STEPS[step]}`} back>
      <View style={{ flexDirection: 'row', gap: 6 }} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: STEPS.length, now: step + 1 }}>
        {STEPS.map((s, i) => <View key={s} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i <= step ? c.gold : c.line }} />)}
      </View>
      {me.isLoading ? <SkeletonCards /> : me.isError ? <Banner tone="bad">{errorText(me.error)}</Banner> : (
        <>
          {step === 0 && (<><H2>Where is the machine?</H2>{sites.map(s => <Choice key={s.code} on={d.site === s.code} title={s.site} sub={[s.code, s.city].filter(Boolean).join(' · ')} onPress={() => setD({ ...d, site: s.code, equipment: [] })} />)}
            {sites.length === 0 ? <Banner tone="wait">No site is registered for your account. Please contact the service desk.</Banner> : null}</>)}
          {step === 1 && (<><H2>Which machines are affected?</H2>
            {machines.length === 0 ? <Banner tone="wait">No equipment is registered at this site.</Banner> : machines.map(e => (
              <Choice key={e.id} on={d.equipment.includes(e.id)} title={e.item} sub={`${e.serial}${e.amcEnd ? ' · AMC to ' + day(e.amcEnd) : ''}`}
                onPress={() => setD({ ...d, equipment: d.equipment.includes(e.id) ? d.equipment.filter(x => x !== e.id) : [...d.equipment, e.id] })} />))}</>)}
          {step === 2 && (<>
            <H2>What is wrong?</H2>
            <Row>{CATEGORIES.map(k => <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: d.category === k }} onPress={() => setD({ ...d, category: k })}
              style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 2, borderColor: d.category === k ? c.gold : c.line, backgroundColor: d.category === k ? c.goldSoft : c.card }}><Text style={{ fontFamily: font.bodyMedium, color: c.ink }}>{k}</Text></Pressable>)}</Row>
            <Text style={{ fontFamily: font.bodyMedium, color: c.muted }}>Priority</Text>
            <Row>{PRIORITIES.map(k => <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: d.priority === k }} onPress={() => setD({ ...d, priority: k })}
              style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 2, borderColor: d.priority === k ? c.gold : c.line, backgroundColor: d.priority === k ? c.goldSoft : c.card }}><Text style={{ fontFamily: font.bodyMedium, color: c.ink }}>{k}</Text></Pressable>)}</Row>
            <Field label="Describe the problem" value={d.description} onChangeText={t => setD({ ...d, description: t })} multiline maxLength={1000} />
            <Text style={{ fontFamily: font.bodyMedium, color: c.muted }}>Preferred date (optional)</Text>
            <DateChips value={d.date} onChange={iso => setD({ ...d, date: d.date === iso ? null : iso })} />
          </>)}
          {step === 3 && (<><H2>Add photos</H2><P muted small>Pictures of the fault help the technician prepare. This step is optional.</P><PhotoPicker photos={photos} onChange={setPhotos} label="Fault photo" /></>)}
          {step === 4 && (
            <Card>
              <H2>Review your request</H2>
              <Row><Chip tone="gold">{d.priority}</Chip><Chip tone="neutral">{d.category}</Chip></Row>
              <P>{d.description}</P>
              <P muted small>Site {d.site} · {d.equipment.length} machine{d.equipment.length > 1 ? 's' : ''} · {photos.length} photo{photos.length === 1 ? '' : 's'}{d.date ? ` · preferred ${d.date}` : ''}</P>
              {why.length ? <Banner tone="bad">{why[0]}</Banner> : null}
            </Card>
          )}
          {error ? <Banner tone="bad">{error}</Banner> : null}
          <Row style={{ marginTop: 8 }}>
            {step > 0 && !made ? <View style={{ flex: 1 }}><Button title="Back" kind="ghost" onPress={() => setStep(step - 1)} disabled={busy} /></View> : null}
            <View style={{ flex: 2 }}>
              {step < 4 ? <Button title="Continue" kind="gold" onPress={() => setStep(step + 1)} disabled={!canNext} why={!canNext ? (step === 0 ? 'Choose the site.' : step === 1 ? 'Choose at least one machine.' : 'Describe the problem in a few words.') : undefined} />
                : <Button title={photoFail ? 'Retry photo upload' : 'Send request'} kind="gold" onPress={send} loading={busy} disabled={why.length > 0} />}
            </View>
          </Row>
        </>
      )}
    </Screen>
  );
}
