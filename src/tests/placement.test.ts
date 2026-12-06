import { describe, expect, it } from 'vitest';
import { bindSeats, buildCollision, checkPlacement, checkRemoval, furnitureAt, type PlacementCtx } from '../sim/placement';
import { generateDistrict } from '../world/mapgen';
import { idx } from '../world/tiles';
import type { Furniture } from '../types';

let nextId = 1;
function ctx(padsUnlocked = 4): PlacementCtx {
  nextId = 1;
  return { district: generateDistrict('eatery', 1), furniture: [], padsUnlocked, areas: { B: false, C: false } };
}
function place(c: PlacementCtx, defId: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): ReturnType<typeof checkPlacement> {
  const r = checkPlacement(c, defId, { x, y }, rot);
  if (r.ok) c.furniture.push({ id: nextId++, defId, district: 'eatery', tile: { x, y }, rot } satisfies Furniture);
  return r;
}

describe('placement', () => {
  it('appliances only go on unlocked cook-zone pads', () => {
    const c = ctx(2);
    expect(place(c, 'grill_basic', 8, 7).ok).toBe(true);
    expect(place(c, 'kawali_basic', 9, 7)).toEqual({ ok: false, reason: 'Appliances go on cook-zone pads' });
    const locked = place(c, 'kawali_basic', 8, 9);
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.reason).toMatch(/locked/i);
    // Same pad twice.
    expect(place(c, 'steamer_basic', 8, 7).ok).toBe(false);
  });

  it('tables and stools stay inside the unlocked seating zone', () => {
    const c = ctx();
    expect(place(c, 'table_plastic', 16, 15).ok).toBe(true);
    expect(place(c, 'table_plastic', 26, 15).ok).toBe(false); // the aisle
    expect(place(c, 'table_plastic', 16, 12).ok).toBe(false); // the walkway
    const b = place(c, 'table_plastic', 16, 6); // area B, locked
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.reason).toMatch(/locked/i);
    c.areas.B = true;
    expect(place(c, 'table_plastic', 16, 6).ok).toBe(true);
    expect(place(c, 'table_plastic', 17, 16).ok).toBe(false); // overlaps the first table
  });

  it('tables auto-bind up to four orthogonally adjacent stools', () => {
    const c = ctx();
    place(c, 'table_plastic', 17, 16); // covers 17-18 x 16-17
    for (const [x, y] of [[16, 16], [19, 16], [17, 15], [18, 18], [16, 17], [20, 18]] as const) expect(place(c, 'stool', x, y).ok).toBe(true);
    const seats = bindSeats(c.furniture);
    expect(seats.length).toBe(4);
    expect(new Set(seats.map((s) => s.tableId)).size).toBe(1);
    expect(seats.find((s) => s.tile.x === 17 && s.tile.y === 15)?.face).toBe(0); // table is south of the stool
    // Tables block movement, stools do not.
    const coll = buildCollision(c);
    expect(coll[idx(c.district, 17, 16)]).toBe(1);
    expect(coll[idx(c.district, 16, 16)]).toBe(0);
    expect(furnitureAt(c, 18, 17)?.defId).toBe('table_plastic');
  });

  it('rejects placements that would make a seat unreachable', () => {
    const c = ctx();
    expect(place(c, 'table_plastic', 15, 16).ok).toBe(true); // west of the stool
    expect(place(c, 'table_plastic', 18, 16).ok).toBe(true); // east
    expect(place(c, 'table_plastic', 16, 18).ok).toBe(true); // south
    expect(place(c, 'stool', 17, 17).ok).toBe(true);
    const r = place(c, 'decor_plant', 17, 16); // would close the last gap
    expect(r).toEqual({ ok: false, reason: 'A seat would be unreachable' });
  });

  it('cannot remove a busy appliance or a seat in use', () => {
    const c = ctx();
    place(c, 'grill_basic', 8, 7);
    place(c, 'table_plastic', 16, 15);
    place(c, 'stool', 15, 15);
    const grill = c.furniture[0]!;
    const table = c.furniture[1]!;
    const stool = c.furniture[2]!;
    expect(checkRemoval(c, grill, new Set([grill.id]), new Set()).ok).toBe(false);
    expect(checkRemoval(c, grill, new Set(), new Set()).ok).toBe(true);
    expect(checkRemoval(c, stool, new Set(), new Set([stool.id])).ok).toBe(false);
    expect(checkRemoval(c, table, new Set(), new Set([stool.id])).ok).toBe(false);
    expect(checkRemoval(c, table, new Set(), new Set()).ok).toBe(true);
  });
});
