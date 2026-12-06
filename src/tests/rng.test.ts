import { describe, expect, it } from 'vitest';
import { Rng, hash, hashString, mulberry32, rngFor } from '../engine/rng';

describe('rng', () => {
  it('mulberry32 is deterministic and in [0,1)', () => {
    const a = mulberry32(1234);
    const b = mulberry32(1234);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('different seeds give different streams', () => {
    const a = new Rng(1);
    const b = new Rng(2);
    const sa = Array.from({ length: 8 }, () => a.next());
    const sb = Array.from({ length: 8 }, () => b.next());
    expect(sa).not.toEqual(sb);
  });

  it('int is inclusive and roughly uniform', () => {
    const r = new Rng(99);
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 60000; i++) counts[r.int(0, 5)]! += 1;
    for (const c of counts) expect(Math.abs(c - 10000)).toBeLessThan(600);
  });

  it('weighted respects weights and never picks zero weight', () => {
    const r = new Rng(7);
    let a = 0;
    for (let i = 0; i < 10000; i++) {
      const v = r.weighted([
        { value: 'a', w: 3 },
        { value: 'b', w: 1 },
        { value: 'z', w: 0 },
      ]);
      expect(v).not.toBe('z');
      if (v === 'a') a++;
    }
    expect(a / 10000).toBeGreaterThan(0.72);
    expect(a / 10000).toBeLessThan(0.78);
  });

  it('shuffle is a permutation and deterministic', () => {
    const s1 = new Rng(5).shuffle([1, 2, 3, 4, 5, 6, 7, 8]);
    const s2 = new Rng(5).shuffle([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(s1).toEqual(s2);
    expect([...s1].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('fork and hash derive stable independent sub-streams', () => {
    expect(hashString('abc')).toBe(hashString('abc'));
    expect(hash(1, 'x')).not.toBe(hash(1, 'y'));
    expect(hash(1, 'x')).not.toBe(hash(2, 'x'));
    expect(rngFor(10, 'spawn').next()).toBe(new Rng(10).fork('spawn').next());
  });

  it('pick throws on empty arrays', () => {
    expect(() => new Rng(1).pick([])).toThrow();
  });
});
