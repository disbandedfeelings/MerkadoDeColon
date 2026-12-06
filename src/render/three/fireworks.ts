// Sinulog fireworks: the sim's seeded show (sim/weather.ts fireworkSchedule) played over
// the rooftops. A rocket climbs trailing sparks, then bursts into a shower that falls
// and fades; the bloom pass makes them glow. Bursts are keyed to the in-game clock, so a
// reload or a skip never floods the sky with missed ones.
import * as THREE from 'three';
import { type Firework, fireworkSchedule } from '../../sim/weather';
import { PuffLayer } from './smoke';

interface Rocket {
  x: number;
  z: number;
  y: number;
  vy: number;
  fw: Firework;
}

export class Fireworks {
  readonly sparks = new PuffLayer(2400, true, 8);
  /** 0..1 flash of the latest bursts (drives a bloom boost). */
  flash = 0;
  private key = '';
  private show: Firework[] = [];
  private next = 0;
  private lastHour = -1;
  private rockets: Rocket[] = [];
  private c = new THREE.Color();

  /** Launch whatever the schedule says is due at `hour`. onBoom gets each burst's spot. */
  sync(seed: number, day: number, hour: number, festival: boolean, w: number, h: number, onBoom: (x: number, y: number, z: number) => void): void {
    const key = `${seed}:${day}:${festival}`;
    if (key !== this.key) {
      this.key = key;
      this.show = festival ? fireworkSchedule(seed, day) : [];
      // A festival forced on (debug / photo) on a normal day gets day 7's show.
      if (festival && !this.show.length) this.show = fireworkSchedule(seed, 7);
      this.next = 0;
      this.lastHour = hour;
    }
    if (hour < this.lastHour) this.next = 0; // clock went back (new day / debug)
    // Skip bursts that are long past (loaded mid-show, or the day was skipped ahead).
    while (this.next < this.show.length && (this.show[this.next] as Firework).hour < hour - 0.02) this.next++;
    while (this.next < this.show.length && (this.show[this.next] as Firework).hour <= hour) {
      const fw = this.show[this.next++] as Firework;
      this.rockets.push({ x: fw.fx * w, z: fw.fy * h, y: 3, vy: 16 + fw.h * 0.25, fw });
    }
    this.lastHour = hour;
    this.boomCb = onBoom;
  }

  private boomCb: ((x: number, y: number, z: number) => void) | null = null;

  update(dt: number, windX: number, windZ: number): void {
    const r = Math.random;
    for (const k of [...this.rockets]) {
      k.y += k.vy * dt;
      k.vy = Math.max(4, k.vy - 6 * dt);
      this.sparks.emit({ x: k.x + (r() - 0.5) * 0.1, y: k.y, z: k.z, vy: -1, size0: 0.35, size1: 0.05, life: 0.6, color: '#FFD9A0', alpha: 0.8, gravity: 2 });
      if (k.y >= k.fw.h) {
        this.burst(k);
        this.rockets.splice(this.rockets.indexOf(k), 1);
      }
    }
    this.flash = Math.max(0, this.flash - dt * 1.5);
    this.sparks.update(dt, windX, windZ);
  }

  private burst(k: Rocket): void {
    const r = Math.random;
    const fw = k.fw;
    this.c.setHSL(fw.hue, 0.95, 0.62);
    const main = `#${this.c.getHexString()}`;
    this.c.setHSL((fw.hue + 0.12) % 1, 0.9, 0.75);
    const alt = `#${this.c.getHexString()}`;
    const speed = 6 + fw.size / 25;
    for (let i = 0; i < fw.size; i++) {
      // Even directions on a sphere (golden spiral) with a little jitter.
      const t = (i + 0.5) / fw.size;
      const inc = Math.acos(1 - 2 * t);
      const az = i * 2.39996;
      const s = speed * (0.85 + r() * 0.3);
      this.sparks.emit({
        x: k.x,
        y: k.y,
        z: k.z,
        vx: Math.sin(inc) * Math.cos(az) * s,
        vy: Math.cos(inc) * s,
        vz: Math.sin(inc) * Math.sin(az) * s,
        size0: 1.4,
        size1: 0.3,
        life: 1.5 + r() * 0.8,
        color: i % 3 === 0 ? alt : main,
        alpha: 1,
        gravity: 3.2,
        drag: 1.1,
        windK: 0.15,
      });
    }
    this.flash = Math.min(1, this.flash + 0.5);
    this.boomCb?.(k.x, k.y, k.z);
  }

  dispose(): void {
    this.sparks.dispose();
  }
}
