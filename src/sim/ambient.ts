// Ambient pedestrians and traffic for the district being viewed (visual flavour;
// customers are separate entities). Seeded RNG only.
import { Rng } from '../engine/rng';
import type { DistrictId, Vec2 } from '../types';
import { isBlocked } from '../world/collision';
import type { District } from '../world/tiles';
import type { Pedestrian, Vehicle, VehicleKind } from './entities';
import { crowdInRain } from './weather';

export const ROUTES = ['04L', '17B', '12L', '01K', '03B', '10H', '13C', '62B', '06B', '21D'];
export const LIGHT_CYCLE = 20; // green 9, yellow 2, red 9
export type Signal = 'green' | 'yellow' | 'red';

export function signalAt(t: number): Signal {
  const p = ((t % LIGHT_CYCLE) + LIGHT_CYCLE) % LIGHT_CYCLE;
  if (p < 9) return 'green';
  if (p < 11) return 'yellow';
  return 'red';
}

const CROSSWALKS: [number, number][] = [
  [6, 7],
  [11, 16],
  [20, 21],
];
const LANE_Y: Record<1 | -1, number> = { 1: 108.2, [-1]: 103.4 } as Record<1 | -1, number>;
const VEHICLE_LEN: Record<VehicleKind, number> = { jeepney: 5.4, tricycle: 2.2, motorbike: 1.6, van: 4.2, sedan: 4.0 };
const VEHICLE_SPEED: Record<VehicleKind, number> = { jeepney: 4.2, tricycle: 3.6, motorbike: 5.5, van: 4.8, sedan: 5.0 };

export class Ambient {
  peds: Pedestrian[] = [];
  vehicles: Vehicle[] = [];
  district: DistrictId | null = null;
  signalT = 0;
  private seq = 1;
  private spawnTimer: Record<string, number> = { '1': 0, '-1': 1 };
  private lodAcc = 0;
  honks = 0;
  /** Rain 0..1 (set by the sim): fewer people out walking in a downpour. */
  rain = 0;
  constructor(private rng: Rng) {}

  reset(d: District, density: number): void {
    this.district = d.id;
    this.peds = [];
    this.vehicles = [];
    const target = this.targetCount(d.id, density);
    for (let i = 0; i < target; i++) this.spawnPed(d, true);
  }

  targetCount(id: DistrictId, density: number): number {
    const k = crowdInRain(this.rain);
    if (id === 'grocery') return Math.round((60 + 60 * density) * k);
    if (id === 'eatery') return Math.round((10 + 22 * density) * k);
    return 0;
  }

  private spawnPed(d: District, anywhere: boolean): void {
    const r = this.rng;
    let laneX: number;
    let y: number;
    let x0: number;
    let x1: number;
    let ylo: number;
    let yhi: number;
    if (d.id === 'grocery') {
      const lane = r.weighted([
        { value: 'aisle', w: 70 },
        { value: 'west', w: 15 },
        { value: 'east', w: 15 },
      ]);
      [x0, x1] = lane === 'aisle' ? [11.3, 16.7] : lane === 'west' ? [6.3, 7.7] : [20.3, 21.7];
      ylo = 2;
      yhi = 118;
    } else {
      [x0, x1] = [25.3, 30.7];
      ylo = -0.5;
      yhi = 29.5;
    }
    const vy = r.chance(0.5) ? 1 : -1;
    laneX = r.range(x0, x1);
    // Bidirectional flow: lean to the right-hand side of travel.
    if (x1 - x0 > 3) laneX = vy > 0 ? r.range((x0 + x1) / 2 - 0.3, x1) : r.range(x0, (x0 + x1) / 2 + 0.3);
    y = anywhere ? r.range(ylo, yhi) : vy > 0 ? ylo : yhi;
    const p: Pedestrian = {
      id: this.seq++,
      pos: { x: laneX, y },
      prev: { x: laneX, y },
      vy,
      laneX,
      pause: 0,
      pauseCooldown: r.range(2, 10),
      variant: r.int(0, 23),
      dir: vy > 0 ? 0 : 2,
      walkPhase: r.range(0, 6),
      bag: r.chance(0.45),
      speed: r.range(0.9, 1.5),
      slowAcc: 0,
      crossing: false,
    };
    if (d.id === 'grocery' && isBlocked(d, Math.floor(p.pos.x), Math.floor(p.pos.y))) p.pos.x = p.laneX = 13.5;
    this.peds.push(p);
  }

  update(d: District, dt: number, density: number, focus: Vec2, sigT: number): void {
    if (this.district !== d.id) this.reset(d, density);
    this.signalT = sigT;
    const sig = signalAt(sigT);
    this.lodAcc += dt;
    const lodTick = this.lodAcc >= 0.2;
    if (lodTick) this.lodAcc = 0;
    const ylo = d.id === 'grocery' ? 2 : -1;
    const yhi = d.id === 'grocery' ? 118 : 30;
    for (const p of this.peds) {
      p.prev.x = p.pos.x;
      p.prev.y = p.pos.y;
      // Far pedestrians update at 5 Hz.
      const far = Math.abs(p.pos.y - focus.y) + Math.abs(p.pos.x - focus.x) > 18;
      let step = dt;
      if (far) {
        p.slowAcc += dt;
        if (!lodTick) continue;
        step = p.slowAcc;
        p.slowAcc = 0;
      }
      if (p.pause > 0) {
        p.pause -= step;
        continue;
      }
      p.pauseCooldown -= step;
      // Wait at the cross road unless vehicles have red.
      if (d.id === 'grocery') {
        const atNorthCurb = p.vy > 0 && p.pos.y > 99.2 && p.pos.y < 100.2;
        const atSouthCurb = p.vy < 0 && p.pos.y < 111.8 && p.pos.y > 110.8;
        if ((atNorthCurb || atSouthCurb) && sig !== 'red') {
          p.prev.x = p.pos.x;
          p.prev.y = p.pos.y;
          continue;
        }
      }
      let ny = p.pos.y + p.vy * p.speed * step;
      // Avoid clutter: sidestep within the aisle.
      const ahead = Math.floor(ny + p.vy * 0.4);
      if (isBlocked(d, Math.floor(p.laneX), ahead)) {
        const opts = [p.laneX + 1, p.laneX - 1, p.laneX + 2, p.laneX - 2];
        const ok = opts.find((x) => !isBlocked(d, Math.floor(x), ahead) && !isBlocked(d, Math.floor(x), Math.floor(p.pos.y)));
        if (ok !== undefined) p.laneX = ok;
        else ny = p.pos.y;
      }
      p.pos.x += (p.laneX - p.pos.x) * Math.min(1, step * 3);
      p.pos.y = ny;
      p.walkPhase += step * 8 * p.speed;
      p.dir = Math.abs(p.laneX - p.pos.x) > 0.3 ? (p.laneX > p.pos.x ? 3 : 1) : p.vy > 0 ? 0 : 2;
      // Pause at stalls.
      if (p.pauseCooldown <= 0 && d.id === 'grocery' && p.pos.y > 10 && p.pos.y < 99 && (p.laneX < 12.2 || p.laneX > 15.8)) {
        p.pause = this.rng.range(2, 6);
        p.pauseCooldown = this.rng.range(6, 16);
        p.dir = p.laneX < 14 ? 1 : 3;
      } else if (p.pauseCooldown <= 0) p.pauseCooldown = this.rng.range(3, 8);
      if (p.pos.y > yhi || p.pos.y < ylo) {
        if (d.id === 'grocery') {
          p.vy = -p.vy;
          p.pos.y = Math.max(ylo, Math.min(yhi, p.pos.y));
          p.pause = this.rng.range(0.5, 3);
        } else p.pos.y = p.vy > 0 ? ylo : yhi;
        p.prev.y = p.pos.y;
      }
    }
    // Density target.
    const target = this.targetCount(d.id, density);
    if (this.peds.length < target && this.rng.chance(dt * 2)) this.spawnPed(d, false);
    if (this.peds.length > target + 4) {
      const i = this.peds.findIndex((p) => p.pos.y < ylo + 1 || p.pos.y > yhi - 1);
      if (i >= 0) this.peds.splice(i, 1);
    }
    if (d.id === 'grocery') this.updateTraffic(dt, sig);
  }

  private updateTraffic(dt: number, sig: Signal): void {
    for (const dir of [1, -1] as const) {
      const key = String(dir);
      this.spawnTimer[key] = (this.spawnTimer[key] ?? 0) - dt;
      if ((this.spawnTimer[key] ?? 0) <= 0 && this.vehicles.length < 25) {
        this.spawnTimer[key] = this.rng.range(1.2, 3.5);
        const startX = dir > 0 ? -7 : 35;
        const clear = !this.vehicles.some((v) => v.dir === dir && Math.abs(v.x - startX) < v.len + 3);
        if (clear) this.spawnVehicle(dir, startX);
      }
    }
    const stopRed = sig !== 'green';
    for (const v of this.vehicles) {
      v.prevX = v.x;
      const front = v.x + (v.dir * v.len) / 2;
      let limit = Infinity; // max distance allowed to move toward
      // Stop lines before each crosswalk not yet entered.
      if (stopRed) {
        for (const [c0, c1] of CROSSWALKS) {
          const line = v.dir > 0 ? c0 - 0.4 : c1 + 1.4;
          const dist = (line - front) * v.dir;
          if (dist >= -0.05 && dist < limit) {
            // Only stop if we can (not already committed inside).
            if (!(sig === 'yellow' && dist < 1.2)) limit = dist;
          }
        }
      }
      // Following distance.
      for (const o of this.vehicles) {
        if (o === v || o.dir !== v.dir) continue;
        const gap = (o.x - v.x) * v.dir - (o.len + v.len) / 2 - 1.2;
        if ((o.x - v.x) * v.dir > 0 && gap < limit) limit = gap;
      }
      const target = limit < 0.3 ? 0 : limit < 4 ? v.maxSpeed * (limit / 4) : v.maxSpeed;
      v.speed += (target - v.speed) * Math.min(1, dt * 3);
      const mv = Math.max(0, Math.min(v.speed * dt, Math.max(0, limit)));
      v.x += mv * v.dir;
      if (v.speed < 0.2 && !v.honked && this.rng.chance(dt * 0.15)) {
        v.honked = true;
        this.honks++;
      }
      if (v.speed > 1) v.honked = false;
    }
    this.vehicles = this.vehicles.filter((v) => v.x > -10 && v.x < 38);
  }

  private spawnVehicle(dir: 1 | -1, x: number): void {
    const kind = this.rng.weighted<VehicleKind>([
      { value: 'jeepney', w: 30 },
      { value: 'motorbike', w: 30 },
      { value: 'tricycle', w: 12 },
      { value: 'van', w: 12 },
      { value: 'sedan', w: 16 },
    ]);
    const maxSpeed = VEHICLE_SPEED[kind] * this.rng.range(0.85, 1.15);
    this.vehicles.push({
      id: this.seq++,
      kind,
      x,
      prevX: x,
      y: LANE_Y[dir] + (kind === 'motorbike' ? this.rng.range(-0.6, 0.6) : 0),
      dir,
      speed: maxSpeed,
      maxSpeed,
      len: VEHICLE_LEN[kind],
      variant: this.rng.int(0, 3),
      route: kind === 'jeepney' ? this.rng.pick(ROUTES) : undefined,
      riders: kind === 'motorbike' ? this.rng.int(1, 2) : 1,
      honked: false,
    });
  }
}
