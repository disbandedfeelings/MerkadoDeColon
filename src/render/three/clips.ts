// Character motion clips: hand-keyed poses for the skinned body (chars.ts), baked once
// into a table of frames (the data a vertex-animation texture would hold) and sampled per
// character each frame. A pose is 15 numbers: hip, knee, shoulder and elbow angles per
// side, the chest's lean and twist, the head's nod and turn, the body's lift, and the
// pelvis's roll and sideways shift (hip sway). Short one-shot clips (starting off,
// stopping) are layered on top.
//
// Angles are radians about the joint. Limbs: negative = forward (thigh up, arm raised),
// knee positive = heel back, elbow negative = forearm up. Chest and head: lean / nod
// positive = forward, twist / turn positive = toward the character's left. Pelvis roll
// positive = left hip up; shift (m) positive = toward the left.

export const CH = {
  legL: 0,
  legR: 1,
  kneeL: 2,
  kneeR: 3,
  armL: 4,
  armR: 5,
  elbowL: 6,
  elbowR: 7,
  lean: 8,
  twist: 9,
  nod: 10,
  turn: 11,
  bob: 12,
  roll: 13,
  shift: 14,
} as const;
export const CHANNELS = 15;
export type Channel = keyof typeof CH;
export type Pose = Float32Array;

/** What a character does with its body. The walk and idle are the lower body; the rest
 * are actions laid over them (dance and sit take the whole body). */
export type ClipName = 'walk' | 'idle' | 'sit' | 'fan' | 'chop' | 'wave' | 'eat' | 'carry' | 'umbrella' | 'dance' | 'drum';

interface ClipDef {
  /** Loop length: seconds, or for the walk, one gait cycle (two steps). */
  period: number;
  /** Keyframes, evenly spaced over the period (looping, smoothed with Catmull-Rom). A
   * single value holds the channel still. */
  keys: Partial<Record<Channel, number[]>>;
}

// ---------------------------------------------------------------- the clips

// Walk: 8 keys per gait cycle of the right leg (the left runs half a cycle behind):
// heel strike, loading, mid-stance, terminal stance, toe off, initial swing, mid swing,
// terminal swing. The knee folds most just after toe off; the arms swing against the legs
// (and lag a little); the chest twists with the arms and the head turns back against it.
const THIGH = [-0.42, -0.3, -0.08, 0.12, 0.24, 0.05, -0.28, -0.45];
const KNEE = [0.06, 0.26, 0.12, 0.08, 0.46, 1.0, 0.56, 0.1];
const half = (a: number[]) => [...a.slice(4), ...a.slice(0, 4)];
const ARM_R = half(THIGH).map((v) => v * 0.75);
const ELBOW = [-0.2, -0.22, -0.3, -0.4, -0.42, -0.36, -0.27, -0.21];
const TWIST = ARM_R.map((v) => v * 0.24);

const CLIPS: Record<ClipName, ClipDef> = {
  walk: {
    period: 1,
    keys: {
      legR: THIGH,
      legL: half(THIGH),
      kneeR: KNEE,
      kneeL: half(KNEE),
      armR: ARM_R,
      armL: half(ARM_R),
      elbowR: ELBOW,
      elbowL: half(ELBOW),
      twist: TWIST,
      turn: TWIST.map((v) => -v * 0.7),
      lean: [0.06],
      nod: [-0.04],
      // Lowest at each heel strike (double support), highest over the standing leg.
      bob: [0, 0.012, 0.026, 0.012, 0, 0.012, 0.026, 0.012],
      // Hip sway: the pelvis moves over the standing foot (right, then left) and dips on
      // the side of the swinging leg.
      shift: [0, -0.016, -0.024, -0.016, 0, 0.016, 0.024, 0.016],
      roll: [0, -0.022, -0.034, -0.022, 0, 0.022, 0.034, 0.022],
    },
  },
  // Standing: breathing, a slow shift of weight from foot to foot, and a look around.
  idle: {
    period: 8,
    keys: {
      legL: [0.02, 0.0, -0.03, 0.0, 0.02, 0.03, 0.0, 0.02],
      legR: [-0.02, 0.0, 0.03, 0.0, -0.02, -0.03, 0.0, -0.02],
      kneeL: [0.03, 0.06, 0.1, 0.06, 0.03, 0.02, 0.03, 0.03],
      kneeR: [0.08, 0.05, 0.02, 0.05, 0.08, 0.1, 0.08, 0.08],
      armL: [0.04, 0.02, 0.0, 0.02, 0.05, 0.06, 0.05, 0.04],
      armR: [0.03, 0.05, 0.06, 0.04, 0.02, 0.01, 0.02, 0.03],
      elbowL: [-0.14, -0.16, -0.18, -0.16, -0.14, -0.12, -0.13, -0.14],
      elbowR: [-0.15, -0.13, -0.12, -0.14, -0.16, -0.18, -0.16, -0.15],
      lean: [0.0, 0.015, 0.0, 0.015, 0.0, 0.015, 0.0, 0.015],
      twist: [0.0, 0.02, 0.03, 0.02, 0.0, -0.02, -0.03, -0.02],
      nod: [0.0, 0.0, 0.05, 0.05, -0.03, 0.0, 0.0, 0.0],
      turn: [0.0, 0.0, 0.4, 0.42, 0.05, 0.0, -0.3, -0.28],
      bob: [0, 0.004, 0, 0.004, 0, 0.004, 0, 0.004],
      // Weight on the left foot, then the right (with the knees above).
      shift: [0.012, 0.004, -0.01, 0.004, 0.012, 0.016, 0.014, 0.012],
      roll: [0.012, 0.004, -0.01, 0.004, 0.012, 0.016, 0.014, 0.012],
    },
  },
  // Seated at a table: thighs on the seat, shins hanging, forearms on the table top.
  sit: {
    period: 6,
    keys: {
      legL: [-1.5],
      legR: [-1.5],
      kneeL: [1.5, 1.44, 1.5, 1.56],
      kneeR: [1.5, 1.56, 1.5, 1.44],
      armL: [-0.6],
      armR: [-0.6],
      elbowL: [-0.65],
      elbowR: [-0.65],
      lean: [0.08, 0.1, 0.08, 0.06],
      twist: [0, 0.03, 0, -0.03],
      nod: [0.05, 0.08, 0.05, 0.0],
      turn: [0, 0.25, 0.25, 0, 0, -0.2, -0.2, 0],
    },
  },
  // Fanning the coals: the forearm flicks from the elbow, the body leans in.
  fan: {
    period: 0.48,
    keys: {
      armR: [-0.95, -1.05, -0.95, -0.85],
      elbowR: [-0.85, -1.25, -0.85, -0.45],
      armL: [-0.35],
      elbowL: [-0.45],
      lean: [0.12],
      nod: [0.2],
      turn: [0.05],
    },
  },
  // Knife coming down on the board twice a second; the other hand holds the food.
  chop: {
    period: 0.39,
    keys: {
      armR: [-0.6, -0.68, -0.6, -0.55],
      elbowR: [-0.5, -1.15, -0.9, -0.55],
      armL: [-0.45],
      elbowL: [-0.75],
      lean: [0.14],
      nod: [0.3],
      twist: [0.04],
    },
  },
  // Arm up, waving from the elbow, head toward whoever it's for.
  wave: {
    period: 0.7,
    keys: {
      armR: [-2.55],
      elbowR: [-0.1, -0.5, -0.9, -0.5],
      armL: [0.05],
      elbowL: [-0.15],
      twist: [-0.08],
      nod: [-0.05],
    },
  },
  // Spoon from plate to mouth and back, then a pause to chew.
  eat: {
    period: 1.6,
    keys: {
      armR: [-0.45, -0.75, -0.98, -0.75, -0.45, -0.45, -0.45, -0.45],
      elbowR: [-0.7, -1.45, -2.05, -1.45, -0.7, -0.7, -0.7, -0.7],
      armL: [-0.4],
      elbowL: [-0.8],
      lean: [0.12, 0.08, 0.04, 0.08, 0.12, 0.12, 0.12, 0.12],
      nod: [0.3, 0.15, 0.0, 0.15, 0.3, 0.3, 0.32, 0.3],
    },
  },
  // Both forearms held out in front, under what's carried.
  carry: { period: 1, keys: { armR: [-0.75], armL: [-0.75], elbowR: [-0.85], elbowL: [-0.85], twist: [0], lean: [0.03] } },
  // Umbrella in the right hand, held up over the head.
  umbrella: { period: 1, keys: { armR: [-1.1], elbowR: [-0.5] } },
  // Parade dance: arms up and swaying, knees pumping, the whole body bouncing.
  dance: {
    period: 1.05,
    keys: {
      armR: [-2.3, -1.85, -2.3, -2.75],
      armL: [-2.3, -2.75, -2.3, -1.85],
      elbowR: [-0.6, -0.3, -0.6, -0.9],
      elbowL: [-0.6, -0.9, -0.6, -0.3],
      legR: [0, 0.35, 0, -0.35],
      legL: [0, -0.35, 0, 0.35],
      kneeR: [0.15, 0.65, 0.15, 0.15],
      kneeL: [0.15, 0.15, 0.15, 0.65],
      twist: [0, 0.12, 0, -0.12],
      lean: [0.02],
      turn: [0, -0.1, 0, 0.1],
      bob: [0, 0.08, 0, 0.08],
      shift: [0, -0.04, 0, 0.04],
      roll: [0, -0.06, 0, 0.06],
    },
  },
  // Drumming: sticks alternating fast from the elbows.
  drum: {
    period: 0.45,
    keys: {
      armR: [-0.9, -1.1, -0.9, -0.7],
      armL: [-0.9, -0.7, -0.9, -1.1],
      elbowR: [-0.8, -1.15, -0.8, -0.45],
      elbowL: [-0.8, -0.45, -0.8, -1.15],
      nod: [0.2],
      lean: [0.04],
    },
  },
};

/** Actions that drive the legs too (everything else keeps walking or standing). */
const FULL_BODY = new Set<ClipName>(['dance', 'sit']);

// ---------------------------------------------------------------- baking

/** Baked frames per loop. */
export const FRAMES = 48;

interface Baked {
  period: number;
  /** FRAMES x CHANNELS values; NaN where the clip doesn't drive a channel. */
  data: Float32Array;
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t2 * t);
}

function bake(def: ClipDef): Baked {
  const data = new Float32Array(FRAMES * CHANNELS).fill(Number.NaN);
  for (const [name, keys] of Object.entries(def.keys) as [Channel, number[]][]) {
    const ch = CH[name];
    const n = keys.length;
    for (let f = 0; f < FRAMES; f++) {
      const u = (f / FRAMES) * n;
      const i = Math.floor(u);
      const k = (j: number) => keys[(((i + j) % n) + n) % n] as number;
      data[f * CHANNELS + ch] = n === 1 ? k(0) : catmull(k(-1), k(0), k(1), k(2), u - i);
    }
  }
  return { period: def.period, data };
}

/** Every clip, baked: 11 clips x 48 frames x 15 channels (about 32 KB). */
export const BAKED: Record<ClipName, Baked> = Object.fromEntries(Object.entries(CLIPS).map(([k, d]) => [k, bake(d)])) as Record<ClipName, Baked>;

/** Write clip `name` at loop position u (0..1, wraps) into out, blended by weight w over
 * what's already there; channels the clip doesn't drive are left alone. */
export function sampleClip(name: ClipName, u: number, out: Pose, w = 1): Pose {
  const { data } = BAKED[name];
  const x = (((u % 1) + 1) % 1) * FRAMES;
  const f0 = Math.floor(x) % FRAMES;
  const f1 = (f0 + 1) % FRAMES;
  const t = x - Math.floor(x);
  for (let c = 0; c < CHANNELS; c++) {
    const a = data[f0 * CHANNELS + c] as number;
    if (Number.isNaN(a)) continue;
    const v = a + ((data[f1 * CHANNELS + c] as number) - a) * t;
    out[c] = w >= 1 ? v : (out[c] as number) + (v - (out[c] as number)) * w;
  }
  return out;
}

/** What to play for one character this frame. */
export interface PoseSpec {
  /** Action on top of walking / standing (or the whole body, for dance and sit). */
  act?: ClipName;
  /** Seconds, for the idle and the action (staggered by `phase`). */
  t: number;
  phase?: number;
  /** Gait cycle position (cycles; 1 = two steps) and how much the character is walking:
   * 0 standing .. 1 a normal walk .. ~1.4 hurrying. */
  gait?: number;
  walk?: number;
}

const walkScratch = new Float32Array(CHANNELS);
const lowerScratch = new Float32Array(4);

/** The pose for a spec, before any crossfade from a previous action. */
export function poseAt(spec: PoseSpec, out: Pose = new Float32Array(CHANNELS)): Pose {
  const t = spec.t + (spec.phase ?? 0);
  const act = spec.act;
  out.fill(0);
  if (act === 'sit') {
    sampleClip('sit', t / BAKED.sit.period, out);
    return out;
  }
  // Lower body: standing idle, faded into the walk by how much the character walks.
  sampleClip('idle', t / BAKED.idle.period, out);
  const walk = Math.max(0, spec.walk ?? 0);
  if (walk > 0.001) {
    const w = Math.min(1, walk);
    const s = walkScratch;
    sampleClip('walk', spec.gait ?? 0, s);
    // Longer strides swing the limbs further; the knee and the bounce grow less.
    const amp = Math.min(1.35, walk);
    for (let c = 0; c < CHANNELS; c++) {
      const k = c === CH.kneeL || c === CH.kneeR || c === CH.bob || c === CH.shift || c === CH.roll ? 0.6 + 0.4 * amp : c === CH.lean || c === CH.nod ? 1 : amp;
      out[c] = (out[c] as number) + ((s[c] as number) * k - (out[c] as number)) * w;
    }
  }
  if (act && act !== 'idle' && act !== 'walk') {
    // Actions hold the arms and chest; while walking the legs keep going.
    const keepLegs = !FULL_BODY.has(act);
    if (keepLegs) lowerScratch.set(out.subarray(0, 4));
    sampleClip(act, t / BAKED[act].period, out);
    if (keepLegs) out.set(lowerScratch, 0);
  }
  return out;
}

// ---------------------------------------------------------------- one-shots

/** Layered on top of the pose when a character sets off or comes to a stop. Keys are
 * offsets added to the pose, evenly spaced from start to end (both 0). */
export type ShotName = 'start' | 'stop';
const SHOTS: Record<ShotName, ClipDef> = {
  // Setting off: lean into the first step, a small dip, the arms catching up.
  start: {
    period: 0.5,
    keys: {
      lean: [0, 0.11, 0.07, 0.02, 0],
      nod: [0, -0.04, -0.02, 0, 0],
      bob: [0, -0.014, -0.004, 0, 0],
      armL: [0, 0.08, 0.03, 0, 0],
      armR: [0, 0.08, 0.03, 0, 0],
    },
  },
  // Coming to a stop: the body carries on a little and settles back, the knees soak it
  // up, the arms swing through and the head bobs.
  stop: {
    period: 0.65,
    keys: {
      lean: [0, 0.07, -0.04, 0.015, 0],
      nod: [0, 0.07, -0.03, 0.01, 0],
      bob: [0, -0.022, 0.004, -0.004, 0],
      kneeL: [0, 0.14, 0.03, 0.02, 0],
      kneeR: [0, 0.14, 0.03, 0.02, 0],
      legL: [0, -0.06, 0.0, 0.0, 0],
      legR: [0, -0.06, 0.0, 0.0, 0],
      armL: [0, -0.16, 0.07, -0.02, 0],
      armR: [0, -0.16, 0.07, -0.02, 0],
      elbowL: [0, -0.12, 0.04, 0, 0],
      elbowR: [0, -0.12, 0.04, 0, 0],
    },
  },
};

function bakeOnce(def: ClipDef): Baked {
  const data = new Float32Array(FRAMES * CHANNELS).fill(Number.NaN);
  for (const [name, keys] of Object.entries(def.keys) as [Channel, number[]][]) {
    const ch = CH[name];
    const n = keys.length - 1;
    for (let f = 0; f < FRAMES; f++) {
      const u = (f / (FRAMES - 1)) * n;
      const i = Math.min(n - 1, Math.floor(u));
      const k = (j: number) => keys[Math.max(0, Math.min(n, i + j))] as number;
      data[f * CHANNELS + ch] = catmull(k(-1), k(0), k(1), k(2), u - i);
    }
  }
  return { period: def.period, data };
}

export const BAKED_SHOTS: Record<ShotName, Baked> = { start: bakeOnce(SHOTS.start), stop: bakeOnce(SHOTS.stop) };

/** Add one-shot `name`, `age` seconds in, onto pose out (nothing once it's over). */
export function addShot(name: ShotName, age: number, out: Pose, w = 1): Pose {
  const { period, data } = BAKED_SHOTS[name];
  if (age < 0 || age >= period) return out;
  const x = (age / period) * (FRAMES - 1);
  const f0 = Math.floor(x);
  const f1 = Math.min(FRAMES - 1, f0 + 1);
  const t = x - f0;
  for (let c = 0; c < CHANNELS; c++) {
    const a = data[f0 * CHANNELS + c] as number;
    if (Number.isNaN(a)) continue;
    out[c] = (out[c] as number) + (a + ((data[f1 * CHANNELS + c] as number) - a) * t) * w;
  }
  return out;
}

/** Blend weight of a new action `age` seconds after it starts (eased, 0.3 s). */
export function fadeIn(age: number): number {
  const x = Math.max(0, Math.min(1, age / 0.3));
  return x * x * (3 - 2 * x);
}

/** Steps per metre-ish: step length (m) for a walking speed (m/s). Longer steps when
 * walking faster, like people do; the gait phase then advances by distance covered, so
 * the feet don't slide. */
export function stepLength(speed: number): number {
  return Math.max(0.4, Math.min(0.95, 0.35 + 0.22 * speed));
}

/** Stride weight (0..~1.35) for a walking speed: limbs swing further on longer steps. */
export function strideFor(speed: number): number {
  return Math.min(1.35, stepLength(speed) / 0.6);
}
