// Every person on screen (you, passers-by, customers, vendors). The body is one skinned
// Blender mesh (chr_body) with a 10-bone skeleton - hips, knees, shoulders, elbows and the
// chest bend smoothly - skinned on the GPU so the whole crowd is a single instanced draw:
// each instance carries its joint angles and its skin / shirt / pants / shoe colours, plus
// sleeve and trouser length. Poses come from keyed motion clips (clips.ts), blended per
// character. Head, hair and hats ride on the neck, the apron on the chest; each is a
// rigid part in one InstancedMesh per part. Without the kit, the old box parts stand in.
import * as THREE from 'three';
import { CH, CHANNELS, type ClipName, type Pose, type ShotName, addShot, fadeIn, poseAt } from './clips';
import type { Kit } from './kit';
import { type HatKind, type Look, hashInt } from './names3d';

/** What a character is doing with its arms (and body). */
export type Act = Exclude<ClipName, 'walk' | 'sit'>;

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

/** The chest leans against the pelvis roll, keeping the shoulders nearly level. */
export function chestRoll(p: Pose): number {
  return -0.8 * (p[CH.roll] as number);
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
  /** Stable id (for blending between actions and easing the head); without one, actions
   * switch instantly. */
  id?: string;
  /** Gait cycle position (cycles, 1 = two steps) and how much it walks (0 .. ~1.4). */
  gait?: number;
  walk?: number;
  /** Extra lift of the whole body (m), on top of the clip's own bounce. */
  bob: number;
  /** A point (map metres) to turn the head toward, when it's in front. */
  lookAt?: { x: number; y: number };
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
  private scale = new THREE.Matrix4();
  private chest = new THREE.Matrix4();
  private head = new THREE.Matrix4();
  private col = new THREE.Color();
  private kitVersion = -1;
  /** Per-character blend state, by id: the action playing, since when, the pose it
   * started from, and the eased head turn. */
  private states = new Map<
    string,
    { act: string; since: number; from: Pose; last: Pose; turn: number; t: number; seen: boolean; walking: boolean; shot: ShotName | null; shotAt: number }
  >();
  private poses = new WeakMap<CharDraw, Pose>();
  private scratch = new Float32Array(CHANNELS);
  /** Skin, shirt and pants as linear RGB, parsed once per look. */
  private rgb = new WeakMap<Look, Float32Array>();

  private rgbOf(L: Look): Float32Array {
    let v = this.rgb.get(L);
    if (!v) {
      v = new Float32Array(9);
      [L.skin, L.shirt, L.pants].forEach((hex, k) => {
        this.col.set(hex);
        v?.set([this.col.r, this.col.g, this.col.b], k * 3);
      });
      this.rgb.set(L, v);
    }
    return v;
  }

  constructor(private kit: Kit) {}

  /** The pose a character is drawn with this frame (computed once, on add). */
  poseOf(c: CharDraw): Pose {
    return this.poses.get(c) ?? this.evaluate(c);
  }

  /** World position of a hand (its grip) for a character added this frame.
   * side +1 = left hand, -1 = right hand. */
  hand(c: CharDraw, side: 1 | -1, out: THREE.Vector3): THREE.Vector3 {
    return CharacterBatch.handAt(c, side, this.poseOf(c), out);
  }

  /** World position of a hand (its grip) for a character in pose p: shoulder, upper arm
   * to the elbow, forearm to the grip, all carried by the chest. */
  static handAt(c: { x: number; y: number; yaw: number; bob: number; look?: Look; seated?: boolean }, side: 1 | -1, p: Pose, out: THREE.Vector3): THREE.Vector3 {
    const bd = c.look ? buildOf(c.look) : { height: 1, girth: 1 };
    const arm = p[side === 1 ? CH.armL : CH.armR] as number;
    const elbow = p[side === 1 ? CH.elbowL : CH.elbowR] as number;
    let x = SKEL.shoulderX * side;
    let y = SKEL.shoulderY - SKEL.upperArm * Math.cos(arm) - SKEL.forearmGrip * Math.cos(arm + elbow) - SKEL.chestY;
    let z = -SKEL.upperArm * Math.sin(arm) - SKEL.forearmGrip * Math.sin(arm + elbow);
    // Chest lean (about X), then twist (about Y), through the waist.
    const lc = Math.cos(p[CH.lean] as number);
    const ls = Math.sin(p[CH.lean] as number);
    [y, z] = [lc * y - ls * z, ls * y + lc * z];
    const rc = Math.cos(chestRoll(p));
    const rs = Math.sin(chestRoll(p));
    [x, y] = [rc * x - rs * y, rs * x + rc * y];
    const tc = Math.cos(p[CH.twist] as number);
    const ts = Math.sin(p[CH.twist] as number);
    [x, z] = [tc * x + ts * z, -ts * x + tc * z];
    y += SKEL.chestY - SKEL.hipY;
    // Pelvis roll about the hips, then its sideways shift.
    const pc = Math.cos(p[CH.roll] as number);
    const ps = Math.sin(p[CH.roll] as number);
    [x, y] = [pc * x - ps * y + (p[CH.shift] as number), ps * x + pc * y + SKEL.hipY];
    const lift = (c.seated ? -0.36 : c.bob + (p[CH.bob] as number)) + y;
    const cy = Math.cos(c.yaw);
    const sy = Math.sin(c.yaw);
    const gx = x * bd.girth;
    const gz = z * bd.girth;
    return out.set(c.x + cy * gx + sy * gz, lift * bd.height, c.y - sy * gx + cy * gz);
  }

  /** Work out c's pose: its clips, faded in from the last action, head eased. */
  private evaluate(c: CharDraw): Pose {
    const t = c.t ?? 0;
    const act: ClipName = c.seated && (!c.act || c.act === 'idle' || c.act === 'eat') ? 'sit' : (c.act ?? 'idle');
    const p = poseAt({ act, t, phase: c.phase, gait: c.gait, walk: c.seated ? 0 : c.walk });
    if (c.seated && c.act === 'eat') {
      // Eating at the table: the eat clip's arms and head over the seated legs.
      const e = poseAt({ act: 'eat', t, phase: c.phase }, this.scratch);
      for (const ch of [CH.armL, CH.armR, CH.elbowL, CH.elbowR, CH.nod]) p[ch] = e[ch] as number;
      p[CH.lean] = 0.1;
    }
    let turn = p[CH.turn] as number;
    if (c.lookAt) {
      // Turn the head toward the point when it's within reach of a glance.
      const dx = c.lookAt.x - c.x;
      const dy = c.lookAt.y - c.y;
      let a = Math.atan2(dx, dy) - c.yaw;
      a = Math.atan2(Math.sin(a), Math.cos(a)) - (p[CH.twist] as number);
      if (Math.abs(a) < 1.9) turn = Math.max(-1.1, Math.min(1.1, a));
    }
    if (c.id) {
      const key = `${act}|${c.seated ? 1 : 0}`;
      let st = this.states.get(c.id);
      if (!st) {
        st = { act: key, since: -1e9, from: p.slice(), last: p.slice(), turn, t, seen: true, walking: (c.walk ?? 0) > 0.35, shot: null, shotAt: 0 };
        this.states.set(c.id, st);
      }
      st.seen = true;
      if (st.act !== key) {
        // A new action: start from where the body is now and blend over.
        st.from.set(st.last);
        st.act = key;
        st.since = t;
      }
      // Setting off or stopping plays a short one-shot on top.
      const walking = !c.seated && (c.walk ?? 0) > 0.35;
      if (walking !== st.walking) {
        st.walking = walking;
        st.shot = walking ? 'start' : 'stop';
        st.shotAt = t;
      }
      if (st.shot) addShot(st.shot, t - st.shotAt, p, act === 'dance' ? 0 : 1);
      const w = fadeIn(t - st.since);
      if (w < 1) for (let i = 0; i < CHANNELS; i++) p[i] = (st.from[i] as number) + ((p[i] as number) - (st.from[i] as number)) * w;
      const dt = Math.max(0, Math.min(0.1, t - st.t));
      st.turn += (turn - st.turn) * Math.min(1, dt * 6);
      st.t = t;
      p[CH.turn] = st.turn;
      st.last.set(p);
    } else p[CH.turn] = turn;
    this.poses.set(c, p);
    return p;
  }

  /** Characters drawn this frame (for name tags). */
  get drawn(): readonly CharDraw[] {
    return this.list;
  }

  begin(): void {
    this.list.length = 0;
    for (const st of this.states.values()) st.seen = false;
  }

  add(c: CharDraw): void {
    this.list.push(c);
    this.evaluate(c);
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
      // The skinned body replaces the torso, sleeve, hand and leg boxes.
      if (this.body && (id === 'torso' || id === 'sleeve' || id === 'hand' || id === 'leg')) continue;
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

  private put(id: PartId, side: number, angle: number, color: string, parent = this.root): void {
    const s = this.slots.get(id);
    if (!s || s.used >= s.cap) return;
    this.local.makeTranslation(s.pivot.x * side, s.pivot.y, s.pivot.z);
    if (angle) this.local.multiply(this.rot.makeRotationX(angle));
    this.m.multiplyMatrices(parent, this.local);
    s.mesh.setMatrixAt(s.used, this.m);
    s.mesh.setColorAt(s.used, this.col.set(color));
    s.used++;
  }

  /** Write every character added since begin() into the instance buffers. */
  end(): void {
    for (const [id, st] of this.states) if (!st.seen) this.states.delete(id);
    const n = this.list.length;
    if (n > this.cap || this.kitVersion !== this.kit.version || !this.slots.size) this.build(Math.max(64, Math.ceil(n / 64) * 64, this.cap));
    for (const s of this.slots.values()) s.used = 0;
    if (this.body) this.body.used = 0;
    for (const c of this.list) {
      const p = this.poseOf(c);
      const lift = c.seated ? -0.36 : c.bob + (p[CH.bob] as number);
      const L = c.look;
      const bd = buildOf(L);
      this.root.makeRotationY(c.yaw).setPosition(c.x, lift * bd.height, c.y);
      this.root.multiply(this.scale.makeScale(bd.girth, bd.height, bd.girth));
      // Hip sway: the pelvis shifts sideways and rolls about the hips, carrying the body.
      this.root.multiply(this.local.makeTranslation(p[CH.shift] as number, SKEL.hipY, 0));
      this.root.multiply(this.rot.makeRotationZ(p[CH.roll] as number)).multiply(this.local.makeTranslation(0, -SKEL.hipY, 0));
      // Chest (lean, roll back level, twist, through the waist) and head (nod, then turn).
      this.chest.multiplyMatrices(this.root, this.local.makeTranslation(0, SKEL.chestY, 0));
      this.chest.multiply(this.rot.makeRotationY(p[CH.twist] as number)).multiply(this.rot.makeRotationZ(chestRoll(p))).multiply(this.rot.makeRotationX(p[CH.lean] as number));
      this.chest.multiply(this.local.makeTranslation(0, -SKEL.chestY, 0));
      this.head.multiplyMatrices(this.chest, this.local.makeTranslation(0, SKEL.neckY, 0));
      this.head.multiply(this.rot.makeRotationY(p[CH.turn] as number)).multiply(this.rot.makeRotationX(p[CH.nod] as number));
      this.head.multiply(this.local.makeTranslation(0, -SKEL.neckY, 0));
      // Joint angles; side +1 is the character's left (it faces +Z).
      const legA = p[CH.legL] as number;
      const legB = p[CH.legR] as number;
      const armA = p[CH.armL] as number;
      const armB = p[CH.armR] as number;
      const kneeA = p[CH.kneeL] as number;
      const kneeB = p[CH.kneeR] as number;
      const elbowA = p[CH.elbowL] as number;
      const elbowB = p[CH.elbowR] as number;
      const b = this.body;
      if (b && b.used < b.cap) {
        const i = b.used++;
        b.mesh.setMatrixAt(i, this.root);
        const i4 = i * 4;
        const i3 = i * 3;
        b.legs[i4] = legA;
        b.legs[i4 + 1] = legB;
        b.legs[i4 + 2] = kneeA;
        b.legs[i4 + 3] = kneeB;
        b.arms[i4] = armA;
        b.arms[i4 + 1] = armB;
        b.arms[i4 + 2] = elbowA;
        b.arms[i4 + 3] = elbowB;
        b.spine[i3] = p[CH.lean] as number;
        b.spine[i3 + 1] = p[CH.twist] as number;
        b.spine[i3 + 2] = chestRoll(p);
        const rgb = this.rgbOf(L);
        for (let k = 0; k < 3; k++) {
          b.skin[i3 + k] = rgb[k] as number;
          b.shirt[i3 + k] = rgb[3 + k] as number;
          b.pants[i3 + k] = rgb[6 + k] as number;
        }
        b.extra[i4] = bd.shoe;
        b.extra[i4 + 1] = bd.longSleeves;
        b.extra[i4 + 2] = bd.longPants;
      } else if (!b) {
        this.put('leg', 1, legA, L.pants);
        this.put('leg', -1, legB, L.pants);
        this.put('torso', 1, 0, L.shirt, this.chest);
        this.put('sleeve', 1, armA, L.shirt, this.chest);
        this.put('hand', 1, armA, L.skin, this.chest);
        this.put('sleeve', -1, armB, L.shirt, this.chest);
        this.put('hand', -1, armB, L.skin, this.chest);
      }
      this.put('head', 1, 0, L.skin, this.head);
      if (c.blink && !c.far) this.put('blink', 1, 0, L.skin, this.head);
      const hat: HatKind = L.hat;
      if (hat !== 'none') this.put(`hat_${hat}`, 1, 0, L.hatColor, this.head);
      if (!c.far && (hat === 'none' || hat === 'bandana' || L.style === 2)) this.put(`hair_${Math.max(0, Math.min(2, L.style))}` as PartId, 1, 0, L.hair, this.head);
      if (c.apron) this.put('apron', 1, 0, c.apron, this.chest);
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
