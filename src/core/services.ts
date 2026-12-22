// \b is ASCII-only in JavaScript, so Arabic words use explicit letter edges.
export type Service = { id: string; name: string; ar: string; match: RegExp };

export const SERVICES: Service[] = [
  { id: 'talabat', name: 'Talabat', ar: 'طلبات', match: /talabat|(?<![\u0621-\u064a])طلبات(?![\u0621-\u064a])/i },
  { id: 'breadfast', name: 'Breadfast', ar: 'بريدفاست', match: /bread\s?fast|بري?د\s?فاست/i },
  { id: 'aramex', name: 'Aramex', ar: 'أرامكس', match: /aram[ae]?x|[اأ]رام[يا]?كس/i },
  { id: 'fedex', name: 'FedEx', ar: 'فيديكس', match: /fed\s?ex|في?د\s?[يا]?كس/i },
  { id: 'amazon', name: 'Amazon', ar: 'أمازون', match: /amazon|[اأ]مازون/i },
  { id: 'noon', name: 'Noon', ar: 'نون', match: /\bnoon\b|(?<![\u0621-\u064a])نون(?![\u0621-\u064a])/i },
  { id: 'bosta', name: 'Bosta', ar: 'بوسطة', match: /\bbosta\b|بوسط[ةه]/i },
  { id: 'dhl', name: 'DHL', ar: 'دي إتش إل', match: /\bdhl\b|دي\s?[اإ]تش\s?[اإ]ل/i },
];

export const serviceById = (id?: string) => SERVICES.find((s) => s.id === id);
