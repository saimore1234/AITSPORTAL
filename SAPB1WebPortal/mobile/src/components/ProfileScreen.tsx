import Constants from 'expo-constants';
import { useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { API_URL, apiIsSecure } from '../config';
import { Screen } from './Screen';
import { Banner, Button, Card, Chip, Facts, H2, P } from './ui';

export function ProfileScreen({ name, lines }: { name: string; lines: [string, string | null | undefined][] }) {
  const { session, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <Screen title="Profile" subtitle={name}>
      <Card><H2>Account</H2><Facts items={[...lines, ['Signed in as', session?.kind === 'staff' ? session.username : 'Customer']]} /></Card>
      <Card>
        <H2>This phone</H2>
        <Facts items={[['App version', Constants.expoConfig?.version ?? '1.0.0'], ['Server', API_URL.replace(/^https?:\/\//, '').replace(/\/api$/, '')]]} />
        {apiIsSecure() ? <Chip tone="ok">Encrypted connection</Chip> : <Chip tone="wait">Development connection (not encrypted)</Chip>}
        <P muted small>Your sign-in is kept in this phone's secure storage and removed when you sign out.</P>
      </Card>
      <Button title="Sign out" kind="danger" loading={busy} onPress={async () => { setBusy(true); await signOut(); }} />
      {busy ? <Banner tone="info">Signing out…</Banner> : null}
    </Screen>
  );
}
