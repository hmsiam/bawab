import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { contactNumbers, type Access } from './contacts';
import { client, connect, EMPTY, forget, leave, settingsOf, syncOnce, SyncError, type Box, type Client, type Data, type Remote } from './core/sync';
import { loadRemote, saveRemote } from './keychain';

const KEY = 'bawab.v1';
const POLL_MS = 20_000;

let n = 0;
export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${(n++).toString(36)}`;

export type Link =
  | { state: 'none' }
  | { state: 'ok'; at: number | null }
  | { state: 'offline' | 'signed_out' | 'refused'; message: string };

type Store = {
  data: Data;
  set: (f: (d: Data) => Data) => void;
  ready: boolean;
  saveFailed: boolean;
  link: Link;
  syncNow: () => Promise<void>;
  join: (r: Remote) => Promise<void>;
  quit: () => Promise<void>;
  shareContacts: () => Promise<{ access: Access; saved: number }>;
};
const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>(EMPTY);
  const [ready, setReady] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [link, setLink] = useState<Link>({ state: 'none' });
  const latest = useRef<Data>(EMPTY);
  const call = useRef<Client | null>(null);
  const work = useRef<Promise<void>>(Promise.resolve());
  const saving = useRef<Promise<void>>(Promise.resolve());

  const set = useCallback((f: (d: Data) => Data) => {
    latest.current = f(latest.current);
    setData(latest.current);
  }, []);
  const box = useMemo<Box>(() => ({ get: () => latest.current, set }), [set]);

  /** Server work runs one job at a time. */
  const inTurn = useCallback((job: () => Promise<void>) => {
    const p = work.current.then(job);
    work.current = p.catch(() => {});
    return p;
  }, []);
  const fail = useCallback((e: unknown) => {
    setLink(e instanceof SyncError ? { state: e.kind, message: e.message } : { state: 'offline', message: 'Something went wrong while updating.' });
  }, []);

  const syncNow = useCallback(
    () =>
      inTurn(async () => {
        if (!call.current) return;
        try {
          await syncOnce(call.current, box);
          setLink({ state: 'ok', at: Date.now() });
        } catch (e) {
          fail(e);
        }
      }),
    [box, fail, inTurn],
  );

  const sendContacts = useCallback(
    async (ask: boolean) => {
      const found = await contactNumbers(ask);
      let saved = 0;
      if (found.access === 'all' || found.access === 'limited') {
        await inTurn(async () => {
          if (!call.current) throw new SyncError('offline', 'Connect to a call server first.');
          saved = (await call.current<{ saved: number }>('PUT', '/v1/me/contacts', { numbers: found.numbers })).saved;
          set((d) => ({ ...d, contactsShared: true }));
        });
      } else if (latest.current.contactsShared) {
        set((d) => ({ ...d, contactsShared: false }));
      }
      return { access: found.access, saved };
    },
    [inTurn, set],
  );

  const join = useCallback(
    (r: Remote) =>
      inTurn(async () => {
        const c = client(r);
        await connect(c, box);
        await saveRemote(r);
        call.current = c;
        setLink({ state: 'ok', at: Date.now() });
      }),
    [box, inTurn],
  );
  const quit = useCallback(
    () =>
      inTurn(async () => {
        if (call.current) await leave(call.current, box);
        else forget(box);
        call.current = null;
        await saveRemote(null);
        setLink({ state: 'none' });
      }),
    [box, inTurn],
  );

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        if (raw) set(() => ({ ...EMPTY, ...JSON.parse(raw) }));
      } catch {
        setSaveFailed(true);
      }
      try {
        const r = await loadRemote();
        if (r) {
          call.current = client(r);
          setLink({ state: 'ok', at: null });
        } else if (latest.current.synced) {
          // The access key is gone (a new phone, or a browser reload), so nothing here can reach the server.
          setLink({ state: 'signed_out', message: 'Connect to the call server again to see new calls.' });
        }
      } catch {
        setLink({ state: 'signed_out', message: "Couldn't read the saved access key. Connect again." });
      }
      setReady(true);
    })();
  }, [set]);

  useEffect(() => {
    if (!ready) return;
    // Queued so an older write can never land after a newer one.
    saving.current = saving.current
      .then(() => AsyncStorage.setItem(KEY, JSON.stringify(data)))
      .then(() => setSaveFailed(false))
      .catch(() => setSaveFailed(true));
  }, [data, ready]);

  // Send changes as soon as they are made.
  const pending = `${data.ops.length}|${settingsOf(data)}`;
  useEffect(() => {
    if (!ready || !call.current) return;
    const t = setTimeout(syncNow, 300);
    return () => clearTimeout(t);
  }, [pending, ready, syncNow]);

  // Fetch calls while the app is open, and refresh contacts each time it is opened.
  useEffect(() => {
    if (!ready) return;
    const refresh = () => {
      void syncNow();
      if (call.current && latest.current.contactsShared) sendContacts(false).catch(() => {});
    };
    refresh();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void syncNow(); }, POLL_MS);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refresh(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [ready, syncNow, sendContacts]);

  const value = useMemo(
    () => ({ data, set, ready, saveFailed, link, syncNow, join, quit, shareContacts: () => sendContacts(true) }),
    [data, set, ready, saveFailed, link, syncNow, join, quit, sendContacts],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider is missing');
  return s;
}
