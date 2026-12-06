// The simulation: plain TypeScript, no React. All mutations go through dispatch().
import { Emitter } from '../engine/events';
import { PathGrid, PathService } from '../engine/pathfinding';
import { Rng, hash, hashString, rngFor } from '../engine/rng';
import type { Customer, DayStats, DistrictId, Furniture, Rarity, SaveV1, Settings, Ticket, Vec2 } from '../types';
import { CODES, normalizeCode } from '../data/codes';
import { CUSTOMER_TYPES, RARITY } from '../data/customers';
import { DISH_BY_ID, FAMILY_NAMES } from '../data/dishes';
import { FURNITURE, FURNITURE_BY_ID, TIERS } from '../data/furniture';
import { BUBBLES } from '../data/i18n';
import { INGREDIENT_BY_ID, MAX_STACK } from '../data/ingredients';
import { FIRST_NAMES, TITLES_F, TITLES_M, isFeminine } from '../data/names';
import { UPGRADE_BY_ID, upgradeValue } from '../data/upgrades';
import { moveCircle } from '../world/collision';
import { generateWorld } from '../world/mapgen';
import { District, idx } from '../world/tiles';
import { Ambient } from './ambient';
import { kitchenTick } from './autokitchen';
import type { Command, CommandResult } from './commands';
import { Counter } from './counter';
import { patienceFrac, separate, updateCustomer } from './customer';
import {
  START_CASH,
  STALL_FEE,
  TUTORIAL_REWARD,
  applyXp,
  computeStars,
  emptyDayStats,
  formatCash,
  menuSlots,
  salePrice,
  tipAmount,
  xpForLevel,
} from './economy';
import { ApplianceRT, DIRS, Player, PanelId, Seat, SimEvents, Toast, dirFromVec } from './entities';
import { isActive, qualityAt, transition } from './orders';
import { PlacementCtx, bindSeats, buildCollision, checkPlacement, checkRemoval, furnitureAt } from './placement';
import { Clock, DAY_LENGTH, hourToT } from './clock';
import { liveCap, nextInterval, rollRarity } from './spawner';
import { type DayWeather, RAIN_STRENGTH, type WeatherKind, isFestivalDay, rainAt, shelterBoost, weatherForDay } from './weather';
import { Warnings } from './warnings';

export const SAVE_VERSION = 1;
export const PLAYER_SPEED = 4.2;
export const INTERACT_RANGE = 1.2;
export const RESTOCK_PERIOD = 300;

export const TUTORIAL_TEXT: Record<number, { title: string; hint: string }> = {
  1: { title: 'Place Table and Stools', hint: 'Press B to Customize. Put a table on the green pads, then stools beside it.' },
  2: { title: 'Place a Grill', hint: 'In Customize > Appliances, put your Basic Grill on a cook-zone pad.' },
  3: { title: 'Buy ingredients at the Merkado', hint: 'Grocery tab: buy pork, puso and soy-vinegar dip. Back home, [E] Stock Cooler.' },
  4: { title: 'Add a dish to your Menu', hint: 'Open Menu (M) and switch on Sinugba Baboy with Puso.' },
  5: { title: 'Pick up the cooked dish from the counter and serve your first customer', hint: 'Customers arrive at 18:00. Take the plate from the counter and [E] Serve.' },
};

export interface TicketView {
  id: number;
  emoji: string;
  dish: string;
  seat: number;
  name: string;
  rarity: Rarity;
  patience: number;
  label: string;
  state: Ticket['state'];
  customerId: number;
  progress: number;
}

export interface DaySummaryData {
  day: number;
  stats: DayStats;
  fee: number;
  net: number;
  starsBefore: number;
  starsAfter: number;
}

export interface Interactable {
  label: string;
  x: number;
  y: number;
  hold?: boolean;
  run: () => void;
}

export interface Snapshot {
  cash: number;
  xp: number;
  xpNext: number;
  level: number;
  stars: number;
  day: number;
  clock: string;
  hour: number;
  phase: string;
  district: DistrictId;
  tutorialStep: number;
  objective: { title: string; hint: string } | null;
  tickets: TicketView[];
  toasts: Toast[];
  carrying: { emoji: string; seat: number; name: string }[];
  inventory: Record<string, number>;
  cooler: Record<string, number>;
  coolerUsed: number;
  coolerCap: number;
  basket: Record<string, number>;
  menu: string[];
  menuSlots: number;
  priceMult: number;
  upgrades: Record<string, number>;
  unlocked: string[];
  codesRedeemed: string[];
  tentColor: string;
  counterSkin: string;
  apron: string;
  hat: string;
  shopStock: Record<string, number>;
  restockIn: number;
  index: { dishes: string[]; customers: string[] };
  settings: Settings;
  dayStats: DayStats;
  lifetimeEarnings: number;
  pctChange: number | null;
  todayGross: number;
  summary: DaySummaryData | null;
  seats: number;
  liveCustomers: number;
  prompt: string | null;
  padsUnlocked: number;
  areas: { B: boolean; C: boolean };
  orderable: string[];
  ownedFamilies: string[];
  counterSlots: number;
  tables: { id: number; defId: string; skin?: string }[];
  panelTable: number | null;
  weather: { kind: WeatherKind; rain: number; festival: boolean };
}

export function defaultSettings(): Settings {
  return { master: 0.8, music: 0.4, sfx: 0.8, language: 'en', lighting: true, view3d: true, ambience: 0.7, graphics: 'auto', fov: 58, lookSpeed: 1, invertY: false, headBob: false };
}

export function newSave(seed: number): SaveV1 {
  return {
    version: 1,
    seed,
    cash: START_CASH,
    xp: 0,
    level: 1,
    day: 1,
    inventory: { grill_basic: 1, kawali_basic: 1, table_plastic: 1, stool: 4 },
    furniture: [],
    menu: [],
    priceMult: 1,
    unlocked: ['tent_blue', 'tent_red'],
    codesRedeemed: [],
    tutorialStep: 1,
    tentColor: 'blue',
    index: { dishes: [], customers: [] },
    settings: defaultSettings(),
    stars: 0,
    cooler: {},
    basket: {},
    upgrades: {},
    counterSkin: 'counter_basic',
    apron: 'white',
    hat: 'none',
    lifetimeEarnings: 0,
    yesterdayGross: 0,
    todayGross: 0,
    clockT: 0,
    shopStock: {},
    shopSeed: seed,
    dayStats: emptyDayStats(),
  };
}

class DistrictGrid implements PathGrid {
  constructor(private d: District) {}
  get w(): number {
    return this.d.w;
  }
  get h(): number {
    return this.d.h;
  }
  get version(): number {
    return this.d.collisionVersion;
  }
  isBlocked(x: number, y: number): boolean {
    return this.d.collision[idx(this.d, x, y)] === 1;
  }
}

export class Sim {
  readonly seed: number;
  /** Today's weather (derived from seed + day, so nothing extra is saved). */
  weather: DayWeather = { kind: 'clear', start: 0, end: 0 };
  /** Debug / photo overrides: force the weather or a festival night. */
  debugWeather: WeatherKind | null = null;
  debugFestival: boolean | null = null;
  readonly districts: Record<DistrictId, District>;
  readonly events = new Emitter<SimEvents>();
  readonly warnings = new Warnings();
  readonly clock = new Clock();
  readonly rng: Rng;
  private spawnRng: Rng;
  private shopRng: Rng;
  readonly ambient: Ambient;
  readonly paths: PathService;
  time = 0;

  player: Player;
  cash: number;
  xp: number;
  level: number;
  stars: number;
  inventory: Record<string, number>;
  cooler: Record<string, number>;
  basket: Record<string, number>;
  furniture: Furniture[];
  menu: string[];
  priceMult: number;
  unlocked: string[];
  codesRedeemed: string[];
  tutorialStep: number;
  tentColor: string;
  index: { dishes: string[]; customers: string[] };
  settings: Settings;
  upgrades: Record<string, number>;
  counterSkin: string;
  apron: string;
  hat: string;
  lifetimeEarnings: number;
  yesterdayGross: number;
  todayGross: number;
  shopStock: Record<string, number>;
  shopSeed: number;
  restockTimer = RESTOCK_PERIOD;
  private restockCount = 0;

  customers: Customer[] = [];
  tickets: Ticket[] = [];
  seats: Seat[] = [];
  appliances: ApplianceRT[] = [];
  counter: Counter;
  queue: number[] = [];
  dayStats: DayStats = emptyDayStats();
  summary: DaySummaryData | null = null;
  interactable: Interactable | null = null;
  customizeOpen = false;
  panelTable: number | null = null;
  private undoStack: Command[] = [];
  private moveInput = { x: 0, y: 0 };
  private nextSpawnAt = 0;
  private custSeq = 1;
  private furnSeq = 1;
  private firstSpawnDone = false;
  private tutorialPadHint = 0;
  private tutorialHoldNoted = false;

  constructor(save: SaveV1) {
    this.seed = save.seed;
    this.weather = weatherForDay(save.seed, save.day);
    this.districts = generateWorld(save.seed);
    this.rng = rngFor(save.seed, `sim:${save.day}`);
    this.spawnRng = rngFor(save.seed, `spawn:${save.day}`);
    this.shopRng = rngFor(save.seed, 'shop');
    this.ambient = new Ambient(rngFor(save.seed, 'ambient'));
    this.paths = new PathService(new DistrictGrid(this.districts.eatery), 200);
    this.cash = save.cash;
    this.xp = save.xp;
    this.level = save.level;
    this.stars = save.stars;
    this.clock.day = save.day;
    this.clock.t = Math.max(0, Math.min(DAY_LENGTH - 1, save.clockT));
    this.inventory = { ...save.inventory };
    this.cooler = { ...save.cooler };
    this.basket = { ...save.basket };
    this.furniture = save.furniture.map((f) => ({ ...f, tile: { ...f.tile } }));
    this.furnSeq = this.furniture.reduce((m, f) => Math.max(m, f.id), 0) + 1;
    this.menu = [...save.menu];
    this.priceMult = save.priceMult;
    this.unlocked = [...save.unlocked];
    this.codesRedeemed = [...save.codesRedeemed];
    this.tutorialStep = save.tutorialStep;
    this.tentColor = save.tentColor;
    this.index = { dishes: [...save.index.dishes], customers: [...save.index.customers] };
    this.settings = { ...save.settings };
    this.upgrades = { ...save.upgrades };
    this.counterSkin = save.counterSkin;
    this.apron = save.apron;
    this.hat = save.hat;
    this.lifetimeEarnings = save.lifetimeEarnings;
    this.yesterdayGross = save.yesterdayGross;
    this.todayGross = save.todayGross;
    this.dayStats = { ...emptyDayStats(), ...save.dayStats };
    this.shopSeed = save.shopSeed;
    this.shopStock = { ...save.shopStock };
    if (Object.keys(this.shopStock).length === 0) this.restock(false);
    this.counter = new Counter(this.counterSlotCount());
    const arrival = this.districts.eatery.arrival;
    this.player = {
      pos: { ...arrival },
      prev: { ...arrival },
      dir: 0,
      facing: { x: 0, y: 1 },
      moving: false,
      walkPhase: 0,
      carrying: [],
      district: 'eatery',
      holdE: 0,
    };
    this.refreshFurniture();
  }

  // ------------------------------------------------------------ derived values

  counterSlotCount(): number {
    return upgradeValue('counter_slots', this.upgrades.counter_slots ?? 0);
  }
  padsUnlocked(): number {
    return upgradeValue('pads', this.upgrades.pads ?? 0);
  }
  coolerCap(): number {
    return upgradeValue('cooler', this.upgrades.cooler ?? 0);
  }
  coolerUsed(): number {
    return Object.values(this.cooler).reduce((a, b) => a + b, 0);
  }
  areas(): { B: boolean; C: boolean } {
    return { B: (this.upgrades.area_b ?? 0) > 0, C: (this.upgrades.area_c ?? 0) > 0 };
  }
  placementCtx(): PlacementCtx {
    return { district: this.districts.eatery, furniture: this.furniture, padsUnlocked: this.padsUnlocked(), areas: this.areas() };
  }
  ownedFamilies(): Set<string> {
    return new Set(this.appliances.map((a) => a.family));
  }
  /** Dishes on the menu whose appliance family is placed in the stall. */
  orderableDishes(): string[] {
    const fam = this.ownedFamilies();
    return this.menu.filter((id) => {
      const d = DISH_BY_ID[id];
      return d && fam.has(d.family) && d.level <= this.level;
    });
  }
  seatById(id: number | undefined): Seat | undefined {
    return id === undefined ? undefined : this.seats.find((s) => s.id === id);
  }
  seatNumber(id: number): number {
    return this.seats.findIndex((s) => s.id === id) + 1;
  }
  ticketById(id: number): Ticket | undefined {
    return this.tickets.find((t) => t.id === id);
  }
  customerById(id: number): Customer | undefined {
    return this.customers.find((c) => c.id === id);
  }
  findFreeSeat(): Seat | undefined {
    const free = this.seats.filter((s) => s.reservedBy === null && s.clearAt <= this.time);
    return free.length ? (free[0] as Seat) : undefined;
  }
  removeFromQueue(id: number): void {
    const i = this.queue.indexOf(id);
    if (i >= 0) this.queue.splice(i, 1);
  }

  // ------------------------------------------------------------ furniture

  /** Recompute collision, seats and appliance runtime after furniture or area changes. */
  refreshFurniture(): void {
    const d = this.districts.eatery;
    d.collision.set(buildCollision(this.placementCtx()));
    d.collisionVersion++;
    const old = new Map(this.seats.map((s) => [s.id, s]));
    this.seats = bindSeats(this.furniture.filter((f) => f.district === 'eatery')).map((s) => {
      const o = old.get(s.id);
      return o ? { ...s, reservedBy: o.reservedBy, clearAt: o.clearAt, plate: o.plate } : s;
    });
    const oldApps = new Map(this.appliances.map((a) => [a.id, a]));
    this.appliances = this.furniture
      .filter((f) => f.district === 'eatery' && FURNITURE_BY_ID[f.defId]?.kind === 'appliance')
      .map((f) => {
        const def = FURNITURE_BY_ID[f.defId];
        const tier = def?.tier ?? 'basic';
        const o = oldApps.get(f.id);
        const slots = o ? o.slots : new Array(TIERS[tier].slots).fill(null);
        return { id: f.id, family: def?.family ?? 'grill', tier, tile: { ...f.tile }, slots };
      });
    this.counter.resize(this.counterSlotCount());
    this.events.emit('collision', 'eatery');
  }

  // ------------------------------------------------------------ dispatch

  dispatch(cmd: Command): CommandResult {
    switch (cmd.t) {
      case 'move':
        this.moveInput = { x: cmd.x, y: cmd.y };
        return { ok: true };
      case 'interact':
        if (this.interactable && !this.interactable.hold) this.interactable.run();
        return { ok: true };
      case 'holdInteract':
        if (!cmd.held) this.player.holdE = 0;
        else this.player.holdE = Math.max(this.player.holdE, 0.0001);
        return { ok: true };
      case 'teleport':
        return this.teleport(cmd.district);
      case 'place':
        return this.place(cmd.defId, { x: cmd.x, y: cmd.y }, cmd.rot, true);
      case 'remove':
        return this.removeFurniture(cmd.furnitureId, true);
      case 'undo': {
        const inv = this.undoStack.pop();
        if (!inv) return { ok: false, msg: 'Nothing to undo' };
        if (inv.t === 'place') return this.place(inv.defId, { x: inv.x, y: inv.y }, inv.rot, false);
        if (inv.t === 'remove') return this.removeFurniture(inv.furnitureId, false);
        return { ok: false, msg: 'Nothing to undo' };
      }
      case 'customizeSession':
        this.customizeOpen = cmd.open;
        if (!cmd.open) this.undoStack = [];
        return { ok: true };
      case 'buyIngredient':
        return this.buyIngredient(cmd.id, cmd.qty);
      case 'stockCooler':
        return this.stockCooler();
      case 'buyShopItem':
        return this.buyShopItem(cmd.id, cmd.qty);
      case 'toggleMenuDish':
        return this.toggleMenu(cmd.dishId);
      case 'setPriceMult':
        this.priceMult = Math.max(0.8, Math.min(1.5, Math.round(cmd.value * 20) / 20));
        return { ok: true };
      case 'buyUpgrade':
        return this.buyUpgrade(cmd.id);
      case 'redeemCode':
        return this.redeem(cmd.code);
      case 'setTentColor': {
        const free = cmd.color === 'blue' || cmd.color === 'red';
        if (!free && !this.unlocked.includes(`tent_${cmd.color}`)) return { ok: false, msg: 'Buy this canopy in the Shop first' };
        this.tentColor = cmd.color;
        return { ok: true };
      }
      case 'applyCounterSkin': {
        if (cmd.id !== 'counter_basic' && (this.inventory[cmd.id] ?? 0) <= 0) return { ok: false, msg: 'You do not own that counter' };
        this.counterSkin = cmd.id;
        this.events.emit('sfx', 'place');
        return { ok: true };
      }
      case 'applyTableTop':
        return this.applyTableTop(cmd.tableId, cmd.topId);
      case 'setApron':
        this.apron = cmd.color;
        return { ok: true };
      case 'setHat':
        this.hat = cmd.hat;
        return { ok: true };
      case 'sleep':
      case 'skipToOpening':
        if (this.clock.phase !== 'PREP') return { ok: false, msg: 'You can only skip ahead before 18:00' };
        this.clock.t = hourToT(18) - 0.001;
        this.events.emit('sfx', 'whoosh');
        return { ok: true, msg: 'Skipped ahead to 18:00' };
      case 'ackDaySummary':
        return this.startNextDay();
      case 'setSettings':
        this.settings = { ...this.settings, ...cmd.settings };
        return { ok: true };
      case 'markIndexSeen':
        return { ok: true };
    }
  }

  private fail(msg: string, sfx = true): CommandResult {
    if (sfx) this.events.emit('sfx', 'error');
    this.warnings.push('info', msg, this.time, { cooldown: 1 });
    return { ok: false, msg };
  }

  private teleport(to: DistrictId): CommandResult {
    if (to === this.player.district) return { ok: true };
    if (this.player.carrying.length > 0 && to !== 'eatery') {
      // Plates go back to the counter if there is room; otherwise keep them.
    }
    this.player.district = to;
    const a = this.districts[to].arrival;
    this.player.pos = { ...a };
    this.player.prev = { ...a };
    this.player.dir = to === 'eatery' ? 0 : 2;
    this.interactable = null;
    this.ambient.reset(this.districts[to], this.clock.crowdDensity());
    this.events.emit('teleported', to);
    this.events.emit('sfx', 'whoosh');
    return { ok: true };
  }

  place(defId: string, tile: Vec2, rot: 0 | 1 | 2 | 3, record: boolean): CommandResult {
    if ((this.inventory[defId] ?? 0) <= 0) return this.fail('None left in inventory');
    const res = checkPlacement(this.placementCtx(), defId, tile, rot);
    if (!res.ok) return this.fail(res.reason);
    const f: Furniture = { id: this.furnSeq++, defId, district: 'eatery', tile: { ...tile }, rot };
    this.furniture.push(f);
    this.inventory[defId] = (this.inventory[defId] ?? 0) - 1;
    if (record && this.customizeOpen) this.undoStack.push({ t: 'remove', furnitureId: f.id });
    this.refreshFurniture();
    this.events.emit('sfx', 'place');
    this.events.emit('particles', { kind: 'dust', x: tile.x + 0.5, y: tile.y + 0.8, n: 8 });
    return { ok: true };
  }

  removeFurniture(id: number, record: boolean): CommandResult {
    const f = this.furniture.find((x) => x.id === id);
    if (!f) return this.fail('Nothing to remove');
    const busy = new Set(this.appliances.filter((a) => a.slots.some((s) => s !== null)).map((a) => a.id));
    const reserved = new Set(this.seats.filter((s) => s.reservedBy !== null || s.clearAt > this.time).map((s) => s.id));
    const res = checkRemoval(this.placementCtx(), f, busy, reserved);
    if (!res.ok) return this.fail(res.reason);
    this.furniture = this.furniture.filter((x) => x !== f);
    this.inventory[f.defId] = (this.inventory[f.defId] ?? 0) + 1;
    if (f.skin) this.inventory[f.skin] = (this.inventory[f.skin] ?? 0) + 1;
    if (record && this.customizeOpen) this.undoStack.push({ t: 'place', defId: f.defId, x: f.tile.x, y: f.tile.y, rot: f.rot });
    this.refreshFurniture();
    this.events.emit('sfx', 'pickup');
    return { ok: true };
  }

  furnitureAtTile(x: number, y: number): Furniture | undefined {
    return furnitureAt(this.placementCtx(), x, y);
  }

  private applyTableTop(tableId: number, topId: string | null): CommandResult {
    const t = this.furniture.find((f) => f.id === tableId);
    if (!t) return this.fail('No table');
    if (topId && (this.inventory[topId] ?? 0) <= 0) return this.fail('You have none of that table top');
    if (t.skin) this.inventory[t.skin] = (this.inventory[t.skin] ?? 0) + 1;
    t.skin = topId ?? undefined;
    if (topId) this.inventory[topId] = (this.inventory[topId] ?? 0) - 1;
    this.events.emit('sfx', 'place');
    return { ok: true };
  }

  private buyIngredient(id: string, qty: number): CommandResult {
    const ing = INGREDIENT_BY_ID[id];
    if (!ing || qty <= 0) return this.fail('Unknown ingredient');
    const have = this.basket[id] ?? 0;
    const n = Math.min(qty, MAX_STACK - have);
    if (n <= 0) return this.fail('That stack is full (99)');
    const cost = ing.price * n;
    if (this.cash < cost) return this.fail('Not enough cash');
    this.cash -= cost;
    this.basket[id] = have + n;
    this.events.emit('sfx', 'coin');
    return { ok: true, msg: `Bought ${n} ${ing.name}` };
  }

  private stockCooler(): CommandResult {
    let room = this.coolerCap() - this.coolerUsed();
    if (room <= 0) return this.fail('The cooler is full!');
    let moved = 0;
    for (const [id, n] of Object.entries(this.basket)) {
      const take = Math.min(n, room, MAX_STACK - (this.cooler[id] ?? 0));
      if (take <= 0) continue;
      this.cooler[id] = (this.cooler[id] ?? 0) + take;
      this.basket[id] = n - take;
      if ((this.basket[id] ?? 0) <= 0) delete this.basket[id];
      room -= take;
      moved += take;
    }
    if (moved === 0) return this.fail('Nothing to stock. Buy ingredients at the Merkado.');
    this.events.emit('sfx', 'place');
    this.warnings.push('green', `Stocked ${moved} items in the cooler`, this.time, { duration: 2.5 });
    return { ok: true };
  }

  private buyShopItem(id: string, qty: number): CommandResult {
    const def = FURNITURE_BY_ID[id];
    if (!def) return this.fail('Unknown item');
    const stock = this.shopStock[id] ?? 0;
    if (stock < qty) return this.fail('Sold out! Wait for the restock.');
    if (def.kind === 'tent' && this.unlocked.includes(id)) return this.fail('Already owned');
    const cost = def.price * qty;
    if (this.cash < cost) return this.fail('Not enough cash');
    this.cash -= cost;
    this.shopStock[id] = stock - qty;
    if (def.kind === 'tent') this.unlocked.push(id);
    else this.inventory[id] = (this.inventory[id] ?? 0) + qty;
    this.events.emit('sfx', 'coin');
    return { ok: true, msg: `Bought ${def.name}` };
  }

  private toggleMenu(dishId: string): CommandResult {
    const d = DISH_BY_ID[dishId];
    if (!d) return this.fail('Unknown dish');
    const i = this.menu.indexOf(dishId);
    if (i >= 0) {
      this.menu.splice(i, 1);
      return { ok: true };
    }
    if (d.level > this.level) return this.fail(`Unlocks at level ${d.level}`);
    if (this.menu.length >= menuSlots(this.level)) return this.fail('Menu is full: remove a dish first');
    this.menu.push(dishId);
    this.events.emit('sfx', 'click');
    return { ok: true };
  }

  private buyUpgrade(id: string): CommandResult {
    const u = UPGRADE_BY_ID[id];
    if (!u) return this.fail('Unknown upgrade');
    const lvl = this.upgrades[id] ?? 0;
    const next = u.levels[lvl];
    if (!next) return this.fail('Already maxed');
    if (this.cash < next.cash) return this.fail('Not enough cash');
    for (const [m, n] of Object.entries(next.materials))
      if ((this.inventory[m] ?? 0) < n) return this.fail(`Need ${n} ${FURNITURE_BY_ID[m]?.name ?? m}`);
    this.cash -= next.cash;
    for (const [m, n] of Object.entries(next.materials)) this.inventory[m] = (this.inventory[m] ?? 0) - n;
    this.upgrades[id] = lvl + 1;
    this.refreshFurniture();
    this.events.emit('sfx', 'chime');
    this.warnings.push('green', `${u.name} upgraded!`, this.time);
    return { ok: true };
  }

  private redeem(raw: string): CommandResult {
    const code = normalizeCode(raw);
    const r = CODES[code];
    if (!r) return { ok: false, msg: 'Invalid code. Check the spelling and try again.' };
    if (this.codesRedeemed.includes(code)) return { ok: false, msg: 'You already redeemed that code.' };
    this.codesRedeemed.push(code);
    if (r.cash) this.cash += r.cash;
    if (r.items) for (const [k, n] of Object.entries(r.items)) this.inventory[k] = (this.inventory[k] ?? 0) + n;
    this.events.emit('sfx', 'coin');
    this.warnings.push('green', `Code redeemed: ${r.label}`, this.time);
    return { ok: true, msg: `Redeemed: ${r.label}` };
  }

  restock(announce: boolean): void {
    const r = new Rng(hash(this.shopSeed, `restock:${this.restockCount++}`));
    const ranges: Record<Rarity, [number, number]> = { classic: [6, 12], common: [3, 8], rare: [1, 4], epic: [0, 2], legendary: [0, 1] };
    this.shopStock = {};
    for (const f of FURNITURE) {
      const [a, b] = ranges[f.rarity];
      this.shopStock[f.id] = f.kind === 'tent' ? 1 : f.kind === 'material' ? r.int(a + 6, b + 14) : r.int(a, b);
    }
    // Starter essentials are always available.
    for (const id of ['grill_basic', 'kawali_basic', 'stool', 'table_plastic'])
      this.shopStock[id] = Math.max(this.shopStock[id] ?? 0, 2);
    if (announce) {
      this.warnings.push('green', 'Shop has Restocked!', this.time);
      this.events.emit('sfx', 'chime');
    }
  }

  // ------------------------------------------------------------ customers

  private spawnCustomer(forceSimple = false): void {
    const e = this.districts.eatery.eatery;
    if (!e) return;
    const r = this.spawnRng;
    const rarity: Rarity = forceSimple ? 'classic' : rollRarity(r, this.stars);
    const types = CUSTOMER_TYPES.filter((t) => t.rarity === rarity);
    const type = r.pick(types.length ? types : CUSTOMER_TYPES);
    const first = r.pick(FIRST_NAMES);
    const title = r.pick(isFeminine(first) ? TITLES_F : TITLES_M);
    const name = title ? `${title} ${first}` : first;
    const def = RARITY[rarity];
    const orderable = this.orderableDishes();
    const n = r.int(def.dishes[0], def.dishes[1]);
    const dishes: string[] = [];
    const pool = forceSimple && orderable.includes('sinugba_baboy') ? ['sinugba_baboy'] : orderable;
    for (let i = 0; i < n && pool.length; i++) dishes.push(r.pick(pool));
    const fromTop = r.chance(0.5);
    const startX = r.range(26.2, 29.8);
    const pos = { x: startX, y: fromTop ? -0.4 : 29.9 };
    const c: Customer = {
      id: this.custSeq++,
      name,
      rarity,
      typeId: type.id,
      state: 'spawned',
      pos,
      prev: { ...pos },
      path: [],
      pathPending: false,
      patience: 1,
      patienceMax: 1,
      orderDishIds: dishes,
      ticketIds: [],
      servedTicketIds: [],
      isSneaky: !forceSimple && r.chance(0.03),
      spendMult: def.spendMult,
      variant: hashString(name) % 24,
      dir: fromTop ? 0 : 2,
      walkPhase: 0,
      stateTime: 0,
      queueTime: 0,
      speed: 2.6,
      exitY: fromTop ? 29 : 0,
      farTimer: 0,
      confrontProgress: 0,
      orderedAt: 0,
      seatedAt: 0,
      paid: 0,
      waitStart: 0,
      alert: false,
      eatFor: 10,
    };
    this.customers.push(c);
  }

  /** Patience ran out: cancel tickets, lose ingredients, red warning. */
  runAway(c: Customer): void {
    for (const id of c.ticketIds) {
      const t = this.ticketById(id);
      if (!t || !isActive(t)) continue;
      this.releaseTicket(t);
      transition(t, 'cancelled');
    }
    const seat = this.seatById(c.seatId);
    if (seat && seat.reservedBy === c.id) seat.reservedBy = null;
    this.removeFromQueue(c.id);
    c.state = 'ran_away';
    c.stateTime = 0;
    c.path = [];
    c.goal = undefined;
    c.pathPending = false;
    c.bubble = { text: '😠', until: this.time + 3 };
    this.dayStats.ranAway++;
    this.warnings.push('red', 'A customer ran away without paying!', this.time);
    this.events.emit('sfx', 'error');
  }

  /** Remove a ticket's plate from wherever it is (appliance, counter, hands). */
  private releaseTicket(t: Ticket): void {
    if (t.counterSlot !== undefined) this.counter.remove(t.id);
    if (t.applianceId !== undefined && t.applianceSlot !== undefined) {
      const a = this.appliances.find((x) => x.id === t.applianceId);
      if (a && a.slots[t.applianceSlot] === t.id) a.slots[t.applianceSlot] = null;
    }
    this.player.carrying = this.player.carrying.filter((id) => id !== t.id);
  }

  steal(c: Customer): void {
    const seat = this.seatById(c.seatId);
    if (seat && seat.reservedBy === c.id) seat.reservedBy = null;
    c.state = 'thief_fleeing';
    c.stateTime = 0;
    c.path = [];
    c.goal = undefined;
    c.pathPending = false;
    c.bubble = { text: '💨', until: this.time + 3 };
    this.dayStats.stolen++;
    this.warnings.push('red', 'Customer stole items and ran off without paying.', this.time);
    this.events.emit('shake', 0.8);
    this.events.emit('sfx', 'error');
  }

  pay(c: Customer): void {
    let total = 0;
    let tips = 0;
    for (const id of c.servedTicketIds) {
      const t = this.ticketById(id);
      const dish = t ? DISH_BY_ID[t.dishId] : undefined;
      if (!t || !dish) continue;
      const sale = salePrice(dish.basePrice, this.priceMult, c.spendMult);
      const tip = tipAmount(sale, t.servedPatience ?? 0.5, t.quality, (t.servedAt ?? 0) > t.warmUntil, c.rarity);
      total += sale + tip;
      tips += tip;
    }
    c.paid = total;
    c.exitY = this.rng.chance(0.5) ? 0 : 29;
    this.cash += total;
    this.todayGross += total;
    this.lifetimeEarnings += total;
    this.dayStats.served++;
    this.dayStats.gross += total;
    this.dayStats.tips += tips;
    if (!this.dayStats.bestCustomer || total > this.dayStats.bestCustomer.paid)
      this.dayStats.bestCustomer = { name: c.name, rarity: c.rarity, paid: total };
    this.events.emit('popup', { x: c.pos.x, y: c.pos.y - 1.2, text: `+${formatCash(total)}`, color: '#FFD23D' });
    this.events.emit('particles', { kind: 'coins', x: c.pos.x, y: c.pos.y - 0.6, n: 10 });
    this.events.emit('sfx', 'coin');
    c.bubble = { text: c.paid > 0 && tips > 0 ? BUBBLES.yum : 'Salamat!', until: this.time + 2 };
    this.gainXp(RARITY[c.rarity].xp + (c.rarity === 'legendary' ? 40 : 0));
    if (!this.index.customers.includes(c.typeId)) {
      this.index.customers.push(c.typeId);
      this.gainXp(15);
      this.warnings.push('green', 'New customer type in your Index!', this.time, { duration: 3 });
    }
    const seat = this.seatById(c.seatId);
    if (seat) {
      const first = c.orderDishIds[0];
      seat.plate = first ? DISH_BY_ID[first]?.emoji : undefined;
      seat.clearAt = this.time + 4;
      seat.reservedBy = null;
    }
    if (this.tutorialStep === 5) this.advanceTutorial();
  }

  despawn(c: Customer): void {
    this.paths.cancel(c.id);
    this.removeFromQueue(c.id);
    const seat = this.seatById(c.seatId);
    if (seat && seat.reservedBy === c.id) seat.reservedBy = null;
    this.customers = this.customers.filter((x) => x !== c);
    // Forget finished tickets of this customer.
    const ids = new Set(c.ticketIds);
    this.tickets = this.tickets.filter((t) => !ids.has(t.id) || isActive(t));
  }

  gainXp(n: number): void {
    const r = applyXp(this.level, this.xp, n);
    this.level = r.level;
    this.xp = r.xp;
    this.dayStats.xpGained += n;
    if (r.levelsGained > 0) {
      this.warnings.push('green', `Level up! You are now level ${this.level}. New dishes may be unlocked.`, this.time);
      this.events.emit('sfx', 'chime');
      this.events.emit('particles', { kind: 'confetti', x: this.player.pos.x, y: this.player.pos.y - 1, n: 30 });
    }
  }

  // ------------------------------------------------------------ player actions

  private pickUp(t: Ticket): void {
    if (this.player.carrying.length >= 2) {
      this.fail('Your hands are full!');
      return;
    }
    if (!transition(t, 'carried')) return;
    this.counter.remove(t.id);
    t.counterSlot = undefined;
    this.player.carrying.push(t.id);
    this.events.emit('sfx', 'pickup');
  }

  private serve(c: Customer): void {
    const mine = new Set(c.ticketIds);
    const tid = this.player.carrying.find((id) => mine.has(id));
    if (tid === undefined) {
      this.fail('Wrong order!');
      return;
    }
    const t = this.ticketById(tid);
    if (!t) return;
    t.quality = qualityAt(t, this.time);
    t.servedPatience = patienceFrac(c);
    t.servedAt = this.time;
    if (!transition(t, 'served')) return;
    this.player.carrying = this.player.carrying.filter((id) => id !== tid);
    c.servedTicketIds.push(tid);
    c.alert = false;
    this.events.emit('sfx', 'pickup');
    if (!this.index.dishes.includes(t.dishId)) {
      this.index.dishes.push(t.dishId);
      this.gainXp(10);
    }
    if (c.rarity === 'epic' || c.rarity === 'legendary') {
      this.events.emit('particles', { kind: 'confetti', x: c.pos.x, y: c.pos.y - 1, n: 40 });
      this.events.emit('sfx', 'confetti');
    }
  }

  private confront(c: Customer): void {
    c.isSneaky = false;
    c.farTimer = 0;
    c.bubble = { text: BUBBLES.sorry, until: this.time + 2.5 };
    this.gainXp(8);
    this.warnings.push('yellow', `You caught ${c.name} looking shifty. They will pay.`, this.time);
  }

  /** Find the nearest interactable within range in the facing direction. */
  private findInteractable(): Interactable | null {
    const p = this.player;
    const d = this.districts[p.district];
    const cands: Interactable[] = [];
    const add = (x: number, y: number, label: string, run: () => void, hold = false) => cands.push({ x, y, label, run, hold });
    if (p.district === 'eatery' && d.eatery) {
      const e = d.eatery;
      // Counter slots.
      this.counter.slots.forEach((tid, i) => {
        const tile = e.counterSlots[i];
        if (!tile) return;
        if (tid === null) return;
        const t = this.ticketById(tid);
        if (!t) return;
        const c = this.customerById(t.customerId);
        const dish = DISH_BY_ID[t.dishId];
        add(tile.x + 0.5, tile.y + 0.5, `[E] Pick Up ${dish?.emoji ?? ''} Seat ${this.seatNumber(t.seatId)}${c ? ` · ${c.name}` : ''}`, () => this.pickUp(t));
      });
      // Seated customers.
      for (const c of this.customers) {
        if (c.state === 'seated_waiting' && p.carrying.length > 0) add(c.pos.x, c.pos.y, `[E] Serve ${c.name}`, () => this.serve(c));
        if (c.state === 'eating' && c.isSneaky)
          add(c.pos.x, c.pos.y, '[Hold E] Confront', () => this.confront(c), true);
      }
      // Appliances.
      for (const a of this.appliances) {
        const busy = a.slots.some((s) => s !== null);
        if (busy) add(a.tile.x + 0.5, a.tile.y + 0.5, '[E] Check food', () => this.fail('Wait for the food to be cooked!'));
      }
      // Cooler.
      const basketN = Object.values(this.basket).reduce((a, b) => a + b, 0);
      add(e.cooler.x + 0.5, e.cooler.y - 0.3, basketN > 0 ? `[E] Stock Cooler (${basketN})` : `[E] Cooler ${this.coolerUsed()}/${this.coolerCap()}`, () =>
        basketN > 0 ? this.stockCooler() : this.fail('Buy ingredients at the Merkado, then stock them here.', false),
      );
      // Tables.
      for (const f of this.furniture) {
        if (FURNITURE_BY_ID[f.defId]?.kind !== 'table') continue;
        const fp = FURNITURE_BY_ID[f.defId];
        const w = f.rot % 2 ? (fp?.h ?? 1) : (fp?.w ?? 1);
        const h = f.rot % 2 ? (fp?.w ?? 1) : (fp?.h ?? 1);
        add(f.tile.x + w / 2, f.tile.y + h / 2, '[E] Table Customize', () => {
          this.panelTable = f.id;
          this.events.emit('panel', { id: 'tablecustomize', data: String(f.id) });
        });
      }
    } else {
      for (const a of d.anchors) {
        if (a.kind === 'stall') add(a.x + 0.5, a.y + 0.5, `[E] Buy · ${a.label}`, () => this.events.emit('panel', { id: 'stall', data: a.data }));
        if (a.kind === 'section') add(a.x + 0.5, a.y + 0.5, `[E] Browse ${a.label}`, () => this.events.emit('panel', { id: 'shop', data: a.data }));
        if (a.kind === 'chest') add(a.x + 0.5, a.y + 0.5, '[E] Storage', () => this.events.emit('panel', { id: 'storage' }));
        if (a.kind === 'wardrobe') add(a.x + 0.5, a.y + 0.5, '[E] Wardrobe', () => this.events.emit('panel', { id: 'wardrobe' }));
        if (a.kind === 'bed')
          add(a.x + 0.5, a.y + 0.5, this.clock.phase === 'PREP' ? '[E] Sleep until 18:00' : '[E] Bed (only before 18:00)', () => {
            const r = this.dispatch({ t: 'sleep' });
            if (!r.ok) this.fail(r.msg);
          });
      }
    }
    let best: Interactable | null = null;
    let bestScore = Infinity;
    const px = p.pos.x;
    const py = p.pos.y;
    for (const c of cands) {
      const dx = c.x - px;
      const dy = c.y - py;
      const dist = Math.hypot(dx, dy);
      const range = c.label.startsWith('[E] Serve') || c.label.startsWith('[Hold') ? INTERACT_RANGE + 0.5 : INTERACT_RANGE + 0.3;
      if (dist > range) continue;
      const dot = dist > 0.01 ? (dx * p.facing.x + dy * p.facing.y) / dist : 1;
      if (dist > 0.7 && dot < 0.1) continue;
      // Prefer serve/pick-up over passive prompts.
      const pri = c.label.includes('Serve') || c.label.includes('Pick Up') || c.label.includes('Confront') ? -0.6 : 0;
      const score = dist - dot * 0.3 + pri;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  // ------------------------------------------------------------ tutorial

  advanceTutorial(): void {
    if (this.tutorialStep >= 6) return;
    this.tutorialStep++;
    this.events.emit('sfx', 'chime');
    if (this.tutorialStep === 6) {
      this.cash += TUTORIAL_REWARD;
      this.warnings.push('green', `Tutorial complete! +${formatCash(TUTORIAL_REWARD)}. Codes unlocked (ticket button, top right).`, this.time, { duration: 6 });
    }
  }

  private checkTutorial(): void {
    switch (this.tutorialStep) {
      case 1:
        if (this.seats.length >= 1) this.advanceTutorial();
        break;
      case 2:
        if (this.appliances.some((a) => a.family === 'grill')) this.advanceTutorial();
        break;
      case 3:
        if (this.coolerUsed() > 0) this.advanceTutorial();
        break;
      case 4:
        if (this.orderableDishes().length > 0) this.advanceTutorial();
        break;
    }
    // Walking onto a pad during the first tutorial steps opens Customize.
    if ((this.tutorialStep === 1 || this.tutorialStep === 2) && !this.customizeOpen && this.player.district === 'eatery') {
      const d = this.districts.eatery;
      const tx = Math.floor(this.player.pos.x);
      const ty = Math.floor(this.player.pos.y);
      const onPad =
        this.tutorialStep === 1
          ? d.buildable[idx(d, tx, ty)] === 1 && ty >= 14 && ty <= 19
          : (d.eatery?.pads.slice(0, 6).some((p) => Math.abs(p.x - tx) + Math.abs(p.y - ty) <= 1) ?? false);
      if (onPad && this.tutorialPadHint !== this.tutorialStep) {
        this.tutorialPadHint = this.tutorialStep;
        this.events.emit('customize', true);
      }
    }
  }

  // ------------------------------------------------------------ update

  update(dt: number): void {
    if (this.summary) return; // day over, waiting for the summary to be closed
    this.time += dt;
    const prevT = this.clock.t;
    this.clock.t += dt;
    // Tutorial: the first evening waits at 17:59 until the stall can actually serve
    // (steps 1-4), so a new player is never charged the stall fee for an unready day.
    const hold = hourToT(18) - 0.5;
    if (this.tutorialStep < 5 && prevT <= hold && this.clock.t > hold) {
      this.clock.t = hold;
      if (!this.tutorialHoldNoted) {
        this.tutorialHoldNoted = true;
        this.warnings.push('green', 'The market waits for you: finish setting up your stall to open at 18:00.', this.time, { duration: 6 });
      }
    }
    this.clockEvents(prevT);
    if (this.summary) return;

    this.updatePlayer(dt);

    // Spawning (SERVICE only).
    if (this.clock.phase === 'SERVICE') {
      const cap = liveCap(this.seats.length);
      if (!this.firstSpawnDone && this.orderableDishes().length > 0) {
        this.firstSpawnDone = true;
        this.spawnCustomer(this.tutorialStep <= 5);
        this.nextSpawnAt = this.time + 6;
      } else if (this.time >= this.nextSpawnAt) {
        const live = this.customers.filter((c) => c.state !== 'leaving' && c.state !== 'ran_away' && c.state !== 'thief_fleeing').length;
        if (live < cap) this.spawnCustomer();
        this.nextSpawnAt = this.time + nextInterval(this.spawnRng, this.stars, this.clock.isRush(), this.upgrades.signage ?? 0) / shelterBoost(this.rain());
      }
    }

    this.paths.update();
    for (const c of [...this.customers]) updateCustomer(this, c, dt);
    separate(this, dt);

    kitchenTick(
      {
        now: this.time,
        tickets: this.tickets,
        appliances: this.appliances,
        cooler: this.cooler,
        counter: this.counter,
        patienceFrac: (id) => {
          const c = this.customerById(id);
          return c ? patienceFrac(c) : 1;
        },
        emit: (ev) => {
          if (ev.type === 'blocked') {
            const name = INGREDIENT_BY_ID[ev.ingredient]?.name ?? ev.ingredient;
            this.warnings.push('red', `Out of ${name}! Visit the Merkado.`, this.time, { key: `out:${ev.ingredient}`, cooldown: 12 });
          } else if (ev.type === 'held') {
            this.warnings.push('red', 'Counter is full!', this.time, { key: 'counterfull', cooldown: 15 });
          } else if (ev.type === 'done') {
            this.events.emit('sfx', 'bell');
          } else if (ev.type === 'started') {
            if (ev.appliance.family === 'grill' || ev.appliance.family === 'kawali') this.events.emit('sfx', 'sizzle');
          }
        },
      },
      dt,
    );

    // Seats clear 4 s after a meal.
    for (const s of this.seats) if (s.plate && s.clearAt <= this.time) s.plate = undefined;

    // Ambient life in the viewed district.
    this.ambient.rain = this.rain();
    this.ambient.update(this.districts[this.player.district], dt, this.clock.crowdDensity(), this.player.pos, this.time);
    if (this.ambient.honks > 0) {
      this.ambient.honks = 0;
      if (this.player.district === 'grocery' && this.player.pos.y > 85) this.events.emit('sfx', 'honk');
    }

    // Shop restock every 5 minutes.
    this.restockTimer -= dt;
    if (this.restockTimer <= 0) {
      this.restockTimer = RESTOCK_PERIOD;
      this.restock(true);
    }

    this.checkTutorial();
    this.warnings.update(this.time);
  }

  private clockEvents(prevT: number): void {
    const c = this.clock;
    if (c.crossed(prevT, 17)) this.warnings.push('yellow', '[System] The tents and neon are lighting up.', this.time);
    if (c.crossed(prevT, 18)) {
      const open = this.settings.language === 'ceb' ? '[System] Abli na ang Merkado!' : '[System] Merkado is open!';
      this.warnings.push('yellow', open, this.time, { duration: 5 });
      this.events.emit('sfx', 'chime');
      this.nextSpawnAt = this.time + 2;
    }
    if (c.crossed(prevT, 22.5)) this.warnings.push('yellow', '[System] Restaurant closes in 1 minute!', this.time, { duration: 6 });
    if (c.crossed(prevT, 23)) this.warnings.push('yellow', '[System] Closing time: no new customers. Finish your orders!', this.time, { duration: 5 });
    if (c.t >= DAY_LENGTH) this.endDay();
  }

  private updatePlayer(dt: number): void {
    const p = this.player;
    p.prev.x = p.pos.x;
    p.prev.y = p.pos.y;
    const mx = this.moveInput.x;
    const my = this.moveInput.y;
    const len = Math.hypot(mx, my);
    p.moving = len > 0.05;
    if (p.moving) {
      const d = this.districts[p.district];
      moveCircle(d, p.pos, mx * PLAYER_SPEED * dt, my * PLAYER_SPEED * dt, 0.3);
      p.dir = dirFromVec(mx, my, p.dir);
      p.facing = DIRS[p.dir] ?? { x: 0, y: 1 };
      p.walkPhase += dt * 12;
    }
    this.interactable = this.findInteractable();
    // Hold-to-confront.
    if (p.holdE > 0) {
      p.holdE += dt;
      const it = this.interactable;
      if (it?.hold) {
        const c = this.customers.find((x) => x.state === 'eating' && x.isSneaky && Math.hypot(x.pos.x - it.x, x.pos.y - it.y) < 0.01);
        if (c) {
          c.confrontProgress += dt;
          if (c.confrontProgress >= 1) it.run();
        }
      }
    }
  }

  private endDay(): void {
    // Remaining customers leave; open tickets are dropped.
    for (const c of this.customers) for (const id of c.ticketIds) {
      const t = this.ticketById(id);
      if (t && isActive(t)) {
        this.releaseTicket(t);
        transition(t, 'cancelled');
      }
    }
    this.customers = [];
    this.tickets = [];
    this.queue = [];
    this.player.carrying = [];
    for (const a of this.appliances) a.slots.fill(null);
    this.counter.slots.fill(null);
    for (const s of this.seats) {
      s.reservedBy = null;
      s.clearAt = 0;
      s.plate = undefined;
    }
    const before = this.stars;
    const after = computeStars(before, this.dayStats);
    this.cash -= STALL_FEE;
    this.summary = {
      day: this.clock.day,
      stats: { ...this.dayStats },
      fee: STALL_FEE,
      net: this.dayStats.gross - STALL_FEE,
      starsBefore: before,
      starsAfter: after,
    };
    this.stars = after;
    this.clock.t = DAY_LENGTH;
    this.events.emit('panel', { id: 'summary' });
    this.events.emit('dayEnd', null);
  }

  private startNextDay(): CommandResult {
    if (!this.summary) return { ok: false, msg: 'Day not over' };
    this.summary = null;
    this.clock.day++;
    this.clock.t = 0;
    this.weather = weatherForDay(this.seed, this.clock.day);
    this.yesterdayGross = this.todayGross;
    this.todayGross = 0;
    this.dayStats = emptyDayStats();
    this.firstSpawnDone = false;
    this.events.emit('sfx', 'chime');
    return { ok: true };
  }

  // ------------------------------------------------------------ save / snapshot

  /** Serialize. While the day summary is open, the save already describes the next day. */
  toSave(): SaveV1 {
    const ended = this.summary !== null;
    return {
      version: 1,
      seed: this.seed,
      cash: this.cash,
      xp: this.xp,
      level: this.level,
      day: ended ? this.clock.day + 1 : this.clock.day,
      inventory: { ...this.inventory },
      furniture: this.furniture.map((f) => ({ ...f, tile: { ...f.tile } })),
      menu: [...this.menu],
      priceMult: this.priceMult,
      unlocked: [...this.unlocked],
      codesRedeemed: [...this.codesRedeemed],
      tutorialStep: this.tutorialStep,
      tentColor: this.tentColor,
      index: { dishes: [...this.index.dishes], customers: [...this.index.customers] },
      settings: { ...this.settings },
      stars: this.stars,
      cooler: { ...this.cooler },
      basket: { ...this.basket },
      upgrades: { ...this.upgrades },
      counterSkin: this.counterSkin,
      apron: this.apron,
      hat: this.hat,
      lifetimeEarnings: this.lifetimeEarnings,
      yesterdayGross: ended ? this.todayGross : this.yesterdayGross,
      todayGross: ended ? 0 : this.todayGross,
      clockT: ended ? 0 : this.clock.t,
      shopStock: { ...this.shopStock },
      shopSeed: this.shopSeed,
      dayStats: ended ? emptyDayStats() : { ...this.dayStats, bestCustomer: this.dayStats.bestCustomer ? { ...this.dayStats.bestCustomer } : undefined },
    };
  }

  ticketLabel(t: Ticket): string {
    switch (t.state) {
      case 'ordered':
      case 'queued_for_cooking':
        return t.waitingFor ? `Waiting for ${FAMILY_NAMES[t.waitingFor]}` : 'Queued';
      case 'blocked_no_stock':
        return `Out of ${INGREDIENT_BY_ID[t.missing ?? '']?.name.toLowerCase() ?? 'stock'}`;
      case 'cooking':
        return `Cooking ${Math.floor(t.cookProgress * 100)}%`;
      case 'held_at_appliance':
        return 'Counter full!';
      case 'on_counter':
        return `On counter slot ${(t.counterSlot ?? 0) + 1}!`;
      case 'carried':
        return 'In your hands';
      case 'served':
        return 'Served';
      case 'cancelled':
        return 'Cancelled';
    }
  }

  snapshot(): Snapshot {
    const tickets: TicketView[] = this.tickets
      .filter((t) => isActive(t))
      .map((t) => {
        const c = this.customerById(t.customerId);
        const dish = DISH_BY_ID[t.dishId];
        return {
          id: t.id,
          emoji: dish?.emoji ?? '?',
          dish: dish?.name ?? t.dishId,
          seat: this.seatNumber(t.seatId),
          name: c?.name ?? '?',
          rarity: c?.rarity ?? 'classic',
          patience: c ? patienceFrac(c) : 1,
          label: this.ticketLabel(t),
          state: t.state,
          customerId: t.customerId,
          progress: t.cookProgress,
        };
      });
    const pct = this.yesterdayGross > 0 ? ((this.todayGross - this.yesterdayGross) / this.yesterdayGross) * 100 : null;
    return {
      cash: this.cash,
      xp: this.xp,
      xpNext: xpForLevel(this.level),
      level: this.level,
      stars: this.stars,
      day: this.clock.day,
      clock: this.clock.label(),
      hour: this.clock.hour,
      phase: this.clock.phase,
      district: this.player.district,
      tutorialStep: this.tutorialStep,
      objective: this.tutorialStep <= 5 ? (TUTORIAL_TEXT[this.tutorialStep] ?? null) : null,
      tickets,
      toasts: [...this.warnings.toasts],
      carrying: this.player.carrying.map((id) => {
        const t = this.ticketById(id);
        const c = t ? this.customerById(t.customerId) : undefined;
        return { emoji: t ? (DISH_BY_ID[t.dishId]?.emoji ?? '?') : '?', seat: t ? this.seatNumber(t.seatId) : 0, name: c?.name ?? '' };
      }),
      inventory: { ...this.inventory },
      cooler: { ...this.cooler },
      coolerUsed: this.coolerUsed(),
      coolerCap: this.coolerCap(),
      basket: { ...this.basket },
      menu: [...this.menu],
      menuSlots: menuSlots(this.level),
      priceMult: this.priceMult,
      upgrades: { ...this.upgrades },
      unlocked: [...this.unlocked],
      codesRedeemed: [...this.codesRedeemed],
      tentColor: this.tentColor,
      counterSkin: this.counterSkin,
      apron: this.apron,
      hat: this.hat,
      shopStock: { ...this.shopStock },
      restockIn: Math.max(0, this.restockTimer),
      index: { dishes: [...this.index.dishes], customers: [...this.index.customers] },
      settings: { ...this.settings },
      dayStats: { ...this.dayStats },
      lifetimeEarnings: this.lifetimeEarnings,
      pctChange: pct,
      todayGross: this.todayGross,
      summary: this.summary,
      seats: this.seats.length,
      liveCustomers: this.customers.length,
      prompt: this.interactable?.label ?? null,
      padsUnlocked: this.padsUnlocked(),
      areas: this.areas(),
      orderable: this.orderableDishes(),
      ownedFamilies: [...this.ownedFamilies()],
      counterSlots: this.counter.slots.length,
      tables: this.furniture.filter((f) => FURNITURE_BY_ID[f.defId]?.kind === 'table').map((f) => ({ id: f.id, defId: f.defId, skin: f.skin })),
      panelTable: this.panelTable,
      weather: { kind: this.debugWeather ?? this.weather.kind, rain: this.rain(), festival: this.festival() },
    };
  }

  /** Rain intensity 0..1 right now. */
  rain(): number {
    if (this.debugWeather) return RAIN_STRENGTH[this.debugWeather];
    return rainAt(this.weather, this.clock.hour);
  }

  /** Is tonight a Sinulog festival night? */
  festival(): boolean {
    return this.debugFestival ?? isFestivalDay(this.clock.day);
  }

  /** Debug/test helper: spawn a customer now. */
  debugSpawn(): void {
    this.spawnCustomer();
  }
}

