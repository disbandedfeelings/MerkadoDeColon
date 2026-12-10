// Street surface detail for the 3D ground, generated in code (no image files): a small
// texture array with one tileable 2 m x 2 m layer per surface (asphalt, concrete pavers,
// concrete, wood planks, ceramic tile) at 128 texels per metre. Each texel holds
//   R  albedo modulation (0.5 = unchanged)
//   G  roughness
//   BA normal slope in x / z (0.5 = flat)
// The ground shader picks the layer per tile from a tile index map and layers it over the
// painted ground (which keeps the colours and road markings at low resolution).
import * as THREE from 'three';
import { Tile } from '../../world/tiles';

/** Texels per layer side; each layer covers 2 m, so 128 texels per metre. */
export const DETAIL_SIZE = 256;
/** World metres one layer repeats over. */
export const DETAIL_METRES = 2;

export const LAYER = { asphalt: 0, pavers: 1, concrete: 2, wood: 3, ceramic: 4 } as const;
const LAYERS = 5;
/** Layers that are outdoors and collect puddles in the rain. */
export const WET_LAYERS = 2;

export function layerForTile(t: number): number {
  switch (t) {
    case Tile.ASPHALT:
    case Tile.ASPHALT_YELLOW:
    case Tile.CROSSWALK:
      return LAYER.asphalt;
    case Tile.SIDEWALK:
      return LAYER.pavers;
    case Tile.FLOOR_WOOD:
      return LAYER.wood;
    case Tile.FLOOR_TILE:
      return LAYER.ceramic;
    default:
      return LAYER.concrete; // curbs, tent floors, walls, doors
  }
}

// ---------------------------------------------------------------- tileable noise

function hash(x: number, y: number, s: number): number {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise with lattice period `p` cells across the layer, so it tiles. */
function vnoise(u: number, v: number, p: number, s: number): number {
  const x = (u / DETAIL_SIZE) * p;
  const y = (v / DETAIL_SIZE) * p;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const w = (n: number) => ((n % p) + p) % p;
  const a = hash(w(xi), w(yi), s);
  const b = hash(w(xi + 1), w(yi), s);
  const c = hash(w(xi), w(yi + 1), s);
  const d = hash(w(xi + 1), w(yi + 1), s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(u: number, v: number, p: number, oct: number, s: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(u, v, p << i, s + i * 17);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

interface Texel {
  h: number; // height 0..1
  a: number; // albedo modulation (1 = unchanged)
  r: number; // roughness
}

type LayerFn = (u: number, v: number, out: Texel) => void;

const N = DETAIL_SIZE;

/** Worn asphalt: fine grain, bright aggregate stones, a few thin cracks. */
const asphalt: LayerFn = (u, v, o) => {
  const g = fbm(u, v, 32, 4, 1);
  const stone = hash(u, v, 9) > 0.93 ? 1 : 0;
  const ridge = 1 - Math.abs(fbm(u, v, 4, 4, 5) * 2 - 1);
  const crack = smooth(0.955, 0.985, ridge);
  const patch = fbm(u, v, 3, 3, 7);
  o.h = 0.45 + 0.35 * g + 0.25 * stone - 0.6 * crack;
  o.a = 0.82 + 0.3 * g + 0.18 * stone - 0.35 * crack + 0.2 * (patch - 0.5);
  o.r = 0.82 + 0.12 * g - 0.12 * stone + 0.1 * crack;
};

/** Concrete pavers in running bond, 0.5 m x 0.25 m, with sunken grout joints. */
const pavers: LayerFn = (u, v, o) => {
  const bw = N / 4; // 0.5 m
  const bh = N / 8; // 0.25 m
  const row = Math.floor(v / bh);
  const lu = (u + (row % 2) * (bw / 2)) % bw;
  const lv = v % bh;
  const brick = Math.floor((u + (row % 2) * (bw / 2)) / bw) + row * 7;
  const edge = Math.min(lu, bw - lu, lv, bh - lv);
  const top = smooth(0.5, 3.5, edge);
  const tone = hash(brick, row, 3);
  const g = fbm(u, v, 64, 3, 11);
  o.h = top * (0.75 + 0.15 * g) + 0.1 * tone * top;
  o.a = (0.62 + 0.38 * top) * (0.86 + 0.28 * tone) * (0.9 + 0.2 * g);
  o.r = 0.9 - 0.12 * top * (0.5 + tone * 0.5);
};

/** Poured concrete: soft mottling, pits and darker stains. */
const concrete: LayerFn = (u, v, o) => {
  const g = fbm(u, v, 16, 4, 21);
  const pit = hash(u, v, 23) > 0.985 ? 1 : 0;
  const stain = smooth(0.55, 0.75, fbm(u, v, 2, 3, 27));
  o.h = 0.55 + 0.2 * g - 0.5 * pit;
  o.a = 0.9 + 0.2 * g - 0.25 * pit - 0.22 * stain;
  o.r = 0.78 + 0.12 * g - 0.15 * stain;
};

/** Varnished planks along x, 0.25 m wide, staggered end joints, grain. */
const wood: LayerFn = (u, v, o) => {
  const pw = N / 8; // 0.25 m
  const plank = Math.floor(v / pw);
  const lv = v % pw;
  const joint = (u + Math.floor(hash(plank, 0, 41) * N)) % (N / 2); // a joint every 1 m
  const gap = Math.min(smooth(0, 1.6, lv), smooth(0, 1.6, pw - lv), smooth(0, 1.2, joint), smooth(0, 1.2, N / 2 - joint));
  const warp = fbm(u, v, 8, 3, 43) * 30;
  const grain = 0.5 + 0.5 * Math.sin((lv + warp + hash(plank, 1, 47) * 40) * 0.9);
  const tone = hash(plank, Math.floor((u + Math.floor(hash(plank, 0, 41) * N)) / (N / 2)), 49);
  o.h = 0.6 * gap + 0.08 * grain;
  o.a = (0.45 + 0.55 * gap) * (0.84 + 0.16 * grain) * (0.85 + 0.3 * tone);
  o.r = 0.55 + 0.1 * grain + 0.3 * (1 - gap);
};

/** Glazed 1 m floor tiles with grout lines on the tile grid. */
const ceramic: LayerFn = (u, v, o) => {
  const t = N / 2; // 1 m
  const edge = Math.min(u % t, t - (u % t), v % t, t - (v % t));
  const top = smooth(1, 3, edge);
  const g = fbm(u, v, 32, 2, 61);
  o.h = 0.3 + 0.6 * top;
  o.a = (0.55 + 0.45 * top) * (0.97 + 0.06 * g);
  o.r = 0.9 - 0.72 * top;
};

const BUILDERS: { fn: LayerFn; bump: number }[] = [
  { fn: asphalt, bump: 1.4 },
  { fn: pavers, bump: 2.2 },
  { fn: concrete, bump: 1.0 },
  { fn: wood, bump: 1.6 },
  { fn: ceramic, bump: 1.2 },
];

/** Build every layer's RGBA bytes (exported for tests). */
export function detailData(): Uint8Array {
  const out = new Uint8Array(N * N * 4 * LAYERS);
  const h = new Float32Array(N * N);
  const t: Texel = { h: 0, a: 1, r: 1 };
  BUILDERS.forEach(({ fn, bump }, layer) => {
    const base = layer * N * N * 4;
    for (let v = 0; v < N; v++)
      for (let u = 0; u < N; u++) {
        fn(u, v, t);
        h[v * N + u] = clamp01(t.h);
        const i = base + (v * N + u) * 4;
        out[i] = Math.round(clamp01(t.a * 0.5) * 255);
        out[i + 1] = Math.round(clamp01(t.r) * 255);
      }
    // Normal slopes from the height field (wrapping, so the layer still tiles).
    for (let v = 0; v < N; v++)
      for (let u = 0; u < N; u++) {
        const at = (x: number, y: number) => h[((y + N) % N) * N + ((x + N) % N)] as number;
        const sx = (at(u - 1, v) - at(u + 1, v)) * bump;
        const sz = (at(u, v - 1) - at(u, v + 1)) * bump;
        const i = base + (v * N + u) * 4;
        out[i + 2] = Math.round(clamp01(0.5 + sx * 0.5) * 255);
        out[i + 3] = Math.round(clamp01(0.5 + sz * 0.5) * 255);
      }
  });
  return out;
}

let cached: THREE.DataArrayTexture | null = null;

/** The shared detail texture array (built once, about 1.3 MB). */
export function detailTexture(): THREE.DataArrayTexture {
  if (cached) return cached;
  const tex = new THREE.DataArrayTexture(detailData(), N, N, LAYERS);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  cached = tex;
  return tex;
}

/** One texel per tile: the detail layer index for that tile. */
export function tileLayerMap(ground: ArrayLike<number>, w: number, h: number): THREE.DataTexture {
  const data = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) data[i] = layerForTile(ground[i] ?? 0);
  const tex = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------- ground shader

/** Per-frame inputs of the street shader. */
export interface GroundFx {
  /** 0 dry .. 1 soaked: darkens, turns glossy and fills puddles. */
  uWet: THREE.IUniform<number>;
  /** 0..1 rain falling now: ripples in the puddles. */
  uRain: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
}

const GROUND_GLSL = /* glsl */ `
uniform sampler2DArray uDetail;
uniform sampler2D uTileIdx;
uniform vec2 uMapSize;
uniform float uWet;
uniform float uRain;
uniform float uTime;
varying vec2 vGXZ;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// Expanding rings where drops land in the puddles: slope (x, z) of the water surface.
vec2 gRipples(vec2 p, float t) {
  vec2 s = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * 2.2 + float(k) * 7.31;
    vec2 cell = floor(q);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 c = cell + vec2(float(i), float(j));
      float h = gHash(c);
      float age = fract(t * (0.7 + 0.5 * h) + h * 13.0);
      vec2 ctr = c + vec2(gHash(c + 3.1), gHash(c + 5.7));
      vec2 dv = q - ctr;
      float d = length(dv);
      float ring = d - age * 0.55;
      float w = sin(ring * 55.0) * exp(-abs(ring) * 18.0) * (1.0 - age) * step(d, 0.6);
      s += dv / max(d, 1e-3) * w;
    }
  }
  return s * 0.35;
}
`;

/** Patch the ground MeshStandardMaterial: surface detail per tile, wet gloss, puddles that
 * mirror the street (the ground goes see-through there, over the mirrored lights) and rain
 * ripples. Returns the per-frame uniforms. */
export function patchGround(mat: THREE.MeshStandardMaterial, tileMap: THREE.Texture, w: number, h: number): GroundFx {
  const fx: GroundFx = { uWet: { value: 0 }, uRain: { value: 0 }, uTime: { value: 0 } };
  const extra = { uDetail: { value: detailTexture() }, uTileIdx: { value: tileMap }, uMapSize: { value: new THREE.Vector2(w, h) } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, fx, extra);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${GROUND_GLSL}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        ivec2 gTile = ivec2(clamp(floor(vGXZ), vec2(0.0), uMapSize - 1.0));
        float gLayer = floor(texelFetch(uTileIdx, gTile, 0).r * 255.0 + 0.5);
        vec4 gD = texture(uDetail, vec3(vGXZ / ${DETAIL_METRES.toFixed(1)}, gLayer));
        float gOut = step(gLayer, ${WET_LAYERS.toFixed(1)} + 0.5);
        // Puddles: low-frequency patches that spread as the street soaks, kept off
        // the raised paver tops a little.
        float gN = gNoise(vGXZ * 0.45) * 0.65 + gNoise(vGXZ * 1.7 + 4.3) * 0.35;
        float gP = smoothstep(0.7 - 0.16 * uWet, 0.75 - 0.16 * uWet, gN - (gD.r - 0.5) * 0.08) * gOut * smoothstep(0.15, 0.6, uWet);
        diffuseColor.rgb *= gD.r * 2.0;
        diffuseColor.rgb *= 1.0 - 0.3 * gP;
        diffuseColor.a *= 1.0 - 0.62 * gP;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(gD.g, 0.16 + 0.2 * gD.g, uWet * gOut);
        roughnessFactor = mix(roughnessFactor, 0.03, gP);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec2 gS = (gD.ba * 2.0 - 1.0) * (1.0 - gP);
          if (gP * uRain > 0.001) gS += gRipples(vGXZ, uTime) * gP * uRain;
          normal = normalize((viewMatrix * vec4(normalize(vec3(gS.x, 1.0, gS.y)), 0.0)).xyz);
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'street-ground';
  return fx;
}
