// Collision queries, BFS reachability and circle-vs-tile movement.
import type { Vec2 } from '../types';
import { District, idx, inBounds } from './tiles';

export function isBlocked(d: District, x: number, y: number): boolean {
  if (!inBounds(d, x, y)) return true;
  return (d.collision[idx(d, x, y)] ?? 1) === 1;
}

/** BFS distance field from a start tile over a collision array (-1 = unreachable). */
export function bfs(w: number, h: number, coll: Uint8Array, sx: number, sy: number): Int32Array {
  const dist = new Int32Array(w * h).fill(-1);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return dist;
  const si = sy * w + sx;
  if (coll[si] === 1) return dist;
  dist[si] = 0;
  const q = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  q[tail++] = si;
  while (head < tail) {
    const c = q[head++] as number;
    const cx = c % w;
    const cy = (c - cx) / w;
    const cd = dist[c] as number;
    const nbs = [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1],
    ];
    for (const [nx, ny] of nbs as [number, number][]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (dist[ni] !== -1 || coll[ni] === 1) continue;
      dist[ni] = cd + 1;
      q[tail++] = ni;
    }
  }
  return dist;
}

/** True if tile t is reachable, or (when blocked) has a reachable 4-neighbour. */
export function reachableOrAdjacent(field: Int32Array, w: number, h: number, t: Vec2, coll: Uint8Array): boolean {
  const x = Math.floor(t.x);
  const y = Math.floor(t.y);
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  if (coll[y * w + x] !== 1) return (field[y * w + x] ?? -1) >= 0;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as [number, number][]) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
    if ((field[ny * w + nx] ?? -1) >= 0) return true;
  }
  return false;
}

/** Move a circle through the tile grid with axis-separated resolution. */
export function moveCircle(d: District, pos: Vec2, dx: number, dy: number, r: number): void {
  const tryAxis = (nx: number, ny: number): boolean => {
    const minX = Math.floor(nx - r);
    const maxX = Math.floor(nx + r);
    const minY = Math.floor(ny - r);
    const maxY = Math.floor(ny + r);
    for (let ty = minY; ty <= maxY; ty++)
      for (let tx = minX; tx <= maxX; tx++) {
        if (!isBlocked(d, tx, ty)) continue;
        // circle vs AABB
        const cx = Math.max(tx, Math.min(nx, tx + 1));
        const cy = Math.max(ty, Math.min(ny, ty + 1));
        if ((nx - cx) ** 2 + (ny - cy) ** 2 < r * r) return false;
      }
    return true;
  };
  if (dx !== 0 && tryAxis(pos.x + dx, pos.y)) pos.x += dx;
  if (dy !== 0 && tryAxis(pos.x, pos.y + dy)) pos.y += dy;
}

/** Nearest walkable tile to a point (spiral search). */
export function nearestWalkable(d: District, x: number, y: number): Vec2 {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  if (!isBlocked(d, fx, fy)) return { x: fx, y: fy };
  for (let r = 1; r < 12; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        if (!isBlocked(d, fx + dx, fy + dy)) return { x: fx + dx, y: fy + dy };
      }
  return { x: fx, y: fy };
}
