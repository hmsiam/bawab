import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changeRow, client, connect, dutyConfirmed, EMPTY, leave, serverAddress, syncOnce, type Box, type Client, type Data } from '../../src/core/sync';
import { Calls } from './calls';
import { Db } from './db';
import { createApi } from './http';
import { keywords } from './understand';

/** The app's own sync code against the real server. */
const OWNER = '+201055555555';
const pin = { id: 'home', label: 'Home', address: '', url: 'https://maps.example/x' };
const order = { id: 'a', service: 'talabat', ref: '88412', pin: 'home' };
let db: Db, calls: Calls, server: Server, call: Client, url: string, token: string, uid: string;
let phone: Box & { data: Data }, down: boolean, onRequest: (m: string, p: string) => void, n = 0;

const makePhone = (d: Partial<Data> = {}) => {
  const b = { data: { ...EMPTY, ...d }, get: () => b.data, set: (f: (d: Data) => Data) => { b.data = f(b.data); } };
  return b;
};
const link = (t = token) => client({ url, token: t }, async (u, init) => {
  if (down) throw new Error('network');
  onRequest(init.method, new URL(u).pathname);
  return fetch(u, init);
});
async function ring(text: string) {
  const id = `c${++n}`;
  const r = await calls.start(id, '01012345678', OWNER);
  if (r.answer) { await calls.turn(id, 1, text); await calls.end(id); }
  return r.answer;
}
beforeEach(async () => {
  down = false; onRequest = () => {};
  db = new Db(':memory:', 's'.repeat(32));
  calls = new Calls(db, keywords, { sendPin: async () => {} });
  server = createApi(db, calls, { gateway: 'g', admin: 'a' }, () => {}, '+20212345678');
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ({ token, id: uid } = db.addUser(OWNER)!);
  call = link();
  phone = makePhone({ pins: [pin], expected: [order] });
});
afterEach(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); db.close(); });

describe('app and server together', () => {
  it('a real call lands in the app ledger after going on duty', async () => {
    await connect(call, phone);
    expect(await ring('hi')).toBe(false);
    phone.set((d) => ({ ...d, onDuty: true }));
    expect(dutyConfirmed(phone.data)).toBe(false);
    await syncOnce(call, phone);
    expect(dutyConfirmed(phone.data)).toBe(true);
    expect(await ring('Talabat 88412 location')).toBe(true);
    await syncOnce(call, phone);
    expect(phone.data.ledger).toMatchObject([{ service: 'Talabat', outcome: 'pin_sent', number: '+201012345678', test: false }]);
    expect(phone.data.line).toBe('+20212345678');
  });
  it('first connection keeps both sides and the server’s duty state', async () => {
    db.saveSettings(uid, { onDuty: true, pins: [{ ...pin, id: 'work', label: 'Work' }], expected: [], blocked: ['+201099999999'] });
    await connect(call, phone);
    expect(phone.data).toMatchObject({ onDuty: true, blocked: ['+201099999999'] });
    expect(phone.data.pins.map((p) => p.id)).toEqual(['home', 'work']);
    expect(db.userById(uid)!.settings.pins).toHaveLength(2);
  });
  it('queues changes made offline and sends them later', async () => {
    await connect(call, phone);
    phone.set((d) => ({ ...d, onDuty: true }));
    await syncOnce(call, phone);
    await ring('This is Omar'); await ring('This is Mona');
    await syncOnce(call, phone);
    const [a, b] = phone.data.ledger;
    down = true;
    phone.set((d) => changeRow(d, a!.id, 'done', 'o1'));
    phone.set((d) => changeRow(d, b!.id, 'delete', 'o2'));
    phone.set((d) => ({ ...d, onDuty: false }));
    await expect(syncOnce(call, phone)).rejects.toMatchObject({ kind: 'offline' });
    expect(phone.data.ledger).toMatchObject([{ id: a!.id, status: 'done' }]);
    expect(dutyConfirmed(phone.data)).toBe(false);
    down = false;
    await syncOnce(call, phone);
    expect(phone.data.ops).toEqual([]);
    expect(db.ledger(uid)).toMatchObject([{ id: a!.id, status: 'done' }]);
    expect(await ring('hi')).toBe(false);
  });
  it('a change made while calls are loading is not undone', async () => {
    await connect(call, phone);
    phone.set((d) => ({ ...d, onDuty: true }));
    await syncOnce(call, phone);
    await ring('This is Omar');
    await syncOnce(call, phone);
    const id = phone.data.ledger[0]!.id;
    onRequest = (m, p) => { if (m === 'GET' && p.endsWith('/ledger')) { onRequest = () => {}; phone.set((d) => changeRow(d, id, 'done', 'x')); } };
    await syncOnce(call, phone);
    expect(phone.data.ledger[0]!.status).toBe('done');
    expect(phone.data.ops).toHaveLength(1);
    await syncOnce(call, phone);
    expect(db.ledger(uid)[0]!.status).toBe('done');
  });
  it('settings changed while sending are sent again', async () => {
    await connect(call, phone);
    onRequest = (m) => { if (m === 'PUT') { onRequest = () => {}; phone.set((d) => ({ ...d, onDuty: false })); } };
    phone.set((d) => ({ ...d, onDuty: true }));
    await syncOnce(call, phone);
    expect(dutyConfirmed(phone.data)).toBe(false);
    await syncOnce(call, phone);
    expect(db.userById(uid)!.settings.onDuty).toBe(false);
  });
  it('test calls stay on the phone', async () => {
    const row = { id: 't', at: 1, number: null, who: 'x', wants: '', service: 'None', outcome: 'message' as const, urgent: false, status: 'open' as const, test: true };
    phone.set((d) => ({ ...d, ledger: [row] }));
    await connect(call, phone);
    phone.set((d) => changeRow(d, 't', 'done', 'x'));
    expect(phone.data.ops).toEqual([]);
    await syncOnce(call, phone);
    expect(phone.data.ledger).toMatchObject([{ id: 't', status: 'done' }]);
    expect(db.ledger(uid)).toEqual([]);
  });
  it('a bad setting is reported but new calls still arrive', async () => {
    await connect(call, phone);
    phone.set((d) => ({ ...d, onDuty: true }));
    await syncOnce(call, phone);
    await ring('This is Omar');
    phone.set((d) => ({ ...d, pins: [...d.pins, { ...pin, id: 'bad', url: 'nonsense' }] }));
    await expect(syncOnce(call, phone)).rejects.toMatchObject({ kind: 'refused' });
    expect(phone.data.ledger).toHaveLength(1);
  });
  it('disconnecting turns Bawab off on the server first', async () => {
    await connect(call, phone);
    phone.set((d) => ({ ...d, onDuty: true }));
    await syncOnce(call, phone);
    down = true;
    await expect(leave(call, phone)).rejects.toMatchObject({ kind: 'offline' });
    expect(phone.data.synced).not.toBeNull();
    down = false;
    await leave(call, phone);
    expect(db.userById(uid)!.settings.onDuty).toBe(false);
    expect(phone.data).toMatchObject({ synced: null, line: null, ledger: [] });
  });
  it('a wrong key changes nothing', async () => {
    const before = phone.data;
    await expect(connect(link('wrong'), phone)).rejects.toMatchObject({ kind: 'signed_out' });
    expect(phone.data).toBe(before);
  });
});

it.each([
  ['https://calls.example.com/', 'https://calls.example.com'],
  ['http://localhost:8080', 'http://localhost:8080'],
  ['http://calls.example.com', null],
  ['https://user:pw@evil.example', null],
  ['calls.example.com', null],
])('address %s', (raw, out) => expect(serverAddress(raw)).toBe(out));
