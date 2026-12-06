// Day-night lighting: an offscreen multiply layer in the night colour (0.55 alpha),
// static lights baked per 512 px chunk, plus up to 80 dynamic lights per frame.
import type { Camera } from '../engine/camera';
import { District, Light, PAL, TILE } from '../world/tiles';

const CHUNK = 512;
const BAKE_SCALE = 0.5; // light textures are baked at half resolution
export const MAX_DYNAMIC = 80;

interface Baked {
  chunks: (HTMLCanvasElement | null)[][];
  cw: number;
  ch: number;
}

export class Lighting {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private baked = new Map<string, Baked>();

  constructor() {
    this.canvas = document.createElement('canvas');
    const c = this.canvas.getContext('2d');
    if (!c) throw new Error('2D canvas unavailable');
    this.ctx = c;
  }

  private bake(d: District): Baked {
    const key = `${d.id}:${d.seedUsed}`;
    const hit = this.baked.get(key);
    if (hit) return hit;
    const pw = d.w * TILE;
    const ph = d.h * TILE;
    const cw = Math.ceil(pw / CHUNK);
    const ch = Math.ceil(ph / CHUNK);
    const chunks: (HTMLCanvasElement | null)[][] = [];
    const statics = d.lights.filter((l) => !l.dynamic);
    for (let cy = 0; cy < ch; cy++) {
      const row: (HTMLCanvasElement | null)[] = [];
      for (let cx = 0; cx < cw; cx++) {
        const x0 = cx * CHUNK;
        const y0 = cy * CHUNK;
        const mine = statics.filter((l) => {
          const r = l.r * TILE;
          const lx = l.x * TILE;
          const ly = l.y * TILE;
          return lx + r > x0 && lx - r < x0 + CHUNK && ly + r > y0 && ly - r < y0 + CHUNK;
        });
        if (mine.length === 0) {
          row.push(null);
          continue;
        }
        const c = document.createElement('canvas');
        c.width = CHUNK * BAKE_SCALE;
        c.height = CHUNK * BAKE_SCALE;
        const g = c.getContext('2d');
        if (!g) {
          row.push(null);
          continue;
        }
        g.globalCompositeOperation = 'lighter';
        g.scale(BAKE_SCALE, BAKE_SCALE);
        g.translate(-x0, -y0);
        for (const l of mine) drawLight(g, l, 1);
        row.push(c);
      }
      chunks.push(row);
    }
    const b = { chunks, cw, ch };
    this.baked.set(key, b);
    return b;
  }

  /**
   * Compose lighting over the already-drawn scene (ctx in screen space).
   * darkness 0..1, lightsOn 0..1 (tents and neon from 17:00), time for flicker.
   */
  apply(ctx: CanvasRenderingContext2D, cam: Camera, d: District, darkness: number, lightsOn: number, time: number, dynamic: Light[], dpr: number, interior: number): void {
    const W = Math.ceil(cam.viewW * dpr);
    const H = Math.ceil(cam.viewH * dpr);
    const dark = Math.max(darkness, interior);
    if (dark <= 0.01) return;
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = PAL.night;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    const z = cam.zoom * dpr;
    const left = cam.left;
    const top = cam.top;
    const b = this.bake(d);
    const on = d.id === 'shop' || d.id === 'home' ? 1 : lightsOn;
    if (on > 0) {
      g.globalAlpha = on;
      for (let cy = 0; cy < b.ch; cy++)
        for (let cx = 0; cx < b.cw; cx++) {
          const c = b.chunks[cy]?.[cx];
          if (!c) continue;
          const sx = (cx * CHUNK - left) * z;
          const sy = (cy * CHUNK - top) * z;
          const size = CHUNK * z;
          if (sx > W || sy > H || sx + size < 0 || sy + size < 0) continue;
          g.drawImage(c, sx, sy, size, size);
        }
      g.globalAlpha = 1;
    }
    // Dynamic lights (flicker, headlights, traffic lights, LED), culled and capped.
    g.setTransform(z, 0, 0, z, -left * z, -top * z);
    let n = 0;
    for (const l of dynamic) {
      if (n >= MAX_DYNAMIC) break;
      if (l.dusk && on <= 0) continue;
      const lx = l.x * TILE;
      const ly = l.y * TILE;
      const r = l.r * TILE;
      if (lx + r < left || ly + r < top || lx - r > left + cam.viewW / cam.zoom || ly - r > top + cam.viewH / cam.zoom) continue;
      const f = l.flicker > 0 ? 1 - l.flicker * (0.5 + 0.5 * Math.sin(time * 13 + lx * 0.37) * Math.sin(time * 7.3 + ly)) : 1;
      drawLight(g, l, f * (l.dusk ? on : 1));
      n++;
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    // Multiply the night layer over the scene.
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.3 * dark;
    ctx.fillStyle = PAL.night;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = Math.min(1, 0.55 + 0.35 * dark) * dark;
    ctx.drawImage(this.canvas, 0, 0);
    // Soft glow pass.
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.18 * dark;
    ctx.drawImage(this.canvas, 0, 0);
    ctx.restore();
  }
}

export function drawLight(g: CanvasRenderingContext2D, l: Light, k: number): void {
  const x = l.x * TILE;
  const y = l.y * TILE;
  const r = l.r * TILE;
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  const a = Math.max(0, Math.min(1, l.intensity * k));
  grad.addColorStop(0, hexA(l.color, a));
  grad.addColorStop(0.35, hexA(l.color, a * 0.5));
  grad.addColorStop(1, hexA(l.color, 0));
  g.fillStyle = grad;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

export function hexA(hex: string, a: number): string {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a.toFixed(3)})`;
}
