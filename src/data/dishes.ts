import type { ApplianceFamily } from '../types';

export interface DishDef {
  id: string;
  name: string;
  emoji: string;
  family: ApplianceFamily;
  cookTime: number;
  basePrice: number;
  ingredients: string[];
  level: number;
}

// DESIGN balance table (see README).
export const DISHES: DishDef[] = [
  { id: 'sinugba_baboy', name: 'Sinugba Baboy with Puso', emoji: '🍢', family: 'grill', cookTime: 12, basePrice: 60, ingredients: ['pork', 'puso', 'soy_vinegar_dip'], level: 1 },
  { id: 'ngohiong', name: 'Ngohiong', emoji: '🌯', family: 'kawali', cookTime: 11, basePrice: 50, ingredients: ['five_spice_filling', 'wrapper', 'oil'], level: 1 },
  { id: 'pungko_platter', name: 'Pungko-pungko Platter', emoji: '🍤', family: 'kawali', cookTime: 10, basePrice: 55, ingredients: ['fritter_mix', 'shrimp', 'puso', 'spiced_vinegar', 'oil'], level: 1 },
  { id: 'siomai', name: 'Siomai', emoji: '🥟', family: 'steamer', cookTime: 12, basePrice: 55, ingredients: ['siomai', 'chili_garlic'], level: 2 },
  { id: 'danggit_rice', name: 'Danggit with Garlic Rice', emoji: '🐟', family: 'kawali', cookTime: 12, basePrice: 80, ingredients: ['dried_danggit', 'rice', 'egg', 'garlic'], level: 2 },
  { id: 'sikwate', name: 'Sikwate', emoji: '☕', family: 'kaldero', cookTime: 8, basePrice: 40, ingredients: ['tablea', 'sugar', 'milk'], level: 2 },
  { id: 'buko_juice', name: 'Buko Juice', emoji: '🥥', family: 'chiller', cookTime: 6, basePrice: 45, ingredients: ['buko', 'ice'], level: 2 },
  { id: 'tuslob_buwa', name: 'Tuslob Buwa', emoji: '🍲', family: 'kaldero', cookTime: 14, basePrice: 70, ingredients: ['broth_mix', 'puso', 'onion'], level: 3 },
  { id: 'bam_i', name: 'Bam-i', emoji: '🍜', family: 'kawali', cookTime: 15, basePrice: 75, ingredients: ['noodles', 'vegetables', 'soy_sauce'], level: 3 },
  { id: 'sinugba_isda', name: 'Sinugba Isda', emoji: '🐠', family: 'grill', cookTime: 16, basePrice: 95, ingredients: ['fish', 'lime', 'vinegar'], level: 4 },
  { id: 'humba', name: 'Humba', emoji: '🍖', family: 'kaldero', cookTime: 26, basePrice: 110, ingredients: ['pork_belly', 'soy_sauce', 'vinegar', 'garlic', 'rice'], level: 5 },
  { id: 'balbacua', name: 'Balbacua', emoji: '🍛', family: 'kaldero', cookTime: 30, basePrice: 120, ingredients: ['beef', 'spices', 'rice'], level: 6 },
  { id: 'lechon_plate', name: 'Lechon Cebu Plate', emoji: '🐖', family: 'grill', cookTime: 24, basePrice: 140, ingredients: ['lechon_cut', 'puso', 'spiced_vinegar'], level: 7 },
];

export const DISH_BY_ID: Record<string, DishDef> = Object.fromEntries(DISHES.map((d) => [d.id, d]));

export function dish(id: string): DishDef {
  const d = DISH_BY_ID[id];
  if (!d) throw new Error(`Unknown dish ${id}`);
  return d;
}

export const FAMILY_NAMES: Record<ApplianceFamily, string> = {
  grill: 'Grill',
  kaldero: 'Kaldero',
  kawali: 'Kawali',
  steamer: 'Steamer',
  chiller: 'Chiller',
};
