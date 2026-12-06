// Canvas-made textures for the 3D view: text signs, emoji sprites, glows, hatching.
import * as THREE from 'three';

export const FONT = '"Baloo 2", "Nunito", system-ui, sans-serif';
export const EMOJI = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

let glowTex: THREE.Texture | null = null;
/** Soft white radial blob for additive halos. */
export function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  glowTex = canvasTex(64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  });
  return glowTex;
}

const spriteMats = new Map<string, THREE.SpriteMaterial>();
/** Cached sprite material showing an emoji or a short label. */
export function labelMaterial(text: string, opts: { color?: string; bg?: string; emoji?: boolean } = {}): THREE.SpriteMaterial {
  const key = `${text}|${opts.color ?? ''}|${opts.bg ?? ''}`;
  let m = spriteMats.get(key);
  if (m) return m;
  const tex = canvasTex(128, 128, (g) => {
    if (opts.bg) {
      g.fillStyle = opts.bg;
      g.beginPath();
      g.arc(64, 64, 44, 0, Math.PI * 2);
      g.fill();
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = opts.emoji === false ? `800 64px ${FONT}` : `84px ${EMOJI}`;
    if (opts.emoji === false) {
      g.lineWidth = 8;
      g.strokeStyle = 'rgba(0,0,0,0.8)';
      g.strokeText(text, 64, 70);
    }
    g.fillStyle = opts.color ?? '#FFFFFF';
    g.fillText(text, 64, 70);
  });
  m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  spriteMats.set(key, m);
  return m;
}

/** A flat sign: text drawn on a plane of the given world height. Faces +Z. */
export function textPlane(
  text: string,
  opts: { height: number; color: string; glow?: string; bg?: string; px?: number; vertical?: boolean },
): THREE.Mesh {
  const px = opts.px ?? 64;
  const font = `800 ${px}px ${FONT}`;
  const probe = document.createElement('canvas').getContext('2d');
  let tw = text.length * px * 0.6;
  if (probe) {
    probe.font = font;
    tw = probe.measureText(text).width;
  }
  const pad = px * 0.5;
  const W = Math.ceil(tw + pad * 2);
  const H = Math.ceil(px * 1.5);
  const tex = canvasTex(opts.vertical ? H : W, opts.vertical ? W : H, (g) => {
    if (opts.vertical) {
      g.translate(H / 2, W / 2);
      g.rotate(Math.PI / 2);
      g.translate(-W / 2, -H / 2);
    }
    if (opts.bg) {
      g.fillStyle = opts.bg;
      g.beginPath();
      g.roundRect(0, 0, W, H, H * 0.25);
      g.fill();
    }
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (opts.glow) {
      g.shadowColor = opts.glow;
      g.shadowBlur = px * 0.35;
    } else {
      g.lineWidth = px * 0.12;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.strokeText(text, W / 2, H / 2 + px * 0.05);
    }
    g.fillStyle = opts.color;
    g.fillText(text, W / 2, H / 2 + px * 0.05);
  });
  const aspect = W / H;
  const geo = opts.vertical ? new THREE.PlaneGeometry(opts.height, opts.height * aspect) : new THREE.PlaneGeometry(opts.height * aspect, opts.height);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  return new THREE.Mesh(geo, mat);
}

/** Diagonal caution hatching for locked seating areas. */
export function hatchTexture(): THREE.CanvasTexture {
  const t = canvasTex(64, 64, (g) => {
    g.fillStyle = 'rgba(10,10,20,0.55)';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(242,177,52,0.75)';
    g.lineWidth = 9;
    for (let i = -64; i < 128; i += 32) {
      g.beginPath();
      g.moveTo(i, 64);
      g.lineTo(i + 64, 0);
      g.stroke();
    }
  });
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

const outlineTexs = new Map<string, THREE.CanvasTexture>();
/** Square tile outline (cook pads, footprints). */
export function outlineTexture(stroke: string, fill: string, dashed = false): THREE.CanvasTexture {
  const key = `${stroke}|${fill}|${dashed}`;
  let t = outlineTexs.get(key);
  if (t) return t;
  t = canvasTex(64, 64, (g) => {
    g.fillStyle = fill;
    g.fillRect(4, 4, 56, 56);
    g.strokeStyle = stroke;
    g.lineWidth = 5;
    if (dashed) g.setLineDash([8, 8]);
    g.strokeRect(4, 4, 56, 56);
  });
  outlineTexs.set(key, t);
  return t;
}

export interface SignStyle {
  bg: string;
  fg: string;
  /** Glow colour behind the letters. */
  glow?: string;
  border?: string;
}

/** Neon flicker level 0..1 at time t for a sign with flicker seed s: 0 = steady (always
 * 1), 0..0.9 = an occasional stutter, >= 0.9 = the broken one that buzzes and drops out.
 * The sign shader runs the same curve (see SIGN_FLICKER_GLSL). */
export function neonLevel(t: number, s: number): number {
  if (s <= 0) return 1;
  const h = (x: number) => {
    const v = Math.sin(x * 12.9898) * 43758.5453;
    return v - Math.floor(v);
  };
  const step = Math.floor(t * 12) + s * 1000;
  if (s >= 0.9) {
    const cyc = (t * 0.17 + s) % 1;
    if (cyc < 0.3) return h(step) > 0.55 ? 0.9 : 0.12;
    return h(step) < 0.06 ? 0.3 : 1;
  }
  const burst = (t * 0.11 + s * 7) % 1 < 0.12;
  return burst && h(step) < 0.5 ? 0.35 : 1;
}

const SIGN_FLICKER_GLSL = /* glsl */ `
float signHash(float x) { return fract(sin(x * 12.9898) * 43758.5453); }
float neonLevel(float t, float s) {
  if (s <= 0.0) return 1.0;
  float st = floor(t * 12.0) + s * 1000.0;
  if (s >= 0.9) {
    float cyc = mod(t * 0.17 + s, 1.0);
    if (cyc < 0.3) return signHash(st) > 0.55 ? 0.9 : 0.12;
    return signHash(st) < 0.06 ? 0.3 : 1.0;
  }
  bool burst = mod(t * 0.11 + s * 7.0, 1.0) < 0.12;
  return burst && signHash(st) < 0.5 ? 0.35 : 1.0;
}`;

/** Shared clock for every sign atlas (seconds). */
export const signUniforms = { uSignTime: { value: 0 } };

/** Every sign face of a district (stall boards, shop signs) packed into one canvas and
 * one mesh: a single draw call however many signs line the street. */
export class SignAtlas {
  private cells = new Map<string, { text: string; style: SignStyle; w: number; x: number; y: number }>();
  private quads: { key: string; m: THREE.Matrix4; w: number; h: number; flicker: number }[] = [];
  static readonly CELL_H = 96;

  /** A w x h (m) sign face centred at `m`'s origin, facing its +Z. Returns its index.
   * flicker: 0 steady, 0..0.9 stutters now and then, >= 0.9 broken (see neonLevel). */
  add(text: string, style: SignStyle, w: number, h: number, m: THREE.Matrix4, flicker = 0): number {
    const aspect = w / h;
    const cw = Math.min(1024, Math.max(96, Math.round(SignAtlas.CELL_H * aspect)));
    const key = `${text}|${style.bg}|${style.fg}|${style.glow ?? ''}|${cw}`;
    if (!this.cells.has(key)) this.cells.set(key, { text, style, w: cw, x: 0, y: 0 });
    this.quads.push({ key, m: m.clone(), w, h, flicker });
    return this.quads.length - 1;
  }

  setFlicker(i: number, flicker: number): void {
    const q = this.quads[i];
    if (q) q.flicker = flicker;
  }

  build(): { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; texture: THREE.CanvasTexture } | null {
    if (!this.quads.length) return null;
    const W = 2048;
    const CH = SignAtlas.CELL_H;
    let x = 0;
    let y = 0;
    for (const c of this.cells.values()) {
      if (x + c.w > W) {
        x = 0;
        y += CH;
      }
      c.x = x;
      c.y = y;
      x += c.w;
    }
    const H = Math.min(4096, THREE.MathUtils.ceilPowerOfTwo(y + CH));
    const tex = canvasTex(W, H, (g) => {
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const c of this.cells.values()) {
        g.save();
        g.beginPath();
        g.rect(c.x, c.y, c.w, CH);
        g.clip();
        g.fillStyle = c.style.bg;
        g.fillRect(c.x, c.y, c.w, CH);
        if (c.style.border) {
          g.strokeStyle = c.style.border;
          g.lineWidth = 6;
          g.strokeRect(c.x + 5, c.y + 5, c.w - 10, CH - 10);
        }
        let px = Math.round(CH * 0.56);
        g.font = `800 ${px}px ${FONT}`;
        const tw = g.measureText(c.text).width;
        if (tw > c.w * 0.88) {
          px = Math.max(16, Math.floor((px * c.w * 0.88) / tw));
          g.font = `800 ${px}px ${FONT}`;
        }
        if (c.style.glow) {
          g.shadowColor = c.style.glow;
          g.shadowBlur = px * 0.4;
        }
        g.fillStyle = c.style.fg;
        g.fillText(c.text, c.x + c.w / 2, c.y + CH / 2 + px * 0.06);
        g.restore();
      }
    });
    tex.anisotropy = 8;
    const pos: number[] = [];
    const uv: number[] = [];
    const flick: number[] = [];
    const idx: number[] = [];
    const v = new THREE.Vector3();
    for (const q of this.quads) {
      const c = this.cells.get(q.key);
      if (!c) continue;
      const u0 = (c.x + 1) / W;
      const u1 = (c.x + c.w - 1) / W;
      const v1 = 1 - (c.y + 1) / H;
      const v0 = 1 - (c.y + CH - 1) / H;
      const base = pos.length / 3;
      const corners: [number, number, number, number][] = [
        [-q.w / 2, -q.h / 2, u0, v0],
        [q.w / 2, -q.h / 2, u1, v0],
        [q.w / 2, q.h / 2, u1, v1],
        [-q.w / 2, q.h / 2, u0, v1],
      ];
      for (const [cx, cy, cu, cv] of corners) {
        v.set(cx, cy, 0).applyMatrix4(q.m);
        pos.push(v.x, v.y, v.z);
        uv.push(cu, cv);
        flick.push(q.flicker);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('aFlick', new THREE.Float32BufferAttribute(flick, 1));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const material = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    // Flickering neon: dim the faces whose seed says so, on the shared sign clock.
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uSignTime = signUniforms.uSignTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aFlick;\nvarying float vFlick;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlick = aFlick;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uSignTime;\nvarying float vFlick;\n${SIGN_FLICKER_GLSL}`)
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= neonLevel(uSignTime, vFlick);');
    };
    material.customProgramCacheKey = () => 'sign-flicker';
    return { mesh: new THREE.Mesh(geo, material), material, texture: tex };
  }
}
