// Every person on screen (you, passers-by, customers, vendors) drawn as blocky Blender
// parts in one InstancedMesh per part: a dozen draw calls for the whole crowd. Each
// part is tinted per instance (skin, shirt, pants, hair, hat) and posed from its pivot.
import * as THREE from 'three';
import type { Kit } from './kit';
import { type HatKind, type Look, hashInt } from './names3d';

/** What a character is doing with its arms (and body). */
export type Act = 'idle' | 'fan' | 'chop' | 'wave' | 'eat' | 'carry' | 'umbrella' | 'dance' | 'drum';

export interface Limbs {
  /** Right / left arm and leg angles about the shoulder / hip (radians, negative = forward). */
  armR: number;
  armL: number;
  legR: number;
  legL: number;
  /** Extra body lift (m). */
  bob: number;
}
/** The skeleton (metres, model space: faces +Z, y up). Must match chr_body in
 * build_models.py (SK_*). L = +X is the character's left. */
export const SKEL = {
  hipX: 0.115,
  hipY: 0.8,
  kneeY: 0.44,
  chestY: 0.95,
  neckY: 1.4,
  shoulderX: 0.33,
  shoulderY: 1.33,
  elbowY: 1.05,
  upperArm: 0.28,
  forearmGrip: 0.33,
};

/** Arm and leg angles for an action at time t (s); `phase` staggers characters. */
export function actLimbs(act: Act, t: number, swing: number, phase = 0): Limbs {
  const walkArm = swing * 0.8;
  const base: Limbs = { armR: walkArm, armL: -walkArm, legR: -swing, legL: swing, bob: 0 };
  const tt = t + phase;
  switch (act) {
    case 'fan': // fanning the coals with the right hand
      return { ...base, armR: -1.25 + Math.sin(tt * 13) * 0.32, armL: -0.35 };
    case 'chop': // knife coming down on the board
      return { ...base, armR: -0.75 + Math.abs(Math.sin(tt * 8)) * -0.45, armL: -0.55 };
    case 'wave': // arm up, hand waving
      return { ...base, armR: -2.75 + Math.sin(tt * 9) * 0.28 };
    case 'eat': {
      // Spoon from plate to mouth once per cycle (1.2 - 2 s, by phase).
      const period = 1.2 + (Math.abs(phase * 97) % 0.8);
      const k = (tt % period) / period;
      const lift = k < 0.35 ? Math.sin((k / 0.35) * Math.PI) : 0;
      return { ...base, armR: -0.55 - lift * 1.35, armL: -0.55 };
    }
    case 'carry':
      return { ...base, armR: -1.1, armL: -1.1 };
    case 'umbrella':
      return { ...base, armR: -1.25, armL: -walkArm };
    case 'dance': {
      const s = Math.sin(tt * 6);
      return { armR: -2.4 + s * 0.6, armL: -2.4 - s * 0.6, legR: s * 0.35, legL: -s * 0.35, bob: Math.abs(s) * 0.08 };
    }
    case 'drum': {
      const s = Math.sin(tt * 14);
      return { ...base, armR: -1.0 + s * 0.35, armL: -1.0 - s * 0.35 };
    }
    default:
      return base;
  }
}

/** A stall vendor's standing job: grill stalls fan the coals, others chop or mind the
 * stall (waving at passers-by is decided live). Deterministic per stall. */
export function vendorAct(category: string, index: number, grill: boolean): Act {
  if (grill) return 'fan';
  return hashInt(index, category.length, 31) % 3 === 0 ? 'chop' : 'idle';
}

/** Is this character blinking at time t? (~4% of the time, staggered by id.) */
export function blinking(t: number, id: number): boolean {
  const period = 3.4 + (hashInt(id, 77) % 140) / 100;
  return (t + (hashInt(id) % 1000) / 250) % period < 0.14;
}

export interface CharDraw {
  x: number;
  y: number;
  yaw: number;
  /** Walk swing (radians at the hip), 0 when standing. */
  swing: number;
  /** Vertical bob of the whole body (m). */
  bob: number;
  seated: boolean;
  look: Look;
  apron?: string;
  bag?: boolean;
  castShadow?: boolean;
  act?: Act;
  /** Animation time (s) for the action, and a per-character phase offset. */
  t?: number;
  phase?: number;
  blink?: boolean;
  /** Far away: skip hats, hair, bags and blinks (fewer instances). */
  far?: boolean;
}

// ---------------------------------------------------------------- GPU skinning

/** Per-vertex skin data from the kit: (boneA + 16 * region, boneB, weight of B). */
export const SKIN_ATTR = '_skin';
/** Per-instance joint angles: thigh L/R, knee L/R | upper arm L/R, elbow L/R. */
const LEGS_ATTR = 'aLegs';
const ARMS_ATTR = 'aArms';
/** Per-instance chest lean, twist and roll. */
const SPINE_ATTR = 'aSpine';

const SKIN_HEAD = /* glsl */ `
attribute vec3 ${SKIN_ATTR};
attribute vec4 ${LEGS_ATTR};
attribute vec4 ${ARMS_ATTR};
attribute vec3 ${SPINE_ATTR};
// Rotation about X through a pivot at height y (all joints sit on z = 0).
mat4 skRot(float a, float y) {
  float c = cos(a); float s = sin(a);
  return mat4(1.0, 0.0, 0.0, 0.0, 0.0, c, s, 0.0, 0.0, -s, c, 0.0, 0.0, y - c * y, -s * y, 1.0);
}
// Chest: lean (about X), roll (about Z), then twist (about Y), through the waist.
mat4 skChest() {
  float c = cos(${SPINE_ATTR}.y); float s = sin(${SPINE_ATTR}.y);
  mat4 tw = mat4(c, 0.0, -s, 0.0, 0.0, 1.0, 0.0, 0.0, s, 0.0, c, 0.0, 0.0, 0.0, 0.0, 1.0);
  float rc = cos(${SPINE_ATTR}.z); float rs = sin(${SPINE_ATTR}.z);
  mat4 rl = mat4(rc, rs, 0.0, 0.0, -rs, rc, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0);
  mat4 up = mat4(1.0); up[3].y = ${SKEL.chestY.toFixed(3)};
  mat4 down = mat4(1.0); down[3].y = -${SKEL.chestY.toFixed(3)};
  return up * tw * rl * down * skRot(${SPINE_ATTR}.x, ${SKEL.chestY.toFixed(3)});
}
mat4 skBone(float id) {
  if (id < 0.5) return mat4(1.0);
  if (id > 8.5) return skChest();
  if (id < 2.5) { mat4 t = skRot(${LEGS_ATTR}.x, ${SKEL.hipY.toFixed(3)}); return id < 1.5 ? t : t * skRot(${LEGS_ATTR}.z, ${SKEL.kneeY.toFixed(3)}); }
  if (id < 4.5) { mat4 t = skRot(${LEGS_ATTR}.y, ${SKEL.hipY.toFixed(3)}); return id < 3.5 ? t : t * skRot(${LEGS_ATTR}.w, ${SKEL.kneeY.toFixed(3)}); }
  if (id < 6.5) { mat4 t = skChest() * skRot(${ARMS_ATTR}.x, ${SKEL.shoulderY.toFixed(3)}); return id < 5.5 ? t : t * skRot(${ARMS_ATTR}.z, ${SKEL.elbowY.toFixed(3)}); }
  mat4 t = skChest() * skRot(${ARMS_ATTR}.y, ${SKEL.shoulderY.toFixed(3)}); return id < 7.5 ? t : t * skRot(${ARMS_ATTR}.w, ${SKEL.elbowY.toFixed(3)});
}
float skRegion() { return floor((${SKIN_ATTR}.x + 0.5) / 16.0); }
// Linear blend of the vertex's two bones. Geometry without skin data reads zeros: bone 0,
// weight 0, which is the identity, so this is safe on any material.
mat4 skMatrix() {
  float a = ${SKIN_ATTR}.x - 16.0 * skRegion();
  return skBone(a) * (1.0 - ${SKIN_ATTR}.z) + skBone(${SKIN_ATTR}.y) * ${SKIN_ATTR}.z;
}
`;

/** Make a material skin chr_body (and leave everything else as it was). Works on lit,
 * depth and normal materials; chains any onBeforeCompile it already has. With tint, it
 * also colours the body by region from per-instance colours. */
export function patchSkinning<T extends THREE.Material>(mat: T, tint = false): T {
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  (mat as unknown as { defaultAttributeValues: Record<string, number[]> }).defaultAttributeValues = {
    ...((mat as unknown as { defaultAttributeValues?: Record<string, number[]> }).defaultAttributeValues ?? {}),
    [SKIN_ATTR]: [0, 0, 0],
    [LEGS_ATTR]: [0, 0, 0, 0],
    [ARMS_ATTR]: [0, 0, 0, 0],
    [SPINE_ATTR]: [0, 0, 0],
  };
  mat.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    let head = SKIN_HEAD;
    let tintBody = '';
    if (tint) {
      head += `
attribute vec3 aSkinCol;
attribute vec3 aShirtCol;
attribute vec3 aPantsCol;
attribute vec4 aExtra; // shoe r g b packed as luma-ish grey + long sleeves + long trousers
varying vec3 vTint;
varying float vRough;`;
      tintBody = `
  {
    float reg = skRegion();
    vec3 shoe = vec3(aExtra.x);
    if (aExtra.x > 1.5) shoe = vec3(0.12, 0.2, 0.32) * (aExtra.x - 1.5); // blue tsinelas
    vTint = reg < 0.5 ? aSkinCol : reg < 1.5 ? aShirtCol : reg < 2.5 ? aPantsCol : reg < 3.5 ? shoe
      : reg < 4.5 ? mix(aSkinCol, aShirtCol, aExtra.y) : mix(aSkinCol, aPantsCol, aExtra.z);
    bool bare = reg < 0.5 || (reg > 3.5 && reg < 4.5 && aExtra.y < 0.5) || (reg > 4.5 && aExtra.z < 0.5);
    vRough = bare ? 0.55 : reg > 2.5 && reg < 3.5 ? 0.5 : 0.88;
  }`;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTint;\nvarying float vRough;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vTint;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = vRough;');
    }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${head}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = mat3(skMatrix()) * objectNormal;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n  transformed = (skMatrix() * vec4(transformed, 1.0)).xyz;${tintBody}`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}|skin${tint ? 't' : ''}`;
  return mat;
}

/** Per-character variety derived from its look: build and clothing cut. */
interface Build {
  height: number;
  girth: number;
  longSleeves: number;
  longPants: number;
  /** Shoe colour code for the shader: 0..1 grey level, or 1.5 + k for blue tsinelas. */
  shoe: number;
}
const SHOES = [0.06, 0.06, 0.18, 0.75, 1.5 + 1.6];
const builds = new WeakMap<Look, Build>();
function strHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** Height, build and clothing cut for a look (deterministic, so a character keeps them). */
export function buildOf(look: Look): Build {
  let b = builds.get(look);
  if (!b) {
    const h = strHash(`${look.skin}|${look.shirt}|${look.pants}|${look.hair}|${look.style}|${look.hat}`);
    b = {
      height: 0.94 + ((h % 1000) / 1000) * 0.11,
      girth: 0.93 + (((h >>> 10) % 1000) / 1000) * 0.17,
      longSleeves: (h >>> 20) % 10 < 3 ? 1 : 0,
      longPants: (h >>> 24) % 4 === 0 ? 0 : 1,
      shoe: SHOES[(h >>> 27) % SHOES.length] as number,
    };
    builds.set(look, b);
  }
  return b;
}

type PartId = 'head' | 'blink' | 'hair_0' | 'hair_1' | 'hair_2' | 'hat_fedora' | 'hat_cap' | 'hat_salakot' | 'hat_bandana' | 'torso' | 'apron' | 'bag' | 'sleeve' | 'hand' | 'leg';

const PARTS: PartId[] = ['head', 'blink', 'hair_0', 'hair_1', 'hair_2', 'hat_fedora', 'hat_cap', 'hat_salakot', 'hat_bandana', 'torso', 'apron', 'bag', 'sleeve', 'hand', 'leg'];

/** Instances of a part per character: limbs come in pairs. */
export function partsPerChar(id: string): number {
  return id === 'sleeve' || id === 'hand' || id === 'leg' ? 2 : 1;
}

/** Stand-in boxes (size, offset from pivot) and pivots, matching build_models.py. */
const FALLBACK: Record<PartId, { size: [number, number, number]; off: [number, number, number]; pivot: [number, number, number] }> = {
  head: { size: [0.4, 0.4, 0.38], off: [0, 0.22, 0], pivot: [0, 1.4, 0] },
  blink: { size: [0.26, 0.09, 0.02], off: [0, 0.23, 0.2], pivot: [0, 1.4, 0] },
  hair_0: { size: [0.43, 0.1, 0.41], off: [0, 0.41, 0], pivot: [0, 1.4, 0] },
  hair_1: { size: [0.43, 0.1, 0.41], off: [0, 0.41, 0], pivot: [0, 1.4, 0] },
  hair_2: { size: [0.43, 0.1, 0.41], off: [0, 0.41, 0], pivot: [0, 1.4, 0] },
  hat_fedora: { size: [0.66, 0.24, 0.64], off: [0, 0.5, 0], pivot: [0, 1.4, 0] },
  hat_cap: { size: [0.44, 0.13, 0.43], off: [0, 0.44, 0], pivot: [0, 1.4, 0] },
  hat_salakot: { size: [0.8, 0.22, 0.8], off: [0, 0.48, 0], pivot: [0, 1.4, 0] },
  hat_bandana: { size: [0.44, 0.12, 0.42], off: [0, 0.36, 0], pivot: [0, 1.4, 0] },
  torso: { size: [0.52, 0.6, 0.28], off: [0, 0.3, 0], pivot: [0, 0.8, 0] },
  apron: { size: [0.46, 0.62, 0.03], off: [0, 0.15, 0.152], pivot: [0, 0.8, 0] },
  bag: { size: [0.07, 0.24, 0.26], off: [0.3, 0.06, 0], pivot: [0, 0.8, 0] },
  sleeve: { size: [0.18, 0.36, 0.22], off: [0, -0.14, 0], pivot: [0.355, 1.36, 0] },
  hand: { size: [0.16, 0.3, 0.2], off: [0, -0.45, 0], pivot: [0.355, 1.36, 0] },
  leg: { size: [0.22, 0.8, 0.25], off: [0, -0.4, 0], pivot: [0.115, 0.8, 0] },
};

interface Slot {
  mesh: THREE.InstancedMesh;
  pivot: THREE.Vector3;
  used: number;
  /** Instances the buffers hold; drawing more than this makes WebGL drop the whole draw. */
  cap: number;
}

/** The skinned body: one InstancedMesh and its per-instance arrays. */
interface Body {
  mesh: THREE.InstancedMesh;
  legs: Float32Array;
  arms: Float32Array;
  spine: Float32Array;
  skin: Float32Array;
  shirt: Float32Array;
  pants: Float32Array;
  extra: Float32Array;
  used: number;
  cap: number;
}

export class CharacterBatch {
  readonly group = new THREE.Group();
  private slots = new Map<PartId, Slot>();
  private body: Body | null = null;
  /** Lit body material (region tints) and its shadow-depth twin, both skinned. */
  private bodyMat = patchSkinning(new THREE.MeshStandardMaterial({ vertexColors: true }), true);
  private bodyDepth = patchSkinning(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
  private cap = 0;
  private list: CharDraw[] = [];
  private m = new THREE.Matrix4();
  private root = new THREE.Matrix4();
  private local = new THREE.Matrix4();
  private rot = new THREE.Matrix4();
  private col = new THREE.Color();
  private kitVersion = -1;

  constructor(private kit: Kit) {}

  /** World position of a hand tip for a character drawn with these limbs.
   * side +1 = left hand, -1 = right hand. */
  static handAt(c: { x: number; y: number; yaw: number; bob: number }, side: 1 | -1, angle: number, out: THREE.Vector3): THREE.Vector3 {
    const reach = 0.6;
    // Local (model faces +Z): shoulder at (0.355 side, 1.36, 0), arm rotated about X.
    const lx = 0.355 * side;
    const ly = 1.36 - reach * Math.cos(angle);
    const lz = -reach * Math.sin(angle);
    const cy = Math.cos(c.yaw);
    const sy = Math.sin(c.yaw);
    return out.set(c.x + cy * lx + sy * lz, c.bob + ly, c.y - sy * lx + cy * lz);
  }

  /** Characters drawn this frame (for name tags). */
  get drawn(): readonly CharDraw[] {
    return this.list;
  }

  begin(): void {
    this.list.length = 0;
  }

  add(c: CharDraw): void {
    this.list.push(c);
  }

  private build(cap: number): void {
    for (const s of this.slots.values()) {
      this.group.remove(s.mesh);
      s.mesh.dispose();
    }
    this.slots.clear();
    if (this.body) {
      this.group.remove(this.body.mesh);
      this.body.mesh.geometry.dispose();
      this.body.mesh.dispose();
      this.body = null;
    }
    this.cap = cap;
    this.kitVersion = this.kit.version;
    const bodyPart = this.kit.part('chr_body');
    if (bodyPart && bodyPart.geo.getAttribute(SKIN_ATTR)) {
      const geo = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color', SKIN_ATTR]) {
        const a = bodyPart.geo.getAttribute(name);
        if (a) geo.setAttribute(name, a);
      }
      geo.setIndex(bodyPart.geo.getIndex());
      const mk = (n: number) => new Float32Array(cap * n);
      const b: Body = { mesh: new THREE.InstancedMesh(geo, this.bodyMat, cap), legs: mk(4), arms: mk(4), spine: mk(3), skin: mk(3), shirt: mk(3), pants: mk(3), extra: mk(4), used: 0, cap };
      const attr = (arr: Float32Array, n: number) => new THREE.InstancedBufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(LEGS_ATTR, attr(b.legs, 4));
      geo.setAttribute(ARMS_ATTR, attr(b.arms, 4));
      geo.setAttribute(SPINE_ATTR, attr(b.spine, 3));
      geo.setAttribute('aSkinCol', attr(b.skin, 3));
      geo.setAttribute('aShirtCol', attr(b.shirt, 3));
      geo.setAttribute('aPantsCol', attr(b.pants, 3));
      geo.setAttribute('aExtra', attr(b.extra, 4));
      b.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      b.mesh.customDepthMaterial = this.bodyDepth;
      b.mesh.frustumCulled = false;
      b.mesh.castShadow = true;
      b.mesh.receiveShadow = true;
      b.mesh.count = 0;
      this.group.add(b.mesh);
      this.body = b;
    }
    for (const id of PARTS) {
      const part = this.kit.part(`chr_${id}`);
      let geo: THREE.BufferGeometry;
      let pivot: THREE.Vector3;
      if (part) {
        geo = part.geo;
        pivot = part.pivot;
      } else {
        const f = FALLBACK[id];
        geo = new THREE.BoxGeometry(...f.size);
        geo.translate(...f.off);
        const white = new Float32Array(geo.getAttribute('position').count * 3).fill(1);
        geo.setAttribute('color', new THREE.BufferAttribute(white, 3));
        pivot = new THREE.Vector3(...f.pivot);
      }
      const n = cap * partsPerChar(id);
      const mesh = new THREE.InstancedMesh(geo, this.kit.solid, n);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.count = 0;
      this.group.add(mesh);
      this.slots.set(id, { mesh, pivot: pivot.clone(), used: 0, cap: n });
    }
  }

  private put(id: PartId, side: number, angle: number, color: string): void {
    const s = this.slots.get(id);
    if (!s || s.used >= s.cap) return;
    this.local.makeTranslation(s.pivot.x * side, s.pivot.y, s.pivot.z);
    if (angle) this.local.multiply(this.rot.makeRotationX(angle));
    this.m.multiplyMatrices(this.root, this.local);
    s.mesh.setMatrixAt(s.used, this.m);
    s.mesh.setColorAt(s.used, this.col.set(color));
    s.used++;
  }

  /** Write every character added since begin() into the instance buffers. */
  end(): void {
    const n = this.list.length;
    if (n > this.cap || this.kitVersion !== this.kit.version || !this.slots.size) this.build(Math.max(64, Math.ceil(n / 64) * 64, this.cap));
    for (const s of this.slots.values()) s.used = 0;
    if (this.body) this.body.used = 0;
    for (const c of this.list) {
      const limbs = c.seated && (!c.act || c.act === 'idle' || c.act === 'eat') ? null : actLimbs(c.act ?? 'idle', c.t ?? 0, c.swing, c.phase ?? 0);
      const lift = c.seated ? -0.36 : c.bob + (limbs?.bob ?? 0);
      this.root.makeRotationY(c.yaw).setPosition(c.x, lift, c.y);
      const L = c.look;
      let legA: number, legB: number, armA: number, armB: number;
      if (c.seated) {
        legA = legB = -1.45;
        const eat = c.act === 'eat' ? actLimbs('eat', c.t ?? 0, 0, c.phase ?? 0) : null;
        armB = eat ? eat.armR : -0.55; // right arm = side -1
        armA = -0.55;
      } else {
        const l = limbs as Limbs;
        // side +1 is the character's left (it faces +Z).
        legA = l.legL;
        legB = l.legR;
        armA = l.armL;
        armB = l.armR;
      }
      this.put('leg', 1, legA, L.pants);
      this.put('leg', -1, legB, L.pants);
      this.put('torso', 1, 0, L.shirt);
      this.put('sleeve', 1, armA, L.shirt);
      this.put('hand', 1, armA, L.skin);
      this.put('sleeve', -1, armB, L.shirt);
      this.put('hand', -1, armB, L.skin);
      this.put('head', 1, 0, L.skin);
      if (c.blink && !c.far) this.put('blink', 1, 0, L.skin);
      const hat: HatKind = L.hat;
      if (hat !== 'none') this.put(`hat_${hat}`, 1, 0, L.hatColor);
      if (!c.far && (hat === 'none' || hat === 'bandana' || L.style === 2)) this.put(`hair_${Math.max(0, Math.min(2, L.style))}` as PartId, 1, 0, L.hair);
      if (c.apron) this.put('apron', 1, 0, c.apron);
      if (c.bag && !c.far) this.put('bag', 1, 0, L.bagColor);
    }
    if (this.body) {
      const b = this.body;
      b.mesh.count = b.used;
      b.mesh.instanceMatrix.needsUpdate = true;
      for (const name of [LEGS_ATTR, ARMS_ATTR, SPINE_ATTR, 'aSkinCol', 'aShirtCol', 'aPantsCol', 'aExtra']) (b.mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute).needsUpdate = true;
    }
    for (const s of this.slots.values()) {
      s.mesh.count = s.used;
      s.mesh.instanceMatrix.needsUpdate = true;
      if (s.mesh.instanceColor) s.mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const s of this.slots.values()) s.mesh.dispose();
    if (this.body) {
      this.body.mesh.geometry.dispose();
      this.body.mesh.dispose();
    }
    this.bodyMat.dispose();
    this.bodyDepth.dispose();
  }
}
