import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { font, radius, useTheme } from '../theme';
import { isoDate } from '../lib/format';
import { Button, Row } from './ui';
import type { Picked } from '../lib/files';

/** A row of the next days to pick from (no date-picker dependency, big touch targets). `skip` days are shown but cannot be chosen. */
export function DateChips({ value, onChange, days = 21, from = 1 }: { value: string | null; onChange: (iso: string) => void; days?: number; from?: number }) {
  const { c } = useTheme();
  const list = Array.from({ length: days }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + from + i); return d; });
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
      {list.map(d => {
        const iso = isoDate(d), on = iso === value;
        return (
          <Pressable key={iso} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={d.toDateString()} onPress={() => onChange(iso)}
            style={{ width: 64, minHeight: 72, borderRadius: radius.md, borderWidth: 2, alignItems: 'center', justifyContent: 'center', borderColor: on ? c.gold : c.line, backgroundColor: on ? c.goldSoft : c.card }}>
            <Text style={{ fontFamily: font.body, fontSize: 12, color: c.muted }}>{d.toLocaleDateString(undefined, { weekday: 'short' })}</Text>
            <Text style={{ fontFamily: font.bodyBold, fontSize: 20, color: c.ink }}>{d.getDate()}</Text>
            <Text style={{ fontFamily: font.body, fontSize: 12, color: c.muted }}>{d.toLocaleDateString(undefined, { month: 'short' })}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const asPicked = (a: ImagePicker.ImagePickerAsset, i: number): Picked => ({ uri: a.uri, name: a.fileName ?? `photo-${Date.now()}-${i}.jpg`, type: a.mimeType ?? 'image/jpeg' });

/** Camera and gallery buttons plus thumbnails you can remove. Asks for permission only when used, and explains if it was refused. */
export function PhotoPicker({ photos, onChange, max = 10, label = 'Add photos' }: { photos: Picked[]; onChange: (p: Picked[]) => void; max?: number; label?: string }) {
  const { c } = useTheme();
  const [note, setNote] = useState('');
  const deny = (what: string) => { setNote(`Allow ${what} access in Settings to add photos.`); Alert.alert('Permission needed', `Allow ${what} access in your phone's settings to add photos.`, [{ text: 'Not now' }, { text: 'Open settings', onPress: () => void Linking.openSettings() }]); };
  const add = (list: ImagePicker.ImagePickerAsset[]) => onChange([...photos, ...list.map(asPicked)].slice(0, max));
  const camera = async () => {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) return deny('camera');
    const r = await ImagePicker.launchCameraAsync({ quality: 0.7, mediaTypes: ['images'] });
    if (!r.canceled) add(r.assets);
  };
  const gallery = async () => {
    const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!p.granted && p.accessPrivileges !== 'limited') return deny('photo library');
    const r = await ImagePicker.launchImageLibraryAsync({ quality: 0.7, mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: Math.max(max - photos.length, 1) });
    if (!r.canceled) add(r.assets);
  };
  const full = photos.length >= max;
  return (
    <View style={{ gap: 10 }}>
      <Row><View style={{ flex: 1 }}><Button title={`Camera`} kind="ghost" onPress={camera} disabled={full} why={full ? `Up to ${max} photos.` : undefined} /></View><View style={{ flex: 1 }}><Button title="Gallery" kind="ghost" onPress={gallery} disabled={full} /></View></Row>
      {note ? <Text style={{ color: c.warn, fontFamily: font.body, fontSize: 13 }}>{note}</Text> : null}
      {photos.length ? (
        <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
          {photos.map((p, i) => (
            <View key={p.uri + i}>
              <Image source={{ uri: p.uri }} accessibilityLabel={`${label} ${i + 1}`} style={{ width: 84, height: 84, borderRadius: radius.md }} contentFit="cover" />
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} onPress={() => onChange(photos.filter((_, j) => j !== i))} hitSlop={8}
                style={{ position: 'absolute', top: -6, right: -6, width: 26, height: 26, borderRadius: 13, backgroundColor: c.bad, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontFamily: font.bodyBold }}>×</Text></Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}
