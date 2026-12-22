import { isEgyptianMobile, latinDigits, readable, toE164 } from './phone';
import { confirmNumber, LINES } from './script';
import { serviceById } from './services';
import type { Action, CallState, Context, Expected, Heard, LedgerRow, Turn } from './types';

/**
 * Who gets through. The operator diverts every missed call, contacts included,
 * so contacts are refused here and the caller just hears an unanswered phone.
 */
export function screen(
  from: string,
  opts: { onDuty: boolean; contacts: Set<string>; blocked: Set<string> },
): 'answer' | 'refuse' {
  if (!opts.onDuty) return 'refuse';
  const n = toE164(from);
  if (n && (opts.contacts.has(n) || opts.blocked.has(n))) return 'refuse';
  return 'answer';
}

const MAX_FAILED_PROOFS = 2;
const MAX_FAILED_NUMBERS = 2;

/**
 * Some operators replace the caller's number with the diverting phone's own.
 * That is the owner, not the caller, so it counts as hidden.
 */
export function startCall(from: string, owner?: string): Turn {
  const shown = toE164(from);
  return {
    state: {
      from: shown && shown !== toE164(owner ?? '') ? shown : null,
      failedNumbers: 0,
      lang: 'ar',
      stage: 'greet',
      kind: null,
      failedProofs: 0,
      pinSent: false,
      rang: false,
      urgent: false,
      outcome: 'message',
      heard: [],
    },
    say: LINES.greet.ar + '\n' + LINES.greet.en,
    actions: [],
  };
}

const alnum = (s: string) => latinDigits(s).replace(/[^0-9]/g, '');

/** Full order number, or its last 4+ digits, or the exact cash amount. */
export function proves(e: Expected, numbers: string[]): boolean {
  // Someone reading out a list of numbers is guessing.
  if (numbers.length === 0 || numbers.length > 2) return false;
  const ref = e.ref ? alnum(e.ref) : '';
  return numbers.some((n) => {
    const digits = alnum(n);
    if (ref.length >= 3 && digits === ref) return true;
    if (ref.length > 4 && digits.length >= 4 && ref.endsWith(digits)) return true;
    return e.amount !== undefined && Number(n.replace(',', '')) === e.amount;
  });
}

/** One caller sentence in, one Bawab sentence out, plus what the phone must do. */
export function step(prev: CallState, text: string, heard: Heard, ctx: Context): Turn {
  const s: CallState = {
    ...prev,
    lang: heard.lang,
    heard: [...prev.heard, text.trim()],
    urgent: prev.urgent || heard.urgent,
  };
  const line = (k: keyof typeof LINES) => LINES[k][s.lang];
  const turn = (say: string, actions: Action[] = []): Turn => ({ state: s, say, actions });
  const finish = (say: string): Turn => {
    s.stage = 'done';
    return turn(say, [{ type: 'end_call' }]);
  };
  if (prev.stage === 'done') return { state: prev, say: '', actions: [] };

  if (heard.asksIfHuman && !heard.kind) return turn(line('human'));

  if (!s.from && heard.phone) s.pending = heard.phone;
  if (prev.stage === 'need_number' || prev.stage === 'confirm_number') return collectNumber();

  const kind = s.kind === 'delivery' ? 'delivery' : (heard.kind ?? s.kind);
  if (kind === 'broker') {
    s.kind = 'broker';
    s.outcome = 'declined';
    return finish(line('broker'));
  }
  if (kind === 'delivery') {
    s.kind = 'delivery';
    return delivery();
  }

  // Everyone else leaves a message.
  s.kind = 'message';
  if (heard.goodbye) return finish(line('messageTaken'));
  if (prev.stage === 'message') return s.from ? finish(line('messageTaken')) : askNumber('callback', 'askCallback');
  s.stage = 'message';
  return turn(line('askMessage'));

  function delivery(): Turn {
    const cleared = ctx.expected.find((e) => e.id === s.expected);
    if (cleared) return afterClearance(cleared, false);

    // A new company name restarts nothing: failed attempts still count.
    if (heard.service) s.service = heard.service;
    if (!s.service) {
      if (s.stage === 'need_service') return unverified();
      s.stage = 'need_service';
      return turn(line('askService'));
    }

    const candidates = ctx.expected.filter((e) => e.service === s.service);
    const match = candidates.find((e) => proves(e, heard.numbers));
    if (match) {
      s.expected = match.id;
      s.stage = 'cleared';
      return afterClearance(match, true);
    }
    // A courier we really are waiting for may ring the owner, but never gets the pin unproven.
    if (heard.needsHelp && candidates.length > 0) return ring();
    if (s.stage === 'need_proof') {
      s.failedProofs++;
      if (s.failedProofs >= MAX_FAILED_PROOFS) return unverified();
      return turn(line('proofFailed'));
    }
    if (heard.numbers.length > 0) s.failedProofs++;
    s.stage = 'need_proof';
    // Same question whether or not an order exists, so callers learn nothing.
    return turn(line('askProof'));
  }

  function afterClearance(e: Expected, justCleared: boolean): Turn {
    if (heard.needsHelp) return ring();
    if (heard.goodbye) return finish(line('bye'));
    if (s.pinSent) return finish(line('bye'));
    if (justCleared && !heard.asksLocation) {
      s.outcome = 'message';
      return turn(line('confirmed'));
    }
    if (!heard.asksLocation && refuses(text)) return finish(line('bye'));
    return sendPin(e);
  }

  function sendPin(e: Expected): Turn {
    const pin = ctx.pins.find((p) => p.id === e.pin);
    if (!pin) return ring('pinImpossible');
    const to = s.claimed ?? s.from;
    if (!to || !isEgyptianMobile(to)) return askNumber('pin', 'askMobile');
    s.pinSent = true;
    s.outcome = 'pin_sent';
    return turn(line('pinSent'), [{ type: 'send_pin', pin: pin.id, expected: e.id, to }]);
  }

  function ring(say: 'ringing' | 'pinImpossible' = 'ringing'): Turn {
    s.rang = true;
    if (s.heard.at(-1) !== text.trim()) s.heard = [...s.heard, text.trim()];
    s.outcome = 'rang_you';
    s.stage = 'done';
    const name = serviceById(s.service)?.name ?? 'Delivery';
    return turn(line(say), [{ type: 'ring_owner', reason: `${name}: ${text.trim()}` }]);
  }

  function unverified(): Turn {
    s.outcome = 'unverified';
    return s.from ? finish(line('unverified')) : askNumber('callback', 'unverifiedAsk');
  }

  function askNumber(why: 'pin' | 'callback', ask: keyof typeof LINES): Turn {
    s.numberFor = why;
    if (s.pending && (why === 'callback' || isEgyptianMobile(s.pending))) return readBack(s.pending);
    s.stage = 'need_number';
    return turn(line(ask));
  }

  function readBack(n: string): Turn {
    s.stage = 'confirm_number';
    s.pending = n;
    return turn(confirmNumber(s.lang, readable(n)));
  }

  function collectNumber(): Turn {
    // Digits and yes/no are not what the caller wanted, so they stay out of the summary.
    s.heard = prev.heard;
    const forPin = s.numberFor === 'pin';
    if (!forPin && heard.kind === 'broker') {
      s.kind = 'broker';
      s.outcome = 'declined';
      return finish(line('broker'));
    }
    // A landline can take a call back but not a pin.
    const heardUsable = !!heard.phone && (!forPin || isEgyptianMobile(heard.phone));
    if (heardUsable && heard.phone !== prev.pending) return readBack(heard.phone!);
    if (prev.stage === 'confirm_number' && prev.pending && (heard.yes || heard.phone === prev.pending) && !heard.no) {
      const usable = !forPin || isEgyptianMobile(prev.pending);
      if (usable) {
        s.claimed = prev.pending;
        s.pending = undefined;
        if (!forPin) return finish(line('messageTaken'));
        s.stage = 'cleared';
        const e = ctx.expected.find((x) => x.id === s.expected);
        return e ? sendPin(e) : ring('pinImpossible');
      }
    }
    if (forPin && heard.needsHelp && !(prev.stage === 'confirm_number' && heard.no)) return ring();
    if (heard.goodbye || (prev.stage === 'need_number' && heard.no && !heard.phone)) {
      return forPin ? finish(line('bye')) : finish(line('noNumber'));
    }
    s.pending = undefined;
    s.stage = 'need_number';
    s.failedNumbers++;
    if (s.failedNumbers >= MAX_FAILED_NUMBERS) return forPin ? ring('pinImpossible') : finish(line('noNumber'));
    return turn(line('numberUnclear'));
  }
}

/** The message could not be sent after all: never claim it was, ring the owner instead. */
export function pinFailed(state: CallState): Turn {
  const s: CallState = { ...state, stage: 'done', pinSent: false, rang: true, outcome: 'rang_you' };
  const name = serviceById(s.service)?.name ?? 'Delivery';
  return {
    state: { ...s, heard: [...s.heard, 'the location could not be sent'] },
    say: LINES.pinImpossible[s.lang],
    actions: [{ type: 'ring_owner', reason: `${name}: the location could not be sent` }],
  };
}

const refuses = (t: string) => /^\s*(no\b|nope|لا(?![\u0621-\u064a])|مش محتاج|شكر)/i.test(t);

const WHO = { broker: 'Real estate broker', delivery: 'Delivery driver', message: 'Unknown caller' };

export function toLedger(s: CallState, id: string, at: number, test: boolean): LedgerRow {
  const service = serviceById(s.service)?.name;
  const last = s.heard.filter(Boolean).slice(-2).join(' · ');
  const wants =
    s.outcome === 'declined'
      ? 'Pitching property. Told not interested.'
      : s.outcome === 'pin_sent'
        ? 'Order confirmed. Location sent.'
        : s.outcome === 'unverified'
          ? "Asked about a delivery I couldn't confirm. No address given."
          : s.outcome === 'rang_you'
            ? `Needs help: ${s.heard.at(-1)}`
            : s.expected
              ? 'Order confirmed. No location needed.'
              : last || 'Hung up without saying anything.';
  return {
    id,
    at,
    number: s.from ?? s.claimed ?? null,
    numberClaimed: !s.from && !!s.claimed,
    who: s.kind ? WHO[s.kind] : 'Unknown caller',
    wants,
    service: service ?? (s.kind === 'broker' ? 'Real estate' : 'None'),
    outcome: s.outcome,
    urgent: s.urgent,
    status: s.outcome === 'declined' || s.outcome === 'pin_sent' ? 'done' : 'open',
    test,
  };
}
