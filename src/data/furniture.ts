import type { ApplianceFamily, ApplianceTier, Rarity } from '../types';

export type FurnitureKind = 'appliance' | 'table' | 'stool' | 'decor' | 'floor' | 'tabletop' | 'counterskin' | 'material' | 'tent';
export type CustomizeCategory = 'Appliances' | 'Tables' | 'Stools and Benches' | 'Counters' | 'Tiles' | 'Table Tops' | 'Decor' | 'Tent';
export type ShopSection = 'Stoves' | 'Tables and Chairs' | 'Counters and Table Tops' | 'Floor Tiles' | 'Appliances' | 'Materials' | 'Tent Canopies';

export const CUSTOMIZE_CATEGORIES: CustomizeCategory[] = ['Appliances', 'Tables', 'Stools and Benches', 'Counters', 'Tiles', 'Table Tops', 'Decor', 'Tent'];
export const SHOP_SECTIONS: ShopSection[] = ['Stoves', 'Tables and Chairs', 'Counters and Table Tops', 'Floor Tiles', 'Appliances', 'Materials', 'Tent Canopies'];

export interface FurnitureDef {
  id: string;
  name: string;
  kind: FurnitureKind;
  category: CustomizeCategory | null;
  section: ShopSection;
  w: number;
  h: number;
  price: number;
  rarity: Rarity;
  icon: string;
  color: string;
  family?: ApplianceFamily;
  tier?: ApplianceTier;
}

export interface TierDef {
  slots: number;
  speed: number;
  warm: number;
  price: number;
  decay: number;
}

// DESIGN: appliance tiers.
export const TIERS: Record<ApplianceTier, TierDef> = {
  basic: { slots: 1, speed: 1.0, warm: 45, price: 150, decay: 1 },
  standard: { slots: 2, speed: 1.35, warm: 45, price: 600, decay: 1 },
  deluxe: { slots: 3, speed: 1.8, warm: 90, price: 1800, decay: 0.5 },
};

const FAMILY_META: Record<ApplianceFamily, { name: string; icon: string; color: string; section: ShopSection }> = {
  grill: { name: 'Grill', icon: '🔥', color: '#5A5A5A', section: 'Stoves' },
  kawali: { name: 'Kawali', icon: '🍳', color: '#3B3B3B', section: 'Stoves' },
  kaldero: { name: 'Kaldero', icon: '🍲', color: '#8C8C8C', section: 'Stoves' },
  steamer: { name: 'Steamer', icon: '🧺', color: '#C9A66B', section: 'Appliances' },
  chiller: { name: 'Chiller', icon: '🧊', color: '#4FA3D9', section: 'Appliances' },
};
const TIER_RARITY: Record<ApplianceTier, Rarity> = { basic: 'common', standard: 'rare', deluxe: 'epic' };
const TIER_NAME: Record<ApplianceTier, string> = { basic: 'Basic', standard: 'Standard', deluxe: 'Deluxe' };

const appliances: FurnitureDef[] = [];
for (const fam of Object.keys(FAMILY_META) as ApplianceFamily[])
  for (const tier of Object.keys(TIERS) as ApplianceTier[]) {
    const m = FAMILY_META[fam];
    appliances.push({
      id: `${fam}_${tier}`,
      name: `${TIER_NAME[tier]} ${m.name}`,
      kind: 'appliance',
      category: 'Appliances',
      section: m.section,
      w: 1,
      h: 1,
      price: TIERS[tier].price,
      rarity: TIER_RARITY[tier],
      icon: m.icon,
      color: m.color,
      family: fam,
      tier,
    });
  }

export const FURNITURE: FurnitureDef[] = [
  ...appliances,
  { id: 'table_plastic', name: 'Plastic Table', kind: 'table', category: 'Tables', section: 'Tables and Chairs', w: 2, h: 2, price: 120, rarity: 'classic', icon: '🟥', color: '#D93A2B' },
  { id: 'table_wood', name: 'Narra Wood Table', kind: 'table', category: 'Tables', section: 'Tables and Chairs', w: 2, h: 2, price: 260, rarity: 'common', icon: '🟫', color: '#8A5A2B' },
  { id: 'bench_long', name: 'Pungko-pungko Bench', kind: 'table', category: 'Stools and Benches', section: 'Tables and Chairs', w: 1, h: 4, price: 220, rarity: 'common', icon: '🪵', color: '#A0703C' },
  { id: 'stool', name: 'Plastic Stool', kind: 'stool', category: 'Stools and Benches', section: 'Tables and Chairs', w: 1, h: 1, price: 30, rarity: 'classic', icon: '🪑', color: '#2F5FD0' },
  { id: 'stool_low', name: 'Low Stool', kind: 'stool', category: 'Stools and Benches', section: 'Tables and Chairs', w: 1, h: 1, price: 25, rarity: 'classic', icon: '🪑', color: '#3E9B4F' },
  { id: 'monobloc', name: 'Monobloc Chair', kind: 'stool', category: 'Stools and Benches', section: 'Tables and Chairs', w: 1, h: 1, price: 60, rarity: 'common', icon: '🪑', color: '#FFF8E7' },
  { id: 'counter_tile', name: 'Tiled Counter Front', kind: 'counterskin', category: 'Counters', section: 'Counters and Table Tops', w: 1, h: 1, price: 300, rarity: 'common', icon: '🧱', color: '#3DB5FF' },
  { id: 'counter_steel', name: 'Stainless Counter', kind: 'counterskin', category: 'Counters', section: 'Counters and Table Tops', w: 1, h: 1, price: 450, rarity: 'rare', icon: '🔩', color: '#C0C6CC' },
  { id: 'counter_narra', name: 'Narra Counter', kind: 'counterskin', category: 'Counters', section: 'Counters and Table Tops', w: 1, h: 1, price: 900, rarity: 'epic', icon: '🪵', color: '#7A4A22' },
  { id: 'top_checkered', name: 'Checkered Cloth', kind: 'tabletop', category: 'Table Tops', section: 'Counters and Table Tops', w: 1, h: 1, price: 60, rarity: 'classic', icon: '🏁', color: '#D93A2B' },
  { id: 'top_banana', name: 'Banana Leaf Top', kind: 'tabletop', category: 'Table Tops', section: 'Counters and Table Tops', w: 1, h: 1, price: 80, rarity: 'common', icon: '🍃', color: '#3E7C4F' },
  { id: 'top_floral', name: 'Floral Oilcloth', kind: 'tabletop', category: 'Table Tops', section: 'Counters and Table Tops', w: 1, h: 1, price: 90, rarity: 'common', icon: '🌺', color: '#FF7BB0' },
  { id: 'top_capiz', name: 'Capiz Inlay Top', kind: 'tabletop', category: 'Table Tops', section: 'Counters and Table Tops', w: 1, h: 1, price: 400, rarity: 'rare', icon: '🐚', color: '#F4EBD0' },
  { id: 'tile_terracotta', name: 'Terracotta Tile', kind: 'floor', category: 'Tiles', section: 'Floor Tiles', w: 1, h: 1, price: 15, rarity: 'classic', icon: '🟧', color: '#C8553D' },
  { id: 'tile_checker', name: 'Checker Tile', kind: 'floor', category: 'Tiles', section: 'Floor Tiles', w: 1, h: 1, price: 20, rarity: 'classic', icon: '⬛', color: '#EDE6D6' },
  { id: 'tile_capiz', name: 'Capiz Shell Tile', kind: 'floor', category: 'Tiles', section: 'Floor Tiles', w: 1, h: 1, price: 25, rarity: 'common', icon: '⬜', color: '#F2E8CF' },
  { id: 'tile_azulejo', name: 'Azulejo Tile', kind: 'floor', category: 'Tiles', section: 'Floor Tiles', w: 1, h: 1, price: 40, rarity: 'rare', icon: '🟦', color: '#2F5FD0' },
  { id: 'decor_radio', name: 'Transistor Radio', kind: 'decor', category: 'Decor', section: 'Tables and Chairs', w: 1, h: 1, price: 150, rarity: 'common', icon: '📻', color: '#8A5A2B' },
  { id: 'decor_plant', name: 'Potted Malunggay', kind: 'decor', category: 'Decor', section: 'Tables and Chairs', w: 1, h: 1, price: 90, rarity: 'classic', icon: '🪴', color: '#3E7C4F' },
  { id: 'decor_jug', name: 'Water Jug', kind: 'decor', category: 'Decor', section: 'Tables and Chairs', w: 1, h: 1, price: 70, rarity: 'classic', icon: '🚰', color: '#3DB5FF' },
  { id: 'decor_parol', name: 'Parol Lantern Stand', kind: 'decor', category: 'Decor', section: 'Tables and Chairs', w: 1, h: 1, price: 350, rarity: 'rare', icon: '⭐', color: '#F2B134' },
  { id: 'decor_videoke', name: 'Videoke Machine', kind: 'decor', category: 'Decor', section: 'Appliances', w: 1, h: 1, price: 1200, rarity: 'legendary', icon: '🎤', color: '#FF3D9A' },
  { id: 'tent_orange', name: 'Orange Canopy', kind: 'tent', category: 'Tent', section: 'Tent Canopies', w: 1, h: 1, price: 300, rarity: 'common', icon: '⛺', color: '#F08A24' },
  { id: 'tent_green', name: 'Green Canopy', kind: 'tent', category: 'Tent', section: 'Tent Canopies', w: 1, h: 1, price: 300, rarity: 'common', icon: '⛺', color: '#3E9B4F' },
  { id: 'mat_pan', name: 'Pan', kind: 'material', category: null, section: 'Materials', w: 1, h: 1, price: 40, rarity: 'common', icon: '🍳', color: '#555' },
  { id: 'mat_blackpaint', name: 'Black Paint', kind: 'material', category: null, section: 'Materials', w: 1, h: 1, price: 30, rarity: 'common', icon: '🪣', color: '#222' },
  { id: 'mat_concrete', name: 'Concrete', kind: 'material', category: null, section: 'Materials', w: 1, h: 1, price: 25, rarity: 'classic', icon: '🧱', color: '#999' },
  { id: 'mat_cement', name: 'Cement', kind: 'material', category: null, section: 'Materials', w: 1, h: 1, price: 25, rarity: 'classic', icon: '🛍️', color: '#bbb' },
  { id: 'mat_wood', name: 'Wood', kind: 'material', category: null, section: 'Materials', w: 1, h: 1, price: 15, rarity: 'classic', icon: '🪵', color: '#8A5A2B' },
  { id: 'mat_woodplan', name: 'Wood Plan', kind: 'material', category: null, section: 'Materials', w: 1, h: 1, price: 60, rarity: 'rare', icon: '📐', color: '#3DB5FF' },
  { id: 'mat_brick', name: 'Brick', kind: 'material', category: null, section: 'Materials', w: 1, h: 1, price: 20, rarity: 'classic', icon: '🧱', color: '#C8553D' },
];

export const FURNITURE_BY_ID: Record<string, FurnitureDef> = Object.fromEntries(FURNITURE.map((f) => [f.id, f]));

export function furnitureDef(id: string): FurnitureDef {
  const d = FURNITURE_BY_ID[id];
  if (!d) throw new Error(`Unknown furniture ${id}`);
  return d;
}

/** Footprint after rotation (odd rotations swap w and h). */
export function footprint(def: FurnitureDef, rot: number): { w: number; h: number } {
  return rot % 2 === 1 ? { w: def.h, h: def.w } : { w: def.w, h: def.h };
}

export const TENT_COLORS: Record<string, string> = {
  blue: '#2F5FD0',
  red: '#D93A2B',
  orange: '#F08A24',
  green: '#3E9B4F',
};

export const APRON_COLORS: Record<string, string> = {
  white: '#FFF8E7',
  terracotta: '#C8553D',
  mango: '#F2B134',
  leaf: '#3E7C4F',
};
export const HATS = ['none', 'cap', 'salakot', 'bandana'] as const;
