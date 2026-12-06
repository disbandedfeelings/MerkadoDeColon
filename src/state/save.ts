// Versioned save: localStorage key merkado_save_v1, migrate(), export/import.
import { GRAPHICS_PRESETS, RARITIES, type DayStats, type GraphicsPreset, type Furniture, type Rarity, type SaveV1, type Settings } from '../types';
import { defaultSettings, newSave } from '../sim/sim';
import { emptyDayStats } from '../sim/economy';

export const SAVE_KEY = 'merkado_save_v1';

type Loose = Record<string, unknown>;

function num(v: unknown, d: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
function str(v: unknown, d: string): string {
  return typeof v === 'string' ? v : d;
}
function strArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
function counts(v: unknown, keepZero = false): Record<string, number> {
  const out: Record<string, number> = {};
  if (v && typeof v === 'object')
    for (const [k, n] of Object.entries(v as Loose))
      if (typeof n === 'number' && Number.isFinite(n) && (n > 0 || (keepZero && n === 0))) out[k] = Math.floor(n);
  return out;
}
function furnitureList(v: unknown): Furniture[] {
  if (!Array.isArray(v)) return [];
  const out: Furniture[] = [];
  for (const f of v as Loose[]) {
    if (!f || typeof f !== 'object') continue;
    const tile = f.tile as Loose | undefined;
    if (typeof f.id !== 'number' || typeof f.defId !== 'string' || !tile) continue;
    const rot = num(f.rot, 0);
    out.push({
      id: f.id,
      defId: f.defId,
      district: (str(f.district, 'eatery') as Furniture['district']) ?? 'eatery',
      tile: { x: num(tile.x, 0), y: num(tile.y, 0) },
      rot: (rot === 1 || rot === 2 || rot === 3 ? rot : 0) as Furniture['rot'],
      skin: typeof f.skin === 'string' ? f.skin : undefined,
    });
  }
  return out;
}

const STAT_KEYS = ['served', 'ranAway', 'stolen', 'tips', 'gross', 'passedBy', 'noSeat', 'waitTotal', 'waitCount', 'xpGained'] as const;
function dayStatsOf(v: unknown): DayStats {
  const out = emptyDayStats();
  if (!v || typeof v !== 'object') return out;
  const s = v as Loose;
  for (const k of STAT_KEYS) out[k] = Math.max(0, num(s[k], 0));
  const b = s.bestCustomer as Loose | undefined;
  if (b && typeof b.name === 'string' && typeof b.paid === 'number' && RARITIES.includes(b.rarity as Rarity))
    out.bestCustomer = { name: b.name, rarity: b.rarity as Rarity, paid: b.paid };
  return out;
}

/**
 * Migrate any older or partial save to SaveV1.
 * v0 (pre-release) saves had { money, placed: [{def,x,y}], dishes } and no version.
 */
export function migrate(raw: unknown): SaveV1 {
  if (!raw || typeof raw !== 'object') throw new Error('Save is not an object');
  const s = raw as Loose;
  const version = num(s.version, 0);
  const seed = num(s.seed, 1337);
  const base = newSave(seed);
  if (version === 0) {
    const placed = Array.isArray(s.placed) ? (s.placed as Loose[]) : [];
    let id = 1;
    base.cash = num(s.money, base.cash);
    base.furniture = placed
      .filter((p) => typeof p.def === 'string')
      .map((p) => ({ id: id++, defId: p.def as string, district: 'eatery' as const, tile: { x: num(p.x, 0), y: num(p.y, 0) }, rot: 0 as const }));
    base.menu = strArr(s.dishes);
    base.day = num(s.day, 1);
    base.tutorialStep = num(s.tutorialStep, 1);
    return base;
  }
  if (version > 1) throw new Error(`Save version ${version} is newer than this game`);
  const settingsIn = (s.settings ?? {}) as Loose;
  const def = defaultSettings();
  const settings: Settings = {
    master: num(settingsIn.master, def.master),
    music: num(settingsIn.music, def.music),
    sfx: num(settingsIn.sfx, def.sfx),
    language: settingsIn.language === 'ceb' ? 'ceb' : 'en',
    lighting: typeof settingsIn.lighting === 'boolean' ? settingsIn.lighting : def.lighting,
    view3d: typeof settingsIn.view3d === 'boolean' ? settingsIn.view3d : def.view3d,
    ambience: clamp(num(settingsIn.ambience, def.ambience), 0, 1),
    graphics: GRAPHICS_PRESETS.includes(settingsIn.graphics as GraphicsPreset) ? (settingsIn.graphics as GraphicsPreset) : def.graphics,
    fov: clamp(num(settingsIn.fov, def.fov), 50, 75),
    lookSpeed: clamp(num(settingsIn.lookSpeed, def.lookSpeed), 0.3, 2.5),
    invertY: typeof settingsIn.invertY === 'boolean' ? settingsIn.invertY : def.invertY,
    headBob: typeof settingsIn.headBob === 'boolean' ? settingsIn.headBob : def.headBob,
  };
  const index = (s.index ?? {}) as Loose;
  return {
    ...base,
    version: 1,
    seed,
    cash: num(s.cash, base.cash),
    xp: num(s.xp, 0),
    level: Math.max(1, num(s.level, 1)),
    day: Math.max(1, num(s.day, 1)),
    inventory: s.inventory ? counts(s.inventory) : base.inventory,
    furniture: furnitureList(s.furniture),
    menu: strArr(s.menu),
    priceMult: Math.max(0.8, Math.min(1.5, num(s.priceMult, 1))),
    unlocked: s.unlocked ? strArr(s.unlocked) : base.unlocked,
    codesRedeemed: strArr(s.codesRedeemed),
    tutorialStep: Math.max(1, Math.min(6, num(s.tutorialStep, 1))),
    tentColor: str(s.tentColor, 'blue'),
    index: { dishes: strArr(index.dishes), customers: strArr(index.customers) },
    settings,
    stars: Math.max(0, Math.min(5, num(s.stars, 0))),
    cooler: counts(s.cooler),
    basket: counts(s.basket),
    upgrades: counts(s.upgrades),
    counterSkin: str(s.counterSkin, 'counter_basic'),
    apron: str(s.apron, 'white'),
    hat: str(s.hat, 'none'),
    lifetimeEarnings: num(s.lifetimeEarnings, 0),
    yesterdayGross: num(s.yesterdayGross, 0),
    todayGross: num(s.todayGross, 0),
    clockT: num(s.clockT, 0),
    shopStock: counts(s.shopStock, true), // keep sold-out (0) entries: an empty map means restock
    shopSeed: num(s.shopSeed, seed),
    dayStats: dayStatsOf(s.dayStats),
  };
}

export function serialize(save: SaveV1): string {
  return JSON.stringify(save);
}

export function deserialize(json: string): SaveV1 {
  return migrate(JSON.parse(json) as unknown);
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadSave(): SaveV1 | null {
  const ls = storage();
  const raw = ls?.getItem(SAVE_KEY);
  if (!raw) return null;
  try {
    return deserialize(raw);
  } catch (e) {
    console.warn('Could not load save, starting fresh:', e);
    return null;
  }
}

export function writeSave(save: SaveV1): void {
  storage()?.setItem(SAVE_KEY, serialize(save));
}

export function clearSave(): void {
  storage()?.removeItem(SAVE_KEY);
}
