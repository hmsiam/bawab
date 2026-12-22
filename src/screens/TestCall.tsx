import { useState } from 'react';
import { View } from 'react-native';
import { startCall, step, toLedger } from '../core/agent';
import { listen } from '../core/listen';
import type { Action, CallState, Context } from '../core/types';
import { newId, useStore } from '../store';
import { Button, Chip, Field, H, isArabic, k, T } from '../ui/kit';
import { C, F } from '../ui/theme';

// Right-to-left text would show "010 1234 5678" with its groups reversed.
const keepNumberOrder = (s: string) => s.replace(/\d+(?: \d+)+/g, '\u2066$&\u2069');

type Bubble = { who: 'caller' | 'bawab' | 'event'; text: string };
const DEMO: Context = {
  pins: [{ id: 'demo', label: 'Home', address: '', url: '' }],
  expected: [{ id: 'demo', service: 'talabat', ref: '88412', amount: 245, pin: 'demo' }],
};
const CALLERS: Record<string, string[]> = {
  Broker: ['مساء الخير يا فندم، عندنا كمبوند جديد في التجمع بمقدم بسيط'],
  'Talabat driver': ['مساء الخير، معايا أوردر من طلبات', 'رقم الأوردر 88412', 'أيوه، ابعت اللوكيشن', 'أنا مش لاقي العمارة'],
  'Driver, hidden number': ['مساء الخير، معايا أوردر من طلبات رقم 88412', 'أيوه، ابعت اللوكيشن', '010 1234 5678', 'أيوه مظبوط'],
  'Fake driver': ['Hi, I have a Talabat delivery, send me the address', 'Order number 11111', 'Maybe 22222?'],
  'Someone else': ['Hello, is this a real person?', 'I wanted to talk about something', 'This is Omar from the garage, your bike is ready'],
};

export function TestCall({ onLedger }: { onLedger: () => void }) {
  const { data, set } = useStore();
  const [call, setCall] = useState<CallState | null>(null);
  const [talk, setTalk] = useState<Bubble[]>([]);
  const [queue, setQueue] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [own, setOwn] = useState(false);
  const [hidden, setHidden] = useState(true);
  const ctx: Context = own ? { pins: data.pins, expected: data.expected } : DEMO;
  const over = call?.stage === 'done';

  const event = (a: Action): Bubble => ({
    who: 'event',
    text: a.type === 'send_pin' ? `Location for ${ctx.pins.find((p) => p.id === a.pin)?.label} would be sent to ${a.to}`
      : a.type === 'ring_owner' ? `Your phone would ring now. ${a.reason}`
      : 'Bawab ends the call',
  });

  function begin(lines: string[], hide: boolean) {
    const t = startCall(hide ? '' : '01012345678');
    setCall(t.state); setQueue(lines); setText('');
    setTalk([{ who: 'bawab', text: t.say }]);
  }
  function file(state: CallState) {
    set((d) => ({ ...d, ledger: [toLedger(state, newId(), Date.now(), true), ...d.ledger] }));
  }
  function speak(line: string) {
    if (!call || over || !line.trim()) return;
    const t = step(call, line, listen(line, call.lang), ctx);
    setCall(t.state);
    setTalk((b) => [...b, { who: 'caller', text: line.trim() }, { who: 'bawab', text: t.say }, ...t.actions.map(event)]);
    if (t.state.stage === 'done') file(t.state);
  }
  function hangUp() {
    if (!call || over) return;
    const ended: CallState = { ...call, stage: 'done' };
    setCall(ended);
    setTalk((b) => [...b, { who: 'event', text: 'You hung up' }]);
    file(ended);
  }

  return (
    <View style={k.page}>
      <View style={{ gap: 8 }}>
        <H>Play the caller</H>
        <T>Pick a caller or start your own call in Arabic or English. This is the text version: nobody is really called or messaged.</T>
      </View>

      {!call || over ? (
        <View style={{ gap: 14 }}>
          <View style={k.row}>
            {Object.entries(CALLERS).map(([name, lines]) => <Button key={name} label={name} onPress={() => { setOwn(false); begin(lines, name === 'Driver, hidden number'); }} />)}
          </View>
          <Button kind="loud" label="Start my own call" onPress={() => begin([], hidden)} />
          <View style={k.row}>
            <Chip label="Sample order: Talabat 88412, EGP 245" on={!own} onPress={() => setOwn(false)} />
            <Chip label={`My deliveries (${data.expected.length})`} on={own} onPress={() => setOwn(true)} />
          </View>
          <View style={k.row}>
            <Chip label="Caller's number hidden" on={hidden} onPress={() => setHidden(true)} />
            <Chip label="Caller's number shown" on={!hidden} onPress={() => setHidden(false)} />
          </View>
        </View>
      ) : null}

      {talk.length > 0 ? (
        <View style={{ gap: 10 }} accessibilityLiveRegion="polite">
          {talk.map((b, i) => b.who === 'event' ? (
            <T key={i} style={{ color: C.yellow, fontFamily: F.strong, textAlign: 'center', paddingVertical: 6 }}>{b.text}</T>
          ) : (
            <View key={i} style={{
              alignSelf: b.who === 'caller' ? 'flex-end' : 'flex-start', maxWidth: '86%', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10,
              backgroundColor: b.who === 'caller' ? C.seam : C.orange,
            }}>
              {b.text.split('\n').map((l, j) => (
                <T key={j} style={{ color: b.who === 'caller' ? C.bone : C.ink, writingDirection: isArabic(l) ? 'rtl' : 'ltr', textAlign: isArabic(l) ? 'right' : 'left' }}>{keepNumberOrder(l)}</T>
              ))}
            </View>
          ))}
        </View>
      ) : null}

      {call && !over ? (
        <View style={{ gap: 12 }}>
          {queue.length > 0 ? <Button kind="loud" label={`Say: ${queue[0]}`} onPress={() => { speak(queue[0]!); setQueue(queue.slice(1)); }} /> : null}
          <Field label="Say something else" value={text} onChangeText={setText} placeholder="اكتب هنا or type here" returnKeyType="send"
            onSubmitEditing={() => { speak(text); setText(''); }} />
          <View style={k.row}>
            <Button label="Say it" disabled={!text.trim()} onPress={() => { speak(text); setText(''); }} />
            <Button kind="danger" label="Hang up" onPress={hangUp} />
          </View>
        </View>
      ) : null}
      {over ? <Button label="See it in the ledger" onPress={onLedger} /> : null}
    </View>
  );
}
