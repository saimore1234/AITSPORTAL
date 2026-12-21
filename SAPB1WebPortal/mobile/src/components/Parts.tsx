import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { errorText } from '../api/client';
import { addPart, getParts, partAction, searchSpares } from '../api/staff';
import type { Part, SpareRow } from '../api/types';
import { failure, success } from '../lib/haptics';
import { font, radius, space, useTheme } from '../theme';
import { Sheet } from './Sheet';
import { Banner, Button, Card, Chip, Field, H2, P, Row } from './ui';

/** One key per form fill, kept until the server accepts it: a retry after a dropped connection can never record or issue the part twice. */
export const newKey = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;

/** The coverage the server decided: shown, never chosen on the phone. */
export const coverLabel = (p: { chargeable: boolean; coverage: string }) => (p.chargeable ? 'Chargeable' : `Covered · ${p.coverage}`);

/** Parts recorded on a visit, with issue / return / cancel while the visit is in progress. */
export function PartsCard({ id, machines, canEdit }: { id: number; machines: { id: number; label: string }[]; canEdit: boolean }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['parts', id], queryFn: () => getParts(id), retry: 0 });
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['parts', id] }); };
  const move = useMutation({
    mutationFn: (b: { part: Part; what: 'issue' | 'return' | 'cancel' }) =>
      partAction(id, b.part.id, b.what, newKey(), b.what === 'return' ? b.part.issuedQty - b.part.returnedQty : undefined),
    onSuccess: () => { success(); setMsg(null); refresh(); },
    onError: e => { failure(); setMsg({ tone: 'bad', text: errorText(e) }); refresh(); },
  });
  const parts = q.data?.parts ?? [];
  return (
    <Card>
      <H2>Spare parts</H2>
      {msg ? <Banner tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Banner> : null}
      {q.isError ? <P muted small>{errorText(q.error)}</P> : null}
      {!q.isLoading && parts.length === 0 && !q.isError ? <P muted small>No parts recorded on this visit.</P> : null}
      {parts.map(p => (
        <View key={p.id} style={{ gap: 4, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: c.line, opacity: p.state === 'Cancelled' ? 0.55 : 1 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontFamily: font.bodyBold, color: c.ink, flexShrink: 1 }}>{p.description}</Text>
            <Chip tone={p.source === 'Portal' ? 'ok' : 'busy'}>{p.source}</Chip>
          </Row>
          <P small muted>{p.itemCode}{p.warehouse ? ` · ${p.warehouse}` : ''} · {p.serial ?? ''} · qty {p.netQty || p.quantity}{p.returnedQty ? ` (${p.returnedQty} returned)` : ''}</P>
          {p.oldSerial ? <P small>Serial {p.oldSerial} → {p.newSerial}</P> : null}
          <P small>{p.reason}</P>
          <Row><Chip tone={p.chargeable ? 'wait' : 'ok'}>{coverLabel(p)}</Chip><Chip>{p.state}</Chip></Row>
          <P small muted>{p.stockEffect}</P>
          {canEdit && p.state !== 'Cancelled' ? (
            <Row>
              {p.source === 'Portal' && p.issuedQty === 0 ? <Button title="Issue" kind="ghost" small full={false} loading={move.isPending} onPress={() => move.mutate({ part: p, what: 'issue' })} /> : null}
              {p.issuedQty - p.returnedQty > 0 && p.source === 'Portal' ? <Button title="Return" kind="ghost" small full={false} loading={move.isPending} onPress={() => move.mutate({ part: p, what: 'return' })} /> : null}
              {p.source === 'SAP' || p.issuedQty === 0 ? <Button title="Cancel" kind="ghost" small full={false} loading={move.isPending} onPress={() => move.mutate({ part: p, what: 'cancel' })} /> : null}
            </Row>
          ) : null}
        </View>
      ))}
      {canEdit ? <Button title="Add spare part" kind="ghost" onPress={() => setOpen(true)} /> : null}
      <AddPartSheet id={id} machines={machines} visible={open} onClose={() => setOpen(false)} onDone={m => { setOpen(false); setMsg(m); refresh(); }} />
    </Card>
  );
}

function AddPartSheet({ id, machines, visible, onClose, onDone }: { id: number; machines: { id: number; label: string }[]; visible: boolean; onClose: () => void; onDone: (m: { tone: 'ok' | 'bad'; text: string }) => void }) {
  const { c } = useTheme();
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [pick, setPick] = useState<SpareRow | null>(null);
  const [asset, setAsset] = useState<number | null>(null);
  const [qty, setQty] = useState('1');
  const [oldS, setOldS] = useState('');
  const [newS, setNewS] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const key = useRef(newKey());
  useEffect(() => { const t = setTimeout(() => setDebounced(text.trim()), 300); return () => clearTimeout(t); }, [text]);
  useEffect(() => { if (machines.length === 1) setAsset(machines[0].id); }, [machines]);
  const found = useQuery({ queryKey: ['spares', debounced], queryFn: () => searchSpares(debounced), enabled: visible, retry: 0 });
  const add = useMutation({
    mutationFn: () => addPart(id, { source: pick!.source, itemId: pick!.itemId, sapItemCode: pick!.sapItemCode, warehouse: pick!.warehouse || null, quantity: Number(qty), assetId: asset!,
      oldSerial: oldS.trim() || null, newSerial: newS.trim() || null, reason: reason.trim(), requestKey: key.current, issue: pick!.source === 'Portal' }),
    onSuccess: r => {
      success(); key.current = newKey();
      setPick(null); setQty('1'); setOldS(''); setNewS(''); setReason(''); setErr('');
      onDone({ tone: 'ok', text: `${r.part.description} recorded: ${coverLabel(r.part)}${r.part.coverageNote ? ' · ' + r.part.coverageNote : ''}.` });
    },
    onError: e => { failure(); setErr(errorText(e)); },
  });
  const serialsOk = (!oldS.trim() && !newS.trim()) || (!!oldS.trim() && !!newS.trim());
  const ready = !!pick && !!asset && Number(qty) > 0 && reason.trim().length >= 3 && serialsOk;
  const why = !pick ? 'Choose a part.' : !asset ? 'Choose the machine.' : !(Number(qty) > 0) ? 'Enter a quantity.' : !serialsOk ? 'Enter both serial numbers, or neither.' : reason.trim().length < 3 ? 'Enter the replacement reason.' : undefined;
  return (
    <Sheet visible={visible} title="Add spare part" onClose={onClose}>
      <Field label="Find a part (portal and SAP items)" value={text} onChangeText={setText} autoCapitalize="none" />
      {found.data?.sapMessage ? <P small muted>{found.data.sapMessage}</P> : null}
      {found.isError ? <P small muted>{errorText(found.error)}</P> : null}
      {pick ? (
        <View accessibilityLiveRegion="polite" style={{ padding: space.md, borderRadius: radius.md, borderWidth: 2, borderColor: c.gold, gap: 2 }}>
          <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontFamily: font.bodyBold, color: c.ink, flexShrink: 1 }}>✓ Selected: {pick.description}</Text><Chip tone={pick.source === 'Portal' ? 'ok' : 'busy'}>{pick.source}</Chip></Row>
          <P small muted>{pick.itemCode}{pick.warehouse ? ' · ' + pick.warehouse : ''} · stock {pick.stock}</P>
          <Button title="Choose a different part" kind="ghost" small full={false} onPress={() => setPick(null)} />
        </View>
      ) : null}
      {!pick && found.isLoading ? <P small muted>Searching…</P> : null}
      {!pick && !found.isLoading && !found.isError && (found.data?.items ?? []).length === 0 ? <P small muted>No parts found. Type at least 2 letters of the code or name.</P> : null}
      {(pick ? [] : (found.data?.items ?? []).slice(0, 25)).map(r => {
        const on = pick && pick.source === r.source && pick.itemCode === r.itemCode && pick.warehouse === r.warehouse;
        return (
          <Pressable key={`${r.source}|${r.itemId ?? r.sapItemCode}|${r.warehouse}`} accessibilityRole="button" accessibilityLabel={`${r.source} ${r.itemCode} ${r.description}, ${r.stock} in stock`} onPress={() => setPick(r)}
            style={{ padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: on ? c.gold : c.line, gap: 2 }}>
            <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontFamily: font.bodyBold, color: c.ink, flexShrink: 1 }}>{r.description}</Text><Chip tone={r.source === 'Portal' ? 'ok' : 'busy'}>{r.source}</Chip></Row>
            <P small muted>{r.itemCode}{r.warehouse ? ` · ${r.warehouse}` : ''} · stock {r.stock}</P>
          </Pressable>
        );
      })}
      {pick ? <P small>{pick.source === 'SAP' ? 'SAP item: recorded as usage only. Nothing is posted to SAP and SAP stock does not change.' : 'Portal item: deducted from portal stock when issued.'}</P> : null}
      <Text style={{ fontFamily: font.bodyMedium, color: c.muted, fontSize: 13 }}>MACHINE</Text>
      {machines.length === 0 ? <P small muted>No machine is listed on this visit yet. Pull to refresh the call and try again.</P> : (
        <Row>{machines.map(m => <Button key={m.id} title={(asset === m.id ? '✓ ' : '') + m.label} small full={false} kind={asset === m.id ? 'gold' : 'ghost'} onPress={() => setAsset(m.id)} />)}</Row>
      )}
      <Field label="Quantity" value={qty} onChangeText={t => setQty(t.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
      <Field label="Old serial number" value={oldS} onChangeText={setOldS} maxLength={60} autoCapitalize="characters" />
      <Field label="New serial number" value={newS} onChangeText={setNewS} maxLength={60} autoCapitalize="characters" />
      <Field label="Replacement reason" value={reason} onChangeText={setReason} maxLength={300} multiline />
      {err ? <Banner tone="bad">{err}</Banner> : null}
      <Button title="Record part" kind="gold" loading={add.isPending} disabled={!ready} why={ready ? undefined : why} onPress={() => { setErr(''); add.mutate(); }} />
    </Sheet>
  );
}
