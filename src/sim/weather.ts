// Weather and festival nights, derived from the save seed and the day number alone (a
// seeded sub-stream per day), so every save, old or new, gets the same sky on the same
// day with nothing extra stored. Seeded RNG only.
import { rngFor } from '../engine/rng';
import { DAY_START_HOUR } from './clock';

export type WeatherKind = 'clear' | 'drizzle' | 'downpour';

export interface DayWeather {
  kind: WeatherKind;
  /** Rain starts and stops at these hours (equal for a clear day). */
  start: number;
  end: number;
}

/** How hard each kind rains (0..1). */
export const RAIN_STRENGTH: Record<WeatherKind, number> = { clear: 0, drizzle: 0.4, downpour: 1 };
/** Odds of each kind on any day. */
export const WEATHER_ODDS: Record<WeatherKind, number> = { clear: 0.7, drizzle: 0.18, downpour: 0.12 };
/** Every 7th day is a Sinulog festival night (fireworks and a parade). */
export const FESTIVAL_EVERY = 7;

export function weatherForDay(seed: number, day: number): DayWeather {
  const r = rngFor(seed, `weather:${day}`);
  const roll = r.next();
  const kind: WeatherKind = roll < WEATHER_ODDS.clear ? 'clear' : roll < WEATHER_ODDS.clear + WEATHER_ODDS.drizzle ? 'drizzle' : 'downpour';
  if (kind === 'clear') return { kind, start: 0, end: 0 };
  const start = DAY_START_HOUR + r.range(1, 6.5);
  const end = Math.min(24, start + r.range(1.2, 4));
  return { kind, start, end };
}

/** Rain intensity 0..1 at `hour`, easing in and out over a quarter hour. */
export function rainAt(w: DayWeather, hour: number): number {
  if (w.kind === 'clear' || hour <= w.start || hour >= w.end) return 0;
  const ramp = Math.min(1, (hour - w.start) / 0.25, (w.end - hour) / 0.25);
  return RAIN_STRENGTH[w.kind] * Math.max(0, ramp);
}

export function isFestivalDay(day: number): boolean {
  return day > 0 && day % FESTIVAL_EVERY === 0;
}

export interface Firework {
  /** In-game hour of the burst. */
  hour: number;
  /** Where over the district (0..1 across, 0..1 along), and the burst height (m). */
  fx: number;
  fy: number;
  h: number;
  hue: number;
  /** Spark count. */
  size: number;
}

/** The night's firework show (festival days only): bursts from 20:00 to 23:45, thickest
 * at the 21:00 and 23:00 finales. */
export function fireworkSchedule(seed: number, day: number): Firework[] {
  if (!isFestivalDay(day)) return [];
  const r = rngFor(seed, `fireworks:${day}`);
  const out: Firework[] = [];
  let h = 20;
  while (h < 23.75) {
    const finale = (h > 20.9 && h < 21.15) || (h > 22.85 && h < 23.15);
    h += finale ? r.range(0.004, 0.02) : r.range(0.03, 0.12);
    out.push({ hour: h, fx: r.range(0.1, 0.9), fy: r.range(0.1, 0.9), h: r.range(18, 30), hue: r.next(), size: r.int(50, 110) });
  }
  return out;
}

/** Customers come this much more often while it rains: your covered stall is shelter. */
export function shelterBoost(rain: number): number {
  return 1 + 0.15 * rain;
}

/** Fraction of the usual crowd still out walking in this much rain (40% fewer in a downpour). */
export function crowdInRain(rain: number): number {
  return 1 - 0.4 * rain;
}
