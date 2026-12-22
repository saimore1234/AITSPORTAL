import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useAuth } from '../../src/auth/AuthProvider';
import { ApiError, errorText } from '../../src/api/client';
import { requestCode, verifyCode } from '../../src/api/customer';
import { OtpBoxes } from '../../src/components/Otp';
import { Screen } from '../../src/components/Screen';
import { Banner, Button, Card, Field, P } from '../../src/components/ui';
import { DEFAULT_COMPANY } from '../../src/config';
import { cleanPhone, isValidPhone, maskPhone } from '../../src/lib/format';
import { failure, success } from '../../src/lib/haptics';
import { font, useTheme } from '../../src/theme';

type Step = 'number' | 'code';
const RESEND = 60;

export default function CustomerLogin() {
  const { signInCustomer } = useAuth();
  const { c } = useTheme();
  const [step, setStep] = useState<Step>('number');
  const [company, setCompany] = useState(DEFAULT_COMPANY);
  const [phone, setPhone] = useState('+91 ');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [bad, setBad] = useState(0);
  const [left, setLeft] = useState(0);
  const mobile = cleanPhone(phone);

  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft(n => n - 1), 1000); return () => clearTimeout(t); }, [left]);

  const send = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try { await requestCode(company.trim(), mobile); setStep('code'); setCode(''); setLeft(RESEND); }
    catch (e) { failure(); setError(errorText(e)); if (e instanceof ApiError && e.status === 429) setLeft(RESEND); }
    finally { setBusy(false); }
  };
  const verify = async (value = code) => {
    if (busy || value.length !== 6) return;
    setBusy(true); setError('');
    try { const r = await verifyCode(company.trim(), mobile, value); success(); await signInCustomer(company.trim(), r.token, mobile); }
    catch (e) { failure(); setBad(n => n + 1); setCode(''); setError(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <Screen title="Customer sign-in" subtitle="A code is sent to your WhatsApp" back>
      {step === 'number' ? (
        <>
          <Field label="Company code" value={company} onChangeText={setCompany} autoCapitalize="characters" autoCorrect={false} hint="Given to you by AITS." />
          <Field label="WhatsApp number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" placeholder="+91 98765 43210"
            error={phone && !isValidPhone(mobile) ? 'Enter the number with country code, for example +91…' : undefined} hint="The number registered with AITS." />
          {error ? <Banner tone="bad">{error}</Banner> : null}
          <Button title="Send me a code" kind="gold" onPress={send} loading={busy} disabled={!company.trim() || !isValidPhone(mobile) || left > 0} why={left > 0 ? `You can ask again in ${left}s.` : undefined} />
          <P muted small>If the number is registered you will receive a six-digit code. We never show whether a number exists.</P>
        </>
      ) : (
        <>
          <Card>
            <Text style={{ fontFamily: font.bodyBold, fontSize: 16, color: c.ink }}>Enter the six-digit code</Text>
            <P muted small>Sent on WhatsApp to {maskPhone(mobile)}. It is valid for 10 minutes. Never share it with anyone.</P>
          </Card>
          <View style={{ marginVertical: 8 }}><OtpBoxes value={code} onChange={setCode} onComplete={verify} invalid={bad > 0 && !!error} disabled={busy} /></View>
          {error ? <Banner tone="bad">{error}</Banner> : null}
          <Button title="Verify and continue" kind="gold" onPress={() => verify()} loading={busy} disabled={code.length !== 6} />
          <Button title={left > 0 ? `Send a new code in ${left}s` : 'Send a new code'} kind="ghost" onPress={send} disabled={left > 0 || busy} />
          <Button title="Use a different number" kind="ghost" onPress={() => { setStep('number'); setError(''); setCode(''); }} />
        </>
      )}
    </Screen>
  );
}
