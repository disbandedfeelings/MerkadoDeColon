// English, or English with Cebuano flavour.
export type Lang = 'en' | 'ceb';

const STRINGS: Record<string, { en: string; ceb: string }> = {
  cash: { en: 'Cash', ceb: 'Kwarta' },
  shop: { en: 'Shop', ceb: 'Tindahan' },
  menu: { en: 'Menu', ceb: 'Menu' },
  index: { en: 'Index', ceb: 'Listahan' },
  puwesto: { en: 'Puwesto', ceb: 'Puwesto' },
  settings: { en: 'Settings', ceb: 'Settings' },
  grocery: { en: 'Grocery', ceb: 'Merkado' },
  home: { en: 'Home', ceb: 'Balay' },
  tindahan: { en: 'Shop', ceb: 'Tindahan' },
  back: { en: 'Puwesto', ceb: 'Balik Puwesto' },
  close: { en: 'Close', ceb: 'Sirado' },
  buy: { en: 'Buy', ceb: 'Palit' },
  open: { en: '[System] Merkado is open!', ceb: '[System] Abli na ang Merkado!' },
  closing: { en: '[System] Restaurant closes in 1 minute!', ceb: '[System] Restaurant closes in 1 minute! (Hapit na magsira!)' },
  restocked: { en: 'Shop has Restocked!', ceb: 'Shop has Restocked! (Bag-o na ang stock!)' },
  hungry: { en: 'Gutom na ko!', ceb: 'Gutom na ko!' },
  thanks: { en: 'Salamat!', ceb: 'Salamat kaayo!' },
  lami: { en: 'Lami!', ceb: 'Lami kaayo!' },
  day: { en: 'Day', ceb: 'Adlaw' },
  served: { en: 'Served', ceb: 'Na-serve' },
  tickets: { en: 'Tickets', ceb: 'Mga Order' },
  customize: { en: 'CUSTOMIZE', ceb: 'CUSTOMIZE' },
  remove: { en: 'Remove', ceb: 'Kuhaa' },
  stock: { en: 'Stock', ceb: 'Stock' },
  level: { en: 'Level', ceb: 'Lebel' },
  welcome: { en: 'Welcome to Merkado de Colon', ceb: 'Maayong gabii sa Merkado de Colon' },
};

export function t(key: string, lang: Lang): string {
  const s = STRINGS[key];
  if (!s) return key;
  return s[lang];
}

export const BUBBLES = {
  hungry: 'Gutom na ko!',
  sneaky: '👀',
  sorry: 'Pasensya na!',
  yum: 'Lami!',
  wait: 'Dugay pa?',
  noSeat: 'Walay lingkoranan...',
};
