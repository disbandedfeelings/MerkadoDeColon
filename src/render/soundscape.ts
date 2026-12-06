// Where the street sounds come from, read off the sim and the district: your busy
// appliances, grill stalls and vendors in the Merkado, the videoke bar, jeepneys.
import type { SoundEmitter } from '../engine/spatial';
import type { Sim } from '../sim/sim';
import type { District } from '../world/tiles';

/** Stall categories cooked over coals (sizzle and smoke). Shared with the 3D street. */
export const GRILL_CATEGORIES = new Set(['Barbecue', 'Lechon', 'Street Snacks', 'Pungko-pungko Supplies']);

export function gatherEmitters(sim: Sim, d: District): SoundEmitter[] {
  const out: SoundEmitter[] = [];
  if (d.id === 'eatery') {
    for (const a of sim.appliances) {
      if (!a.slots.some((s) => s !== null)) continue;
      const x = a.tile.x + 0.5;
      const y = a.tile.y + 0.5;
      if (a.family === 'grill') out.push({ id: `app${a.id}`, kind: 'sizzle', x, y, h: 0.9, gain: 1 });
      else if (a.family === 'kawali') out.push({ id: `app${a.id}`, kind: 'hiss', x, y, h: 0.9, gain: 1 });
      else if (a.family === 'kaldero' || a.family === 'steamer') out.push({ id: `app${a.id}`, kind: 'hiss', x, y, h: 0.9, gain: 0.45 });
    }
    for (const f of sim.furniture) if (f.defId === 'decor_videoke') out.push({ id: `vk${f.id}`, kind: 'videoke', x: f.tile.x + 0.5, y: f.tile.y + 0.5, h: 1, gain: 1 });
  }
  if (d.id === 'grocery') {
    for (const s of d.stalls) {
      if (s.kind === 'empty') continue;
      if (GRILL_CATEGORIES.has(s.category)) out.push({ id: `st${s.id}`, kind: 'sizzle', x: s.x, y: s.y, h: 1, gain: 0.7 });
      out.push({ id: `vd${s.id}`, kind: 'call', x: s.side === 'W' ? s.x - 0.66 : s.x + 0.66, y: s.y, h: 1.5, gain: 1 });
    }
    // The videoke bar: the first building with a neon sign.
    const bar = d.buildings.find((b) => b.sign);
    if (bar) out.push({ id: 'vkbar', kind: 'videoke', x: bar.x + bar.w / 2, y: bar.y + bar.h / 2, h: 3, gain: 1.3 });
    for (const v of sim.ambient.vehicles) if (v.kind === 'jeepney' || v.kind === 'tricycle') out.push({ id: `vh${v.id}`, kind: 'horn', x: v.x, y: v.y, h: 1.2, gain: v.kind === 'jeepney' ? 1 : 0.6 });
  }
  return out;
}
