// Tile ids, district data structures, shared constants.
import type { DistrictId, Vec2 } from '../types';

export const TILE = 32;

export const Tile = {
  VOID: 0,
  ASPHALT: 1,
  ASPHALT_YELLOW: 2,
  CROSSWALK: 3,
  CURB: 4,
  SIDEWALK: 5,
  TENT_FLOOR: 6,
  FLOOR_WOOD: 7,
  FLOOR_TILE: 8,
  WALL: 9,
  DOOR: 10,
  SHUTTER: 11,
} as const;
export type TileId = (typeof Tile)[keyof typeof Tile];

// Night palette.
export const PAL = {
  night: '#0E1430',
  asphalt: '#2A2D3A',
  neonPink: '#FF3D9A',
  neonBlue: '#3DB5FF',
  led: '#FFD23D',
  bulb: '#FFC66B',
  red: '#FF3B30',
  yellow: '#FFCC00',
  green: '#34C759',
  terracotta: '#C8553D',
  mango: '#F2B134',
  leaf: '#3E7C4F',
  cream: '#FFF8E7',
  charcoal: '#2B2B2B',
};

export const TENT_PALETTE = [
  { name: 'blue', hex: '#2F5FD0', w: 40 },
  { name: 'red', hex: '#D93A2B', w: 30 },
  { name: 'orange', hex: '#F08A24', w: 15 },
  { name: 'green', hex: '#3E9B4F', w: 10 },
  { name: 'gray', hex: '#7A8088', w: 5 },
];

export interface Light {
  x: number;
  y: number;
  r: number;
  color: string;
  intensity: number;
  flicker: number;
  /** Static lights are baked; dynamic ones are drawn per frame. */
  dynamic: boolean;
  /** Only on after 17:00. */
  dusk: boolean;
}

export interface Decal {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: string;
}

export interface Billboard {
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  c1: string;
  c2: string;
  phase: number;
}

export interface Building {
  x: number;
  y: number;
  w: number;
  h: number;
  floors: number;
  facade: string;
  roof: string;
  style: 'heritage' | 'glass' | 'plain';
  shutter: boolean;
  shutterColor: string;
  /** AC units on the south face: x offset in tiles, floor index. */
  ac: { x: number; floor: number }[];
  tank: boolean;
  antenna: boolean;
  billboard?: Billboard;
  side: 'W' | 'E' | 'S';
  sign?: string;
}

export interface Prop {
  id: number;
  kind: string;
  x: number;
  y: number;
  flip?: boolean;
  variant?: number;
  label?: string;
  color?: string;
  /** Draw layer: ground decals, y-sorted, or overhead. */
  layer: 'ground' | 'sorted' | 'overhead';
}

export interface Tent {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  colorName: string;
  /** Side of the fringe (facing the aisle). */
  fringe: 'E' | 'W';
  double: boolean;
}

export interface Stall {
  id: number;
  kind: 'food' | 'decor' | 'empty';
  category: string;
  x: number;
  y: number;
  side: 'W' | 'E';
  anchor: Vec2;
  vendorVariant: number;
  len: number;
}

export interface Anchor {
  id: string;
  kind: string;
  x: number;
  y: number;
  label?: string;
  data?: string;
}

export interface Wire {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  bulbs: string[];
}

export interface Screen {
  x: number;
  y: number;
  w: number;
  h: number;
  phase: number;
}

export interface EateryMeta {
  plot: { x0: number; y0: number; x1: number; y1: number };
  pads: Vec2[];
  counterSlots: Vec2[];
  counterX: number;
  counterY0: number;
  counterY1: number;
  counterGap: Vec2[];
  entryGap: Vec2[];
  window: Vec2[];
  queueSlots: Vec2[];
  cooler: Vec2;
  coolerTiles: Vec2[];
  seating: { x0: number; x1: number };
  areas: Record<'A' | 'B' | 'C', { y0: number; y1: number }>;
  aisle: { x0: number; x1: number };
  spawns: Vec2[];
  walkway: Vec2[];
  railX: number;
}

export interface District {
  id: DistrictId;
  w: number;
  h: number;
  seed: number;
  ground: Uint8Array;
  /** Static collision from generation (1 = blocked). */
  baseCollision: Uint8Array;
  /** Live collision (static + furniture + locks). */
  collision: Uint8Array;
  buildable: Uint8Array;
  collisionVersion: number;
  anchors: Anchor[];
  lights: Light[];
  decals: Decal[];
  buildings: Building[];
  props: Prop[];
  tents: Tent[];
  stalls: Stall[];
  wires: Wire[];
  screens: Screen[];
  arrival: Vec2;
  eatery?: EateryMeta;
  usedFallback: boolean;
  seedUsed: number;
}

export function newDistrict(id: DistrictId, w: number, h: number, seed: number): District {
  return {
    id,
    w,
    h,
    seed,
    ground: new Uint8Array(w * h),
    baseCollision: new Uint8Array(w * h),
    collision: new Uint8Array(w * h),
    buildable: new Uint8Array(w * h),
    collisionVersion: 0,
    anchors: [],
    lights: [],
    decals: [],
    buildings: [],
    props: [],
    tents: [],
    stalls: [],
    wires: [],
    screens: [],
    arrival: { x: 0, y: 0 },
    usedFallback: false,
    seedUsed: seed,
  };
}

export function idx(d: { w: number }, x: number, y: number): number {
  return y * d.w + x;
}

export function inBounds(d: { w: number; h: number }, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < d.w && y < d.h;
}

export function getTile(d: District, x: number, y: number): number {
  if (!inBounds(d, x, y)) return Tile.VOID;
  return d.ground[idx(d, x, y)] ?? Tile.VOID;
}

export function setTile(d: District, x: number, y: number, t: number): void {
  if (inBounds(d, x, y)) d.ground[idx(d, x, y)] = t;
}

export function setBlocked(d: District, x: number, y: number, b: boolean): void {
  if (inBounds(d, x, y)) d.baseCollision[idx(d, x, y)] = b ? 1 : 0;
}

export function fillRect(d: District, x0: number, y0: number, x1: number, y1: number, t: number, blocked?: boolean): void {
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      setTile(d, x, y, t);
      if (blocked !== undefined) setBlocked(d, x, y, blocked);
    }
}

export function findAnchor(d: District, id: string): Anchor | undefined {
  return d.anchors.find((a) => a.id === id);
}

export const DISTRICT_NAMES: Record<DistrictId, string> = {
  eatery: 'Puwesto',
  grocery: 'Merkado',
  home: 'Balay',
  shop: 'Tindahan',
};
