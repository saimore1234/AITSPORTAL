import { Tabs } from 'expo-router';
import { useAuth } from '../../src/auth/AuthProvider';
import { useUnread } from '../../src/components/Inbox';
import { TabBar } from '../../src/components/TabBar';

/** Technicians get Jobs, Alerts and Profile. Company staff get the control tower, tickets, requests and contracts as well. The server still decides what each person may do. */
export default function StaffTabs() {
  const { session } = useAuth();
  const admin = session?.kind === 'staff' && session.mode === 'admin';
  const unread = useUnread('staff');
  const only = admin ? undefined : null;
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={p => <TabBar {...p} badges={{ alerts: unread }} />}>
      <Tabs.Screen name="index" options={{ title: admin ? 'Tower' : 'Jobs' }} />
      <Tabs.Screen name="tickets" options={{ title: 'Tickets', href: only }} />
      <Tabs.Screen name="reschedule" options={{ title: 'Requests', href: only }} />
      <Tabs.Screen name="amc" options={{ title: 'Contracts', href: only }} />
      <Tabs.Screen name="alerts" options={{ title: 'Alerts' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}
