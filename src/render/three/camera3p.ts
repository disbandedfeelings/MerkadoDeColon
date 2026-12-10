// Third-person street camera: orbits behind the player at head height, pulls in when a
// building or wall stands between it and the player, and eases to a high overhead view
// for stall customizing (so clicking tiles stays easy) or when toggled with V.
import * as THREE from 'three';
import { INTRO_LENGTH, type IntroFrame, type IntroPlan, planIntro, sampleIntro } from './intro';

/** WASD/joystick input (x right, y down = backwards) -> map movement for a camera
 * looking along `yaw` (0 = north / -y, PI/2 = east / +x). Length is preserved. */
export function cameraRelative(mx: number, my: number, yaw: number): { x: number; y: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: c * mx - s * my, y: s * mx + c * my };
}

/** Camera yaw that looks the way a character facing `dir` (0 S, 1 W, 2 N, 3 E) does. */
export function yawForDir(dir: number): number {
  return [Math.PI, -Math.PI / 2, 0, Math.PI / 2][dir] ?? 0;
}

export const STREET = { pitch: (14 * Math.PI) / 180, dist: 6.5, minDist: 3, maxDist: 16, minPitch: (4 * Math.PI) / 180, maxPitch: (70 * Math.PI) / 180 };
const OVERHEAD = { pitch: (55 * Math.PI) / 180, dist: 17 };
const EYE = 1.55;
/** Follow lag (s): the camera trails the player a little instead of being nailed on. */
export const FOLLOW_TAU = 0.15;
/** Day-start fly-through length (s). */
export const INTRO_SECONDS = INTRO_LENGTH;

/** Fraction of the way a lagging follower closes on its target in dt (frame-rate independent). */
export function followK(dt: number, tau = FOLLOW_TAU): number {
  return dt > 0 ? 1 - Math.exp(-dt / tau) : 1;
}

/** Ease 0..1 for the fly-through (smootherstep). */
export function introEase(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

export class ThirdPersonCamera {
  yaw = 0;
  pitch = STREET.pitch;
  dist = STREET.dist;
  /** 0 = street, 1 = overhead; eased. */
  blend = 0;
  overhead = false;
  /** Occluder height (m) per map tile, for collision. */
  heights: Float32Array | null = null;
  mapW = 0;
  mapH = 0;
  /** Settings: drag sensitivity and inverted vertical look. */
  lookSpeed = 1;
  invertY = false;
  /** Head bob (m) added to the eye this frame (0 when off). */
  bob = 0;
  /** Seconds left of the day-start fly-through (0 = none). */
  intro = 0;
  /** Normal field of view (degrees), which the fly-through settles into. */
  fov = 58;
  /** This frame of the fly-through (lens, bars, title...), or null. */
  introFrame: IntroFrame | null = null;
  private introPlan: IntroPlan | null = null;
  private followLook = new THREE.Vector3();
  private shown = STREET.dist;
  private target = new THREE.Vector3();

  orbit(dx: number, dy: number): void {
    this.yaw += dx * 0.006 * this.lookSpeed;
    this.pitch = Math.min(STREET.maxPitch, Math.max(STREET.minPitch, this.pitch + dy * 0.004 * this.lookSpeed * (this.invertY ? -1 : 1)));
  }

  zoom(steps: number): void {
    this.dist = Math.min(STREET.maxDist, Math.max(STREET.minDist, this.dist * (1 + steps * 0.12)));
  }

  snap(x: number, y: number, dir: number): void {
    this.yaw = yawForDir(dir);
    this.target.set(x, EYE, y);
    this.shown = this.dist;
  }

  private heightAt(x: number, z: number): number {
    const h = this.heights;
    if (!h) return 0;
    const tx = Math.floor(x);
    const ty = Math.floor(z);
    if (tx < 0 || ty < 0 || tx >= this.mapW || ty >= this.mapH) return 0;
    return h[ty * this.mapW + tx] ?? 0;
  }

  /** Free distance along the ray from the eye towards the camera (grid march). */
  private clearance(from: THREE.Vector3, dir: THREE.Vector3, want: number): number {
    const step = 0.2;
    for (let t = 0.6; t <= want; t += step) {
      const x = from.x + dir.x * t;
      const y = from.y + dir.y * t;
      const z = from.z + dir.z * t;
      if (this.heightAt(x, z) > y - 0.15) return Math.max(0.8, t - 0.35);
    }
    return want;
  }

  /** Place `cam` for a player at (px, py) on the map; dt in seconds. */
  update(cam: THREE.PerspectiveCamera, px: number, py: number, dt: number, shakeX = 0, shakeY = 0): void {
    const k = followK(dt);
    this.blend += ((this.overhead ? 1 : 0) - this.blend) * Math.min(1, dt * 5 || 1);
    this.target.x += (px - this.target.x) * k;
    this.target.z += (py - this.target.z) * k;
    this.target.y = EYE + this.bob;
    const b = this.blend * this.blend * (3 - 2 * this.blend);
    const pitch = this.pitch + (OVERHEAD.pitch - this.pitch) * b;
    const yaw = this.yaw * (1 - b) + this.nearestNorth(this.yaw) * b;
    const want = this.dist + (OVERHEAD.dist - this.dist) * b;
    // Direction from the eye back towards the camera.
    const fx = Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const back = new THREE.Vector3(-fx * Math.cos(pitch), Math.sin(pitch), -fz * Math.cos(pitch));
    const free = b > 0.5 ? want : this.clearance(this.target, back, want);
    // Pull in fast, ease back out slowly.
    this.shown = free < this.shown ? free : this.shown + (free - this.shown) * Math.min(1, dt * 3 || 1);
    cam.position.set(this.target.x + back.x * this.shown + shakeX, this.target.y + back.y * this.shown + shakeY, this.target.z + back.z * this.shown);
    // Look a little above the head so the player sits in the lower part of the frame.
    this.followLook.set(this.target.x + shakeX, this.target.y + 0.35 * (1 - b) - 1.2 * b, this.target.z);
    cam.lookAt(this.followLook);
    if (this.intro > 0) this.flyIn(cam, dt);
    else this.introFrame = null;
  }

  /** Day-start fly-in (intro.ts): planned from the district on its first frame, it
   * settles into wherever the follow camera is by the end. */
  private flyIn(cam: THREE.PerspectiveCamera, dt: number): void {
    if (!this.introPlan) this.introPlan = planIntro(this.target.x, this.target.z, this.mapW, this.mapH, (x, z) => this.heightAt(x, z));
    this.intro = Math.max(0, this.intro - dt);
    const t = INTRO_LENGTH - this.intro;
    const f = sampleIntro(this.introPlan, t, {
      pos: [cam.position.x, cam.position.y, cam.position.z],
      look: [this.followLook.x, this.followLook.y, this.followLook.z],
      fov: this.fov,
    });
    cam.position.set(f.pos[0], f.pos[1], f.pos[2]);
    cam.lookAt(f.look[0], f.look[1], f.look[2]);
    cam.rotateZ(f.roll);
    this.introFrame = this.intro > 0 ? f : null;
  }

  /** Seconds since the fly-in began (for timed events like the pigeons). */
  get introTime(): number {
    return this.introPlan && this.intro > 0 ? INTRO_LENGTH - this.intro : -1;
  }

  get plan(): IntroPlan | null {
    return this.introPlan;
  }

  startIntro(): void {
    this.intro = INTRO_LENGTH;
    this.introPlan = null;
  }

  skipIntro(): void {
    this.intro = 0;
    this.introFrame = null;
  }

  /** yaw rounded to the nearest whole turn (overhead always looks north). */
  private nearestNorth(yaw: number): number {
    return Math.round(yaw / (Math.PI * 2)) * Math.PI * 2;
  }

  /** The yaw used for movement (overhead: north-up). */
  moveYaw(): number {
    return this.blend > 0.5 ? this.nearestNorth(this.yaw) : this.yaw;
  }
}
