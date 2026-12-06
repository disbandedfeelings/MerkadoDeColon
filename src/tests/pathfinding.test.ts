import { describe, expect, it } from 'vitest';
import { MinHeap, PathService, astar, type PathGrid } from '../engine/pathfinding';

function grid(rows: string[]): PathGrid & { cells: string[] } {
  return {
    cells: rows,
    w: rows[0]!.length,
    h: rows.length,
    version: 0,
    isBlocked(x, y) {
      return x < 0 || y < 0 || y >= rows.length || x >= rows[0]!.length || rows[y]![x] === '#';
    },
  };
}

function valid(g: PathGrid, sx: number, sy: number, path: { x: number; y: number }[]): boolean {
  let x = sx;
  let y = sy;
  for (const p of path) {
    if (Math.abs(p.x - x) + Math.abs(p.y - y) !== 1) return false;
    if (g.isBlocked(p.x, p.y)) return false;
    x = p.x;
    y = p.y;
  }
  return true;
}

describe('pathfinding', () => {
  it('heap pops in key order', () => {
    const h = new MinHeap();
    const keys = [5, 1, 9, 3, 7, 2, 8];
    keys.forEach((k, i) => h.push(i, k));
    const out: number[] = [];
    while (h.size) out.push(keys[h.pop()!]!);
    expect(out).toEqual([...keys].sort((a, b) => a - b));
  });

  it('finds the shortest path around walls', () => {
    const g = grid(['.....', '.###.', '.#...', '.#.#.', '...#.']);
    const p = astar(g, 0, 0, 2, 2);
    expect(p).not.toBeNull();
    expect(valid(g, 0, 0, p!)).toBe(true);
    expect(p![p!.length - 1]).toEqual({ x: 2, y: 2 });
    expect(p!.length).toBe(8); // both routes (around the right or left wall) are 8 steps
  });

  it('returns null when the goal is walled off', () => {
    const g = grid(['..#..', '..#..', '..#..']);
    expect(astar(g, 0, 0, 4, 2)).toBeNull();
  });

  it('PathService searches incrementally, caches, and invalidates on version bump', () => {
    const rows = Array.from({ length: 60 }, (_, y) => Array.from({ length: 60 }, (_, x) => (x === 30 && y < 55 ? '#' : '.')).join(''));
    const g = grid(rows);
    const svc = new PathService(g, 50);
    let r = svc.request(1, 0, 0, 59, 0);
    expect(r).toBe('pending');
    let guard = 0;
    while (r === 'pending' && guard++ < 10000) {
      svc.update();
      r = svc.request(1, 0, 0, 59, 0);
    }
    expect(Array.isArray(r)).toBe(true);
    const path = r as { x: number; y: number }[];
    expect(valid(g, 0, 0, path)).toBe(true);
    expect(path[path.length - 1]).toEqual({ x: 59, y: 0 });
    // Cached: immediate answer for any entity.
    expect(Array.isArray(svc.request(2, 0, 0, 59, 0))).toBe(true);
    // Collision change invalidates the cache.
    g.version++;
    expect(svc.request(2, 0, 0, 59, 0)).toBe('pending');
  });
});
