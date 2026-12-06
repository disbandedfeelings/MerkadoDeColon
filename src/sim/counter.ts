// Pass counter: numbered plate slots. The ONLY place finished food appears.
export class Counter {
  slots: (number | null)[];
  constructor(n: number) {
    this.slots = new Array(n).fill(null);
  }
  resize(n: number): void {
    while (this.slots.length < n) this.slots.push(null);
    // Never drop a plate when shrinking (only happens on reset).
    if (this.slots.length > n) this.slots = this.slots.slice(0, n);
  }
  lowestFree(): number {
    return this.slots.findIndex((s) => s === null);
  }
  place(ticketId: number): number {
    const i = this.lowestFree();
    if (i >= 0) this.slots[i] = ticketId;
    return i;
  }
  remove(ticketId: number): void {
    const i = this.slots.indexOf(ticketId);
    if (i >= 0) this.slots[i] = null;
  }
  isFull(): boolean {
    return this.lowestFree() < 0;
  }
}
