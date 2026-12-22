/** Egyptian-first phone number handling. Everything is compared in E.164. */
export function latinDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function toE164(raw: string): string | null {
  const s = latinDigits(raw).replace(/[^\d+]/g, '');
  let e: string;
  if (s.startsWith('+')) e = s;
  else if (s.startsWith('00')) e = '+' + s.slice(2);
  else if (s.startsWith('20') && s.length >= 11) e = '+' + s;
  else if (s.startsWith('0')) e = '+20' + s.slice(1);
  else return null; // short codes and withheld numbers
  // People often write +20 (0)10...
  e = e.replace(/^\+200/, '+20');
  return /^\+[1-9]\d{7,14}$/.test(e) ? e : null;
}

/** Only mobiles can receive the pin by SMS or WhatsApp. */
export function isEgyptianMobile(e164: string | null): boolean {
  return !!e164 && /^\+201[0125]\d{8}$/.test(e164);
}

const MOBILE = /(?<!\d)(?:(?:\+|00)?20[\s-]*0?|0)1[0125](?:[\s-]*\d){8}(?![\s-]*\d)/;
const LANDLINE = /(?<!\d)0[2-9](?:[\s-]*\d){7,8}(?![\s-]*\d)/;

/** Finds an Egyptian number in speech, where digits often arrive in groups: "010 1234 5678". */
export function spokenPhone(text: string): { phone: string; rest: string } | null {
  const t = latinDigits(text);
  const m = MOBILE.exec(t) ?? LANDLINE.exec(t);
  const phone = m && toE164(m[0]);
  return m && phone ? { phone, rest: t.replace(m[0], ' ') } : null;
}

/** Grouped so it can be read back clearly: 010 1234 5678. */
export function readable(e164: string): string {
  const local = e164.replace(/^\+20/, '0');
  return isEgyptianMobile(e164) ? `${local.slice(0, 3)} ${local.slice(3, 7)} ${local.slice(7)}` : local;
}
