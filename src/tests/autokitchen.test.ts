import { beforeEach, describe, expect, it } from 'vitest';
import { kitchenTick, scheduleOrder, type KitchenCtx, type KitchenEvent } from '../sim/autokitchen';
import { Counter } from '../sim/counter';
import type { ApplianceRT } from '../sim/entities';
import { createTicket, resetTicketIds } from '../sim/orders';
import { DISH_BY_ID } from '../data/dishes';
import type { Ticket } from '../types';

function grill(id: number, tier: ApplianceRT['tier'] = 'basic'): ApplianceRT {
  const n = tier === 'basic' ? 1 : tier === 'standard' ? 2 : 3;
  return { id, family: 'grill', tier, tile: { x: 8, y: 7 }, slots: new Array(n).fill(null) };
}

function ctx(tickets: Ticket[], appliances: ApplianceRT[], cooler: Record<string, number>, counterSlots = 4, patience: Record<number, number> = {}): KitchenCtx & { events: KitchenEvent[] } {
  const events: KitchenEvent[] = [];
  return { now: 0, tickets, appliances, cooler, counter: new Counter(counterSlots), patienceFrac: (id) => patience[id] ?? 1, emit: (e) => events.push(e), events };
}

const PORK = { pork: 10, puso: 10, soy_vinegar_dip: 10 };

function run(c: KitchenCtx, seconds: number, dt = 1 / 60): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    c.now += dt;
    kitchenTick(c, dt);
  }
}

describe('autokitchen', () => {
  beforeEach(() => resetTicketIds(1));

  it('cooks a ticket, consumes ingredients, and plates it on the counter', () => {
    const t = createTicket(1, 1, 'sinugba_baboy', 0);
    const c = ctx([t], [grill(100)], { ...PORK });
    kitchenTick(c, 0);
    expect(t.state).toBe('cooking');
    expect(c.cooler.pork).toBe(9);
    run(c, DISH_BY_ID.sinugba_baboy!.cookTime + 0.1);
    expect(t.state).toBe('on_counter');
    expect(t.counterSlot).toBe(0);
    expect(c.counter.slots[0]).toBe(t.id);
    expect(c.appliances[0]!.slots[0]).toBeNull();
    expect(t.warmUntil).toBeGreaterThan(c.now);
  });

  it('missing stock blocks only that ticket', () => {
    const a = createTicket(1, 1, 'sinugba_baboy', 0);
    const b = createTicket(2, 2, 'siomai', 0); // steamer, has stock
    const steamer: ApplianceRT = { id: 101, family: 'steamer', tier: 'basic', tile: { x: 8, y: 9 }, slots: [null] };
    const c = ctx([a, b], [grill(100), steamer], { siomai: 5, chili_garlic: 5 });
    kitchenTick(c, 0);
    expect(a.state).toBe('blocked_no_stock');
    expect(a.missing).toBe('pork');
    expect(b.state).toBe('cooking');
    // Restock: the blocked ticket resumes on its next re-check.
    Object.assign(c.cooler, PORK);
    run(c, 1.1);
    expect(a.state).toBe('cooking');
  });

  it('urgent customers (patience < 30%) jump the FIFO queue', () => {
    const t1 = createTicket(1, 1, 'sinugba_baboy', 0);
    const t2 = createTicket(2, 2, 'sinugba_baboy', 1);
    const order = scheduleOrder([t1, t2], (id) => (id === 2 ? 0.1 : 0.9));
    expect(order[0]).toBe(t2);
    const c = ctx([t1, t2], [grill(100)], { ...PORK }, 4, { 2: 0.1, 1: 0.9 });
    kitchenTick(c, 0);
    expect(t2.state).toBe('cooking');
    expect(t1.state).toBe('queued_for_cooking');
    expect(t1.waitingFor).toBe('grill');
  });

  it('higher tiers cook faster and in parallel', () => {
    const ts = [createTicket(1, 1, 'sinugba_baboy', 0), createTicket(2, 2, 'sinugba_baboy', 0), createTicket(3, 3, 'sinugba_baboy', 0)];
    const c = ctx(ts, [grill(100, 'deluxe')], { ...PORK });
    run(c, DISH_BY_ID.sinugba_baboy!.cookTime / 1.8 + 0.1);
    expect(ts.every((t) => t.state === 'on_counter')).toBe(true);
    expect(ts[0]!.decayMult).toBe(0.5);
  });

  it('a full counter holds food at the appliance until a slot frees', () => {
    const t = createTicket(1, 1, 'sinugba_baboy', 0);
    const c = ctx([t], [grill(100)], { ...PORK }, 1);
    c.counter.slots[0] = 999;
    run(c, DISH_BY_ID.sinugba_baboy!.cookTime + 0.1);
    expect(t.state).toBe('held_at_appliance');
    expect(c.events.some((e) => e.type === 'held')).toBe(true);
    c.counter.slots[0] = null;
    kitchenTick(c, 1 / 60);
    expect(t.state).toBe('on_counter');
    expect(c.appliances[0]!.slots[0]).toBeNull();
  });
});
