// Day cycle: 6 real minutes = 15:00 -> 24:00 (40 real seconds per in-game hour).
export type Phase = 'PREP' | 'SERVICE' | 'CLOSING' | 'ENDED';

export const SECONDS_PER_HOUR = 40;
export const DAY_START_HOUR = 15;
export const DAY_LENGTH = 9 * SECONDS_PER_HOUR; // 360 s

export function hourToT(hour: number): number {
  return (hour - DAY_START_HOUR) * SECONDS_PER_HOUR;
}

export class Clock {
  t = 0;
  day = 1;
  get hour(): number {
    return DAY_START_HOUR + this.t / SECONDS_PER_HOUR;
  }
  get phase(): Phase {
    const h = this.hour;
    if (h >= 24) return 'ENDED';
    if (h < 18) return 'PREP';
    if (h < 23) return 'SERVICE';
    return 'CLOSING';
  }
  /** "HH:MM" display. */
  label(): string {
    const h = Math.min(24, this.hour);
    const hh = Math.floor(h);
    const mm = Math.floor((h - hh) * 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
  isNight(): boolean {
    return this.hour >= 18;
  }
  /** 0 by day .. 1 at full night (ramps 17:00 -> 18:30). */
  darkness(): number {
    return Math.max(0, Math.min(1, (this.hour - 17) / 1.5));
  }
  lightsOn(): boolean {
    return this.hour >= 17;
  }
  isRush(): boolean {
    const h = this.hour;
    return (h >= 19 && h < 20) || (h >= 22 && h < 23);
  }
  /** Crowd density 0..1: peak 19-22, 30% after midnight. */
  crowdDensity(): number {
    const h = this.hour;
    if (h < 17) return 0.35;
    if (h < 19) return 0.35 + ((h - 17) / 2) * 0.65;
    if (h <= 22) return 1;
    if (h < 24) return 1 - ((h - 22) / 2) * 0.7;
    return 0.3;
  }
  /** Did the clock cross `hour` between prevT and now? */
  crossed(prevT: number, hour: number): boolean {
    const ht = hourToT(hour);
    return prevT < ht && this.t >= ht;
  }
}
