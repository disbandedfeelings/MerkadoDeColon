import { beforeEach, describe, expect, it } from 'vitest';
import { TICKET_TRANSITIONS, canTransition, createTicket, isActive, isCold, qualityAt, resetTicketIds, transition } from '../sim/orders';
import { Counter } from '../sim/counter';
import type { TicketState } from '../types';

describe('orders', () => {
  beforeEach(() => resetTicketIds(1));

  it('new tickets go straight to the kitchen queue with unique ids', () => {
    const a = createTicket(1, 10, 'siomai', 0);
    const b = createTicket(1, 10, 'ngohiong', 0);
    expect(a.state).toBe('queued_for_cooking');
    expect(b.id).toBe(a.id + 1);
  });

  it('only legal transitions are applied', () => {
    const t = createTicket(1, 1, 'siomai', 0);
    expect(transition(t, 'served')).toBe(false);
    expect(t.state).toBe('queued_for_cooking');
    const happy: TicketState[] = ['cooking', 'on_counter', 'carried', 'served'];
    for (const s of happy) expect(transition(t, s)).toBe(true);
    expect(isActive(t)).toBe(false);
    // Terminal states have no exits.
    expect(TICKET_TRANSITIONS.served).toEqual([]);
    expect(TICKET_TRANSITIONS.cancelled).toEqual([]);
  });

  it('every non-terminal state can be cancelled; blocked can resume', () => {
    for (const s of Object.keys(TICKET_TRANSITIONS) as TicketState[]) {
      if (s === 'served' || s === 'cancelled') continue;
      expect(canTransition(s, 'cancelled')).toBe(true);
    }
    expect(canTransition('blocked_no_stock', 'cooking')).toBe(true);
    expect(canTransition('held_at_appliance', 'on_counter')).toBe(true);
    expect(canTransition('on_counter', 'cooking')).toBe(false);
  });

  it('quality holds while warm, then decays to a 0.5 floor (half speed on deluxe)', () => {
    const t = createTicket(1, 1, 'siomai', 0);
    t.warmUntil = 45;
    expect(qualityAt(t, 45)).toBe(1);
    expect(isCold(t, 45)).toBe(false);
    expect(qualityAt(t, 49)).toBeCloseTo(0.8);
    expect(isCold(t, 46)).toBe(true);
    expect(qualityAt(t, 500)).toBe(0.5);
    t.decayMult = 0.5;
    expect(qualityAt(t, 49)).toBeCloseTo(0.9);
  });

  it('counter fills the lowest free slot and frees on pickup', () => {
    const c = new Counter(3);
    expect(c.place(11)).toBe(0);
    expect(c.place(12)).toBe(1);
    c.remove(11);
    expect(c.place(13)).toBe(0);
    expect(c.place(14)).toBe(2);
    expect(c.isFull()).toBe(true);
    expect(c.place(15)).toBe(-1);
    c.resize(4);
    expect(c.lowestFree()).toBe(3);
  });
});

describe('order flow (full sim)', () => {
  it('customers walk in from the aisle end, queue and order at an open stall', async () => {
    const { Sim, newSave } = await import('../sim/sim');
    const { hourToT } = await import('../sim/clock');
    const save = newSave(3);
    save.tutorialStep = 6;
    save.menu = ['sinugba_baboy'];
    save.cooler = { pork: 20, puso: 20, soy_vinegar_dip: 20 };
    save.clockT = hourToT(18);
    save.furniture = [
      { id: 1, defId: 'table_plastic', district: 'eatery', tile: { x: 16, y: 14 }, rot: 0 },
      { id: 2, defId: 'stool', district: 'eatery', tile: { x: 15, y: 14 }, rot: 0 },
      { id: 3, defId: 'stool', district: 'eatery', tile: { x: 18, y: 14 }, rot: 0 },
      { id: 4, defId: 'grill_basic', district: 'eatery', tile: { x: 8, y: 7 }, rot: 0 },
    ];
    const sim = new Sim(save);
    let ordered = false;
    for (let i = 0; i < 60 * 60 && !ordered; i++) {
      sim.update(1 / 60);
      ordered = sim.tickets.length > 0;
    }
    expect(ordered).toBe(true);
    expect(sim.tickets[0]!.dishId).toBe('sinugba_baboy');
  });
});

describe('tutorial clock hold', () => {
  it('the first evening waits at 17:59 until the stall is set up', async () => {
    const { Sim, newSave } = await import('../sim/sim');
    const { hourToT } = await import('../sim/clock');
    const save = newSave(8);
    save.clockT = hourToT(17.9);
    const sim = new Sim(save);
    for (let i = 0; i < 60 * 30; i++) sim.update(1 / 60);
    expect(sim.clock.phase).toBe('PREP');
    expect(sim.clock.hour).toBeCloseTo(18 - 0.5 / 40, 3);
    expect(sim.dispatch({ t: 'skipToOpening' }).ok).toBe(true);
    sim.update(1 / 60);
    expect(sim.clock.phase).toBe('SERVICE');
  });
});
