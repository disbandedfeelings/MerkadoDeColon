// Ingredients sold at Merkado stalls. Stack up to 99, price 5-40 per unit (DESIGN).
export type StallCategory =
  | 'Meat'
  | 'Seafood'
  | 'Vegetables'
  | 'Rice and Grains'
  | 'Condiments'
  | 'Dairy and Eggs'
  | 'Fruits'
  | 'Street Snacks'
  | 'Pungko-pungko Supplies'
  | 'Barbecue'
  | 'Lechon';

export const STALL_CATEGORIES: StallCategory[] = [
  'Meat',
  'Seafood',
  'Vegetables',
  'Rice and Grains',
  'Condiments',
  'Dairy and Eggs',
  'Fruits',
  'Street Snacks',
  'Pungko-pungko Supplies',
  'Barbecue',
  'Lechon',
];

export interface IngredientDef {
  id: string;
  name: string;
  emoji: string;
  price: number;
  stalls: StallCategory[];
}

export const MAX_STACK = 99;

export const INGREDIENTS: IngredientDef[] = [
  { id: 'pork', name: 'Pork', emoji: '🥩', price: 25, stalls: ['Meat', 'Barbecue'] },
  { id: 'puso', name: 'Puso (hanging rice)', emoji: '🍙', price: 8, stalls: ['Rice and Grains', 'Barbecue', 'Pungko-pungko Supplies', 'Lechon'] },
  { id: 'soy_vinegar_dip', name: 'Soy-vinegar dip', emoji: '🥣', price: 6, stalls: ['Condiments', 'Barbecue'] },
  { id: 'five_spice_filling', name: 'Five-spice filling', emoji: '🧆', price: 15, stalls: ['Street Snacks'] },
  { id: 'wrapper', name: 'Spring roll wrapper', emoji: '📜', price: 5, stalls: ['Street Snacks'] },
  { id: 'oil', name: 'Cooking oil', emoji: '🫗', price: 8, stalls: ['Condiments', 'Pungko-pungko Supplies'] },
  { id: 'fritter_mix', name: 'Fritter mix', emoji: '🥡', price: 10, stalls: ['Pungko-pungko Supplies'] },
  { id: 'shrimp', name: 'Shrimp', emoji: '🦐', price: 20, stalls: ['Seafood', 'Pungko-pungko Supplies'] },
  { id: 'spiced_vinegar', name: 'Spiced vinegar', emoji: '🌶️', price: 6, stalls: ['Condiments', 'Pungko-pungko Supplies', 'Lechon'] },
  { id: 'siomai', name: 'Siomai (frozen)', emoji: '🥟', price: 18, stalls: ['Street Snacks', 'Pungko-pungko Supplies'] },
  { id: 'chili_garlic', name: 'Chili garlic', emoji: '🧄', price: 7, stalls: ['Condiments'] },
  { id: 'dried_danggit', name: 'Dried danggit', emoji: '🐟', price: 30, stalls: ['Seafood'] },
  { id: 'rice', name: 'Rice', emoji: '🍚', price: 6, stalls: ['Rice and Grains'] },
  { id: 'egg', name: 'Egg', emoji: '🥚', price: 8, stalls: ['Dairy and Eggs'] },
  { id: 'garlic', name: 'Garlic', emoji: '🧄', price: 5, stalls: ['Vegetables'] },
  { id: 'tablea', name: 'Tablea', emoji: '🍫', price: 15, stalls: ['Street Snacks', 'Condiments'] },
  { id: 'sugar', name: 'Sugar', emoji: '🧂', price: 5, stalls: ['Condiments'] },
  { id: 'milk', name: 'Milk', emoji: '🥛', price: 12, stalls: ['Dairy and Eggs'] },
  { id: 'buko', name: 'Buko (young coconut)', emoji: '🥥', price: 20, stalls: ['Fruits'] },
  { id: 'ice', name: 'Ice', emoji: '🧊', price: 5, stalls: ['Fruits', 'Dairy and Eggs'] },
  { id: 'broth_mix', name: 'Savory pork broth mix', emoji: '🍲', price: 18, stalls: ['Meat', 'Pungko-pungko Supplies'] },
  { id: 'onion', name: 'Onion', emoji: '🧅', price: 5, stalls: ['Vegetables'] },
  { id: 'noodles', name: 'Noodles', emoji: '🍜', price: 12, stalls: ['Rice and Grains'] },
  { id: 'vegetables', name: 'Mixed vegetables', emoji: '🥬', price: 10, stalls: ['Vegetables'] },
  { id: 'soy_sauce', name: 'Soy sauce', emoji: '🍶', price: 6, stalls: ['Condiments'] },
  { id: 'fish', name: 'Fresh fish', emoji: '🐠', price: 30, stalls: ['Seafood'] },
  { id: 'lime', name: 'Calamansi lime', emoji: '🍋', price: 5, stalls: ['Fruits', 'Vegetables'] },
  { id: 'vinegar', name: 'Vinegar', emoji: '🫙', price: 5, stalls: ['Condiments'] },
  { id: 'pork_belly', name: 'Pork belly', emoji: '🥓', price: 35, stalls: ['Meat'] },
  { id: 'beef', name: 'Beef', emoji: '🐄', price: 40, stalls: ['Meat'] },
  { id: 'spices', name: 'Spices', emoji: '🌿', price: 10, stalls: ['Condiments', 'Vegetables'] },
  { id: 'lechon_cut', name: 'Lechon cut', emoji: '🐖', price: 40, stalls: ['Lechon'] },
];

export const INGREDIENT_BY_ID: Record<string, IngredientDef> = Object.fromEntries(INGREDIENTS.map((i) => [i.id, i]));

export function ingredientsForStall(cat: StallCategory): IngredientDef[] {
  return INGREDIENTS.filter((i) => i.stalls.includes(cat));
}

/** Decorative, non-interactive stall types for the mixed-market feel. */
export const DECOR_STALLS = ['clothes', 'shoes', 'bags', 'toys', 'phones'] as const;
export type DecorStall = (typeof DECOR_STALLS)[number];
