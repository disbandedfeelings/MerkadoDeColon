// Photo mode (P in the 3D view): the sim pauses, the HUD hides, and a free camera flies
// with WASD (Space / Shift for up and down) and looks with a drag. Depth of field
// focuses on whatever sits in the middle of the frame. Enter saves a PNG.
import * as THREE from 'three';

/** Where the free camera may go: a little outside the district, below the clouds. */
const LIMIT = { pad: 8, minY: 0.4, maxY: 40 };
const SPEED = 6;

export class PhotoCamera {
  readonly pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  mapW = 0;
  mapH = 0;

  /** Start from where the game camera is now, looking the same way. */
  enter(cam: THREE.Camera): void {
    this.pos.copy(cam.position);
    const d = new THREE.Vector3();
    cam.getWorldDirection(d);
    this.yaw = Math.atan2(d.x, -d.z);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
  }

  look(dx: number, dy: number, speed = 1, invertY = false): void {
    this.yaw += dx * 0.005 * speed;
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - dy * 0.004 * speed * (invertY ? -1 : 1)));
  }

  /** mx right, my back (input convention), up = +1 / -1; dt in seconds. */
  move(mx: number, my: number, up: number, dt: number, fast = false): void {
    const s = SPEED * (fast ? 2.5 : 1) * dt;
    const fx = Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    this.pos.x += (fx * -my + -fz * mx) * s;
    this.pos.z += (fz * -my + fx * mx) * s;
    this.pos.y += up * s;
    clampPhoto(this.pos, this.mapW, this.mapH);
  }

  apply(cam: THREE.PerspectiveCamera): void {
    cam.position.copy(this.pos);
    const cp = Math.cos(this.pitch);
    cam.lookAt(this.pos.x + Math.sin(this.yaw) * cp, this.pos.y + Math.sin(this.pitch), this.pos.z - Math.cos(this.yaw) * cp);
  }
}

export function clampPhoto(p: THREE.Vector3, w: number, h: number): THREE.Vector3 {
  p.x = Math.max(-LIMIT.pad, Math.min(w + LIMIT.pad, p.x));
  p.z = Math.max(-LIMIT.pad, Math.min(h + LIMIT.pad, p.z));
  p.y = Math.max(LIMIT.minY, Math.min(LIMIT.maxY, p.y));
  return p;
}

/** Distance (m) along a ray to the first occluder (ground, or a tile's height map). */
export function focusDistance(origin: THREE.Vector3, dir: THREE.Vector3, heightAt: (x: number, z: number) => number, max = 60): number {
  for (let t = 0.5; t <= max; t += 0.25) {
    const x = origin.x + dir.x * t;
    const y = origin.y + dir.y * t;
    const z = origin.z + dir.z * t;
    if (y <= 0 || heightAt(x, z) > y) return t;
  }
  return max;
}

/** merkado-day3-2115.png */
export function photoFileName(day: number, hour: number): string {
  const h = Math.floor(hour) % 24;
  const m = Math.floor((hour - Math.floor(hour)) * 60);
  return `merkado-day${day}-${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}.png`;
}

/** Save the canvas as a PNG download. Call right after rendering, in the same task. */
export function savePng(canvas: HTMLCanvasElement, name: string): void {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, 'image/png');
}
