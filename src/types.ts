// Core shared types. Plain data only: no DOM, no React.

export type Vec2 = { x: number; y: number };

// Display names: eatery = Puwesto (your stall), grocery = Merkado, home = Balay, shop = Tindahan
export type DistrictId = 'eatery' | 'grocery' | 'home' | 'shop';

export type Rarity = 'classic' | 'common' | 'rare' | 'epic' | 'legendary';

export type CustomerState =
  | 'spawned'
  | 'strolling'
  | 'queueing'
  | 'ordering'
  | 'walking_to_seat'
  | 'seated_waiting'
  | 'eating'
  | 'paying'
  | 'leaving'
  | 'ran_away'
  | 'thief_fleeing';

export type TicketState =
  | 'ordered'
  | 'queued_for_cooking'
  | 'blocked_no_stock'
  | 'cooking'
  | 'held_at_appliance'
  | 'on_counter'
  | 'carried'
  | 'served'
  | 'cancelled';

export type ApplianceFamily = 'grill' | 'kaldero' | 'kawali' | 'steamer' | 'chiller';
export type ApplianceTier = 'basic' | 'standard' | 'deluxe';

export interface Ticket {
  id: number;
  customerId: number;
  seatId: number;
  dishId: string;
  state: TicketState;
  cookProgress: number;
  applianceId?: number;
  applianceSlot?: number;
  counterSlot?: number;
  quality: number;
  warmUntil: number;
  /** Quality decay multiplier after warmUntil (0.5 on Deluxe). */
  decayMult: number;
  createdAt: number;
  /** Next time a blocked ticket may re-check stock. */
  recheckAt: number;
  /** Family the ticket is waiting for when no slot is free. */
  waitingFor?: ApplianceFamily;
  /** Ingredient that blocked this ticket. */
  missing?: string;
  servedPatience?: number;
  servedAt?: number;
}

export interface Customer {
  id: number;
  name: string;
  rarity: Rarity;
  typeId: string;
  state: CustomerState;
  pos: Vec2;
  prev: Vec2;
  path: Vec2[];
  pathPending: boolean;
  goal?: Vec2;
  seatId?: number;
  patience: number;
  patienceMax: number;
  orderDishIds: string[];
  ticketIds: number[];
  servedTicketIds: number[];
  isSneaky: boolean;
  spendMult: number;
  variant: number;
  dir: number; // 0 S, 1 W, 2 N, 3 E
  walkPhase: number;
  stateTime: number;
  queueTime: number;
  speed: number;
  exitY: number;
  bubble?: { text: string; until: number };
  farTimer: number;
  confrontProgress: number;
  orderedAt: number;
  seatedAt: number;
  paid: number;
  waitStart: number;
  alert: boolean;
  eatFor: number;
}

export interface Furniture {
  id: number;
  defId: string;
  district: DistrictId;
  tile: Vec2;
  rot: 0 | 1 | 2 | 3;
  skin?: string;
  cloth?: string;
}

export interface Settings {
  master: number;
  music: number;
  sfx: number;
  language: 'en' | 'ceb';
  lighting: boolean;
  /** 3D view (three.js); false = the classic 2D sprite view. */
  view3d: boolean;
  /** Street sounds placed around you in 3D (grills, vendors, videoke, horns, rain). */
  ambience: number;
  /** 3D graphics preset; 'auto' starts high and steps down on slow GPUs. */
  graphics: GraphicsPreset;
  /** Field of view (degrees) of the 3D street camera. */
  fov: number;
  /** Mouse / touch look speed multiplier. */
  lookSpeed: number;
  invertY: boolean;
  /** Gentle camera bob while walking. */
  headBob: boolean;
}

export type GraphicsPreset = 'auto' | 'low' | 'medium' | 'high';
export const GRAPHICS_PRESETS: GraphicsPreset[] = ['auto', 'low', 'medium', 'high'];

export interface DayStats {
  served: number;
  ranAway: number;
  stolen: number;
  tips: number;
  gross: number;
  passedBy: number;
  noSeat: number;
  waitTotal: number;
  waitCount: number;
  xpGained: number;
  bestCustomer?: { name: string; rarity: Rarity; paid: number };
}

export interface SaveV1 {
  version: 1;
  seed: number;
  cash: number;
  xp: number;
  level: number;
  day: number;
  inventory: Record<string, number>;
  furniture: Furniture[];
  menu: string[];
  priceMult: number;
  unlocked: string[];
  codesRedeemed: string[];
  tutorialStep: number;
  tentColor: string;
  index: { dishes: string[]; customers: string[] };
  settings: Settings;
  // Extensions (spec allows extending).
  stars: number;
  cooler: Record<string, number>;
  basket: Record<string, number>;
  upgrades: Record<string, number>;
  counterSkin: string;
  apron: string;
  hat: string;
  lifetimeEarnings: number;
  yesterdayGross: number;
  todayGross: number;
  clockT: number;
  shopStock: Record<string, number>;
  shopSeed: number;
  /** Running stats for the day in progress, so a reload mid-day keeps the Day Summary honest. */
  dayStats: DayStats;
}

export const RARITIES: Rarity[] = ['classic', 'common', 'rare', 'epic', 'legendary'];
