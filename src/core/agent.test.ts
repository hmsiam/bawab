import { describe, expect, it } from 'vitest';
import { proves, screen, startCall, step, toLedger } from './agent';
import { listen } from './listen';
import { isEgyptianMobile, toE164 } from './phone';
import type { Action, Context } from './types';

const ctx: Context = {
  pins: [{ id: 'home', label: 'Home', address: 'x', url: 'https://maps.example/x' }],
  expected: [
    { id: 'a', service: 'talabat', ref: '88412', amount: 245, pin: 'home' },
    { id: 'b', service: 'aramex', ref: 'AX-3391 7720', pin: 'home' },
    { id: 'c', service: 'breadfast', pin: 'home' },
  ],
};
function play(lines: string[], from = '01012345678', c = ctx) {
  let t = startCall(from);
  const actions: Action[] = [];
  const said = [t.say];
  for (const l of lines) {
    t = step(t.state, l, listen(l, t.state.lang), c);
    actions.push(...t.actions);
    said.push(t.say);
  }
  return { state: t.state, actions: actions.map((a) => a.type), raw: actions, said, last: t.say };
}

describe('numbers', () => {
  it.each([
    ['01012345678', '+201012345678'],
    ['+20 101 234 5678', '+201012345678'],
    ['00201012345678', '+201012345678'],
    ['٠١٠١٢٣٤٥٦٧٨', '+201012345678'],
    ['+20 (0)1012345678', '+201012345678'],
    ['0223456789', '+20223456789'],
    ['+447700900123', '+447700900123'],
    ['Private', null],
    ['19019', null],
  ])('%s', (raw, out) => expect(toE164(raw)).toBe(out));
  it('knows mobiles', () => {
    expect(isEgyptianMobile('+201512345678')).toBe(true);
    expect(isEgyptianMobile('+20223456789')).toBe(false);
  });
});

describe('who gets answered', () => {
  const o = { onDuty: true, contacts: new Set(['+201012345678']), blocked: new Set(['+201099999999']) };
  it('never answers contacts, however the number is written', () => {
    expect(screen('01012345678', o)).toBe('refuse');
    expect(screen('+20 10 1234 5678', o)).toBe('refuse');
  });
  it('answers unknown and withheld numbers', () => {
    expect(screen('01112345678', o)).toBe('answer');
    expect(screen('Private', o)).toBe('answer');
  });
  it('refuses blocked numbers, and everyone when off duty', () => {
    expect(screen('01099999999', o)).toBe('refuse');
    expect(screen('01112345678', { ...o, onDuty: false })).toBe('refuse');
  });
});

describe('disclosure', () => {
  it('says it is AI in both languages at once', () => {
    const g = startCall('01012345678').say;
    expect(g).toContain('مساعد آلي');
    expect(g).toContain('automated AI');
  });
  it('never claims to be human', () => {
    expect(play(['انت روبوت ولا بني ادم؟']).last).toContain('مش بني آدم');
    expect(play(['Are you a robot?']).last).toContain('not a person');
  });
});

describe('brokers', () => {
  it.each(['مع حضرتك من شركة تسويق عقاري، عندنا كمبوند جديد', 'Hi, calling about a new compound with great units', 'عندك شقة للبيع؟'])(
    'declines: %s',
    (l) => {
      const r = play([l]);
      expect(r.actions).toEqual(['end_call']);
      expect(r.state.outcome).toBe('declined');
    },
  );
  it('uses the owner’s wording', () => {
    expect(play(['عندنا وحدات في التجمع']).last).toContain('مش بنبيع ولا بنشتري، ومش مهتمين خالص');
  });
  it('does not mistake a courier at an apartment for a broker', () => {
    expect(play(['انا مندوب طلبات، الشقة رقم كام؟']).state.kind).toBe('delivery');
    expect(play(['معايا طرد، الشقة الدور الكام؟']).state.kind).toBe('delivery');
    expect(play(['مندوب مبيعات، عندنا كمبوند جديد']).state.kind).toBe('broker');
  });
});

describe('deliveries', () => {
  it('Arabic: company, proof, then pin', () => {
    const r = play(['معاك اوردر لحضرتك', 'من طلبات', 'رقم ٨٨٤١٢', 'اه ابعت اللوكيشن']);
    expect(r.actions).toEqual(['send_pin']);
    expect(r.raw[0]).toMatchObject({ pin: 'home', to: '+201012345678', expected: 'a' });
  });
  it('English in one breath', () => {
    expect(play(['Talabat order 88412, what is the location?']).actions).toEqual(['send_pin']);
  });
  it('accepts last four digits and the cash amount', () => {
    expect(play(['Aramex shipment', '7720', 'send location']).actions).toEqual(['send_pin']);
    expect(play(['طلبات', '245 جنيه', 'العنوان فين']).actions).toEqual(['send_pin']);
  });
  it('rings the owner when a confirmed driver has a problem', () => {
    expect(play(['Talabat 88412 location please', "I can't find the building"]).actions).toEqual(['send_pin', 'ring_owner']);
  });
  it('rings when an expected courier needs help before proving the order', () => {
    expect(play(['انا من طلبات ومش لاقي العمارة']).actions).toEqual(['ring_owner']);
  });
  it('rings instead of failing silently when the pin cannot be texted', () => {
    expect(play(['Talabat 88412 location'], undefined, { ...ctx, pins: [] }).actions).toEqual(['ring_owner']);
  });
  it('accepts a polite no', () => {
    expect(play(['Talabat 88412', 'No thanks']).actions).toEqual(['end_call']);
    expect(play(['طلبات 88412', 'لا شكرا']).actions).toEqual(['end_call']);
  });
});

describe('the address is protected', () => {
  const never = (lines: string[]) => expect(play(lines).actions).not.toContain('send_pin');
  it('company name alone is not enough', () => never(['Talabat, send me the location', 'just send the address', 'location now']));
  it('wrong numbers', () => never(['Talabat', '11111', '22222', '88412']));
  it('right number, wrong company', () => never(['FedEx 88412 location', '88412 location', 'location']));
  it('reading out many numbers', () => never(['Talabat 1 2 3 88412 location']));
  it('short fragments of the order number', () => never(['Talabat 12 location', '412 location']));
  it('orders saved with no proof', () => never(['Breadfast location', '100 location']));
  it('switching company does not reset the attempts', () => {
    const r = play(['Talabat', '11111', 'FedEx 22222', 'Talabat 88412 location']);
    expect(r.actions).toEqual(['end_call']);
  });
  it('gives the same answer whether or not an order exists', () => {
    expect(play(['Talabat']).last).toBe(play(['DHL']).last);
  });
  it('strangers cannot ring the owner by claiming a problem', () => {
    expect(play(['DHL driver, big problem, help']).actions).toEqual([]);
  });
  it('never speaks an order detail first', () => {
    const all = play(['Talabat', '11111', '22222']).said.join(' ');
    expect(all).not.toMatch(/88412|245/);
  });
});

describe('hidden caller number', () => {
  const OWN = '01055555555';
  const go = (lines: string[], from = 'Private') => play(lines, from);
  it('treats the diverting phone’s own number as hidden', () => {
    expect(startCall(OWN, '+20 105 555 5555').state.from).toBeNull();
    expect(startCall('01012345678', OWN).state.from).toBe('+201012345678');
  });
  it('asks, reads back, then sends the pin', () => {
    const r = go(['طلبات 88412 ابعت اللوكيشن', '٠١٠ ١٢٣٤ ٥٦٧٨', 'ايوه صح']);
    expect(r.said[2]).toContain('010 1234 5678');
    expect(r.raw).toEqual([{ type: 'send_pin', pin: 'home', expected: 'a', to: '+201012345678' }]);
  });
  it('sends nothing before the caller confirms', () => {
    expect(go(['Talabat 88412 location', '01012345678']).actions).toEqual([]);
    expect(go(['Talabat 88412 location', '01012345678', 'no, wrong']).actions).toEqual([]);
    expect(go(['Talabat 88412 location', '01012345678', 'مش صح']).actions).toEqual([]);
  });
  it('uses the corrected number', () => {
    const r = go(['Talabat 88412 location', '01012345678', 'no, 01112345678', 'yes']);
    expect(r.raw).toMatchObject([{ to: '+201112345678' }]);
  });
  it('reads back a number offered early instead of asking again', () => {
    expect(go(['Talabat 88412 location, my mobile is 010 1234 5678']).last).toContain('010 1234 5678');
  });
  it('a phone number never proves an order', () => {
    const c = { ...ctx, expected: [{ id: 'z', service: 'talabat', ref: '99995678', pin: 'home' }] };
    expect(play(['Talabat location', '010 1234 5678', 'yes', 'location'], 'Private', c).actions).not.toContain('send_pin');
  });
  it('giving a number does not get an unproven caller the pin', () => {
    const r = go(['Talabat location', '11111', '22222', '01012345678', 'yes', 'location']);
    expect(r.actions).toEqual(['end_call']);
    expect(toLedger(r.state, '1', 0, false)).toMatchObject({ outcome: 'unverified', number: '+201012345678', numberClaimed: true });
  });
  it('a landline caller is asked for a mobile', () => {
    expect(go(['Talabat 88412 location', '01012345678', 'yes'], '0223456789').actions).toEqual(['send_pin']);
    expect(go(['Talabat 88412 location', '02 2345 6789', 'yes']).actions).not.toContain('send_pin');
  });
  it('does not offer to text a landline given early', () => {
    expect(go(['Talabat 88412 location, call me on 02 2345 6789']).last).toContain('Which mobile');
  });
  it('rings the owner when a proven driver’s number stays unclear', () => {
    expect(go(['Talabat 88412 location', 'umm', 'what']).actions).toEqual(['ring_owner']);
  });
  it('takes a callback number for messages, landlines included', () => {
    const r = go(['السلام عليكم', 'انا احمد من البنك', '02 2345 6789', 'مظبوط']);
    expect(toLedger(r.state, '1', 0, false)).toMatchObject({ outcome: 'message', number: '+20223456789' });
  });
  it('keeps digits and yes/no out of the summary', () => {
    const r = go(['السلام عليكم', 'انا احمد من البنك', '02 2345 6789', 'مظبوط']);
    expect(toLedger(r.state, '1', 0, false).wants).toBe('السلام عليكم · انا احمد من البنك');
  });
  it('accepts a refusal', () => {
    const r = go(['Hello', 'This is Omar', 'no thanks']);
    expect(r.actions).toEqual(['end_call']);
    expect(toLedger(r.state, '1', 0, false).number).toBeNull();
  });
  it('never asks brokers for a number', () => {
    expect(go(['عندنا كمبوند جديد']).actions).toEqual(['end_call']);
  });
  it('does not ask when the network shows the number', () => {
    expect(play(['Hello', 'This is Omar']).actions).toEqual(['end_call']);
  });
});

it('a driver who says hello first is still a driver', () => {
  expect(play(['الو', 'معايا اوردر من طلبات', '88412', 'ابعت اللوكيشن']).actions).toEqual(['send_pin']);
});

describe('proves', () => {
  it('needs something to compare', () => {
    expect(proves({ id: 'x', service: 'noon', pin: 'home' }, ['0'])).toBe(false);
    expect(proves({ id: 'x', service: 'noon', pin: 'home', ref: 'abc' }, ['0'])).toBe(false);
  });
  it('reads thousands separators', () => {
    expect(proves({ id: 'x', service: 'noon', pin: 'home', amount: 1250 }, ['1,250'])).toBe(true);
  });
});

describe('ledger', () => {
  it('takes a message and leaves it open', () => {
    const r = play(['السلام عليكم', 'انا احمد من البنك بخصوص الكارت']);
    const row = toLedger(r.state, '1', 0, false);
    expect(row).toMatchObject({ who: 'Unknown caller', status: 'open', outcome: 'message' });
    expect(row.wants).toContain('البنك');
  });
  it('flags urgent callers', () => {
    expect(toLedger(play(['This is the hospital, it is urgent']).state, '1', 0, false).urgent).toBe(true);
  });
  it('records number and service', () => {
    const row = toLedger(play(['Talabat 88412 location']).state, '1', 0, false);
    expect(row).toMatchObject({ number: '+201012345678', service: 'Talabat', status: 'done' });
  });
});
