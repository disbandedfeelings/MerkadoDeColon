// Soft particles in 3D: grill smoke, wok steam, dust puffs, firework sparks and rain
// splashes. A fixed pool of points per layer (one draw call each) with per-particle
// size, alpha, colour, velocity, growth, drag and gravity. Render-only randomness.
// Smoke, steam and dust are wispy: each puff is shaped by its
// own rotating, slowly evolving noise and lit a little from above; sparks stay round.
import * as THREE from 'three';

export interface Puff {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  /** Size (m) at birth and at death. */
  size0: number;
  size1: number;
  life: number;
  color: THREE.ColorRepresentation;
  alpha: number;
  /** Downward acceleration (m/s^2), e.g. 9.8 for sparks; negative floats up. */
  gravity?: number;
  /** Velocity damping per second (0 none .. 1 heavy). */
  drag?: number;
  /** How much the wind pushes it (0..1). */
  windK?: number;
}

const vert = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
attribute vec2 aSeedAge;
uniform float uScale;
varying float vAlpha;
varying vec3 vColor;
varying vec2 vSeedAge;
void main() {
  vSeedAge = aSeedAge;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
  vAlpha = aAlpha;
  vColor = aColor;
}`;

const frag = /* glsl */ `
uniform vec3 uTint;
uniform float uAdditive;
uniform float uWisp;
varying float vAlpha;
varying vec3 vColor;
varying vec2 vSeedAge;
float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(pHash(i), pHash(i + vec2(1.0, 0.0)), u.x), mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  if (d > 1.0) discard;
  float a = (1.0 - d * d) * vAlpha;
  vec3 c = vColor * uTint;
  if (uWisp > 0.5) {
    // Wisps: rotate each puff by its seed and as it ages, then carve it with two octaves
    // of noise that drift over its life, so no two puffs (or frames) look alike.
    float seed = vSeedAge.x;
    float ang = seed * 6.2832 + vSeedAge.y * 1.6 * (seed > 0.5 ? 1.0 : -1.0);
    vec2 q = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p;
    vec2 o = vec2(seed * 31.7, seed * 17.3) + vSeedAge.y * vec2(0.6, -0.9);
    float n = pNoise(q * 3.2 + o) * 0.65 + pNoise(q * 7.1 - o) * 0.35;
    float fall = 1.0 - smoothstep(0.25, 1.0, d);
    a = vAlpha * smoothstep(0.18, 0.8, n * 0.55 + fall * 0.75 - 0.25) * fall * 1.35;
    // Light from above: tops brighter, undersides a touch darker.
    c *= 0.82 + 0.32 * (0.5 - p.y) + 0.12 * n;
  }
  gl_FragColor = uAdditive > 0.5 ? vec4(c * a, a) : vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class PuffLayer {
  readonly points: THREE.Points;
  private n: number;
  private pos: Float32Array;
  private vel: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private color: Float32Array;
  /** Per particle: a random seed and its life fraction (0..1), for the wisp shape. */
  private seedAge: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private s0: Float32Array;
  private s1: Float32Array;
  private a0: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private windK: Float32Array;
  private next = 0;
  /** Live particle budget (scaled down on slow GPUs). */
  budget: number;
  private uniforms: { uScale: THREE.IUniform<number>; uTint: THREE.IUniform<THREE.Color>; uAdditive: THREE.IUniform<number>; uWisp: THREE.IUniform<number> };
  private c = new THREE.Color();

  /** wisp: shape each particle with noise (smoke, steam, dust) instead of a round dot. */
  constructor(max: number, additive: boolean, renderOrder = 6, wisp = !additive) {
    this.n = max;
    this.budget = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.color = new Float32Array(max * 3);
    this.seedAge = new Float32Array(max * 2);
    this.age = new Float32Array(max).fill(1);
    this.life = new Float32Array(max).fill(1);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.windK = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSeedAge', new THREE.BufferAttribute(this.seedAge, 2).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { uScale: { value: 400 }, uTint: { value: new THREE.Color('#FFFFFF') }, uAdditive: { value: additive ? 1 : 0 }, uWisp: { value: wisp ? 1 : 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      // Colour blends as usual (additive or over). Alpha keeps how much light still gets
      // through (dst *= 1 - a), so the ambient-occlusion pass can fade its darkening behind
      // smoke instead of printing outlines of what's behind onto it (see Renderer3D).
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = renderOrder;
  }

  /** Pixels per metre at 1 m distance: viewport height (device px) / (2 tan(fov/2)). */
  setScale(viewportH: number, fovDeg: number): void {
    this.uniforms.uScale.value = viewportH / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  /** Light the particles (e.g. warm at night under the bulbs). */
  setTint(c: THREE.Color): void {
    this.uniforms.uTint.value.copy(c);
  }

  emit(p: Puff): void {
    // Over budget: recycle the oldest slot in the live window.
    const i = this.next;
    this.next = (this.next + 1) % Math.max(1, Math.min(this.n, this.budget));
    this.pos[i * 3] = p.x;
    this.pos[i * 3 + 1] = p.y;
    this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = p.vx ?? 0;
    this.vel[i * 3 + 1] = p.vy ?? 0;
    this.vel[i * 3 + 2] = p.vz ?? 0;
    this.s0[i] = p.size0;
    this.s1[i] = p.size1;
    this.a0[i] = p.alpha;
    this.age[i] = 0;
    this.life[i] = p.life;
    this.seedAge[i * 2] = Math.random();
    this.seedAge[i * 2 + 1] = 0;
    this.grav[i] = p.gravity ?? 0;
    this.drag[i] = p.drag ?? 0;
    this.windK[i] = p.windK ?? 0;
    this.c.set(p.color);
    this.color[i * 3] = this.c.r;
    this.color[i * 3 + 1] = this.c.g;
    this.color[i * 3 + 2] = this.c.b;
  }

  /** Advance every particle; wx / wz is the wind velocity (m/s). */
  update(dt: number, wx = 0, wz = 0): void {
    let live = 0;
    for (let i = 0; i < this.n; i++) {
      const life = this.life[i] as number;
      let age = this.age[i] as number;
      if (age >= life) {
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      live++;
      age += dt;
      this.age[i] = age;
      const k = Math.min(1, age / life);
      const dragK = Math.max(0, 1 - (this.drag[i] as number) * dt);
      const wk = (this.windK[i] as number) * dt;
      const j = i * 3;
      this.vel[j] = (this.vel[j] as number) * dragK + wx * wk;
      this.vel[j + 1] = (this.vel[j + 1] as number) * dragK - (this.grav[i] as number) * dt;
      this.vel[j + 2] = (this.vel[j + 2] as number) * dragK + wz * wk;
      this.pos[j] = (this.pos[j] as number) + (this.vel[j] as number) * dt;
      this.pos[j + 1] = (this.pos[j + 1] as number) + (this.vel[j + 1] as number) * dt;
      this.pos[j + 2] = (this.pos[j + 2] as number) + (this.vel[j + 2] as number) * dt;
      this.size[i] = (this.s0[i] as number) + ((this.s1[i] as number) - (this.s0[i] as number)) * k;
      this.seedAge[i * 2 + 1] = k;
      // Fade in quickly, out slowly.
      this.alpha[i] = (this.a0[i] as number) * Math.min(1, k * 6) * (1 - k * k);
    }
    this.points.visible = live > 0;
    const g = this.points.geometry;
    for (const name of ['position', 'aSize', 'aAlpha', 'aColor', 'aSeedAge']) (g.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
