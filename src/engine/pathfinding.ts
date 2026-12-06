// A* on a 4-neighbour grid with a binary-heap open set, incremental searches
// (expansion budget per entity per frame), a path cache and a hierarchical
// cluster pre-pass for long distances.
import type { Vec2 } from '../types';

export interface PathGrid {
  w: number;
  h: number;
  /** Bumped whenever collision changes; invalidates caches. */
  version: number;
  isBlocked(x: number, y: number): boolean;
}

export class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size(): number {
    return this.vals.length;
  }
  push(val: number, key: number): void {
    this.keys.push(key);
    this.vals.push(val);
    let i = this.vals.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((this.keys[p] as number) <= key) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): number | undefined {
    const n = this.vals.length;
    if (n === 0) return undefined;
    const top = this.vals[0];
    const lastK = this.keys.pop() as number;
    const lastV = this.vals.pop() as number;
    if (n > 1) {
      this.keys[0] = lastK;
      this.vals[0] = lastV;
      let i = 0;
      const m = this.vals.length;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let s = i;
        if (l < m && (this.keys[l] as number) < (this.keys[s] as number)) s = l;
        if (r < m && (this.keys[r] as number) < (this.keys[s] as number)) s = r;
        if (s === i) break;
        this.swap(i, s);
        i = s;
      }
    }
    return top;
  }
  private swap(a: number, b: number): void {
    const k = this.keys[a] as number;
    this.keys[a] = this.keys[b] as number;
    this.keys[b] = k;
    const v = this.vals[a] as number;
    this.vals[a] = this.vals[b] as number;
    this.vals[b] = v;
  }
}

const DX = [1, -1, 0, 0];
const DY = [0, 0, 1, -1];

export type SearchStatus = 'running' | 'found' | 'failed';

/** Incremental A*. Call step(budget) until it is no longer 'running'. */
export class AStarSearch {
  status: SearchStatus = 'running';
  path: Vec2[] = [];
  expansions = 0;
  private open = new MinHeap();
  private g: Float32Array;
  private from: Int32Array;
  private closed: Uint8Array;
  private gi: number;
  constructor(
    private grid: PathGrid,
    private sx: number,
    private sy: number,
    private gx: number,
    private gy: number,
    private allowed?: (x: number, y: number) => boolean,
    private maxTotal = 20000,
  ) {
    const n = grid.w * grid.h;
    this.g = new Float32Array(n).fill(Infinity);
    this.from = new Int32Array(n).fill(-1);
    this.closed = new Uint8Array(n);
    this.gi = gy * grid.w + gx;
    if (!this.inside(sx, sy) || !this.inside(gx, gy) || grid.isBlocked(gx, gy)) {
      this.status = 'failed';
      return;
    }
    const si = sy * grid.w + sx;
    this.g[si] = 0;
    this.open.push(si, this.h(sx, sy));
    if (si === this.gi) {
      this.status = 'found';
      this.path = [];
    }
  }
  private inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.grid.w && y < this.grid.h;
  }
  private h(x: number, y: number): number {
    return Math.abs(x - this.gx) + Math.abs(y - this.gy);
  }
  step(budget: number): SearchStatus {
    if (this.status !== 'running') return this.status;
    const w = this.grid.w;
    let n = 0;
    while (this.open.size > 0 && n < budget) {
      const cur = this.open.pop() as number;
      if (this.closed[cur]) continue;
      this.closed[cur] = 1;
      n++;
      this.expansions++;
      if (cur === this.gi) {
        this.status = 'found';
        this.buildPath();
        return this.status;
      }
      const cx = cur % w;
      const cy = (cur - cx) / w;
      const cg = this.g[cur] as number;
      for (let d = 0; d < 4; d++) {
        const nx = cx + (DX[d] as number);
        const ny = cy + (DY[d] as number);
        if (!this.inside(nx, ny)) continue;
        const ni = ny * w + nx;
        if (this.closed[ni]) continue;
        if (ni !== this.gi && this.grid.isBlocked(nx, ny)) continue;
        if (this.allowed && ni !== this.gi && !this.allowed(nx, ny)) continue;
        const ng = cg + 1;
        if (ng < (this.g[ni] as number)) {
          this.g[ni] = ng;
          this.from[ni] = cur;
          // Tie-break toward goal for straighter paths.
          this.open.push(ni, ng + this.h(nx, ny) * 1.0001);
        }
      }
    }
    if (this.open.size === 0 || this.expansions >= this.maxTotal) this.status = 'failed';
    return this.status;
  }
  private buildPath(): void {
    const w = this.grid.w;
    const out: Vec2[] = [];
    let cur = this.gi;
    const si = this.sy * w + this.sx;
    while (cur !== si && cur >= 0) {
      const x = cur % w;
      out.push({ x, y: (cur - x) / w });
      cur = this.from[cur] as number;
    }
    out.reverse();
    this.path = out;
  }
}

/** Synchronous A*; returns tiles from (excluding) start to (including) goal. */
export function astar(
  grid: PathGrid,
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  allowed?: (x: number, y: number) => boolean,
): Vec2[] | null {
  const s = new AStarSearch(grid, sx, sy, gx, gy, allowed, grid.w * grid.h * 4);
  while (s.step(100000) === 'running');
  return s.status === 'found' ? s.path : null;
}

/** Coarse cluster graph for hierarchical search. */
export class ClusterGraph {
  readonly cw: number;
  readonly ch: number;
  private adj: number[][] = [];
  private passable: Uint8Array;
  version = -1;
  constructor(
    private grid: PathGrid,
    readonly size = 8,
  ) {
    this.cw = Math.ceil(grid.w / size);
    this.ch = Math.ceil(grid.h / size);
    this.passable = new Uint8Array(this.cw * this.ch);
    this.rebuild();
  }
  rebuild(): void {
    const { grid, size, cw, ch } = this;
    this.version = grid.version;
    this.adj = Array.from({ length: cw * ch }, () => [] as number[]);
    this.passable.fill(0);
    for (let cy = 0; cy < ch; cy++)
      for (let cx = 0; cx < cw; cx++) {
        let any = false;
        for (let y = cy * size; y < Math.min(grid.h, (cy + 1) * size) && !any; y++)
          for (let x = cx * size; x < Math.min(grid.w, (cx + 1) * size); x++)
            if (!grid.isBlocked(x, y)) {
              any = true;
              break;
            }
        this.passable[cy * cw + cx] = any ? 1 : 0;
      }
    const link = (a: number, b: number) => {
      (this.adj[a] as number[]).push(b);
      (this.adj[b] as number[]).push(a);
    };
    for (let cy = 0; cy < ch; cy++)
      for (let cx = 0; cx < cw; cx++) {
        const id = cy * cw + cx;
        // East neighbour
        if (cx + 1 < cw) {
          const ex = (cx + 1) * size;
          if (ex < grid.w)
            for (let y = cy * size; y < Math.min(grid.h, (cy + 1) * size); y++)
              if (!grid.isBlocked(ex - 1, y) && !grid.isBlocked(ex, y)) {
                link(id, id + 1);
                break;
              }
        }
        if (cy + 1 < ch) {
          const ey = (cy + 1) * size;
          if (ey < grid.h)
            for (let x = cx * size; x < Math.min(grid.w, (cx + 1) * size); x++)
              if (!grid.isBlocked(x, ey - 1) && !grid.isBlocked(x, ey)) {
                link(id, id + cw);
                break;
              }
        }
      }
  }
  clusterOf(x: number, y: number): number {
    return Math.floor(y / this.size) * this.cw + Math.floor(x / this.size);
  }
  /** BFS over clusters; returns a set of allowed cluster ids (path dilated by 1). */
  corridor(sx: number, sy: number, gx: number, gy: number): Set<number> | null {
    if (this.version !== this.grid.version) this.rebuild();
    const s = this.clusterOf(sx, sy);
    const g = this.clusterOf(gx, gy);
    const prev = new Int32Array(this.cw * this.ch).fill(-2);
    prev[s] = -1;
    const q = [s];
    while (q.length) {
      const c = q.shift() as number;
      if (c === g) break;
      for (const n of this.adj[c] as number[]) {
        if (prev[n] !== -2) continue;
        prev[n] = c;
        q.push(n);
      }
    }
    if (prev[g] === -2) return null;
    const set = new Set<number>();
    let c = g;
    while (c >= 0) {
      const cx = c % this.cw;
      const cy = (c - cx) / this.cw;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx >= 0 && ny >= 0 && nx < this.cw && ny < this.ch) set.add(ny * this.cw + nx);
        }
      c = prev[c] as number;
    }
    return set;
  }
}

interface Pending {
  search: AStarSearch;
  key: string;
  fallback: boolean;
  sx: number;
  sy: number;
  gx: number;
  gy: number;
}

/**
 * Path service: cache keyed by (start, goal, collision version), incremental
 * searches capped at `budget` expansions per requester per update, hierarchical
 * corridor for long trips.
 */
export class PathService {
  private cache = new Map<string, Vec2[] | null>();
  private pending = new Map<number, Pending>();
  private clusters: ClusterGraph;
  private cacheVersion: number;
  constructor(
    private grid: PathGrid,
    private budget = 200,
  ) {
    this.clusters = new ClusterGraph(grid);
    this.cacheVersion = grid.version;
  }

  private key(sx: number, sy: number, gx: number, gy: number): string {
    return `${sx},${sy}>${gx},${gy}@${this.grid.version}`;
  }

  /**
   * Request a path for an entity. Returns the path if known, 'pending' while
   * searching, or null if unreachable.
   */
  request(entity: number, sx: number, sy: number, gx: number, gy: number): Vec2[] | null | 'pending' {
    if (this.cacheVersion !== this.grid.version) {
      this.cache.clear();
      this.pending.clear();
      this.cacheVersion = this.grid.version;
    }
    const key = this.key(sx, sy, gx, gy);
    const hit = this.cache.get(key);
    if (hit !== undefined) {
      this.pending.delete(entity);
      return hit ? hit.slice() : null;
    }
    const p = this.pending.get(entity);
    if (p && p.key === key) return 'pending';
    this.pending.set(entity, this.makeSearch(key, sx, sy, gx, gy, false));
    // Give it a first slice immediately.
    return this.advance(entity);
  }

  private makeSearch(key: string, sx: number, sy: number, gx: number, gy: number, fallback: boolean): Pending {
    let allowed: ((x: number, y: number) => boolean) | undefined;
    if (!fallback && Math.abs(sx - gx) + Math.abs(sy - gy) > 24) {
      const set = this.clusters.corridor(sx, sy, gx, gy);
      if (set) allowed = (x, y) => set.has(this.clusters.clusterOf(x, y));
    }
    return {
      key,
      fallback,
      sx,
      sy,
      gx,
      gy,
      search: new AStarSearch(this.grid, sx, sy, gx, gy, allowed, this.grid.w * this.grid.h * 2),
    };
  }

  private advance(entity: number): Vec2[] | null | 'pending' {
    const p = this.pending.get(entity);
    if (!p) return null;
    const st = p.search.step(this.budget);
    if (st === 'running') return 'pending';
    if (st === 'failed' && !p.fallback) {
      // Corridor too tight: retry without hierarchy.
      this.pending.set(entity, this.makeSearch(p.key, p.sx, p.sy, p.gx, p.gy, true));
      return 'pending';
    }
    this.pending.delete(entity);
    const path = st === 'found' ? p.search.path : null;
    this.cache.set(p.key, path);
    if (this.cache.size > 2000) this.cache.clear();
    return path ? path.slice() : null;
  }

  /** Advance every pending search by one budget slice. */
  update(): void {
    for (const id of [...this.pending.keys()]) this.advance(id);
  }

  cancel(entity: number): void {
    this.pending.delete(entity);
  }
}
