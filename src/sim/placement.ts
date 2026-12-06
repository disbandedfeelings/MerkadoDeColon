// Furniture placement rules for the Puwesto (CUSTOMIZE mode).
import type { Furniture, Vec2 } from '../types';
import { FURNITURE_BY_ID, footprint } from '../data/furniture';
import { bfs, reachableOrAdjacent } from '../world/collision';
import { District, Tile, idx } from '../world/tiles';
import type { Seat } from './entities';

export interface PlacementCtx {
  district: District;
  furniture: Furniture[];
  padsUnlocked: number;
  areas: { B: boolean; C: boolean };
}

export type PlaceResult = { ok: true } | { ok: false; reason: string };

export function footprintTiles(defId: string, tile: Vec2, rot: number): Vec2[] {
  const def = FURNITURE_BY_ID[defId];
  if (!def) return [];
  const fp = footprint(def, rot);
  const out: Vec2[] = [];
  for (let y = 0; y < fp.h; y++) for (let x = 0; x < fp.w; x++) out.push({ x: tile.x + x, y: tile.y + y });
  return out;
}

export function blocksMovement(defId: string): boolean {
  const k = FURNITURE_BY_ID[defId]?.kind;
  return k === 'table' || k === 'appliance' || k === 'decor';
}

export function areaOf(d: District, y: number): 'A' | 'B' | 'C' | null {
  const e = d.eatery;
  if (!e) return null;
  for (const k of ['A', 'B', 'C'] as const) if (y >= e.areas[k].y0 && y <= e.areas[k].y1) return k;
  return null;
}

export function areaUnlocked(ctx: PlacementCtx, y: number): boolean {
  const a = areaOf(ctx.district, y);
  if (a === 'A') return true;
  if (a === 'B') return ctx.areas.B;
  if (a === 'C') return ctx.areas.C;
  return false;
}

/** Tiles occupied by locked seating areas (blocked, drawn hatched). */
export function lockedTiles(ctx: PlacementCtx): Vec2[] {
  const e = ctx.district.eatery;
  if (!e) return [];
  const out: Vec2[] = [];
  for (const k of ['B', 'C'] as const) {
    if (ctx.areas[k]) continue;
    for (let y = e.areas[k].y0; y <= e.areas[k].y1; y++) for (let x = 14; x <= 23; x++) out.push({ x, y });
  }
  return out;
}

/** Live collision: base + blocking furniture + locked areas. */
export function buildCollision(ctx: PlacementCtx, extra?: Furniture): Uint8Array {
  const d = ctx.district;
  const c = new Uint8Array(d.baseCollision);
  for (const t of lockedTiles(ctx)) c[idx(d, t.x, t.y)] = 1;
  const list = extra ? [...ctx.furniture, extra] : ctx.furniture;
  for (const f of list) {
    if (f.district !== d.id || !blocksMovement(f.defId)) continue;
    for (const t of footprintTiles(f.defId, f.tile, f.rot)) c[idx(d, t.x, t.y)] = 1;
  }
  return c;
}

/** Tables auto-bind orthogonally adjacent stools (1-4 seats each). */
export function bindSeats(furniture: Furniture[]): Seat[] {
  const tables = furniture.filter((f) => FURNITURE_BY_ID[f.defId]?.kind === 'table').sort((a, b) => a.id - b.id);
  const stools = furniture.filter((f) => FURNITURE_BY_ID[f.defId]?.kind === 'stool').sort((a, b) => a.id - b.id);
  const used = new Set<number>();
  const seats: Seat[] = [];
  for (const t of tables) {
    const tiles = footprintTiles(t.defId, t.tile, t.rot);
    const set = new Set(tiles.map((p) => `${p.x},${p.y}`));
    let count = 0;
    for (const s of stools) {
      if (count >= 4 || used.has(s.id)) continue;
      const sx = s.tile.x;
      const sy = s.tile.y;
      let face = -1;
      if (set.has(`${sx},${sy - 1}`)) face = 2;
      else if (set.has(`${sx},${sy + 1}`)) face = 0;
      else if (set.has(`${sx - 1},${sy}`)) face = 1;
      else if (set.has(`${sx + 1},${sy}`)) face = 3;
      if (face < 0) continue;
      used.add(s.id);
      count++;
      seats.push({ id: s.id, tableId: t.id, stoolId: s.id, tile: { x: sx, y: sy }, face, reservedBy: null, clearAt: 0 });
    }
  }
  return seats;
}

function occupied(ctx: PlacementCtx, tiles: Vec2[], floorLayer: boolean, ignoreId?: number): boolean {
  for (const f of ctx.furniture) {
    if (f.district !== ctx.district.id || f.id === ignoreId) continue;
    const isFloor = FURNITURE_BY_ID[f.defId]?.kind === 'floor';
    if (isFloor !== floorLayer) continue;
    for (const a of footprintTiles(f.defId, f.tile, f.rot)) for (const b of tiles) if (a.x === b.x && a.y === b.y) return true;
  }
  return false;
}

/** Connectivity: entry gap must reach every seat, the counter gap and every appliance. */
export function connectivityProblem(ctx: PlacementCtx, collision: Uint8Array, furniture: Furniture[]): string | null {
  const d = ctx.district;
  const e = d.eatery;
  if (!e) return null;
  const gate = e.entryGap[1] ?? e.entryGap[0];
  if (!gate) return null;
  const field = bfs(d.w, d.h, collision, gate.x, gate.y);
  for (const g of e.counterGap) if ((field[idx(d, g.x, g.y)] ?? -1) < 0) return 'Blocks the path to the counter';
  for (const s of bindSeats(furniture)) if ((field[idx(d, s.tile.x, s.tile.y)] ?? -1) < 0) return 'A seat would be unreachable';
  for (const f of furniture)
    if (FURNITURE_BY_ID[f.defId]?.kind === 'appliance' && !reachableOrAdjacent(field, d.w, d.h, f.tile, collision))
      return 'An appliance would be unreachable';
  return null;
}

export function checkPlacement(ctx: PlacementCtx, defId: string, tile: Vec2, rot: number): PlaceResult {
  const def = FURNITURE_BY_ID[defId];
  const d = ctx.district;
  if (!def) return { ok: false, reason: 'Unknown item' };
  if (d.id !== 'eatery' || !d.eatery) return { ok: false, reason: 'Only at your Puwesto' };
  const tiles = footprintTiles(defId, tile, rot);
  for (const t of tiles) if (t.x < 0 || t.y < 0 || t.x >= d.w || t.y >= d.h) return { ok: false, reason: 'Out of bounds' };
  switch (def.kind) {
    case 'appliance': {
      const padIdx = d.eatery.pads.findIndex((p) => p.x === tile.x && p.y === tile.y);
      if (padIdx < 0) return { ok: false, reason: 'Appliances go on cook-zone pads' };
      if (padIdx >= ctx.padsUnlocked) return { ok: false, reason: 'Pad locked: upgrade in Puwesto panel' };
      break;
    }
    case 'table':
    case 'stool':
    case 'decor':
      for (const t of tiles) {
        if (d.buildable[idx(d, t.x, t.y)] !== 1) return { ok: false, reason: 'Must be in the seating zone' };
        if (!areaUnlocked(ctx, t.y)) return { ok: false, reason: 'Area locked: buy it in the Puwesto panel' };
      }
      break;
    case 'floor':
      for (const t of tiles) {
        if (d.ground[idx(d, t.x, t.y)] !== Tile.TENT_FLOOR || d.baseCollision[idx(d, t.x, t.y)] === 1)
          return { ok: false, reason: 'Tiles go on your plot floor' };
        if (areaOf(d, t.y) && t.x >= 13 && !areaUnlocked(ctx, t.y)) return { ok: false, reason: 'Area locked' };
      }
      break;
    default:
      return { ok: false, reason: 'Apply this from its panel' };
  }
  if (occupied(ctx, tiles, def.kind === 'floor')) return { ok: false, reason: 'Something is already there' };
  if (def.kind === 'floor') return { ok: true };
  const probe: Furniture = { id: 1e9, defId, district: 'eatery', tile: { ...tile }, rot: rot as 0 | 1 | 2 | 3 };
  const coll = buildCollision(ctx, probe);
  // Stools must stand on walkable tiles.
  for (const t of tiles) if (def.kind === 'stool' && coll[idx(d, t.x, t.y)] === 1) return { ok: false, reason: 'Blocked' };
  const problem = connectivityProblem(ctx, coll, [...ctx.furniture.filter((f) => f.district === 'eatery'), probe]);
  if (problem) return { ok: false, reason: problem };
  return { ok: true };
}

/** Furniture at a tile (non-floor first). */
export function furnitureAt(ctx: PlacementCtx, x: number, y: number): Furniture | undefined {
  let floor: Furniture | undefined;
  for (const f of ctx.furniture) {
    if (f.district !== ctx.district.id) continue;
    if (footprintTiles(f.defId, f.tile, f.rot).some((t) => t.x === x && t.y === y)) {
      if (FURNITURE_BY_ID[f.defId]?.kind === 'floor') floor = f;
      else return f;
    }
  }
  return floor;
}

/** Removing must not strand an appliance that is mid-cook, and must keep connectivity. */
export function checkRemoval(ctx: PlacementCtx, f: Furniture, busyApplianceIds: Set<number>, reservedSeatIds: Set<number>): PlaceResult {
  if (busyApplianceIds.has(f.id)) return { ok: false, reason: 'Wait for the food to be cooked!' };
  if (reservedSeatIds.has(f.id)) return { ok: false, reason: 'A customer is using that seat' };
  const kind = FURNITURE_BY_ID[f.defId]?.kind;
  if (kind === 'table') {
    const seats = bindSeats(ctx.furniture).filter((s) => s.tableId === f.id);
    if (seats.some((s) => reservedSeatIds.has(s.id))) return { ok: false, reason: 'Customers are seated there' };
  }
  return { ok: true };
}
