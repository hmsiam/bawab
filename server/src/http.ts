import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { z } from 'zod';
import { toE164 } from '../../src/core/phone';
import { SERVICES } from '../../src/core/services';
import { CallError, type Calls } from './calls';
import type { Db, User } from './db';

const id = z.string().min(1).max(100);
const phone = z.string().max(40).transform((s, c) => toE164(s) ?? (c.addIssue({ code: 'custom', message: 'Not a phone number' }), z.NEVER));
const Start = z.object({ callId: id, from: z.string().max(100), divertedBy: z.string().max(100).optional() });
const TurnBody = z.object({ turn: z.number().int().min(1), text: z.string().max(1_000) });
const SettingsBody = z
  .object({
    onDuty: z.boolean(),
    pins: z.array(z.object({ id, label: z.string().min(1).max(60), address: z.string().max(300), url: z.url({ protocol: /^https$/ }).max(500) })).max(20),
    expected: z.array(z.object({
      id, pin: id, service: z.enum(SERVICES.map((s) => s.id) as [string, ...string[]]),
      ref: z.string().max(60).optional(), amount: z.number().positive().max(1_000_000).optional(), note: z.string().max(200).optional(),
    })).max(200),
    blocked: z.array(phone).max(5_000),
  });
const Contacts = z.object({ numbers: z.array(z.string().max(60)).max(20_000) });
const Status = z.object({ status: z.enum(['open', 'done']) });
const NewUser = z.object({ phone });

export type Tokens = { gateway: string; admin: string };
class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const digest = (s: string) => createHash('sha256').update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

async function body(req: IncomingMessage, limit: number): Promise<unknown> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    if ((size += c.length) > limit) throw new HttpError(413, 'Request too large');
    parts.push(c);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Not valid JSON'); }
}

export function createApi(db: Db, calls: Calls, tokens: Tokens, log: (m: string) => void, line: string | null = null): Server {
  async function route(req: IncomingMessage): Promise<unknown> {
    const parts = new URL(req.url ?? '/', 'http://x').pathname.split('/').filter(Boolean).map((p) => {
      try { return decodeURIComponent(p); } catch { throw new HttpError(400, 'Bad address'); }
    });
    const key = (n: number) => `${req.method} /${parts.slice(0, n).join('/')}`;
    if (key(9) === 'GET /health') return { ok: true };
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
    const read = async <T>(s: z.ZodType<T>, limit = 64_000) => s.parse(await body(req, limit));

    if (parts[1] === 'gateway') {
      if (!same(token, tokens.gateway)) throw new HttpError(401, 'Not allowed');
      if (key(9) === 'POST /v1/gateway/calls') {
        const b = await read(Start);
        return calls.start(b.callId, b.from, b.divertedBy);
      }
      if (key(3) === 'POST /v1/gateway/calls' && parts[3] && parts.length === 5) {
        if (parts[4] === 'turns') {
          const b = await read(TurnBody);
          return calls.turn(parts[3], b.turn, b.text);
        }
        if (parts[4] === 'end') { await calls.end(parts[3]); return { ok: true }; }
      }
    } else if (parts[1] === 'admin') {
      if (!same(token, tokens.admin)) throw new HttpError(401, 'Not allowed');
      if (key(9) === 'POST /v1/admin/users') {
        const u = db.addUser((await read(NewUser)).phone);
        if (!u) throw new HttpError(409, 'That number already has an account');
        return u;
      }
    } else if (parts[0] === 'v1' && parts[1] === 'me') {
      const user: User | null = token ? db.userByToken(token) : null;
      if (!user) throw new HttpError(401, 'Not allowed');
      switch (key(3)) {
        case 'GET /v1/me': return { phone: user.phone, line, ...user.settings };
        case 'DELETE /v1/me': db.removeUser(user.id); return { ok: true };
        case 'PUT /v1/me/settings': {
          const s = await read(SettingsBody, 1_000_000);
          if (s.expected.some((e) => !s.pins.some((p) => p.id === e.pin))) throw new HttpError(400, 'A delivery points to a location that does not exist');
          db.saveSettings(user.id, s);
          return { ok: true };
        }
        case 'PUT /v1/me/contacts': {
          const b = await read(Contacts, 2_000_000);
          const valid = [...new Set(b.numbers.map(toE164).filter((n): n is string => !!n))];
          db.setContacts(user.id, valid);
          return { saved: valid.length, skipped: b.numbers.length - valid.length };
        }
        case 'GET /v1/me/ledger': return { rows: db.ledger(user.id), line };
        case 'PATCH /v1/me/ledger':
          if (!db.setStatus(user.id, parts[3] ?? '', (await read(Status)).status)) throw new HttpError(404, 'No such call');
          return { ok: true };
        case 'DELETE /v1/me/ledger':
          if (!db.deleteRow(user.id, parts[3] ?? '')) throw new HttpError(404, 'No such call');
          return { ok: true };
      }
    }
    throw new HttpError(404, 'Not found');
  }

  const server = createServer((req, res) => {
    route(req)
      .then((data) => [200, data] as const)
      .catch((e: unknown) => {
        if (e instanceof HttpError || e instanceof CallError) return [e.status, { error: e.message }] as const;
        if (e instanceof z.ZodError) return [400, { error: e.issues[0] ? `${e.issues[0].path.join('.')}: ${e.issues[0].message}` : 'Bad request' }] as const;
        log(`error: ${e instanceof Error ? (e.stack ?? e.message) : 'unknown'}`);
        return [500, { error: 'Something went wrong' }] as const;
      })
      .then(([status, data]) => {
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(status === 413 && { connection: 'close' }) });
        res.end(JSON.stringify(data));
      });
  });
  server.requestTimeout = 15_000;
  return server;
}
