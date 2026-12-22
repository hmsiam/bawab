import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { changeRow, dutyConfirmed } from '../core/sync';
import type { Outcome } from '../core/types';
import { newId, useStore } from '../store';
import { Button, Chip, H, k, T } from '../ui/kit';
import { C, F } from '../ui/theme';

const RESULT: Record<Outcome, string> = {
  declined: 'Turned away',
  pin_sent: 'Location sent',
  rang_you: 'Rang you',
  message: 'Left a message',
  unverified: 'Not confirmed',
};
const FILTERS = ['Needs you', 'All', 'Deliveries', 'Brokers'] as const;

export function when(at: number) {
  const d = new Date(at);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time}`;
}

export function Ledger({ onTry }: { onTry: () => void }) {
  const { data, set, link } = useStore();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('Needs you');
  const [open, setOpen] = useState<string | null>(null);
  const [dialError, setDialError] = useState<string | null>(null);

  const waiting = data.ledger.filter((r) => r.status === 'open');
  const rows = data.ledger
    .filter((r) =>
      filter === 'All' ? true
      : filter === 'Needs you' ? r.status === 'open'
      : filter === 'Deliveries' ? r.who === 'Delivery driver'
      : r.outcome === 'declined')
    .sort((a, b) => (filter === 'Needs you' ? Number(b.urgent) - Number(a.urgent) : 0) || b.at - a.at);

  const change = (id: string, what: 'open' | 'done' | 'delete') => set((d) => changeRow(d, id, what, newId()));

  // Only promise what the server has accepted.
  const sure = link.state === 'none' || dutyConfirmed(data);
  const dutyNote =
    link.state === 'none' ? (data.onDuty ? 'Practice only. No call server is connected.' : 'Every call rings you as usual.')
    : link.state === 'signed_out' ? 'Not connected. Callers get whatever was set last.'
    : !sure ? (link.state === 'ok' ? 'Telling the server.' : `Not applied yet. Callers still find Bawab ${data.onDuty ? 'off' : 'on'} duty.`)
    : !data.onDuty ? 'Every call rings you as usual.'
    : !data.line ? 'Ready, but no phone line is connected yet.'
    : data.contactsShared ? 'Unknown callers get Bawab when you miss a call.'
    : 'Bawab may answer your contacts too. Share their numbers in Setup.';

  function toggleDuty() {
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    set((d) => ({ ...d, onDuty: !d.onDuty }));
  }
  function toggleBlock(n: string) {
    set((d) => ({ ...d, blocked: d.blocked.includes(n) ? d.blocked.filter((b) => b !== n) : [...d.blocked, n] }));
  }

  return (
    <View>
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: data.onDuty }}
        accessibilityLabel="Bawab on duty"
        onPress={toggleDuty}
        style={[s.duty, data.onDuty && { backgroundColor: C.orange }]}
      >
        <View style={s.dutyIn}>
          <View style={{ flex: 1 }}>
            <H style={[s.dutyWord, data.onDuty && { color: C.ink }]}>{data.onDuty ? 'On duty' : 'Off duty'}</H>
            <T style={[{ fontFamily: F.strong }, data.onDuty && { color: C.ink }]}>
              {dutyNote}
            </T>
          </View>
          <View style={[s.track, data.onDuty && { borderColor: C.ink }]}>
            <View style={[s.knob, data.onDuty && { backgroundColor: C.ink, marginTop: 0 }]} />
          </View>
        </View>
      </Pressable>

      <View style={k.page}>
        {link.state === 'none' ? null : (
          <T style={{ color: link.state === 'ok' ? C.chrome : C.yellow }}>
            {link.state !== 'ok' ? link.message : link.at ? `Updated ${when(link.at)}` : 'Checking for calls'}
          </T>
        )}
        <View style={{ gap: 14 }}>
          <H>{waiting.length === 0 ? 'Nobody is waiting' : waiting.length === 1 ? '1 caller needs you' : `${waiting.length} callers need you`}</H>
          <View style={k.row}>
            {FILTERS.map((f) => <Chip key={f} label={f} on={f === filter} onPress={() => setFilter(f)} />)}
          </View>
        </View>

        {data.ledger.length === 0 ? (
          <View style={{ gap: 14 }}>
            <T>Each call gets one row here: the number, who it was, what they want and the service. Play a caller to see your first one.</T>
            <Button kind="loud" label="Make a test call" onPress={onTry} />
          </View>
        ) : rows.length === 0 ? (
          <T style={{ color: C.chrome }}>No calls in this view.</T>
        ) : null}

        <View>
          {rows.map((r) => {
            const blocked = !!r.number && data.blocked.includes(r.number);
            return (
              <View key={r.id} style={s.row}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open === r.id }}
                  onPress={() => { setOpen(open === r.id ? null : r.id); setDialError(null); }}
                  style={{ gap: 2 }}
                >
                  <View style={s.top}>
                    <H accessibilityRole="text" style={{ fontSize: 24, lineHeight: 28, flexShrink: 1 }}>{r.who}</H>
                    <T style={k.hint}>{when(r.at)}</T>
                  </View>
                  <T selectable style={{ color: C.chrome }}>{r.number ? (r.numberClaimed ? `${r.number}, given by the caller` : r.number) : 'No number given'}</T>
                  <T>{r.wants}</T>
                  <View style={[k.row, { marginTop: 4, columnGap: 14 }]}>
                    <T style={s.tag}>{r.service === 'None' ? 'No service' : r.service}</T>
                    <T style={[s.tag, r.status === 'open' && { color: C.yellow }]}>{r.status === 'open' ? RESULT[r.outcome] : `${RESULT[r.outcome]}, done`}</T>
                    {r.urgent ? <T style={[s.tag, { color: C.red }]}>Says it's urgent</T> : null}
                    {r.test ? <T style={[s.tag, { color: C.chrome }]}>Test call</T> : null}
                    {blocked ? <T style={[s.tag, { color: C.red }]}>Blocked</T> : null}
                  </View>
                </Pressable>
                {open === r.id ? (
                  <View style={[k.row, { marginTop: 12 }]}>
                    {r.number ? (
                      <Button kind="loud" label="Call back" onPress={() =>
                        Linking.openURL(`tel:${r.number}`).catch(() => setDialError(`Couldn't open the dialler. Call ${r.number} by hand.`))} />
                    ) : null}
                    <Button label={r.status === 'open' ? 'Mark done' : 'Reopen'} onPress={() => change(r.id, r.status === 'open' ? 'done' : 'open')} />
                    {r.number && !r.numberClaimed ? <Button kind="danger" label={blocked ? 'Unblock' : 'Block'} onPress={() => toggleBlock(r.number!)} /> : null}
                    <Button label="Delete" onPress={() => change(r.id, 'delete')} />
                    {dialError ? <T style={{ color: C.red }}>{dialError}</T> : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  duty: { backgroundColor: C.engine, borderBottomWidth: 1, borderBottomColor: C.seam },
  dutyIn: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingVertical: 30, width: '100%', maxWidth: 640, alignSelf: 'center' },
  dutyWord: { fontFamily: F.head, fontSize: 76, lineHeight: 88 },
  track: { width: 56, height: 100, borderRadius: 28, borderWidth: 3, borderColor: C.chrome, alignItems: 'center', paddingTop: 5 },
  knob: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.chrome, marginTop: 44 },
  row: { paddingVertical: 18, borderTopWidth: 1, borderTopColor: C.seam },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  tag: { fontFamily: F.strong, fontSize: 14, lineHeight: 22 },
});
