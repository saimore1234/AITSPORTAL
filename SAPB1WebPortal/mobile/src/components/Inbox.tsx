import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import * as customer from '../api/customer';
import * as staff from '../api/staff';
import { errorText } from '../api/client';
import { ago } from '../lib/format';
import { font, useTheme } from '../theme';
import { Button, Card, Empty, ErrorState, SkeletonCards } from './ui';
import { Screen } from './Screen';

export const useUnread = (kind: 'staff' | 'customer') =>
  useQuery({ queryKey: ['inbox', kind], queryFn: kind === 'staff' ? staff.getInbox : customer.getInbox, refetchInterval: 30_000, staleTime: 10_000 }).data?.unread ?? 0;

/** The in-app inbox: the same events that are pushed, read or unread, each opening the ticket it is about. */
export function InboxScreen({ kind }: { kind: 'staff' | 'customer' }) {
  const { c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['inbox', kind], queryFn: kind === 'staff' ? staff.getInbox : customer.getInbox, refetchInterval: 30_000 });
  const read = useMutation({
    mutationFn: (ids: number[]) => (kind === 'staff' ? staff.markRead(ids) : customer.markRead(ids)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inbox', kind] }),
  });
  const items = q.data?.items ?? [];
  const unread = items.filter(i => !i.isRead).map(i => i.id);
  return (
    <Screen title="Notifications" subtitle={q.data ? (q.data.unread ? `${q.data.unread} unread` : 'All caught up') : undefined} refreshing={q.isRefetching} onRefresh={() => void q.refetch()}
      right={unread.length ? <Button title="Mark all read" kind="ghost" small full={false} onPress={() => read.mutate(unread)} /> : undefined}>
      {q.isLoading ? <SkeletonCards /> : q.isError && !q.data ? <ErrorState message={errorText(q.error)} onRetry={() => void q.refetch()} />
        : items.length === 0 ? <Empty title="Nothing yet" text="Updates about your service requests will appear here." />
        : items.map((n, i) => (
          <Card key={n.id} index={i} accessibilityLabel={`${n.title}, ${n.number}, ${ago(n.at)}${n.isRead ? '' : ', unread'}`}
            onPress={() => { if (!n.isRead) read.mutate([n.id]); router.push((kind === 'customer' ? `/ticket/${n.visitId}` : `/job/${n.visitId}`) as never); }}
            style={!n.isRead ? { borderLeftWidth: 4, borderLeftColor: c.gold } : undefined}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ flex: 1, fontFamily: n.isRead ? font.bodyMedium : font.bodyBold, fontSize: 16, color: c.ink }}>{n.title}</Text>
              <Text style={{ fontFamily: font.body, fontSize: 12, color: c.muted }}>{ago(n.at)}</Text>
            </View>
            <Text style={{ fontFamily: font.body, fontSize: 14, color: c.muted }}>{n.number}{n.customer ? ` · ${n.customer}` : ''}</Text>
          </Card>
        ))}
    </Screen>
  );
}
