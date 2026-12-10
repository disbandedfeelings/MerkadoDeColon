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
