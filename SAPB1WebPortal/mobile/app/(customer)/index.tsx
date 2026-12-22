import {ServiceHero} from '../../src/components/ServiceHero';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { getMe } from '../../src/api/customer';
import { errorText } from '../../src/api/client';
import { useUnread } from '../../src/components/Inbox';
import { Screen } from '../../src/components/Screen';
import { Banner, Button, Card, Chip, Empty, ErrorState, H2, Row, SkeletonCards } from '../../src/components/ui';
import { openPdf } from '../../src/lib/files';
import { daysLeft, day, greeting } from '../../src/lib/format';
import { customerState, isActive, stateTone } from '../../src/lib/labels';
import { font, useTheme } from '../../src/theme';

export default function CustomerHome() {
  const { c } = useTheme();
  const router = useRouter();
  const unread = useUnread('customer');
  const q = useQuery({ queryKey: ['me'], queryFn: getMe, refetchInterval: 30_000 });
  const [err, setErr] = useState('');
  const me = q.data;
  const active = (me?.tickets ?? []).filter(t => isActive(t.state));
  const lastClosed = (me?.tickets ?? []).find(t => t.state === 'Closed');
  const warranty = (me?.equipment ?? []).filter(e => e.warrantyEnd && daysLeft(e.warrantyEnd) <= 60);
  const bell = (
    <Pressable accessibilityRole="button" accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'} onPress={() => router.push('/alerts')} hitSlop={10}
      style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: 20 }}>🔔</Text>
      {unread > 0 ? <View style={{ position: 'absolute', top: 2, right: 2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: c.bad, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 11, fontFamily: font.bodyBold }}>{unread > 9 ? '9+' : unread}</Text></View> : null}
    </Pressable>
  );
  return (
    <Screen title={greeting(me?.customer.split(' ')[0] ?? '')} subtitle="How can we help today?" right={bell} refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      {err ? <Banner tone="bad" onClose={() => setErr('')}>{err}</Banner> : null}
      <>{me ? <ServiceHero items={[['Active',active.length],['Visits',me.upcoming.length],['Equipment',me.equipment.length]]} book={()=>router.push('/new-ticket')}/> : <Button title="Raise a service request" kind="gold" onPress={() => router.push('/new-ticket')} />}</>
      {q.isLoading ? <SkeletonCards n={4} /> : q.isError && !me ? <ErrorState message={errorText(q.error)} onRetry={() => void q.refetch()} /> : me ? (
        <>
          {me.attention.map((a, i) => (
            <Card key={`${a.kind}${a.id}`} index={i} onPress={() => router.push(`/ticket/${a.id}`)} style={{ borderLeftWidth: 4, borderLeftColor: c.gold }}>
              <Text style={{ fontFamily: font.bodyBold, color: c.ink, fontSize: 15 }}>{a.label}</Text>
              <Text style={{ fontFamily: font.body, color: c.muted, fontSize: 13 }}>Tap to open</Text>
            </Card>
          ))}
          <H2>Active requests</H2>
          {active.length === 0 ? <Card><Empty title="Nothing in progress" text="Your open service requests will appear here." /></Card> : active.map((t, i) => (
            <Card key={t.id} index={i} onPress={() => router.push(`/ticket/${t.id}`)} accessibilityLabel={`${t.number} ${customerState(t.state)}`}>
              <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontFamily: font.bodyBold, fontSize: 17, color: c.ink }}>{t.number}</Text><Chip tone={stateTone(t.state)}>{customerState(t.state)}</Chip></Row>
              <Text style={{ fontFamily: font.body, color: c.muted }}>{t.category ?? 'Service visit'} · {day(t.visitDate)}</Text>
            </Card>
          ))}
          <H2>Upcoming visits</H2>
          {me.upcoming.length === 0 ? <Card><Text style={{ fontFamily: font.body, color: c.muted }}>No visits are scheduled.</Text></Card> : me.upcoming.slice(0, 4).map((u, i) => (
            <Card key={u.id} index={i} onPress={() => router.push(`/ticket/${u.id}`)}>
              <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontFamily: font.bodyBold, color: c.ink, fontSize: 16 }}>{day(u.visitDate)}</Text>{u.confirmedAt ? <Chip tone="ok">You confirmed</Chip> : <Chip tone="wait">Please confirm</Chip>}</Row>
              <Text style={{ fontFamily: font.body, color: c.muted }}>{u.number} · {u.siteCode}</Text>
            </Card>
          ))}
          <H2>Maintenance coverage</H2>
          {me.contracts.length === 0 ? <Card><Text style={{ fontFamily: font.body, color: c.muted }}>No maintenance contract on record.</Text></Card> : me.contracts.map((k, i) => (
            <Card key={k.id} index={i}>
              <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontFamily: font.bodyBold, fontSize: 16, color: c.ink }}>{k.amcNumber}</Text><Chip tone={k.status === 'Active' ? 'ok' : 'neutral'}>{k.status}</Chip></Row>
              <Text style={{ fontFamily: font.body, color: c.muted }}>{k.contractType} · {k.frequency} · until {day(k.endDate)} · {k.equipmentCount} machines</Text>
              {k.status === 'Active' && daysLeft(k.endDate) <= 45 ? <Chip tone="wait">{`Renewal due in ${Math.max(daysLeft(k.endDate), 0)} days`}</Chip> : null}
              <Button title="Download agreement (PDF)" kind="ghost" small full={false} onPress={() => openPdf(`/customer-portal/contracts/${k.id}/agreement.pdf`, `${k.amcNumber}.pdf`).catch(e => setErr(errorText(e)))} />
            </Card>
          ))}
          <H2>Your equipment</H2>
          {warranty.length ? <Banner tone="wait">{warranty.length === 1 ? '1 machine has its warranty ending soon or already ended.' : `${warranty.length} machines have warranty ending soon or already ended.`}</Banner> : null}
          {me.equipment.length === 0 ? <Card><Text style={{ fontFamily: font.body, color: c.muted }}>No equipment is registered yet.</Text></Card> : me.equipment.slice(0, 8).map((e, i) => (
            <Card key={e.id} index={i}>
              <Text style={{ fontFamily: font.bodyBold, fontSize: 16, color: c.ink }}>{e.item}</Text>
              <Text style={{ fontFamily: font.body, color: c.muted }}>{e.serial} · {e.siteCode}</Text>
              <Row>{e.warrantyEnd ? <Chip tone={daysLeft(e.warrantyEnd) < 0 ? 'bad' : daysLeft(e.warrantyEnd) <= 60 ? 'wait' : 'ok'}>{daysLeft(e.warrantyEnd) < 0 ? 'Warranty ended' : `Warranty to ${day(e.warrantyEnd)}`}</Chip> : null}{e.amcEnd ? <Chip tone="busy">{`AMC to ${day(e.amcEnd)}`}</Chip> : null}</Row>
            </Card>
          ))}
          {lastClosed ? (<><H2>Latest service report</H2><Card><Text style={{ fontFamily: font.bodyBold, color: c.ink }}>{lastClosed.number}</Text><Button title="Download report (PDF)" kind="ghost" small full={false} onPress={() => openPdf(`/customer-portal/tickets/${lastClosed.id}/report.pdf`, `${lastClosed.number}.pdf`).catch(e => setErr(errorText(e)))} /></Card></>) : null}
        </>
      ) : null}
    </Screen>
  );
}
