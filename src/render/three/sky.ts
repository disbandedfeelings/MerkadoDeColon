// Sky dome: a gradient with drifting procedural clouds whose colours follow the clock
// (blue afternoon -> golden dusk -> deep night with a city glow at the horizon), plus
// the matching distance haze. The dome follows the camera and ignores fog.
import * as THREE from 'three';

const DAY = { top: '#4E86CC', horizon: '#C9DDF0', cloud: '#FFFFFF', shade: '#AFC0D6' };
const DUSK = { top: '#34407A', horizon: '#F0A46A', cloud: '#FFC09A', shade: '#6E5C86' };
const NIGHT = { top: '#070B22', horizon: '#2A2752', cloud: '#3A3558', shade: '#14142A' };
/** Overcast: what rain blends towards (darker by night via the night blend first). */
const RAIN = { top: '#5A6370', horizon: '#8C949E', cloud: '#7A828C', shade: '#4E555E' };

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const frag = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uCloud;
uniform vec3 uShade;
uniform vec3 uSun;
uniform float uTime;
uniform float uGlow;
uniform float uCover;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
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
  float s = max(0.0, dot(d, normalize(uSun)));
  col += uHorizon * pow(s, 8.0) * 0.6 * uGlow;
  // clouds on a plane above
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.12) * 0.55 + vec2(uTime * 0.004, uTime * 0.0015);
    float n = fbm(uv * 1.6);
    float c = smoothstep(0.48 - 0.3 * uCover, 0.78 - 0.25 * uCover, n) * smoothstep(0.0, 0.18, h);
    float lit = smoothstep(0.5, 0.9, fbm(uv * 1.6 + vec2(0.06, 0.03)));
    vec3 cc = mix(uCloud, uShade, lit);
    col = mix(col, cc, c * 0.9);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly horizon = new THREE.Color();
  private u: Record<string, THREE.IUniform>;
  private a = new THREE.Color();
  private b = new THREE.Color();

  constructor() {
    this.u = {
      uTop: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uCloud: { value: new THREE.Color() },
      uShade: { value: new THREE.Color() },
      uSun: { value: new THREE.Vector3(-0.5, 0.15, -0.8) },
      uTime: { value: 0 },
      uGlow: { value: 0 },
      uCover: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false, fog: false });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(200, 32, 16), mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
  }

  private blend(key: keyof typeof DAY, dusk: number, night: number, rain: number, out: THREE.Color): THREE.Color {
    out.set(DAY[key]);
    out.lerp(this.a.set(DUSK[key]), dusk * (1 - rain * 0.7));
    // Overcast greys, dimmed by the night so a rainy night stays dark.
    this.a.set(RAIN[key]).multiplyScalar(1 - 0.85 * night);
    out.lerp(this.a, rain * 0.75);
    return out.lerp(this.b.set(NIGHT[key]), night * (1 - rain * 0.3));
  }

  /** dusk: 0..1 golden-hour weight; night: 0..1 darkness; rain: 0..1 overcast. */
  update(camera: THREE.Camera, time: number, dusk: number, night: number, rain = 0): void {
    this.mesh.position.copy(camera.position);
    this.blend('top', dusk, night, rain, this.u.uTop!.value as THREE.Color);
    this.blend('horizon', dusk, night, rain, this.u.uHorizon!.value as THREE.Color);
    this.blend('cloud', dusk, night, rain, this.u.uCloud!.value as THREE.Color);
    this.blend('shade', dusk, night, rain, this.u.uShade!.value as THREE.Color);
    this.u.uCover!.value = rain;
    this.u.uTime!.value = time;
    this.u.uGlow!.value = Math.max(dusk, night * 0.5) * (1 - rain * 0.6);
    this.horizon.copy(this.u.uHorizon!.value as THREE.Color);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
