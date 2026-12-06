// Ticket state machine: only legal transitions are allowed.
import type { Ticket, TicketState } from '../types';

export const TICKET_TRANSITIONS: Record<TicketState, TicketState[]> = {
  ordered: ['queued_for_cooking', 'cancelled'],
  queued_for_cooking: ['cooking', 'blocked_no_stock', 'cancelled'],
  blocked_no_stock: ['cooking', 'queued_for_cooking', 'cancelled'],
  cooking: ['on_counter', 'held_at_appliance', 'cancelled'],
  held_at_appliance: ['on_counter', 'cancelled'],
  on_counter: ['carried', 'cancelled'],
  carried: ['served', 'cancelled'],
  served: [],
  cancelled: [],
};

export function canTransition(from: TicketState, to: TicketState): boolean {
  return TICKET_TRANSITIONS[from].includes(to);
}

/** Apply a transition; returns false (and leaves the ticket unchanged) when illegal. */
export function transition(t: Ticket, to: TicketState): boolean {
  if (!canTransition(t.state, to)) return false;
  t.state = to;
  return true;
}

export function isActive(t: Ticket): boolean {
  return t.state !== 'served' && t.state !== 'cancelled';
}

let ticketSeq = 1;
export function resetTicketIds(n = 1): void {
  ticketSeq = n;
}

export function createTicket(customerId: number, seatId: number, dishId: string, now: number): Ticket {
  const t: Ticket = {
    id: ticketSeq++,
    customerId,
    seatId,
    dishId,
    state: 'ordered',
    cookProgress: 0,
    quality: 1,
    warmUntil: Infinity,
    decayMult: 1,
    createdAt: now,
    recheckAt: 0,
  };
  // A new ticket immediately goes to the kitchen queue.
  transition(t, 'queued_for_cooking');
  return t;
}

/** Quality: 1.0 until warmUntil, then -0.05/s (x decayMult) to a floor of 0.5. */
export function qualityAt(t: Ticket, now: number): number {
  if (now <= t.warmUntil) return 1;
  return Math.max(0.5, 1 - 0.05 * t.decayMult * (now - t.warmUntil));
}

export function isCold(t: Ticket, now: number): boolean {
  return now > t.warmUntil;
}
