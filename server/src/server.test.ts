import Anthropic from '@anthropic-ai/sdk';
import { createServer, type Server } from 'node:http';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listen as rules } from '../../src/core/listen';
import type { LedgerRow, Pin } from '../../src/core/types';
import { Calls, IDLE_MS, type Reply } from './calls';
import { Db } from './db';
import { createApi } from './http';
import { claude, keywords, merge, type Understanding } from './understand';

const T = { gateway: 'g'.repeat(32), admin: 'a'.repeat(32) };
const OWNER = '01055555555';
const SETTINGS = {
  onDuty: true,
  pins: [{ id: 'home', label: 'Home', address: 'SECRET STREET 9', url: 'https://maps.example/secret' }],
  expected: [{ id: 'a', service: 'talabat', ref: '88412', amount: 245, pin: 'home' }],
  blocked: [] as string[],
};

let db: Db, calls: Calls, server: Server, base: string, token: string, clock: number;
let sent: { to: string; pin: Pin }[], failSend: boolean, mind: Understanding, n = 0;
const open: Server[] = [];

async function up(s: Server) {
  open.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
async function api(method: string, path: string, auth: string, data?: unknown) {
  const r = await fetch(base + path, { method, headers: { authorization: `Bearer ${auth}` }, body: data === undefined ? undefined : JSON.stringify(data) });
  return { status: r.status, body: (await r.json()) as any };
}
const ledger = async (t = token) => (await api('GET', '/v1/me/ledger', t)).body.rows as LedgerRow[];

/** Plays a call. The default is what the owner's Vodafone test showed: their own number as the caller. */
async function call(lines: string[], from = OWNER, divertedBy?: string) {
  const id = `call-${++n}`;
  const replies: Reply[] = [(await api('POST', '/v1/gateway/calls', T.gateway, { callId: id, from, divertedBy })).body];
  for (let i = 0; i < lines.length; i++) {
    const r = await api('POST', `/v1/gateway/calls/${id}/turns`, T.gateway, { turn: i + 1, text: lines[i] });
    if (r.status !== 200) throw new Error(`turn ${i + 1}: ${r.status} ${r.body.error}`);
    replies.push(r.body);
  }
  await api('POST', `/v1/gateway/calls/${id}/end`, T.gateway);
  return { id, replies, last: replies.at(-1)! };
}

beforeEach(async () => {
  clock = Date.UTC(2026, 11, 22);
  sent = []; failSend = false; mind = keywords;
  db = new Db(':memory:', 's'.repeat(32));
  calls = new Calls(
    db,
    { hear: (...a) => mind.hear(...a), summarise: (l) => mind.summarise(l) },
    { sendPin: async (to, pin) => { if (failSend) throw new Error('down'); sent.push({ to, pin }); } },
    () => clock,
  );
  server = createApi(db, calls, T, () => {});
  base = await up(server);
  token = (await api('POST', '/v1/admin/users', T.admin, { phone: OWNER })).body.token;
  expect((await api('PUT', '/v1/me/settings', token, SETTINGS)).status).toBe(200);
});
afterEach(async () => {
  await Promise.all(open.splice(0).map((s) => new Promise((r) => { s.closeAllConnections(); s.close(r); })));
  db.close();
});

describe('calls', () => {
  it('sends the pin to a proven driver whose number is hidden', async () => {
    const r = await call(['معايا اوردر من طلبات رقم 88412', 'ابعت اللوكيشن', '010 1234 5678', 'ايوه']);
    expect(sent).toMatchObject([{ to: '+201012345678', pin: { id: 'home' } }]);
    expect(JSON.stringify(r.replies)).not.toMatch(/SECRET|maps\.example/);
    expect(await ledger()).toMatchObject([{ who: 'Delivery driver', service: 'Talabat', outcome: 'pin_sent', number: '+201012345678', numberClaimed: true, test: false }]);
  });
  it('uses the network number when the line passes both', async () => {
    await call(['Talabat 88412 location'], '01012345678', OWNER);
    expect(sent[0]?.to).toBe('+201012345678');
  });
  it('never claims a pin was sent when sending failed', async () => {
    failSend = true;
    const r = await call(['Talabat 88412 location'], '01012345678', OWNER);
    expect(r.last).toMatchObject({ then: 'ring_owner', owner: '+201055555555' });
    expect(r.last.say).toContain("can't send");
    expect((await ledger())[0]).toMatchObject({ outcome: 'rang_you', status: 'open' });
  });
  it('turns brokers away', async () => {
    expect((await call(['عندنا كمبوند جديد'])).last.then).toBe('hang_up');
    expect((await ledger())[0]).toMatchObject({ outcome: 'declined', status: 'done' });
  });
  it('logs a caller who hangs up at once', async () => {
    await call([]);
    expect((await ledger())[0]!.wants).toContain('Hung up');
  });
});

describe('who gets answered', () => {
  const answered = async (from: string, by?: string) => (await call([], from, by)).replies[0]!.answer;
  it('refuses contacts, blocked numbers, strangers to the service, and everyone when off duty', async () => {
    expect((await api('PUT', '/v1/me/contacts', token, { numbers: ['+20 101 234 5678', 'junk'] })).body).toEqual({ saved: 1, skipped: 1 });
    expect(await answered('01012345678', OWNER)).toBe(false);
    expect(await answered('01112345678', OWNER)).toBe(true);
    await api('PUT', '/v1/me/settings', token, { ...SETTINGS, blocked: ['01112345678'] });
    expect(await answered('01112345678', OWNER)).toBe(false);
    expect(await answered('01212345678', '01000000000')).toBe(false);
    await api('PUT', '/v1/me/settings', token, { ...SETTINGS, onDuty: false });
    expect(await answered('01212345678', OWNER)).toBe(false);
    expect(await ledger()).toHaveLength(1);
  });
  it('refuses its own ring to the owner when it bounces back', async () => {
    expect((await call(['انا من طلبات ومش لاقي العمارة'])).last.then).toBe('ring_owner');
    expect(await answered(OWNER)).toBe(false);
    clock += 61_000;
    expect(await answered(OWNER)).toBe(true);
  });
});

describe('guessing', () => {
  it('locks proof after ten wrong numbers in a day, then recovers', async () => {
    for (let i = 0; i < 5; i++) await call(['Talabat', '11111', '22222']);
    await call(['Talabat 88412 location', '88412'], '01012345678', OWNER);
    expect(sent).toHaveLength(0);
    clock += 49 * 3600_000;
    await call(['Talabat 88412 location'], '01012345678', OWNER);
    expect(sent).toHaveLength(1);
  });
});

describe('unreliable phone lines', () => {
  const start = (id: string) => api('POST', '/v1/gateway/calls', T.gateway, { callId: id, from: '01012345678', divertedBy: OWNER });
  const say = (id: string, turn: number, text: string) => api('POST', `/v1/gateway/calls/${id}/turns`, T.gateway, { turn, text });
  it('answers a retried turn once, even at the same moment', async () => {
    await start('x');
    const [a, b] = await Promise.all([say('x', 1, 'Talabat 88412 location'), say('x', 1, 'Talabat 88412 location')]);
    expect(a.body).toEqual(b.body);
    expect(sent).toHaveLength(1);
  });
  it('retried starts and hang-ups change nothing', async () => {
    expect((await start('y')).body).toEqual((await start('y')).body);
    const end = () => api('POST', '/v1/gateway/calls/y/end', T.gateway);
    await Promise.all([end(), end()]);
    expect(await ledger()).toHaveLength(1);
  });
  it('rejects turns out of order, after the end, or for unknown calls', async () => {
    await start('z');
    expect((await say('z', 2, 'hi')).status).toBe(409);
    await api('POST', '/v1/gateway/calls/z/end', T.gateway);
    expect((await say('z', 1, 'hi')).status).toBe(409);
    expect((await say('nope', 1, 'hi')).status).toBe(404);
  });
  it('files a call whose hang-up never came', async () => {
    await start('w');
    await say('w', 1, 'This is Omar from the bank');
    await calls.sweep();
    expect(await ledger()).toHaveLength(0);
    clock += IDLE_MS + 1;
    await calls.sweep();
    expect((await ledger())[0]!.wants).toContain('Omar');
  });
  it('erases the caller’s words once filed', async () => {
    const r = await call(['This is Omar from the bank']);
    expect(JSON.stringify(db.call(r.id)!.state)).not.toContain('Omar');
  });
  it('keeps a call going across a restart', async () => {
    const file = join(tmpdir(), `bawab-${process.pid}.db`);
    const make = () => { const d = new Db(file, 's'.repeat(32)); return { d, c: new Calls(d, keywords, { sendPin: async (to, pin) => { sent.push({ to, pin }); } }) }; };
    const a = make();
    const u = a.d.addUser('+201055555555')!;
    a.d.saveSettings(u.id, SETTINGS);
    await a.c.start('r', '01012345678', OWNER);
    await a.c.turn('r', 1, 'Talabat 88412');
    a.d.close();
    const b = make();
    await b.c.turn('r', 2, 'location please');
    await b.c.end('r');
    expect(sent).toHaveLength(1);
    b.d.close();
    for (const x of ['', '-wal', '-shm']) rmSync(file + x, { force: true });
  });
});

describe('access', () => {
  it('needs the right token for each door', async () => {
    for (const [m, p] of [['POST', '/v1/gateway/calls'], ['POST', '/v1/admin/users'], ['GET', '/v1/me']] as const) {
      expect((await api(m, p, 'wrong', m === 'POST' ? {} : undefined)).status).toBe(401);
    }
    expect((await api('POST', '/v1/admin/users', T.gateway, { phone: '01066666666' })).status).toBe(401);
  });
  it('keeps users apart', async () => {
    await call(['This is Omar']);
    const row = (await ledger())[0]!;
    const other = (await api('POST', '/v1/admin/users', T.admin, { phone: '01066666666' })).body.token;
    expect(await ledger(other)).toEqual([]);
    expect((await api('PATCH', `/v1/me/ledger/${row.id}`, other, { status: 'done' })).status).toBe(404);
    expect((await api('DELETE', `/v1/me/ledger/${row.id}`, other)).status).toBe(404);
    expect((await api('PATCH', `/v1/me/ledger/${row.id}`, token, { status: 'done' })).status).toBe(200);
    expect((await ledger())[0]!.status).toBe('done');
  });
  it('rejects bad input', async () => {
    const put = (x: object) => api('PUT', '/v1/me/settings', token, { ...SETTINGS, ...x });
    expect((await put({ pins: [] })).status).toBe(400);
    expect((await put({ pins: [{ ...SETTINGS.pins[0], url: 'javascript:alert(1)' }] })).status).toBe(400);
    expect((await put({ onDuty: 'yes' })).status).toBe(400);
    expect((await api('POST', '/v1/gateway/calls', T.gateway, { from: 'x'.repeat(70_000) })).status).toBe(413);
    expect((await api('POST', '/v1/admin/users', T.admin, { phone: OWNER })).status).toBe(409);
  });
  it('deletes an account and everything in it', async () => {
    await call(['This is Omar']);
    expect((await api('DELETE', '/v1/me', token)).status).toBe(200);
    expect((await api('GET', '/v1/me', token)).status).toBe(401);
    expect((await call([], '01012345678', OWNER)).replies[0]!.answer).toBe(false);
  });
});

describe('the model', () => {
  const blank = { lang: 'ar', kind: 'unclear', service: 'none', numbers: [], phone: '', asksLocation: false, needsHelp: false, urgent: false, asksIfHuman: false, goodbye: false, yes: false, no: false };
  let requests: any[];
  /** Stands in for the API: no real model is called in these tests. */
  async function fake(answer: (req: any) => { status?: number; stop?: string; text?: string } | 'hang') {
    requests = [];
    const url = await up(createServer(async (req, res) => {
      let raw = ''; for await (const c of req) raw += c;
      const r = JSON.parse(raw); requests.push(r);
      const a = answer(r);
      if (a === 'hang') return;
      res.writeHead(a.status ?? 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(a.status ? { type: 'error', error: { type: 'api_error', message: 'x' } } : {
        id: 'm', type: 'message', role: 'assistant', model: r.model, stop_reason: a.stop ?? 'end_turn', stop_sequence: null,
        content: a.text === undefined ? [] : [{ type: 'text', text: a.text }], usage: { input_tokens: 1, output_tokens: 1 },
      }));
    }));
    const logs: string[] = [];
    mind = claude(new Anthropic({ apiKey: 'test', baseURL: url }), 'claude-opus-5-6', (m) => logs.push(m));
    return logs;
  }

  it('understands order numbers spoken as words', async () => {
    await fake((r) => ({ text: r.system.startsWith('Label') || r.system.startsWith('You label') ? JSON.stringify({ ...blank, kind: 'delivery', service: 'talabat', numbers: ['88412'], asksLocation: true }) : 'x' }));
    await call(['طلبات، تمانية تمانية أربعة واحد اتنين، العنوان؟'], '01012345678', OWNER);
    expect(sent).toHaveLength(1);
  });
  it('is never told about orders or addresses', async () => {
    await fake(() => ({ text: JSON.stringify(blank) }));
    await call(['Hello', 'Hello again'], '01012345678', OWNER);
    expect(requests.length).toBeGreaterThan(1);
    expect(JSON.stringify(requests)).not.toMatch(/"88412"|SECRET|maps\.example/);
  });
  it.each([
    ['an error', () => ({ status: 500 })],
    ['a refusal', () => ({ stop: 'refusal' })],
    ['a schema failure', () => ({ stop: 'schema_enforcement_failed', text: '{"lang":' })],
    ['nonsense', () => ({ text: 'not json' })],
  ] as const)('falls back to keywords on %s', async (_n, a) => {
    const logs = await fake(a as any);
    await call(['Talabat 88412 location'], '01012345678', OWNER);
    expect(sent).toHaveLength(1);
    expect(logs[0]).toMatch(/keyword fallback/);
    expect(logs.join()).not.toMatch(/88412|Talabat/);
  });
  it('does not keep a caller waiting on a slow model', async () => {
    const logs = await fake(() => 'hang');
    const t = Date.now();
    const h = await mind.hear('Talabat 88412', 'en', '');
    expect(Date.now() - t).toBeLessThan(3_500);
    expect(h.numbers).toEqual(['88412']);
    expect(logs[0]).toContain('timed out');
  });
  it('writes the summary for messages', async () => {
    await fake((r) => ({ text: r.output_config.format ? JSON.stringify({ ...blank, kind: 'other' }) : 'Omar from the bank wants to discuss a card.' }));
    await call(['Hello', 'Omar, bank, card'], '01012345678', OWNER);
    expect((await ledger())[0]!.wants).toBe('Omar from the bank wants to discuss a card.');
  });
  it('cannot hide a list of guesses or change the digits of a phone number', () => {
    const m = { ...blank, numbers: ['88412'], phone: '01099999999' } as any;
    expect(merge(rules('Talabat 1 2 3 88412'), m).numbers).toHaveLength(4);
    expect(merge(rules('my number is 010 1234 5678'), m).phone).toBe('+201012345678');
  });
});
