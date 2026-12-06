// Merkado de Colon: the long night-market street (28 x 120).
// Columns: buildings 0-5, sidewalk 6-7, west tents 8-10, aisle 11-16, east tents 17-19,
// sidewalk 20-21, buildings 22-27. Rows: north plaza 0-9, market 10-99, cross road 100-111,
// south gate 112-119 (arrival).
import { Rng } from '../../engine/rng';
import { District, PAL, Tile, fillRect, newDistrict, setBlocked, setTile } from '../tiles';
import { addStreetLamp, addWire, buildBuildingStrip, buildTentColumn, makeStallBag, nextPropId } from '../mapgen';

export const GROCERY_W = 28;
export const GROCERY_H = 120;

export function generateGrocery(seed: number, fallback: boolean): District {
  const rng = new Rng(seed);
  const d = newDistrict('grocery', GROCERY_W, GROCERY_H, seed);

  // 1. Ground.
  fillRect(d, 0, 0, 27, 119, Tile.ASPHALT, false);
  fillRect(d, 6, 0, 7, 99, Tile.SIDEWALK, false);
  fillRect(d, 20, 0, 21, 99, Tile.SIDEWALK, false);
  fillRect(d, 8, 0, 19, 9, Tile.SIDEWALK, false); // north plaza
  fillRect(d, 11, 10, 16, 99, Tile.SIDEWALK, false); // aisle pavers

  // 2. Buildings (north block + south gate block).
  buildBuildingStrip(d, rng, 0, 5, 0, 99, 'W');
  buildBuildingStrip(d, rng, 22, 27, 0, 99, 'E');
  buildBuildingStrip(d, rng, 0, 5, 112, 119, 'W', 8, 8);
  buildBuildingStrip(d, rng, 22, 27, 112, 119, 'E', 8, 8);

  // 3 + 4. Tent rows and stalls: 30 slots of 3 rows per side.
  buildTentColumn(d, rng, { x0: 8, y0: 10, slots: 30, slotH: 3, side: 'W', interactive: true, passages: true, bag: makeStallBag(rng, 30) });
  buildTentColumn(d, rng, { x0: 17, y0: 10, slots: 30, slotH: 3, side: 'E', interactive: true, passages: true, bag: makeStallBag(rng, 30) });

  // 5. Aisle clutter: at most one per row, only on aisle columns 12 or 15 so a
  // 4-wide run always remains.
  if (!fallback) {
    let lastRow = -10;
    for (let y = 12; y <= 97; y++) {
      if (y - lastRow < 4 || !rng.chance(0.09)) continue;
      const x = rng.chance(0.5) ? 12 : 15;
      const kind = rng.pick(['hand_cart', 'umbrella_vendor', 'box_stack', 'hand_cart']);
      setBlocked(d, x, y, true);
      d.props.push({ id: nextPropId(), kind, x: x + 0.5, y: y + 0.95, layer: 'sorted', variant: rng.int(0, 3), flip: x === 15 });
      if (kind === 'umbrella_vendor') d.lights.push({ x: x + 0.5, y: y + 0.4, r: 1.8, color: '#FFE9B0', intensity: 0.4, flicker: 0.15, dynamic: true, dusk: true });
      lastRow = y;
    }
  }

  // 6. North plaza: LED screens, obelisk marker, arch, bus stop, bridge shadow.
  const screens = [
    { x: 8, y: 0, w: 3, h: 2 },
    { x: 12, y: 0, w: 4, h: 2 },
    { x: 17, y: 0, w: 3, h: 2 },
  ];
  for (const s of screens) {
    fillRect(d, s.x, s.y, s.x + s.w - 1, s.y + s.h - 1, Tile.WALL, true);
    d.screens.push({ ...s, phase: rng.range(0, 6) });
    d.lights.push({ x: s.x + s.w / 2, y: s.y + s.h + 0.5, r: 5, color: rng.pick([PAL.neonBlue, PAL.neonPink, PAL.led]), intensity: 0.6, flicker: 0.3, dynamic: true, dusk: false });
  }
  setBlocked(d, 13, 5, true);
  setBlocked(d, 14, 5, true);
  d.props.push({ id: nextPropId(), kind: 'obelisk', x: 14, y: 6, layer: 'sorted', label: 'Dalan Colon' });
  d.lights.push({ x: 14, y: 6, r: 3.5, color: '#FFE3A8', intensity: 0.5, flicker: 0, dynamic: false, dusk: true });
  d.props.push({ id: nextPropId(), kind: 'arch', x: 13.5, y: 10, layer: 'overhead', label: 'DALAN COLON' });
  fillRect(d, 17, 6, 19, 6, Tile.SIDEWALK, true);
  d.props.push({ id: nextPropId(), kind: 'bus_stop', x: 18.5, y: 7, layer: 'sorted' });
  d.decals.push({ x: 6, y: 3, w: 16, h: 2, kind: 'bridge_shadow' });
  d.anchors.push({ id: 'plaza', kind: 'plaza', x: 13, y: 8 });

  // Cross road 100-111.
  fillRect(d, 0, 100, 27, 100, Tile.CURB, false);
  fillRect(d, 0, 111, 27, 111, Tile.CURB, false);
  fillRect(d, 0, 101, 27, 110, Tile.ASPHALT, false);
  fillRect(d, 0, 105, 27, 105, Tile.ASPHALT_YELLOW, false);
  for (const [cx0, cx1] of [
    [6, 7],
    [11, 16],
    [20, 21],
  ] as [number, number][])
    fillRect(d, cx0, 101, cx1, 110, Tile.CROSSWALK, false);
  for (const [px, py] of [
    [5.5, 100.5],
    [22.5, 100.5],
    [5.5, 111.5],
    [22.5, 111.5],
  ] as [number, number][]) {
    d.props.push({ id: nextPropId(), kind: 'traffic_light', x: px, y: py, layer: 'sorted', flip: px > 14 });
    d.lights.push({ x: px, y: py - 1.2, r: 2.2, color: PAL.green, intensity: 0.7, flicker: 0, dynamic: true, dusk: false });
  }

  // South gate 112-119.
  fillRect(d, 6, 112, 21, 119, Tile.SIDEWALK, false);
  fillRect(d, 8, 113, 10, 113, Tile.SIDEWALK, true);
  d.props.push({ id: nextPropId(), kind: 'bus_stop', x: 9.5, y: 114, layer: 'sorted' });
  d.props.push({ id: nextPropId(), kind: 'stop_sign', x: 18.5, y: 113.5, layer: 'sorted' });
  d.arrival = { x: 13.5, y: 116.5 };
  d.anchors.push({ id: 'arrival', kind: 'arrival', x: 13, y: 116 });
  setTile(d, 13, 116, Tile.SIDEWALK);

  // Street lamps on sidewalks.
  for (let y = 14; y <= 96; y += 10) {
    addStreetLamp(d, 7.6, y + 0.9);
    addStreetLamp(d, 20.4, y + 5.9);
  }
  addStreetLamp(d, 7.5, 117);
  addStreetLamp(d, 20.5, 117);

  // 7. Overhead: string lights every 6 rows, flags, hanging signs.
  if (!fallback) {
    for (let y = 13; y <= 97; y += 6) addWire(d, 6, 22, y, rng);
    for (let y = 16; y <= 94; y += 12)
      d.props.push({ id: nextPropId(), kind: 'flags', x: 14, y, layer: 'overhead', variant: rng.int(0, 3) });
  }
  return d;
}
