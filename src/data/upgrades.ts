// Puwesto upgrades: cash plus materials (DESIGN).
export interface UpgradeLevel {
  cash: number;
  materials: Record<string, number>;
  value: number;
}
export interface UpgradeDef {
  id: string;
  name: string;
  desc: string;
  base: number;
  levels: UpgradeLevel[];
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'counter_slots',
    name: 'Counter Slots',
    desc: 'More plate slots on the pass counter.',
    base: 4,
    levels: [
      { cash: 400, materials: { mat_wood: 5 }, value: 5 },
      { cash: 700, materials: { mat_wood: 8, mat_pan: 2 }, value: 6 },
      { cash: 1100, materials: { mat_woodplan: 2, mat_pan: 3 }, value: 7 },
      { cash: 1600, materials: { mat_woodplan: 4, mat_blackpaint: 3 }, value: 8 },
    ],
  },
  {
    id: 'pads',
    name: 'Appliance Pads',
    desc: 'More pads in the cook zone.',
    base: 6,
    levels: [
      { cash: 800, materials: { mat_concrete: 6, mat_cement: 6 }, value: 8 },
      { cash: 1800, materials: { mat_concrete: 12, mat_cement: 12, mat_brick: 6 }, value: 10 },
    ],
  },
  {
    id: 'cooler',
    name: 'Cooler Capacity',
    desc: 'Stack more styro boxes for ingredients.',
    base: 60,
    levels: [
      { cash: 300, materials: { mat_wood: 4 }, value: 100 },
      { cash: 700, materials: { mat_wood: 8, mat_blackpaint: 2 }, value: 150 },
      { cash: 1400, materials: { mat_woodplan: 3, mat_pan: 2 }, value: 220 },
    ],
  },
  {
    id: 'area_b',
    name: 'Seating Area B (north)',
    desc: 'Extend the canopy north: room for about 4 more tables.',
    base: 0,
    levels: [{ cash: 1500, materials: { mat_concrete: 10, mat_cement: 10, mat_wood: 10 }, value: 1 }],
  },
  {
    id: 'area_c',
    name: 'Seating Area C (south)',
    desc: 'Extend the canopy south: room for about 4 more tables.',
    base: 0,
    levels: [{ cash: 3000, materials: { mat_concrete: 16, mat_cement: 16, mat_brick: 10, mat_woodplan: 4 }, value: 1 }],
  },
  {
    id: 'signage',
    name: 'Neon Signage',
    desc: 'A brighter sign pulls in 10% more passers-by per level.',
    base: 0,
    levels: [
      { cash: 500, materials: { mat_blackpaint: 2 }, value: 1 },
      { cash: 1200, materials: { mat_blackpaint: 4, mat_pan: 1 }, value: 2 },
      { cash: 2500, materials: { mat_blackpaint: 6, mat_woodplan: 2 }, value: 3 },
    ],
  },
];

export const UPGRADE_BY_ID: Record<string, UpgradeDef> = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

export function upgradeValue(id: string, level: number): number {
  const u = UPGRADE_BY_ID[id];
  if (!u) return 0;
  if (level <= 0) return u.base;
  return u.levels[Math.min(level, u.levels.length) - 1]?.value ?? u.base;
}
