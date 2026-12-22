import { useState } from 'react';
import { Platform, View } from 'react-native';
import { serverAddress } from '../core/sync';
import { useStore } from '../store';
import { Button, Field, k, Section, T } from '../ui/kit';
import { C, F } from '../ui/theme';

export function ServerSetup() {
  const { data, link, join, quit, shareContacts } = useStore();
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const connected = link.state !== 'none' && link.state !== 'signed_out';

  async function run(job: () => Promise<string>) {
    setBusy(true); setNote(null);
    try { const text = await job(); if (text) setNote({ bad: false, text }); }
    catch (e) { setNote({ bad: true, text: e instanceof Error ? e.message : 'That did not work.' }); }
    finally { setBusy(false); }
  }
  function onConnect() {
    const address = serverAddress(url);
    if (!address) return setNote({ bad: true, text: 'Enter the server address, such as https://calls.example.com' });
    if (!token.trim()) return setNote({ bad: true, text: 'Enter your access key.' });
    void run(async () => { await join({ url: address, token: token.trim() }); setToken(''); return ''; });
  }
  const onContacts = () => run(async () => {
    const r = await shareContacts();
    if (r.access === 'unavailable') return 'Contacts can only be shared from the phone app.';
    if (r.access === 'denied') throw new Error('Bawab has no access to your contacts. Allow it in your phone settings.');
    if (r.access === 'limited') throw new Error(`Only the ${r.saved} numbers you picked were shared. Allow all contacts in your phone settings, or Bawab may answer the others.`);
    return `${r.saved} numbers shared.`;
  });
  const onLeave = () => run(async () => {
    try { await quit(); } catch { throw new Error("Couldn't reach the server to turn Bawab off, so you're still connected. Try again when you're online."); }
    return 'Disconnected. Bawab is off duty.';
  });

  return (
    <Section title="Call server">
      {connected ? (
        <>
          <T>{link.state === 'ok' ? 'Connected.' : link.message}</T>
          <T>{data.line ? `Calls are diverted to ${data.line}.` : 'The server has no phone line yet, so no real calls can arrive.'}</T>
          <T style={{ fontFamily: F.strong }}>Recognise your contacts</T>
          <T>Bawab can only leave your contacts alone if it knows their numbers. This sends phone numbers without names, and the server stores them scrambled. If your operator hides the caller's number, Bawab still can't tell it's a contact.</T>
          <Button kind={data.contactsShared ? 'quiet' : 'loud'} disabled={busy} label={data.contactsShared ? 'Update contact numbers' : 'Share contact numbers'} onPress={onContacts} />
          <Button kind="danger" disabled={busy} label="Turn off and disconnect" onPress={onLeave} />
        </>
      ) : (
        <>
          {link.state === 'signed_out' ? <T style={{ color: C.yellow }}>{link.message}</T> : null}
          <T>Connect to see real calls in your ledger. Your locations, expected deliveries and blocked numbers are copied to the server.</T>
          {Platform.OS === 'web' ? <T style={{ color: C.yellow }}>This works in the phone app. A browser preview normally can't reach the server.</T> : null}
          <Field label="Server address" value={url} onChangeText={setUrl} placeholder="https://calls.example.com" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
          <Field label="Access key" value={token} onChangeText={setToken} autoCapitalize="none" autoCorrect={false} secureTextEntry
            hint={Platform.OS === 'web' ? 'Not remembered in a browser.' : "Kept in your phone's secure storage."} />
          <Button kind="loud" disabled={busy} label={busy ? 'Connecting' : 'Connect'} onPress={onConnect} />
        </>
      )}
      {note ? <View accessibilityLiveRegion="polite"><T style={{ color: note.bad ? C.red : C.yellow }}>{note.text}</T></View> : null}
    </Section>
  );
}
