import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { Remote } from './core/sync';

/** The access key lives in the phone's secure storage. A browser has none, so there it is not kept. */
const KEY = 'bawab.server';
const has = Platform.OS !== 'web';
export async function loadRemote(): Promise<Remote | null> {
  const raw = has ? await SecureStore.getItemAsync(KEY) : null;
  return raw ? (JSON.parse(raw) as Remote) : null;
}
export async function saveRemote(r: Remote | null) {
  if (!has) return;
  if (r) await SecureStore.setItemAsync(KEY, JSON.stringify(r), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  else await SecureStore.deleteItemAsync(KEY);
}
