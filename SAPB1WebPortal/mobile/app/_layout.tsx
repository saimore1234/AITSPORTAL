import { Inter_400Regular, Inter_500Medium, Inter_700Bold } from '@expo-google-fonts/inter';
import { PlayfairDisplay_700Bold } from '@expo-google-fonts/playfair-display';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/auth/AuthProvider';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { useQueryLifecycle } from '../src/hooks/useLive';
import { palette } from '../src/theme';
import { homeFor } from '../src/lib/routes';

void SplashScreen.preventAutoHideAsync().catch(() => {});

/** Sends the person to the right place: the welcome screen when signed out, their own area when signed in. */
function Gate() {
  const { session, ready } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    const area = segments[0] as string | undefined;
    const inAuth = area === '(auth)';
    if (!session && !inAuth) router.replace('/welcome');
    else if (session && (inAuth || !area)) router.replace(homeFor(session) as never);
    else if (session?.kind === 'customer' && area === '(staff)') router.replace(homeFor(session) as never);
    else if (session?.kind === 'staff' && (area === '(customer)' || area === 'ticket' || area === 'new-ticket')) router.replace(homeFor(session) as never);
  }, [session, ready, segments, router]);
  // a tapped notification opens the ticket it is about
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationResponseReceivedListener(r => {
      const id = Number((r.notification.request.content.data as { visitId?: number } | undefined)?.visitId);
      if (!id || !session) return;
      router.push((session.kind === 'customer' ? `/ticket/${id}` : `/job/${id}`) as never);
    });
    return () => sub.remove();
  }, [session, router]);
  return null;
}

function Shell() {
  useQueryLifecycle();
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.light.bg }, animation: 'slide_from_right' }} />
      <Gate />
    </>
  );
}

export default function Root() {
  const [fonts] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_700Bold, PlayfairDisplay_700Bold });
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, gcTime: 5 * 60_000, refetchOnReconnect: true, retry: 1 } } }));
  useEffect(() => { if (fonts) void SplashScreen.hideAsync().catch(() => {}); }, [fonts]);
  if (!fonts) return <View style={{ flex: 1, backgroundColor: '#0B1F3A' }} />;
  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={client}>
          <AuthProvider><Shell /></AuthProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
