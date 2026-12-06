import { describe, expect, it } from 'vitest';
import { Rng } from '../engine/rng';
import { Ambient } from '../sim/ambient';
import { Sim, newSave } from '../sim/sim';
import { FESTIVAL_EVERY, crowdInRain, fireworkSchedule, isFestivalDay, rainAt, shelterBoost, weatherForDay } from '../sim/weather';
import { deserialize, serialize } from '../state/save';

describe('weather', () => {
  it('the same seed and day always give the same weather', () => {
    for (let day = 1; day < 40; day++) expect(weatherForDay(1234, day)).toEqual(weatherForDay(1234, day));
    // ...and different seeds give different skies somewhere in the first month.
    const a = Array.from({ length: 30 }, (_, i) => weatherForDay(1, i + 1).kind).join();
    const b = Array.from({ length: 30 }, (_, i) => weatherForDay(2, i + 1).kind).join();
    expect(a).not.toBe(b);
  });

  it('over 1000 days it is clear about 70%, drizzle 18%, downpour 12%', () => {
    const n = { clear: 0, drizzle: 0, downpour: 0 };
    for (let day = 1; day <= 1000; day++) n[weatherForDay(99, day).kind]++;
    expect(n.clear / 1000).toBeGreaterThan(0.64);
    expect(n.clear / 1000).toBeLessThan(0.76);
    expect(n.drizzle / 1000).toBeGreaterThan(0.13);
    expect(n.drizzle / 1000).toBeLessThan(0.23);
    expect(n.downpour / 1000).toBeGreaterThan(0.08);
    expect(n.downpour / 1000).toBeLessThan(0.16);
  });

  it('rain falls inside the shower window only, easing in and out', () => {
    let w = weatherForDay(5, 1);
    for (let day = 1; w.kind !== 'downpour'; day++) w = weatherForDay(5, day);
    expect(w.start).toBeGreaterThanOrEqual(16);
    expect(w.end).toBeLessThanOrEqual(24);
    expect(rainAt(w, w.start - 0.1)).toBe(0);
    expect(rainAt(w, w.end + 0.1)).toBe(0);
    expect(rainAt(w, w.start + 0.1)).toBeGreaterThan(0);
    expect(rainAt(w, w.start + 0.1)).toBeLessThan(1);
    expect(rainAt(w, (w.start + w.end) / 2)).toBe(1);
  });

  it('an old save (no weather stored) still gets the deterministic weather', () => {
    const save = newSave(321);
    const json = JSON.parse(serialize(save)) as Record<string, unknown>;
    delete json.weather;
    const sim = new Sim(deserialize(JSON.stringify(json)));
    expect(sim.weather).toEqual(weatherForDay(321, sim.clock.day));
    expect('weather' in sim.toSave()).toBe(false);
  });

  it('a downpour thins the crowd and brings more customers to the stall', () => {
    const a = new Ambient(new Rng(1));
    const dry = a.targetCount('grocery', 1);
    a.rain = 1;
    expect(a.targetCount('grocery', 1)).toBe(Math.round(dry * 0.6));
    expect(crowdInRain(0)).toBe(1);
    expect(shelterBoost(0)).toBe(1);
    expect(shelterBoost(1)).toBeCloseTo(1.15);
  });

  it('every 7th day is a festival night with a seeded firework show', () => {
    expect(isFestivalDay(FESTIVAL_EVERY)).toBe(true);
    expect(isFestivalDay(FESTIVAL_EVERY * 3)).toBe(true);
    expect(isFestivalDay(FESTIVAL_EVERY + 1)).toBe(false);
    expect(isFestivalDay(0)).toBe(false);
    expect(fireworkSchedule(8, 6)).toEqual([]);
    const show = fireworkSchedule(8, 7);
    expect(show).toEqual(fireworkSchedule(8, 7));
    expect(show.length).toBeGreaterThan(30);
    for (let i = 1; i < show.length; i++) expect((show[i] as { hour: number }).hour).toBeGreaterThan((show[i - 1] as { hour: number }).hour);
    expect(show[0]?.hour).toBeGreaterThanOrEqual(20);
    expect(show[show.length - 1]?.hour).toBeLessThan(24);
  });
});
