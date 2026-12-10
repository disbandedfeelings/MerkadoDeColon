// Builds the static 3D street of a district from its generated data: ground, walls,
// instanced building facades, wooden booths with glowing signboards, market parasols,
// wires with bulbs, bunting, parols and lanterns, props and light halos. Rebuilt only
// when the district (or the loaded kit) changes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Building, District, Light, PAL, TILE, Tile, idx } from '../../world/tiles';
import { hash2, paintDecal, paintTile } from '../groundPaint';
import { GRILL_CATEGORIES } from '../soundscape';
import type { Kit } from './kit';
import { hashInt, shopName, stallName } from './names3d';
import { type GroundFx, patchGround, tileLayerMap } from './groundDetail';
import { PBR_ATTR } from './pbr';
import { patchInteriorWindows } from './windows';
import { SWAY_ATTR, makeSway } from './wind';
import { EMOJI, FONT, SignAtlas, canvasTex, glowTexture, textPlane } from './tex';

export const FLOOR_H = 3;
/** Height of the wires strung across the street (m, at the poles). */
const WIRE_H = 4.4;
const WIRE_SAG = 0.55;

export interface Animated {
  tex: THREE.CanvasTexture;
  draw: (t: number, lit: number) => void;
}

export interface VendorSpot {
  x: number;
  y: number;
  yaw: number;
  variant: number;
  category: string;
  /** Where the goods / grill sit (smoke rises here for grill stalls). */
  gx: number;
  gy: number;
}


export interface Built {
  key: string;
  group: THREE.Group;
  ground: THREE.MeshStandardMaterial;
  /** Wetness, rain and time for the street shader. */
  groundFx: GroundFx;
  /** Lit window panes and shopfronts (colour follows the clock). */
  glassLit: THREE.MeshBasicMaterial;
  /** Stall boards and shop signs (one atlas). */
  signs: THREE.MeshBasicMaterial | null;
  animated: Animated[];
  traffic: { lamps: THREE.Mesh[] }[];
  pedestals: THREE.Object3D[];
  halos: THREE.PointsMaterial;
  vendors: VendorSpot[];
  /** Height (m) each light sits at, for the real-time point light pool. */
  lightHeight: Map<Light, number>;
  /** Occluder height per tile (buildings, walls), for camera collision. */
  heights: Float32Array;
  /** Soft light cones under parasol bulbs and lanterns (fade in at night). */
  cones: THREE.MeshBasicMaterial | null;
  /** Rooftop neon signs and their flicker seeds. */
  neons: { mat: THREE.MeshBasicMaterial; seed: number }[];
  /** Bright bulbs (x, y, z triples) the night moths circle. */
  bulbs: number[];
  /** Ceiling fan blades (spun every frame). */
  fans: THREE.Object3D[];
  /** Distance LOD for the buildings: call update with the camera position. */
  lod: BuildingLod;
  /** Far facade material (its lit windows follow the clock). */
  farFacade: THREE.MeshStandardMaterial;
  /** Signs, bulbs and halos mirrored under the street (y flipped): shown through the
   * half-transparent ground when it is wet. Hidden when dry. */
  mirror: THREE.Group;
  dispose(): void;
}

/** A downward cone of light, top at y = 0, 1 m tall and 1 m radius at the bottom; vertex
 * colours fade from the bulb to the ground (drawn additive, so black = nothing). */
function coneGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.06, 1, 1, 18, 4, true).translate(0, -0.5, 0);
  const p = g.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = Math.max(0, 1 + p.getY(i)); // 1 at the top .. 0 at the bottom
    const v = k * k * 0.9;
    col[i * 3] = v;
    col[i * 3 + 1] = v;
    col[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

const PROP_BOX: Record<string, [number, number, number, string]> = {
  street_lamp: [0.15, 3.3, 0.15, '#4A4F57'],
  traffic_light: [0.12, 2.8, 0.12, '#5A5F66'],
  bus_stop: [3, 2.1, 1.1, '#3D6E8F'],
  obelisk: [1.2, 3.4, 1.2, '#9A9CA3'],
  hand_cart: [1, 0.9, 0.6, '#C8553D'],
  umbrella_vendor: [0.6, 1.8, 0.4, '#8A6238'],
  box_stack: [0.7, 0.7, 0.5, '#B08A5A'],
  cooler: [1.8, 0.7, 0.6, '#F5F5F5'],
  wash_basin: [0.8, 0.8, 0.6, '#3DB5FF'],
  water_jug: [0.4, 0.6, 0.4, '#7FC8FF'],
  radio: [0.4, 0.3, 0.2, '#8A5A2B'],
  pole: [0.1, 2.9, 0.1, '#A0A6AD'],
  chest: [1.8, 0.6, 0.6, '#8A5A2B'],
  sofa: [1.9, 0.7, 0.7, '#C8553D'],
  bed: [1.9, 0.5, 1.8, '#FFF8E7'],
  wardrobe: [1.9, 2, 0.6, '#7A4A22'],
  ac_unit: [0.8, 0.6, 0.5, '#D8DCE0'],
  pedestal: [0.8, 0.5, 0.6, '#E9EEF5'],
  cashier: [4.6, 0.9, 0.8, '#3DB5FF'],
  stop_sign: [0.1, 1.4, 0.1, '#666666'],
  tarp_pile: [1.8, 0.3, 0.9, '#5B6B7A'],
};

/** Tindahan pedestal displays (kit keys) per shop section. */
const SHOWCASE: Record<string, string[]> = {
  Stoves: ['furn_grill_basic', 'furn_kawali_standard', 'furn_kaldero_basic', 'furn_grill_deluxe', 'furn_kawali_deluxe'],
  Appliances: ['furn_steamer_basic', 'furn_chiller_standard', 'furn_steamer_deluxe', 'furn_chiller_basic'],
  'Tent Canopies': ['tent_orange_single', 'tent_green_single', 'tent_blue_single', 'tent_red_single'],
  'Tables and Chairs': ['furn_table_plastic', 'furn_monobloc', 'furn_stool', 'furn_table_wood', 'furn_stool_low'],
  'Counters and Table Tops': ['counter_tile', 'counter_steel', 'counter_narra'],
};

export const PARASOL_COLORS = ['orange', 'red', 'pink', 'blue', 'green', 'yellow'] as const;
const PARASOL_HEX: Record<string, string> = { orange: '#F08A24', red: '#D93A2B', pink: '#FF5FA2', blue: '#2F7FD0', green: '#3E9B4F', yellow: '#F2C23A' };

const SHOP_SIGNS: { bg: string; fg: string; glow?: string; border?: string }[] = [
  { bg: '#B71C2C', fg: '#FFF4D6', glow: '#FFB0A0', border: '#FFD9A0' },
  { bg: '#0B4F8A', fg: '#FFFFFF', glow: '#9FD8FF' },
  { bg: '#F2B134', fg: '#2A1A10', border: '#FFF3C4' },
  { bg: '#1E6B45', fg: '#FFFFFF', glow: '#B6FFD0' },
  { bg: '#FFFFFF', fg: '#C8102E', border: '#C8102E' },
  { bg: '#5B1F7A', fg: '#FFE7A6', glow: '#FF9DE0' },
  { bg: '#1B1B22', fg: '#FFD23D', glow: '#FFB000' },
];

/** Fit a model into a cube of `size` metres, base on y = 0, centred. */
export function fitInto(obj: THREE.Object3D, size: number): THREE.Group {
  obj.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(obj);
  const s = b.getSize(new THREE.Vector3());
  const k = size / Math.max(s.x, s.y, s.z, 0.01);
  const c = b.getCenter(new THREE.Vector3());
  obj.position.set(-c.x, -b.min.y, -c.z);
  const g = new THREE.Group();
  g.add(obj);
  g.scale.setScalar(k);
  return g;
}

/** A unit box (bottom at y = 0) with white vertex colours, for the vertex-coloured kit material. */
function whiteGeo(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  return g;
}

/** Collects instances per (geometry, material) and turns each set into one InstancedMesh. */
interface InstSet {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  ms: THREE.Matrix4[];
  cs: THREE.Color[];
  /** Building index each instance belongs to (-1 = always drawn). */
  owners: number[];
  shadow: boolean;
  im?: THREE.InstancedMesh;
}

class Instancer {
  private sets = new Map<string, InstSet>();
  /** Building that instances added now belong to (for distance LOD); -1 = none. */
  owner = -1;
  add(key: string, geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4, color: string | THREE.Color, shadow = true): void {
    let s = this.sets.get(key);
    if (!s) {
      s = { geo, mat, ms: [], cs: [], owners: [], shadow };
      this.sets.set(key, s);
    }
    s.ms.push(m.clone());
    s.cs.push(typeof color === 'string' ? new THREE.Color(color) : color.clone());
    s.owners.push(this.owner);
  }
  build(group: THREE.Group): THREE.InstancedMesh[] {
    const out: THREE.InstancedMesh[] = [];
    for (const s of this.sets.values()) {
      const im = new THREE.InstancedMesh(s.geo, s.mat, s.ms.length);
      s.ms.forEach((m, i) => {
        im.setMatrixAt(i, m);
        im.setColorAt(i, s.cs[i] as THREE.Color);
      });
      im.castShadow = s.shadow;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      group.add(im);
      out.push(im);
      s.im = im;
    }
    return out;
  }
  /** Sets holding building-owned instances (after build). */
  lodSets(): InstSet[] {
    return [...this.sets.values()].filter((s) => s.im && s.owners.some((o) => o >= 0));
  }
}

/** Buildings beyond this distance (m) from the camera draw as flat textured facades. */
export const BUILDING_LOD = 35;

/** Window pattern for far facades: 4 modules across x 4 floors, lit windows in the
 * emissive map. Tinted per building by the instance colour. */
function farFacadeTextures(seed: number): { map: THREE.Texture; glow: THREE.Texture } {
  const draw = (lit: boolean) =>
    canvasTex(128, 192, (g) => {
      g.fillStyle = lit ? '#000000' : '#EDEDED';
      g.fillRect(0, 0, 128, 192);
      for (let fl = 0; fl < 4; fl++)
        for (let i = 0; i < 4; i++) {
          const on = hashInt(seed, i, fl) % 100 < 38;
          const x = i * 32 + 7;
          const y = fl * 48 + 12;
          if (lit) g.fillStyle = on ? '#FFD49A' : '#000000';
          else g.fillStyle = on ? '#C9B48E' : '#3A4250';
          g.fillRect(x, y, 18, 24);
        }
    });
  const map = draw(false);
  const glow = draw(true);
  for (const t of [map, glow]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  return { map, glow };
}

/** The far facade material: UVs repeat with each instance's size (1 tile = 4 m x 4 floors). */
function farFacadeMaterial(seed: number): THREE.MeshStandardMaterial {
  const { map, glow } = farFacadeTextures(seed);
  const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: glow, emissive: new THREE.Color('#FFFFFF'), emissiveIntensity: 0, roughness: 0.9 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      #ifdef USE_INSTANCING
        vec2 farRep = vec2(length(instanceMatrix[0].xyz) / 4.0, length(instanceMatrix[1].xyz) / ${(4 * FLOOR_H).toFixed(1)});
        #ifdef USE_MAP
          vMapUv *= farRep;
        #endif
        #ifdef USE_EMISSIVEMAP
          vEmissiveMapUv *= farRep;
        #endif
      #endif`,
    );
  };
  mat.customProgramCacheKey = () => 'farFacade';
  return mat;
}

/** Near/far swap for buildings: compacts the detailed instance lists to the buildings
 * near the camera and shows a facade quad per face for the rest. */
export class BuildingLod {
  private near: boolean[];
  private lastX = Infinity;
  private lastZ = Infinity;
  private c = new THREE.Color();
  /** Buildings drawn in full detail after the last update. */
  nearCount = 0;

  constructor(
    private sets: InstSet[],
    private far: InstSet | null,
    private rects: { x0: number; z0: number; x1: number; z1: number }[],
  ) {
    this.near = rects.map(() => true);
  }

  update(cx: number, cz: number, force = false): void {
    if (!force && Math.hypot(cx - this.lastX, cz - this.lastZ) < 1.5) return;
    let changed = force || this.lastX === Infinity;
    this.lastX = cx;
    this.lastZ = cz;
    this.nearCount = 0;
    this.rects.forEach((r, i) => {
      const dx = Math.max(r.x0 - cx, 0, cx - r.x1);
      const dz = Math.max(r.z0 - cz, 0, cz - r.z1);
      const n = Math.hypot(dx, dz) < BUILDING_LOD;
      if (n) this.nearCount++;
      if (n !== this.near[i]) {
        this.near[i] = n;
        changed = true;
      }
    });
    if (!changed) return;
    for (const s of this.sets) this.fill(s, (o) => o < 0 || this.near[o] === true);
    if (this.far) this.fill(this.far, (o) => o >= 0 && this.near[o] === false);
  }

  private fill(s: InstSet, keep: (owner: number) => boolean): void {
    const im = s.im;
    if (!im) return;
    let n = 0;
    for (let i = 0; i < s.ms.length; i++) {
      if (!keep(s.owners[i] ?? -1)) continue;
      im.setMatrixAt(n, s.ms[i] as THREE.Matrix4);
      im.setColorAt(n, s.cs[i] ?? this.c.set('#FFFFFF'));
      n++;
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }
}

function lightHeightFor(d: District, l: Light): number {
  if (d.id === 'eatery') return l.y < 5 ? 2.9 : 2.6;
  for (const p of d.props) if (p.kind === 'street_lamp' && Math.abs(p.x - l.x) < 1.2 && Math.abs(p.y - l.y) < 1.2) return 3.3;
  if (d.id === 'home' || d.id === 'shop') return 2.4;
  return 2.3;
}

const buntingMat = makeSway(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 }));

/** Triangle flags hanging along a sagging line from (x0, y0) to (x1, y1). */
function bunting(x0: number, z0: number, x1: number, z1: number, h: number, sag: number, step: number, cols: string[], drop = step * 0.8): THREE.Mesh {
  const pos: number[] = [];
  const col: number[] = [];
  const sway: number[] = [];
  const c = new THREE.Color();
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.floor(len / step));
  const at = (t: number) => [x0 + (x1 - x0) * t, h - Math.sin(t * Math.PI) * sag, z0 + (z1 - z0) * t] as const;
  for (let i = 0; i < n; i++) {
    const a = at(i / n + 0.08 / n);
    const b = at((i + 0.92) / n);
    const m = at((i + 0.5) / n);
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], m[0], m[1] - drop, m[2]);
    // The flags hang off the wire: the tips flutter, the wire stays put.
    sway.push(0.15, 0.15, 1.6);
    c.set(cols[i % cols.length] as string).convertSRGBToLinear();
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute(SWAY_ATTR, new THREE.Float32BufferAttribute(sway, 1));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, buntingMat);
  m.castShadow = true;
  return m;
}

/** Static kit meshes are merged per band of this many tiles along the street. */
const MERGE_BAND = 16;

/** Swap triangle winding (geometry baked under a mirroring transform). */
function flipWinding(g: THREE.BufferGeometry): void {
  const index = g.getIndex();
  if (!index) return;
  const a = index.array;
  for (let i = 0; i < a.length; i += 3) {
    const t = a[i + 1] as number;
    a[i + 1] = a[i + 2] as number;
    a[i + 2] = t;
  }
  index.needsUpdate = true;
}

/** Merge every static kit mesh (booths, goods, parasols, lanterns, props...) into a few
 * meshes per 12-tile band, so a busy street costs dozens of draw calls instead of
 * thousands. Subtrees marked userData.keep (spinning pedestals) are left alone. */
function mergeStatic(group: THREE.Group, kit: Kit): THREE.BufferGeometry[] {
  group.updateMatrixWorld(true);
  const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; sway: boolean }>();
  const taken: THREE.Mesh[] = [];
  const visit = (o: THREE.Object3D) => {
    if (o.userData.keep) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && kit.isKitMaterial(m.material as THREE.Material)) {
      const g = m.geometry.clone();
      const sway = !!g.getAttribute(SWAY_ATTR);
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'color' && name !== 'uv' && name !== PBR_ATTR && name !== SWAY_ATTR) g.deleteAttribute(name);
      g.applyMatrix4(m.matrixWorld);
      if (m.matrixWorld.determinant() < 0) flipWinding(g);
      const band = Math.floor(new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute).getCenter(new THREE.Vector3()).z / MERGE_BAND);
      // Rigid and swaying pieces share a bucket (rigid ones get zero weights): one
      // draw call per band and kind instead of two.
      const glow = kit.isGlow(m.material as THREE.Material);
      const key = `${glow ? 'g' : 's'}:${band}`;
      let b = buckets.get(key);
      if (!b) {
        b = { mat: glow ? kit.glow : kit.solid, geos: [], sway: false };
        buckets.set(key, b);
      }
      if (sway) b.sway = true;
      b.geos.push(g);
      taken.push(m);
    }
    for (const c of o.children) visit(c);
  };
  visit(group);
  for (const m of taken) m.parent?.remove(m);
  const made: THREE.BufferGeometry[] = [];
  for (const b of buckets.values()) {
    if (b.sway) {
      for (const g of b.geos)
        if (!g.getAttribute(SWAY_ATTR)) g.setAttribute(SWAY_ATTR, new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count), 1));
      b.mat = b.mat === kit.glow ? kit.glowSway : kit.solidSway;
    }
    // Merging needs the same attributes everywhere: pieces without a surface read matte.
    for (const g of b.geos) {
      const n = g.getAttribute('position').count;
      if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
      if (!g.getAttribute(PBR_ATTR)) g.setAttribute(PBR_ATTR, new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    }
    const merged = mergeGeometries(b.geos, false);
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, b.mat);
    const glow = kit.isGlow(b.mat);
    mesh.castShadow = !glow;
    mesh.receiveShadow = !glow;
    group.add(mesh);
    made.push(merged);
  }
  return made;
}

// ------------------------------------------------------------------ buildings

interface Face {
  sx: number;
  sz: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  len: number;
  yaw: number;
  dir: 'S' | 'N' | 'E' | 'W';
}

function facesOf(b: Building): Face[] {
  const x0 = b.x;
  const x1 = b.x + b.w;
  const y0 = b.y;
  const y1 = b.y + b.h;
  return [
    { sx: x0, sz: y1, tx: 1, tz: 0, nx: 0, nz: 1, len: b.w, yaw: 0, dir: 'S' },
    { sx: x1, sz: y0, tx: -1, tz: 0, nx: 0, nz: -1, len: b.w, yaw: Math.PI, dir: 'N' },
    { sx: x1, sz: y1, tx: 0, tz: -1, nx: 1, nz: 0, len: b.h, yaw: Math.PI / 2, dir: 'E' },
    { sx: x0, sz: y0, tx: 0, tz: 1, nx: -1, nz: 0, len: b.h, yaw: -Math.PI / 2, dir: 'W' },
  ];
}

const STREET_FACE: Record<Building['side'], Face['dir']> = { W: 'E', E: 'W', S: 'N' };

interface Glass {
  w: number;
  y0: number;
  h: number;
  z: number;
}
const WALL_GLASS: Record<Building['style'], Glass> = {
  plain: { w: 0.56, y0: 0.95, h: 1.3, z: -0.22 },
  heritage: { w: 0.5, y0: 0.8, h: 1.55, z: -0.22 },
  glass: { w: 0.88, y0: 0.3, h: 2.64, z: -0.23 },
};

function buildBuildings(
  d: District,
  kit: Kit,
  inst: Instancer,
  atlas: SignAtlas,
  heights: Float32Array,
  glassLit: THREE.Material,
  glassDark: THREE.Material,
  owned: { dispose(): void }[],
  group: THREE.Group,
  neons: Built['neons'],
  farMat: THREE.Material,
): void {
  const shopSigns: number[] = [];
  const unit = whiteGeo(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const tankGeo = whiteGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 14).translate(0, 0.5, 0));
  owned.push(unit, tankGeo);
  const fallbackModule = whiteGeo(new THREE.BoxGeometry(1, FLOOR_H, 0.3).translate(0, FLOOR_H / 2, -0.15));
  const fallbackPane = whiteGeo(new THREE.BoxGeometry(1, 1, 0.01).translate(0, 0.5, 0));
  owned.push(fallbackModule, fallbackPane);
  const geo = (key: string, fb: THREE.BufferGeometry) => kit.geometry(key) ?? fb;
  const pane = geo('bw_glass', fallbackPane);
  const bh = new Float32Array(d.w * d.h);
  for (const b of d.buildings)
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) if (x >= 0 && y >= 0 && x < d.w && y < d.h) bh[y * d.w + x] = b.floors * FLOOR_H;
  heights.set(bh);
  const outsideH = (x: number, z: number) => {
    const tx = Math.floor(x);
    const ty = Math.floor(z);
    if (tx < 0 || ty < 0 || tx >= d.w || ty >= d.h) return Infinity;
    return bh[ty * d.w + tx] ?? 0;
  };
  const m = new THREE.Matrix4();
  const r = new THREE.Matrix4();
  const s = new THREE.Matrix4();
  const at = (x: number, y: number, z: number, yaw: number, sx = 1, sy = 1, sz = 1) => m.makeRotationY(yaw).setPosition(x, y, z).multiply(s.makeScale(sx, sy, sz));
  const farGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  owned.push(farGeo);
  d.buildings.forEach((b, bi) => {
    const H = b.floors * FLOOR_H;
    const facade = new THREE.Color(b.facade);
    const trim = facade.clone().lerp(new THREE.Color('#FFFFFF'), 0.35);
    const dark = facade.clone().multiplyScalar(0.8);
    const seed = b.x * 31 + b.y * 17;
    // Core (only its roof shows).
    inst.owner = -1;
    inst.add('core', unit, kit.solid, at(b.x + b.w / 2, 0, b.y + b.h / 2, 0, b.w - 0.58, H, b.h - 0.58), b.roof);
    inst.owner = bi;
    const wallKey = `bw_wall_${b.style}`;
    const g = WALL_GLASS[b.style];
    const street = STREET_FACE[b.side];
    for (const f of facesOf(b)) {
      const inner = f.len - 0.6;
      if (inner <= 0.2) continue;
      // Far LOD: one window-textured quad over the whole face.
      if (outsideH(f.sx + f.tx * (f.len / 2) + f.nx * 0.5, f.sz + f.tz * (f.len / 2) + f.nz * 0.5) < H - 0.1)
        inst.add('bw_far', farGeo, farMat, at(f.sx + f.tx * (f.len / 2) + f.nx * 0.02, 0, f.sz + f.tz * (f.len / 2) + f.nz * 0.02, f.yaw, f.len, H, 1), facade, false);
      const n = Math.max(1, Math.round(inner));
      const sx = inner / n;
      const isStreet = f.dir === street;
      for (let i = 0; i < n; i++) {
        const t = 0.3 + (i + 0.5) * sx;
        const px = f.sx + f.tx * t;
        const pz = f.sz + f.tz * t;
        const ox = px + f.nx * 0.5;
        const oz = pz + f.nz * 0.5;
        const nbH = outsideH(ox, oz);
        if (nbH === Infinity) continue;
        for (let fl = 0; fl < b.floors; fl++) {
          if (nbH > fl * FLOOR_H + 0.1) continue;
          const y = fl * FLOOR_H;
          const lit = hashInt(seed, f.yaw * 10, i, fl) % 100 < 38;
          if (fl === 0 && isStreet) {
            if (b.shutter) inst.add('bw_shutter', geo('bw_shutter', fallbackModule), kit.solid, at(px, y, pz, f.yaw, sx), b.shutterColor);
            else {
              inst.add('bw_shopfront', geo('bw_shopfront', fallbackModule), kit.solid, at(px, y, pz, f.yaw, sx), trim);
              const lm = at(px, y + 0.3, pz, f.yaw).multiply(r.makeTranslation(0, 0, -0.08)).multiply(s.makeScale(0.88 * sx, 2.1, 1));
              inst.add('glass_lit', pane, glassLit, lm, hashInt(seed, i) % 3 ? '#FFF3DC' : '#FFE2B0', false);
            }
            continue;
          }
          inst.add(wallKey, geo(wallKey, fallbackModule), kit.solid, at(px, y, pz, f.yaw, sx), facade);
          const gm = at(px, y + g.y0, pz, f.yaw).multiply(r.makeTranslation(0, 0, g.z)).multiply(s.makeScale(g.w * (b.style === 'glass' ? sx : 1), g.h, 1));
          if (lit) inst.add('glass_lit', pane, glassLit, gm, b.style === 'glass' ? '#BFE3FF' : '#FFD49A', false);
          else inst.add('glass_dark', pane, glassDark, gm, b.style === 'glass' ? '#3A5672' : '#2A3340', false);
        }
        if (nbH < H - 0.1) inst.add('bw_cornice', geo('bw_cornice', fallbackModule), kit.solid, at(px, H, pz, f.yaw, sx), trim);
      }
      // Ground-floor shop sign and a rooftop neon on the street face.
      if (isStreet && inner >= 1.6) {
        const cx = f.sx + f.tx * (f.len / 2);
        const cz = f.sz + f.tz * (f.len / 2);
        const len = Math.min(inner - 0.3, 7);
        inst.add('bw_sign_frame', geo('bw_sign_frame', fallbackModule), kit.solid, at(cx, 2.15, cz, f.yaw, len, 1, 1), '#FFFFFF');
        const style = SHOP_SIGNS[hashInt(seed, 3) % SHOP_SIGNS.length] ?? SHOP_SIGNS[0]!;
        // About one shop sign in twelve stutters now and then.
        const flick = hashInt(seed, 5) % 100 < 8 ? 0.1 + (hashInt(seed, 6) % 70) / 100 : 0;
        shopSigns.push(atlas.add(shopName(b.x, b.y, d.seed), style, len - 0.1, 0.66, at(cx + f.nx * 0.175, 2.55, cz + f.nz * 0.175, f.yaw), flick));
        // AC units under some windows.
        for (const ac of b.ac) {
          const t = Math.min(f.len - 0.6, Math.max(0.6, ac.x + 0.5));
          const ay = Math.max(1, ac.floor) * FLOOR_H + 0.25;
          inst.add('box', unit, kit.solid, at(f.sx + f.tx * t + f.nx * 0.22, ay, f.sz + f.tz * t + f.nz * 0.22, f.yaw, 0.7, 0.45, 0.4), '#D8DCE0');
        }
        if (b.sign) {
          const neon = textPlane(b.sign, { height: 0.9, color: '#FFE3F3', glow: PAL.neonPink, px: 72 });
          neon.position.set(cx + f.nx * 0.05, H + 0.75, cz + f.nz * 0.05);
          neon.rotation.y = f.yaw;
          group.add(neon);
          owned.push(neon.geometry, neon.material as THREE.Material);
          neons.push({ mat: neon.material as THREE.MeshBasicMaterial, seed: hashInt(seed, 11) % 100 < 30 ? 0.05 + (hashInt(seed, 12) % 80) / 100 : 0 });
        }
      }
    }
    // Corner piers on every floor.
    const corners: [number, number][] = [
      [b.x + 0.15, b.y + 0.15],
      [b.x + b.w - 0.15, b.y + 0.15],
      [b.x + 0.15, b.y + b.h - 0.15],
      [b.x + b.w - 0.15, b.y + b.h - 0.15],
    ];
    for (const [cx, cz] of corners) for (let fl = 0; fl < b.floors; fl++) inst.add('bw_corner', geo('bw_corner', fallbackModule), kit.solid, at(cx, fl * FLOOR_H, cz, 0), dark);
    // Rooftop clutter.
    const rr = (i: number) => hash2(seed + i, seed * 3 + i);
    for (let i = 0; i < 3; i++) inst.add('box', unit, kit.solid, at(b.x + 0.8 + rr(i) * (b.w - 1.6), H + 0.45, b.y + 0.8 + rr(i + 9) * (b.h - 1.6), 0, 0.6, 0.35, 0.4), '#5A5A62');
    if (b.tank) inst.add('tank', tankGeo, kit.solid, at(b.x + 0.9 + rr(20) * Math.max(0.1, b.w - 1.8), H + 0.45, b.y + 0.9 + rr(21) * Math.max(0.1, b.h - 1.8), 0, 0.9, 0.9, 0.9), '#2F5FD0');
    if (b.antenna) {
      const ax = b.x + b.w * 0.7;
      const az = b.y + 0.8;
      inst.add('box', unit, kit.solid, at(ax, H + 0.45, az, 0, 0.05, 1.8, 0.05), '#B0B4BA');
      inst.add('box', unit, kit.solid, at(ax, H + 1.8, az, 0, 0.8, 0.04, 0.04), '#B0B4BA');
    }
  });
  inst.owner = -1;
  // Every street has one sign that buzzes and drops out.
  if (shopSigns.length) atlas.setFlicker(shopSigns[hashInt(d.seed, 99) % shopSigns.length] as number, 0.95);
}

// ------------------------------------------------------------------ district

export interface BuildOpts {
  /** Sinulog night: festival banner text and parols on every wire. */
  festival?: boolean;
}

/** Place a kit model (skipped when the kit lacks it). Rotation is about Y. */
function put(kit: Kit, group: THREE.Group, key: string, x: number, y: number, z: number, rotY = 0): THREE.Object3D | null {
  const o = kit.make(key);
  if (!o) return null;
  o.position.set(x, y, z);
  o.rotation.y = rotY;
  group.add(o);
  return o;
}

const CEILING = 2.8;

/** The Tindahan: stocked shelves on the walls, fluorescent tubes at every light, ceiling
 * fans, candy jars on the cashier counter and hand-painted posters. */
function dressShop(d: District, kit: Kit, group: THREE.Group, atlas: SignAtlas, fans: THREE.Object3D[]): void {
  // Shelves: the model's back is at z -0.35, so the origin sits 0.35 off the wall face.
  for (let x = 2.2; x <= d.w - 2.2; x += 2.15) put(kit, group, 'int_shelf', x, 0, 1.35);
  for (let z = 3.2; z <= 20.5; z += 2.15) {
    put(kit, group, 'int_shelf', 1.35, 0, z, Math.PI / 2);
    put(kit, group, 'int_shelf', d.w - 1.35, 0, z, -Math.PI / 2);
  }
  for (const l of d.lights) if (l.color === '#EAF6FF') put(kit, group, 'int_fluoro', l.x, CEILING, l.y);
  for (const z of [8, 14, 20]) {
    put(kit, group, 'int_fan_mount', 17.5, CEILING, z);
    const blades = put(kit, group, 'int_fan_blades', 17.5, CEILING - 0.56, z, z);
    if (blades) {
      blades.userData.keep = true;
      fans.push(blades);
    }
  }
  const cashier = d.props.find((p) => p.kind === 'cashier');
  if (cashier) put(kit, group, 'int_candy_jars', cashier.x - 1.2, 0.9, cashier.y - 0.1);
  // Posters on the front wall, either side of the door.
  const posters: [string, string, string][] = [
    ['SALE! BARATO KAAYO', '#FFD23D', '#D93A2B'],
    ['BAWAL ANG UTANG', '#FFFFFF', '#1B1B1B'],
    ['SALAMAT SA PAG-ANHI!', '#3DB5FF', '#FFFFFF'],
    ['BAG-O NGA STOCK', '#FF5FA2', '#FFFFFF'],
  ];
  const m = new THREE.Matrix4();
  posters.forEach(([text, bg, fg], i) => {
    const x = i < 2 ? 5 + i * 5 : 23 + (i - 2) * 5;
    atlas.add(text, { bg, fg, border: fg }, 2.2, 0.7, m.makeRotationY(Math.PI).setPosition(x, 1.9, d.h - 1.02));
  });
}

/** The Balay: Santo Niño altar, a CRT TV, a banig by the bed and laundry on the balcony. */
function dressHome(d: District, kit: Kit, group: THREE.Group, atlas: SignAtlas): void {
  put(kit, group, 'int_altar', 1.16, 0, 4.2, Math.PI / 2);
  const sofa = d.props.find((p) => p.kind === 'sofa');
  if (sofa) put(kit, group, 'int_tv', sofa.x, 0, 1.25);
  const bed = d.props.find((p) => p.kind === 'bed');
  if (bed) put(kit, group, 'int_banig', bed.x - 2.1, 0.005, bed.y - 0.1);
  put(kit, group, 'int_laundry', 13.5, 0, 15.6);
  const m = new THREE.Matrix4();
  atlas.add('HOME SWEET HOME', { bg: '#F5E6C8', fg: '#6A3A1E', border: '#6A3A1E' }, 1.6, 0.4, m.makeTranslation(6.5, 1.9, 1.02));
}

export function buildDistrict(d: District, kit: Kit, opts: BuildOpts = {}): Built {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const inst = new Instancer();
  const atlas = new SignAtlas();
  const heights = new Float32Array(d.w * d.h);

  // ---- Ground: the 2D tile painter baked into one texture, plus a baked light glow map.
  const S = Math.min(32, Math.floor(4096 / Math.max(d.w, d.h)));
  const groundTex = canvasTex(d.w * S, d.h * S, (g) => {
    g.scale(S / TILE, S / TILE);
    for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) paintTile(g, d, x, y, false);
    for (const dc of d.decals) paintDecal(g, dc.kind, dc.x, dc.y, dc.w, dc.h);
  });
  groundTex.anisotropy = 8;
  const G = 8;
  const glowMap = canvasTex(d.w * G, d.h * G, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, d.w * G, d.h * G);
    g.globalCompositeOperation = 'lighter';
    for (const l of d.lights) {
      if (l.dynamic) continue;
      const r = l.r * G * 1.15;
      const grad = g.createRadialGradient(l.x * G, l.y * G, 0, l.x * G, l.y * G, r);
      const c = new THREE.Color(l.color);
      const a = Math.min(1, l.intensity);
      grad.addColorStop(0, `rgba(${(c.r * 255) | 0},${(c.g * 255) | 0},${(c.b * 255) | 0},${a})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(l.x * G - r, l.y * G - r, r * 2, r * 2);
    }
  });
  // Transparent (opacity 1 when dry) so mirrored signs and bulbs under the street can
  // show through it when it rains: cheap wet-street reflections.
  const ground = new THREE.MeshStandardMaterial({ map: groundTex, emissiveMap: glowMap, emissive: new THREE.Color('#FFFFFF'), emissiveIntensity: 0, transparent: true, roughness: 0.92 });
  // High-resolution surface detail per tile (asphalt, pavers, concrete, planks, tiles),
  // wet gloss, puddles and rain ripples: see groundDetail.ts.
  const tileMap = tileLayerMap(d.ground, d.w, d.h);
  const groundFx = patchGround(ground, tileMap, d.w, d.h);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.h), ground);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(d.w / 2, 0, d.h / 2);
  plane.receiveShadow = true;
  plane.renderOrder = -1;
  group.add(plane);
  // Surroundings past the map edge, so the view never shows a void.
  // Drawn first and without depth, so it never hides the reflections below the street.
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(d.w + 300, d.h + 300), new THREE.MeshStandardMaterial({ color: d.id === 'home' || d.id === 'shop' ? '#1A1C28' : '#2A2C34', roughness: 1, depthWrite: false }));
  outer.rotation.x = -Math.PI / 2;
  outer.position.set(d.w / 2, -0.02, d.h / 2);
  outer.receiveShadow = true;
  outer.renderOrder = -2;
  group.add(outer);

  // ---- Buildings: instanced Blender facade modules.
  // Lit panes look into a fake room behind them (windows.ts).
  const glassLit = patchInteriorWindows(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  // Unlit panes mirror the sky and the street (environment map).
  const glassDark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.2 });
  disposables.push(glassLit, glassDark);
  const neons: Built['neons'] = [];
  const farMat = farFacadeMaterial(d.seed);
  disposables.push(farMat, farMat.map as THREE.Texture, farMat.emissiveMap as THREE.Texture);
  buildBuildings(d, kit, inst, atlas, heights, glassLit, glassDark, disposables, group, neons, farMat);
  const cones: { x: number; y: number; z: number; len: number; r: number; color: string }[] = [];

  // ---- Walls not covered by a building: full height (the camera walks the rooms).
  const indoor = d.id === 'home' || d.id === 'shop';
  const wallH = indoor ? 2.8 : 2.6;
  const inBuilding = (x: number, y: number) => d.buildings.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
  const walls: number[] = [];
  for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) if (d.ground[idx(d, x, y)] === Tile.WALL && !inBuilding(x, y)) walls.push(x, y);
  if (walls.length) {
    const wm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, wallH, 1), kit.mat(d.id === 'home' ? '#E7D7B8' : d.id === 'shop' ? '#CFE3F2' : '#3C3A45'), walls.length / 2);
    const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(1.02, 0.08, 1.02), kit.mat(d.id === 'home' ? '#C9B48E' : d.id === 'shop' ? '#9FBCD3' : '#2B2A33'), walls.length / 2);
    const base = new THREE.InstancedMesh(new THREE.BoxGeometry(1.02, 0.14, 1.02), kit.mat(d.id === 'home' ? '#8A6A48' : d.id === 'shop' ? '#6F8FA8' : '#26252D'), walls.length / 2);
    const m = new THREE.Matrix4();
    for (let i = 0; i < walls.length; i += 2) {
      const x = (walls[i] as number) + 0.5;
      const z = (walls[i + 1] as number) + 0.5;
      wm.setMatrixAt(i / 2, m.makeTranslation(x, wallH / 2, z));
      cap.setMatrixAt(i / 2, m.makeTranslation(x, wallH + 0.04, z));
      base.setMatrixAt(i / 2, m.makeTranslation(x, 0.07, z));
      heights[(walls[i + 1] as number) * d.w + (walls[i] as number)] = wallH;
    }
    wm.castShadow = true;
    wm.receiveShadow = true;
    group.add(wm, cap, base);
    disposables.push(wm.geometry, cap.geometry, base.geometry);
  }

  // ---- Parasols over the tents: one per three tiles, tilted towards the aisle.
  for (const t of d.tents) {
    // The camera keeps out from under the canopies.
    for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) if (x >= 0 && y >= 0 && x < d.w && y < d.h) heights[y * d.w + x] = Math.max(heights[y * d.w + x] ?? 0, 3.6);
    const aisle = t.fringe === 'E' ? 1 : -1;
    const n = Math.max(1, Math.round(t.h / 3));
    for (let i = 0; i < n; i++) {
      const h = hashInt(t.x, t.y, i);
      const name = PARASOL_COLORS[h % PARASOL_COLORS.length] as string;
      const cz = t.y + ((i + 0.5) * t.h) / n;
      const cx = t.x + 1.5 - aisle * 0.35;
      let obj = kit.make(`parasol_${name}`);
      if (!obj) {
        obj = new THREE.Group();
        obj.add(kit.box(2.9, 0.1, 2.9, PARASOL_HEX[name] ?? t.color, 0, 2.75, 0));
        obj.add(kit.box(0.07, 2.75, 0.07, '#E0E0E0', 0, 0, 0));
      }
      obj.position.set(cx, 0, cz);
      obj.rotation.set(0, ((h >>> 4) % 7) * 0.05 - 0.15, -aisle * (0.1 + ((h >>> 8) % 5) * 0.025));
      group.add(obj);
      obj.updateMatrix();
      const bulb = new THREE.Vector3(0, 2.3, -0.18).applyMatrix4(obj.matrix);
      cones.push({ x: bulb.x, y: bulb.y - 0.08, z: bulb.z, len: bulb.y - 0.08, r: 1.25, color: '#FFC27A' });
    }
  }

  // ---- Stalls: wooden booth, goods, a glowing signboard and the vendor.
  const vendors: VendorSpot[] = [];
  const boothAt = (x: number, south: number, len: number, side: 'W' | 'E', name: string, puso = false) => {
    const dir = side === 'W' ? 1 : -1;
    if (puso) {
      const p = kit.make('puso_hanging');
      if (p) {
        p.position.set(x + dir * 0.42, 2.2, south - len * 0.28);
        p.rotation.y = Math.PI / 2;
        group.add(p);
      }
    }
    const booth = kit.make('booth');
    if (booth) {
      booth.position.set(x, 0, south);
      booth.scale.set(dir, 1, len / 3);
      group.add(booth);
    } else {
      for (const px of [0.42, -2.36]) for (const pz of [0.1, len - 0.1]) group.add(kit.box(0.1, 2.3, 0.1, '#5E4128', x + dir * px, 0, south - pz));
    }
    const sx = x + dir * 0.6;
    const sz = south - 0.12;
    const board = kit.make('signboard');
    if (board) {
      board.position.set(sx, 2.72, sz);
      group.add(board);
    } else group.add(kit.box(1.8, 0.6, 0.1, '#FFF6E0', sx, 2.42, sz));
    const style = name === 'BAKANTE' ? { bg: '#E9E4D8', fg: '#7A7368' } : { bg: '#FFF6E0', fg: '#2A1A12' };
    const m = new THREE.Matrix4();
    atlas.add(name, style, 1.62, 0.48, m.makeTranslation(sx, 2.72 - 0.005, sz + 0.057));
    atlas.add(name, style, 1.62, 0.48, m.makeRotationY(Math.PI).setPosition(sx, 2.72 - 0.005, sz - 0.057));
  };
  for (const s of d.stalls) {
    const south = s.y + s.len / 2;
    boothAt(s.x, south, s.len, s.side, stallName(s.id, s.category, d.seed), GRILL_CATEGORIES.has(s.category) || hashInt(s.id, 41) % 4 === 0);
    const obj = kit.makeOr(`stall_${slug(s.category)}`, 0.85, 0.85, 2.6, '#8A6238');
    obj.position.set(s.x, 0, south);
    obj.scale.set(s.side === 'E' ? -1 : 1, 1, s.len / 3);
    group.add(obj);
    vendors.push({ x: s.side === 'W' ? s.x - 0.66 : s.x + 0.66, y: s.y - 0.2, yaw: s.side === 'W' ? Math.PI / 2 : -Math.PI / 2, variant: s.vendorVariant, category: s.category, gx: s.x, gy: s.y });
  }
  // Empty slots (tarp piles in the tent columns) get a bare booth marked BAKANTE.
  if (d.stalls.length)
    for (const p of d.props)
      if (p.kind === 'tarp_pile') {
        const side = p.x < d.w / 2 ? 'W' : 'E';
        boothAt(side === 'W' ? p.x + 1 : p.x - 1, p.y + 1, 3, side, 'BAKANTE');
      }

  const fans: THREE.Object3D[] = [];
  if (d.id === 'shop') dressShop(d, kit, group, atlas, fans);
  if (d.id === 'home') dressHome(d, kit, group, atlas);
  // ---- Props.
  const traffic: { lamps: THREE.Mesh[] }[] = [];
  const pedestals: THREE.Object3D[] = [];
  for (const p of d.props) {
    if (p.layer === 'ground') continue;
    if (p.layer === 'sorted') {
      const key = p.kind === 'tarp_pile' ? 'tarp_pile' : `prop_${p.kind}`;
      const dims = PROP_BOX[p.kind] ?? [0.6, 0.6, 0.4, '#999999'];
      const obj = kit.makeOr(key, dims[0], dims[1], dims[2], dims[3]);
      obj.position.set(p.x, 0, p.y);
      if (p.flip) obj.scale.x = -1;
      group.add(obj);
      if (p.kind === 'traffic_light') {
        const head = new THREE.Group();
        head.position.set(p.x + (p.flip ? -0.3 : 0.3), 2.5, p.y);
        head.add(kit.box(0.28, 0.85, 0.24, '#1B1B1B', 0, -0.42, 0));
        const lamps: THREE.Mesh[] = [];
        for (let i = 0; i < 3; i++) {
          const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: '#333333', toneMapped: false }));
          lamp.position.set(0, 0.22 - 0.27 * i - 0.2, 0.13);
          head.add(lamp);
          lamps.push(lamp);
        }
        group.add(head);
        traffic.push({ lamps });
      }
      if (p.kind === 'pedestal') {
        const keys = SHOWCASE[p.label ?? ''];
        const key2 = keys ? keys[((p.variant ?? 0) + Math.floor(p.x)) % keys.length] : undefined;
        const item = key2 ? kit.make(key2) : null;
        const holder = new THREE.Group();
        holder.position.set(p.x, 0.62, p.y - 0.3);
        if (item) holder.add(fitInto(item, 0.7));
        else {
          const icons = ['🔥', '🍳', '🪑', '🧱', '🟧', '⛺', '🧊', '🍲'];
          const sp = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: canvasTex(64, 64, (g) => {
                g.font = `48px ${EMOJI}`;
                g.textAlign = 'center';
                g.textBaseline = 'middle';
                g.fillText(icons[((p.variant ?? 0) + Math.floor(p.x)) % icons.length] as string, 32, 36);
              }),
            }),
          );
          sp.scale.setScalar(0.6);
          sp.position.y = 0.35;
          holder.add(sp);
        }
        holder.userData.phase = p.x;
        holder.userData.keep = true;
        group.add(holder);
        pedestals.push(holder);
      }
      continue;
    }
    // Overhead layer.
    if (p.kind === 'arch') {
      const obj = kit.make('banner_pole');
      if (obj) {
        obj.position.set(p.x, 0, p.y);
        group.add(obj);
      } else {
        group.add(kit.box(0.2, 5, 0.2, '#4A4F57', p.x - 3.3, 0, p.y));
        group.add(kit.box(0.2, 5, 0.2, '#4A4F57', p.x + 3.3, 0, p.y));
        group.add(kit.box(4.8, 1.3, 0.24, '#2A1A12', p.x, 3.75, p.y));
      }
      for (const side of [1, -1]) {
        const label = textPlane(opts.festival ? 'PIT SEÑOR! SINULOG' : (p.label ?? '').toUpperCase(), { height: 0.78, color: '#FFE7A6', glow: '#FF9A3C', px: 80 });
        const geo = label.geometry as THREE.PlaneGeometry;
        if (geo.parameters.width > 4.4) label.scale.setScalar(4.4 / geo.parameters.width);
        label.position.set(p.x, 4.4, p.y + side * 0.13);
        if (side < 0) label.rotation.y = Math.PI;
        group.add(label);
        disposables.push(geo, label.material as THREE.Material);
      }
    } else if (p.kind === 'flags') {
      const cols = ['#D93A2B', '#FFD23D', '#2F5FD0', '#FFF8E7', '#3E9B4F'];
      group.add(bunting(7, p.y, 7 + (18 * 14) / TILE, p.y, 4.3, 0.3, 0.3, cols.slice((p.variant ?? 0) % 5).concat(cols)));
    } else if (p.kind === 'bunting') {
      group.add(bunting(7, p.y, 7 + (34 * 17) / TILE, p.y, 4.1, 0.3, 0.32, ['#D93A2B', '#FFD23D', '#2F5FD0', '#FFF8E7']));
    } else if (p.kind === 'section_sign') {
      const c = p.color ?? PAL.neonPink;
      const m = new THREE.Matrix4();
      atlas.add((p.label ?? '').toUpperCase(), { bg: '#16131F', fg: c, glow: c, border: c }, 2.6, 0.55, m.makeTranslation(p.x, 3.1, p.y + 0.03));
      atlas.add((p.label ?? '').toUpperCase(), { bg: '#16131F', fg: c, glow: c, border: c }, 2.6, 0.55, m.makeRotationY(Math.PI).setPosition(p.x, 3.1, p.y - 0.03));
      group.add(kit.box(0.02, 0.6, 0.02, '#2B2B2B', p.x - 1, 3.35, p.y), kit.box(0.02, 0.6, 0.02, '#2B2B2B', p.x + 1, 3.35, p.y));
    }
  }

  // ---- Wires with bulbs, plus bunting, parols or paper lanterns.
  const mirrorSrc: THREE.Object3D[] = [];
  const bulbColors: number[] = [];
  const bulbPos: number[] = [];
  const wireY = (t: number) => WIRE_H - Math.sin(t * Math.PI) * WIRE_SAG;
  const hang = ['parol_gold', 'parol_red', 'parol_blue'];
  // All the wires are one LineSegments (one draw call).
  const wireSeg: number[] = [];
  d.wires.forEach((w, wi) => {
    const n = 16;
    for (let i = 0; i < n; i++)
      for (const t of [i / n, (i + 1) / n]) wireSeg.push(w.x1 + (w.x2 - w.x1) * t, wireY(t), w.y1 + (w.y2 - w.y1) * t);
    const nb = w.bulbs.length - 1;
    w.bulbs.forEach((c, i) => {
      const t = nb > 0 ? i / nb : 0.5;
      bulbPos.push(w.x1 + (w.x2 - w.x1) * t, wireY(t) - 0.1, w.y1 + (w.y2 - w.y1) * t);
      const col = new THREE.Color(c);
      bulbColors.push(col.r, col.g, col.b);
    });
    const h = hashInt(w.x1, w.y1, wi);
    // Festival nights hang parols on almost every wire.
    const kind = h % 4 === 0 ? 0 : opts.festival ? 1 : 1 + (h % 2);
    if (kind === 0) {
      const b = bunting(w.x1, w.y1 + 0.4, w.x2, w.y2 + 0.4, WIRE_H + 0.1, WIRE_SAG, 0.28, ['#D93A2B', '#FFD23D', '#2F5FD0', '#FFF8E7', '#3E9B4F', '#FF5FA2']);
      group.add(b);
      disposables.push(b.geometry);
    } else {
      const count = kind === 1 ? (opts.festival ? 4 : 2) : 3;
      for (let k = 0; k < count; k++) {
        const t = (k + 1) / (count + 1);
        const key = kind === 1 ? (hang[(h >>> (4 + k * 2)) % hang.length] as string) : 'lantern_red';
        const obj = kit.make(key);
        if (!obj) continue;
        obj.position.set(w.x1 + (w.x2 - w.x1) * t, wireY(t), w.y1 + (w.y2 - w.y1) * t);
        obj.rotation.y = ((h >>> (8 + k)) % 3) * 0.3 - 0.3;
        group.add(obj);
        const lowest = wireY(t) - (kind === 1 ? 0.8 : 0.6);
        cones.push({ x: obj.position.x, y: lowest, z: obj.position.z, len: lowest, r: 1.1, color: kind === 1 ? '#C99A5A' : '#B0603A' });
      }
    }
  });
  if (wireSeg.length) {
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wireSeg, 3));
    const wires = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: '#141414' }));
    group.add(wires);
    disposables.push(wg, wires.material as THREE.Material);
  }
  // Eatery: bulbs strung under the canopy at each light.
  if (d.id === 'eatery')
    for (const l of d.lights)
      if (!l.dynamic && l.color === PAL.bulb && l.y > 5 && l.x < 24) {
        bulbPos.push(l.x, 2.55, l.y);
        const col = new THREE.Color(PAL.bulb);
        bulbColors.push(col.r, col.g, col.b);
      }
  if (bulbPos.length) {
    const nB = bulbPos.length / 3;
    const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), nB);
    const m = new THREE.Matrix4();
    for (let i = 0; i < nB; i++) {
      m.makeTranslation(bulbPos[i * 3] as number, bulbPos[i * 3 + 1] as number, bulbPos[i * 3 + 2] as number);
      im.setMatrixAt(i, m);
      im.setColorAt(i, new THREE.Color(bulbColors[i * 3] ?? 1, bulbColors[i * 3 + 1] ?? 1, bulbColors[i * 3 + 2] ?? 1));
    }
    im.userData.bulbs = true;
    group.add(im);
    mirrorSrc.push(im);
    disposables.push(im.geometry, im.material as THREE.Material);
  }

  // ---- Halos around every static light and bulb.
  const lightHeight = new Map<Light, number>();
  const haloPos: number[] = [...bulbPos];
  const haloCol: number[] = bulbColors.map((c) => c * 0.5);
  for (const l of d.lights) {
    const h = lightHeightFor(d, l);
    lightHeight.set(l, h);
    if (l.dynamic) continue;
    haloPos.push(l.x, h, l.y);
    const c = new THREE.Color(l.color);
    haloCol.push(c.r * l.intensity, c.g * l.intensity, c.b * l.intensity);
  }
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.Float32BufferAttribute(haloPos, 3));
  haloGeo.setAttribute('color', new THREE.Float32BufferAttribute(haloCol, 3));
  const halos = new THREE.PointsMaterial({ size: 0.55, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, opacity: 0, toneMapped: false });
  const haloPts = new THREE.Points(haloGeo, halos);
  group.add(haloPts);
  mirrorSrc.push(haloPts);
  disposables.push(haloGeo);

  // ---- Animated billboards (rooftops) and LED screens.
  const animated: Animated[] = [];
  for (const b of d.buildings) {
    const bb = b.billboard;
    if (!bb) continue;
    const H = b.floors * FLOOR_H;
    const W = Math.max(64, Math.round(bb.w * 48));
    const Hh = Math.max(64, Math.round(bb.h * 48));
    const tex = canvasTex(W, Hh, () => undefined);
    const canvas = tex.image as HTMLCanvasElement;
    const g = canvas.getContext('2d');
    const draw = (t: number, lit: number) => {
      if (!g) return;
      g.fillStyle = '#111522';
      g.fillRect(0, 0, W, Hh);
      if (lit > 0.05) {
        const off = ((t * 60 + bb.phase * 70) % (Hh * 2)) - Hh;
        const grad = g.createLinearGradient(0, off, 0, off + Hh * 2);
        grad.addColorStop(0, bb.c1);
        grad.addColorStop(0.5, bb.c2);
        grad.addColorStop(1, bb.c1);
        g.globalAlpha = 0.35 + 0.65 * lit;
        g.fillStyle = grad;
        g.fillRect(6, 6, W - 12, Hh - 12);
        g.globalAlpha = 1;
      }
      g.save();
      g.translate(W / 2, Hh / 2);
      g.rotate(Math.PI / 2);
      g.font = `bold ${Math.min(30, W * 0.4)}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = lit > 0.05 ? '#FFFFFF' : '#8A8FA0';
      g.fillText(bb.name, 0, 0, Hh - 16);
      g.restore();
      tex.needsUpdate = true;
    };
    draw(0, 0);
    // Stand the billboard up on the roof, facing the street.
    const face = b.side === 'W' ? Math.PI / 2 : b.side === 'E' ? -Math.PI / 2 : Math.PI;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(bb.w, bb.h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    panel.rotation.set(0, face, Math.PI / 2);
    panel.position.set(bb.x + bb.w / 2, H + 0.6 + bb.w / 2, bb.y + bb.h / 2);
    group.add(panel);
    group.add(kit.box(0.12, bb.w + 0.2, 0.12, '#2B2B33', bb.x + bb.w / 2, H, bb.y + bb.h / 2));
    disposables.push(panel.geometry, panel.material as THREE.Material);
    animated.push({ tex, draw });
  }
  for (const s of d.screens) {
    const W = Math.max(64, Math.round(s.w * 48));
    const Hh = 80;
    const tex = canvasTex(W, Hh, () => undefined);
    const canvas = tex.image as HTMLCanvasElement;
    const g = canvas.getContext('2d');
    const msgs = ['MAAYONG GABII!', 'LECHON KING', 'BUKO FRESH', 'SINULOG 2027', 'HALO PALACE'];
    const draw = (t: number) => {
      if (!g) return;
      const x = (t * 90 + s.phase * 40) % W;
      const grad = g.createLinearGradient(x - W, 0, x + W, 0);
      grad.addColorStop(0, PAL.neonBlue);
      grad.addColorStop(0.5, PAL.neonPink);
      grad.addColorStop(1, PAL.neonBlue);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, Hh);
      g.fillStyle = 'rgba(255,255,255,0.95)';
      g.font = `bold 28px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(msgs[Math.floor(t / 4 + s.phase) % msgs.length] as string, W / 2, Hh / 2, W - 10);
      tex.needsUpdate = true;
    };
    draw(0);
    const ph = (s.w * Hh) / W;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(s.w, ph), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    panel.position.set(s.x + s.w / 2, 2.2 + ph / 2, s.y + s.h + 0.06);
    group.add(panel);
    group.add(kit.box(s.w + 0.2, ph + 0.2, 0.1, '#111111', s.x + s.w / 2, 2.1, s.y + s.h));
    group.add(kit.box(0.12, 2.1, 0.12, '#3A3F47', s.x + 0.3, 0, s.y + s.h));
    group.add(kit.box(0.12, 2.1, 0.12, '#3A3F47', s.x + s.w - 0.3, 0, s.y + s.h));
    disposables.push(panel.geometry, panel.material as THREE.Material);
    animated.push({ tex, draw });
  }

  // ---- Light cones (one additive instanced mesh, faded in by the renderer at night).
  let coneMat: THREE.MeshBasicMaterial | null = null;
  if (cones.length) {
    coneMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, color: '#000000' });
    const im = new THREE.InstancedMesh(coneGeometry(), coneMat, cones.length);
    const m = new THREE.Matrix4();
    const sc = new THREE.Matrix4();
    cones.forEach((c, i) => {
      im.setMatrixAt(i, m.makeTranslation(c.x, c.y, c.z).multiply(sc.makeScale(c.r, c.len, c.r)));
      im.setColorAt(i, new THREE.Color(c.color));
    });
    im.renderOrder = 4;
    im.computeBoundingSphere();
    group.add(im);
    disposables.push(im.geometry, coneMat, { dispose: () => im.dispose() });
  }

  for (const g of mergeStatic(group, kit)) disposables.push(g);
  const ims = inst.build(group);
  for (const im of ims) disposables.push({ dispose: () => im.dispose() });
  const lodSets = inst.lodSets();
  const farSet = lodSets.find((s) => s.geo.type === 'PlaneGeometry' && s.mat === farMat) ?? null;
  const lod = new BuildingLod(
    lodSets.filter((s) => s !== farSet),
    farSet,
    d.buildings.map((b) => ({ x0: b.x, z0: b.y, x1: b.x + b.w, z1: b.y + b.h })),
  );
  const signs = atlas.build();
  if (signs) {
    group.add(signs.mesh);
    disposables.push(signs.mesh.geometry, signs.material, signs.texture);
    mirrorSrc.push(signs.mesh);
  }
  // Wet-street reflections: the same geometry and materials, flipped under the ground
  // (three flips the face winding for a negative scale). Drawn before the ground.
  const mirror = new THREE.Group();
  mirror.scale.y = -1;
  mirror.visible = false;
  for (const src of mirrorSrc) {
    const o =
      src instanceof THREE.InstancedMesh
        ? new THREE.InstancedMesh(src.geometry, src.material, src.count)
        : src instanceof THREE.Points
          ? new THREE.Points(src.geometry, src.material)
          : new THREE.Mesh((src as THREE.Mesh).geometry, (src as THREE.Mesh).material);
    if (o instanceof THREE.InstancedMesh && src instanceof THREE.InstancedMesh) {
      o.instanceMatrix.copy(src.instanceMatrix);
      if (src.instanceColor) o.instanceColor = src.instanceColor;
      o.computeBoundingSphere();
    }
    o.renderOrder = -5;
    o.frustumCulled = false;
    mirror.add(o);
  }
  group.add(mirror);

  return {
    key: '',
    group,
    ground,
    groundFx,
    glassLit,
    signs: signs?.material ?? null,
    animated,
    traffic,
    pedestals,
    halos,
    vendors,
    lightHeight,
    heights,
    cones: coneMat,
    neons,
    bulbs: [...bulbPos, ...cones.flatMap((c) => [c.x, c.y + 0.08, c.z])],
    fans,
    mirror,
    lod,
    farFacade: farMat,
    dispose() {
      groundTex.dispose();
      glowMap.dispose();
      tileMap.dispose();
      for (const a of animated) a.tex.dispose();
      halos.dispose();
      for (const x of disposables) x.dispose();
    },
  };
}
