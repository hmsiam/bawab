import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { View } from 'react-native';
import { newId, useStore } from '../store';
import { Button, Field, H, k, Section, T } from '../ui/kit';
import { C, F } from '../ui/theme';
import { ServerSetup } from './Server';

const PLANNED = [
  ['Aramex, FedEx, DHL', 'Tracking accounts to apply for'],
  ['Talabat, Breadfast, Noon, Amazon', 'No direct link found yet. Add orders by hand, email reading comes next'],
  ['WhatsApp', 'Needs a WhatsApp Business account'],
  ['Calendar', 'Planned'],
  ['Zoho CRM', 'Planned'],
];

export function Setup() {
  const { data, set, saveFailed } = useStore();
  const [label, setLabel] = useState('');
  const [address, setAddress] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [phone, setPhone] = useState('');
  const [copied, setCopied] = useState('');
  const second = phone.replace(/\s/g, '');
  const valid = /^01[0125]\d{8}$/.test(second);

  function addPin() {
    if (!label.trim()) return setError('Give the location a name, such as Home.');
    if (!/^https:\/\/[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(url.trim())) return setError('Paste the full map link. It starts with https://');
    set((d) => ({ ...d, pins: [...d.pins, { id: newId(), label: label.trim(), address: address.trim(), url: url.trim() }] }));
    setLabel(''); setAddress(''); setUrl(''); setError('');
  }
  async function copy(code: string) {
    try { await Clipboard.setStringAsync(code); setCopied(code); } catch { setCopied('failed'); }
  }

  return (
    <View style={k.page}>
      <H>Setup</H>
      {saveFailed ? <T accessibilityRole="alert" style={{ color: C.red }}>Your changes aren't being saved on this device.</T> : null}

      <ServerSetup />

      <Section title="Delivery locations">
        {data.pins.map((p) => (
          <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <T style={{ fontFamily: F.strong }}>{p.label}</T>
              <T style={k.hint}>{p.address || p.url}</T>
            </View>
            <Button kind="danger" label="Remove" onPress={() =>
              data.expected.some((e) => e.pin === p.id)
                ? setError(`${p.label} is used by a delivery you expect. Remove that delivery first.`)
                : (setError(''), set((d) => ({ ...d, pins: d.pins.filter((x) => x.id !== p.id) })))} />
          </View>
        ))}
        <Field label="Name" value={label} onChangeText={setLabel} placeholder="Home" maxLength={60} />
        <Field label="Address and directions" value={address} onChangeText={setAddress} placeholder="Building, floor, landmark" maxLength={300} />
        <Field label="Map link" value={url} onChangeText={setUrl} placeholder="https://maps.app.goo.gl/..." autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={500}
          hint="In Google Maps, hold your finger on the exact door, then Share and Copy." />
        {error ? <T accessibilityRole="alert" style={{ color: C.red }}>{error}</T> : null}
        <Button kind="loud" label="Save location" onPress={addPin} />
      </Section>

      <Section title="Test your iPhone's forwarding">
        <T>This checks whether your operator can hand unknown callers over. You need a second phone, and your operator may charge for forwarded calls.</T>
        <T>1. In Settings, Focus, add a Focus named Bawab. Allow calls from Contacts Only, and turn off Allow Repeated Calls.</T>
        <T>2. Enter the second phone's number. Copy each code and dial it in the Phone app.</T>
        <Field label="Second phone" value={phone} onChangeText={setPhone} placeholder="01012345678" keyboardType="phone-pad" />
        {phone && !valid ? <T style={k.hint}>Enter an 11-digit Egyptian mobile number.</T> : null}
        <View style={k.row}>
          <Button disabled={!valid} label="Copy no-answer code" onPress={() => copy(`**61*${second}#`)} />
          <Button disabled={!valid} label="Copy busy code" onPress={() => copy(`**67*${second}#`)} />
        </View>
        <T>3. Turn the Focus on. Call from a number that isn't in your contacts, then from one that is.</T>
        <T>4. To undo it, dial both of these codes.</T>
        <View style={k.row}>
          <Button label="Copy ##61#" onPress={() => copy('##61#')} />
          <Button label="Copy ##67#" onPress={() => copy('##67#')} />
        </View>
        {copied ? <T accessibilityLiveRegion="polite" style={{ color: C.yellow }}>{copied === 'failed' ? "Couldn't copy. Type the code by hand." : `Copied ${copied}`}</T> : null}
      </Section>

      <Section title="App connections">
        <T>None are live yet.</T>
        {PLANNED.map(([name, note]) => (
          <View key={name}>
            <T style={{ fontFamily: F.strong }}>{name}</T>
            <T style={k.hint}>{note}</T>
          </View>
        ))}
      </Section>
    </View>
  );
}
