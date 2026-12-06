// Sprite atlas baked by Blender (tools/blender/build_sprites.py -> public/sprites),
// plus procedural Canvas fallbacks so the game always renders without it.
import { TILE } from '../world/tiles';

export interface Frame {
  img: CanvasImageSource;
  x: number;
  y: number;
  w: number;
  h: number;
  ax: number;
  ay: number;
}

interface AtlasJson {
  ppm: number;
  sheets: string[];
  frames: Record<string, { s: number; x: number; y: number; w: number; h: number; ax: number; ay: number }>;
}

export interface DrawOpts {
  flip?: boolean;
  scale?: number;
  sy?: number;
  alpha?: number;
}

// Character palette shared with the Blender script (variant = skin * 8 + outfit).
export const SKINS = ['#F1C9A5', '#C68E62', '#8D5A3B'];
export const OUTFITS: { shirt: string; pants: string; hair: string; style: number }[] = [
  { shirt: '#D93A2B', pants: '#2B3A55', hair: '#1B1B1B', style: 0 },
  { shirt: '#2F5FD0', pants: '#3A3A3A', hair: '#2A1A10', style: 1 },
  { shirt: '#F2B134', pants: '#4A3B2A', hair: '#1B1B1B', style: 2 },
  { shirt: '#3E9B4F', pants: '#2B2B2B', hair: '#3B2416', style: 0 },
  { shirt: '#FFF8E7', pants: '#1F4E79', hair: '#1B1B1B', style: 1 },
  { shirt: '#FF3D9A', pants: '#2B2B2B', hair: '#5A3A22', style: 2 },
  { shirt: '#7A4FD0', pants: '#5B5B5B', hair: '#1B1B1B', style: 0 },
  { shirt: '#F08A24', pants: '#1F3B2B', hair: '#2A1A10', style: 1 },
];

export class SpriteAtlas {
  ready = false;
  ppm = 64;
  frames = new Map<string, Frame>();

  async load(base: string): Promise<boolean> {
    try {
      const res = await fetch(`${base}sprites/atlas.json`, { cache: 'no-cache' });
      if (!res.ok) return false;
      const json = (await res.json()) as AtlasJson;
      const imgs = await Promise.all(
        json.sheets.map(
          (s) =>
            new Promise<HTMLImageElement>((resolve, reject) => {
              const img = new Image();
              img.onload = () => resolve(img);
              img.onerror = () => reject(new Error(`sheet ${s}`));
              img.src = `${base}sprites/${s}`;
            }),
        ),
      );
      this.ppm = json.ppm;
      for (const [key, f] of Object.entries(json.frames)) {
        const img = imgs[f.s];
        if (img) this.frames.set(key, { img, x: f.x, y: f.y, w: f.w, h: f.h, ax: f.ax, ay: f.ay });
      }
      this.ready = true;
      return true;
    } catch (e) {
      console.info('Sprite atlas not found; using procedural fallback art.', e);
      return false;
    }
  }

  has(key: string): boolean {
    return this.frames.has(key);
  }

  /** Draw a frame with its ground anchor at world px (x, y). */
  draw(ctx: CanvasRenderingContext2D, key: string, x: number, y: number, o: DrawOpts = {}): boolean {
    const f = this.frames.get(key);
    if (!f) return false;
    const s = (TILE / this.ppm) * (o.scale ?? 1);
    const sy = s * (o.sy ?? 1);
    const prevA = ctx.globalAlpha;
    if (o.alpha !== undefined) ctx.globalAlpha = prevA * o.alpha;
    if (o.flip) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(-1, 1);
      ctx.drawImage(f.img, f.x, f.y, f.w, f.h, -f.ax * s, -f.ay * sy, f.w * s, f.h * sy);
      ctx.restore();
    } else ctx.drawImage(f.img, f.x, f.y, f.w, f.h, x - f.ax * s, y - f.ay * sy, f.w * s, f.h * sy);
    ctx.globalAlpha = prevA;
    return true;
  }
}

// ------------------------------------------------------------ fallback helpers

export function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

export function shade(hex: string, k: number): string {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * k)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * k)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * k)));
  return `rgb(${r},${g},${b})`;
}

export function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, a = 0.3): void {
  ctx.fillStyle = `rgba(0,0,0,${a})`;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** Procedural character: anchor at feet. dir 0 S, 1 W, 2 N, 3 E. */
export function drawCharacterFallback(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  variant: number,
  dir: number,
  phase: number,
  moving: boolean,
  apron?: string,
): void {
  const skin = SKINS[Math.floor(variant / 8) % SKINS.length] ?? '#C68E62';
  const o = OUTFITS[variant % OUTFITS.length] ?? (OUTFITS[0] as (typeof OUTFITS)[number]);
  const swing = moving ? Math.sin(phase) * 3 : 0;
  const bob = moving ? Math.abs(Math.sin(phase)) * 1.5 : 0;
  shadow(ctx, x, y, 8, 3.5);
  ctx.fillStyle = o.pants;
  rr(ctx, x - 6, y - 12 - bob + Math.max(0, swing) * 0.3, 5, 12, 2);
  ctx.fill();
  rr(ctx, x + 1, y - 12 - bob + Math.max(0, -swing) * 0.3, 5, 12, 2);
  ctx.fill();
  ctx.fillStyle = o.shirt;
  rr(ctx, x - 8, y - 27 - bob, 16, 16, 5);
  ctx.fill();
  if (apron) {
    ctx.fillStyle = apron;
    rr(ctx, x - 6, y - 23 - bob, 12, 13, 3);
    ctx.fill();
  }
  ctx.fillStyle = skin;
  if (dir !== 2) {
    rr(ctx, x - 11, y - 25 - bob + swing * 0.5, 4, 10, 2);
    ctx.fill();
    rr(ctx, x + 7, y - 25 - bob - swing * 0.5, 4, 10, 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(x, y - 34 - bob, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = o.hair;
  ctx.beginPath();
  if (dir === 2) ctx.arc(x, y - 34 - bob, 8.5, 0, Math.PI * 2);
  else ctx.arc(x, y - 36 - bob, 8.5, Math.PI, Math.PI * 2);
  ctx.fill();
  if (o.style === 2 && dir !== 0) {
    rr(ctx, x - 8, y - 36 - bob, 16, 10, 4);
    ctx.fill();
  }
  if (dir !== 2) {
    ctx.fillStyle = '#1B1B1B';
    const ex = dir === 1 ? -3 : dir === 3 ? 3 : 0;
    ctx.fillRect(x - 3 + ex, y - 34 - bob, 2, 2.5);
    if (dir === 0) ctx.fillRect(x + 2, y - 34 - bob, 2, 2.5);
  }
}

export function drawTentFallback(ctx: CanvasRenderingContext2D, px: number, py: number, w: number, h: number, color: string, fringe: 'E' | 'W', lit: boolean): void {
  const lift = 22;
  const x = px;
  const y = py - lift;
  // poles
  ctx.fillStyle = '#9AA0A6';
  ctx.fillRect(x + 2, y + h - 4, 2, lift + 2);
  ctx.fillRect(x + w - 4, y + h - 4, 2, lift + 2);
  ctx.fillStyle = color;
  rr(ctx, x - 2, y, w + 4, h, 6);
  ctx.fill();
  ctx.fillStyle = shade(color, 0.78);
  if (fringe === 'E') ctx.fillRect(x - 2, y, (w + 4) / 2, h);
  else ctx.fillRect(x + w / 2, y, (w + 4) / 2, h);
  ctx.strokeStyle = shade(color, 1.25);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y + 3);
  ctx.lineTo(x + w / 2, y + h - 3);
  ctx.stroke();
  // scalloped fringe
  const fx = fringe === 'E' ? x + w + 2 : x - 2;
  ctx.fillStyle = shade(color, 1.1);
  for (let yy = y + 2; yy < y + h - 4; yy += 8) {
    ctx.beginPath();
    ctx.arc(fx, yy + 4, 4, fringe === 'E' ? -Math.PI / 2 : Math.PI / 2, fringe === 'E' ? Math.PI / 2 : (Math.PI * 3) / 2);
    ctx.fill();
  }
  if (lit) {
    ctx.fillStyle = '#FFE7A6';
    for (let yy = y + 6; yy < y + h; yy += 16) {
      ctx.beginPath();
      ctx.arc(fx + (fringe === 'E' ? 3 : -3), yy, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

const GOODS_COLORS: Record<string, string[]> = {
  Meat: ['#C0392B', '#E57373', '#8E2B20'],
  Seafood: ['#90A4AE', '#4FC3F7', '#B0BEC5'],
  Vegetables: ['#43A047', '#7CB342', '#FBC02D'],
  'Rice and Grains': ['#F5F5DC', '#D7CCC8', '#FFF3E0'],
  Condiments: ['#6D4C41', '#FF7043', '#FFCA28'],
  'Dairy and Eggs': ['#FFF8E1', '#FFFDE7', '#FFE0B2'],
  Fruits: ['#FFB300', '#7CB342', '#E53935'],
  'Street Snacks': ['#FF8A65', '#FFD54F', '#A1887F'],
  'Pungko-pungko Supplies': ['#FFB74D', '#F57C00', '#FFE0B2'],
  Barbecue: ['#8D3B2B', '#BF360C', '#6D4C41'],
  Lechon: ['#C17A3A', '#8D4F1F', '#E0A060'],
  clothes: ['#E91E63', '#3F51B5', '#FFC107'],
  shoes: ['#212121', '#795548', '#F5F5F5'],
  bags: ['#8E24AA', '#6D4C41', '#26A69A'],
  toys: ['#F44336', '#2196F3', '#FFEB3B'],
  phones: ['#263238', '#00BCD4', '#FF4081'],
};

export function drawStallFallback(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, category: string, flip: boolean, seed: number): void {
  const h = len * TILE - 6;
  const w = 26;
  const top = y - h / 2;
  const left = x - w / 2;
  ctx.fillStyle = '#6B4A2B';
  rr(ctx, left, top + 6, w, h, 3);
  ctx.fill();
  ctx.fillStyle = '#8A6238';
  rr(ctx, left, top, w, h, 3);
  ctx.fill();
  const cols = GOODS_COLORS[category] ?? ['#ccc', '#999', '#eee'];
  let s = seed;
  for (let gy = top + 4; gy < top + h - 4; gy += 7)
    for (let gx = left + 4; gx < left + w - 4; gx += 7) {
      s = (s * 16807) % 2147483647;
      ctx.fillStyle = cols[s % cols.length] as string;
      ctx.beginPath();
      ctx.arc(gx + 2, gy + 2, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  // price board
  const bx = flip ? left - 6 : left + w - 4;
  ctx.fillStyle = '#FFF8E7';
  ctx.fillRect(bx, top - 10, 10, 8);
  ctx.fillStyle = '#C8553D';
  ctx.fillRect(bx + 2, top - 8, 6, 1.5);
}

const VEH_COLORS = ['#D93A2B', '#2F5FD0', '#F2B134', '#3E9B4F'];

/** Vehicle side-on top-down: anchor at centre of footprint. */
export function drawVehicleFallback(ctx: CanvasRenderingContext2D, kind: string, x: number, y: number, len: number, dir: number, variant: number, riders: number): void {
  const L = len * TILE;
  const W = kind === 'motorbike' ? 10 : kind === 'tricycle' ? 26 : 40;
  const H = kind === 'motorbike' ? 14 : kind === 'jeepney' ? 30 : kind === 'van' ? 30 : kind === 'tricycle' ? 22 : 20;
  shadow(ctx, x, y + 4, L / 2, W / 3, 0.35);
  const base = kind === 'van' ? '#F5F5F5' : kind === 'sedan' ? ['#B0BEC5', '#263238', '#C62828'][variant % 3]! : VEH_COLORS[variant % 4]!;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir, 1);
  // body: top (roof) + south face
  ctx.fillStyle = shade(base, 0.7);
  rr(ctx, -L / 2, -H, L, H, 5);
  ctx.fill();
  ctx.fillStyle = base;
  rr(ctx, -L / 2, -H - W / 2, L, W / 2 + 4, 5);
  ctx.fill();
  if (kind === 'jeepney') {
    ctx.fillStyle = '#E0E0E0';
    ctx.fillRect(-L / 2, -H + 6, L, 3);
    ctx.fillStyle = '#FFCC00';
    ctx.fillRect(-L / 2, -H + 12, L, 2);
    ctx.fillStyle = '#1B2A3A';
    for (let i = 0; i < 6; i++) ctx.fillRect(-L / 2 + 10 + i * (L - 30) / 6, -H + 3, (L - 40) / 6, 8);
    ctx.fillStyle = '#C0C6CC';
    rr(ctx, L / 2 - 14, -H - W / 2 - 4, 12, 6, 2);
    ctx.fill();
  } else if (kind !== 'motorbike') {
    ctx.fillStyle = '#1B2A3A';
    rr(ctx, -L / 2 + 8, -H + 3, L - 22, 9, 3);
    ctx.fill();
  }
  if (kind === 'motorbike' || kind === 'tricycle') {
    for (let r = 0; r < riders; r++) {
      ctx.fillStyle = r === 0 ? '#333' : '#7A4FD0';
      ctx.beginPath();
      ctx.arc(-2 - r * 8, -H - 10, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#111';
  ctx.beginPath();
  ctx.arc(-L / 2 + 8, 0, 4, 0, Math.PI * 2);
  ctx.arc(L / 2 - 8, 0, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Generic prop / furniture fallback: a shaded box with an icon. */
export function drawBoxFallback(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, d: number, h: number, color: string, icon?: string): void {
  shadow(ctx, x, y - 2, w / 2 + 2, 4, 0.25);
  ctx.fillStyle = shade(color, 0.7);
  rr(ctx, x - w / 2, y - h, w, h, 3);
  ctx.fill();
  ctx.fillStyle = color;
  rr(ctx, x - w / 2, y - h - d, w, d, 3);
  ctx.fill();
  if (icon) {
    ctx.font = `${Math.min(w, 18)}px "Segoe UI Emoji","Apple Color Emoji",sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, x, y - h - d / 2);
  }
}
