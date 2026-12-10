// Render-only flavour for the street view: stall and shop names, passer-by names and the
// look (clothes, hair, hat) of each character variant. Pure and deterministic: the same
// stall or variant always gets the same name and outfit. Never touches the sim's RNG.
import { FIRST_NAMES } from '../../data/names';
import { OUTFITS, SKINS } from '../sprites';

/** Small integer hash (xorshift-multiply), stable across platforms. */
export function hashInt(...xs: number[]): number {
  let h = 0x9e3779b9;
  for (const x of xs) {
    h = Math.imul(h ^ (Math.round(x * 1000) | 0), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return h >>> 0;
}

function pick<T>(list: readonly T[], h: number): T {
  return list[h % list.length] as T;
}

const OWNERS = ['Bebang', 'Inday', 'Dodong', 'Nang Celing', 'Toto', 'Bebot', 'Nonoy', 'Ising', 'Pido', 'Lorna', 'Kulot', 'Badong', 'Nita', 'Caloy', 'Susing', 'Yoyong', 'Precy', 'Undo'];
const PLACES = ['Carbon', 'Colon', 'Pardo', 'Talisay', 'Mandaue', 'Opon', 'Danao', 'Bantayan', 'Liloan', 'Naga', 'Sibonga', 'Argao', 'Dalaguete', 'Tabogon'];

const STALL_PATTERNS: Record<string, string[]> = {
  Meat: ['Karne ni {N}', 'Karnehan sa {P}', 'Baboy ug Baka', '{N} Meatshop'],
  Seafood: ['Isda ni {N}', 'Lab-as sa {P}', 'Bulad ug Isda', 'Dagat ni {N}'],
  Vegetables: ['Utanon ni {N}', 'Gulay sa {P}', 'Presko nga Utan', 'Tanom ni {N}'],
  'Rice and Grains': ['Bugas ni {N}', 'Bugasan sa {P}', 'Mais ug Bugas'],
  Condiments: ['Rekado ni {N}', 'Toyo ug Suka', 'Sukang {P}'],
  'Dairy and Eggs': ['Itlog ni {N}', 'Balut sa {P}', 'Gatas ug Itlog'],
  Fruits: ['Prutas sa {P}', 'Mangga ni {N}', 'Saging ug Mangga'],
  'Street Snacks': ['Kwek-kwek ni {N}', 'Tusok sa {P}', 'Banana Q ni {N}'],
  'Pungko-pungko Supplies': ['Pungko ni {N}', 'Ngohiong sa {P}', 'Puso ug Pungko'],
  Barbecue: ['Inasal ni {N}', 'Sugba sa {P}', 'BBQ ni {N}'],
  Lechon: ['Lechon ni {N}', 'Litson sa {P}', 'Lechonan ni {N}'],
  clothes: ['Ukay ni {N}', 'Sinina sa {P}'],
  shoes: ['Sapatos ni {N}', 'Tsinelas sa {P}'],
  bags: ['Bag ni {N}', 'Puntil sa {P}'],
  toys: ['Dulaan ni {N}', 'Duwaan sa {P}'],
  phones: ['Cellphone ni {N}', 'Load ug Selpon'],
};
const STALL_FALLBACK = ['Tindahan ni {N}', 'Paninda sa {P}'];

const SHOP_PATTERNS = [
  'Panaderia ni {N}', 'Botika sa {P}', 'Sari-Sari ni {N}', '{P} Hardware', 'Karinderya ni {N}', 'Bigasan sa {P}',
  '{N} Trading', 'Salon ni {N}', 'Ukay-Ukay {P}', '{P} Merchandising', 'Tindahan ni {N}', 'Lechonan sa {P}',
  'Kapehan ni {N}', 'Relo ug Alahas', '{P} Dry Goods', 'Imprenta ni {N}',
];

function fill(pattern: string, h: number): string {
  return pattern.replace('{N}', pick(OWNERS, h >>> 3)).replace('{P}', pick(PLACES, h >>> 7));
}

/** Signboard name of a market stall (empty slots are BAKANTE: vacant). */
export function stallName(id: number, category: string, seed: number): string {
  if (category === 'empty') return 'BAKANTE';
  const h = hashInt(id, seed, category.length);
  return fill(pick(STALL_PATTERNS[category] ?? STALL_FALLBACK, h), h).toUpperCase();
}

/** Ground-floor sign of a building, from its position. */
export function shopName(x: number, y: number, seed: number): string {
  const h = hashInt(x, y, seed, 7);
  return fill(pick(SHOP_PATTERNS, h), h).toUpperCase();
}

/** Name tag of a passer-by. */
export function pedName(id: number): string {
  return pick(FIRST_NAMES, hashInt(id, 31));
}

export type HatKind = 'none' | 'fedora' | 'cap' | 'salakot' | 'bandana';

export interface Look {
  skin: string;
  shirt: string;
  pants: string;
  hair: string;
  /** chr_hair_<style> */
  style: number;
  hat: HatKind;
  hatColor: string;
  bagColor: string;
}

const HAT_COLORS = ['#E3C88A', '#7A5232', '#2E2E2E', '#F2EEE6', '#9A6B43', '#3D4A5C'];
const BAG_COLORS = ['#E8E2D0', '#8E5A3A', '#3D6E8F', '#C8553D', '#2E2E2E'];
// Wide-brim hats are common along the market at dusk.
const HAT_ROLL: HatKind[] = ['none', 'none', 'none', 'none', 'none', 'fedora', 'fedora', 'fedora', 'cap', 'cap', 'salakot', 'bandana'];

const looks = new Map<number, Readonly<Look>>();
/** Outfit of character variant v, shared (and frozen) so per-look caches can key on it. */
export function charLook(v: number): Readonly<Look> {
  const vv = Math.abs(Math.floor(v));
  let look = looks.get(vv);
  if (!look) {
    look = Object.freeze(makeLook(vv));
    looks.set(vv, look);
  }
  return look;
}

function makeLook(vv: number): Look {
  const o = OUTFITS[vv % OUTFITS.length] ?? OUTFITS[0]!;
  const h = hashInt(vv, 5);
  return {
    skin: SKINS[Math.floor(vv / 8) % SKINS.length] ?? '#C68E62',
    shirt: o.shirt,
    pants: o.pants,
    hair: o.hair,
    style: o.style,
    hat: pick(HAT_ROLL, h),
    hatColor: pick(HAT_COLORS, h >>> 5),
    bagColor: pick(BAG_COLORS, h >>> 9),
  };
}
