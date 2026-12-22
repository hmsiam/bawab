export type Lang = 'ar' | 'en';
export type Kind = 'broker' | 'delivery' | 'message';

export type Expected = {
  id: string;
  service: string; // Service.id
  /** Order or tracking number as printed. */
  ref?: string;
  /** Cash to collect, in EGP. */
  amount?: number;
  /** Which saved pin to send. */
  pin: string;
  note?: string;
};

export type Pin = { id: string; label: string; address: string; url: string };

/** What the caller's words mean. A model fills this on real calls; rules fill it offline. */
export type Heard = {
  lang: Lang;
  kind: Kind | null;
  service?: string;
  /** Every number the caller said, as digit strings. */
  numbers: string[];
  asksLocation: boolean;
  needsHelp: boolean;
  urgent: boolean;
  asksIfHuman: boolean;
  goodbye: boolean;
  yes: boolean;
  no: boolean;
  /** A phone number the caller said, kept out of `numbers`. */
  phone?: string;
};

export type Action =
  | { type: 'send_pin'; pin: string; expected: string; to: string }
  | { type: 'ring_owner'; reason: string }
  | { type: 'end_call' };

export type Outcome = 'declined' | 'pin_sent' | 'rang_you' | 'message' | 'unverified';

export type CallState = {
  /** Number shown by the network. Null when hidden or replaced by the diverting phone's own. */
  from: string | null;
  /** Number the caller said and confirmed. Not proof of who they are. */
  claimed?: string;
  /** Said but not confirmed yet. */
  pending?: string;
  /** Why we are asking for a number. */
  numberFor?: 'pin' | 'callback';
  failedNumbers: number;
  lang: Lang;
  stage: 'greet' | 'need_service' | 'need_proof' | 'cleared' | 'message' | 'need_number' | 'confirm_number' | 'done';
  kind: Kind | null;
  service?: string;
  expected?: string;
  failedProofs: number;
  pinSent: boolean;
  rang: boolean;
  urgent: boolean;
  outcome: Outcome;
  heard: string[];
};

export type Context = { expected: Expected[]; pins: Pin[] };
export type Turn = { state: CallState; say: string; actions: Action[] };

/** One row in the ledger: number, who, what they want, service. */
export type LedgerRow = {
  id: string;
  at: number;
  number: string | null;
  /** True when the caller gave the number themselves. */
  numberClaimed?: boolean;
  who: string;
  wants: string;
  service: string;
  outcome: Outcome;
  urgent: boolean;
  status: 'open' | 'done';
  test: boolean;
};
