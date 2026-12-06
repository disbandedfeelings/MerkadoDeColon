// Runtime entity types shared across sim modules.
import type { ApplianceFamily, ApplianceTier, DistrictId, Rarity, Vec2 } from '../types';
import type { SfxName } from '../engine/audio';

export interface Player {
  pos: Vec2;
  prev: Vec2;
  dir: number; // 0 S, 1 W, 2 N, 3 E
  facing: Vec2;
  moving: boolean;
  walkPhase: number;
  carrying: number[]; // ticket ids, max 2
  district: DistrictId;
  holdE: number;
}

export interface Seat {
  id: number;
  tableId: number;
  stoolId: number;
  tile: Vec2;
  /** Direction the seated customer faces (toward the table). */
  face: number;
  reservedBy: number | null;
  clearAt: number;
  plate?: string; // emoji of an eaten plate waiting to be cleared
}

export interface ApplianceRT {
  id: number; // furniture id
  family: ApplianceFamily;
  tier: ApplianceTier;
  tile: Vec2;
  slots: (number | null)[];
}

export interface Pedestrian {
  id: number;
  pos: Vec2;
  prev: Vec2;
  vy: number;
  laneX: number;
  pause: number;
  pauseCooldown: number;
  variant: number;
  dir: number;
  walkPhase: number;
  bag: boolean;
  speed: number;
  slowAcc: number;
  crossing: boolean;
}

export type VehicleKind = 'jeepney' | 'tricycle' | 'motorbike' | 'van' | 'sedan';
export interface Vehicle {
  id: number;
  kind: VehicleKind;
  x: number;
  prevX: number;
  y: number;
  dir: 1 | -1;
  speed: number;
  maxSpeed: number;
  len: number;
  variant: number;
  route?: string;
  riders: number;
  honked: boolean;
}

export type ToastKind = 'red' | 'yellow' | 'green' | 'info';
export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
  until: number;
}

export interface Popup {
  x: number;
  y: number;
  text: string;
  color: string;
}

export type PanelId =
  | 'shop'
  | 'menu'
  | 'index'
  | 'puwesto'
  | 'settings'
  | 'code'
  | 'stall'
  | 'storage'
  | 'wardrobe'
  | 'tablecustomize'
  | 'summary';

export interface SimEvents {
  sfx: SfxName;
  popup: Popup;
  particles: { kind: 'coins' | 'confetti' | 'smoke' | 'sizzle' | 'munch' | 'dust'; x: number; y: number; n?: number };
  shake: number;
  panel: { id: PanelId; data?: string };
  teleported: DistrictId;
  dayEnd: null;
  collision: DistrictId;
  customize: boolean;
}

export const RARITY_ORDER: Rarity[] = ['classic', 'common', 'rare', 'epic', 'legendary'];

export const DIRS: Vec2[] = [
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
  { x: 1, y: 0 },
];

export function dirFromVec(x: number, y: number, fallback: number): number {
  if (Math.abs(x) < 1e-4 && Math.abs(y) < 1e-4) return fallback;
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 3 : 1;
  return y > 0 ? 0 : 2;
}
