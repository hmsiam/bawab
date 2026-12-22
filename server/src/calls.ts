import { randomUUID } from 'node:crypto';
import { pinFailed, screen, startCall, step, toLedger } from '../../src/core/agent';
import { toE164 } from '../../src/core/phone';
import { LINES } from '../../src/core/script';
import type { CallState, Context, Lang, Pin } from '../../src/core/types';
import type { Call, Db } from './db';
import type { Understanding } from './understand';

/** What the phone line must do next. Addresses never appear here. */
export type Reply = {
  answer: boolean;
  say: string;
  lang: Lang;
  then: 'listen' | 'hang_up' | 'ring_owner';
  owner?: string;
  reason?: string;
  /** Spoken if the owner does not pick up. */
  ifUnanswered?: string;
};

export interface Messenger {
  sendPin(to: string, pin: Pin): Promise<void>;
}

const DAY = 24 * 3600_000;
const MAX_FAILURES_A_DAY = 10;
const MAX_TURNS = 30;
const RING_MS = 60_000;
export const IDLE_MS = 5 * 60_000;
const REFUSE: Reply = { answer: false, say: '', lang: 'ar', then: 'hang_up' };

export class CallError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export class Calls {
  private queues = new Map<string, Promise<unknown>>();
  constructor(
    private db: Db,
    private mind: Understanding,
    private messenger: Messenger,
    private now: () => number = Date.now,
  ) {}

  /** Turns of one call never overlap, even when the phone line retries. */
  private inOrder<T>(id: string, f: () => Promise<T>): Promise<T> {
    const p = (this.queues.get(id) ?? Promise.resolve()).then(f, f);
    const settled = p.catch(() => {});
    this.queues.set(id, settled);
    void settled.then(() => { if (this.queues.get(id) === settled) this.queues.delete(id); });
    return p;
  }

  start(id: string, from: string, divertedBy?: string): Promise<Reply> {
    return this.inOrder(id, async () => {
      const seen = this.db.call(id);
      if (seen) {
        if (seen.turn > 0) throw new CallError(409, 'This call has already started');
        return JSON.parse(seen.reply) as Reply;
      }

      // Some operators send no diverting number and show it as the caller instead.
      const diverted = toE164(divertedBy ?? '');
      const shown = toE164(from);
      const user = this.db.userByPhone(diverted ?? shown ?? '');
      if (!user) return REFUSE;
      // We are ringing this owner right now: this is our own call bouncing back.
      if (this.db.isRinging(user.id, this.now())) return REFUSE;

      const caller = shown === user.phone ? null : shown;
      const contacts = new Set(caller && this.db.isContact(user.id, caller) ? [caller] : []);
      const verdict = screen(caller ?? '', { onDuty: user.settings.onDuty, contacts, blocked: new Set(user.settings.blocked) });
      if (verdict === 'refuse') return REFUSE;

      const t = startCall(from, user.phone);
      const reply: Reply = { answer: true, say: t.say, lang: 'ar', then: 'listen' };
      this.db.saveCall({ id, userId: user.id, state: t.state, turn: 0, reply: JSON.stringify(reply), updated: this.now() });
      return reply;
    });
  }

  turn(id: string, turn: number, text: string): Promise<Reply> {
    return this.inOrder(id, async () => {
      const call = this.db.call(id);
      if (!call) throw new CallError(404, 'Unknown call');
      if (turn === call.turn && turn > 0) return JSON.parse(call.reply) as Reply; // retried by the phone line
      if (call.filed || call.state.stage === 'done') throw new CallError(409, 'This call has ended');
      if (turn !== call.turn + 1) throw new CallError(409, `Expected turn ${call.turn + 1}`);
      const user = this.db.userById(call.userId);
      if (!user) throw new CallError(404, 'Unknown call');

      const last = JSON.parse(call.reply) as Reply;
      const heard = await this.mind.hear(text, call.state.lang, last.say);

      const { expected, pins } = user.settings;
      // Too many wrong order numbers today: nobody new can prove an order until it cools down.
      const locked = !call.state.expected && this.db.failuresSince(user.id, this.now() - DAY) >= MAX_FAILURES_A_DAY;
      const ctx: Context = { pins, expected: locked ? [] : expected };

      let t = step(call.state, text, heard, ctx);
      this.db.addFailures(user.id, t.state.failedProofs - call.state.failedProofs, this.now());

      const send = t.actions.find((a) => a.type === 'send_pin');
      if (send) {
        try {
          await this.messenger.sendPin(send.to, pins.find((p) => p.id === send.pin)!);
        } catch {
          t = pinFailed(t.state);
        }
      }
      if (turn >= MAX_TURNS && t.state.stage !== 'done') {
        t = { state: { ...t.state, stage: 'done' }, say: LINES.messageTaken[t.state.lang], actions: [{ type: 'end_call' }] };
      }

      const ring = t.actions.find((a) => a.type === 'ring_owner');
      if (ring) this.db.startRinging(user.id, this.now() + RING_MS);
      const reply: Reply = {
        answer: true,
        say: t.say,
        lang: t.state.lang,
        then: ring ? 'ring_owner' : t.state.stage === 'done' ? 'hang_up' : 'listen',
        ...(ring && { owner: user.phone, reason: ring.reason, ifUnanswered: LINES.messageTaken[t.state.lang] }),
      };
      this.db.saveCall({ id, userId: user.id, state: t.state, turn, reply: JSON.stringify(reply), updated: this.now() });
      // Filed after the reply so the caller never waits for the summary.
      if (t.state.stage === 'done') void this.end(id).catch(() => {});
      return reply;
    });
  }

  /** Caller hung up, or the call finished. Safe to repeat. */
  end(id: string): Promise<void> {
    return this.inOrder(id, async () => {
      const call = this.db.call(id);
      if (!call || call.filed) return;
      await this.fileCall(call);
    });
  }

  private async fileCall(call: Call) {
    const row = toLedger(call.state, randomUUID(), this.now(), false);
    if (wantsSummary(call.state)) {
      const summary = await this.mind.summarise(call.state.heard);
      if (summary) row.wants = summary;
    }
    if (this.db.userById(call.userId)) this.db.file(call, row);
  }

  /** Files calls whose hang-up never arrived, including those cut off by a restart. */
  async sweep() {
    await Promise.all(this.db.unfiledBefore(this.now() - IDLE_MS).map((id) => this.end(id)));
    this.db.forget(this.now() - 3600_000);
  }
}

const wantsSummary = (s: CallState) => s.outcome === 'message' && !s.expected && s.heard.some(Boolean);
