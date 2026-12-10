// three.js world renderer: a third-person street camera, Blender kit models, a clock-driven
// sky with haze, bloom on the market lights, plus a 2D overlay canvas for name tags,
// bubbles and patience rings.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RARITY } from '../../data/customers';
import { DISH_BY_ID } from '../../data/dishes';
import { APRON_COLORS, FURNITURE_BY_ID, footprint } from '../../data/furniture';
import { signalAt } from '../../sim/ambient';
import { patienceFrac } from '../../sim/customer';
import type { Sim } from '../../sim/sim';
import type { Customer, Vec2 } from '../../types';
import { DISTRICT_NAMES, District, Light, PAL, TILE } from '../../world/tiles';
import { Flock } from './birds';
import { IntroOverlay } from './intro';
import { Particles } from '../particles';
import type { Ghost, WorldRenderer } from '../types';
import { GRILL_CATEGORIES } from '../soundscape';
import { Built, buildDistrict } from './build';
import { ThirdPersonCamera, cameraRelative } from './camera3p';
import { type Act, type CharDraw, CharacterBatch, blinking, patchSkinning, vendorAct } from './chars';
import { MAX_STEPS, STEP } from '../../engine/loop';
import { CH, strideFor } from './clips';
import { COOK_TOP, FoodBatch, cookTint, dishModelKey } from './food3d';
import { Fireworks } from './fireworks';
import { PhotoCamera, focusDistance, photoFileName, savePng } from './photo';
import { PuffLayer } from './smoke';
import { RainLayer } from './weather3d';
import { windUniforms } from './wind';
import { COUNTER_TOP, EateryLayer, buildEatery, eaterySignature, furnitureObject } from './eatery3d';
import { Kit } from './kit';
import { Look, charLook, hashInt, pedName } from './names3d';
import { Sky } from './sky';
import { EMOJI, FONT, glowTexture, labelMaterial, neonLevel, outlineTexture, signUniforms } from './tex';

const MAX_POINT_LIGHTS = 8;
/** Tone-mapping exposure (Khronos PBR Neutral). */
const EXPOSURE = 1.1;
const DIR_YAW = [0, -Math.PI / 2, Math.PI, Math.PI / 2];
/** Name tags show within this distance (m) of the camera. */
const TAG_RANGE = 14;
const EMBERS = 160;
/** Moths per bright bulb near the camera at night. */
const MOTHS_PER_BULB = 6;
const PLAYER_HATS: Record<string, string> = { cap: '#C8553D', salakot: '#C9A25E', bandana: '#D93A2B' };
/** Characters farther than this (m) drop hats, hair, bags and blinks. */
const CHAR_LOD = 30;
/** Grill smoke from street stalls only within this distance (m) of the camera. */
const SMOKE_RANGE = 28;
const TABLE_TOP = 0.79;
/** Umbrella canopy colours (tinted white canopy). */
const UMBRELLAS = ['#D93A2B', '#2F5FD0', '#1B1B1B', '#3E9B4F', '#FFD23D', '#8E44AD', '#FF7A3D', '#E8E2D0'];
/** Sinulog parade: marchers, lanes (x, m) down the main aisle, speed (m/s) and hours. */
/** The day-start fly-through plays once per page load. */
let introPlayed = false;
/** Graphics preset -> quality tier (auto = adaptive, starting at full). */
const PRESET_QUALITY: Record<string, number> = { low: 1, medium: 2, high: 3, auto: 3 };
const PARADE_N = 14;
const PARADE_LANES = [13.4, 14.6];
const PARADE_SPEED = 0.8;
const PARADE_FROM = 19;
const PARADE_TO = 23.5;
const PARADE_SHIRTS = ['#D93A2B', '#FFD23D', '#2F5FD0', '#FF5FA2', '#3E9B4F', '#FF7A3D'];

interface Popup {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

/** Per-character animation state carried between frames. */
interface Anim {
  yaw: number;
  /** Gait cycle position (cycles), stride weight, smoothed speed (m/s), last position. */
  gait: number;
  walk: number;
  speed: number;
  lx: number;
  ly: number;
  seen: boolean;
}

interface Tag {
  x: number;
  y: number;
  name: string;
}

/** Re-usable sprites: hide all at frame start, hand them out as needed. */
class SpritePool {
  private list: THREE.Sprite[] = [];
  private used = 0;
  constructor(private parent: THREE.Object3D) {}
  begin(): void {
    this.used = 0;
  }
  use(mat: THREE.SpriteMaterial, x: number, h: number, y: number, size: number): THREE.Sprite {
    let s = this.list[this.used];
    if (!s) {
      s = new THREE.Sprite(mat);
      s.renderOrder = 5;
      this.parent.add(s);
      this.list.push(s);
    }
    this.used++;
    s.material = mat;
    s.visible = true;
    s.position.set(x, h, y);
    s.scale.set(size, size, size);
    return s;
  }
  end(): void {
    for (let i = this.used; i < this.list.length; i++) (this.list[i] as THREE.Sprite).visible = false;
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export class Renderer3D implements WorldRenderer {
  ghost: Ghost | null = null;
  removeHover: number | null = null;
  customizeOpen = false;
  showPads = false;
  hidePrompt = false;
  fade = 0;
  readonly particles = new Particles();

  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(58, 1, 0.1, 420);
  private cam3 = new ThirdPersonCamera();
  private viewOverhead = false;
  private kit = new Kit();
  private hemi = new THREE.HemisphereLight('#FFFFFF', '#806A50', 1.2);
  private sun = new THREE.DirectionalLight('#FFFFFF', 2);
  private points: THREE.PointLight[] = [];
  private skyDome = new Sky();
  private roomEnv: THREE.Texture | null = null;
  private envIndoor = true;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private embers: THREE.Points;
  private emberPos = new Float32Array(EMBERS * 3);
  private emberVel = new Float32Array(EMBERS);
  private emberCol = new Float32Array(EMBERS * 3);
  private mothAnchors: number[] = [];
  private mothAcc = 0;
  private built: Built | null = null;
  private builtKey = '';
  private eatery: EateryLayer | null = null;
  private eaterySig = '';
  private dyn = new THREE.Group();
  private sprites: SpritePool;
  private chars: CharacterBatch;
  private foods: FoodBatch;
  private smoke = new PuffLayer(420, false);
  private steam = new PuffLayer(260, true, 6, true);
  private playerDraw: CharDraw | null = null;
  private tm = new THREE.Matrix4();
  private tm2 = new THREE.Matrix4();
  private tv = new THREE.Vector3();
  private tv2 = new THREE.Vector3();
  private tc = new THREE.Color();
  private tint = new THREE.Color();
  /** Wind velocity (m/s) the smoke drifts with. */
  private windX = 0.35;
  private windZ = 0.12;
  private rainFx = new RainLayer();
  private fireworks = new Fireworks();
  /** 0 dry .. 1 soaked: lags the rain (wets in a minute, dries slower). */
  private wet = 0;
  private splashAcc = 0;
  private bokeh: BokehPass;
  private gtao: GTAOPass;
  private photoCam = new PhotoCamera();
  /** Pigeons for the fly-in, and its letterbox / title overlay. */
  private flock = new Flock();
  private introOverlay = new IntroOverlay();
  private birdsLaunched = false;
  private photoOn = false;
  private photoFov = 50;
  private photoExposure = 1.05;
  private photoBlur = 0.4;
  private preset = '';
  /** Called for each firework burst (map x, y and height), for the boom sound. */
  onBoom: ((x: number, y: number, h: number) => void) | null = null;  private anims = new Map<string, Anim>();
  private tags: Tag[] = [];
  private vehicles = new Map<number, { obj: THREE.Object3D; key: string; seen: boolean }>();
  private ghostObj: { obj: THREE.Object3D; key: string } | null = null;
  private ghostPad: THREE.Mesh;
  private hoverPad: THREE.Mesh;
  private seatRing: THREE.Mesh;
  private haloMat = new THREE.SpriteMaterial({ map: glowTexture(), color: '#FFD23D', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  private cat: THREE.Object3D | null = null;
  private catKey = -1;
  private octx: CanvasRenderingContext2D;
  private popups: Popup[] = [];
  private w = 800;
  private h = 600;
  private dpr = 1;
  private time = 0;
  private smokeAcc = 0;
  private lastDt = 0;
  private animAcc = 0;
  private shake = 0;
  private ray = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private v = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private off: (() => void)[] = [];
  /** 3 = full, 2 = no bloom, 1 = no bloom or shadows, 0 = all off and 1x resolution. Steps down on slow GPUs. */
  private quality = 3;
  private perfAcc = 0;
  private perfFrames = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private overlay: HTMLCanvasElement,
    private sim: Sim,
  ) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    // Khronos PBR Neutral keeps base colours true: saturated parasols, jeepneys and signs
    // don't skew orange the way they did under ACES, and cream signs stay cream (AgX greyed them).
    this.gl.toneMapping = THREE.NeutralToneMapping;
    this.gl.toneMappingExposure = EXPOSURE;
    const c = overlay.getContext('2d');
    if (!c) throw new Error('2D overlay unavailable');
    this.octx = c;

    // `antialias` only covers the default framebuffer: the post chain renders into its own
    // targets, so they get 4x MSAA themselves (half float keeps the bright bulbs above 1.0).
    this.composer = new EffectComposer(this.gl, new THREE.WebGLRenderTarget(800, 600, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Ambient occlusion: contact darkening under stalls, between slats, at wall bases and
    // around people, so things sit on the street instead of floating over it.
    this.gtao = new GTAOPass(this.scene, this.camera, 800, 600);
    this.gtao.updateGtaoMaterial({ radius: 0.7, distanceExponent: 1.6, thickness: 1.5, scale: 1.15, samples: 12 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    this.gtao.blendIntensity = 0.9;
    // Ambient occlusion and depth of field see characters in their pose, not the bind pose.
    patchSkinning(this.gtao.normalMaterial);
    // Smoke and steam leave their coverage in the frame's alpha (smoke.ts); fade the AO by
    // it, so what's behind a plume doesn't show through as darkened outlines.
    {
      const blend = this.gtao.blendMaterial as THREE.ShaderMaterial;
      blend.uniforms.tBeauty = { value: null };
      blend.fragmentShader = blend.fragmentShader
        .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\nuniform sampler2D tBeauty;')
        .replace('mix(vec3(1.), texel.rgb, intensity)', 'mix(vec3(1.), texel.rgb, intensity * clamp(texture2D(tBeauty, vUv).a, 0.0, 1.0))');
      const render = this.gtao.render.bind(this.gtao);
      this.gtao.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
        (blend.uniforms.tBeauty as THREE.IUniform<THREE.Texture | null>).value = readBuffer.texture;
        render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      };
    }
    this.composer.addPass(this.gtao);
    // Depth of field, photo mode only.
    this.bokeh = new BokehPass(this.scene, this.camera, { focus: 10, aperture: 0.002, maxblur: 0.01 });
    patchSkinning((this.bokeh as unknown as { _materialDepth: THREE.MeshDepthMaterial })._materialDepth);
    this.bokeh.enabled = false;
    this.composer.addPass(this.bokeh);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(800, 600), 0.6, 0.55, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.scene.add(this.hemi, this.skyDome.mesh);
    // Sun and moon shadows: three cascades split along the view (sharp near the camera,
    // still there 110 m down the street). Each cascade is its own directional light, so
    // every lit material is set up for CSM (see csmMaterials), or it would get the sun three
    // times over. `this.sun` only holds the colour and intensity the cascades copy.
    this.csm = new CSM({
      camera: this.camera,
      parent: this.scene,
      cascades: 3,
      maxFar: 110,
      mode: 'practical',
      shadowMapSize: 2048,
      shadowBias: -0.0004,
      lightDirection: new THREE.Vector3(-1, -1, -1).normalize(),
      lightIntensity: 2,
      lightNear: 1,
      lightFar: 400,
      lightMargin: 80,
    });
    this.csm.fade = true;
    this.csm.updateFrustums();
    for (const l of this.csm.lights) l.shadow.normalBias = 0.03;
    for (let i = 0; i < MAX_POINT_LIGHTS; i++) {
      const p = new THREE.PointLight('#FFC66B', 0, 8, 1.4);
      this.points.push(p);
      this.scene.add(p);
    }
    this.scene.add(this.dyn);
    this.chars = new CharacterBatch(this.kit);
    this.scene.add(this.chars.group);
    this.scene.add(this.flock.group);
    this.foods = new FoodBatch(this.kit);
    this.scene.add(this.foods.group, this.smoke.points, this.steam.points, this.rainFx.lines, this.fireworks.sparks.points);
    this.sprites = new SpritePool(this.dyn);
    const padGeo = new THREE.PlaneGeometry(1, 1);
    this.ghostPad = new THREE.Mesh(padGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    this.ghostPad.rotation.x = -Math.PI / 2;
    this.hoverPad = new THREE.Mesh(padGeo, new THREE.MeshBasicMaterial({ map: outlineTexture('#FF3B30', 'rgba(255,59,48,0.25)'), transparent: true, depthWrite: false }));
    this.hoverPad.rotation.x = -Math.PI / 2;
    this.seatRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 32), new THREE.MeshBasicMaterial({ color: '#F2B134', transparent: true, depthWrite: false, toneMapped: false }));
    this.seatRing.rotation.x = -Math.PI / 2;
    this.dyn.add(this.ghostPad, this.hoverPad, this.seatRing);
    this.scene.fog = new THREE.FogExp2('#C9DDF0', 0.016);

    // Embers drifting up through the warm light (render-only randomness).
    for (let i = 0; i < EMBERS; i++) {
      this.emberPos[i * 3] = (Math.random() - 0.5) * 26;
      this.emberPos[i * 3 + 1] = Math.random() * 7;
      this.emberPos[i * 3 + 2] = (Math.random() - 0.5) * 26;
      this.emberVel[i] = 0.25 + Math.random() * 0.6;
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(this.emberPos, 3));
    eg.setAttribute('color', new THREE.BufferAttribute(this.emberCol, 3));
    this.embers = new THREE.Points(
      eg,
      new THREE.PointsMaterial({ size: 0.09, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, toneMapped: false }),
    );
    this.embers.frustumCulled = false;
    this.scene.add(this.embers);

    this.off.push(
      sim.events.on('particles', (e) => {
        if (e.kind === 'dust') this.dustPuff(e.x, e.y, e.n ?? 8);
        else this.particles.emit(e.kind, e.x, e.y, e.n ?? 6);
      }),
    );
    this.off.push(sim.events.on('popup', (p) => this.popups.push({ ...p, life: 1.4 })));
    this.off.push(sim.events.on('shake', (s) => (this.shake = Math.max(this.shake, s))));
    this.off.push(sim.events.on('teleported', () => this.snapCamera()));
    this.snapCamera();
    // Dev builds: reachable from the console for inspection and benchmarks.
    if (import.meta.env.DEV) (window as unknown as { __r3d?: Renderer3D }).__r3d = this;
  }

  async load(base: string): Promise<void> {
    await this.kit.load(base);
  }

  // ------------------------------------------------------------ photo mode

  /** Enter or leave photo mode (free camera, depth of field, no overlay). */
  setPhoto(on: boolean): void {
    if (on === this.photoOn) return;
    this.photoOn = on;
    if (on) {
      const d = this.sim.districts[this.sim.player.district];
      this.photoCam.mapW = d.w;
      this.photoCam.mapH = d.h;
      this.photoCam.enter(this.camera);
      this.cam3.intro = 0;
    }
  }

  photoParams(fov: number, exposure: number, blur: number): void {
    this.photoFov = fov;
    this.photoExposure = exposure;
    this.photoBlur = blur;
  }

  photoMove(mx: number, my: number, up: number, dt: number, fast: boolean): void {
    this.photoCam.move(mx, my, up, dt, fast);
  }

  photoLook(dx: number, dy: number): void {
    this.photoCam.look(dx, dy, this.sim.settings.lookSpeed, this.sim.settings.invertY);
  }

  /** Render one frame and save it as a PNG. */
  savePhoto(): void {
    this.render(1, 0);
    savePng(this.gl.domElement, photoFileName(this.sim.clock.day, this.sim.clock.hour));
  }

  /** Is the day-start fly-through playing? */
  get introPlaying(): boolean {
    return this.cam3.intro > 0;
  }

  skipIntro(): void {
    this.cam3.skipIntro();
  }

  private csm: CSM;
  /** Lit materials already set up for the shadow cascades. */
  private csmMats = new WeakSet<THREE.Material>();
  private csmView = '';

  /** Set up every lit material in the scene for the cascades (cheap after the first pass:
   * one WeakSet lookup per material). Each material's own shader patches (PBR, wind,
   * street) keep running; CSM's hook runs after them. */
  private csmMaterials(): void {
    const setup = (m: THREE.Material) => {
      if (this.csmMats.has(m)) return;
      this.csmMats.add(m);
      const lit = m as THREE.Material & { isMeshStandardMaterial?: boolean; isMeshLambertMaterial?: boolean; isMeshPhongMaterial?: boolean; isMeshToonMaterial?: boolean };
      if (!(lit.isMeshStandardMaterial || lit.isMeshLambertMaterial || lit.isMeshPhongMaterial || lit.isMeshToonMaterial)) return;
      const own = m.onBeforeCompile;
      this.csm.setupMaterial(m);
      const csmHook = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        own.call(m, sh, r);
        csmHook.call(m, sh, r);
      };
      m.needsUpdate = true;
    };
    this.scene.traverse((o) => {
      const mat = (o as THREE.Mesh).material;
      if (!mat) return;
      if (Array.isArray(mat)) mat.forEach(setup);
      else setup(mat);
    });
  }

  private setQuality(q: number): void {
    this.quality = q;
    const pr = q <= 1 && this.preset !== 'auto' ? 1 : q === 0 ? 1 : Math.min(this.dpr, 1.5);
    this.gl.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    // Particle budgets follow the tier.
    const share = q >= 3 ? 1 : q === 2 ? 0.7 : q === 1 ? 0.45 : 0.3;
    this.smoke.budget = Math.floor(420 * share);
    this.steam.budget = Math.floor(260 * share);
    this.fireworks.sparks.budget = Math.floor(2400 * Math.max(0.5, share));
    // Shadow cascades: 2048 texels each on the top tier, 1024 below.
    const size = q >= 3 ? 2048 : 1024;
    if (this.csm.shadowMapSize !== size) {
      this.csm.shadowMapSize = size;
      for (const l of this.csm.lights) {
        l.shadow.mapSize.set(size, size);
        l.shadow.map?.dispose();
        l.shadow.map = null;
      }
    }
  }

  /** Apply the Settings graphics preset when it changes. */
  private applyPreset(): void {
    const g = this.sim.settings.graphics ?? 'auto';
    if (g === this.preset) return;
    this.preset = g;
    this.setQuality(PRESET_QUALITY[g] ?? 3);
    this.perfAcc = 0;
    this.perfFrames = 0;
  }

  resize(w: number, h: number, dpr: number): void {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    const pr = this.quality === 0 || (this.quality <= 1 && this.preset !== 'auto' && this.preset !== '') ? 1 : Math.min(dpr, 1.5);
    this.gl.setPixelRatio(pr);
    this.gl.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    const cv = this.gl.domElement;
    cv.style.width = `${w}px`;
    cv.style.height = `${h}px`;
    this.overlay.width = Math.floor(w * dpr);
    this.overlay.height = Math.floor(h * dpr);
    this.overlay.style.width = `${w}px`;
    this.overlay.style.height = `${h}px`;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    for (const l of [this.smoke, this.steam]) l.setScale(h * pr, this.camera.fov);
  }

  addZoom(steps: number): void {
    this.cam3.zoom(steps);
  }

  orbit(dx: number, dy: number): void {
    this.cam3.orbit(dx, dy);
  }

  /** Input (x right, y back) -> map movement relative to where the camera looks. */
  moveBasis(x: number, y: number): Vec2 {
    return cameraRelative(x, y, this.cam3.moveYaw());
  }

  toggleView(): void {
    this.viewOverhead = !this.viewOverhead;
  }

  /** You hear from the camera, facing where it looks. */
  listener(): { x: number; y: number; yaw: number } {
    this.camera.getWorldDirection(this.fwd);
    return { x: this.camera.position.x, y: this.camera.position.z, yaw: Math.atan2(this.fwd.x, -this.fwd.z) };
  }

  panTo(x: number, y: number): void {
    this.cam3.snap(x, y, this.sim.player.dir);
  }

  snapCamera(): void {
    const p = this.sim.player.pos;
    this.cam3.snap(p.x, p.y, this.sim.player.dir);
  }

  screenToWorld(sx: number, sy: number): Vec2 {
    const ndc = new THREE.Vector2((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const hit = this.ray.ray.intersectPlane(this.groundPlane, new THREE.Vector3());
    return hit ? { x: hit.x, y: hit.z } : { x: -1, y: -1 };
  }

  dispose(): void {
    for (const f of this.off) f();
    this.built?.dispose();
    this.eatery?.dispose();
    this.chars.dispose();
    this.flock.dispose();
    this.introOverlay.dispose();
    this.foods.dispose();
    this.smoke.dispose();
    this.steam.dispose();
    this.rainFx.dispose();
    this.fireworks.dispose();
    this.skyDome.dispose();
    this.roomEnv?.dispose();
    this.embers.geometry.dispose();
    this.composer.dispose();
    this.csm.dispose();
    this.gl.dispose();
  }

  // ------------------------------------------------------------ frame

  private ensureDistrict(d: District): void {
    const festival = d.id === 'grocery' && this.sim.festival();
    const key = `${d.id}:${d.seedUsed}:${this.kit.version}:${festival}`;
    if (key === this.builtKey) return;
    if (this.built) {
      this.scene.remove(this.built.group);
      this.built.dispose();
    }
    this.built = buildDistrict(d, this.kit, { festival });
    this.builtKey = key;
    this.scene.add(this.built.group);
    this.cam3.heights = this.built.heights;
    this.cam3.mapW = d.w;
    this.cam3.mapH = d.h;
    // Entities from the previous district go too.
    this.anims.clear();
    for (const v of this.vehicles.values()) this.dyn.remove(v.obj);
    this.vehicles.clear();
    // Force the stall layer to be re-evaluated (and dropped outside the Puwesto).
    this.eaterySig = 'stale';
  }

  private ensureEatery(d: District): void {
    const showGreen = this.customizeOpen || this.showPads;
    const sig = d.id === 'eatery' ? `${eaterySignature(this.sim, showGreen)}|${this.kit.version}` : '';
    if (sig === this.eaterySig) return;
    this.eaterySig = sig;
    if (this.eatery) {
      this.scene.remove(this.eatery.group);
      this.eatery.dispose();
      this.eatery = null;
    }
    if (d.id !== 'eatery') return;
    this.eatery = buildEatery(this.sim, this.kit, showGreen);
    if (this.eatery) this.scene.add(this.eatery.group);
  }

  private watchPerformance(frameDt: number): void {
    // Throttled background frames (~1 s) say nothing about the GPU: ignore them.
    if (frameDt <= 0 || frameDt > 0.25 || this.quality === 0 || this.preset !== 'auto' || this.photoOn) return;
    this.perfAcc += frameDt;
    if (++this.perfFrames < 150) return;
    const avg = this.perfAcc / this.perfFrames;
    this.perfAcc = 0;
    this.perfFrames = 0;
    if (avg < 1 / 40) return;
    this.setQuality(this.quality - 1);
    console.info(`3D view: average frame ${(avg * 1000).toFixed(0)} ms, lowering quality to ${this.quality}.`);
  }

  render(alpha: number, frameDt: number): void {
    const sim = this.sim;
    this.applyPreset();
    this.watchPerformance(frameDt);
    const d = sim.districts[sim.player.district];
    this.time += frameDt;
    this.lastDt = frameDt;
    this.particles.update(frameDt);
    this.flock.update(frameDt);
    for (const p of this.popups) {
      p.life -= frameDt;
      p.y -= frameDt * 0.8;
    }
    this.popups = this.popups.filter((p) => p.life > 0);
    this.ensureDistrict(d);
    this.ensureEatery(d);
    const built = this.built;
    if (!built) return;

    // Camera: behind the player at street level, overhead while customizing.
    const pl = sim.player;
    const px = pl.prev.x + (pl.pos.x - pl.prev.x) * alpha;
    const py = pl.prev.y + (pl.pos.y - pl.prev.y) * alpha;
    let sx = 0;
    let sy = 0;
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - frameDt * 2);
      sx = (Math.random() - 0.5) * this.shake * 0.25;
      sy = (Math.random() - 0.5) * this.shake * 0.25;
    }
    this.cam3.overhead = this.customizeOpen || this.viewOverhead;
    const st = sim.settings;
    this.cam3.lookSpeed = st.lookSpeed ?? 1;
    this.cam3.invertY = !!st.invertY;
    this.cam3.bob = st.headBob && !this.cam3.overhead && this.playerDraw ? (this.chars.poseOf(this.playerDraw)[CH.bob] as number) * 2 : 0;
    // Once per page load, the first street frame opens with a fly-in over the roofs.
    if (!introPlayed && this.kit.ready && !this.photoOn) {
      introPlayed = true;
      if (!this.cam3.overhead) {
        this.cam3.startIntro();
        this.birdsLaunched = false;
      }
    }
    this.cam3.fov = st.fov ?? 58;
    if (this.photoOn) this.photoCam.apply(this.camera);
    else this.cam3.update(this.camera, px, py, frameDt, sx, sy);
    // The fly-in: pigeons off the roof on cue, the lens, bars and title card.
    const intro = this.photoOn ? null : this.cam3.introFrame;
    const plan = this.cam3.plan;
    if (intro && plan && !this.birdsLaunched && this.cam3.introTime >= plan.birds.t) {
      this.birdsLaunched = true;
      const [bx, by, bz] = plan.birds.at;
      this.flock.launch(bx, by, bz, plan.birds.dir[0], plan.birds.dir[1], 42, sim.clock.day);
    }
    this.introOverlay.update(intro, `${DISTRICT_NAMES[d.id]} · Day ${sim.clock.day}`);
    const fov = this.photoOn ? this.photoFov : (intro?.fov ?? st.fov ?? 58);
    if (fov !== this.camera.fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.gl.toneMappingExposure = (this.photoOn ? this.photoExposure : 1.05) * (EXPOSURE / 1.05);

    // Day and night.
    const indoor = d.id === 'home' || d.id === 'shop';
    const night = sim.clock.darkness();
    const lightsOn = Math.max(0, Math.min(1, (sim.clock.hour - 17) * 2));
    const n = indoor ? (d.id === 'home' ? 0.35 * night : 0) : night;
    const dusk = Math.max(0, 1 - Math.abs(night - 0.45) / 0.45);
    // Weather: rain from the sim's seeded day schedule; the street stays wet a while after.
    const rain = indoor ? 0 : sim.rain();
    const wetTarget = Math.min(1, sim.rain() * 1.6);
    this.wet += (wetTarget - this.wet) * Math.min(1, frameDt * (wetTarget > this.wet ? 0.25 : 0.04));
    windUniforms.uWind.value = 0.6 + 1.4 * rain;
    this.windX = 0.35 + 1.6 * rain;
    this.windZ = 0.12 + 0.5 * rain;
    this.skyDome.update(this.camera, this.time, indoor ? 0 : dusk, indoor ? 0.6 : n, rain, sim.clock.hour);
    this.updateEnvironment(indoor, frameDt);
    this.skyDome.mesh.visible = !indoor;
    const fog = this.scene.fog as THREE.FogExp2;
    if (indoor) {
      this.scene.background = new THREE.Color('#141724');
      fog.color.set('#141724');
      fog.density = 0.004;
    } else {
      this.scene.background = this.skyDome.horizon;
      fog.color.copy(this.skyDome.horizon);
      fog.density = 0.009 + 0.006 * dusk + 0.004 * n + 0.014 * rain;
    }
    this.hemi.color.set('#FFFFFF').lerp(new THREE.Color('#FFC9A0'), dusk * 0.5).lerp(new THREE.Color('#5A6CB0'), n);
    this.hemi.groundColor.set('#8A7458').lerp(new THREE.Color('#1A1A2A'), n);
    // The sky's environment map now does most of the ambient light; the hemisphere only fills.
    this.hemi.intensity = indoor ? 1.1 : (0.7 - 0.35 * n) * (1 - 0.25 * rain);
    this.sun.color.set('#FFF4E0').lerp(new THREE.Color('#FFB070'), dusk).lerp(new THREE.Color('#8FA8FF'), n);
    this.sun.intensity = indoor ? 1.3 : (2.4 - 1.95 * n) * (1 - 0.65 * rain);
    // The shadows come from the sun's real place in the sky (the moon after dark).
    const ld = this.skyDome.light;
    this.csm.lightDirection.set(-ld.x, -Math.max(0.05, ld.y), -ld.z).normalize();
    for (const l of this.csm.lights) {
      l.color.copy(this.sun.color);
      l.intensity = this.sun.intensity;
    }
    const lit = sim.settings.lighting ? lightsOn : 0;
    // "Lighting" off in Settings also drops shadows and bloom, for slow machines.
    const shadows = sim.settings.lighting && this.quality >= 1;
    if (shadows !== this.gl.shadowMap.enabled) {
      this.gl.shadowMap.enabled = shadows;
      // Shaders are compiled with or without shadow sampling: rebuild them.
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) for (const x of m) x.needsUpdate = true;
        else if (m) m.needsUpdate = true;
      });
    }
    built.ground.emissiveIntensity = lit * (0.25 + 0.75 * n) * 0.45 * (1 + 0.6 * this.wet);
    // Wet street: darker, and half see-through to the mirrored lights under it.
    const wet = indoor ? 0 : this.wet;
    built.ground.color.setScalar(1 - 0.32 * wet);
    // Water on the street turns it glossy and fills puddles, which go see-through to the
    // mirrored signs and bulbs under the street (see groundDetail.ts).
    built.ground.opacity = 1 - 0.12 * wet;
    built.groundFx.uWet.value = wet;
    built.groundFx.uRain.value = rain;
    built.groundFx.uTime.value = this.time;
    built.mirror.visible = wet > 0.02;
    const glassK = 1 + 0.35 * lit * n;
    built.farFacade.emissiveIntensity = Math.min(1, lit * (0.35 + 0.65 * n)) * 0.9;
    built.lod.update(this.camera.position.x, this.camera.position.z);
    built.glassLit.color.set('#8293A8').lerp(new THREE.Color(glassK, glassK * 0.98, glassK * 0.95), Math.min(1, lit * (0.35 + 0.65 * n)));
    // Signs stay just under the bloom threshold so their lettering stays crisp.
    if (built.signs) built.signs.color.setScalar(0.82 + 0.1 * lit * n);
    built.halos.opacity = lit * (0.2 + 0.35 * n);
    this.kit.glow.color.setScalar(0.6 + 0.35 * lightsOn + 0.6 * lit * n);
    this.kit.glowSway.color.copy(this.kit.glow.color);
    windUniforms.uWindTime.value = this.time;
    signUniforms.uSignTime.value = this.time;
    // Light cones under the bulbs show once the air is dark enough.
    if (built.cones) built.cones.color.setScalar(indoor ? 0 : lit * n * 0.11);
    for (const ne of built.neons) ne.mat.color.setScalar(neonLevel(this.time, ne.seed) * (0.55 + 0.45 * lightsOn));
    this.bloom.strength = 0.15 + 0.45 * lit * Math.max(n, dusk * 0.5) + 0.55 * this.fireworks.flash;
    this.bloom.threshold = 1.0;
    this.updatePointLights(d, built, lit, n, px, py);
    this.updateEmbers(px, py, frameDt, indoor ? 0 : lit * Math.max(n, dusk), indoor ? 0 : lit * n, built);

    // Animated signs at 12 Hz.
    this.animAcc += frameDt;
    if (this.animAcc > 1 / 12) {
      this.animAcc = 0;
      for (const a of built.animated) a.draw(this.time, lightsOn);
    }
    const sig = signalAt(sim.time);
    for (const t of built.traffic) {
      const on = [sig === 'red', sig === 'yellow', sig === 'green'];
      const cols = [PAL.red, PAL.yellow, PAL.green];
      t.lamps.forEach((l, i) => (l.material as THREE.MeshBasicMaterial).color.set(on[i] ? (cols[i] as string) : '#2A2A2A'));
    }
    for (const f of built.fans) f.rotation.y += frameDt * 5;
    for (const p of built.pedestals) {
      p.rotation.y = this.time * 0.8 + (p.userData.phase as number);
      p.position.y = 0.62 + Math.sin(this.time * 2 + (p.userData.phase as number)) * 0.04;
    }

    // Entities.
    this.sprites.begin();
    this.chars.begin();
    this.foods.begin();
    this.tags.length = 0;
    for (const a of this.anims.values()) a.seen = false;
    for (const v of this.vehicles.values()) v.seen = false;
    this.syncPlayer(px, py, frameDt);
    const cam = this.camera.position;
    const t = this.time;
    built.vendors.forEach((v, i) => {
      const grill = GRILL_CATEGORIES.has(v.category);
      let act: Act = vendorAct(v.category, i, grill);
      const far = Math.hypot(v.x - cam.x, v.y - cam.z) > CHAR_LOD;
      // Now and then a vendor waves at someone walking by.
      if (act === 'idle' && !far && hashInt(i, Math.floor(t / 2.5)) % 3 === 0 && this.someoneNear(v.x, v.y, 3, px, py)) act = 'wave';
      // Vendors look up at you as you pass.
      const lookAt = !far && Math.hypot(px - v.x, py - v.y) < 4 ? { x: px, y: py } : undefined;
      this.chars.add({ id: `v${i}`, x: v.x, y: v.y, yaw: v.yaw, bob: 0, seated: false, look: charLook(v.variant), apron: i % 3 === 0 ? '#FFF8E7' : undefined, act, t, phase: (hashInt(i, 9) % 100) / 37, blink: blinking(t, 5000 + i), far, lookAt });
      this.tags.push({ x: v.x, y: v.y, name: pedName(5000 + i) });
      if (grill && !far && Math.hypot(v.gx - cam.x, v.gy - cam.z) < SMOKE_RANGE && Math.random() < frameDt * 3.2)
        this.smoke.emit({ x: v.gx + (Math.random() - 0.5) * 0.6, y: 1.05, z: v.gy + (Math.random() - 0.5) * 1.6, vy: 0.55, size0: 0.3, size1: 1.8, life: 3.4, color: '#ADA8A0', alpha: 0.34, windK: 0.7, drag: 0.25, gravity: -0.04 });
    });
    // In the rain people hurry (bigger swing) and about a third put up an umbrella.
    const umbrellaShare = rain > 0.1 ? 3 + Math.round(2 * rain) : 0;
    for (const p of sim.ambient.peds) {
      const x = p.prev.x + (p.pos.x - p.prev.x) * alpha;
      const y = p.prev.y + (p.pos.y - p.prev.y) * alpha;
      const a = this.pose(`p${p.id}`, p.dir, x, y, p.pause <= 0, frameDt, p.pos.x - p.prev.x, p.pos.y - p.prev.y, 1 + 0.25 * rain);
      const far = Math.abs(x - cam.x) + Math.abs(y - cam.z) > CHAR_LOD;
      const umbrella = hashInt(p.id, 77) % 10 < umbrellaShare;
      // Passers-by glance at you when close.
      const lookAt = !far && Math.abs(px - x) + Math.abs(py - y) < 3 ? { x: px, y: py } : undefined;
      const c: CharDraw = { id: `p${p.id}`, x, y, yaw: a.yaw, gait: a.gait, walk: a.walk, bob: 0, seated: false, look: charLook(p.variant), bag: p.bag, blink: blinking(t, p.id), far, act: umbrella ? 'umbrella' : 'idle', t, phase: (p.id % 17) * 0.47, lookAt };
      this.chars.add(c);
      if (umbrella) {
        const hand = this.chars.hand(c, -1, this.tv);
        this.tm.makeRotationY(a.yaw).setPosition(hand.x, hand.y, hand.z);
        this.foods.add('umbrella', this.tm, this.tc.set(UMBRELLAS[hashInt(p.id, 78) % UMBRELLAS.length] as string));
      }
      this.tags.push({ x, y, name: pedName(p.id) });
    }
    if (d.id === 'grocery' && sim.festival()) this.syncParade(d, t);
    if (d.id === 'grocery')
      for (const v of sim.ambient.vehicles) {
        const x = v.prevX + (v.x - v.prevX) * alpha;
        const key =
          v.kind === 'motorbike' ? `veh_motorbike_${v.variant % 3}_${v.riders}` : v.kind === 'jeepney' ? `veh_jeepney_${v.variant % 4}` : v.kind === 'sedan' ? `veh_sedan_${v.variant % 3}` : `veh_${v.kind}_${v.variant % 2}`;
        let e = this.vehicles.get(v.id);
        if (!e || e.key !== key) {
          if (e) this.dyn.remove(e.obj);
          const obj = this.kit.makeOr(key, v.len, 1.6, 1.8, '#B0BEC5');
          if (!this.kit.has(key)) obj.children[0]?.position.set(0, 0.8, 0);
          if (v.route) {
            const tag = new THREE.Sprite(labelMaterial(v.route, { color: '#C8553D', bg: '#FFF8E7', emoji: false }));
            tag.position.set(1.3, 2.5, 0);
            tag.scale.setScalar(0.7);
            obj.add(tag);
          }
          e = { obj, key, seen: true };
          this.vehicles.set(v.id, e);
          this.dyn.add(obj);
        }
        e.seen = true;
        e.obj.position.set(x, 0, v.y);
        e.obj.rotation.y = v.dir > 0 ? 0 : Math.PI;
      }
    if (d.id === 'eatery') this.syncEatery(alpha, frameDt);
    else {
      this.ghostPad.visible = false;
      this.hoverPad.visible = false;
      if (this.ghostObj) this.ghostObj.obj.visible = false;
      if (this.cat) this.cat.visible = false;
    }
    for (const [id, a] of this.anims) if (!a.seen) this.anims.delete(id);
    for (const [id, v] of this.vehicles)
      if (!v.seen) {
        this.dyn.remove(v.obj);
        this.vehicles.delete(id);
      }
    this.syncCarry(px, py);
    this.chars.end();
    this.foods.end();
    this.sprites.end();

    // Sparks from the hot pans (2D overlay); smoke and steam are 3D puffs (syncCooking).
    this.smokeAcc += frameDt;
    if (this.smokeAcc > 0.18 && d.id === 'eatery') {
      this.smokeAcc = 0;
      for (const a of sim.appliances)
        if ((a.family === 'grill' || a.family === 'kawali') && a.slots.some((s) => s !== null)) this.particles.emit('sizzle', a.tile.x + 0.5, a.tile.y + 0.5, 1);
    }
    // Smoke drifts with the wind and catches the warm bulbs at night.
    this.smoke.update(frameDt, this.windX, this.windZ);
    this.steam.update(frameDt, this.windX, this.windZ);
    const warm = indoor ? 0 : lit * n;
    this.tint.setRGB(1, 1, 1).lerp(this.tc.set('#FFB27A'), warm * 0.55).multiplyScalar(1 - 0.45 * n + 0.25 * warm);
    this.smoke.setTint(this.tint);
    this.steam.setTint(this.tc.copy(this.tint).multiplyScalar(0.8));

    // Rain streaks, splashes on the street, and the Sinulog fireworks.
    this.rainFx.update(this.time, cam, rain, this.windX, this.windZ, this.quality, n);
    this.splashAcc += frameDt * rain * (this.quality >= 2 ? 40 : 15);
    while (this.splashAcc > 1) {
      this.splashAcc--;
      const sx2 = cam.x + (Math.random() - 0.5) * 16;
      const sz2 = cam.z + (Math.random() - 0.5) * 16;
      this.steam.emit({ x: sx2, y: 0.03, z: sz2, vy: 0.4, size0: 0.05, size1: 0.22, life: 0.3, color: '#9FB0C8', alpha: 0.35, gravity: 1.5 });
    }
    this.fireworks.sync(sim.seed, sim.clock.day, sim.clock.hour, d.id === 'grocery' || d.id === 'eatery' ? sim.festival() : false, d.w, d.h, (x, y, z) => this.onBoom?.(x, z, y));
    this.fireworks.update(frameDt, this.windX, this.windZ);
    this.fireworks.sparks.points.visible = !indoor;

    // Depth of field focuses on what sits in the middle of the photo.
    // ...and during the fly-in (on High), a focus pull held on you.
    const introDof = !this.photoOn && this.cam3.introFrame && this.quality >= 3 ? this.cam3.introFrame.dof : 0;
    this.bokeh.enabled = (this.photoOn && this.photoBlur > 0.01) || introDof > 0.02;
    if (this.bokeh.enabled && introDof > 0.02) {
      const u = this.bokeh.uniforms as Record<string, THREE.IUniform<number>>;
      (u.focus as THREE.IUniform<number>).value = Math.hypot(this.camera.position.x - px, this.camera.position.y - 1.2, this.camera.position.z - py);
      (u.aperture as THREE.IUniform<number>).value = 0.0016 * introDof;
      (u.maxblur as THREE.IUniform<number>).value = 0.007 * introDof;
    } else if (this.bokeh.enabled) {
      this.camera.getWorldDirection(this.fwd);
      const focus = focusDistance(this.camera.position, this.fwd, (x, z) => {
        const tx = Math.floor(x);
        const tz = Math.floor(z);
        return tx < 0 || tz < 0 || tx >= d.w || tz >= d.h ? 0 : (built.heights[tz * d.w + tx] ?? 0);
      });
      const u = this.bokeh.uniforms as Record<string, THREE.IUniform<number>>;
      (u.focus as THREE.IUniform<number>).value = focus;
      (u.aperture as THREE.IUniform<number>).value = 0.0004 + 0.0035 * this.photoBlur;
      (u.maxblur as THREE.IUniform<number>).value = 0.003 + 0.012 * this.photoBlur;
    }
    this.bloom.enabled = sim.settings.lighting;
    // Shadow cascades follow the camera; re-split them when the lens changes (resize, photo
    // zoom), and set up any lit material that joined the scene since last frame.
    this.camera.updateMatrixWorld();
    const view = `${this.camera.fov}|${this.camera.aspect}|${this.camera.near}`;
    if (view !== this.csmView) {
      this.csmView = view;
      this.csm.updateFrustums();
    }
    this.csmMaterials();
    this.csm.update();
    if ((this.quality >= 3 && sim.settings.lighting) || this.photoOn) this.composer.render(frameDt);
    else this.gl.render(this.scene, this.camera);
    if (this.photoOn) {
      this.octx.setTransform(1, 0, 0, 1, 0, 0);
      this.octx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    } else this.drawOverlay(d, px, py, alpha);
  }

  /** Embers drift up through the warm light; at night some become moths circling the
   * bright bulbs near the camera. */
  private updateEmbers(px: number, py: number, dt: number, amount: number, night: number, built: Built): void {
    const mat = this.embers.material as THREE.PointsMaterial;
    mat.opacity = amount * 0.9;
    this.embers.visible = amount > 0.02;
    if (!this.embers.visible) return;
    // Re-pick the bulbs the moths circle twice a second.
    this.mothAcc -= dt;
    if (this.mothAcc <= 0) {
      this.mothAcc = 0.5;
      this.mothAnchors = [];
      if (night > 0.4) {
        const c = this.camera.position;
        const b = built.bulbs;
        const near: { i: number; d: number }[] = [];
        for (let i = 0; i < b.length; i += 3) {
          const d2 = ((b[i] as number) - c.x) ** 2 + ((b[i + 2] as number) - c.z) ** 2;
          if (d2 < 64) near.push({ i, d: d2 });
        }
        near.sort((x, y) => x.d - y.d);
        for (const n of near.slice(0, 8)) this.mothAnchors.push(b[n.i] as number, b[n.i + 1] as number, b[n.i + 2] as number);
      }
    }
    const moths = Math.min(EMBERS, (this.mothAnchors.length / 3) * MOTHS_PER_BULB);
    const p = this.emberPos;
    const col = this.emberCol;
    const t = this.time;
    for (let i = 0; i < EMBERS; i++) {
      if (i < moths) {
        const a = (i % (this.mothAnchors.length / 3)) * 3;
        const ph = i * 2.399;
        const r = 0.16 + (i % 5) * 0.07;
        const w = 2.2 + (i % 7) * 0.35;
        p[i * 3] = (this.mothAnchors[a] as number) + Math.cos(w * t + ph) * r;
        p[i * 3 + 1] = (this.mothAnchors[a + 1] as number) - 0.05 + Math.sin(w * 1.7 * t + ph) * 0.12;
        p[i * 3 + 2] = (this.mothAnchors[a + 2] as number) + Math.sin(w * t + ph) * r;
        col[i * 3] = 1;
        col[i * 3 + 1] = 0.95;
        col[i * 3 + 2] = 0.8;
        continue;
      }
      let x = p[i * 3] as number;
      let y = (p[i * 3 + 1] as number) + (this.emberVel[i] as number) * dt;
      let z = p[i * 3 + 2] as number;
      x += Math.sin(t * 0.9 + i) * dt * 0.25 + this.windX * dt * 0.3;
      // Keep them in a box around the player; recycle at the top.
      if (y > 7) y = 0.3;
      if (x - px > 13) x -= 26;
      if (x - px < -13) x += 26;
      if (z - py > 13) z -= 26;
      if (z - py < -13) z += 26;
      p[i * 3] = x;
      p[i * 3 + 1] = y;
      p[i * 3 + 2] = z;
      col[i * 3] = 1;
      col[i * 3 + 1] = 0.69;
      col[i * 3 + 2] = 0.38;
    }
    (this.embers.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.embers.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  // ------------------------------------------------------------ lighting

  /** Image-based lighting: outdoors the live sky (re-rendered every few seconds), indoors
   * a neutral room, so shiny things reflect something and shade softly. */
  private updateEnvironment(indoor: boolean, dt: number): void {
    if (indoor) {
      if (!this.roomEnv) {
        const pmrem = new THREE.PMREMGenerator(this.gl);
        const room = new RoomEnvironment();
        this.roomEnv = pmrem.fromScene(room, 0.04).texture;
        room.dispose();
        pmrem.dispose();
      }
      this.scene.environment = this.roomEnv;
      this.scene.environmentIntensity = 0.35;
      this.envIndoor = true;
      return;
    }
    this.scene.environment = this.skyDome.environment(this.gl, dt, this.envIndoor);
    this.scene.environmentIntensity = 1;
    this.envIndoor = false;
  }


  private updatePointLights(d: District, built: Built, lit: number, n: number, fx: number, fz: number): void {
    const sim = this.sim;
    const cands: { l: Light; h: number; d2: number }[] = [];
    const push = (l: Light, h: number) => {
      const d2 = (l.x - fx) ** 2 + (l.y - fz) ** 2;
      if (d2 < 900) cands.push({ l, h, d2 });
    };
    if (lit > 0.02) for (const l of d.lights) if (!l.dynamic || l.r !== 2.2) push(l, built.lightHeight.get(l) ?? 2.4);
    if (d.id === 'grocery') {
      const sig = signalAt(sim.time);
      for (const l of d.lights) if (l.dynamic && l.r === 2.2) push({ ...l, color: sig === 'green' ? PAL.green : sig === 'yellow' ? PAL.yellow : PAL.red }, 2.4);
      if (n > 0.2)
        for (const v of sim.ambient.vehicles)
          push({ x: v.x + (v.dir * v.len) / 2 + v.dir * 1.2, y: v.y, r: 3, color: '#FFF3C4', intensity: 0.6, flicker: 0, dynamic: true, dusk: false }, 0.8);
    }
    if (d.id === 'eatery')
      for (const a of sim.appliances)
        if (a.family === 'grill' && a.slots.some((s) => s !== null))
          push({ x: a.tile.x + 0.5, y: a.tile.y + 0.5, r: 2.4, color: '#FF7A2E', intensity: 0.8, flicker: 0.4, dynamic: true, dusk: false }, 1.2);
    cands.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i] as THREE.PointLight;
      const c = cands[i];
      if (!c) {
        p.intensity = 0;
        continue;
      }
      const flick = c.l.flicker ? 1 - c.l.flicker * 0.5 * (0.5 + 0.5 * Math.sin(this.time * 23 + c.l.x * 7)) : 1;
      p.position.set(c.l.x, c.h, c.l.y);
      p.color.set(c.l.color);
      p.distance = c.l.r * 2.6;
      p.intensity = c.l.intensity * flick * (c.l.dynamic ? 1 : lit) * (2 + 3 * n);
    }
  }

  // ------------------------------------------------------------ characters

  /** Facing and gait for character `id` drawn at (x, y), eased between frames. The gait
   * advances by the distance actually covered, one cycle per two steps, so feet plant
   * instead of sliding; `k` > 1 hurries (longer, quicker strides in the rain). */
  private pose(id: string, dir: number, x: number, y: number, moving: boolean, dt: number, vx = 0, vy = 0, k = 1): { yaw: number; gait: number; walk: number } {
    let a = this.anims.get(id);
    if (!a) {
      a = { yaw: DIR_YAW[dir] ?? 0, gait: Math.random(), walk: 0, speed: 0, lx: x, ly: y, seen: true };
      this.anims.set(id, a);
    }
    a.seen = true;
    const target = moving && Math.hypot(vx, vy) > 1e-4 ? Math.atan2(vx, vy) : (DIR_YAW[dir] ?? 0);
    a.yaw = lerpAngle(a.yaw, target, Math.min(1, dt * 12 || 1));
    // Distance covered since last frame (a jump, like sitting down, doesn't count).
    let d = Math.hypot(x - a.lx, y - a.ly);
    if (d > 0.6) d = 0;
    a.lx = x;
    a.ly = y;
    // The sim runs at most MAX_STEPS ticks per frame, so on a slow frame time covered is
    // capped too; measure speed against that.
    const simDt = Math.min(dt, MAX_STEPS * STEP);
    if (simDt > 0) a.speed += (d / simDt - a.speed) * Math.min(1, simDt * 6);
    // Walking only while actually getting somewhere (someone blocked stands instead of
    // freezing mid-stride).
    const walking = moving && a.speed > 0.08;
    const want = walking ? Math.min(1.4, strideFor(a.speed) * k) : 0;
    a.walk += (want - a.walk) * Math.min(1, dt * 7 || 1);
    if (a.walk < 0.01 && !walking) a.walk = 0;
    // Step length grows with the stride weight (0.6 m at a normal walk).
    a.gait = (a.gait + d / (2 * 0.6 * Math.max(0.5, a.walk))) % 1;
    return { yaw: a.yaw, gait: a.gait, walk: a.walk };
  }

  /** Sinulog parade down the main aisle on festival nights: dancers, drummers and flag
   * bearers in two columns, placed from the in-game clock (render-only, no collisions). */
  private syncParade(d: District, t: number): void {
    const hour = this.sim.clock.hour;
    if (hour < PARADE_FROM || hour > PARADE_TO) return;
    const loop = d.h + 12;
    const head = ((hour - PARADE_FROM) * 40 * PARADE_SPEED) % loop;
    for (let i = 0; i < PARADE_N; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const y = d.h + 6 - ((head + row * 1.6) % loop);
      if (y < -4 || y > d.h + 4) continue;
      const x = (PARADE_LANES[col] as number) + Math.sin(t * 1.3 + i) * 0.12;
      const role = row === 0 ? 'flag' : row % 3 === 1 ? 'drum' : 'dance';
      const base = charLook(i * 13 + 3);
      const look: Look = { ...base, shirt: PARADE_SHIRTS[i % PARADE_SHIRTS.length] as string, hat: 'bandana', hatColor: '#FFD23D' };
      // The columns march: the gait follows the distance the parade has moved.
      const c: CharDraw = { x, y, yaw: Math.PI, gait: (((head + row * 1.6) / 1.1) % 1) + i * 0.5, walk: 0.9, bob: 0, seated: false, look, act: (role === 'flag' ? 'umbrella' : role) as Act, t, phase: i * 0.37, blink: blinking(t, 9000 + i) };
      this.chars.add(c);
      if (role === 'flag') {
        const hand = this.chars.hand(c, -1, this.tv);
        this.tm.makeRotationY(Math.PI + Math.sin(t * 2 + i) * 0.15).setPosition(hand.x, hand.y, hand.z);
        this.foods.add('flag_sinulog', this.tm);
      } else if (role === 'drum') {
        this.tm.makeRotationY(Math.PI).setPosition(x, 0.95, y - 0.32);
        this.foods.add('drum', this.tm);
      }
    }
  }

  private syncPlayer(px: number, py: number, dt: number): void {
    const sim = this.sim;
    const p = sim.player;
    const apron = sim.apron in APRON_COLORS ? sim.apron : 'white';
    const hatColor = PLAYER_HATS[sim.hat];
    const look: Look = {
      skin: '#C68E62',
      shirt: '#FFFFFF',
      pants: '#2B3A55',
      hair: '#1B1B1B',
      style: 0,
      hat: hatColor ? (sim.hat as Look['hat']) : 'none',
      hatColor: hatColor ?? '#FFFFFF',
      bagColor: '#E8E2D0',
    };
    const a = this.pose('player', p.dir, px, py, p.moving, dt, p.pos.x - p.prev.x, p.pos.y - p.prev.y);
    const carrying = p.carrying.length > 0 && this.kit.ready;
    const c: CharDraw = { id: 'player', x: px, y: py, yaw: a.yaw, gait: a.gait, walk: a.walk, bob: 0, seated: false, look, apron: APRON_COLORS[apron], act: carrying ? 'carry' : 'idle', t: this.time, blink: blinking(this.time, 1) };
    this.chars.add(c);
    this.playerDraw = c;
  }

  private custPos(c: Customer, alpha: number): Vec2 {
    if (c.state === 'seated_waiting' || c.state === 'eating') {
      const seat = this.sim.seatById(c.seatId);
      if (seat) return { x: seat.tile.x + 0.5, y: seat.tile.y + 0.5 };
    }
    return { x: c.prev.x + (c.pos.x - c.prev.x) * alpha, y: c.prev.y + (c.pos.y - c.prev.y) * alpha };
  }

  private syncEatery(alpha: number, dt: number): void {
    const sim = this.sim;
    const e = sim.districts.eatery.eatery;
    if (!e) return;
    // Customers.
    for (const c of sim.customers) {
      const { x, y } = this.custPos(c, alpha);
      const seated = c.state === 'seated_waiting' || c.state === 'eating';
      const moving = !seated && c.state !== 'ordering' && (c.state !== 'queueing' || Math.hypot(c.pos.x - c.prev.x, c.pos.y - c.prev.y) > 0.001);
      const seat = seated ? sim.seatById(c.seatId) : undefined;
      // Seated customers face their table.
      const a = this.pose(`c${c.id}`, seat ? seat.face : c.dir, x, y, moving, dt, c.pos.x - c.prev.x, c.pos.y - c.prev.y);
      const eating = c.state === 'eating';
      this.chars.add({ id: `c${c.id}`, x, y, yaw: a.yaw, gait: a.gait, walk: a.walk, bob: 0, seated, look: charLook(c.variant), act: eating ? 'eat' : 'idle', t: this.time, phase: (hashInt(c.id) % 100) / 50, blink: blinking(this.time, 9000 + c.id) });
      if (c.rarity === 'legendary') this.sprites.use(this.haloMat, x, 1.0, y, 2.2);
      if (eating) {
        const dx = seat ? ([0, -1, 0, 1][seat.face] ?? 0) : 0;
        const dy = seat ? ([1, 0, -1, 0][seat.face] ?? 0) : 0;
        // Every dish they ordered sits in front of them, side by side.
        c.orderDishIds.forEach((dishId, k, all) => {
          const side = (k - (all.length - 1) / 2) * 0.32;
          const tx = x + dx * 0.72 + dy * side;
          const ty = y + dy * 0.72 - dx * side;
          this.tm.makeRotationY(a.yaw).setPosition(tx, TABLE_TOP, ty);
          if (!this.foods.add(dishModelKey(dishId), this.tm)) this.sprites.use(labelMaterial(DISH_BY_ID[dishId]?.emoji ?? '🍽️'), tx, 0.95, ty, 0.45);
        });
      }
    }
    // Plates on the counter.
    sim.counter.slots.forEach((tid, i) => {
      const tile = e.counterSlots[i];
      if (!tile) return;
      const x = tile.x + 0.5;
      const y = tile.y + 0.5;
      if (tid === null) {
        this.sprites.use(labelMaterial(String(i + 1), { color: '#C8553D', bg: 'rgba(255,248,231,0.9)', emoji: false }), x, COUNTER_TOP + 0.06, y, 0.32);
        return;
      }
      const t = sim.ticketById(tid);
      this.tm.makeRotationY(0).setPosition(x, COUNTER_TOP, y).multiply(this.tm2.makeScale(1.5, 1.5, 1.5));
      if (t && this.foods.add(dishModelKey(t.dishId), this.tm)) return;
      const bob = Math.sin(this.time * 4 + i) * 0.04;
      this.sprites.use(labelMaterial('🍽️'), x, COUNTER_TOP + 0.15, y, 0.7);
      this.sprites.use(labelMaterial(t ? (DISH_BY_ID[t.dishId]?.emoji ?? '?') : '?'), x, COUNTER_TOP + 0.55 + bob, y, 0.8);
    });
    this.syncCooking();
    // Leftover plates.
    for (const s of sim.seats)
      if (s.plate) {
        const dx = [0, -1, 0, 1][s.face] ?? 0;
        const dy = [1, 0, -1, 0][s.face] ?? 0;
        this.tm.makeRotationY(s.face * 0.7).setPosition(s.tile.x + 0.5 + dx * 0.72, TABLE_TOP, s.tile.y + 0.5 + dy * 0.72);
        if (!this.foods.add('dish_empty', this.tm)) this.sprites.use(labelMaterial('🍽️'), s.tile.x + 0.5 + dx * 0.8, 0.9, s.tile.y + 0.5 + dy * 0.8, 0.4);
      }
    // The cat curls up by the first table, or by the wash basin.
    const table = sim.furniture.find((f) => FURNITURE_BY_ID[f.defId]?.kind === 'table');
    const cx = table ? table.tile.x + 1 : 9.5;
    const cy = table ? table.tile.y + 2.3 : 23.2;
    const ck = table ? table.id : -2;
    if (!this.cat || this.catKey !== ck) {
      if (this.cat) this.dyn.remove(this.cat);
      this.cat = this.kit.makeOr('prop_cat', 0.4, 0.35, 0.6, '#E39B45');
      this.catKey = ck;
      this.dyn.add(this.cat);
    }
    this.cat.visible = true;
    this.cat.position.set(cx, 0, cy);
    this.cat.rotation.y = 0.6;
    this.cat.scale.y = 1 + Math.sin(this.time * 2) * 0.03;
    // Placement ghost and remove highlight.
    const g = this.ghost;
    if (g) {
      const def = FURNITURE_BY_ID[g.defId];
      if (def) {
        const fp = footprint(def, g.rot);
        this.ghostPad.visible = true;
        this.ghostPad.scale.set(fp.w, fp.h, 1);
        this.ghostPad.position.set(g.tile.x + fp.w / 2, 0.03, g.tile.y + fp.h / 2);
        (this.ghostPad.material as THREE.MeshBasicMaterial).map = outlineTexture(g.valid ? '#34C759' : '#FF3B30', g.valid ? 'rgba(52,199,89,0.4)' : 'rgba(255,59,48,0.4)');
        (this.ghostPad.material as THREE.MeshBasicMaterial).needsUpdate = true;
        const key = `${g.defId}:${g.rot}`;
        if (def.kind !== 'floor') {
          if (!this.ghostObj || this.ghostObj.key !== key) {
            if (this.ghostObj) this.dyn.remove(this.ghostObj.obj);
            const obj = furnitureObject(this.kit, g.defId, 0, 0, g.rot);
            if (obj) {
              this.kit.ghostOf(obj);
              this.ghostObj = { obj, key };
              this.dyn.add(obj);
            }
          }
          if (this.ghostObj) {
            this.ghostObj.obj.visible = true;
            this.ghostObj.obj.position.set(g.tile.x + fp.w / 2, 0, g.tile.y + fp.h / 2);
          }
        } else if (this.ghostObj) this.ghostObj.obj.visible = false;
      }
    } else {
      this.ghostPad.visible = false;
      if (this.ghostObj) this.ghostObj.obj.visible = false;
    }
    const hov = this.removeHover !== null ? sim.furniture.find((f) => f.id === this.removeHover) : undefined;
    const hdef = hov ? FURNITURE_BY_ID[hov.defId] : undefined;
    if (hov && hdef) {
      const fp = footprint(hdef, hov.rot);
      this.hoverPad.visible = true;
      this.hoverPad.scale.set(fp.w, fp.h, 1);
      this.hoverPad.position.set(hov.tile.x + fp.w / 2, 0.035, hov.tile.y + fp.h / 2);
    } else this.hoverPad.visible = false;
  }

  /** Plates you carry float above your head; a ring marks the seat they go to. */
  private syncCarry(px: number, py: number): void {
    const sim = this.sim;
    const n = sim.player.carrying.length;
    const pd = this.playerDraw;
    if (!pd) return;
    sim.player.carrying.forEach((id, i) => {
      const t = sim.ticketById(id);
      if (!t) return;
      // In 3D the plates ride on your hands: one held in both, or one per hand.
      if (this.kit.ready) {
        const hand = n === 2 ? this.chars.hand(pd, i === 0 ? -1 : 1, this.tv) : this.chars.hand(pd, -1, this.tv).add(this.chars.hand(pd, 1, this.tv2)).multiplyScalar(0.5);
        this.tm.makeRotationY(pd.yaw).setPosition(hand.x, hand.y + 0.03, hand.z).multiply(this.tm2.makeScale(1.25, 1.25, 1.25));
        if (this.foods.add(dishModelKey(t.dishId), this.tm)) return;
      }
      const ox = n === 2 ? (i === 0 ? -0.28 : 0.28) : 0;
      this.sprites.use(labelMaterial('🍽️'), px + ox, 2.15, py, 0.45);
      this.sprites.use(labelMaterial(DISH_BY_ID[t.dishId]?.emoji ?? '?'), px + ox, 2.35, py, 0.5);
    });
    const first = sim.player.carrying[0];
    const t = first !== undefined ? sim.ticketById(first) : undefined;
    const seat = t && sim.player.district === 'eatery' ? sim.seatById(t.seatId) : undefined;
    if (seat && Math.hypot(seat.tile.x + 0.5 - px, seat.tile.y + 0.5 - py) > 1.2) {
      this.seatRing.visible = true;
      this.seatRing.position.set(seat.tile.x + 0.5, 0.04, seat.tile.y + 0.5);
      (this.seatRing.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.45 * Math.sin(this.time * 5);
    } else this.seatRing.visible = false;
  }

  /** Raw food on every busy appliance, darkening as it cooks; smoke and steam over it. */
  private syncCooking(): void {
    const sim = this.sim;
    const dt = Math.min(0.05, this.lastDt);
    for (const a of sim.appliances) {
      let best = -1;
      let done = false;
      for (const id of a.slots) {
        const t = id === null ? undefined : sim.ticketById(id);
        if (!t || (t.state !== 'cooking' && t.state !== 'held_at_appliance')) continue;
        best = Math.max(best, t.cookProgress);
        if (t.state === 'held_at_appliance') done = true;
      }
      if (best < 0) continue;
      const x = a.tile.x + 0.5;
      const z = a.tile.y + 0.5;
      const top = COOK_TOP[a.family];
      if (top !== null) {
        const top2 = a.family === 'grill' && a.tier === 'basic' ? 1.05 : top;
        this.tm.makeTranslation(x, top2, z).multiply(this.tm2.makeScale(1, 0.9 + 0.1 * best, 1));
        this.foods.add(`food_raw_${a.family}`, this.tm, cookTint(best, done, this.time, this.tc));
      }
      const r = Math.random;
      if (a.family === 'grill') {
        if (r() < dt * 7)
          this.smoke.emit({ x: x + (r() - 0.5) * 0.5, y: (top ?? 0.8) + 0.12, z: z + (r() - 0.5) * 0.5, vy: 0.6, size0: 0.3, size1: 1.6, life: 3, color: '#B4AEA6', alpha: 0.42, windK: 0.7, drag: 0.25, gravity: -0.05 });
      } else if (a.family === 'kawali') {
        if (r() < dt * 5) this.steam.emit({ x: x + (r() - 0.5) * 0.35, y: 0.9, z: z + (r() - 0.5) * 0.35, vy: 0.75, size0: 0.2, size1: 0.9, life: 1.4, color: '#FFFFFF', alpha: 0.3, windK: 0.5, drag: 0.4 });
      } else if (a.family === 'kaldero' || a.family === 'steamer') {
        if (r() < dt * 4) this.steam.emit({ x: x + (r() - 0.5) * 0.3, y: a.family === 'steamer' ? 1.0 : 0.95, z: z + (r() - 0.5) * 0.3, vy: 0.45, size0: 0.18, size1: 0.85, life: 2.2, color: '#FFFFFF', alpha: 0.22, windK: 0.5, drag: 0.3 });
      }
    }
  }

  /** A brown puff of dust (placing furniture). */
  private dustPuff(x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.smoke.emit({ x: x + Math.cos(a) * 0.2, y: 0.12, z: y + Math.sin(a) * 0.2, vx: Math.cos(a) * 0.9, vy: 0.35, vz: Math.sin(a) * 0.9, size0: 0.25, size1: 0.9, life: 0.9, color: '#C9B28E', alpha: 0.45, drag: 2.2 });
    }
  }

  /** Is the player or any passer-by within r (m) of (x, y)? */
  private someoneNear(x: number, y: number, r: number, px: number, py: number): boolean {
    if (Math.abs(px - x) + Math.abs(py - y) < r) return true;
    for (const p of this.sim.ambient.peds) if (Math.abs(p.pos.x - x) + Math.abs(p.pos.y - y) < r) return true;
    return false;
  }

  // ------------------------------------------------------------ overlay (2D on top)

  private project(x: number, h: number, y: number): { x: number; y: number } | null {
    // Behind (or right at) the camera: nothing to draw.
    this.camera.getWorldDirection(this.fwd);
    if ((x - this.camera.position.x) * this.fwd.x + (h - this.camera.position.y) * this.fwd.y + (y - this.camera.position.z) * this.fwd.z < 0.3) return null;
    this.v.set(x, h, y).project(this.camera);
    if (this.v.z > 1 || this.v.z < -1) return null;
    return { x: ((this.v.x + 1) / 2) * this.w, y: ((1 - this.v.y) / 2) * this.h };
  }

  private drawOverlay(d: District, px: number, py: number, alpha: number): void {
    const ctx = this.octx;
    const sim = this.sim;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Particles: positions are in world px on the ground; draw them lifted to grill height.
    const cp = this.camera.position;
    this.particles.drawWith(ctx, (wx, wy) => {
      const s = this.project(wx / TILE, 1.0, wy / TILE);
      if (!s) return null;
      const dist = Math.hypot(wx / TILE - cp.x, 1 - cp.y, wy / TILE - cp.z);
      return { x: s.x, y: s.y, k: Math.min(3, Math.max(0.4, 9 / dist)) };
    });

    // Name tags: grey pills over the people near you, shrinking and fading with distance
    // (not over the fly-in).
    if (!this.customizeOpen && !this.cam3.introFrame)
      for (const t of this.tags) {
        const dist = Math.hypot(t.x - cp.x, 2 - cp.y, t.y - cp.z);
        if (dist > TAG_RANGE) continue;
        const s = this.project(t.x, 2.15, t.y);
        if (!s) continue;
        ctx.globalAlpha = Math.min(1, (TAG_RANGE - dist) / 3);
        this.pill(t.name, s.x, s.y, '#FFFFFF', 'rgba(70,72,82,0.72)', Math.round(Math.min(12, Math.max(8, 15 - dist * 0.5))));
      }
    ctx.globalAlpha = 1;

    if (d.id === 'eatery') {
      const e = d.eatery;
      // Locked area labels.
      if (e) {
        const areas = sim.areas();
        for (const k of ['B', 'C'] as const) {
          if (areas[k]) continue;
          const a = e.areas[k];
          const s = this.project(19, 0.1, (a.y0 + a.y1 + 1) / 2);
          if (s) this.outlinedText(`🔒 Area ${k}`, s.x, s.y, 16, '#F2B134');
        }
      }
      // Cooking bars over appliances.
      for (const a of sim.appliances) {
        const cooking = a.slots
          .map((id) => (id === null ? undefined : sim.ticketById(id)))
          .filter((t): t is NonNullable<typeof t> => !!t && (t.state === 'cooking' || t.state === 'held_at_appliance'));
        if (!cooking.length) continue;
        const best = cooking.reduce((m, t) => Math.max(m, t.cookProgress), 0);
        const s = this.project(a.tile.x + 0.5, 1.7, a.tile.y + 0.5);
        if (!s) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        this.rr(s.x - 26, s.y - 10, 52, 18, 6);
        ctx.fill();
        ctx.fillStyle = '#34C759';
        this.rr(s.x - 23, s.y + 2, 46 * best, 4, 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold 9px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cooking.some((t) => t.state === 'held_at_appliance') ? 'Counter full!' : 'Cooking', s.x, s.y - 3);
      }
      // Customers: names, patience rings, order bubbles, alerts.
      for (const c of sim.customers) {
        const { x, y } = this.custPos(c, alpha);
        const seated = c.state === 'seated_waiting' || c.state === 'eating';
        const s = this.project(x, seated ? 1.8 : 2.2, y);
        if (!s) continue;
        const rar = RARITY[c.rarity];
        const near = Math.hypot(sim.player.pos.x - x, sim.player.pos.y - y) < 7;
        if (c.state !== 'leaving' || near) {
          this.outlinedText(c.name, s.x, s.y - 14, 10, '#FFFFFF');
          this.outlinedText(rar.label, s.x, s.y - 3, 9, rar.color);
        }
        if (c.state === 'walking_to_seat' || c.state === 'seated_waiting') {
          const f = patienceFrac(c);
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = 'rgba(0,0,0,0.5)';
          ctx.beginPath();
          ctx.arc(s.x + 20, s.y + 14, 7, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = f > 0.5 ? '#34C759' : f > 0.25 ? '#FFCC00' : '#FF3B30';
          ctx.beginPath();
          ctx.arc(s.x + 20, s.y + 14, 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f);
          ctx.stroke();
        }
        if (c.state === 'seated_waiting') {
          const remaining = c.ticketIds.filter((id) => !c.servedTicketIds.includes(id)).map((id) => DISH_BY_ID[sim.ticketById(id)?.dishId ?? '']?.emoji ?? '');
          this.pill(`${remaining.join('')} #${sim.seatNumber(c.seatId ?? -1)}`, s.x, s.y - 32, '#2B2B2B', 'rgba(255,248,231,0.95)', 11);
          if (c.alert) this.outlinedText('!', s.x - 20, s.y + 8 + Math.sin(this.time * 8) * 2, 20, '#FFD23D');
        }
        if (c.bubble) this.pill(c.bubble.text, s.x, s.y - (c.state === 'seated_waiting' ? 54 : 32), '#2B2B2B', '#FFFFFF', 11);
        if (c.state === 'eating' && c.isSneaky && c.confrontProgress > 0) {
          ctx.fillStyle = '#FF3B30';
          this.rr(s.x - 18, s.y - 44, 36 * Math.min(1, c.confrontProgress), 5, 2);
          ctx.fill();
        }
      }
      if (this.ghost && !this.ghost.valid && this.ghost.reason) {
        const s = this.project(this.ghost.tile.x + 0.5, 1.2, this.ghost.tile.y + 0.5);
        if (s) this.pill(this.ghost.reason, s.x, s.y, '#FFFFFF', 'rgba(200,40,30,0.9)', 10);
      }
    }
    // Seat tags for plates you carry.
    sim.player.carrying.forEach((id, i) => {
      const t = sim.ticketById(id);
      if (!t) return;
      const n = sim.player.carrying.length;
      const s = this.project(px + (n === 2 ? (i === 0 ? -0.3 : 0.3) : 0), 2.7, py);
      const c = sim.customerById(t.customerId);
      if (s) this.pill(`#${sim.seatNumber(t.seatId)} ${c?.name ?? ''}`, s.x, s.y, '#2B2B2B', '#F2B134', 9);
    });
    for (const p of this.popups) {
      const s = this.project(p.x, 2.0, p.y);
      if (!s) continue;
      ctx.globalAlpha = Math.min(1, p.life);
      this.outlinedText(p.text, s.x, s.y, 16, p.color);
    }
    ctx.globalAlpha = 1;
    if (!this.hidePrompt && sim.interactable && !this.customizeOpen) {
      const it = sim.interactable;
      const s = this.project(it.x, 2.0, it.y);
      if (s) this.pill(it.label, s.x, s.y, '#FFF8E7', 'rgba(20,24,50,0.88)', 11);
    }
    if (this.fade > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(14,20,48,${this.fade})`;
      ctx.fillRect(0, 0, this.overlay.width, this.overlay.height);
    }
  }

  private rr(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.octx;
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(0, w), h, Math.min(r, h / 2));
  }

  private outlinedText(text: string, x: number, y: number, size: number, color: string): void {
    const ctx = this.octx;
    ctx.font = `800 ${size}px ${FONT}, ${EMOJI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  private pill(text: string, x: number, y: number, fg: string, bg: string, size = 10): void {
    const ctx = this.octx;
    ctx.font = `700 ${size}px ${FONT}, ${EMOJI}`;
    const w = ctx.measureText(text).width + 14;
    ctx.fillStyle = bg;
    this.rr(x - w / 2, y - size / 2 - 5, w, size + 10, (size + 10) / 2);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 0.5);
  }
}
