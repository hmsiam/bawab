import { Contact, ContactField, getPermissionsAsync, requestPermissionsAsync } from 'expo-contacts';
import { Platform } from 'react-native';
import { toE164 } from './core/phone';

export type Access = 'all' | 'limited' | 'denied' | 'unavailable';

/** Phone numbers only. Names and everything else stay on the phone. */
export async function contactNumbers(ask: boolean): Promise<{ access: Access; numbers: string[] }> {
  if (Platform.OS === 'web') return { access: 'unavailable', numbers: [] };
  const p = ask ? await requestPermissionsAsync() : await getPermissionsAsync();
  if (!p.granted) return { access: 'denied', numbers: [] };
  const people = await Contact.getAllDetails([ContactField.PHONES]);
  const numbers = new Set<string>();
  for (const c of people) for (const f of c.phones ?? []) {
    const n = f.number && toE164(f.number);
    if (n) numbers.add(n);
  }
  return { access: p.accessPrivileges === 'limited' ? 'limited' : 'all', numbers: [...numbers] };
}
