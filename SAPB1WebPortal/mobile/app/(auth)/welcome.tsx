import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Text, View, ScrollView } from 'react-native';
import Animated, { FadeIn, FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../src/auth/AuthProvider';
import { Banner, Button } from '../../src/components/ui';
import { font, useTheme } from '../../src/theme';
import { apiIsSecure } from '../../src/config';

const logo = require('../../assets/logo.png');

export default function Welcome() {
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const { notice } = useAuth();
  const {c} = useTheme();
  return (
    <LinearGradient colors={[c.navy, '#10294A', c.navy2]} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{flexGrow:1,paddingTop:inset.top+12}}>
      {[166,220,278].map(size=><Animated.View key={size} pointerEvents="none" entering={reduce?undefined:FadeIn.delay(size).duration(750)} style={{position:"absolute",top:inset.top+84-size/2,left:"50%",marginLeft:-size/2,width:size,height:size,borderRadius:size,borderWidth:1,borderColor:"#F1D49A23"}}/>)}
      <Animated.View entering={reduce ? undefined : FadeIn.duration(600)} style={{ alignItems: 'center', marginTop: 24, paddingHorizontal:24, paddingBottom:28, gap: 14 }}>
        <Image source={logo} accessibilityLabel="AITS logo" style={{ width: 96, height: 96, borderRadius: 48, borderWidth: 2, borderColor: c.gold }} />
        <Text accessibilityRole="header" style={{ color: '#fff', fontFamily: font.heading, fontSize: 34, textAlign: 'center' }}>AITS Service</Text>
        <Text style={{ color: '#C9D4E5', fontFamily: font.body, fontSize: 16, textAlign: 'center', lineHeight: 23 }}>Track your service requests, visits and contracts, or manage your day in the field.</Text>
      </Animated.View>
      <View style={{ flex: 1 }} />
      <Animated.View entering={reduce ? undefined : FadeInDown.delay(160).springify().damping(19)} style={{backgroundColor:c.card,width:"100%",maxWidth:620,alignSelf:"center",padding:22,paddingBottom:inset.bottom+22,borderTopLeftRadius:32,borderTopRightRadius:32,gap:12 }}>
        <Text style={{color:c.ink,fontFamily:font.heading,fontSize:25}}>Choose your sign-in</Text>
        {notice ? <Banner tone="wait">{notice}</Banner> : null}
        {!apiIsSecure() ? <Banner tone="wait">Development build: this app is talking to the server without encryption.</Banner> : null}
        <Button title="I am a customer" kind="gold" onPress={() => router.push('/customer-login')} />
        <Button title="Technician sign-in" onPress={() => router.push({ pathname: '/staff-login', params: { as: 'technician' } })} />
        <Button title="Company staff / administrator" kind="ghost" onPress={() => router.push({ pathname: '/staff-login', params: { as: 'staff' } })} />
        <Text style={{ color: c.muted, fontFamily: font.body, fontSize: 12, textAlign: 'center', marginTop: 8 }}>Your session is kept only in this phone's secure storage.</Text>
      </Animated.View>
    </ScrollView></LinearGradient>
  );
}
