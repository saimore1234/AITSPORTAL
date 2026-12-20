import { Tabs } from 'expo-router';
import { TabBar } from '../../src/components/TabBar';
import { useUnread } from '../../src/components/Inbox';

export default function CustomerTabs() {
  const unread = useUnread('customer');
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={p => <TabBar {...p} badges={{ alerts: unread }} />}>
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="requests" options={{ title: 'Requests' }} />
      <Tabs.Screen name="alerts" options={{ title: 'Alerts' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}
