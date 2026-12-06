// Tindahan: a bright neon-lit hardware and furniture arcade (36 x 26) with three
// aisles of pedestals, one section per category.
import { Rng } from '../../engine/rng';
import { SHOP_SECTIONS } from '../../data/furniture';
import { District, PAL, Tile, fillRect, newDistrict } from '../tiles';
import { nextPropId } from '../mapgen';

const LAYOUT: { section: (typeof SHOP_SECTIONS)[number]; x0: number; x1: number; y: number }[] = [
  { section: 'Stoves', x0: 3, x1: 10, y: 5 },
  { section: 'Appliances', x0: 14, x1: 21, y: 5 },
  { section: 'Tent Canopies', x0: 25, x1: 32, y: 5 },
  { section: 'Tables and Chairs', x0: 3, x1: 14, y: 11 },
  { section: 'Counters and Table Tops', x0: 20, x1: 32, y: 11 },
  { section: 'Floor Tiles', x0: 3, x1: 14, y: 17 },
  { section: 'Materials', x0: 20, x1: 32, y: 17 },
];

export function generateShop(seed: number, fallback: boolean): District {
  const rng = new Rng(seed);
  const d = newDistrict('shop', 36, 26, seed);
  fillRect(d, 0, 0, 35, 25, Tile.WALL, true);
  fillRect(d, 1, 1, 34, 24, Tile.FLOOR_TILE, false);
  fillRect(d, 17, 25, 18, 25, Tile.DOOR, false);
  for (const s of LAYOUT) {
    fillRect(d, s.x0, s.y, s.x1, s.y + 1, Tile.FLOOR_TILE, true);
    for (let x = s.x0; x <= s.x1; x += 2)
      d.props.push({ id: nextPropId(), kind: 'pedestal', x: x + 1, y: s.y + 2, layer: 'sorted', label: s.section, variant: fallback ? 0 : rng.int(0, 5) });
    const ax = Math.floor((s.x0 + s.x1) / 2);
    d.anchors.push({ id: `section_${s.section}`, kind: 'section', x: ax, y: s.y + 2, label: s.section, data: s.section });
    d.props.push({ id: nextPropId(), kind: 'section_sign', x: (s.x0 + s.x1 + 1) / 2, y: s.y - 0.2, layer: 'overhead', label: s.section, color: rng.pick([PAL.neonPink, PAL.neonBlue, PAL.led, '#7CFFCB']) });
  }
  // Cashier counter by the door.
  fillRect(d, 26, 22, 30, 22, Tile.FLOOR_TILE, true);
  d.props.push({ id: nextPropId(), kind: 'cashier', x: 28.5, y: 23, layer: 'sorted' });
  d.arrival = { x: 17.5, y: 23.5 };
  d.anchors.push({ id: 'arrival', kind: 'arrival', x: 17, y: 23 });
  // Fluorescent strips.
  for (let y = 3; y <= 21; y += 6)
    for (let x = 5; x <= 31; x += 8) d.lights.push({ x, y, r: 7, color: '#EAF6FF', intensity: 0.7, flicker: rng.chance(0.1) ? 0.4 : 0, dynamic: false, dusk: false });
  for (let x = 4; x < 34; x += 9) d.lights.push({ x, y: 1, r: 4, color: rng.pick([PAL.neonPink, PAL.neonBlue]), intensity: 0.5, flicker: 0, dynamic: false, dusk: false });
  return d;
}
