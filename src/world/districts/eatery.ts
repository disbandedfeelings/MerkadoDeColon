// Puwesto: your stall plot inside the market (40 x 30).
//  x: 0-4 back wall bldg | 5-6 sidewalk | 7-11 cook zone | 12 pass counter |
//     13-23 seating | 24 order window + rail | 25-30 aisle | 31-33 neighbour stalls | 34-39 bldgs
import { Rng } from '../../engine/rng';
import { astar } from '../../engine/pathfinding';
import type { Vec2 } from '../../types';
import { District, EateryMeta, PAL, Tile, fillRect, idx, newDistrict, setBlocked } from '../tiles';
import { addStreetLamp, buildBuildingStrip, buildTentColumn, makeStallBag, nextPropId } from '../mapgen';

export const EATERY_W = 40;
export const EATERY_H = 30;

/** Counter slot rows in priority order (lowest index = closest to the gap). */
export const COUNTER_SLOT_ROWS = [10, 11, 14, 15, 9, 16, 8, 17];
export const PAD_TILES: Vec2[] = [
  { x: 8, y: 7 },
  { x: 10, y: 7 },
  { x: 8, y: 9 },
  { x: 10, y: 9 },
  { x: 8, y: 11 },
  { x: 10, y: 11 },
  { x: 8, y: 14 },
  { x: 10, y: 14 },
  { x: 8, y: 16 },
  { x: 10, y: 16 },
];

export function generateEatery(seed: number, fallback: boolean): District {
  const rng = new Rng(seed);
  const d = newDistrict('eatery', EATERY_W, EATERY_H, seed);

  // 1. Ground and frame.
  fillRect(d, 0, 0, 39, 29, Tile.ASPHALT, false);
  fillRect(d, 25, 0, 30, 29, Tile.SIDEWALK, false);
  fillRect(d, 5, 0, 6, 29, Tile.SIDEWALK, false);
  fillRect(d, 7, 4, 24, 25, Tile.TENT_FLOOR, false);
  // West: your building's back wall with a shuttered back door.
  fillRect(d, 0, 0, 4, 29, Tile.WALL, true);
  d.buildings.push({
    x: 0,
    y: 0,
    w: 5,
    h: 30,
    floors: 4,
    facade: '#B98B6E',
    roof: '#4A4A52',
    style: 'heritage',
    shutter: true,
    shutterColor: '#8A939C',
    ac: [
      { x: 1, floor: 2 },
      { x: 3, floor: 3 },
    ],
    tank: true,
    antenna: false,
    side: 'W',
    sign: 'MERKADO DE COLON',
  });
  fillRect(d, 4, 14, 4, 14, Tile.DOOR, true);
  d.lights.push({ x: 4.5, y: 14.5, r: 3, color: PAL.neonPink, intensity: 0.6, flicker: 0.05, dynamic: false, dusk: true });
  // East: neighbour tents + buildings from the same kit as the Merkado.
  fillRect(d, 31, 0, 33, 29, Tile.TENT_FLOOR, true);
  buildTentColumn(d, rng, { x0: 31, y0: 0, slots: 10, slotH: 3, side: 'E', interactive: false, passages: false, bag: makeStallBag(rng, 10) });
  buildBuildingStrip(d, rng, 34, 39, 0, 29, 'E');

  // 2. Canopy poles at corners and every 6 tiles along the edges (non-walkable).
  const poles: Vec2[] = [];
  for (let x = 7; x <= 24; x += 6) poles.push({ x, y: 4 }, { x, y: 25 });
  poles.push({ x: 24, y: 4 }, { x: 24, y: 25 });
  for (let y = 10; y <= 22; y += 6) poles.push({ x: 7, y });
  for (const p of poles) {
    setBlocked(d, p.x, p.y, true);
    d.props.push({ id: nextPropId(), kind: 'pole', x: p.x + 0.5, y: p.y + 0.8, layer: 'sorted' });
  }

  // 3. Cook zone: pads, cooler (NW), wash basin (SW).
  const coolerTiles = [
    { x: 7, y: 5 },
    { x: 8, y: 5 },
  ];
  for (const t of coolerTiles) setBlocked(d, t.x, t.y, true);
  d.props.push({ id: nextPropId(), kind: 'cooler', x: 8, y: 5.9, layer: 'sorted' });
  setBlocked(d, 7, 24, true);
  d.props.push({ id: nextPropId(), kind: 'wash_basin', x: 7.5, y: 24.9, layer: 'sorted' });
  setBlocked(d, 11, 5, true);
  d.props.push({ id: nextPropId(), kind: 'water_jug', x: 11.5, y: 5.9, layer: 'sorted' });
  d.props.push({ id: nextPropId(), kind: 'radio', x: 9.5, y: 5.6, layer: 'sorted' });
  setBlocked(d, 9, 5, true);

  // 4. Pass counter x=12, y 6-19 with a 2-tile gap at 12-13.
  for (let y = 6; y <= 19; y++) if (y !== 12 && y !== 13) setBlocked(d, 12, y, true);
  const counterSlots = COUNTER_SLOT_ROWS.map((y) => ({ x: 12, y }));

  // 5. Rail along the aisle side with entry gap and order window.
  for (let y = 4; y <= 25; y++) if (y < 11 || y > 13) setBlocked(d, 24, y, true);
  const windowTiles = [14, 15, 16].map((y) => ({ x: 24, y }));
  const entryGap = [11, 12, 13].map((y) => ({ x: 24, y }));
  const counterGap = [
    { x: 12, y: 12 },
    { x: 12, y: 13 },
  ];
  d.props.push({ id: nextPropId(), kind: 'menu_board', x: 24.5, y: 15.2, layer: 'overhead' });
  d.lights.push({ x: 25, y: 15, r: 3, color: PAL.led, intensity: 0.5, flicker: 0, dynamic: false, dusk: true });

  // 7. Queue slots in the aisle just outside the window.
  const queueSlots = [15, 16, 17, 18].map((y) => ({ x: 25, y }));

  // 6. Walkway: A* from entry gap to counter gap, widened to 3, excluded from buildable.
  const grid = {
    w: d.w,
    h: d.h,
    version: 0,
    isBlocked: (x: number, y: number) => d.baseCollision[idx(d, x, y)] === 1,
  };
  const walk = astar(grid, 24, 12, 13, 12) ?? [];
  const walkway: Vec2[] = [{ x: 24, y: 12 }, ...walk];
  const walkSet = new Set<number>();
  for (const p of walkway) for (let dy = -1; dy <= 1; dy++) walkSet.add(idx(d, p.x, p.y + dy));

  // 5. Buildable seating mask (x 14-22; areas B 5-8, A 9-19, C 20-24; margins excluded).
  const areas = { B: { y0: 5, y1: 8 }, A: { y0: 9, y1: 19 }, C: { y0: 20, y1: 24 } };
  for (let y = 5; y <= 24; y++)
    for (let x = 14; x <= 22; x++) {
      const i = idx(d, x, y);
      if (walkSet.has(i) || d.baseCollision[i] === 1) continue;
      d.buildable[i] = 1;
    }

  // Decoration.
  if (!fallback) {
    d.props.push({ id: nextPropId(), kind: 'bunting', x: 15.5, y: 4.2, layer: 'overhead' });
    d.props.push({ id: nextPropId(), kind: 'bunting', x: 15.5, y: 25.6, layer: 'overhead' });
    for (let i = 0; i < 3; i++)
      d.props.push({ id: nextPropId(), kind: 'smoke_vent', x: 8 + i * 1.5, y: 4.4, layer: 'ground' });
    if (rng.chance(0.4)) for (let i = 0; i < 4; i++) d.decals.push({ x: rng.int(25, 30), y: rng.int(1, 28), w: 1, h: 1, kind: 'puddle' });
  }
  addStreetLamp(d, 30.6, 6);
  addStreetLamp(d, 30.6, 22);
  // Plot bulbs along the aisle-side fringe and the back.
  for (let y = 5; y <= 24; y += 3) d.lights.push({ x: 24, y: y + 0.5, r: 3, color: PAL.bulb, intensity: 0.6, flicker: 0, dynamic: false, dusk: true });
  for (let x = 9; x <= 22; x += 4) d.lights.push({ x, y: 4.6, r: 3.2, color: PAL.bulb, intensity: 0.5, flicker: 0, dynamic: false, dusk: true });
  // Bulbs strung under the canopy every 3 tiles: your own stall is the best-lit spot on the street,
  // so plates, seat numbers and customers stay readable at full night. Static, so baked once.
  for (let y = 6.5; y <= 24.5; y += 3)
    for (let x = 9.5; x <= 21.5; x += 3) d.lights.push({ x, y, r: 3.6, color: PAL.bulb, intensity: 0.62, flicker: 0, dynamic: false, dusk: true });

  const meta: EateryMeta = {
    plot: { x0: 7, y0: 4, x1: 24, y1: 25 },
    pads: PAD_TILES.map((p) => ({ ...p })),
    counterSlots,
    counterX: 12,
    counterY0: 6,
    counterY1: 19,
    counterGap,
    entryGap,
    window: windowTiles,
    queueSlots,
    cooler: { x: 8, y: 6 },
    coolerTiles,
    seating: { x0: 14, x1: 22 },
    areas,
    aisle: { x0: 25, x1: 30 },
    spawns: [
      { x: 28, y: 0 },
      { x: 27, y: 29 },
    ],
    walkway,
    railX: 24,
  };
  d.eatery = meta;
  d.arrival = { x: 18.5, y: 12.5 };
  d.anchors.push({ id: 'arrival', kind: 'arrival', x: 18, y: 12 });
  d.anchors.push({ id: 'cooler', kind: 'cooler', x: 8, y: 6 });
  return d;
}
