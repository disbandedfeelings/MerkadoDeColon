import { describe, expect, it } from 'vitest';
import { MAX_TIP, STALL_FEE, applyXp, computeStars, emptyDayStats, formatCash, menuSlots, priceDrainMult, salePrice, tipAmount, tipFraction, xpForLevel } from '../sim/economy';

describe('economy', () => {
  it('sale price = base x menu mult x spend mult, rounded', () => {
    expect(salePrice(60, 1, 1)).toBe(60);
    expect(salePrice(60, 1.5, 1.2)).toBe(108);
    expect(salePrice(55, 0.8, 1)).toBe(44);
  });

  it('tips scale with patience and quality, capped at 25%', () => {
    expect(tipFraction(1, 1, false, 'common')).toBeCloseTo(MAX_TIP);
    expect(tipFraction(0.5, 1, false, 'common')).toBeCloseTo(0.125);
    expect(tipFraction(1, 0.5, false, 'common')).toBeCloseTo(0.125);
    expect(tipFraction(0, 1, false, 'common')).toBe(0);
    expect(tipFraction(2, 2, false, 'common')).toBeCloseTo(MAX_TIP);
  });

  it('cold food, rare and legendary modifiers', () => {
    expect(tipFraction(1, 1, true, 'common')).toBeCloseTo(0.2);
    expect(tipFraction(1, 1, false, 'rare')).toBeCloseTo(0.325);
    expect(tipFraction(0, 1, false, 'legendary')).toBeCloseTo(0.1);
    expect(tipAmount(100, 1, 1, false, 'common')).toBe(25);
  });

  it('price slider drains patience faster when expensive', () => {
    expect(priceDrainMult(1)).toBe(1);
    expect(priceDrainMult(1.5)).toBeCloseTo(1.25);
    expect(priceDrainMult(0.8)).toBeCloseTo(0.9);
  });

  it('xp curve is 100 * level^1.5 and carries leftovers', () => {
    expect(xpForLevel(1)).toBe(100);
    expect(xpForLevel(4)).toBe(800);
    const r = applyXp(1, 50, 400); // 450: L1 needs 100 -> 350, L2 needs 283 -> 67
    expect(r.level).toBe(3);
    expect(r.levelsGained).toBe(2);
    expect(r.xp).toBe(67);
    expect(menuSlots(1)).toBe(4);
  });

  it('stars move at most one per day and stay in 0-5', () => {
    const good = { ...emptyDayStats(), served: 20, waitTotal: 0, waitCount: 20 };
    expect(computeStars(0, good)).toBe(1);
    expect(computeStars(4.5, good)).toBe(5);
    const bad = { ...emptyDayStats(), served: 1, ranAway: 9, waitTotal: 600, waitCount: 1 };
    expect(computeStars(5, bad)).toBe(4);
    expect(computeStars(0, bad)).toBe(0);
    expect(computeStars(3, emptyDayStats())).toBe(3);
  });

  it('formats pesos and charges the fixed stall fee', () => {
    expect(formatCash(1234.4)).toBe('₱1,234');
    expect(formatCash(-140)).toBe('-₱140');
    expect(STALL_FEE).toBe(140);
  });
});
