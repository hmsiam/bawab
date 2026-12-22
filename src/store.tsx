import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Expected, LedgerRow, Pin } from './core/types';

export type Data = {
  onDuty: boolean;
  ledger: LedgerRow[];
  expected: Expected[];
  pins: Pin[];
  blocked: string[];
};
const EMPTY: Data = { onDuty: false, ledger: [], expected: [], pins: [], blocked: [] };
const KEY = 'bawab.v1';

let n = 0;
export const newId = () => `${Date.now().toString(36)}-${(n++).toString(36)}`;

type Store = { data: Data; set: (f: (d: Data) => Data) => void; ready: boolean; saveFailed: boolean };
const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>(EMPTY);
  const [ready, setReady] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => raw && setData({ ...EMPTY, ...JSON.parse(raw) }))
      .catch(() => setSaveFailed(true))
      .finally(() => setReady(true));
  }, []);
  useEffect(() => {
    if (!ready) return;
    // Queued so an older write can never land after a newer one.
    queue.current = queue.current
      .then(() => AsyncStorage.setItem(KEY, JSON.stringify(data)))
      .then(() => setSaveFailed(false))
      .catch(() => setSaveFailed(true));
  }, [data, ready]);

  const value = useMemo(() => ({ data, set: setData, ready, saveFailed }), [data, ready, saveFailed]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider is missing');
  return s;
}
