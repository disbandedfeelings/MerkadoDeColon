// Customer state machine (strict). See README "Customer workflow".
import type { Customer, Vec2 } from '../types';
import { RARITY } from '../data/customers';
import { DISH_BY_ID } from '../data/dishes';
import { BUBBLES } from '../data/i18n';
import { moveCircle } from '../world/collision';
import { dirFromVec } from './entities';
import { createTicket, transition } from './orders';
import { priceDrainMult } from './economy';
import type { Sim } from './sim';

export const WALK_SPEED = 2.6;
export const THIEF_SPEED = 5.2;
export const QUEUE_PATIENCE = 25;
export const NO_SEAT_WAIT = 10;
export const ORDER_TIME = 1.5;

function setState(c: Customer, s: Customer['state']): void {
  c.state = s;
  c.stateTime = 0;
  c.path = [];
  c.goal = undefined;
  c.pathPending = false;
}

function bubble(sim: Sim, c: Customer, text: string, dur = 2.5): void {
  c.bubble = { text, until: sim.time + dur };
}

/** Direct steering toward a point (open aisle), with tile collision. Returns true on arrival. */
function steer(sim: Sim, c: Customer, target: Vec2, speed: number, dt: number): boolean {
  const dx = target.x - c.pos.x;
  const dy = target.y - c.pos.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.08) return true;
  const step = Math.min(dist, speed * dt);
  const d = sim.districts.eatery;
  // Customers enter and leave through the open aisle ends, just off the map. Collision treats
  // off-map tiles as solid, so steer freely inside that edge band and collide everywhere else.
  if (c.pos.y < 0.3 || c.pos.y > d.h - 0.3) {
    c.pos.x += (dx / dist) * step;
    c.pos.y += (dy / dist) * step;
  } else moveCircle(d, c.pos, (dx / dist) * step, (dy / dist) * step, 0.25);
  c.dir = dirFromVec(dx, dy, c.dir);
  c.walkPhase += dt * speed * 3.2;
  return Math.hypot(target.x - c.pos.x, target.y - c.pos.y) < 0.1;
}

/** Follow an A* path to a tile; requests the path through the PathService. */
function walkTo(sim: Sim, c: Customer, tile: Vec2, speed: number, dt: number): boolean {
  if (!c.goal || c.goal.x !== tile.x || c.goal.y !== tile.y) {
    c.goal = { ...tile };
    c.path = [];
    c.pathPending = true;
  }
  if (c.pathPending) {
    const res = sim.paths.request(c.id, Math.floor(c.pos.x), Math.floor(c.pos.y), tile.x, tile.y);
    if (res === 'pending') return false;
    c.pathPending = false;
    if (res === null) {
      // Unreachable: walk straight (rare; e.g. standing inside furniture after a change).
      c.path = [{ ...tile }];
    } else c.path = res;
  }
  const next = c.path[0];
  if (!next) {
    return steer(sim, c, { x: tile.x + 0.5, y: tile.y + 0.5 }, speed, dt);
  }
  const target = { x: next.x + 0.5, y: next.y + 0.5 };
  const dx = target.x - c.pos.x;
  const dy = target.y - c.pos.y;
  const dist = Math.hypot(dx, dy);
  const step = Math.min(dist, speed * dt);
  if (dist > 1e-4) {
    c.pos.x += (dx / dist) * step;
    c.pos.y += (dy / dist) * step;
    c.dir = dirFromVec(dx, dy, c.dir);
  }
  c.walkPhase += dt * speed * 3.2;
  if (dist - step < 0.05) c.path.shift();
  return c.path.length === 0 && Math.hypot(tile.x + 0.5 - c.pos.x, tile.y + 0.5 - c.pos.y) < 0.1;
}

function exitTile(sim: Sim, c: Customer): Vec2 {
  const e = sim.districts.eatery.eatery;
  const s = e ? (c.exitY < 15 ? e.spawns[0] : e.spawns[1]) : undefined;
  return s ?? { x: 27, y: 0 };
}

export function patienceFrac(c: Customer): number {
  return c.patienceMax > 0 ? Math.max(0, c.patience / c.patienceMax) : 1;
}

function drainPatience(sim: Sim, c: Customer, dt: number): void {
  const away = sim.player.district !== 'eatery' ? 0.5 : 1;
  c.patience -= dt * priceDrainMult(sim.priceMult) * away;
}

export function updateCustomer(sim: Sim, c: Customer, dt: number): void {
  c.prev.x = c.pos.x;
  c.prev.y = c.pos.y;
  c.stateTime += dt;
  const e = sim.districts.eatery.eatery;
  if (!e) return;
  if (c.bubble && c.bubble.until < sim.time) c.bubble = undefined;

  switch (c.state) {
    case 'spawned':
      setState(c, 'strolling');
      break;

    case 'strolling': {
      // Walk with the crowd toward the window area, then decide.
      const decideY = c.exitY < 15 ? 19.5 : 13.5; // approach from the opposite end
      const arrived = steer(sim, c, { x: 27.5, y: decideY }, WALK_SPEED, dt);
      if (c.isSneaky && sim.rng.chance(dt * 0.1)) bubble(sim, c, BUBBLES.sneaky, 1.5);
      if (arrived) {
        if (sim.queue.length < 4 && sim.clock.phase === 'SERVICE' && sim.orderableDishes().length > 0) {
          sim.queue.push(c.id);
          setState(c, 'queueing');
        } else {
          sim.dayStats.passedBy++;
          setState(c, 'leaving');
        }
      }
      break;
    }

    case 'queueing': {
      c.queueTime += dt;
      const qi = sim.queue.indexOf(c.id);
      if (qi < 0) {
        setState(c, 'leaving');
        break;
      }
      const slot = e.queueSlots[qi] ?? e.queueSlots[e.queueSlots.length - 1];
      if (!slot) break;
      const there = steer(sim, c, { x: slot.x + 0.5, y: slot.y + 0.5 }, WALK_SPEED, dt);
      if (c.queueTime > QUEUE_PATIENCE) {
        sim.queue.splice(qi, 1);
        setState(c, 'leaving');
        break;
      }
      if (there && qi === 0) {
        c.dir = 1;
        setState(c, 'ordering');
      }
      break;
    }

    case 'ordering': {
      c.dir = 1;
      if (c.seatId === undefined) {
        const seat = sim.findFreeSeat();
        if (seat) {
          seat.reservedBy = c.id;
          c.seatId = seat.id;
          c.stateTime = 0;
          const first = c.orderDishIds[0];
          bubble(sim, c, first ? (DISH_BY_ID[first]?.emoji ?? '?') : '?', 2);
        } else if (c.stateTime > NO_SEAT_WAIT) {
          sim.dayStats.noSeat++;
          bubble(sim, c, BUBBLES.noSeat, 2.5);
          sim.removeFromQueue(c.id);
          setState(c, 'leaving');
        }
        break;
      }
      if (c.stateTime >= ORDER_TIME) {
        // Order automatically: create tickets, start patience.
        let longest = 0;
        for (const dishId of c.orderDishIds) {
          const t = createTicket(c.id, c.seatId, dishId, sim.time);
          sim.tickets.push(t);
          c.ticketIds.push(t.id);
          longest = Math.max(longest, DISH_BY_ID[dishId]?.cookTime ?? 0);
        }
        c.patienceMax = RARITY[c.rarity].basePatience + 1.5 * longest;
        c.patience = c.patienceMax;
        c.orderedAt = sim.time;
        c.waitStart = sim.time;
        sim.events.emit('sfx', 'bell');
        sim.removeFromQueue(c.id);
        setState(c, 'walking_to_seat');
      }
      break;
    }

    case 'walking_to_seat': {
      drainPatience(sim, c, dt);
      const seat = sim.seatById(c.seatId);
      if (!seat) {
        sim.runAway(c);
        break;
      }
      if (walkTo(sim, c, seat.tile, WALK_SPEED, dt)) {
        c.dir = seat.face;
        c.seatedAt = sim.time;
        setState(c, 'seated_waiting');
      } else if (c.patience <= 0) sim.runAway(c);
      break;
    }

    case 'seated_waiting': {
      drainPatience(sim, c, dt);
      const seat = sim.seatById(c.seatId);
      if (seat) c.dir = seat.face;
      c.alert = c.ticketIds.some((id) => sim.ticketById(id)?.state === 'on_counter');
      const pf = patienceFrac(c);
      if (pf < 0.5 && !c.bubble && sim.rng.chance(dt * 0.12)) bubble(sim, c, BUBBLES.hungry, 2.5);
      if (c.patience <= 0) {
        sim.runAway(c);
        break;
      }
      if (c.servedTicketIds.length >= c.ticketIds.length && c.ticketIds.length > 0) {
        c.stateTime = 0;
        c.state = 'eating';
        c.farTimer = 0;
        c.eatFor = sim.rng.range(8, 14);
        sim.dayStats.waitTotal += sim.time - c.waitStart;
        sim.dayStats.waitCount++;
      }
      break;
    }

    case 'eating': {
      const eatFor = c.eatFor;
      if (sim.rng.chance(dt * 2)) sim.events.emit('particles', { kind: 'munch', x: c.pos.x, y: c.pos.y - 0.6, n: 2 });
      if (c.isSneaky) {
        const away =
          sim.player.district !== 'eatery' || Math.hypot(sim.player.pos.x - c.pos.x, sim.player.pos.y - c.pos.y) > 6;
        c.farTimer = away ? c.farTimer + dt : 0;
        if (sim.rng.chance(dt * 0.25)) bubble(sim, c, BUBBLES.sneaky, 1.2);
        if (c.farTimer > 8) {
          sim.steal(c);
          break;
        }
      }
      if (c.stateTime >= eatFor) {
        sim.pay(c);
        setState(c, 'paying');
      }
      break;
    }

    case 'paying':
      if (c.stateTime > 0.6) setState(c, 'leaving');
      break;

    case 'leaving':
    case 'ran_away':
    case 'thief_fleeing': {
      const speed = c.state === 'thief_fleeing' ? THIEF_SPEED : c.state === 'ran_away' ? WALK_SPEED * 1.4 : WALK_SPEED;
      const ex = exitTile(sim, c);
      const inAisle = c.pos.x >= e.aisle.x0;
      let done: boolean;
      if (inAisle) done = steer(sim, c, { x: ex.x + 0.5, y: ex.y + (ex.y === 0 ? -0.8 : 1.4) }, speed, dt) || c.pos.y < -0.6 || c.pos.y > 30.2;
      else {
        // Leave the plot through the entry gap first.
        const gate = e.entryGap[1] ?? { x: 24, y: 12 };
        if (walkTo(sim, c, { x: gate.x + 1, y: gate.y }, speed, dt)) c.path = [];
        done = false;
      }
      if (done || c.pos.y < -0.6 || c.pos.y > 30.2) sim.despawn(c);
      break;
    }
  }
}

/** Soft separation for customers moving in the open aisle. */
export function separate(sim: Sim, dt: number): void {
  const list = sim.customers.filter((c) => c.state === 'strolling' || c.state === 'leaving' || c.state === 'queueing');
  const d = sim.districts.eatery;
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i] as Customer;
      const b = list[j] as Customer;
      const dx = b.pos.x - a.pos.x;
      const dy = b.pos.y - a.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.001 && dist < 0.55) {
        const push = ((0.55 - dist) / dist) * dt * 2;
        if (a.state !== 'queueing') moveCircle(d, a.pos, -dx * push, -dy * push, 0.25);
        if (b.state !== 'queueing') moveCircle(d, b.pos, dx * push, dy * push, 0.25);
      }
    }
}

export { transition };
