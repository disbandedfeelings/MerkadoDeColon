// Sky dome: a gradient with drifting procedural clouds whose colours follow the clock
// (blue afternoon -> golden dusk -> deep night with a city glow at the horizon), plus
// the matching distance haze. The dome follows the camera and ignores fog.
// By day the gradient is replaced by physically based single scattering (Rayleigh air +
// Mie haze, ray-marched per pixel) from the sun's real direction; the palette takes over
// again as night falls or rain sets in. The same model runs on the CPU (atmosphere()) for
// the haze colour and the colour of the sun disc.
import * as THREE from 'three';

// ---------------------------------------------------------------- atmosphere (CPU port)

const R_EARTH = 6360e3;
const R_ATMO = 6420e3;
/** Rayleigh scattering at sea level (1/m) for red, green, blue. */
const BETA_R = [5.5e-6, 13.0e-6, 22.4e-6] as const;
/** Mie (haze) scattering at sea level; Cebu air is humid, so a little more than clear air. */
const BETA_M = 24e-6;
const H_R = 7994;
const H_M = 1200;
const MIE_G = 0.76;
/** Sun irradiance scale: brings the result into the game's exposure range. */
export const SKY_SUN = 20;
const VIEW_STEPS = 12;
const LIGHT_STEPS = 4;

/** Far hit distance of a ray from height `y` (m above the Earth's centre) inside a sphere. */
function exitDistance(py: number, dx: number, dy: number, dz: number, px: number, pz: number, r: number): number {
  const b = px * dx + py * dy + pz * dz;
  const c = px * px + py * py + pz * pz - r * r;
  const h = b * b - c;
  return h < 0 ? -1 : -b + Math.sqrt(h);
}

/** Sky radiance seen along `dir` with the sun towards `sun` (both unit, y up). Mirrors the
 * GLSL atmosphere() below. Exported for tests and for the haze colour. */
export function atmosphere(dir: THREE.Vector3, sun: THREE.Vector3, out = new THREE.Color()): THREE.Color {
  const dy = Math.max(0.01, dir.y);
  const dl = Math.hypot(dir.x, dy, dir.z);
  const dx = dir.x / dl;
  const dz = dir.z / dl;
  const dyn = dy / dl;
  const oy = R_EARTH + 2;
  const tMax = exitDistance(oy, dx, dyn, dz, 0, 0, R_ATMO);
  const seg = tMax / VIEW_STEPS;
  const mu = dx * sun.x + dyn * sun.y + dz * sun.z;
  const phR = (3 / (16 * Math.PI)) * (1 + mu * mu);
  const g2 = MIE_G * MIE_G;
  const phM = ((3 / (8 * Math.PI)) * ((1 - g2) * (1 + mu * mu))) / ((2 + g2) * Math.pow(1 + g2 - 2 * MIE_G * mu, 1.5));
  let odR = 0;
  let odM = 0;
  const sumR = [0, 0, 0];
  const sumM = [0, 0, 0];
  for (let i = 0; i < VIEW_STEPS; i++) {
    const t = seg * (i + 0.5);
    const px = dx * t;
    const py = oy + dyn * t;
    const pz = dz * t;
    const hh = Math.hypot(px, py, pz) - R_EARTH;
    const dR = Math.exp(-hh / H_R) * seg;
    const dM = Math.exp(-hh / H_M) * seg;
    odR += dR;
    odM += dM;
    const tl = exitDistance(py, sun.x, sun.y, sun.z, px, pz, R_ATMO);
    const sl = tl / LIGHT_STEPS;
    let lR = 0;
    let lM = 0;
    let lit = true;
    for (let j = 0; j < LIGHT_STEPS; j++) {
      const tt = sl * (j + 0.5);
      const hl = Math.hypot(px + sun.x * tt, py + sun.y * tt, pz + sun.z * tt) - R_EARTH;
      if (hl < 0) {
        lit = false;
        break;
      }
      lR += Math.exp(-hl / H_R) * sl;
      lM += Math.exp(-hl / H_M) * sl;
    }
    if (!lit) continue;
    for (let c = 0; c < 3; c++) {
      const att = Math.exp(-((BETA_R[c] as number) * (odR + lR) + BETA_M * 1.1 * (odM + lM)));
      sumR[c] = (sumR[c] as number) + att * dR;
      sumM[c] = (sumM[c] as number) + att * dM;
    }
  }
  return out.setRGB(
    SKY_SUN * ((sumR[0] as number) * BETA_R[0] * phR + (sumM[0] as number) * BETA_M * phM),
    SKY_SUN * ((sumR[1] as number) * BETA_R[1] * phR + (sumM[1] as number) * BETA_M * phM),
    SKY_SUN * ((sumR[2] as number) * BETA_R[2] * phR + (sumM[2] as number) * BETA_M * phM),
  );
}

/** How much sunlight gets through the air to the street (per channel, 0..1). */
export function sunTransmittance(sun: THREE.Vector3, out = new THREE.Color()): THREE.Color {
  const sy = Math.max(0.005, sun.y);
  const tl = exitDistance(R_EARTH + 2, sun.x, sy, sun.z, 0, 0, R_ATMO);
  const steps = 16;
  const sl = tl / steps;
  let oR = 0;
  let oM = 0;
  for (let j = 0; j < steps; j++) {
    const tt = sl * (j + 0.5);
    const hl = Math.hypot(sun.x * tt, R_EARTH + 2 + sy * tt, sun.z * tt) - R_EARTH;
    oR += Math.exp(-hl / H_R) * sl;
    oM += Math.exp(-hl / H_M) * sl;
  }
  const t = (c: number) => Math.exp(-((BETA_R[c] as number) * oR + BETA_M * 1.1 * oM));
  return out.setRGB(t(0), t(1), t(2));
}

const DAY = { top: '#4E86CC', horizon: '#C9DDF0', cloud: '#FFFFFF', shade: '#AFC0D6' };
const DUSK = { top: '#34407A', horizon: '#F0A46A', cloud: '#FFC09A', shade: '#6E5C86' };
const NIGHT = { top: '#070B22', horizon: '#2A2752', cloud: '#3A3558', shade: '#14142A' };
/** Overcast: what rain blends towards (darker by night via the night blend first). */
const RAIN = { top: '#5A6370', horizon: '#8C949E', cloud: '#7A828C', shade: '#4E555E' };

/** Direction (unit, three coords: x east, y up, z south) towards the sun at an in-game
 * hour. December in Cebu (about 10 N): high in the south-west at 15:00, setting a little
 * south of west around 18:10, below the horizon after. */
export function sunDirection(hour: number, out = new THREE.Vector3()): THREE.Vector3 {
  const elev = THREE.MathUtils.degToRad(Math.max(-8, (48 * (18.15 - hour)) / 3.15));
  // Angle from due south towards the west.
  const az = THREE.MathUtils.degToRad(55 + ((Math.min(19, hour) - 15) / 3) * 13);
  const c = Math.cos(elev);
  return out.set(-Math.sin(az) * c, Math.sin(elev), Math.cos(az) * c).normalize();
}

/** Where the (risen) moon sits: high in the north-east. */
export const MOON_DIR = new THREE.Vector3(0.35, 0.75, -0.55).normalize();

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const frag = /* glsl */ `
#define PI 3.141592653589793
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uCloud;
uniform vec3 uShade;
uniform vec3 uSun;
uniform float uTime;
uniform float uGlow;
uniform float uCover;
uniform vec3 uMoon;
uniform vec3 uSunCol;
uniform float uNight;
uniform float uPhys;
varying vec3 vDir;
uniform sampler2D uSkyLut;
// The clear sky from the lookup table: x = bearing from the sun (0..pi), y = sqrt of the
// elevation (more rows near the horizon).
vec3 physSky(vec3 d, vec3 sd) {
  float el = asin(clamp(d.y, 0.0, 1.0));
  vec2 a = normalize(d.xz + vec2(1e-5, 0.0));
  vec2 b = normalize(sd.xz + vec2(1e-5, 0.0));
  float phi = acos(clamp(dot(a, b), -1.0, 1.0));
  return texture2D(uSkyLut, vec2(phi / PI, sqrt(el / (0.5 * PI)))).rgb;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uTop, smoothstep(0.0, 0.55, h));
  col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.25, h));
  // warm glow towards the sun / city
  vec3 sd = normalize(uSun);
  float s = max(0.0, dot(d, sd));
  col += uHorizon * pow(s, 8.0) * 0.6 * uGlow;
  // Daylight: the physically scattered sky (the ground below the horizon stays dim).
  if (uPhys > 0.001) {
    vec3 phys = physSky(d, sd) * mix(1.0, 0.55, smoothstep(0.0, -0.25, h));
    col = mix(col, phys, uPhys);
  }
  // Stars, the moon and the sun disc sit behind the clouds.
  float clear = 1.0 - 0.9 * uCover;
  if (h > 0.0) {
    vec3 sp = d * 220.0;
    vec3 cell = floor(sp);
    float r = hash3(cell);
    float star = step(0.9955, r) * smoothstep(0.42, 0.0, length(fract(sp) - 0.5));
    star *= 0.55 + 0.45 * sin(uTime * (1.5 + r * 40.0) + r * 90.0);
    col += vec3(0.85, 0.9, 1.0) * star * 1.6 * uNight * clear * smoothstep(0.02, 0.25, h);
  }
  float m = dot(d, normalize(uMoon));
  col += vec3(0.9, 0.93, 1.0) * (smoothstep(0.99935, 0.9996, m) * 1.15 + pow(max(m, 0.0), 600.0) * 0.06) * uNight * clear;
  float disc = smoothstep(0.99955, 0.99975, s) * smoothstep(-0.02, 0.01, sd.y);
  col += uSunCol * (disc * 9.0 + pow(s, 900.0) * 1.2) * (1.0 - uNight) * clear;
  // clouds on a plane above
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.12) * 0.55 + vec2(uTime * 0.004, uTime * 0.0015);
    float n = fbm(uv * 1.6);
    float c = smoothstep(0.48 - 0.3 * uCover, 0.78 - 0.25 * uCover, n) * smoothstep(0.0, 0.18, h);
    float lit = smoothstep(0.5, 0.9, fbm(uv * 1.6 + vec2(0.06, 0.03)));
    vec3 cc = mix(uCloud, uShade, lit);
    // Clouds near the sun catch its light at the rim.
    cc += uSunCol * pow(s, 24.0) * 0.5 * (1.0 - uNight) * (1.0 - lit);
    col = mix(col, cc, c * 0.9);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const lutVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const lutFrag = /* glsl */ `
#define PI 3.141592653589793
uniform float uSunY;
varying vec2 vUv;
const float R_EARTH = ${R_EARTH.toFixed(1)};
const float R_ATMO = ${R_ATMO.toFixed(1)};
const vec3 BETA_R = vec3(${BETA_R.map((b) => b.toExponential(3)).join(', ')});
const float BETA_M = ${BETA_M.toExponential(3)};
float exitDist(vec3 p, vec3 d, float r) {
  float b = dot(p, d);
  float c = dot(p, p) - r * r;
  float h = b * b - c;
  return h < 0.0 ? -1.0 : -b + sqrt(h);
}
// Single scattering, ${VIEW_STEPS} view x ${LIGHT_STEPS} light samples (same as atmosphere() in TS).
vec3 atmosphere(vec3 dir, vec3 sd) {
  vec3 d = normalize(vec3(dir.x, max(0.01, dir.y), dir.z));
  vec3 o = vec3(0.0, R_EARTH + 2.0, 0.0);
  float seg = exitDist(o, d, R_ATMO) / ${VIEW_STEPS.toFixed(1)};
  float mu = dot(d, sd);
  float phR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  float g = ${MIE_G.toFixed(2)};
  float phM = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  float odR = 0.0; float odM = 0.0;
  vec3 sumR = vec3(0.0); vec3 sumM = vec3(0.0);
  for (int i = 0; i < ${VIEW_STEPS}; i++) {
    vec3 p = o + d * (seg * (float(i) + 0.5));
    float hh = length(p) - R_EARTH;
    float dR = exp(-hh / ${H_R.toFixed(1)}) * seg;
    float dM = exp(-hh / ${H_M.toFixed(1)}) * seg;
    odR += dR; odM += dM;
    float sl = exitDist(p, sd, R_ATMO) / ${LIGHT_STEPS.toFixed(1)};
    float lR = 0.0; float lM = 0.0; bool lit = true;
    for (int j = 0; j < ${LIGHT_STEPS}; j++) {
      float hl = length(p + sd * (sl * (float(j) + 0.5))) - R_EARTH;
      if (hl < 0.0) { lit = false; break; }
      lR += exp(-hl / ${H_R.toFixed(1)}) * sl;
      lM += exp(-hl / ${H_M.toFixed(1)}) * sl;
    }
    if (!lit) continue;
    vec3 att = exp(-(BETA_R * (odR + lR) + BETA_M * 1.1 * (odM + lM)));
    sumR += att * dR; sumM += att * dM;
  }
  return ${SKY_SUN.toFixed(1)} * (sumR * BETA_R * phR + sumM * BETA_M * phM);
}

void main() {
  // Sun at bearing 0 (towards +z); this texel's view direction at its bearing / elevation.
  vec3 sd = vec3(0.0, uSunY, sqrt(max(0.0, 1.0 - uSunY * uSunY)));
  float phi = vUv.x * PI;
  float el = vUv.y * vUv.y * 0.5 * PI;
  vec3 d = vec3(sin(phi) * cos(el), sin(el), cos(phi) * cos(el));
  gl_FragColor = vec4(atmosphere(d, sd), 1.0);
}`;

/** Lookup-table size: bearings x elevations. */
const LUT_W = 128;
const LUT_H = 64;

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly horizon = new THREE.Color();
  /** Unit vector towards the sun (or the moon once it is dark): where the shadows come from. */
  readonly light = new THREE.Vector3();
  private u: Record<string, THREE.IUniform>;
  private a = new THREE.Color();
  private b = new THREE.Color();
  private sunV = new THREE.Vector3();
  private look = new THREE.Vector3();
  private physCol = new THREE.Color();
  // Image-based lighting: the same sky, rendered into a prefiltered environment map.
  private envScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private envAge = Infinity;
  // The physically scattered clear sky, ray-marched into a small table when the sun moves.
  private lut = new THREE.WebGLRenderTarget(LUT_W, LUT_H, { type: THREE.HalfFloatType, depthBuffer: false });
  private lutMat = new THREE.ShaderMaterial({ uniforms: { uSunY: { value: 0 } }, vertexShader: lutVert, fragmentShader: lutFrag, depthTest: false, depthWrite: false });
  private lutQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.lutMat);
  private lutCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private lutSunY = NaN;
  private envSig: number[] = [];

  constructor() {
    this.u = {
      uTop: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uCloud: { value: new THREE.Color() },
      uShade: { value: new THREE.Color() },
      uSun: { value: new THREE.Vector3(-0.5, 0.15, -0.8) },
      uMoon: { value: MOON_DIR.clone() },
      uSunCol: { value: new THREE.Color() },
      uNight: { value: 0 },
      uPhys: { value: 0 },
      uSkyLut: { value: null },
      uTime: { value: 0 },
      uGlow: { value: 0 },
      uCover: { value: 0 },
    };
    this.lut.texture.minFilter = THREE.LinearFilter;
    this.lut.texture.magFilter = THREE.LinearFilter;
    this.lut.texture.generateMipmaps = false;
    this.lut.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.lut.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.u.uSkyLut!.value = this.lut.texture;
    this.lutQuad.frustumCulled = false;
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false, fog: false });
    const geo = new THREE.SphereGeometry(200, 32, 16);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    const envSky = new THREE.Mesh(geo, mat);
    envSky.frustumCulled = false;
    this.envScene.add(envSky);
  }

  private blend(key: keyof typeof DAY, dusk: number, night: number, rain: number, out: THREE.Color): THREE.Color {
    out.set(DAY[key]);
    out.lerp(this.a.set(DUSK[key]), dusk * (1 - rain * 0.7));
    // Overcast greys, dimmed by the night so a rainy night stays dark.
    this.a.set(RAIN[key]).multiplyScalar(1 - 0.85 * night);
    out.lerp(this.a, rain * 0.75);
    return out.lerp(this.b.set(NIGHT[key]), night * (1 - rain * 0.3));
  }

  /** hour: in-game clock; dusk: 0..1 golden-hour weight; night: 0..1 darkness; rain: 0..1 overcast. */
  update(camera: THREE.Camera, time: number, dusk: number, night: number, rain = 0, hour = 15): void {
    this.mesh.position.copy(camera.position);
    this.blend('top', dusk, night, rain, this.u.uTop!.value as THREE.Color);
    this.blend('horizon', dusk, night, rain, this.u.uHorizon!.value as THREE.Color);
    this.blend('cloud', dusk, night, rain, this.u.uCloud!.value as THREE.Color);
    this.blend('shade', dusk, night, rain, this.u.uShade!.value as THREE.Color);
    this.u.uCover!.value = rain;
    this.u.uTime!.value = time;
    this.u.uGlow!.value = Math.max(dusk, night * 0.5) * (1 - rain * 0.6);
    const sun = sunDirection(hour, this.sunV);
    (this.u.uSun!.value as THREE.Vector3).copy(sun);
    // How much of the physical sky shows: all of it by day, fading with the dark (and as
    // the sun sinks under the horizon) and under rain cloud.
    const phys = (1 - THREE.MathUtils.smoothstep(night, 0.3, 0.85)) * (1 - 0.85 * rain) * THREE.MathUtils.smoothstep(sun.y, -0.1, 0.03);
    this.u.uPhys!.value = phys;
    // Haze colour: the sky right at the horizon, the way the camera is looking, so far
    // buildings fade into the sky behind them.
    this.horizon.copy(this.u.uHorizon!.value as THREE.Color);
    if (phys > 0.001) {
      camera.getWorldDirection(this.look);
      this.look.y = 0.02;
      if (this.look.x * this.look.x + this.look.z * this.look.z < 1e-6) this.look.set(0, 0.02, -1);
      this.horizon.lerp(atmosphere(this.look.normalize(), sun, this.physCol), phys);
    }
    // The sun disc: white-gold high up, deep orange as the air thickens near the horizon.
    const tr = sunTransmittance(sun, this.physCol);
    const peak = Math.max(tr.r, tr.g, tr.b, 1e-4);
    (this.u.uSunCol!.value as THREE.Color).setRGB(tr.r / peak, tr.g / peak, tr.b / peak);
    this.u.uNight!.value = THREE.MathUtils.smoothstep(night, 0.35, 0.8);
    // Shadows follow the sun, then swing over to the moon as it gets dark.
    const k = THREE.MathUtils.smoothstep(night, 0.35, 0.75);
    this.light.copy(sun).lerp(MOON_DIR, k).normalize();
  }

  /** Re-render the sky into a prefiltered environment map every few seconds (the colours
   * follow the clock slowly). Returns the current map. */
  environment(gl: THREE.WebGLRenderer, dt: number, force = false): THREE.Texture | null {
    this.refreshLut(gl);
    this.envAge += dt;
    if (!force && this.envTarget && this.envAge < 4) return this.envTarget.texture;
    // Re-filtering costs a few ms, so skip it while the sky's light hasn't visibly changed
    // (clouds drifting don't count: the map is blurred). Refresh at least every 30 s.
    const sig = [this.u.uNight!.value, this.u.uPhys!.value, this.u.uCover!.value, this.u.uGlow!.value, (this.u.uSun!.value as THREE.Vector3).y] as number[];
    const moved = sig.some((v, i) => Math.abs(v - (this.envSig[i] ?? Infinity)) > 0.015);
    if (!force && this.envTarget && !moved && this.envAge < 30) return this.envTarget.texture;
    this.envSig = sig;
    this.envAge = 0;
    this.pmrem ??= new THREE.PMREMGenerator(gl);
    const old = this.envTarget;
    this.envTarget = this.pmrem.fromScene(this.envScene, 0.02, 1, 1000, { size: 128 });
    old?.dispose();
    return this.envTarget.texture;
  }

  /** Re-march the clear-sky table when the sun has moved enough to matter. */
  private refreshLut(gl: THREE.WebGLRenderer): void {
    const sy = (this.u.uSun!.value as THREE.Vector3).y;
    if (Math.abs(sy - this.lutSunY) < 0.002) return;
    this.lutSunY = sy;
    (this.lutMat.uniforms.uSunY as THREE.IUniform<number>).value = sy;
    const prev = gl.getRenderTarget();
    const auto = gl.autoClear;
    gl.autoClear = false;
    gl.setRenderTarget(this.lut);
    gl.render(this.lutQuad, this.lutCam);
    gl.setRenderTarget(prev);
    gl.autoClear = auto;
  }

  dispose(): void {
    this.lut.dispose();
    this.lutMat.dispose();
    this.lutQuad.geometry.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.envTarget?.dispose();
    this.pmrem?.dispose();
  }
}
