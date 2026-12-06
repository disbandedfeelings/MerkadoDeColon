import type { Rarity } from '../types';

export interface RarityDef {
  id: Rarity;
  label: string;
  color: string;
  spendMult: number;
  basePatience: number;
  dishes: [number, number];
  weight: number;
  minStars: number;
  xp: number;
}

// DESIGN balance table.
export const RARITY: Record<Rarity, RarityDef> = {
  classic: { id: 'classic', label: 'Classic', color: '#A9D6FF', spendMult: 1.0, basePatience: 60, dishes: [1, 1], weight: 50, minStars: 0, xp: 10 },
  common: { id: 'common', label: 'Common', color: '#5BD16A', spendMult: 1.15, basePatience: 55, dishes: [1, 1], weight: 30, minStars: 0, xp: 12 },
  rare: { id: 'rare', label: 'Rare', color: '#3DE0F0', spendMult: 1.5, basePatience: 50, dishes: [1, 2], weight: 12, minStars: 1, xp: 18 },
  epic: { id: 'epic', label: 'Epic', color: '#FF4FD8', spendMult: 2.2, basePatience: 40, dishes: [2, 2], weight: 6, minStars: 2, xp: 30 },
  legendary: { id: 'legendary', label: 'Legendary', color: '#FFD23D', spendMult: 4.0, basePatience: 35, dishes: [3, 3], weight: 2, minStars: 3, xp: 60 },
};

export interface CustomerType {
  id: string;
  name: string;
  rarity: Rarity;
  blurb: string;
}

export const CUSTOMER_TYPES: CustomerType[] = [
  { id: 'estudyante', name: 'Estudyante', rarity: 'classic', blurb: 'A student on a tight budget, hungry after class.' },
  { id: 'jeep_driver', name: 'Jeepney Driver', rarity: 'classic', blurb: 'Just finished the 04L route. Wants it fast.' },
  { id: 'tindera', name: 'Tindera', rarity: 'classic', blurb: 'A neighbouring vendor on her break.' },
  { id: 'office_worker', name: 'Office Worker', rarity: 'common', blurb: 'Still in uniform from the call centre.' },
  { id: 'security_guard', name: 'Security Guard', rarity: 'common', blurb: 'Night shift starts soon.' },
  { id: 'tourist', name: 'Tourist', rarity: 'rare', blurb: 'Came to see the oldest street in the Philippines.' },
  { id: 'seaman', name: 'Seaman on Shore Leave', rarity: 'rare', blurb: 'Back from months at sea, missing home food.' },
  { id: 'balikbayan', name: 'Balikbayan', rarity: 'epic', blurb: 'Home from abroad with a big appetite.' },
  { id: 'vlogger', name: 'Food Vlogger', rarity: 'epic', blurb: 'Filming everything. Smile!' },
  { id: 'lola_lechonera', name: 'Lola Lechonera', rarity: 'legendary', blurb: 'A lechon legend from Carcar. Very hard to impress.' },
  { id: 'fiesta_captain', name: 'Fiesta Hermano Mayor', rarity: 'legendary', blurb: 'Sponsor of the Sinulog feast. Tips like a king.' },
];

export const CUSTOMER_TYPE_BY_ID: Record<string, CustomerType> = Object.fromEntries(CUSTOMER_TYPES.map((c) => [c.id, c]));
