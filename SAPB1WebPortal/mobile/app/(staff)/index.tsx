import {ServiceHero} from '../../src/components/ServiceHero';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { useAuth } from '../../src/auth/AuthProvider';
import { errorText } from '../../src/api/client';
import { getOverview, getTechnicians } from '../../src/api/staff';
import { Screen } from '../../src/components/Screen';
import { Banner, Card, Chip, Empty, ErrorState, H2, Row, SkeletonCards } from '../../src/components/ui';
import { useHome } from '../../src/hooks/useHome';
import { day, greeting } from '../../src/lib/format';
import { font, radius, useTheme } from '../../src/theme';
import type { Call } from '../../src/api/types';

const DAY = 86_400_000;
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
function group(c: Call): 'accept' | 'active' | 'today' | 'upcoming' | 'done' {
  if (c.state === 'Closed') return 'done';
  if (c.state === 'Work completed' || c.state === 'Awaiting OTP') return 'active';
  if (c.state === 'In progress' || c.travelStatus) return 'active';
  if (c.state === 'Assigned' && !c.techResponse) return 'accept';
  const t = new Date(c.visitDate).getTime();
  return t < today() + DAY ? 'today' : 'upcoming';
}
export function CallCard({ call, index }: { call: Call; index: number }) {
  const router = useRouter();
  const { c } = useTheme();
  return (
    <Card index={index} onPress={() => router.push(`/job/${call.id}`)} accessibilityLabel={`${call.number}, ${call.customer}, ${call.state}`}>
      <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontFamily: font.bodyBold, fontSize: 17, color: c.ink }}>{call.number}</Text><Chip tone={call.state === 'Closed' ? 'ok' : call.state === 'In progress' ? 'busy' : 'gold'}>{call.travelStatus === 'OnTheWay' && call.state === 'Assigned' ? 'On the way' : call.state}</Chip></Row>
      <Text style={{ fontFamily: font.bodyMedium, color: c.ink }}>{call.customer}</Text>
      <Text style={{ fontFamily: font.body, color: c.muted, fontSize: 13 }}>{call.site} · {day(call.visitDate)}{call.reason ? ` · ${call.reason}` : ''}</Text>
    </Card>
  );
}

function Technician() {
  const home = useHome();
  const calls = home.data?.calls ?? [];
  const sections: [string, Call['state'] | string, Call[]][] = ([
    ['Waiting for your reply', 'accept'], ['In progress', 'active'], ['Today', 'today'], ['Upcoming', 'upcoming'], ['Completed', 'done'],
  ] as const).map(([t, k]) => [t, k, calls.filter(c => group(c) === k)]);
  let n = 0;
  return (
    <Screen title={`${greeting(home.data?.me ?? '')}`} subtitle={home.data ? `${calls.filter(c => group(c) !== 'done').length} open call${calls.filter(c => group(c) !== 'done').length === 1 ? '' : 's'}` : undefined} refreshing={home.isRefetching} onRefresh={() => void home.refetch()}>
      {home.data ? <ServiceHero items={[['To accept',sections[0][2].length],['In progress',sections[1][2].length],['Today',sections[2][2].length]]}/> : null}
      {home.isLoading ? <SkeletonCards n={3} /> : home.isError && !home.data ? <ErrorState message={errorText(home.error)} onRetry={() => void home.refetch()} />
        : calls.length === 0 ? <Empty title="No calls assigned" text="When the service desk assigns you a call, it appears here." />
        : sections.filter(([, , l]) => l.length).map(([title, k, list]) => (<View key={k} style={{ gap: 12 }}><H2>{title} ({list.length})</H2>{list.slice(0, k === 'done' ? 5 : 50).map(c => <CallCard key={c.id} call={c} index={n++} />)}</View>))}
    </Screen>
  );
}

function Kpi({ label, value, tone }: { label: string; value: number | string; tone?: 'bad' | 'wait' }) {
  const { c } = useTheme();
  return <View style={{ width: '48%', flexGrow: 1, minWidth: 125, backgroundColor: tone === 'bad' ? c.badSoft : tone === 'wait' ? c.warnSoft : c.card, borderRadius: radius.lg, padding: 14, borderWidth: 1, borderColor: tone === 'bad' ? c.bad : c.line }}>
    <Text style={{ fontFamily: font.heading, fontSize: 30, color: tone === 'bad' ? c.bad : c.ink }}>{value}</Text><Text style={{ fontFamily: font.bodyMedium, fontSize: 13, color: c.muted }}>{label}</Text></View>;
}
function Tower() {
  const { c } = useTheme();
  const o = useQuery({ queryKey: ['overview'], queryFn: getOverview, refetchInterval: 30_000 });
  const techs = useQuery({ queryKey: ['technicians'], queryFn: getTechnicians, refetchInterval: 60_000 });
  const d = o.data;
  return (
    <Screen title="Control Tower" subtitle="Live service operations" refreshing={o.isRefetching} onRefresh={() => { void o.refetch(); void techs.refetch(); }}>
      {o.isLoading ? <SkeletonCards n={3} /> : o.isError && !d ? <ErrorState message={errorText(o.error)} onRetry={() => void o.refetch()} /> : d ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' }}>
            <Kpi label="Open tickets" value={d.openTickets} /><Kpi label="Unassigned" value={d.unassignedTickets} tone={d.unassignedTickets ? 'wait' : undefined} />
            <Kpi label="In progress" value={d.inProgress} /><Kpi label="Awaiting customer code" value={d.awaitingOtp} />
            <Kpi label="Overdue visits" value={d.overdueVisits} tone={d.overdueVisits ? 'bad' : undefined} /><Kpi label="SLA breached" value={d.slaBreached ?? 0} tone={d.slaBreached ? 'bad' : undefined} />
            <Kpi label="Reschedule requests" value={d.rescheduleRequests ?? 0} /><Kpi label="Contracts to approve" value={d.pendingApprovals} />
            <Kpi label="Active contracts" value={d.activeContracts} /><Kpi label="Renewals due" value={d.expiringContracts} />
          </View>
          <Card><H2>Customer satisfaction</H2><Text style={{ fontFamily: font.heading, fontSize: 28, color: c.gold }}>{d.satisfaction.average != null ? `${d.satisfaction.average.toFixed(1)} ★` : '—'}</Text><Text style={{ color: c.muted, fontFamily: font.body }}>{d.satisfaction.responses} response{d.satisfaction.responses === 1 ? '' : 's'}</Text></Card>
          {(d.escalations ?? []).length ? (<><H2>Needs attention</H2>{d.escalations!.map(e => <Banner key={e.number} tone="bad">{e.number} · {e.priority} · {e.hoursOver}h over target{e.region ? ` · ${e.region}` : ''}{e.escalateTo ? ` → ${e.escalateTo}` : ''}</Banner>)}</>) : null}
        </>
      ) : null}
      <H2>Technician workload</H2>
      {techs.isLoading ? <SkeletonCards n={2} /> : (techs.data ?? []).length === 0 ? <Card><Text style={{ color: c.muted, fontFamily: font.body }}>No technicians are set up.</Text></Card> : techs.data!.map((t, i) => (
        <Card key={t.username} index={i}><Row style={{ justifyContent: 'space-between' }}><Text style={{ fontFamily: font.bodyBold, color: c.ink, fontSize: 16 }}>{t.displayName}</Text><Chip tone={t.available ? 'ok' : 'neutral'}>{t.available ? 'Available' : 'Unavailable'}</Chip></Row>
          <Text style={{ color: c.muted, fontFamily: font.body }}>{t.openCalls} open call{t.openCalls === 1 ? '' : 's'} · up to {t.maxVisitsPerDay} a day</Text></Card>
      ))}
    </Screen>
  );
}

export default function StaffHome() {
  const { session } = useAuth();
  return session?.kind === 'staff' && session.mode === 'admin' ? <Tower /> : <Technician />;
}
