import { describe, expect, it } from 'vitest';
import { SAVE_KEY, deserialize, migrate, serialize } from '../state/save';
import { Sim, newSave } from '../sim/sim';

describe('save', () => {
  it('uses the versioned key', () => {
    expect(SAVE_KEY).toBe('merkado_save_v1');
  });

  it('round-trips a fresh save exactly', () => {
    const s = newSave(4242);
    s.cash = 1234;
    s.furniture.push({ id: 7, defId: 'table_plastic', district: 'eatery', tile: { x: 16, y: 15 }, rot: 0 });
    s.cooler = { pork: 3 };
    s.codesRedeemed = ['LAMI'];
    expect(deserialize(serialize(s))).toEqual(s);
  });

  it('migrates a v0 save', () => {
    const v0 = { money: 900, placed: [{ def: 'grill_basic', x: 8, y: 7 }, { def: 'stool', x: 15, y: 15 }], dishes: ['sinugba_baboy'], day: 3 };
    const s = migrate(v0);
    expect(s.version).toBe(1);
    expect(s.cash).toBe(900);
    expect(s.day).toBe(3);
    expect(s.menu).toEqual(['sinugba_baboy']);
    expect(s.furniture.map((f) => f.defId)).toEqual(['grill_basic', 'stool']);
    expect(new Set(s.furniture.map((f) => f.id)).size).toBe(2);
  });

  it('sanitizes bad fields and fills missing ones', () => {
    const s = migrate({ version: 1, seed: 9, cash: 'lots', priceMult: 9, level: -3, cooler: { pork: -2, rice: 2.7 }, furniture: [{ nope: true }], settings: { language: 'xx' } });
    expect(s.cash).toBe(newSave(9).cash);
    expect(s.priceMult).toBe(1.5);
    expect(s.level).toBe(1);
    expect(s.cooler).toEqual({ rice: 2 });
    expect(s.furniture).toEqual([]);
    expect(s.settings.language).toBe('en');
    expect(s.apron).toBe('white');
  });

  it('defaults the 3D view on, keeps an explicit 2D choice, and fixes junk', () => {
    const base = newSave(7);
    const { view3d: _drop, ...older } = base.settings;
    expect(migrate({ ...base, settings: older }).settings.view3d).toBe(true);
    expect(migrate({ ...base, settings: { ...base.settings, view3d: false } }).settings.view3d).toBe(false);
    expect(migrate({ ...base, settings: { ...base.settings, view3d: 'yes' } }).settings.view3d).toBe(true);
  });

  it('rejects garbage and saves from a newer version', () => {
    expect(() => migrate(null)).toThrow();
    expect(() => migrate({ version: 2 })).toThrow(/newer/);
    expect(() => deserialize('{not json')).toThrow();
  });

  it('a running sim writes a save that loads back to the same state', () => {
    const sim = new Sim(newSave(77));
    for (let i = 0; i < 600; i++) sim.update(1 / 60);
    const a = sim.toSave();
    const b = new Sim(deserialize(serialize(a))).toSave();
    expect(b).toEqual(a);
  });

  it('keeps the running day stats across a mid-day reload, sanitised', () => {
    const s = newSave(5);
    s.dayStats = { ...s.dayStats, served: 3, gross: 210, tips: 25, bestCustomer: { name: 'Lola', rarity: 'rare', paid: 99 } };
    expect(deserialize(serialize(s)).dayStats).toEqual(s.dayStats);
    const bad = migrate({ version: 1, dayStats: { served: 'x', gross: -5, tips: 7, bestCustomer: { name: 'X', rarity: 'mythic', paid: 1 } } });
    expect(bad.dayStats.served).toBe(0);
    expect(bad.dayStats.gross).toBe(0);
    expect(bad.dayStats.tips).toBe(7);
    expect(bad.dayStats.bestCustomer).toBeUndefined();
  });
});
