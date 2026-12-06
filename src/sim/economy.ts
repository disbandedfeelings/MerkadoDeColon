// Economy formulas (DESIGN). Pure functions, unit-tested.
import type { DayStats, Rarity } from '../types';

export const START_CASH = 500;
export const STALL_FEE = 140;
export const TUTORIAL_REWARD = 200;
export const MAX_TIP = 0.25;

/** Sale price = base x menu multiplier x customer spend multiplier. */
export function salePrice(basePrice: number, priceMult: number, spendMult: number): number {
  return Math.round(basePrice * priceMult * spendMult);
}

/**
 * Tip fraction 0-25%, scaled by remaining patience and food quality. Cold food
 * takes a 20% tip penalty. Rare tips 30% bigger. Legendary always tips at least 10%.
 */
export function tipFraction(patienceFrac: number, quality: number, cold: boolean, rarity: Rarity): number {
  const p = Math.max(0, Math.min(1, patienceFrac));
  let f = MAX_TIP * p * Math.max(0, Math.min(1, quality));
  if (cold) f *= 0.8;
  if (rarity === 'rare') f *= 1.3;
  if (rarity === 'legendary') f = Math.max(f, 0.1);
  return f;
}

export function tipAmount(sale: number, patienceFrac: number, quality: number, cold: boolean, rarity: Rarity): number {
  return Math.round(sale * tipFraction(patienceFrac, quality, cold, rarity));
}

/** Nightly stall fee (electricity and street cleaning). */
export function stallFee(): number {
  return STALL_FEE;
}

/** Patience drain multiplier from the menu price slider (0.8x..1.5x). */
export function priceDrainMult(priceMult: number): number {
  return 1 + 0.25 * ((priceMult - 1) / 0.5);
}

export function xpForLevel(level: number): number {
  return Math.round(100 * Math.pow(level, 1.5));
}

/** Apply XP, returning the new level and leftover XP. */
export function applyXp(level: number, xp: number, gain: number): { level: number; xp: number; levelsGained: number } {
  let l = level;
  let x = xp + gain;
  let gained = 0;
  while (x >= xpForLevel(l) && l < 50) {
    x -= xpForLevel(l);
    l++;
    gained++;
  }
  return { level: l, xp: x, levelsGained: gained };
}

export function menuSlots(level: number): number {
  return 3 + level;
}

/** Daily stars from served rate, average wait and ran-away count; max change 1 per day. */
export function computeStars(prev: number, s: DayStats): number {
  const total = s.served + s.ranAway + s.stolen;
  if (total === 0) return prev;
  const served = s.served / total;
  const avgWait = s.waitCount > 0 ? s.waitTotal / s.waitCount : 60;
  const wait = Math.max(0, Math.min(1, 1 - avgWait / 60));
  const raw = 5 * (0.6 * served + 0.4 * wait) - 0.25 * s.ranAway;
  const target = Math.max(0, Math.min(5, Math.round(raw * 2) / 2));
  const delta = Math.max(-1, Math.min(1, target - prev));
  return Math.max(0, Math.min(5, prev + delta));
}

export function formatCash(n: number): string {
  const sign = n < 0 ? '-' : '';
  return `${sign}₱${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
}

export function emptyDayStats(): DayStats {
  return { served: 0, ranAway: 0, stolen: 0, tips: 0, gross: 0, passedBy: 0, noSeat: 0, waitTotal: 0, waitCount: 0, xpGained: 0 };
}
