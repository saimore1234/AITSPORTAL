import type { ElementRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useAuth } from '../../src/auth/AuthProvider';
import { errorText } from '../../src/api/client';
import { getCompanies } from '../../src/api/staff';
import { Screen } from '../../src/components/Screen';
import { Banner, Button, Card, Field, P, Skeleton } from '../../src/components/ui';
import { DEFAULT_COMPANY } from '../../src/config';
import { failure } from '../../src/lib/haptics';
import { font, radius, useTheme } from '../../src/theme';

export default function StaffLogin() {
  const { as } = useLocalSearchParams<{ as?: string }>();
  const technician = as === 'technician';
  const { signInStaff } = useAuth();
  const { c } = useTheme();
  const companies = useQuery({ queryKey: ['companies'], queryFn: getCompanies, retry: 2 });
  const [company, setCompany] = useState(DEFAULT_COMPANY);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pw = useRef<ElementRef<typeof TextInput>>(null);
  const chosen = company || companies.data?.[0]?.code || '';
  const ready = !!chosen && username.trim().length > 0 && password.length > 0;

  const submit = async () => {
    if (busy || !ready) return;
    setBusy(true); setError('');
    try { await signInStaff(chosen, username, password, technician ? 'technician' : 'staff'); }
    catch (e) { failure(); setError(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <Screen title={technician ? 'Technician sign-in' : 'Staff sign-in'} subtitle="Use your AITS Portal account" back>
      <Card>
        <P muted small>{technician ? 'You will see only the calls assigned to you.' : 'What you see depends on your role in the portal.'}</P>
      </Card>
      {companies.isLoading ? <Skeleton height={48} /> : companies.isError ? <Banner tone="bad">Could not load the company list. {errorText(companies.error)}</Banner> : (
        <View style={{ gap: 6 }}>
          <Text style={{ fontFamily: font.bodyMedium, fontSize: 14, color: c.muted }}>Company</Text>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {(companies.data ?? []).map(co => {
              const on = co.code === chosen;
              return <Pressable key={co.code} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => setCompany(co.code)}
                style={{ minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderRadius: radius.md, borderWidth: 2, borderColor: on ? c.gold : c.line, backgroundColor: on ? c.goldSoft : c.card }}>
                <Text style={{ fontFamily: on ? font.bodyBold : font.bodyMedium, color: c.ink }}>{co.name}</Text></Pressable>;
            })}
          </View>
        </View>
      )}
      <Field label="Username" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} textContentType="username" autoComplete="username" returnKeyType="next" onSubmitEditing={() => pw.current?.focus()} />
      <Field ref={pw} label="Password" value={password} onChangeText={setPassword} secureTextEntry textContentType="password" autoComplete="password" returnKeyType="go" onSubmitEditing={submit} />
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Button title="Sign in" kind="gold" onPress={submit} loading={busy} disabled={!ready} why={!ready ? 'Enter your username and password.' : undefined} />
    </Screen>
  );
}
