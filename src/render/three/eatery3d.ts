// Your stall in 3D: canopy, pass counter, furniture, floor tiles, pads, locked areas
// and the menu board. Rebuilt whenever its signature (what the player can change) does.
import * as THREE from 'three';
import { DISH_BY_ID } from '../../data/dishes';
import { FURNITURE_BY_ID, TENT_COLORS, footprint } from '../../data/furniture';
import type { Sim } from '../../sim/sim';
import type { Kit } from './kit';
import { EMOJI, FONT, canvasTex, hatchTexture, outlineTexture, textPlane } from './tex';

export const COUNTER_TOP = 0.92;

export function furnitureKey(defId: string, rot: number): string {
  if (defId === 'bench_long') return rot % 2 ? 'furn_bench_long_r1' : 'furn_bench_long';
  return `furn_${defId}`;
}

/** A furniture model placed on its footprint (top-left tile tx, ty), with fallback box. */
export function furnitureObject(kit: Kit, defId: string, tx: number, ty: number, rot: number): THREE.Object3D | null {
  const def = FURNITURE_BY_ID[defId];
  if (!def) return null;
  const fp = footprint(def, rot);
  const key = furnitureKey(defId, rot);
  const outer = new THREE.Group();
  outer.position.set(tx + fp.w / 2, 0, ty + fp.h / 2);
  const own = key.endsWith('_r1');
  const inner = kit.make(key);
  if (inner) {
    // Models stand on their south-centre anchor; centre them on the footprint, then turn.
    const h = own ? fp.h : def.h;
    inner.position.set(0, 0, h / 2);
    const pivot = new THREE.Group();
    pivot.add(inner);
    if (!own) pivot.rotation.y = -rot * (Math.PI / 2);
    outer.add(pivot);
  } else {
    const h = def.kind === 'table' ? 0.75 : def.kind === 'stool' ? 0.45 : 0.9;
    outer.add(kit.box(fp.w - 0.2, h, fp.h - 0.2, def.color, 0, 0, 0));
  }
  return outer;
}

const floorTexs = new Map<string, THREE.CanvasTexture>();
function floorTexture(id: string, color: string): THREE.CanvasTexture {
  let t = floorTexs.get(id);
  if (t) return t;
  t = canvasTex(64, 64, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 64, 64);
    if (id === 'tile_checker') {
      g.fillStyle = '#2B2B2B';
      g.fillRect(0, 0, 32, 32);
      g.fillRect(32, 32, 32, 32);
    } else if (id === 'tile_azulejo') {
      g.strokeStyle = '#FFF8E7';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(32, 32, 16, 0, Math.PI * 2);
      g.stroke();
    } else {
      g.fillStyle = 'rgba(255,255,255,0.2)';
      g.fillRect(6, 6, 20, 4);
    }
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 2;
    g.strokeRect(1, 1, 62, 62);
  });
  floorTexs.set(id, t);
  return t;
}

const topTexs = new Map<string, THREE.Texture>();
function tableTopMaterial(skin: string, color: string): THREE.MeshStandardMaterial {
  let t = topTexs.get(skin);
  if (!t) {
    t = canvasTex(64, 64, (g) => {
      g.fillStyle = color;
      g.fillRect(0, 0, 64, 64);
      if (skin === 'top_checkered') {
        g.fillStyle = '#FFF8E7';
        for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2 === 0) g.fillRect(i * 16, j * 16, 16, 16);
      } else if (skin === 'top_floral') {
        g.fillStyle = '#FFF8E7';
        for (let i = 0; i < 5; i++) {
          g.beginPath();
          g.arc(10 + i * 11, 14 + (i % 2) * 30, 5, 0, Math.PI * 2);
          g.fill();
        }
      } else if (skin === 'top_banana') {
        g.strokeStyle = '#2B5E38';
        g.lineWidth = 2;
        for (let i = 4; i < 64; i += 8) {
          g.beginPath();
          g.moveTo(i, 0);
          g.lineTo(i + 10, 64);
          g.stroke();
        }
      } else if (skin === 'top_capiz') {
        g.fillStyle = 'rgba(255,255,255,0.5)';
        for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) g.fillRect(i * 16 + 2, j * 16 + 2, 12, 12);
      }
    });
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    topTexs.set(skin, t);
  }
  return new THREE.MeshStandardMaterial({ map: t, roughness: skin === 'top_capiz' ? 0.3 : 0.6 });
}

export function eaterySignature(sim: Sim, showGreen: boolean): string {
  const a = sim.areas();
  const f = sim.furniture.map((x) => `${x.id}:${x.defId}:${x.tile.x}:${x.tile.y}:${x.rot}:${x.skin ?? ''}`).join(',');
  return [sim.tentColor, sim.counterSkin, a.B, a.C, sim.padsUnlocked(), showGreen, sim.tutorialStep === 1, sim.menu.join('.'), f].join('|');
}

export interface EateryLayer {
  group: THREE.Group;
  dispose(): void;
}

export function buildEatery(sim: Sim, kit: Kit, showGreen: boolean): EateryLayer | null {
  const d = sim.districts.eatery;
  const e = d.eatery;
  if (!e) return null;
  const group = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const plane = (w: number, h: number, mat: THREE.Material, x: number, y: number, lift = 0.012) => {
    const geo = new THREE.PlaneGeometry(w, h);
    owned.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, lift, y);
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // ---- Canopy: valance bands on three sides, a ridge beam and the neon name. The roof
  // itself is cut away so you can see into your own stall.
  const col = TENT_COLORS[sim.tentColor] ?? '#2F5FD0';
  const light = new THREE.Color(col).lerp(new THREE.Color('#FFFFFF'), 0.3).getStyle();
  const x0 = e.plot.x0;
  const x1 = e.plot.x1 + 1;
  const y0 = e.plot.y0;
  const y1 = e.plot.y1 + 1;
  const H = 2.85;
  const band = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    const along = bx !== ax;
    group.add(kit.box(along ? len + 0.2 : 0.1, 0.32, along ? 0.1 : len + 0.2, col, (ax + bx) / 2, H - 0.16, (az + bz) / 2));
    const n = Math.floor(len / 0.45);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const s = kit.ball(0.17, i % 2 ? col : light, ax + (bx - ax) * t, H - 0.2, az + (bz - az) * t);
      s.scale.set(along ? 0.45 : 0.12, 0.3, along ? 0.12 : 0.45);
      group.add(s);
    }
  };
  band(x0, y0, x1, y0);
  band(x0, y1, x1, y1);
  band(x1, y0, x1, y1);
  // Translucent roof tint so the plot still reads as being under your tent.
  const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.9, color: col, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
  owned.push(roofMat);
  const roof = plane(x1 - x0, y1 - y0, roofMat, (x0 + x1) / 2, (y0 + y1) / 2, H + 0.1);
  roof.receiveShadow = false;
  // Glowing signboard over the entrance, readable from both ways along the aisle.
  const ey = (e.entryGap[0]!.y + e.entryGap[e.entryGap.length - 1]!.y + 1) / 2;
  const signBoard = kit.make('signboard');
  if (signBoard) {
    signBoard.position.set(e.railX + 0.5, H + 0.65, ey);
    signBoard.rotation.y = Math.PI / 2;
    signBoard.scale.setScalar(1.6);
    group.add(signBoard);
  }
  for (const side of [1, -1]) {
    const label = textPlane('MERKADO DE COLON', { height: 0.62, color: '#2A1A12', bg: '#FFF6E0', px: 72 });
    const geo = label.geometry as THREE.PlaneGeometry;
    if (geo.parameters.width > 2.6) label.scale.setScalar(2.6 / geo.parameters.width);
    label.position.set(e.railX + 0.5 + side * 0.09, H + 0.645, ey);
    label.rotation.y = side * (Math.PI / 2);
    owned.push(geo, label.material as THREE.Material);
    group.add(label);
  }
  // Market parasols in your tent colour along the aisle.
  const pc = sim.tentColor in { orange: 1, red: 1, blue: 1, green: 1 } ? sim.tentColor : 'orange';
  for (const [py, tilt] of [
    [y0 + 3.5, 0.1],
    [y1 - 4.5, 0.14],
  ] as [number, number][]) {
    const p = kit.make(`parasol_${pc}`);
    if (!p) continue;
    p.position.set(e.railX + 1.7, 0, py);
    p.rotation.set(0, 0.2, tilt);
    group.add(p);
  }

  // ---- Pass counter.
  const skin = sim.counterSkin.replace('counter_', '');
  for (let y = e.counterY0; y <= e.counterY1; y++) {
    if (e.counterGap.some((g) => g.y === y)) continue;
    const obj = kit.makeOr(`counter_${skin}`, 0.95, COUNTER_TOP, 1, FURNITURE_BY_ID[sim.counterSkin]?.color ?? '#B98B5E');
    obj.position.set(e.counterX + 0.5, 0, y + 1);
    group.add(obj);
  }

  // ---- Floor tiles.
  for (const f of sim.furniture) {
    const def = FURNITURE_BY_ID[f.defId];
    if (def?.kind !== 'floor') continue;
    plane(0.98, 0.98, new THREE.MeshStandardMaterial({ map: floorTexture(def.id, def.color), roughness: 0.55 }), f.tile.x + 0.5, f.tile.y + 0.5, 0.008);
  }

  // ---- Locked areas: caution hatching.
  const areas = sim.areas();
  for (const k of ['B', 'C'] as const) {
    if (areas[k]) continue;
    const a = e.areas[k];
    const h = a.y1 - a.y0 + 1;
    const tex = hatchTexture();
    tex.repeat.set(10 / 2, h / 2);
    owned.push(tex);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    owned.push(mat);
    plane(10, h, mat, 14 + 5, a.y0 + h / 2, 0.02);
    // Rope barrier on posts along the open edge.
    const ry = k === 'B' ? a.y1 + 1 : a.y0;
    for (let x = 14.2; x <= 23.8; x += 2.4) group.add(kit.box(0.08, 0.8, 0.08, '#C9A25E', x, 0, ry));
    group.add(kit.box(9.6, 0.05, 0.05, '#F2B134', 19, 0.7, ry));
  }

  // ---- Cook pads.
  e.pads.forEach((p, i) => {
    const locked = i >= sim.padsUnlocked();
    const tex = locked
      ? outlineTexture('rgba(255,255,255,0.25)', 'rgba(0,0,0,0)', true)
      : showGreen
        ? outlineTexture('#34C759', 'rgba(52,199,89,0.3)')
        : outlineTexture('rgba(255,255,255,0.35)', 'rgba(0,0,0,0)');
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    owned.push(mat);
    plane(0.95, 0.95, mat, p.x + 0.5, p.y + 0.5, 0.015);
  });
  if (showGreen && sim.tutorialStep === 1) {
    const mat = new THREE.MeshBasicMaterial({ map: outlineTexture('#34C759', 'rgba(52,199,89,0.35)'), transparent: true, depthWrite: false });
    owned.push(mat);
    plane(2, 2, mat, 17, 16, 0.016);
    for (const [x, y] of [
      [15, 15],
      [18, 15],
      [15, 16],
      [18, 16],
    ] as [number, number][])
      plane(0.8, 0.8, mat, x + 0.5, y + 0.5, 0.016);
  }

  // ---- Furniture.
  for (const f of sim.furniture) {
    const def = FURNITURE_BY_ID[f.defId];
    if (!def || def.kind === 'floor') continue;
    const obj = furnitureObject(kit, f.defId, f.tile.x, f.tile.y, f.rot);
    if (!obj) continue;
    obj.userData.furnitureId = f.id;
    group.add(obj);
    if (def.kind === 'table' && f.skin) {
      const top = FURNITURE_BY_ID[f.skin];
      if (top) {
        const fp = footprint(def, f.rot);
        const b = kit.bounds(furnitureKey(f.defId, f.rot));
        const h = b ? b.max.y : 0.75;
        const mat = tableTopMaterial(top.id, top.color);
        owned.push(mat);
        plane(fp.w - 0.3, fp.h - 0.3, mat, f.tile.x + fp.w / 2, f.tile.y + fp.h / 2, h + 0.012);
      }
    }
  }

  // ---- Menu board on a post by the order window, facing the camera.
  const menuTex = canvasTex(160, 200, (g) => {
    g.fillStyle = '#6B4A2B';
    g.fillRect(0, 0, 160, 200);
    g.fillStyle = '#23302A';
    g.fillRect(8, 8, 144, 184);
    g.fillStyle = '#FFF8E7';
    g.font = `800 26px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('MENU', 80, 32);
    g.font = `34px ${EMOJI}`;
    sim.menu.slice(0, 9).forEach((id, i) => g.fillText(DISH_BY_ID[id]?.emoji ?? '', 36 + (i % 3) * 44, 80 + Math.floor(i / 3) * 44));
  });
  owned.push(menuTex);
  const boardGeo = new THREE.PlaneGeometry(0.8, 1.0);
  owned.push(boardGeo);
  const board = new THREE.Mesh(boardGeo, new THREE.MeshStandardMaterial({ map: menuTex, side: THREE.DoubleSide, roughness: 0.85 }));
  board.position.set(e.railX + 0.5, 2.0, 15.2);
  board.rotation.x = -0.3;
  board.castShadow = true;
  group.add(board);
  group.add(kit.box(0.08, 1.5, 0.08, '#5A3A22', e.railX + 0.5, 0, 15.1));
  // The aisle rail.
  for (let y = y0; y < y1; y++) if (y < e.entryGap[0]!.y || y > e.entryGap[e.entryGap.length - 1]!.y) group.add(kit.box(0.08, 0.9, 1, '#9AA0A6', e.railX + 0.5, 0, y + 0.5));

  return {
    group,
    dispose() {
      for (const o of owned) o.dispose();
    },
  };
}
