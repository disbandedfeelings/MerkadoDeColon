// Auto kitchen: replaces any staff/co-op logic. Runs every simulation tick.
import type { ApplianceFamily, Ticket } from '../types';
import { DISH_BY_ID } from '../data/dishes';
import { TIERS } from '../data/furniture';
import type { ApplianceRT } from './entities';
import { Counter } from './counter';
import { qualityAt, transition } from './orders';

export type KitchenEvent =
  | { type: 'started'; ticket: Ticket; appliance: ApplianceRT }
  | { type: 'done'; ticket: Ticket; slot: number }
  | { type: 'held'; ticket: Ticket }
  | { type: 'blocked'; ticket: Ticket; ingredient: string }
  | { type: 'waiting'; ticket: Ticket; family: ApplianceFamily };

export interface KitchenCtx {
  now: number;
  tickets: Ticket[];
  appliances: ApplianceRT[];
  cooler: Record<string, number>;
  counter: Counter;
  patienceFrac: (customerId: number) => number;
  emit?: (e: KitchenEvent) => void;
}

export const URGENT_PATIENCE = 0.3;

/** Order queued tickets: urgent (patience < 30%) first, then FIFO by createdAt. */
export function scheduleOrder(tickets: Ticket[], patienceFrac: (id: number) => number): Ticket[] {
  return tickets.slice().sort((a, b) => {
    const ua = patienceFrac(a.customerId) < URGENT_PATIENCE ? 0 : 1;
    const ub = patienceFrac(b.customerId) < URGENT_PATIENCE ? 0 : 1;
    if (ua !== ub) return ua - ub;
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.id - b.id;
  });
}

function freeApplianceSlot(appliances: ApplianceRT[], family: ApplianceFamily): { app: ApplianceRT; slot: number } | null {
  // Prefer the fastest appliance with a free slot.
  const order: Record<string, number> = { deluxe: 0, standard: 1, basic: 2 };
  const list = appliances.filter((a) => a.family === family).sort((a, b) => (order[a.tier] ?? 3) - (order[b.tier] ?? 3));
  for (const app of list) {
    const slot = app.slots.indexOf(null);
    if (slot >= 0) return { app, slot };
  }
  return null;
}

function missingIngredient(cooler: Record<string, number>, ingredients: string[]): string | null {
  const need: Record<string, number> = {};
  for (const i of ingredients) need[i] = (need[i] ?? 0) + 1;
  for (const [id, n] of Object.entries(need)) if ((cooler[id] ?? 0) < n) return id;
  return null;
}

function finish(ctx: KitchenCtx, t: Ticket, app: ApplianceRT): boolean {
  const slot = ctx.counter.lowestFree();
  if (slot < 0) return false;
  ctx.counter.slots[slot] = t.id;
  t.counterSlot = slot;
  const tier = TIERS[app.tier];
  t.warmUntil = ctx.now + tier.warm;
  t.decayMult = tier.decay;
  t.quality = 1;
  if (t.applianceSlot !== undefined) app.slots[t.applianceSlot] = null;
  t.applianceSlot = undefined;
  transition(t, 'on_counter');
  ctx.emit?.({ type: 'done', ticket: t, slot });
  return true;
}

export function kitchenTick(ctx: KitchenCtx, dt: number): void {
  const byId = new Map<number, ApplianceRT>();
  for (const a of ctx.appliances) byId.set(a.id, a);

  // Held tickets retry first (FIFO): the counter may have freed up.
  const held = ctx.tickets.filter((t) => t.state === 'held_at_appliance').sort((a, b) => a.createdAt - b.createdAt);
  for (const t of held) {
    const app = t.applianceId !== undefined ? byId.get(t.applianceId) : undefined;
    if (!app) continue;
    finish(ctx, t, app);
  }

  // Advance cooking.
  for (const t of ctx.tickets) {
    if (t.state !== 'cooking') continue;
    const app = t.applianceId !== undefined ? byId.get(t.applianceId) : undefined;
    const dish = DISH_BY_ID[t.dishId];
    if (!app || !dish) continue;
    t.cookProgress += (dt * TIERS[app.tier].speed) / dish.cookTime;
    if (t.cookProgress >= 1) {
      t.cookProgress = 1;
      if (!finish(ctx, t, app)) {
        transition(t, 'held_at_appliance');
        ctx.emit?.({ type: 'held', ticket: t });
      }
    }
  }

  // Schedule queued (and due blocked) tickets.
  const candidates = ctx.tickets.filter(
    (t) => t.state === 'queued_for_cooking' || (t.state === 'blocked_no_stock' && ctx.now >= t.recheckAt),
  );
  for (const t of scheduleOrder(candidates, ctx.patienceFrac)) {
    const dish = DISH_BY_ID[t.dishId];
    if (!dish) continue;
    const free = freeApplianceSlot(ctx.appliances, dish.family);
    if (!free) {
      t.waitingFor = dish.family;
      if (t.state === 'blocked_no_stock') t.recheckAt = ctx.now + 1;
      ctx.emit?.({ type: 'waiting', ticket: t, family: dish.family });
      continue;
    }
    const miss = missingIngredient(ctx.cooler, dish.ingredients);
    if (miss) {
      if (t.state === 'queued_for_cooking') transition(t, 'blocked_no_stock');
      t.missing = miss;
      t.recheckAt = ctx.now + 1;
      ctx.emit?.({ type: 'blocked', ticket: t, ingredient: miss });
      continue; // never blocks other tickets
    }
    for (const ing of dish.ingredients) ctx.cooler[ing] = (ctx.cooler[ing] ?? 0) - 1;
    free.app.slots[free.slot] = t.id;
    t.applianceId = free.app.id;
    t.applianceSlot = free.slot;
    t.cookProgress = 0;
    t.waitingFor = undefined;
    t.missing = undefined;
    transition(t, 'cooking');
    ctx.emit?.({ type: 'started', ticket: t, appliance: free.app });
  }

  // Quality decay for finished food.
  for (const t of ctx.tickets) if (t.state === 'on_counter' || t.state === 'carried') t.quality = qualityAt(t, ctx.now);
}
