// Balay: a second-floor apartment above a market building (24 x 18), BSP-split
// into 2-3 rooms plus a balcony overlooking the glowing street.
import { Rng } from '../../engine/rng';
import { District, PAL, Tile, fillRect, newDistrict, setBlocked } from '../tiles';
import { nextPropId } from '../mapgen';

export function generateHome(seed: number, fallback: boolean): District {
  const rng = new Rng(seed);
  const d = newDistrict('home', 24, 18, seed);
  fillRect(d, 0, 0, 23, 17, Tile.WALL, true);
  fillRect(d, 1, 1, 22, 12, Tile.FLOOR_WOOD, false);
  // Balcony rows 14-16, railing at 17, wall at 13 with a door.
  fillRect(d, 1, 14, 22, 16, Tile.FLOOR_TILE, false);
  const split = fallback ? 11 : rng.int(9, 14);
  // Vertical wall between living room (west) and the east rooms.
  fillRect(d, split, 1, split, 12, Tile.WALL, true);
  const doorY = fallback ? 6 : rng.int(3, 10);
  fillRect(d, split, doorY, split, doorY, Tile.DOOR, false);
  const three = !fallback && rng.chance(0.6);
  let wardrobeRoom = { x0: split + 1, y0: 1, x1: 22, y1: 12 };
  let bedRoom = { x0: split + 1, y0: 1, x1: 22, y1: 12 };
  if (three) {
    const hy = rng.int(5, 8);
    fillRect(d, split + 1, hy, 22, hy, Tile.WALL, true);
    const dx = rng.int(split + 2, 21);
    fillRect(d, dx, hy, dx, hy, Tile.DOOR, false);
    bedRoom = { x0: split + 1, y0: 1, x1: 22, y1: hy - 1 };
    wardrobeRoom = { x0: split + 1, y0: hy + 1, x1: 22, y1: 12 };
    // Make sure the corridor door reaches the bedroom side when the door row is in the lower room.
    if (doorY < hy) {
      // door opens into bedroom; add a second door from living room into the wardrobe room
      fillRect(d, split, Math.min(12, hy + 2), split, Math.min(12, hy + 2), Tile.DOOR, false);
    } else {
      fillRect(d, split, Math.max(1, hy - 2), split, Math.max(1, hy - 2), Tile.DOOR, false);
    }
  }
  const balconyDoor = fallback ? 5 : rng.int(3, split - 2);
  fillRect(d, balconyDoor, 13, balconyDoor, 13, Tile.DOOR, false);

  // Living room: storage chest, sofa, TV, arrival.
  setBlocked(d, 2, 1, true);
  setBlocked(d, 3, 1, true);
  d.props.push({ id: nextPropId(), kind: 'chest', x: 3, y: 2, layer: 'sorted' });
  d.anchors.push({ id: 'chest', kind: 'chest', x: 2, y: 2, label: 'Storage' });
  d.props.push({ id: nextPropId(), kind: 'sofa', x: Math.max(3, split - 4), y: 10.9, layer: 'sorted' });
  setBlocked(d, Math.max(2, split - 5), 10, true);
  setBlocked(d, Math.max(3, split - 4), 10, true);
  d.arrival = { x: 3.5, y: 6.5 };
  d.anchors.push({ id: 'arrival', kind: 'arrival', x: 3, y: 6 });
  // Bedroom: bed (skips PREP to 18:00).
  const bx = bedRoom.x1 - 2;
  const by = bedRoom.y0;
  fillRect(d, bx, by, bx + 1, by + 1, Tile.FLOOR_WOOD, true);
  d.props.push({ id: nextPropId(), kind: 'bed', x: bx + 1, y: by + 2, layer: 'sorted' });
  d.anchors.push({ id: 'bed', kind: 'bed', x: bx, y: by + 2, label: 'Sleep' });
  // Wardrobe.
  const wx = wardrobeRoom.x0 + 1;
  const wy = wardrobeRoom.y1;
  setBlocked(d, wx, wy, true);
  setBlocked(d, wx + 1, wy, true);
  d.props.push({ id: nextPropId(), kind: 'wardrobe', x: wx + 1, y: wy + 1, layer: 'sorted' });
  d.anchors.push({ id: 'wardrobe', kind: 'wardrobe', x: wx, y: wy - 1, label: 'Wardrobe' });
  // Balcony: AC unit and the street view.
  setBlocked(d, 21, 14, true);
  d.props.push({ id: nextPropId(), kind: 'ac_unit', x: 21.5, y: 15, layer: 'sorted' });
  d.decals.push({ x: 0, y: 17, w: 24, h: 1, kind: 'street_view' });
  for (let x = 2; x < 22; x += 5) d.lights.push({ x, y: 17.5, r: 4, color: rng.pick([PAL.neonPink, PAL.neonBlue, PAL.led]), intensity: 0.6, flicker: 0.2, dynamic: true, dusk: true });
  d.lights.push({ x: 6, y: 6, r: 6, color: '#FFE9C4', intensity: 0.6, flicker: 0, dynamic: false, dusk: false });
  d.lights.push({ x: bx, y: by + 3, r: 5, color: '#FFD9A0', intensity: 0.5, flicker: 0, dynamic: false, dusk: false });
  d.lights.push({ x: wx + 2, y: wy - 2, r: 5, color: '#FFE9C4', intensity: 0.5, flicker: 0, dynamic: false, dusk: false });
  return d;
}
