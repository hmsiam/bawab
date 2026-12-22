import type { Expected, LedgerRow, Pin } from './types';

/** Keeps the app and the call server in step. No React and no storage, so it is tested against the real server. */
export type Op = { id: string; row: string; do: 'open' | 'done' | 'delete' };
export type Data = {
  onDuty: boolean;
  ledger: LedgerRow[];
  expected: Expected[];
  pins: Pin[];
  blocked: string[];
  /** Ledger changes the server has not accepted yet. */
  ops: Op[];
  /** The settings the server last accepted, exactly as sent. */
  synced: string | null;
  /** The company number calls are diverted to, once there is one. */
  line: string | null;
  contactsShared: boolean;
};
export const EMPTY: Data = {
  onDuty: false, ledger: [], expected: [], pins: [], blocked: [], ops: [], synced: null, line: null, contactsShared: false,
};

export type Remote = { url: string; token: string };
export type Box = { get: () => Data; set: (f: (d: Data) => Data) => void };
type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<{ status: number; json: () => Promise<unknown> }>;

export class SyncError extends Error {
  constructor(public kind: 'offline' | 'signed_out' | 'refused', message: string) { super(message); }
}

/** HTTPS only, except when testing on the same machine. Returns null if unusable. */
export function serverAddress(raw: string): string | null {
  const s = raw.trim().replace(/\/+$/, '');
  return /^https:\/\/[\w.-]+(:\d+)?$/i.test(s) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(s) ? s : null;
}

const TIMEOUT_MS = 10_000;

export function client(remote: Remote, fetcher: Fetch = fetch as unknown as Fetch) {
  return async function call<T>(method: string, path: string, data?: unknown, okMissing = false): Promise<T> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
    try {
      let status: number;
      let body: unknown;
      try {
        const r = await fetcher(remote.url + path, {
          method,
          headers: { authorization: `Bearer ${remote.token}`, 'content-type': 'application/json' },
          body: data === undefined ? undefined : JSON.stringify(data),
          signal: stop.signal,
        });
        status = r.status;
        body = await r.json();
      } catch {
        throw new SyncError('offline', "Can't reach the call server.");
      }
      if (status === 401) throw new SyncError('signed_out', 'The call server no longer accepts this access key.');
      if (status === 404 && okMissing) return undefined as T;
      if (status >= 500) throw new SyncError('offline', 'The call server is having trouble.');
      if (status !== 200) throw new SyncError('refused', String((body as { error?: string } | null)?.error ?? 'The call server refused a change.'));
      return body as T;
    } finally {
      clearTimeout(timer);
    }
  };
}
export type Client = ReturnType<typeof client>;

/** What the server should hold. A delivery whose location was deleted is left out, so it cannot block the rest. */
export function settingsOf(d: Data): string {
  return JSON.stringify({
    onDuty: d.onDuty,
    pins: d.pins,
    expected: d.expected.filter((e) => d.pins.some((p) => p.id === e.pin)),
    blocked: d.blocked,
  });
}
export const dutyConfirmed = (d: Data) => !!d.synced && (JSON.parse(d.synced) as { onDuty: boolean }).onDuty === d.onDuty;

const applyOps = (rows: LedgerRow[], ops: Op[]) =>
  ops.reduce((rs, o) => (o.do === 'delete' ? rs.filter((r) => r.id !== o.row) : rs.map((r) => (r.id === o.row ? { ...r, status: o.do as 'open' | 'done' } : r))), rows);

/** Changes a row now and queues it for the server. Test calls never leave the phone. */
export function changeRow(d: Data, id: string, what: Op['do'], opId: string): Data {
  const row = d.ledger.find((r) => r.id === id);
  if (!row) return d;
  const op: Op = { id: opId, row: id, do: what };
  return { ...d, ledger: applyOps(d.ledger, [op]), ops: row.test ? d.ops : [...d.ops.filter((o) => o.row !== id), op] };
}

type Me = { onDuty: boolean; pins: Pin[]; expected: Expected[]; blocked: string[]; line: string | null };
const union = <T extends { id: string }>(a: T[], b: T[]) => [...a, ...b.filter((x) => !a.some((y) => y.id === x.id))];

/** First contact: keeps what is on both sides, and the server's duty state, since that is what callers get. */
export async function connect(call: Client, box: Box) {
  const me = await call<Me>('GET', '/v1/me');
  box.set((d) => ({
    ...d,
    onDuty: me.onDuty,
    pins: union(d.pins, me.pins),
    expected: union(d.expected, me.expected),
    blocked: [...new Set([...d.blocked, ...me.blocked])],
    line: me.line,
    synced: null,
  }));
  await syncOnce(call, box);
}

/** Sends queued changes, then settings, then fetches calls. Must not overlap with itself. */
export async function syncOnce(call: Client, box: Box) {
  for (const op of [...box.get().ops]) {
    const path = `/v1/me/ledger/${encodeURIComponent(op.row)}`;
    // Missing means it was already deleted, which is fine.
    if (op.do === 'delete') await call('DELETE', path, undefined, true);
    else await call('PATCH', path, { status: op.do }, true);
    box.set((d) => ({ ...d, ops: d.ops.filter((o) => o.id !== op.id) }));
  }

  let refused: SyncError | null = null;
  const settings = settingsOf(box.get());
  if (settings !== box.get().synced) {
    try {
      await call('PUT', '/v1/me/settings', JSON.parse(settings));
      box.set((d) => ({ ...d, synced: settings }));
    } catch (e) {
      // One bad field must not hide new calls.
      if (!(e instanceof SyncError) || e.kind !== 'refused') throw e;
      refused = e;
    }
  }

  const { rows, line } = await call<{ rows: LedgerRow[]; line: string | null }>('GET', '/v1/me/ledger');
  // Changes made while this was loading are still queued, so they are applied on top.
  box.set((d) => ({ ...d, line, ledger: [...d.ledger.filter((r) => r.test), ...applyOps(rows, d.ops)] }));
  if (refused) throw refused;
}

/** Turns Bawab off on the server before letting go. Otherwise it would keep answering with no app to stop it. */
export async function leave(call: Client, box: Box) {
  box.set((d) => ({ ...d, onDuty: false }));
  try {
    await syncOnce(call, box);
  } catch (e) {
    if (!(e instanceof SyncError) || e.kind !== 'signed_out') throw e;
  }
  forget(box);
}
export function forget(box: Box) {
  box.set((d) => ({ ...d, onDuty: false, ops: [], synced: null, line: null, contactsShared: false, ledger: d.ledger.filter((r) => r.test) }));
}
