// A flock of pigeons bursting off a roofline and wheeling away over the street (the
// day-start fly-in launches one). Bodies and each wing are instanced, so a flock is three
// draw calls; wings flap from the shoulder, with glides between bursts of flapping.
import * as THREE from 'three';

const MAX = 48;
const LIFE = 9;

interface Bird {
  /** Launch point and delay (s), lateral offset in the flock, flap phase and rate. */
  x: number;
  y: number;
  z: number;
  delay: number;
  side: number;
  up: number;
  phase: number;
  rate: number;
  shade: number;
}

/** A bird's flight offset `age` seconds after take-off, along a flock heading (dx, dz):
 * dropping off the roof edge, then speeding away in a wide climbing curve. */
export function flightAt(age: number, dx: number, dz: number, side: number, up: number, out: THREE.Vector3, dive = 3, lift = 0): THREE.Vector3 {
  const a = Math.max(0, age);
  const fwd = 2.2 * a + 2.6 * a * a * (a < 1.5 ? 1 : 0) + (a >= 1.5 ? 2.6 * 2.25 + 7.8 * (a - 1.5) : 0);
  // Off the ledge in a swooping dive (shallow from a low perch, which bursts upward
  // instead), then climbing away.
  const climb = -dive * (1 - Math.exp(-a * 1.5)) + 0.35 * a * a + (lift + up) * a;
  // The flock banks round to one side as it goes.
  const turn = 0.09 * a * a;
  const s = side * (1 + 0.25 * a) + turn * 3;
  return out.set(dx * fwd - dz * s, climb, dz * fwd + dx * s);
}

export class Flock {
  readonly group = new THREE.Group();
  private body: THREE.InstancedMesh;
  private wingL: THREE.InstancedMesh;
  private wingR: THREE.InstancedMesh;
  private birds: Bird[] = [];
  private t = 0;
  private dir: [number, number] = [0, 1];
  private dive = 3;
  private lift = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  /** A touch larger than life, in step with the game's people. */
  private s = new THREE.Vector3(1.5, 1.5, 1.5);
  private c = new THREE.Color();

  constructor() {
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 });
    // Body: a tapered box along +Z (head forward), about 32 cm long.
    const bodyGeo = new THREE.BoxGeometry(0.09, 0.08, 0.32);
    const p = bodyGeo.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (p.getZ(i) < 0) p.setX(i, p.getX(i) * 0.45), p.setY(i, p.getY(i) * 0.5);
    bodyGeo.computeVertexNormals();
    // Wing: a flat swept quad hinged on the body's side (+X for the left wing).
    const wing = (sgn: number) => {
      const g = new THREE.BufferGeometry();
      const v = [0, 0, 0.08, 0.3 * sgn, 0, -0.02, 0.26 * sgn, 0, -0.14, 0, 0, -0.08];
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      g.setIndex(sgn > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
      g.computeVertexNormals();
      return g;
    };
    const wingMat = mat.clone();
    wingMat.side = THREE.DoubleSide;
    this.body = new THREE.InstancedMesh(bodyGeo, mat, MAX);
    this.wingL = new THREE.InstancedMesh(wing(1), wingMat, MAX);
    this.wingR = new THREE.InstancedMesh(wing(-1), wingMat, MAX);
    for (const m of [this.body, this.wingL, this.wingR]) {
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
    }
  }

  /** Send `n` pigeons up from around (x, y, z), heading off along (dx, dz). */
  launch(x: number, y: number, z: number, dx: number, dz: number, n = 30, seed = 1): void {
    let h = seed * 9301 + 49297;
    const rnd = () => {
      h = (h * 9301 + 49297) % 233280;
      return h / 233280;
    };
    const len = Math.hypot(dx, dz) || 1;
    this.dir = [dx / len, dz / len];
    // A high ledge gives a deep swoop; off the wires they flap straight up.
    this.dive = Math.max(0.3, Math.min(3, (y - 3) * 0.5));
    this.lift = y < 8 ? 1.6 : 0.3;
    this.birds = [];
    for (let i = 0; i < Math.min(MAX, n); i++) {
      // Perched along the roof edge, a few metres either way.
      const along = (rnd() - 0.5) * 7;
      this.birds.push({
        x: x - this.dir[1] * along + (rnd() - 0.5) * 0.8,
        y: y + rnd() * 0.3,
        z: z + this.dir[0] * along + (rnd() - 0.5) * 0.8,
        delay: rnd() * rnd() * 0.9,
        side: (rnd() - 0.5) * 5,
        up: (rnd() - 0.5) * 0.8,
        phase: rnd() * 6.28,
        rate: 15 + rnd() * 5,
        shade: 0.35 + rnd() * 0.4,
      });
    }
    this.t = 0;
    for (const m of [this.body, this.wingL, this.wingR]) m.count = this.birds.length;
    this.birds.forEach((b, i) => {
      // Rock-dove greys, a few near-white and a few dark.
      const g = b.shade > 0.7 ? 0.82 : b.shade < 0.42 ? 0.18 : b.shade;
      this.c.setRGB(g * 0.92, g * 0.93, g);
      this.body.setColorAt(i, this.c);
      this.wingL.setColorAt(i, this.c);
      this.wingR.setColorAt(i, this.c);
    });
    for (const m of [this.body, this.wingL, this.wingR]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
    this.group.visible = true;
  }

  get active(): boolean {
    return this.group.visible && this.birds.length > 0;
  }

  update(dt: number): void {
    if (!this.birds.length) return;
    this.t += dt;
    if (this.t > LIFE) {
      this.birds = [];
      this.group.visible = false;
      return;
    }
    const [dx, dz] = this.dir;
    this.birds.forEach((b, i) => {
      const age = this.t - b.delay;
      // Heading: from the flight path's slope a moment later.
      flightAt(age, dx, dz, b.side, b.up, this.v, this.dive, this.lift);
      flightAt(age + 0.05, dx, dz, b.side, b.up, this.v2, this.dive, this.lift).sub(this.v);
      const sitting = age <= 0;
      const yaw = sitting ? Math.atan2(dx, dz) : Math.atan2(this.v2.x, this.v2.z);
      const pitch = sitting ? 0 : -Math.atan2(this.v2.y, Math.hypot(this.v2.x, this.v2.z));
      this.v.add(this.v2.set(b.x, b.y, b.z));
      this.e.set(pitch, yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      this.m.compose(this.v, this.q, this.s);
      this.body.setMatrixAt(i, this.m);
      // Hard flapping off the roof, then bursts of flapping between glides.
      const flapping = !sitting && (age < 2.2 || Math.sin(age * 1.7 + b.phase) > -0.2);
      const flap = sitting ? -1.3 : flapping ? Math.sin(age * b.rate + b.phase) * 0.95 : 0.12;
      for (const [mesh, sgn] of [
        [this.wingL, 1],
        [this.wingR, -1],
      ] as const) {
        this.e.set(pitch, yaw, flap * sgn, 'YXZ');
        this.q.setFromEuler(this.e);
        this.m.compose(this.v, this.q, this.s);
        mesh.setMatrixAt(i, this.m);
      }
    });
    for (const m of [this.body, this.wingL, this.wingR]) m.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.body, this.wingL, this.wingR]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
  }
}
