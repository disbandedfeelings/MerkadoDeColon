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
