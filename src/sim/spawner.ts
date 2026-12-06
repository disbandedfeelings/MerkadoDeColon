// Customer candidate timing and rarity rolls.
import type { Rng } from '../engine/rng';
import type { Rarity } from '../types';
import { RARITY } from '../data/customers';
import { RARITY_ORDER } from './entities';

/** Base interval: lerp(14 s, 5 s, stars/5). */
export function baseInterval(stars: number): number {
  const k = Math.max(0, Math.min(1, stars / 5));
  return 14 + (5 - 14) * k;
}

export function nextInterval(rng: Rng, stars: number, rush: boolean, signage: number): number {
  let i = baseInterval(stars) * rng.range(0.8, 1.2);
  if (rush) i /= 2;
  i /= 1 + 0.1 * signage;
  return i;
}

export function liveCap(seats: number): number {
  return Math.floor(seats * 1.5 + 4);
}

export function rollRarity(rng: Rng, stars: number): Rarity {
  const items = RARITY_ORDER.filter((r) => stars >= RARITY[r].minStars).map((r) => ({ value: r, w: RARITY[r].weight }));
  return rng.weighted(items);
}
