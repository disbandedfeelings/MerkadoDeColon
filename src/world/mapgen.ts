// Shared Street Kit + generation pipeline with BFS validation, retries and fallback.
import { Rng, rngFor } from '../engine/rng';
import type { DistrictId, Vec2 } from '../types';
import { DECOR_STALLS, STALL_CATEGORIES } from '../data/ingredients';
import { bfs, reachableOrAdjacent } from './collision';
import {
  Building,
  District,
  PAL,
  TENT_PALETTE,
  Tile,
  fillRect,
  idx,
  setBlocked,
  setTile,
} from './tiles';
import { generateGrocery } from './districts/grocery';
import { generateEatery } from './districts/eatery';
import { generateHome } from './districts/home';
import { generateShop } from './districts/shop';

export const BILLBOARD_NAMES = ['MANGO CREAMY', 'LECHON KING', 'PERLA HOTEL', 'TINDAHAN PLUS', 'SILOG EXPRESS', 'BUKO FRESH', 'HALO PALACE', 'FAST FOOD'];
const NEON_PAIRS: [string, string][] = [
  [PAL.neonPink, PAL.neonBlue],
  [PAL.led, PAL.neonPink],
  [PAL.neonBlue, '#7CFFCB'],
  ['#FF3B30', PAL.led],
  [PAL.led, '#FF8A3D'],
];
const FACADES_HERITAGE = ['#E8C9A0', '#D9B8C4', '#BFD8C2', '#E6D49A', '#C9D3E6', '#E3B9A0'];
const FACADES_PLAIN = ['#6B6F7A', '#7D7468', '#5E6670', '#857D72', '#6F6A7E'];
const FACADES_GLASS = ['#3A5A78', '#2F4B66', '#43607A'];
const ROOFS = ['#4A4A52', '#55505A', '#3F454F', '#5A5248', '#474D45'];

let propSeq = 1;
export function nextPropId(): number {
  return propSeq++;
}

/** Slice a building strip into lots with alleys; returns buildings created. */
export function buildBuildingStrip(
  d: District,
  rng: Rng,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  side: 'W' | 'E',
  minLot = 8,
  maxLot = 16,
): Building[] {
  const out: Building[] = [];
  let y = y0;
  let lotsUntilAlley = rng.int(3, 5);
  while (y <= y1) {
    let h = rng.int(minLot, maxLot);
    if (y + h - 1 > y1) h = y1 - y + 1;
    if (h < 3 && out.length > 0) {
      // Too small: extend previous lot.
      const prev = out[out.length - 1] as Building;
      prev.h += h;
      fillRect(d, x0, y, x1, y + h - 1, Tile.WALL, true);
      break;
    }
    fillRect(d, x0, y, x1, y + h - 1, Tile.WALL, true);
    const style = rng.weighted<Building['style']>([
      { value: 'heritage', w: 40 },
      { value: 'plain', w: 35 },
      { value: 'glass', w: 25 },
    ]);
    const facade = rng.pick(style === 'heritage' ? FACADES_HERITAGE : style === 'glass' ? FACADES_GLASS : FACADES_PLAIN);
    const floors = rng.int(3, 9);
    const b: Building = {
      x: x0,
      y,
      w: x1 - x0 + 1,
      h,
      floors,
      facade,
      roof: rng.pick(ROOFS),
      style,
      shutter: rng.chance(0.7),
      shutterColor: rng.pick(['#9AA0A6', '#7B8A99', '#A3896B', '#6D8C7A']),
      ac: [],
      tank: rng.chance(0.3),
      antenna: rng.chance(0.2),
      side,
    };
    const acN = rng.int(2, 6);
    for (let i = 0; i < acN; i++) b.ac.push({ x: rng.range(0.3, b.w - 1.2), floor: rng.int(1, Math.max(1, floors - 1)) });
    if (rng.chance(0.4)) {
      const [c1, c2] = rng.pick(NEON_PAIRS);
      const bw = Math.min(b.w - 1, rng.int(2, 4));
      const bh = Math.min(h - 1, rng.int(4, 10));
      const bx = side === 'W' ? x1 - bw + 1 : x0;
      const by = y + rng.int(0, Math.max(0, h - bh - 1));
      b.billboard = { x: bx, y: by, w: bw, h: bh, name: rng.pick(BILLBOARD_NAMES), c1, c2, phase: rng.range(0, 10) };
      d.lights.push({ x: bx + bw / 2, y: by + bh / 2, r: 4 + bh * 0.4, color: c1, intensity: 0.7, flicker: 0, dynamic: false, dusk: true });
    }
    // Shopfront glow on the street side.
    if (b.shutter) {
      const sx = side === 'W' ? x1 + 0.8 : x0 + 0.2;
      d.lights.push({ x: sx, y: y + h / 2, r: 3, color: PAL.bulb, intensity: 0.35, flicker: 0, dynamic: false, dusk: true });
    }
    out.push(b);
    d.buildings.push(b);
    y += h;
    lotsUntilAlley--;
    if (lotsUntilAlley <= 0 && y + 2 <= y1) {
      // 1-tile walkable alley with a back-door anchor.
      fillRect(d, x0, y, x1, y, Tile.SIDEWALK, false);
      const doorX = side === 'W' ? x0 + 1 : x1 - 1;
      d.anchors.push({ id: `backdoor_${side}_${y}`, kind: 'backdoor', x: doorX, y });
      d.decals.push({ x: x0, y, w: x1 - x0 + 1, h: 1, kind: 'alley' });
      y += 1;
      lotsUntilAlley = rng.int(3, 5);
    }
  }
  return out;
}

/** Weighted tent colour pick with run-length and blue/red alternation rules. */
export function pickTentColor(rng: Rng, history: string[]): { name: string; hex: string } {
  const prev = history[history.length - 1];
  let name: string;
  if ((prev === 'blue' || prev === 'red') && rng.chance(0.6)) name = prev === 'blue' ? 'red' : 'blue';
  else name = rng.weighted(TENT_PALETTE.map((t) => ({ value: t.name, w: t.w })));
  const n = history.length;
  if (n >= 3 && history[n - 1] === name && history[n - 2] === name && history[n - 3] === name) {
    const others = TENT_PALETTE.filter((t) => t.name !== name);
    name = rng.weighted(others.map((t) => ({ value: t.name, w: t.w })));
  }
  const def = TENT_PALETTE.find((t) => t.name === name) ?? TENT_PALETTE[0];
  return { name, hex: (def as { hex: string }).hex };
}

export interface TentColumnOpts {
  x0: number; // first tile column of the 3-wide tent column
  y0: number;
  slots: number;
  slotH: number;
  side: 'W' | 'E'; // which side of the aisle the column is on
  interactive: boolean;
  passages: boolean;
  bag?: string[];
}

/** Tent column: canopies, stalls, passages, anchors, bulbs. */
export function buildTentColumn(d: District, rng: Rng, o: TentColumnOpts): void {
  const fringe: 'E' | 'W' = o.side === 'W' ? 'E' : 'W';
  const counterX = o.side === 'W' ? o.x0 + 2 : o.x0; // aisle-edge column
  const anchorX = o.side === 'W' ? o.x0 + 3 : o.x0 - 1;
  const bag = o.bag ?? makeStallBag(rng, o.slots);
  const history: string[] = [];
  let nextPassage = rng.int(6, 9);
  let mergedSkip = false;
  fillRect(d, o.x0, o.y0, o.x0 + 2, o.y0 + o.slots * o.slotH - 1, Tile.TENT_FLOOR, true);
  for (let s = 0; s < o.slots; s++) {
    const sy = o.y0 + s * o.slotH;
    const passage = o.passages && s === nextPassage;
    if (passage) nextPassage += rng.int(6, 9);
    let stallY = sy;
    let stallH = o.slotH;
    if (passage) {
      fillRect(d, o.x0, sy, o.x0 + 2, sy, Tile.SIDEWALK, false);
      d.decals.push({ x: o.x0, y: sy, w: 3, h: 1, kind: 'passage' });
      stallY = sy + 1;
      stallH = o.slotH - 1;
    }
    const kind = bag[s % bag.length] as string;
    const isEmpty = kind === 'empty';
    const isDecor = (DECOR_STALLS as readonly string[]).includes(kind);
    // Tent canopy (skip for empty slots, skip if merged into the previous double).
    if (!isEmpty && !mergedSkip) {
      const col = pickTentColor(rng, history);
      history.push(col.name);
      const nextKind = bag[(s + 1) % bag.length];
      const canMerge = !passage && s + 1 < o.slots && nextKind !== 'empty' && !(o.passages && s + 1 === nextPassage) && rng.chance(0.15);
      d.tents.push({
        x: o.x0,
        y: stallY,
        w: 3,
        h: canMerge ? stallH + o.slotH : stallH,
        color: col.hex,
        colorName: col.name,
        fringe,
        double: canMerge,
      });
      // Warm bulbs along the fringe.
      // Bulbs hang from the awning's aisle edge (lean-to covers the two back columns).
      const bx = fringe === 'E' ? o.x0 + 1.45 : o.x0 + 1.55;
      const len = canMerge ? stallH + o.slotH : stallH;
      for (let i = 0; i < Math.max(1, Math.round(len / 2)); i++)
        d.lights.push({ x: bx, y: stallY + 0.8 + i * 2, r: 2.6, color: PAL.bulb, intensity: 0.55, flicker: 0, dynamic: false, dusk: true });
      mergedSkip = canMerge;
    } else {
      if (isEmpty) history.push('none');
      mergedSkip = false;
    }
    if (isEmpty) {
      d.props.push({ id: nextPropId(), kind: 'tarp_pile', x: o.x0 + 1.5, y: stallY + stallH / 2 + 0.5, layer: 'sorted', variant: rng.int(0, 2) });
      continue;
    }
    const stallId = d.stalls.length;
    const anchor = { x: anchorX, y: stallY + Math.floor(stallH / 2) };
    d.stalls.push({
      id: stallId,
      kind: isDecor ? 'decor' : 'food',
      category: kind,
      x: counterX + 0.5,
      y: stallY + stallH / 2,
      side: o.side,
      anchor,
      vendorVariant: rng.int(0, 23),
      len: stallH,
    });
    if (!isDecor && o.interactive)
      d.anchors.push({ id: `stall_${o.side}_${s}`, kind: 'stall', x: anchor.x, y: anchor.y, label: kind, data: kind });
  }
}

/** A bag of stall kinds: 10% empty, 15% decor, the rest food categories spread evenly. */
export function makeStallBag(rng: Rng, slots: number): string[] {
  const empty = Math.round(slots * 0.1);
  const decor = Math.round(slots * 0.15);
  const food = slots - empty - decor;
  const bag: string[] = [];
  for (let i = 0; i < food; i++) bag.push(STALL_CATEGORIES[i % STALL_CATEGORIES.length] as string);
  for (let i = 0; i < decor; i++) bag.push(DECOR_STALLS[i % DECOR_STALLS.length] as string);
  for (let i = 0; i < empty; i++) bag.push('empty');
  return rng.shuffle(bag);
}

/** String-light catenary across the aisle. */
export function addWire(d: District, x1: number, x2: number, y: number, rng: Rng): void {
  const bulbs: string[] = [];
  const n = Math.round((x2 - x1) / 1.5);
  for (let i = 0; i <= n; i++) {
    const c = rng.pick([PAL.bulb, PAL.bulb, PAL.bulb, '#FF7BB0', '#7CC8FF', '#9CFF8A']);
    bulbs.push(c);
  }
  d.wires.push({ x1, y1: y, x2, y2: y, bulbs });
  for (let i = 1; i < n; i += 3) d.lights.push({ x: x1 + ((x2 - x1) * i) / n, y: y + 0.2, r: 2.4, color: PAL.bulb, intensity: 0.4, flicker: 0, dynamic: false, dusk: true });
}

export function addStreetLamp(d: District, x: number, y: number): void {
  d.props.push({ id: nextPropId(), kind: 'street_lamp', x, y, layer: 'sorted' });
  d.lights.push({ x, y: y - 0.5, r: 5, color: '#FFE3A8', intensity: 0.55, flicker: 0, dynamic: false, dusk: true });
}

// ---------------------------------------------------------------- validation

export interface Validation {
  ok: boolean;
  problems: string[];
}

export function maxAisleRun(d: District, y: number, x0: number, x1: number): number {
  let best = 0;
  let run = 0;
  for (let x = x0; x <= x1; x++) {
    if (d.baseCollision[idx(d, x, y)] === 1) run = 0;
    else {
      run++;
      best = Math.max(best, run);
    }
  }
  return best;
}

export function validateDistrict(d: District): Validation {
  const problems: string[] = [];
  const field = bfs(d.w, d.h, d.baseCollision, Math.floor(d.arrival.x), Math.floor(d.arrival.y));
  if ((field[idx(d, Math.floor(d.arrival.x), Math.floor(d.arrival.y))] ?? -1) < 0) problems.push('arrival blocked');
  for (const a of d.anchors)
    if (!reachableOrAdjacent(field, d.w, d.h, a, d.baseCollision)) problems.push(`anchor ${a.id} unreachable`);
  for (let y = 0; y < d.h; y++)
    for (let x = 0; x < d.w; x++) {
      const i = idx(d, x, y);
      if (d.buildable[i] === 1 && (field[i] ?? -1) < 0) problems.push(`buildable ${x},${y} unreachable`);
    }
  if (d.id === 'grocery') {
    for (let y = 10; y <= 99; y++) if (maxAisleRun(d, y, 11, 16) < 4) problems.push(`aisle too narrow at ${y}`);
    for (const p of [
      { x: 6, y: 50 },
      { x: 21, y: 50 },
    ])
      if (!reachableOrAdjacent(field, d.w, d.h, p, d.baseCollision)) problems.push('sidewalk unreachable');
  }
  if (d.id === 'eatery' && d.eatery) {
    const e = d.eatery;
    const gapField = bfs(d.w, d.h, d.baseCollision, (e.counterGap[0] as Vec2).x, (e.counterGap[0] as Vec2).y);
    for (const p of e.pads) if (!reachableOrAdjacent(gapField, d.w, d.h, p, d.baseCollision)) problems.push(`pad ${p.x},${p.y} unreachable`);
    for (const g of e.entryGap) if ((gapField[idx(d, g.x, g.y)] ?? -1) < 0) problems.push('entry gap disconnected from counter gap');
    for (const s of e.spawns) {
      const sf = bfs(d.w, d.h, d.baseCollision, s.x, s.y);
      for (const q of e.queueSlots) if ((sf[idx(d, q.x, q.y)] ?? -1) < 0) problems.push(`queue slot unreachable from ${s.y}`);
    }
  }
  return { ok: problems.length === 0, problems };
}

// ---------------------------------------------------------------- pipeline

type Generator = (seed: number, fallback: boolean) => District;
const GENERATORS: Record<DistrictId, Generator> = {
  grocery: generateGrocery,
  eatery: generateEatery,
  home: generateHome,
  shop: generateShop,
};

export const DISTRICT_SIZES: Record<DistrictId, { w: number; h: number }> = {
  grocery: { w: 28, h: 120 },
  eatery: { w: 40, h: 30 },
  home: { w: 24, h: 18 },
  shop: { w: 36, h: 26 },
};

/**
 * Generate a district: try seed, seed+1, ... up to 20 tries; on failure use the
 * hand-authored fallback layout (generator run with decoration disabled).
 */
export function generateDistrict(id: DistrictId, seed: number): District {
  const base = rngFor(seed, `district:${id}`).seed;
  for (let i = 0; i < 20; i++) {
    const d = GENERATORS[id](base + i, false);
    const v = validateDistrict(d);
    if (v.ok) {
      d.seed = seed;
      d.seedUsed = base + i;
      d.collision.set(d.baseCollision);
      return d;
    }
  }
  const d = GENERATORS[id](base, true);
  d.seed = seed;
  d.usedFallback = true;
  d.collision.set(d.baseCollision);
  return d;
}

export function generateWorld(seed: number): Record<DistrictId, District> {
  return {
    eatery: generateDistrict('eatery', seed),
    grocery: generateDistrict('grocery', seed),
    home: generateDistrict('home', seed),
    shop: generateDistrict('shop', seed),
  };
}

/** Helper used by generators: mark a rectangle as a blocked prop footprint. */
export function blockRect(d: District, x0: number, y0: number, w: number, h: number): void {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) setBlocked(d, x, y, true);
}

export { setTile };
