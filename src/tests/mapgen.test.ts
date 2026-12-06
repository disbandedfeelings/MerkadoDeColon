import { describe, expect, it } from 'vitest';
import { generateDistrict, maxAisleRun, validateDistrict } from '../world/mapgen';
import type { DistrictId } from '../types';

const IDS: DistrictId[] = ['grocery', 'eatery', 'home', 'shop'];

describe('mapgen', () => {
  it('every district validates for seeds 0-199', () => {
    let fallbacks = 0;
    for (let seed = 0; seed < 200; seed++) {
      for (const id of IDS) {
        const d = generateDistrict(id, seed);
        const v = validateDistrict(d);
        if (!v.ok) throw new Error(`${id} seed ${seed}: ${v.problems.slice(0, 3).join('; ')}`);
        if (d.usedFallback) fallbacks++;
      }
    }
    expect(fallbacks).toBe(0);
  });

  it('merkado aisle is at least 4 tiles wide on every row', () => {
    for (let seed = 0; seed < 50; seed++) {
      const d = generateDistrict('grocery', seed);
      for (let y = 10; y <= 99; y++) expect(maxAisleRun(d, y, 11, 16)).toBeGreaterThanOrEqual(4);
    }
  });

  it('is deterministic for a seed', () => {
    const a = generateDistrict('grocery', 42);
    const b = generateDistrict('grocery', 42);
    expect(Array.from(a.ground)).toEqual(Array.from(b.ground));
    expect(a.tents.map((t) => t.colorName)).toEqual(b.tents.map((t) => t.colorName));
  });

  it('merkado has packed tents, stalls and buildings', () => {
    const d = generateDistrict('grocery', 7);
    expect(d.tents.length).toBeGreaterThan(40);
    expect(d.stalls.filter((s) => s.kind === 'food').length).toBeGreaterThanOrEqual(40);
    expect(d.buildings.length).toBeGreaterThan(10);
    const blue = d.tents.filter((t) => t.colorName === 'blue').length;
    expect(blue).toBeGreaterThan(d.tents.length * 0.2);
  });
});
