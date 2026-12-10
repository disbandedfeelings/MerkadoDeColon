// Ground tiles and decals painted in 2D at TILE px per tile. Shared by the 2D renderer
// (baked chunks) and the 3D renderer (one ground texture per district).
import { District, PAL, TILE, Tile, idx } from '../world/tiles';

export function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** fine = false skips the grain, grout and plank lines (the 3D view draws those itself
 * from its high-resolution surface layers); colours and road markings stay. */
export function paintTile(g: CanvasRenderingContext2D, d: District, x: number, y: number, fine = true): void {
  const t = d.ground[idx(d, x, y)] ?? 0;
  const px = x * TILE;
  const py = y * TILE;
  const h = hash2(x, y);
  switch (t) {
    case Tile.ASPHALT:
    case Tile.ASPHALT_YELLOW:
    case Tile.CROSSWALK:
      g.fillStyle = PAL.asphalt;
      g.fillRect(px, py, TILE, TILE);
      g.fillStyle = 'rgba(255,255,255,0.04)';
      if (fine) for (let i = 0; i < 4; i++) g.fillRect(px + hash2(x * 7 + i, y) * 30, py + hash2(x, y * 5 + i) * 30, 2, 2);
      if (t === Tile.ASPHALT_YELLOW) {
        g.fillStyle = PAL.yellow;
        g.fillRect(px, py + TILE - 6, TILE, 2);
        g.fillRect(px, py + TILE - 2, TILE, 2);
      }
      if (t === Tile.CROSSWALK) {
        g.fillStyle = 'rgba(240,240,240,0.85)';
        g.fillRect(px + 2, py + 4, TILE - 4, 9);
        g.fillRect(px + 2, py + 20, TILE - 4, 9);
      }
      break;
    case Tile.CURB:
      g.fillStyle = '#8A8F98';
      g.fillRect(px, py, TILE, TILE);
      g.fillStyle = '#5D626B';
      g.fillRect(px, py + TILE - 5, TILE, 5);
      break;
    case Tile.SIDEWALK: {
      g.fillStyle = h < 0.5 ? '#77706A' : '#726B65';
      g.fillRect(px, py, TILE, TILE);
      if (!fine) break;
      g.strokeStyle = 'rgba(0,0,0,0.18)';
      g.lineWidth = 1;
      const off = y % 2 === 0 ? 0 : 8;
      g.beginPath();
      for (let yy = 0; yy < TILE; yy += 16) {
        g.moveTo(px, py + yy + 0.5);
        g.lineTo(px + TILE, py + yy + 0.5);
      }
      for (let xx = off; xx < TILE; xx += 16) {
        g.moveTo(px + xx + 0.5, py);
        g.lineTo(px + xx + 0.5, py + 16);
        g.moveTo(px + ((xx + 8) % TILE) + 0.5, py + 16);
        g.lineTo(px + ((xx + 8) % TILE) + 0.5, py + 32);
      }
      g.stroke();
      break;
    }
    case Tile.TENT_FLOOR:
      g.fillStyle = h < 0.5 ? '#3B404C' : '#383D48';
      g.fillRect(px, py, TILE, TILE);
      g.fillStyle = 'rgba(255,255,255,0.03)';
      if (fine) g.fillRect(px, py + 15, TILE, 2);
      break;
    case Tile.FLOOR_WOOD:
      g.fillStyle = '#9A6B42';
      g.fillRect(px, py, TILE, TILE);
      if (!fine) break;
      g.fillStyle = 'rgba(0,0,0,0.15)';
      for (let yy = 0; yy < TILE; yy += 8) g.fillRect(px, py + yy, TILE, 1);
      g.fillRect(px + ((y * 11) % 3) * 10, py, 1, TILE);
      break;
    case Tile.FLOOR_TILE:
      g.fillStyle = (x + y) % 2 === 0 ? '#E3DED2' : '#D6D0C2';
      g.fillRect(px, py, TILE, TILE);
      break;
    case Tile.WALL: {
      g.fillStyle = '#3C3A45';
      g.fillRect(px, py, TILE, TILE);
      if (d.id === 'home' || d.id === 'shop') {
        const below = d.ground[idx(d, x, y + 1)];
        g.fillStyle = d.id === 'home' ? '#E7D7B8' : '#CFE3F2';
        g.fillRect(px, py, TILE, TILE);
        if (below !== Tile.WALL && y + 1 < d.h) {
          g.fillStyle = d.id === 'home' ? '#C9B48E' : '#9FBCD3';
          g.fillRect(px, py + TILE - 12, TILE, 12);
        }
      }
      break;
    }
    case Tile.DOOR:
      g.fillStyle = '#6B4A2B';
      g.fillRect(px, py, TILE, TILE);
      g.fillStyle = '#8A6238';
      g.fillRect(px + 3, py + 3, TILE - 6, TILE - 6);
      break;
    case Tile.SHUTTER:
      g.fillStyle = '#8A939C';
      g.fillRect(px, py, TILE, TILE);
      break;
    default:
      g.fillStyle = PAL.night;
      g.fillRect(px, py, TILE, TILE);
  }
}

export function paintDecal(g: CanvasRenderingContext2D, kind: string, x: number, y: number, w: number, h: number): void {
  const px = x * TILE;
  const py = y * TILE;
  if (kind === 'alley') {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(px, py, w * TILE, h * TILE);
  } else if (kind === 'bridge_shadow') {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(px, py, w * TILE, h * TILE);
    g.fillStyle = 'rgba(0,0,0,0.15)';
    g.fillRect(px, py - 4, w * TILE, 4);
  } else if (kind === 'puddle') {
    g.fillStyle = 'rgba(80,140,220,0.25)';
    g.beginPath();
    g.ellipse(px + 16, py + 16, 14, 7, 0, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 'street_view') {
    const grad = g.createLinearGradient(px, py, px, py + TILE);
    grad.addColorStop(0, '#1A1F44');
    grad.addColorStop(1, '#0E1430');
    g.fillStyle = grad;
    g.fillRect(px, py, w * TILE, TILE);
    for (let i = 0; i < w * 3; i++) {
      g.fillStyle = [PAL.neonPink, PAL.neonBlue, PAL.led, PAL.bulb][i % 4] as string;
      g.fillRect(px + i * 11 + (i % 3) * 2, py + 10 + (i % 4) * 4, 6, 3);
    }
    g.fillStyle = '#555';
    g.fillRect(px, py, w * TILE, 3);
  }
}
