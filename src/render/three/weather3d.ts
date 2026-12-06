// Rain: a few thousand streaks in a box that follows the camera, animated entirely on
// the GPU (one draw call, no per-frame CPU work). Each streak falls through the box,
// slanted by the wind, and wraps around the camera as you walk.
import * as THREE from 'three';

export const RAIN_STREAKS = 3200;
const BOX = new THREE.Vector3(30, 14, 30);

const vert = /* glsl */ `
attribute vec3 aSeed;
attribute float aEnd;
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uBox;
uniform vec2 uWind;
uniform float uLen;
varying float vFade;
varying float vEnd;
void main() {
  vec3 p = aSeed * uBox;
  float speed = 11.0 + aSeed.x * 4.0;
  p.y = mod(p.y - uTime * speed, uBox.y);
  // Slant with the wind as it falls.
  p.x += uWind.x * (uBox.y - p.y) * 0.08;
  p.z += uWind.y * (uBox.y - p.y) * 0.08;
  vec3 w;
  w.x = uCam.x + mod(p.x - uCam.x, uBox.x) - uBox.x * 0.5;
  w.z = uCam.z + mod(p.z - uCam.z, uBox.z) - uBox.z * 0.5;
  w.y = p.y;
  // The bottom vertex trails behind the top along the fall direction.
  vec3 dir = normalize(vec3(uWind.x * 0.08 * speed, -speed, uWind.y * 0.08 * speed));
  w -= dir * uLen * aEnd;
  vec4 mv = modelViewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = length(w.xz - uCam.xz);
  vFade = smoothstep(15.0, 6.0, d) * smoothstep(0.0, 0.6, w.y);
  vEnd = aEnd;
}`;

const frag = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vFade;
varying float vEnd;
void main() {
  float a = uAlpha * vFade * mix(1.0, 0.15, vEnd);
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class RainLayer {
  readonly lines: THREE.LineSegments;
  private u: {
    uTime: THREE.IUniform<number>;
    uCam: THREE.IUniform<THREE.Vector3>;
    uBox: THREE.IUniform<THREE.Vector3>;
    uWind: THREE.IUniform<THREE.Vector2>;
    uLen: THREE.IUniform<number>;
    uColor: THREE.IUniform<THREE.Color>;
    uAlpha: THREE.IUniform<number>;
  };

  constructor() {
    const seeds = new Float32Array(RAIN_STREAKS * 2 * 3);
    const ends = new Float32Array(RAIN_STREAKS * 2);
    // Render-only scatter: a fixed low-discrepancy pattern (no Math.random needed).
    for (let i = 0; i < RAIN_STREAKS; i++) {
      const a = (i * 0.754877666) % 1;
      const b = (i * 0.569840291) % 1;
      const c = (i * 0.618033989) % 1;
      for (let k = 0; k < 2; k++) {
        seeds.set([a, c, b], (i * 2 + k) * 3);
        ends[i * 2 + k] = k;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1));
    // position is required by three; the shader builds the real one.
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RAIN_STREAKS * 2 * 3), 3));
    this.u = {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uBox: { value: BOX.clone() },
      uWind: { value: new THREE.Vector2(0.8, 0.3) },
      uLen: { value: 0.55 },
      uColor: { value: new THREE.Color('#C9D6E6') },
      uAlpha: { value: 0.35 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false });
    this.lines = new THREE.LineSegments(g, mat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 7;
    this.lines.visible = false;
  }

  /** intensity 0..1; quality scales how many streaks draw. */
  update(time: number, cam: THREE.Vector3, intensity: number, windX: number, windZ: number, quality: number, night: number): void {
    this.lines.visible = intensity > 0.01;
    if (!this.lines.visible) return;
    const share = quality >= 3 ? 1 : quality === 2 ? 0.7 : quality === 1 ? 0.5 : 0.3;
    this.lines.geometry.setDrawRange(0, Math.floor(RAIN_STREAKS * Math.min(1, intensity * 1.1) * share) * 2);
    this.u.uTime.value = time;
    this.u.uCam.value.copy(cam);
    this.u.uWind.value.set(windX, windZ);
    this.u.uAlpha.value = (0.22 + 0.2 * intensity) * (1 - 0.35 * night);
    this.u.uColor.value.set(night > 0.5 ? '#B8C4E0' : '#D2DCE8');
  }

  dispose(): void {
    this.lines.geometry.dispose();
    (this.lines.material as THREE.Material).dispose();
  }
}
