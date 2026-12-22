import type { Lang } from './types';

/** Bawab's lines, in Egyptian Arabic and English. */
type Line = Record<Lang, string>;
export const LINES = {
  greet: {
    ar: 'أهلاً وسهلاً! أنا بوّاب، مساعد آلي بالذكاء الاصطناعي، وبرد على التليفون بدل صاحبه. المكالمة مش بتتسجل، أنا بس بكتب ملخص. أقدر أساعد حضرتك في إيه؟',
    en: "Hi there! I'm Bawab, an automated AI assistant answering this phone for its owner. I don't record the call, I only write a short summary. How can I help?",
  },
  human: {
    ar: 'لا يا فندم، أنا مش بني آدم، أنا مساعد آلي. بس سامع حضرتك كويس وهوصّل الكلام. اتفضل.',
    en: "No, I'm not a person, I'm an automated assistant. I can hear you fine and I'll pass everything on. Go ahead.",
  },
  broker: {
    ar: 'شكراً لاتصال حضرتك. إحنا مش بنبيع ولا بنشتري، ومش مهتمين خالص. ياريت نشيل الرقم من عندكم. يومك سعيد!',
    en: "Thanks for calling. We're not selling, not buying, and not interested at all. Please take this number off your list. Have a good day!",
  },
  askService: {
    ar: 'تمام يا فندم. الأوردر ده من أنهي شركة أو أبلكيشن؟',
    en: 'Sure. Which company or app is the delivery from?',
  },
  askProof: {
    ar: 'تمام. قول لي رقم الأوردر، أو المبلغ المطلوب تحصيله، عشان أتأكد.',
    en: 'Got it. Please tell me the order number, or the amount to collect, so I can check it.',
  },
  proofFailed: {
    ar: 'معلش، البيانات دي مش متطابقة عندي. ممكن تراجع رقم الأوردر أو المبلغ وتقوله لي تاني؟',
    en: "Sorry, that doesn't match what I have. Could you check the order number or the amount and tell me again?",
  },
  unverified: {
    ar: 'معلش، مش قادر أأكد الأوردر ده، فمش هقدر أبعت العنوان. هبلّغ صاحب التليفون حالاً وهو يكلم حضرتك.',
    en: "Sorry, I can't confirm this order, so I can't share the address. I'll let the owner know right away and they'll get back to you.",
  },
  confirmed: {
    ar: 'مظبوط، الأوردر متأكد. تحب أبعت لك اللوكيشن على رقمك ده؟ ولو فيه أي مشكلة قول لي.',
    en: "That's right, the order is confirmed. Shall I send the location to this number? And tell me if there's any problem.",
  },
  pinSent: {
    ar: 'بعت لحضرتك اللوكيشن على رقمك. لو احتجت أي مساعدة قول لي وأنا أرن على صاحب الأوردر.',
    en: "I'm sending the location to your number now. If you need any help, tell me and I'll ring the owner.",
  },
  pinImpossible: {
    ar: 'مش قادر أبعت رسالة على الرقم ده. ثانية واحدة، هرن لك على صاحب الأوردر.',
    en: "I can't send a message to this number. One moment, I'll ring the owner for you.",
  },
  ringing: {
    ar: 'ولا يهمك. خليك معايا ثانية، برن لك على صاحب الأوردر دلوقتي.',
    en: "No problem. Stay with me a second, I'm ringing the owner now.",
  },
  askMessage: {
    ar: 'صاحب التليفون مش متاح دلوقتي، وهيكلم حضرتك بعدين. ممكن الاسم والموضوع؟',
    en: "The owner isn't available right now and will call you later. May I have your name and what it's about?",
  },
  messageTaken: {
    ar: 'تمام، وصلت الرسالة وهيكلم حضرتك في أقرب وقت. شكراً، مع السلامة!',
    en: "Got it, I'll pass that on and they'll call you as soon as they can. Thank you, goodbye!",
  },
  askMobile: {
    ar: 'تمام. ممكن تقول لي رقم الموبايل اللي أبعت عليه اللوكيشن؟',
    en: "Sure. Which mobile number should I send the location to?",
  },
  askCallback: {
    ar: 'تمام. رقم حضرتك مش ظاهر عندي، ممكن تقول لي الرقم اللي نكلمك عليه؟',
    en: "Got it. I can't see your number. Which number should the owner call you back on?",
  },
  unverifiedAsk: {
    ar: 'معلش، مش قادر أأكد الأوردر ده، فمش هقدر أبعت العنوان. قول لي رقم موبايلك وصاحب التليفون هيكلمك.',
    en: "Sorry, I can't confirm this order, so I can't share the address. Tell me your mobile number and the owner will call you.",
  },
  numberUnclear: {
    ar: 'معلش، الرقم مش واضح. ممكن تقوله تاني، رقم رقم؟',
    en: "Sorry, I didn't get that number. Could you say it again, one digit at a time?",
  },
  noNumber: {
    ar: 'ولا يهمك، هبلّغ صاحب التليفون باللي حضرتك قلته. مع السلامة!',
    en: "No problem, I'll pass on what you told me. Goodbye!",
  },
  bye: { ar: 'العفو يا فندم، مع السلامة!', en: "You're welcome. Goodbye!" },
} satisfies Record<string, Line>;

/** Read back before use: one misheard digit would send the pin to a stranger. */
export const confirmNumber = (lang: Lang, number: string) =>
  lang === 'ar' ? `الرقم ${number}، مظبوط كده؟` : `That's ${number}. Is that right?`;
