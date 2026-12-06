// Canvas 2D world renderer: baked ground chunks, y-sorted sprites, lighting, world UI.
import { Camera } from '../engine/camera';
import type { Customer, DistrictId, Vec2 } from '../types';
import { RARITY } from '../data/customers';
import { DISH_BY_ID } from '../data/dishes';
import { APRON_COLORS, FURNITURE_BY_ID, TENT_COLORS, footprint } from '../data/furniture';
import { INGREDIENT_BY_ID } from '../data/ingredients';
import { signalAt } from '../sim/ambient';
import { patienceFrac } from '../sim/customer';
import type { Sim } from '../sim/sim';
import { Building, District, Light, PAL, TILE, Tile, idx } from '../world/tiles';
import { paintDecal, paintTile } from './groundPaint';
import { Lighting } from './lighting';
import { Particles } from './particles';
import type { Ghost, WorldRenderer } from './types';

export type { Ghost } from './types';
import {
  SpriteAtlas,
  drawBoxFallback,
  drawCharacterFallback,
  drawStallFallback,
  drawTentFallback,
  drawVehicleFallback,
  rr,
  shade,
  shadow,
} from './sprites';

const CHUNK = 512;
const FONT = '"Baloo 2", "Nunito", system-ui, sans-serif';
const EMOJI = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

/** Tindahan pedestal displays: [sprite key, scale] per section (falls back to emoji). */
const PEDESTAL_SHOWCASE: Record<string, [string, number][]> = {
  Stoves: [['furn_grill_basic', 0.8], ['furn_kawali_standard', 0.8], ['furn_kaldero_basic', 0.8], ['furn_grill_deluxe', 0.75], ['furn_kawali_deluxe', 0.75]],
  Appliances: [['furn_steamer_basic', 0.8], ['furn_chiller_standard', 0.7], ['furn_steamer_deluxe', 0.7], ['furn_chiller_basic', 0.8]],
  'Tent Canopies': [['tent_orange_single', 0.42], ['tent_green_single', 0.42], ['tent_blue_single', 0.42], ['tent_red_single', 0.42]],
  'Tables and Chairs': [['furn_table_plastic', 0.6], ['furn_monobloc', 1], ['furn_stool', 1], ['furn_table_wood', 0.6], ['furn_stool_low', 1]],
  'Counters and Table Tops': [['counter_tile', 0.9], ['counter_steel', 0.9], ['counter_narra', 0.9]],
};

interface Drawable {
  y: number;
  draw: () => void;
}

interface Popup {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

export class Renderer implements WorldRenderer {
  readonly cam = new Camera();
  readonly atlas = new SpriteAtlas();
  readonly particles = new Particles();
  private lighting: Lighting;
  private ctx: CanvasRenderingContext2D;
  private ground = new Map<string, (HTMLCanvasElement | null)[][]>();
  private popups: Popup[] = [];
  private dpr = 1;
  private time = 0;
  private smokeAcc = 0;
  ghost: Ghost | null = null;
  removeHover: number | null = null;
  customizeOpen = false;
  showPads = false;
  hidePrompt = false;
  fade = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private sim: Sim,
  ) {
    const c = canvas.getContext('2d');
    if (!c) throw new Error('2D canvas unavailable');
    this.ctx = c;
    this.lighting = new Lighting();
    sim.events.on('particles', (e) => this.particles.emit(e.kind, e.x, e.y, e.n ?? 6));
    sim.events.on('popup', (p) => this.popups.push({ ...p, life: 1.4 }));
    sim.events.on('shake', (s) => (this.cam.shake = Math.max(this.cam.shake, s)));
    sim.events.on('teleported', () => this.snapCamera());
    this.snapCamera();
  }

  resize(w: number, h: number, dpr: number): void {
    this.dpr = dpr;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.cam.viewW = w;
    this.cam.viewH = h;
  }

  snapCamera(): void {
    const d = this.sim.districts[this.sim.player.district];
    this.cam.bounds = { w: d.w * TILE, h: d.h * TILE };
    this.cam.follow(this.sim.player.pos.x * TILE, this.sim.player.pos.y * TILE, true);
  }

  panTo(x: number, y: number): void {
    this.cam.x = x * TILE;
    this.cam.y = y * TILE;
  }

  async load(base: string): Promise<void> {
    await this.atlas.load(base);
  }

  screenToWorld(sx: number, sy: number): Vec2 {
    const w = this.cam.screenToWorld(sx, sy);
    return { x: w.x / TILE, y: w.y / TILE };
  }

  addZoom(steps: number): void {
    this.cam.addZoom(steps);
  }

  /** The 2D view is top-down: input maps straight onto the map. */
  moveBasis(x: number, y: number): Vec2 {
    return { x, y };
  }

  orbit(): void {}

  toggleView(): void {}

  /** Top-down: you hear from where you stand, north up. */
  listener(): { x: number; y: number; yaw: number } {
    const p = this.sim.player.pos;
    return { x: p.x, y: p.y, yaw: 0 };
  }

  dispose(): void {
    this.ground.clear();
  }

  // ------------------------------------------------------------ ground bake

  private groundChunks(d: District): (HTMLCanvasElement | null)[][] {
    const key = `${d.id}:${d.seedUsed}`;
    const hit = this.ground.get(key);
    if (hit) return hit;
    const cw = Math.ceil((d.w * TILE) / CHUNK);
    const ch = Math.ceil((d.h * TILE) / CHUNK);
    const rows: (HTMLCanvasElement | null)[][] = [];
    for (let cy = 0; cy < ch; cy++) {
      const row: (HTMLCanvasElement | null)[] = [];
      for (let cx = 0; cx < cw; cx++) {
        const c = document.createElement('canvas');
        c.width = CHUNK;
        c.height = CHUNK;
        const g = c.getContext('2d');
        if (!g) {
          row.push(null);
          continue;
        }
        g.translate(-cx * CHUNK, -cy * CHUNK);
        const tx0 = Math.floor((cx * CHUNK) / TILE);
        const ty0 = Math.floor((cy * CHUNK) / TILE);
        for (let y = ty0; y < Math.min(d.h, ty0 + CHUNK / TILE + 1); y++)
          for (let x = tx0; x < Math.min(d.w, tx0 + CHUNK / TILE + 1); x++) paintTile(g, d, x, y);
        for (const dc of d.decals) paintDecal(g, dc.kind, dc.x, dc.y, dc.w, dc.h);
        const blds = [...d.buildings].sort((a, b) => a.y + a.h - (b.y + b.h));
        for (const b of blds) this.drawBuilding(g, b);
        row.push(c);
      }
      rows.push(row);
    }
    this.ground.set(key, rows);
    return rows;
  }

  private drawBuilding(g: CanvasRenderingContext2D, b: Building): void {
    const H = b.floors * 10;
    const x = b.x * TILE;
    const yBase = (b.y + b.h) * TILE;
    const w = b.w * TILE;
    const roofY = b.y * TILE - H;
    // roof
    g.fillStyle = b.roof;
    g.fillRect(x, roofY, w, b.h * TILE);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(x, roofY, w, 3);
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.strokeRect(x + 0.5, roofY + 0.5, w - 1, b.h * TILE - 1);
    // parapet clutter
    let s = (b.x * 31 + b.y * 17) | 0;
    const rnd = () => {
      s = (s * 16807 + 11) % 2147483647;
      return s / 2147483647;
    };
    for (let i = 0; i < 3; i++) {
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(x + 6 + rnd() * (w - 20), roofY + 6 + rnd() * (b.h * TILE - 20), 10, 6);
    }
    if (b.tank) {
      const tx = x + 10 + rnd() * (w - 30);
      const ty = roofY + 10 + rnd() * Math.max(4, b.h * TILE - 40);
      g.fillStyle = '#2F5FD0';
      g.beginPath();
      g.ellipse(tx + 8, ty + 14, 9, 4, 0, 0, Math.PI * 2);
      g.fill();
      g.fillRect(tx - 1, ty, 18, 14);
      g.fillStyle = '#4C7BE8';
      g.beginPath();
      g.ellipse(tx + 8, ty, 9, 4, 0, 0, Math.PI * 2);
      g.fill();
    }
    if (b.antenna) {
      g.strokeStyle = '#B0B4BA';
      g.lineWidth = 1.5;
      const ax = x + w * 0.7;
      const ay = roofY + 12;
      g.beginPath();
      g.moveTo(ax, ay + 10);
      g.lineTo(ax, ay - 14);
      g.moveTo(ax - 6, ay - 8);
      g.lineTo(ax + 6, ay - 8);
      g.moveTo(ax - 4, ay - 12);
      g.lineTo(ax + 4, ay - 12);
      g.stroke();
    }
    // south face
    const faceTop = yBase - H;
    g.fillStyle = b.facade;
    g.fillRect(x, faceTop, w, H);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(x, faceTop, w, 2);
    for (let f = 1; f < b.floors; f++) {
      const fy = yBase - (f + 1) * 10;
      for (let wx = x + 4; wx < x + w - 6; wx += 9) {
        if (b.style === 'glass') {
          g.fillStyle = (f + wx) % 3 === 0 ? '#9FD8FF' : '#5E87A8';
          g.fillRect(wx, fy + 2, 8, 6);
        } else {
          g.fillStyle = rnd() < 0.35 ? '#FFD98A' : '#2A2E3A';
          if (b.style === 'heritage') {
            g.beginPath();
            g.moveTo(wx, fy + 8);
            g.lineTo(wx, fy + 4);
            g.arc(wx + 2.5, fy + 4, 2.5, Math.PI, 0);
            g.lineTo(wx + 5, fy + 8);
            g.fill();
            g.fillStyle = 'rgba(90,60,30,0.6)';
            g.fillRect(wx - 1, fy + 3, 1, 5);
            g.fillRect(wx + 5, fy + 3, 1, 5);
          } else g.fillRect(wx, fy + 3, 5, 5);
        }
      }
    }
    for (const ac of b.ac) {
      const ay = yBase - (ac.floor + 1) * 10 + 2;
      g.fillStyle = '#D8DCE0';
      g.fillRect(x + ac.x * TILE, ay, 8, 6);
      g.fillStyle = '#9AA0A6';
      g.fillRect(x + ac.x * TILE + 1, ay + 1, 3, 4);
    }
    // ground floor: shutter or shopfront
    if (b.shutter) {
      g.fillStyle = b.shutterColor;
      g.fillRect(x + 3, yBase - 10, w - 6, 10);
      g.fillStyle = 'rgba(0,0,0,0.2)';
      for (let yy = yBase - 9; yy < yBase; yy += 2) g.fillRect(x + 3, yy, w - 6, 1);
      // awning strip on the street side
      g.fillStyle = b.side === 'W' ? '#C8553D' : '#3E7C4F';
      const sx = b.side === 'W' ? x + w - 4 : x;
      g.fillRect(sx, b.y * TILE + 4, 4, b.h * TILE - 8);
    }
    if (b.sign) {
      g.save();
      g.fillStyle = '#1A1030';
      rr(g, x + w - 20, roofY + 40, 18, b.h * TILE - 80, 4);
      g.fill();
      g.translate(x + w - 11, roofY + b.h * TILE / 2);
      g.rotate(Math.PI / 2);
      g.font = `bold 13px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = PAL.neonPink;
      g.shadowBlur = 8;
      g.fillStyle = '#FFC1E3';
      g.fillText(b.sign, 0, 0);
      g.restore();
    }
  }

  // ------------------------------------------------------------ main render

  render(alpha: number, frameDt: number): void {
    const sim = this.sim;
    const d = sim.districts[sim.player.district];
    this.time += frameDt;
    this.particles.update(frameDt);
    for (const p of this.popups) {
      p.life -= frameDt;
      p.y -= frameDt * 0.8;
    }
    this.popups = this.popups.filter((p) => p.life > 0);

    const pl = sim.player;
    const ppx = (pl.prev.x + (pl.pos.x - pl.prev.x) * alpha) * TILE;
    const ppy = (pl.prev.y + (pl.pos.y - pl.prev.y) * alpha) * TILE;
    this.cam.bounds = { w: d.w * TILE, h: d.h * TILE };
    this.cam.follow(ppx, ppy - 16);
    this.cam.updateShake(frameDt, Math.random);

    const ctx = this.ctx;
    const z = this.cam.zoom * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = PAL.night;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(z, 0, 0, z, -this.cam.left * z, -this.cam.top * z);
    ctx.imageSmoothingEnabled = true;

    const view = {
      x0: this.cam.left - 64,
      y0: this.cam.top - 96,
      x1: this.cam.left + this.cam.viewW / this.cam.zoom + 64,
      y1: this.cam.top + this.cam.viewH / this.cam.zoom + 160,
    };
    const visible = (x: number, y: number, m = 0) => x > view.x0 - m && x < view.x1 + m && y > view.y0 - m && y < view.y1 + m;

    // Ground chunks.
    const chunks = this.groundChunks(d);
    chunks.forEach((row, cy) =>
      row.forEach((c, cx) => {
        if (!c) return;
        const x = cx * CHUNK;
        const y = cy * CHUNK;
        if (x + CHUNK < view.x0 || y + CHUNK < view.y0 - 300 || x > view.x1 || y > view.y1) return;
        ctx.drawImage(c, x, y);
      }),
    );

    const night = sim.clock.darkness();
    const lightsOn = Math.max(0, Math.min(1, (sim.clock.hour - 17) * 2));
    this.drawAnimatedSigns(d, lightsOn, visible);
    if (d.id === 'eatery') this.drawEateryGround(d);

    const list: Drawable[] = [];
    const push = (y: number, draw: () => void) => list.push({ y, draw });

    // Tents and stalls.
    for (const t of d.tents) {
      const x = t.x * TILE;
      const y = t.y * TILE;
      if (!visible(x, y, 160)) continue;
      push((t.y + t.h) * TILE - 2, () => this.drawTent(t.x, t.y, t.w, t.h, t.color, t.colorName, t.fringe, t.double, lightsOn > 0.3));
    }
    for (const s of d.stalls) {
      if (!visible(s.x * TILE, s.y * TILE, 96)) continue;
      push(s.y * TILE + (s.len * TILE) / 2 - 4, () => this.drawStall(s.x, s.y, s.len, s.category, s.side, s.id));
      // Vendor stands between the lean-to awning and the counter, where the oblique view can see them.
      const vx = s.side === 'W' ? s.x - 0.66 : s.x + 0.66;
      push(s.y * TILE - 6, () => this.drawChar(vx, s.y - 0.2, s.vendorVariant, s.side === 'W' ? 3 : 1, 0, false));
    }
    for (const p of d.props) {
      if (p.layer !== 'sorted' || !visible(p.x * TILE, p.y * TILE, 96)) continue;
      push(p.y * TILE, () => this.drawProp(p.kind, p.x, p.y, p.flip ?? false, p.variant ?? 0, p.label));
    }
    // Ambient pedestrians and vehicles.
    for (const p of sim.ambient.peds) {
      const x = p.prev.x + (p.pos.x - p.prev.x) * alpha;
      const y = p.prev.y + (p.pos.y - p.prev.y) * alpha;
      if (!visible(x * TILE, y * TILE, 48)) continue;
      push(y * TILE, () => {
        this.drawChar(x, y, p.variant, p.dir, p.walkPhase, p.pause <= 0);
        if (p.bag) {
          ctx.fillStyle = '#E8E2D0';
          rr(ctx, x * TILE + (p.dir === 1 ? -12 : 7), y * TILE - 16, 6, 8, 2);
          ctx.fill();
        }
      });
    }
    const sig = signalAt(sim.time);
    if (d.id === 'grocery')
      for (const v of sim.ambient.vehicles) {
        const x = v.prevX + (v.x - v.prevX) * alpha;
        if (!visible(x * TILE, v.y * TILE, 200)) continue;
        push(v.y * TILE + 10, () => this.drawVehicle(v.kind, x, v.y, v.len, v.dir, v.variant, v.riders, v.route));
      }
    if (d.id === 'eatery') this.collectEatery(push, alpha);
    // Player.
    push(ppy, () => this.drawPlayer(ppx / TILE, ppy / TILE));

    list.sort((a, b) => a.y - b.y);
    for (const it of list) it.draw();

    // Overhead layer.
    this.drawOverhead(d, lightsOn, visible);
    if (d.id === 'eatery') this.drawCanopy(d, lightsOn);

    // Smoke from busy grills / kawali.
    this.smokeAcc += frameDt;
    if (this.smokeAcc > 0.18 && d.id === 'eatery') {
      this.smokeAcc = 0;
      for (const a of sim.appliances)
        if (a.slots.some((s) => s !== null)) {
          this.particles.emit('smoke', a.tile.x + 0.5, a.tile.y - 0.2, 1);
          if (a.family === 'grill' || a.family === 'kawali') this.particles.emit('sizzle', a.tile.x + 0.5, a.tile.y + 0.1, 1);
        }
    }
    this.particles.draw(ctx);

    // Lighting.
    const dyn: Light[] = d.lights.filter((l) => l.dynamic);
    if (d.id === 'grocery') {
      const col = sig === 'green' ? PAL.green : sig === 'yellow' ? PAL.yellow : PAL.red;
      for (const l of dyn) if (l.r === 2.2) l.color = col;
      for (const v of sim.ambient.vehicles) {
        const hx = v.x + (v.dir * v.len) / 2 + v.dir * 1.2;
        dyn.push({ x: hx, y: v.y - 0.3, r: 2.6, color: '#FFF3C4', intensity: 0.55, flicker: 0, dynamic: true, dusk: false });
      }
    }
    if (d.id === 'eatery')
      for (const a of sim.appliances)
        if (a.family === 'grill' && a.slots.some((s) => s !== null))
          dyn.push({ x: a.tile.x + 0.5, y: a.tile.y + 0.3, r: 2, color: '#FF7A2E', intensity: 0.6, flicker: 0.4, dynamic: true, dusk: false });
    const interior = d.id === 'shop' ? 0.25 : d.id === 'home' ? 0.35 * night + 0.1 : 0;
    if (sim.settings.lighting) this.lighting.apply(ctx, this.cam, d, night, lightsOn, this.time, dyn, this.dpr, interior);
    else if (night > 0) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(14,20,48,${0.25 * night})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.restore();
    }

    // World-space UI.
    ctx.setTransform(z, 0, 0, z, -this.cam.left * z, -this.cam.top * z);
    ctx.globalCompositeOperation = 'source-over';
    if (d.id === 'eatery') this.drawEateryUI(alpha);
    this.drawPlayerUI(ppx / TILE, ppy / TILE);
    for (const p of this.popups) {
      ctx.globalAlpha = Math.min(1, p.life);
      this.outlinedText(p.text, p.x * TILE, p.y * TILE, 15, p.color);
    }
    ctx.globalAlpha = 1;
    if (!this.hidePrompt && sim.interactable && !this.customizeOpen) {
      const it = sim.interactable;
      this.pill(it.label, it.x * TILE, it.y * TILE - 44, '#FFF8E7', 'rgba(20,24,50,0.88)');
    }
    if (this.fade > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(14,20,48,${this.fade})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  // ------------------------------------------------------------ pieces

  private snap(v: number): number {
    const k = this.cam.zoom * this.dpr;
    return Math.round(v * k) / k;
  }

  private frameFor(moving: boolean, phase: number): number {
    if (!moving) return 0;
    return Math.floor(phase / Math.PI) % 2 === 0 ? 1 : 2;
  }

  drawChar(x: number, y: number, variant: number, dir: number, phase: number, moving: boolean): void {
    const px = this.snap(x * TILE);
    const py = this.snap(y * TILE);
    const f = this.frameFor(moving, phase);
    const d = dir === 1 ? 3 : dir;
    if (!this.atlas.draw(this.ctx, `char_${variant % 24}_${d}_${f}`, px, py, { flip: dir === 1 })) drawCharacterFallback(this.ctx, px, py, variant, dir, phase, moving);
  }

  private drawPlayer(x: number, y: number): void {
    const p = this.sim.player;
    const apron = this.sim.apron in APRON_COLORS ? this.sim.apron : 'white';
    const px = this.snap(x * TILE);
    const py = this.snap(y * TILE);
    const f = this.frameFor(p.moving, p.walkPhase);
    const d = p.dir === 1 ? 3 : p.dir;
    if (!this.atlas.draw(this.ctx, `player_${apron}_${d}_${f}`, px, py, { flip: p.dir === 1 }))
      drawCharacterFallback(this.ctx, px, py, 9, p.dir, p.walkPhase, p.moving, APRON_COLORS[apron]);
    // Hat.
    const ctx = this.ctx;
    const hy = py - 46;
    if (this.sim.hat === 'cap') {
      ctx.fillStyle = '#C8553D';
      rr(ctx, px - 9, hy, 18, 7, 3);
      ctx.fill();
      ctx.fillRect(px - 2 + (p.dir === 3 ? 6 : p.dir === 1 ? -14 : -4), hy + 5, 10, 3);
    } else if (this.sim.hat === 'salakot') {
      ctx.fillStyle = '#C9A25E';
      ctx.beginPath();
      ctx.moveTo(px - 15, hy + 8);
      ctx.lineTo(px, hy - 6);
      ctx.lineTo(px + 15, hy + 8);
      ctx.closePath();
      ctx.fill();
    } else if (this.sim.hat === 'bandana') {
      ctx.fillStyle = '#D93A2B';
      rr(ctx, px - 9, hy + 3, 18, 5, 2);
      ctx.fill();
    }
  }

  private drawTent(tx: number, ty: number, tw: number, th: number, color: string, colorName: string, fringe: 'E' | 'W', double: boolean, lit: boolean): void {
    const cx = (tx + tw / 2) * TILE;
    const base = (ty + th) * TILE;
    const nominal = double ? 6 : 3;
    const key = `tent_${colorName}_${double ? 'double' : 'single'}`;
    const sy = th / nominal;
    if (!this.atlas.draw(this.ctx, key, this.snap(cx), this.snap(base), { flip: fringe === 'W', sy })) drawTentFallback(this.ctx, tx * TILE, ty * TILE, tw * TILE, th * TILE, color, fringe, lit);
  }

  private drawStall(x: number, y: number, len: number, category: string, side: 'W' | 'E', seed: number): void {
    const px = this.snap(x * TILE);
    const base = (y + len / 2) * TILE;
    const key = `stall_${slug(category)}`;
    if (!this.atlas.draw(this.ctx, key, px, this.snap(base), { flip: side === 'E', sy: len / 3 })) drawStallFallback(this.ctx, px, y * TILE, len, category, side === 'E', seed + 7);
  }

  private drawVehicle(kind: string, x: number, y: number, len: number, dir: number, variant: number, riders: number, route?: string): void {
    const ctx = this.ctx;
    const px = this.snap(x * TILE);
    const py = this.snap(y * TILE);
    const v = kind === 'motorbike' ? `${variant % 3}_${riders}` : kind === 'jeepney' ? `${variant % 4}` : kind === 'sedan' ? `${variant % 3}` : `${variant % 2}`;
    if (!this.atlas.draw(ctx, `veh_${kind}_${v}`, px, py + 8, { flip: dir < 0 })) drawVehicleFallback(ctx, kind, px, py + 8, len, dir, variant, riders);
    if (route) {
      // Route placard above the windshield.
      const fx = px + dir * (len * TILE * 0.5 - 18);
      ctx.fillStyle = '#FFF8E7';
      rr(ctx, fx - 12, py - 48, 24, 11, 2);
      ctx.fill();
      ctx.fillStyle = '#C8553D';
      ctx.font = `bold 9px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(route, fx, py - 42);
    }
  }

  private drawProp(kind: string, x: number, y: number, flip: boolean, variant: number, label?: string): void {
    const ctx = this.ctx;
    const px = this.snap(x * TILE);
    const py = this.snap(y * TILE);
    const key = kind === 'tarp_pile' ? 'tarp_pile' : `prop_${kind}`;
    const drawn = this.atlas.draw(ctx, key, px, py, { flip });
    if (kind === 'traffic_light') {
      // Lamp colours are live, drawn over the pole.
      const sig = signalAt(this.sim.time);
      const lx = px + (flip ? -10 : 10);
      const ly = py - 58;
      ctx.fillStyle = '#1B1B1B';
      rr(ctx, lx - 5, ly - 14, 10, 28, 3);
      ctx.fill();
      const cols: [string, boolean][] = [
        [PAL.red, sig === 'red'],
        [PAL.yellow, sig === 'yellow'],
        [PAL.green, sig === 'green'],
      ];
      cols.forEach(([c, on], i) => {
        ctx.fillStyle = on ? c : shade(c, 0.25);
        ctx.beginPath();
        ctx.arc(lx, ly - 8 + i * 8, 3, 0, Math.PI * 2);
        ctx.fill();
      });
      if (drawn) return;
      ctx.fillStyle = '#5A5F66';
      ctx.fillRect(px - 1.5, py - 56, 3, 56);
      return;
    }
    if (kind === 'pedestal') {
      if (!drawn) drawBoxFallback(ctx, px, py, 26, 18, 10, '#E9EEF5');
      // Display a miniature of a real item from the Blender kit, when one exists for the section.
      const shown = PEDESTAL_SHOWCASE[label ?? ''];
      if (shown) {
        const item = shown[(variant + Math.floor(x)) % shown.length] as [string, number];
        const bob = Math.sin(this.time * 2 + x) * 1.5;
        if (this.atlas.draw(ctx, item[0], px, py - 20 + bob, { scale: item[1] })) return;
      }
      const icons = ['🔥', '🍳', '🪑', '🧱', '🟧', '⛺', '🧊', '🍲'];
      ctx.font = `16px ${EMOJI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(icons[(variant + Math.floor(x)) % icons.length] as string, px, py - 24 + Math.sin(this.time * 2 + x) * 1.5);
      return;
    }
    if (drawn) return;
    switch (kind) {
      case 'street_lamp':
        ctx.fillStyle = '#4A4F57';
        ctx.fillRect(px - 1.5, py - 70, 3, 70);
        ctx.fillStyle = '#FFE3A8';
        rr(ctx, px - 6, py - 74, 12, 6, 2);
        ctx.fill();
        break;
      case 'obelisk':
        shadow(ctx, px, py, 20, 6);
        ctx.fillStyle = '#7D7F86';
        ctx.fillRect(px - 14, py - 14, 28, 14);
        ctx.fillStyle = '#9A9CA3';
        ctx.beginPath();
        ctx.moveTo(px - 8, py - 14);
        ctx.lineTo(px - 4, py - 100);
        ctx.lineTo(px, py - 108);
        ctx.lineTo(px + 4, py - 100);
        ctx.lineTo(px + 8, py - 14);
        ctx.fill();
        ctx.fillStyle = '#C9A25E';
        ctx.fillRect(px - 7, py - 34, 14, 9);
        break;
      case 'bus_stop':
        drawBoxFallback(ctx, px, py, 92, 20, 34, '#3D6E8F');
        break;
      case 'stop_sign':
        ctx.fillStyle = '#666';
        ctx.fillRect(px - 1, py - 40, 2, 40);
        ctx.fillStyle = PAL.red;
        ctx.beginPath();
        ctx.arc(px, py - 44, 8, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'hand_cart':
        drawBoxFallback(ctx, px, py, 28, 18, 14, variant % 2 ? '#C8553D' : '#3E7C4F', '🥭');
        break;
      case 'umbrella_vendor':
        drawBoxFallback(ctx, px, py, 18, 12, 12, '#8A6238', '🍡');
        ctx.fillStyle = ['#D93A2B', '#2F5FD0', '#F2B134', '#3E9B4F'][variant % 4] as string;
        ctx.beginPath();
        ctx.arc(px, py - 40, 20, Math.PI, 0);
        ctx.fill();
        break;
      case 'box_stack':
        drawBoxFallback(ctx, px, py, 22, 14, 22, '#B08A5A');
        break;
      case 'tarp_pile':
        drawBoxFallback(ctx, px, py, 60, 20, 8, '#5B6B7A');
        break;
      case 'cooler':
        drawBoxFallback(ctx, px, py, 56, 20, 22, '#F5F5F5', '🧊');
        break;
      case 'wash_basin':
        drawBoxFallback(ctx, px, py, 26, 18, 10, '#3DB5FF', '🫧');
        break;
      case 'water_jug':
        drawBoxFallback(ctx, px, py, 16, 12, 20, '#7FC8FF');
        break;
      case 'radio':
        drawBoxFallback(ctx, px, py, 16, 8, 10, '#8A5A2B', '📻');
        break;
      case 'pole':
        ctx.fillStyle = '#A0A6AD';
        ctx.fillRect(px - 2, py - 60, 4, 60);
        break;
      case 'chest':
        drawBoxFallback(ctx, px, py, 56, 20, 20, '#8A5A2B', '📦');
        break;
      case 'sofa':
        drawBoxFallback(ctx, px, py, 60, 22, 16, '#C8553D');
        break;
      case 'bed':
        drawBoxFallback(ctx, px, py, 60, 56, 12, '#FFF8E7', '🛏️');
        break;
      case 'wardrobe':
        drawBoxFallback(ctx, px, py, 60, 18, 44, '#7A4A22', '👕');
        break;
      case 'ac_unit':
        drawBoxFallback(ctx, px, py, 26, 16, 20, '#D8DCE0');
        break;
      case 'cashier':
        drawBoxFallback(ctx, px, py, 150, 26, 26, '#3DB5FF', '🧾');
        break;
      default:
        drawBoxFallback(ctx, px, py, 20, 12, 14, '#999', label ? undefined : '❔');
    }
  }

  private drawAnimatedSigns(d: District, lightsOn: number, visible: (x: number, y: number, m?: number) => boolean): void {
    const ctx = this.ctx;
    const t = this.time;
    for (const b of d.buildings) {
      const bb = b.billboard;
      if (!bb) continue;
      const H = b.floors * 10;
      const x = bb.x * TILE;
      const y = bb.y * TILE - H;
      const w = bb.w * TILE;
      const h = bb.h * TILE;
      if (!visible(x, y, 200)) continue;
      ctx.fillStyle = '#111522';
      rr(ctx, x + 2, y + 2, w - 4, h - 4, 4);
      ctx.fill();
      if (lightsOn > 0.05) {
        const off = ((t * 40 + bb.phase * 50) % (h * 2)) - h;
        const g = ctx.createLinearGradient(x, y + off, x, y + off + h * 2);
        g.addColorStop(0, bb.c1);
        g.addColorStop(0.5, bb.c2);
        g.addColorStop(1, bb.c1);
        ctx.globalAlpha = 0.35 + 0.65 * lightsOn;
        ctx.fillStyle = g;
        rr(ctx, x + 5, y + 5, w - 10, h - 10, 3);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.save();
      ctx.translate(x + w / 2, y + h / 2);
      ctx.rotate(Math.PI / 2);
      ctx.font = `bold ${Math.min(16, w * 0.4)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = lightsOn > 0.05 ? '#FFFFFF' : '#8A8FA0';
      ctx.fillText(bb.name, 0, 0, h - 14);
      ctx.restore();
    }
    for (const s of d.screens) {
      const x = s.x * TILE;
      const y = s.y * TILE;
      const w = s.w * TILE;
      const h = s.h * TILE;
      if (!visible(x, y, 100)) continue;
      ctx.fillStyle = '#111';
      ctx.fillRect(x, y - 30, w, h + 30);
      const g = ctx.createLinearGradient(x + ((t * 60 + s.phase * 30) % w) - w, y, x + ((t * 60 + s.phase * 30) % w) + w, y);
      g.addColorStop(0, PAL.neonBlue);
      g.addColorStop(0.5, PAL.neonPink);
      g.addColorStop(1, PAL.neonBlue);
      ctx.fillStyle = g;
      ctx.fillRect(x + 3, y - 27, w - 6, h + 22);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = `bold 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const msgs = ['MAAYONG GABII!', 'LECHON KING', 'BUKO FRESH', 'SINULOG 2027', 'HALO PALACE'];
      ctx.fillText(msgs[Math.floor(t / 4 + s.phase) % msgs.length] as string, x + w / 2, y + h / 2 - 12, w - 8);
    }
  }

  private drawOverhead(d: District, lightsOn: number, visible: (x: number, y: number, m?: number) => boolean): void {
    const ctx = this.ctx;
    for (const w of d.wires) {
      if (!visible(w.x1 * TILE, w.y1 * TILE, 300)) continue;
      const lift = 70;
      const x1 = w.x1 * TILE;
      const x2 = w.x2 * TILE;
      const y = w.y1 * TILE - lift;
      ctx.strokeStyle = 'rgba(20,20,20,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x1, y);
      ctx.quadraticCurveTo((x1 + x2) / 2, y + 22, x2, y);
      ctx.stroke();
      const n = w.bulbs.length - 1;
      w.bulbs.forEach((c, i) => {
        const t = i / n;
        const bx = x1 + (x2 - x1) * t;
        const by = y + 44 * t * (1 - t);
        ctx.fillStyle = lightsOn > 0.2 ? c : shade(c, 0.5);
        ctx.beginPath();
        ctx.arc(bx, by + 2, 2.4, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    for (const p of d.props) {
      if (p.layer !== 'overhead' || !visible(p.x * TILE, p.y * TILE, 200)) continue;
      const px = p.x * TILE;
      const py = p.y * TILE;
      if (p.kind === 'arch') {
        if (this.atlas.draw(ctx, 'prop_arch', px, py)) {
          // Blender beam spans z 3.2..4.0 -> screen y about py-90..py-72 at 32 px/tile.
          this.outlinedText(p.label ?? '', px, py - 84, 18, '#FFE7A6');
          continue;
        }
        ctx.fillStyle = '#6B4A2B';
        ctx.fillRect(px - 112, py - 100, 8, 100);
        ctx.fillRect(px + 104, py - 100, 8, 100);
        ctx.fillStyle = '#C8553D';
        rr(ctx, px - 124, py - 128, 248, 32, 8);
        ctx.fill();
        this.outlinedText(p.label ?? '', px, py - 112, 18, '#FFE7A6');
      } else if (p.kind === 'flags') {
        const cols = ['#D93A2B', '#FFD23D', '#2F5FD0', '#FFF8E7', '#3E9B4F'];
        for (let i = 0; i < 18; i++) {
          const fx = 7 * TILE + i * 14;
          const fy = py - 80 + Math.sin(i * 0.5) * 3;
          ctx.fillStyle = cols[(i + (p.variant ?? 0)) % cols.length] as string;
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          ctx.lineTo(fx + 10, fy);
          ctx.lineTo(fx + 5, fy + 10 + Math.sin(this.time * 3 + i) * 1.5);
          ctx.fill();
        }
      } else if (p.kind === 'bunting') {
        const cols = ['#D93A2B', '#FFD23D', '#2F5FD0', '#FFF8E7'];
        for (let i = 0; i < 34; i++) {
          const fx = 7 * TILE + i * 17;
          ctx.fillStyle = cols[i % cols.length] as string;
          ctx.beginPath();
          ctx.moveTo(fx, py - 40);
          ctx.lineTo(fx + 12, py - 40);
          ctx.lineTo(fx + 6, py - 30 + Math.sin(this.time * 3 + i) * 1.5);
          ctx.fill();
        }
      } else if (p.kind === 'menu_board') {
        ctx.fillStyle = '#6B4A2B';
        rr(ctx, px - 22, py - 86, 44, 52, 4);
        ctx.fill();
        ctx.fillStyle = '#23302A';
        rr(ctx, px - 19, py - 83, 38, 46, 3);
        ctx.fill();
        ctx.font = `bold 7px ${FONT}`;
        ctx.fillStyle = '#FFF8E7';
        ctx.textAlign = 'center';
        ctx.fillText('MENU', px, py - 76);
        ctx.font = `10px ${EMOJI}`;
        this.sim.menu.slice(0, 8).forEach((id, i) => ctx.fillText(DISH_BY_ID[id]?.emoji ?? '', px - 12 + (i % 3) * 12, py - 64 + Math.floor(i / 3) * 12));
      } else if (p.kind === 'section_sign') {
        ctx.save();
        ctx.shadowColor = p.color ?? PAL.neonPink;
        ctx.shadowBlur = 10;
        ctx.font = `bold 14px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = p.color ?? PAL.neonPink;
        ctx.fillText((p.label ?? '').toUpperCase(), px, py - 8);
        ctx.restore();
      }
    }
  }

  // ------------------------------------------------------------ eatery

  private drawEateryGround(d: District): void {
    const ctx = this.ctx;
    const sim = this.sim;
    const e = d.eatery;
    if (!e) return;
    // Floor tiles (decor).
    for (const f of sim.furniture) {
      const def = FURNITURE_BY_ID[f.defId];
      if (def?.kind !== 'floor') continue;
      const x = f.tile.x * TILE;
      const y = f.tile.y * TILE;
      ctx.fillStyle = def.color;
      ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      if (def.id === 'tile_checker') {
        ctx.fillStyle = '#2B2B2B';
        ctx.fillRect(x + 1, y + 1, 15, 15);
        ctx.fillRect(x + 16, y + 16, 15, 15);
      } else if (def.id === 'tile_azulejo') {
        ctx.strokeStyle = '#FFF8E7';
        ctx.beginPath();
        ctx.arc(x + 16, y + 16, 8, 0, Math.PI * 2);
        ctx.stroke();
      } else ctx.fillRect(x + 3, y + 3, 10, 2);
    }
    // Locked areas: hatched barrier.
    const areas = sim.areas();
    for (const k of ['B', 'C'] as const) {
      if (areas[k]) continue;
      const a = e.areas[k];
      const x = 14 * TILE;
      const y = a.y0 * TILE;
      const w = 10 * TILE;
      const h = (a.y1 - a.y0 + 1) * TILE;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.fillStyle = 'rgba(10,10,20,0.45)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(242,177,52,0.5)';
      ctx.lineWidth = 5;
      for (let i = -h; i < w; i += 18) {
        ctx.beginPath();
        ctx.moveTo(x + i, y + h);
        ctx.lineTo(x + i + h, y);
        ctx.stroke();
      }
      ctx.restore();
      this.outlinedText(`🔒 Area ${k}`, x + w / 2, y + h / 2, 16, '#F2B134');
    }
    // Pads.
    const showGreen = this.customizeOpen || this.showPads;
    e.pads.forEach((p, i) => {
      const locked = i >= sim.padsUnlocked();
      ctx.strokeStyle = locked ? 'rgba(255,255,255,0.08)' : showGreen ? '#34C759' : 'rgba(255,255,255,0.18)';
      ctx.lineWidth = showGreen && !locked ? 2.5 : 1;
      ctx.setLineDash(locked ? [3, 3] : []);
      ctx.strokeRect(p.x * TILE + 2, p.y * TILE + 2, TILE - 4, TILE - 4);
      if (showGreen && !locked) {
        ctx.fillStyle = 'rgba(52,199,89,0.28)';
        ctx.fillRect(p.x * TILE + 2, p.y * TILE + 2, TILE - 4, TILE - 4);
      }
    });
    ctx.setLineDash([]);
    if (showGreen && this.sim.tutorialStep === 1) {
      // Suggested table + stool footprint pads.
      const sx = 16;
      const sy = 15;
      ctx.fillStyle = 'rgba(52,199,89,0.35)';
      ctx.strokeStyle = '#34C759';
      ctx.lineWidth = 2;
      ctx.fillRect(sx * TILE, sy * TILE, TILE * 2, TILE * 2);
      ctx.strokeRect(sx * TILE, sy * TILE, TILE * 2, TILE * 2);
      for (const [x, y] of [
        [sx - 1, sy],
        [sx + 2, sy],
        [sx - 1, sy + 1],
        [sx + 2, sy + 1],
      ] as [number, number][]) {
        ctx.fillRect(x * TILE + 4, y * TILE + 4, TILE - 8, TILE - 8);
        ctx.strokeRect(x * TILE + 4, y * TILE + 4, TILE - 8, TILE - 8);
      }
    }
    // Ghost footprint.
    if (this.ghost) {
      const def = FURNITURE_BY_ID[this.ghost.defId];
      if (def) {
        const fp = footprint(def, this.ghost.rot);
        ctx.fillStyle = this.ghost.valid ? 'rgba(52,199,89,0.45)' : 'rgba(255,59,48,0.45)';
        ctx.strokeStyle = this.ghost.valid ? '#34C759' : '#FF3B30';
        ctx.lineWidth = 2;
        ctx.fillRect(this.ghost.tile.x * TILE, this.ghost.tile.y * TILE, fp.w * TILE, fp.h * TILE);
        ctx.strokeRect(this.ghost.tile.x * TILE, this.ghost.tile.y * TILE, fp.w * TILE, fp.h * TILE);
      }
    }
  }

  private furnitureSprite(defId: string, rot: number): string {
    if (defId === 'bench_long') return rot % 2 ? 'furn_bench_long_r1' : 'furn_bench_long';
    return `furn_${defId}`;
  }

  private drawFurniture(defId: string, tx: number, ty: number, rot: number, alpha = 1, skin?: string): void {
    const def = FURNITURE_BY_ID[defId];
    if (!def) return;
    const ctx = this.ctx;
    const fp = footprint(def, rot);
    const cx = (tx + fp.w / 2) * TILE;
    const base = (ty + fp.h) * TILE;
    ctx.globalAlpha = alpha;
    const key = this.furnitureSprite(defId, rot);
    const ok = this.atlas.draw(ctx, key, this.snap(cx), this.snap(base - (def.kind === 'table' ? 2 : 4)));
    if (!ok) {
      const h = def.kind === 'table' ? 16 : def.kind === 'stool' ? 10 : def.kind === 'appliance' ? 18 : 16;
      drawBoxFallback(ctx, cx, base - 4, fp.w * TILE - 6, fp.h * TILE - 10, h, def.color, def.kind === 'table' ? undefined : def.icon);
    }
    if (def.kind === 'table' && skin) {
      const top = FURNITURE_BY_ID[skin];
      if (top) {
        const h = 18;
        ctx.fillStyle = top.color;
        ctx.globalAlpha = alpha * 0.85;
        rr(ctx, tx * TILE + 5, ty * TILE + 4 - h + 6, fp.w * TILE - 10, fp.h * TILE - 12, 4);
        ctx.fill();
        if (skin === 'top_checkered') {
          ctx.fillStyle = '#FFF8E7';
          for (let i = 0; i < fp.w * 2; i++) for (let j = 0; j < fp.h * 2; j++) if ((i + j) % 2 === 0) ctx.fillRect(tx * TILE + 7 + i * 13, ty * TILE - 6 + j * 12, 6, 6);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  private collectEatery(push: (y: number, draw: () => void) => void, alpha: number): void {
    const sim = this.sim;
    const d = sim.districts.eatery;
    const e = d.eatery;
    if (!e) return;
    const ctx = this.ctx;
    // Furniture.
    for (const f of sim.furniture) {
      const def = FURNITURE_BY_ID[f.defId];
      if (!def || def.kind === 'floor') continue;
      const fp = footprint(def, f.rot);
      const hover = this.removeHover === f.id;
      push((f.tile.y + fp.h) * TILE - (def.kind === 'stool' ? 12 : 2), () => {
        this.drawFurniture(f.defId, f.tile.x, f.tile.y, f.rot, 1, f.skin);
        if (hover) {
          ctx.strokeStyle = '#FF3B30';
          ctx.lineWidth = 3;
          ctx.strokeRect(f.tile.x * TILE, f.tile.y * TILE, fp.w * TILE, fp.h * TILE);
        }
      });
    }
    // Pass counter segments.
    for (let y = e.counterY0; y <= e.counterY1; y++) {
      if (y === 12 || y === 13) continue;
      push((y + 1) * TILE - 1, () => this.drawCounterSegment(e.counterX, y));
    }
    // Plates on the counter.
    sim.counter.slots.forEach((tid, i) => {
      const tile = e.counterSlots[i];
      if (!tile) return;
      push((tile.y + 1) * TILE, () => {
        const x = (tile.x + 0.5) * TILE;
        const y = tile.y * TILE + 2;
        ctx.fillStyle = '#FFF8E7';
        ctx.beginPath();
        ctx.ellipse(x, y, 11, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#C8553D';
        ctx.font = `bold 8px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (tid === null) ctx.fillText(String(i + 1), x, y);
        else {
          const t = sim.ticketById(tid);
          const pulse = 0.5 + 0.5 * Math.sin(this.time * 6);
          ctx.save();
          ctx.shadowColor = '#FFD23D';
          ctx.shadowBlur = 10 + pulse * 10;
          ctx.font = `16px ${EMOJI}`;
          ctx.fillText(t ? (DISH_BY_ID[t.dishId]?.emoji ?? '?') : '?', x, y - 4);
          ctx.restore();
        }
      });
    });
    // Seats: leftover plates.
    for (const s of sim.seats)
      if (s.plate) {
        const dx = [0, -1, 0, 1][s.face] ?? 0;
        const dy = [1, 0, -1, 0][s.face] ?? 0;
        const x = (s.tile.x + 0.5 + dx * 0.8) * TILE;
        const y = (s.tile.y + 0.5 + dy * 0.8) * TILE;
        push(y + 20, () => {
          ctx.globalAlpha = 0.7;
          ctx.font = `12px ${EMOJI}`;
          ctx.textAlign = 'center';
          ctx.fillText('🍽️', x, y - 14);
          ctx.globalAlpha = 1;
        });
      }
    // Customers.
    for (const c of sim.customers) {
      const { x, y } = this.custPos(c, alpha);
      const seated = c.state === 'seated_waiting' || c.state === 'eating';
      push(y * TILE + (seated ? -6 : 0), () => {
        if (c.rarity === 'legendary') {
          const g = ctx.createRadialGradient(x * TILE, y * TILE - 20, 2, x * TILE, y * TILE - 20, 30);
          g.addColorStop(0, 'rgba(255,210,61,0.55)');
          g.addColorStop(1, 'rgba(255,210,61,0)');
          ctx.fillStyle = g;
          ctx.fillRect(x * TILE - 30, y * TILE - 50, 60, 60);
        }
        this.drawChar(x, y, c.variant, c.dir, c.walkPhase, !seated && c.state !== 'ordering' && c.state !== 'queueing' ? true : c.state === 'queueing' && Math.hypot(c.pos.x - c.prev.x, c.pos.y - c.prev.y) > 0.001);
        if (c.state === 'eating') {
          const seat = sim.seatById(c.seatId);
          const dx = seat ? ([0, -1, 0, 1][seat.face] ?? 0) : 0;
          const dy = seat ? ([1, 0, -1, 0][seat.face] ?? 0) : 0;
          ctx.font = `14px ${EMOJI}`;
          ctx.textAlign = 'center';
          const first = c.orderDishIds[0];
          ctx.fillText(first ? (DISH_BY_ID[first]?.emoji ?? '') : '', (x + dx * 0.75) * TILE, (y + dy * 0.75) * TILE - 18);
        }
      });
    }
    // The cat.
    const table = sim.furniture.find((f) => FURNITURE_BY_ID[f.defId]?.kind === 'table');
    const cat = table ? { x: table.tile.x + 1, y: table.tile.y + 1.6 } : { x: 9.5, y: 23.2 };
    push(cat.y * TILE - 30, () => {
      if (!this.atlas.draw(ctx, 'prop_cat', cat.x * TILE, cat.y * TILE)) {
        ctx.fillStyle = '#E39B45';
        ctx.beginPath();
        ctx.ellipse(cat.x * TILE, cat.y * TILE - 5, 8, 5, 0, 0, Math.PI * 2);
        ctx.arc(cat.x * TILE + 7, cat.y * TILE - 10, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#E39B45';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cat.x * TILE - 8, cat.y * TILE - 4);
      ctx.quadraticCurveTo(cat.x * TILE - 14, cat.y * TILE - 10 + Math.sin(this.time * 3) * 4, cat.x * TILE - 12, cat.y * TILE - 16);
      ctx.stroke();
    });
    // Ghost sprite.
    if (this.ghost) {
      const g = this.ghost;
      const def = FURNITURE_BY_ID[g.defId];
      if (def && def.kind !== 'floor') {
        const fp = footprint(def, g.rot);
        push((g.tile.y + fp.h) * TILE + 1, () => this.drawFurniture(g.defId, g.tile.x, g.tile.y, g.rot, 0.6));
      }
    }
  }

  private drawCounterSegment(x: number, y: number): void {
    const ctx = this.ctx;
    const key = `counter_${this.sim.counterSkin.replace('counter_', '')}`;
    if (this.atlas.draw(ctx, key, this.snap((x + 0.5) * TILE), this.snap((y + 1) * TILE))) return;
    const skin = FURNITURE_BY_ID[this.sim.counterSkin];
    const col = skin?.color ?? '#B98B5E';
    ctx.fillStyle = shade(col, 0.7);
    ctx.fillRect(x * TILE + 2, y * TILE + 6 - 12, TILE - 4, TILE);
    ctx.fillStyle = col;
    ctx.fillRect(x * TILE + 1, y * TILE - 8, TILE - 2, TILE - 6);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(x * TILE + 1, y * TILE - 8, TILE - 2, 2);
  }

  private drawCanopy(d: District, lightsOn: number): void {
    const ctx = this.ctx;
    const e = d.eatery;
    if (!e) return;
    const col = TENT_COLORS[this.sim.tentColor] ?? '#2F5FD0';
    // The canopy roofs the whole plot (cook zone included), whatever seating areas are bought:
    // drawing its edges at the seating-area bounds put the lifted band over the cook pads.
    const y0 = e.plot.y0;
    const y1 = e.plot.y1 + 1;
    const x0 = e.plot.x0 * TILE;
    const x1 = (e.plot.x1 + 1) * TILE;
    const lift = 70;
    // Translucent roof wash (cutaway canopy).
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.07;
    ctx.fillRect(x0, e.plot.y0 * TILE, x1 - x0, (e.plot.y1 - e.plot.y0 + 1) * TILE);
    ctx.globalAlpha = 1;
    // North fringe band with ridge shading.
    const band = (y: number) => {
      ctx.fillStyle = col;
      ctx.fillRect(x0 - 6, y * TILE - lift, x1 - x0 + 12, 16);
      ctx.fillStyle = shade(col, 0.75);
      ctx.fillRect(x0 - 6, y * TILE - lift + 10, x1 - x0 + 12, 6);
      ctx.fillStyle = shade(col, 1.15);
      for (let x = x0 - 6; x < x1 + 6; x += 12) {
        ctx.beginPath();
        ctx.arc(x + 6, y * TILE - lift + 16, 6, 0, Math.PI);
        ctx.fill();
      }
      ctx.fillStyle = lightsOn > 0.3 ? '#FFE7A6' : '#B8A57A';
      for (let x = x0 + 10; x < x1; x += 40) {
        ctx.beginPath();
        ctx.arc(x, y * TILE - lift + 26, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    band(y0);
    band(y1);
    // Aisle-side fringe (scalloped) along the rail.
    const ax = x1;
    ctx.fillStyle = col;
    ctx.fillRect(ax - 8, y0 * TILE - lift, 10, (y1 - y0) * TILE);
    ctx.fillStyle = shade(col, 1.15);
    for (let y = y0 * TILE - lift; y < y1 * TILE - lift; y += 12) {
      ctx.beginPath();
      ctx.arc(ax + 2, y + 6, 6, -Math.PI / 2, Math.PI / 2);
      ctx.fill();
    }
    // Ridge line.
    ctx.strokeStyle = shade(col, 1.3);
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo((x0 + x1) / 2, y0 * TILE - lift);
    ctx.lineTo((x0 + x1) / 2, y1 * TILE - lift);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Neon sign over the window.
    ctx.save();
    ctx.shadowColor = PAL.neonPink;
    ctx.shadowBlur = 14 * (0.4 + lightsOn);
    ctx.font = `bold 15px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = lightsOn > 0.2 ? '#FFC1E3' : '#C98BA8';
    ctx.fillText('MERKADO DE COLON', (x0 + x1) / 2, y0 * TILE - lift + 2);
    ctx.restore();
  }

  private custPos(c: Customer, alpha: number): Vec2 {
    let x = c.prev.x + (c.pos.x - c.prev.x) * alpha;
    let y = c.prev.y + (c.pos.y - c.prev.y) * alpha;
    if (c.state === 'seated_waiting' || c.state === 'eating') {
      const seat = this.sim.seatById(c.seatId);
      if (seat) {
        x = seat.tile.x + 0.5;
        y = seat.tile.y + 0.6;
      }
    }
    return { x, y };
  }

  private drawEateryUI(alpha: number): void {
    const sim = this.sim;
    const ctx = this.ctx;
    // Cooking bars over appliances.
    for (const a of sim.appliances) {
      const cooking = a.slots
        .map((id) => (id === null ? undefined : sim.ticketById(id)))
        .filter((t): t is NonNullable<typeof t> => !!t && (t.state === 'cooking' || t.state === 'held_at_appliance'));
      if (!cooking.length) continue;
      const best = cooking.reduce((m, t) => Math.max(m, t.cookProgress), 0);
      const x = (a.tile.x + 0.5) * TILE;
      const y = a.tile.y * TILE - 34;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      rr(ctx, x - 22, y - 9, 44, 16, 5);
      ctx.fill();
      ctx.fillStyle = '#34C759';
      rr(ctx, x - 20, y + 1, 40 * best, 4, 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold 8px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cooking.some((t) => t.state === 'held_at_appliance') ? 'Counter full!' : 'Cooking', x, y - 3);
    }
    // Customers: nameplates, patience rings, bubbles, alerts.
    for (const c of sim.customers) {
      const { x, y } = this.custPos(c, alpha);
      const px = x * TILE;
      const py = y * TILE;
      const rar = RARITY[c.rarity];
      const near = Math.hypot(sim.player.pos.x - x, sim.player.pos.y - y) < 7;
      if (c.state !== 'leaving' || near) {
        this.outlinedText(c.name, px, py - 62, 9, '#FFFFFF');
        this.outlinedText(rar.label, px, py - 52, 8, rar.color);
      }
      const hasPatience = c.state === 'walking_to_seat' || c.state === 'seated_waiting';
      if (hasPatience) {
        const f = patienceFrac(c);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.beginPath();
        ctx.arc(px + 14, py - 30, 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = f > 0.5 ? '#34C759' : f > 0.25 ? '#FFCC00' : '#FF3B30';
        ctx.beginPath();
        ctx.arc(px + 14, py - 30, 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f);
        ctx.stroke();
      }
      if (c.state === 'seated_waiting') {
        // Order bubble: remaining dishes.
        const remaining = c.ticketIds.filter((id) => !c.servedTicketIds.includes(id)).map((id) => DISH_BY_ID[sim.ticketById(id)?.dishId ?? '']?.emoji ?? '');
        const seatNo = sim.seatNumber(c.seatId ?? -1);
        this.pill(`${remaining.join('')} #${seatNo}`, px, py - 80, '#2B2B2B', 'rgba(255,248,231,0.95)', 10);
        if (c.alert) this.outlinedText('!', px - 16, py - 36 + Math.sin(this.time * 8) * 2, 18, '#FFD23D');
      }
      if (c.bubble) this.pill(c.bubble.text, px, py - (c.state === 'seated_waiting' ? 98 : 80), '#2B2B2B', '#FFFFFF', 10);
      if (c.state === 'eating' && c.isSneaky && c.confrontProgress > 0) {
        ctx.fillStyle = '#FF3B30';
        rr(ctx, px - 16, py - 92, 32 * Math.min(1, c.confrontProgress), 4, 2);
        ctx.fill();
      }
    }
    // Remove-mode / ghost reason.
    if (this.ghost && !this.ghost.valid && this.ghost.reason) this.pill(this.ghost.reason, (this.ghost.tile.x + 0.5) * TILE, this.ghost.tile.y * TILE - 20, '#FFFFFF', 'rgba(200,40,30,0.9)', 9);
  }

  private drawPlayerUI(x: number, y: number): void {
    const sim = this.sim;
    const ctx = this.ctx;
    const px = x * TILE;
    const py = y * TILE;
    // Plates above the head with seat tags.
    sim.player.carrying.forEach((id, i) => {
      const t = sim.ticketById(id);
      if (!t) return;
      const ox = sim.player.carrying.length === 2 ? (i === 0 ? -12 : 12) : 0;
      ctx.fillStyle = '#FFF8E7';
      ctx.beginPath();
      ctx.ellipse(px + ox, py - 54, 11, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `15px ${EMOJI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(DISH_BY_ID[t.dishId]?.emoji ?? '?', px + ox, py - 60);
      const c = sim.customerById(t.customerId);
      this.pill(`#${sim.seatNumber(t.seatId)} ${c?.name ?? ''}`, px + ox, py - 76 - i * 0, '#2B2B2B', '#F2B134', 8);
    });
    // Guide arrow toward the first plate's seat.
    const first = sim.player.carrying[0];
    if (first !== undefined && sim.player.district === 'eatery') {
      const t = sim.ticketById(first);
      const seat = t ? sim.seatById(t.seatId) : undefined;
      if (seat) {
        const dx = seat.tile.x + 0.5 - x;
        const dy = seat.tile.y + 0.5 - y;
        const dist = Math.hypot(dx, dy);
        if (dist > 1.2) {
          const ang = Math.atan2(dy, dx);
          const ax = px + Math.cos(ang) * 30;
          const ay = py - 12 + Math.sin(ang) * 30;
          ctx.save();
          ctx.translate(ax, ay);
          ctx.rotate(ang);
          ctx.fillStyle = '#F2B134';
          ctx.strokeStyle = '#2B2B2B';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(10, 0);
          ctx.lineTo(-6, -7);
          ctx.lineTo(-2, 0);
          ctx.lineTo(-6, 7);
          ctx.closePath();
          ctx.stroke();
          ctx.fill();
          ctx.restore();
          const pulse = 0.5 + 0.5 * Math.sin(this.time * 5);
          ctx.strokeStyle = `rgba(242,177,52,${0.5 + pulse * 0.5})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse((seat.tile.x + 0.5) * TILE, (seat.tile.y + 0.8) * TILE, 14, 6, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  }

  // ------------------------------------------------------------ text helpers

  outlinedText(text: string, x: number, y: number, size: number, color: string): void {
    const ctx = this.ctx;
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  pill(text: string, x: number, y: number, fg: string, bg: string, size = 10): void {
    const ctx = this.ctx;
    ctx.font = `700 ${size}px ${FONT}, ${EMOJI}`;
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = bg;
    rr(ctx, x - w / 2, y - size / 2 - 4, w, size + 8, (size + 8) / 2);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 0.5);
  }

  /** Unused-ingredient helper kept for tooltips. */
  static ingredientName(id: string): string {
    return INGREDIENT_BY_ID[id]?.name ?? id;
  }

  districtName(id: DistrictId): string {
    return id;
  }
}
