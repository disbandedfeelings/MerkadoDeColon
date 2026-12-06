// Seeded randomness. Never use Math.random() in sim/ or world/.

/** mulberry32: tiny, fast, good-enough 32-bit PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit string hash. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Derive a sub-stream seed from a base seed and a label. */
export function hash(seed: number, label: string): number {
  let h = hashString(label) ^ Math.imul(seed >>> 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export class Rng {
  private fn: () => number;
  readonly seed: number;
  constructor(seed: number) {
    this.seed = seed >>> 0;
    this.fn = mulberry32(this.seed);
  }
  next(): number {
    return this.fn();
  }
  /** Float in [a, b). */
  range(a: number, b: number): number {
    return a + (b - a) * this.fn();
  }
  /** Integer in [a, b] inclusive. */
  int(a: number, b: number): number {
    return a + Math.floor(this.fn() * (b - a + 1));
  }
  chance(p: number): boolean {
    return this.fn() < p;
  }
  pick<T>(arr: readonly T[]): T {
    if (arr.length === 0) throw new Error('pick from empty array');
    return arr[Math.floor(this.fn() * arr.length)] as T;
  }
  weighted<T>(items: readonly { value: T; w: number }[]): T {
    let total = 0;
    for (const it of items) total += it.w;
    let r = this.fn() * total;
    for (const it of items) {
      r -= it.w;
      if (r < 0) return it.value;
    }
    const last = items[items.length - 1];
    if (!last) throw new Error('weighted from empty list');
    return last.value;
  }
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.fn() * (i + 1));
      const t = arr[i] as T;
      arr[i] = arr[j] as T;
      arr[j] = t;
    }
    return arr;
  }
  fork(label: string): Rng {
    return new Rng(hash(this.seed, label));
  }
}

export function rngFor(seed: number, label: string): Rng {
  return new Rng(hash(seed, label));
}
