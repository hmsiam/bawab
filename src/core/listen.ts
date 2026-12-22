import { latinDigits } from './phone';
import { SERVICES } from './services';
import type { Heard, Lang } from './types';

/**
 * Offline listener used by the in-app test call. On live calls a language model
 * produces the same `Heard` shape; the rules in `agent.ts` stay in charge.
 */
export function listen(text: string, previous: Lang = 'ar'): Heard {
  const t = latinDigits(text)
    .replace(/[\u064b-\u0652\u0640]/g, '') // vowel marks, tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .toLowerCase();
  const has = (re: RegExp) => re.test(t);
  const arabic = (t.match(/[\u0600-\u06ff]/g) ?? []).length;
  const latin = (t.match(/[a-z]/g) ?? []).length;
  const lang: Lang = arabic === latin ? previous : arabic > latin ? 'ar' : 'en';

  const service = SERVICES.find((s) => s.match.test(t))?.id;
  const pitch = has(
    /real estate|property|properties|compound|broker|invest|resale|for sale|عقار|كمبوند|استثمار|سمسار|تسويق|مشروع جديد|مقدم|تقسيط|للبيع|للايجار/,
  );
  const home = has(/apartment|villa|\bunits?\b|\bflat\b|شق[ةه]|شقق|فيلا|وحد[ةه]|وحدات/);
  const delivery =
    !!service ||
    has(/deliver|courier|package|parcel|shipment|driver|\border\b|اوردر|توصيل|دليفري|شحن[ةه]|طرد|مندوب|الطلب/);
  // A courier asking for the flat number is not a broker, unless they are also pitching.
  const broker = pitch || (home && !delivery);
  const asksLocation = has(/location|address|where (are|is)|directions|\bpin\b|لوكيشن|عنوان|العنوان|مكانك|فين|الموقع/);
  const needsHelp = has(
    /problem|issue|help|lost|can'?t find|cannot find|wrong|damaged|closed|nobody|no one|مشكل[ةه]|مش لاقي|مش عارف|تايه|ساعد|محدش|مقفول|غلط|مكسور/,
  );
  return {
    lang,
    kind: service || (delivery && !broker) ? 'delivery' : broker ? 'broker' : null,
    service,
    numbers: t.match(/\d+(?:[.,]\d+)?/g) ?? [],
    asksLocation,
    needsHelp,
    urgent: has(/urgent|emergency|hospital|accident|ضروري|طارئ|طوارئ|مستشفي|حادث/),
    asksIfHuman: has(/human|robot|real person|are you (a |an )?(ai|bot|machine)|انت مين|مين معايا|روبوت|بني ادم|انسان|حقيقي/),
    goodbye: has(/\bbye\b|goodbye|that'?s all|مع السلام[ةه]|خلاص كد[ةه]|سلام$/),
  };
}
