// The day-start fly-in: one continuous camera move, about ten seconds long.
//  1. It fades up from black on a low dolly gliding down the market street toward you.
//  2. It cranes up over the roofs as pigeons take off, looking out along the whole street,
//     while the title card plays.
//  3. It swoops round and settles into the normal follow camera behind you.
// The camera banks into its turns and the lens widens for the reveal; letterbox bars frame
// it all. The path is planned from the district's own layout (its long axis and the free
// space along it), so it works in any district. Any key skips it.

/** Seconds, start to settled. */
export const INTRO_LENGTH = 10;

type V3 = [number, number, number];

interface Key {
  pos: V3;
  look: V3;
  /** Vertical field of view (degrees) and camera roll (radians). */
  fov: number;
  roll: number;
}

export interface IntroPlan {
  keys: Key[];
  /** Where and when the pigeons take off: a roofline point, a flight direction (x, z). */
  birds: { t: number; at: V3; dir: [number, number] };
}

export interface IntroFrame {
  pos: V3;
  look: V3;
  fov: number;
  roll: number;
  /** 0..1: letterbox bars in, fade from black, title card shown. */
  bars: number;
  fade: number;
  title: number;
  /** Depth of field strength (0..1); the camera focuses on the player. */
  dof: number;
}

/** Plan the move for a player at (px, pz) in a w x h district. heightAt gives the
 * occluder height (m) at a map point (0 outside). */
export function planIntro(px: number, pz: number, w: number, h: number, heightAt: (x: number, z: number) => number): IntroPlan {
  // Fly along the district's long axis, from whichever side has the longer clear run.
  const alongZ = h >= w;
  const ax: [number, number] = alongZ ? [0, 1] : [1, 0];
  const side: [number, number] = alongZ ? [1, 0] : [0, 1];
  const run = (sgn: number) => {
    let d = 0;
    for (let t = 1; t <= 26; t += 0.5) {
      const x = px + ax[0] * sgn * t;
      const z = pz + ax[1] * sgn * t;
      if (x < 1 || z < 1 || x > w - 1 || z > h - 1 || heightAt(x, z) > 1.7) break;
      d = t;
    }
    return d;
  };
  const sgn = run(1) >= run(-1) ? 1 : -1;
  const L = Math.max(6, run(sgn));
  // Unit vector from the player toward the start of the dolly.
  const dx = ax[0] * sgn;
  const dz = ax[1] * sgn;
  let roof = 0;
  for (let z = 0; z < h; z += 2) for (let x = 0; x < w; x += 2) roof = Math.max(roof, heightAt(x + 0.5, z + 0.5));
  roof = Math.min(16, Math.max(6, roof));
  /** A point d metres from the player toward the start, s metres to the side. */
  const at = (d: number, s: number, y: number): V3 => [px + dx * d + side[0] * s, y, pz + dz * d + side[1] * s];
  /** Sideways offset, shrunk to keep a low camera out of walls. */
  const clear = (d: number, s: number, y: number): V3 => {
    for (let k = s; Math.abs(k) > 0.05; k *= 0.5) {
      const p = at(d, k, y);
      if (heightAt(p[0], p[2]) < y - 0.4) return p;
    }
    return at(d, 0, y);
  };
  const player = (y: number): V3 => [px, y, pz];
  const keys: Key[] = [
    // Low dolly down the street toward you, the lens long.
    { pos: clear(L, 0.7, 2.0), look: player(1.6), fov: 40, roll: 0 },
    { pos: clear(L * 0.55, -0.9, 2.3), look: player(1.5), fov: 44, roll: 0.035 },
    // Rising as it nears you, banking into the climb.
    { pos: clear(L * 0.18, 1.4, 5.5), look: player(1.2), fov: 50, roll: -0.05 },
    // Up over you and the roofs, turning to look back along the open street it came down;
    // the lens opens wide.
    { pos: at(-4, 3, roof + 7), look: at(L + 16, -1, 1.5), fov: 64, roll: 0.03 },
    // Swooping round and down behind you.
    { pos: at(-9, -6, roof * 0.6 + 3), look: player(1.0), fov: 56, roll: -0.06 },
  ];
  // The pigeons sit on a roof edge ahead of the crane, well below it, so they drop off
  // into the shot (or on the wires, if there's no roof).
  let perch: V3 = at(6, 4, 4.5);
  let best = 0;
  for (const d of [4, 7, 10, 2])
    for (const s of [5, -5, 7, -7, 9, -9]) {
      const p = at(d, s, 0);
      const hgt = heightAt(p[0], p[2]);
      if (hgt > 4 && hgt < roof + 2 - 6 && hgt > best) {
        best = hgt;
        perch = [p[0], hgt + 0.05, p[2]];
      }
    }
  // They fly off along the street, into the shot.
  return { keys, birds: { t: 2.7, at: perch, dir: [dx, dz] } };
}

function cr(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t2 * t);
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Spline position along the move: brisk at the start (it's already gliding as it fades
 * up) and slowing to a stop as it settles. */
export function introProgress(t: number): number {
  const x = Math.max(0, Math.min(1, t / INTRO_LENGTH));
  return 1 - (1 - x) ** 1.7;
}

/** The camera at time t (s) into the move; `end` is the follow camera's pose to settle
 * into (it moves with the player). */
export function sampleIntro(plan: IntroPlan, t: number, end: { pos: V3; look: V3; fov: number }): IntroFrame {
  const keys: Key[] = [...plan.keys, { pos: end.pos, look: end.look, fov: end.fov, roll: 0 }];
  const n = keys.length - 1;
  const s = introProgress(t) * n;
  const i = Math.min(n - 1, Math.floor(s));
  const u = s - i;
  const k = (j: number) => keys[Math.max(0, Math.min(n, i + j))] as Key;
  const [k0, k1, k2, k3] = [k(-1), k(0), k(1), k(2)];
  const v = (f: (q: Key) => number) => cr(f(k0), f(k1), f(k2), f(k3), u);
  const pos: V3 = [v((q) => q.pos[0]), v((q) => q.pos[1]), v((q) => q.pos[2])];
  const look: V3 = [v((q) => q.look[0]), v((q) => q.look[1]), v((q) => q.look[2])];
  return {
    pos,
    look,
    fov: v((q) => q.fov),
    roll: v((q) => q.roll),
    bars: 1 - smooth(INTRO_LENGTH - 1.8, INTRO_LENGTH - 0.4, t),
    fade: 1 - smooth(0, 1.1, t),
    title: smooth(3.4, 4.3, t) * (1 - smooth(7.0, 7.9, t)),
    // Shallow focus on you through the dolly; deep focus for the reveal.
    dof: 1 - smooth(2.4, 3.8, t),
  };
}

/** Letterbox bars, fade and title card over the canvas while the fly-in plays. */
export class IntroOverlay {
  private root: HTMLDivElement | null = null;
  private top!: HTMLDivElement;
  private bottom!: HTMLDivElement;
  private black!: HTMLDivElement;
  private card!: HTMLDivElement;
  private sub!: HTMLDivElement;
  private hint!: HTMLDivElement;
  private shown = false;

  private ensure(): void {
    if (this.root || typeof document === 'undefined') return;
    const el = (cls: string, parent: HTMLElement, text = '') => {
      const d = document.createElement('div');
      d.className = cls;
      if (text) d.textContent = text;
      parent.appendChild(d);
      return d;
    };
    this.root = el('intro-cine', document.body);
    this.black = el('intro-black', this.root);
    this.top = el('intro-bar intro-bar-top', this.root);
    this.bottom = el('intro-bar intro-bar-bottom', this.root);
    this.card = el('intro-card', this.root);
    el('intro-kicker', this.card, 'Cebu City');
    el('intro-title', this.card, 'Merkado de Colon');
    el('intro-rule', this.card);
    this.sub = el('intro-sub', this.card);
    this.hint = el('intro-hint', this.root, 'Press any key to skip');
  }

  /** Show frame f (null hides everything); `subtitle` under the title. */
  update(f: IntroFrame | null, subtitle: string): void {
    if (!f) {
      if (this.shown && this.root) {
        this.root.style.display = 'none';
        document.body.classList.remove('intro-playing');
      }
      this.shown = false;
      return;
    }
    this.ensure();
    if (!this.root) return;
    if (!this.shown) {
      this.root.style.display = '';
      document.body.classList.add('intro-playing');
      this.shown = true;
    }
    const bar = `${(f.bars * 11).toFixed(2)}vh`;
    this.top.style.height = bar;
    this.bottom.style.height = bar;
    this.black.style.opacity = f.fade.toFixed(3);
    this.card.style.opacity = f.title.toFixed(3);
    this.card.style.transform = `translate(-50%, -50%) translateY(${((1 - f.title) * 10).toFixed(1)}px)`;
    this.card.style.letterSpacing = `${(0.02 + 0.06 * (1 - f.title)).toFixed(3)}em`;
    if (this.sub.textContent !== subtitle) this.sub.textContent = subtitle;
    this.hint.style.opacity = (f.bars * (1 - f.fade) * 0.7).toFixed(3);
  }

  dispose(): void {
    this.root?.remove();
    this.root = null;
    if (typeof document !== 'undefined') document.body.classList.remove('intro-playing');
  }
}
