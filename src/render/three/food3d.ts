// Food you can see: the Blender dish models in hands, on the pass counter and on the
// tables, plus raw food cooking on each appliance (tinted darker as it cooks). One
// InstancedMesh per model, refilled every frame.
import * as THREE from 'three';
import type { ApplianceFamily } from '../../types';
import type { Kit } from './kit';
import { hasSway } from './wind';

export function dishModelKey(dishId: string): string {
  return `dish_${dishId}`;
}

/** Cooking-surface height (m) of each appliance family, where raw food sits. */
export const COOK_TOP: Record<ApplianceFamily, number | null> = {
  grill: 0.84,
  kawali: 0.76,
  kaldero: 0.86,
  steamer: null, // under the lid: steam only
  chiller: null,
};

/** Raw -> cooked tint for a cooking progress 0..1 (and a pulse once done). */
export function cookTint(progress: number, done: boolean, t: number, out: THREE.Color): THREE.Color {
  const p = Math.max(0, Math.min(1, progress));
  out.setRGB(1 - 0.42 * p, 1 - 0.55 * p, 1 - 0.62 * p);
  if (done) out.multiplyScalar(1.15 + 0.25 * Math.sin(t * 6));
  return out;
}

interface Slot {
  mesh: THREE.InstancedMesh;
  used: number;
}

export class FoodBatch {
  readonly group = new THREE.Group();
  private slots = new Map<string, Slot>();
  private kitVersion = -1;
  private white = new THREE.Color('#FFFFFF');

  constructor(private kit: Kit) {}

  begin(): void {
    if (this.kitVersion !== this.kit.version) {
      for (const s of this.slots.values()) {
        this.group.remove(s.mesh);
        s.mesh.dispose();
      }
      this.slots.clear();
      this.kitVersion = this.kit.version;
    }
    for (const s of this.slots.values()) s.used = 0;
  }

  /** Can this model be drawn (is it in the kit)? */
  has(key: string): boolean {
    return !!this.kit.geometry(key);
  }

  /** Queue one instance; false when the kit lacks the model (draw a fallback). */
  add(key: string, m: THREE.Matrix4, tint?: THREE.Color): boolean {
    let s = this.slots.get(key);
    if (!s || s.used >= s.mesh.instanceMatrix.count) {
      const geo = this.kit.geometry(key);
      if (!geo) return false;
      const cap = s ? s.mesh.instanceMatrix.count * 2 : 16;
      const mesh = new THREE.InstancedMesh(geo, hasSway(geo) ? this.kit.solidSway : this.kit.solid, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (s) {
        // Grow: copy what was queued so far.
        for (let i = 0; i < s.used; i++) {
          const tmp = new THREE.Matrix4();
          s.mesh.getMatrixAt(i, tmp);
          mesh.setMatrixAt(i, tmp);
          const c = new THREE.Color();
          s.mesh.getColorAt(i, c);
          mesh.setColorAt(i, c);
        }
        this.group.remove(s.mesh);
        s.mesh.dispose();
        s = { mesh, used: s.used };
      } else s = { mesh, used: 0 };
      this.slots.set(key, s);
      this.group.add(mesh);
    }
    s.mesh.setMatrixAt(s.used, m);
    s.mesh.setColorAt(s.used, tint ?? this.white);
    s.used++;
    return true;
  }

  end(): void {
    for (const s of this.slots.values()) {
      s.mesh.count = s.used;
      s.mesh.instanceMatrix.needsUpdate = true;
      if (s.mesh.instanceColor) s.mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const s of this.slots.values()) s.mesh.dispose();
  }
}
