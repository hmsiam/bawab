/** Plays whole calls through a real local server and prints the ledger. Nothing leaves this machine except model requests, if a key is set. */
import Anthropic from '@anthropic-ai/sdk';
import type { AddressInfo } from 'node:net';
import type { LedgerRow } from '../../src/core/types';
import { Calls, type Reply } from './calls';
import { Db } from './db';
import { createApi } from './http';
import { claude, keywords } from './understand';

const T = { gateway: 'simulated-gateway-token', admin: 'simulated-admin-token' };
const OWNER = '01055555555';
const log = (m: string) => console.log(`   [${m}]`);
const db = new Db(':memory:', 'simulated-secret');
const mind = process.env.ANTHROPIC_API_KEY ? claude(new Anthropic(), process.env.BAWAB_MODEL || 'claude-opus-5-6', log) : keywords;
const server = createApi(db, new Calls(db, mind, { sendPin: async (to, pin) => log(`location "${pin.label}" would go to ${to}`) }), T, log);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;

async function api<R>(method: string, path: string, token: string, data?: unknown): Promise<R> {
  const r = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}` }, body: data ? JSON.stringify(data) : undefined });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return r.json() as Promise<R>;
}
const { token } = await api<{ token: string }>('POST', '/admin/users', T.admin, { phone: OWNER });
await api('PUT', '/me/settings', token, {
  onDuty: true, blocked: [],
  pins: [{ id: 'home', label: 'Home', address: 'Sample building', url: 'https://maps.example/home' }],
  expected: [{ id: 'a', service: 'talabat', ref: '88412', amount: 245, pin: 'home' }],
});
await api('PUT', '/me/contacts', token, { numbers: ['01233333333'] });

// The hidden calls copy the Vodafone hand test, where the owner's own number was shown.
const CALLS: [string, string, string | undefined, string[]][] = [
  ['Talabat driver, number hidden', OWNER, undefined, ['ألو، مساء الخير', 'معايا أوردر من طلبات', 'رقم 88412', 'أيوه ابعت اللوكيشن', '010 1234 5678', 'أيوه مظبوط']],
  ['Fake driver', '01112345678', OWNER, ['Talabat delivery, send me the address', '11111', '22222']],
  ['Broker', OWNER, undefined, ['مساء الخير، عندنا كمبوند جديد في التجمع']],
  ['Message, number hidden', OWNER, undefined, ['السلام عليكم', 'أنا أحمد من الجراج، الموتوسيكل خلص', '01212345678', 'مظبوط']],
  ['Saved contact', '01233333333', OWNER, []],
  ['Driver who is lost', '01512345678', OWNER, ['Talabat order 88412, what is the location?', "I can't find the building"]],
];
let n = 0;
for (const [name, from, divertedBy, lines] of CALLS) {
  const callId = `sim-${++n}`;
  console.log(`\n${name}`);
  let r = await api<Reply>('POST', '/gateway/calls', T.gateway, { callId, from, divertedBy });
  if (!r.answer) { console.log('   Not answered. The caller hears an unanswered phone.'); continue; }
  console.log(`   Bawab:  ${r.say.replace('\n', '\n           ')}`);
  for (const [i, text] of lines.entries()) {
    if (r.then !== 'listen') break;
    console.log(`   Caller: ${text}`);
    r = await api<Reply>('POST', `/gateway/calls/${callId}/turns`, T.gateway, { turn: i + 1, text });
    console.log(`   Bawab:  ${r.say}`);
  }
  if (r.then === 'ring_owner') console.log(`   Owner's phone rings: ${r.reason}`);
  await api('POST', `/gateway/calls/${callId}/end`, T.gateway);
}
console.log('\nLedger, newest first');
for (const r of (await api<{ rows: LedgerRow[] }>('GET', '/me/ledger', token)).rows) {
  console.log(`   ${r.number ?? 'no number'}${r.numberClaimed ? ' (given by caller)' : ''} | ${r.who} | ${r.wants} | ${r.service} | ${r.status}`);
}
server.close();
db.close();
