// The Blender 3D kit (public/models/kit.glb, built by `npm run models`) plus box
// stand-ins so the 3D view still works before or without it.
// Map (x, y) in tiles -> three (x, height, y). Models face +Z (map south).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PBR_ATTR, adoptPbr, makePbr } from './pbr';
import { SWAY_ATTR, hasSway, makeSway } from './wind';

/** The kit is stored quantized (tools/blender/pack-glb.mjs): small integers instead of
 * floats. Turn every attribute back into plain floats, applying the per-primitive scales the
 * packer left in userData.quant, so merging, instancing and the shaders see what they did
 * before. Exported for tests. */
export function dequantize(g: THREE.BufferGeometry): void {
  const quant = (g.userData.quant ?? {}) as Record<string, number>;
  const scaleFor: Record<string, number | undefined> = { position: quant.POSITION, uv: quant.TEXCOORD_0 };
  for (const name of Object.keys(g.attributes)) {
    const a = g.getAttribute(name) as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    const plain = a.array instanceof Float32Array && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute;
    const s = scaleFor[name] ?? 1;
    if (plain && s === 1) continue;
    const n = a.itemSize;
    const out = new Float32Array(a.count * n);
    for (let i = 0; i < a.count; i++) {
      // getX..getW undo the normalisation of normalized integer attributes.
      out[i * n] = a.getX(i) * s;
      if (n > 1) out[i * n + 1] = a.getY(i) * s;
      if (n > 2) out[i * n + 2] = a.getZ(i) * s;
      if (n > 3) out[i * n + 3] = a.getW(i) * s;
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, n));
  }
  delete g.userData.quant;
  g.computeBoundingBox();
  g.computeBoundingSphere();
}

/** Vertex attributes kept when kit meshes are merged or instanced. */
const KEEP = new Set(['position', 'normal', 'color', 'uv', PBR_ATTR]);

export class Kit {
  ready = false;
  /** Bumps when the models arrive, so cached scenes rebuild with them. */
  version = 0;
  private protos = new Map<string, THREE.Object3D>();
  private sizes = new Map<string, THREE.Box3>();
  /** Physically based: roughness and metalness per face come from the kit (see pbr.ts). */
  readonly solid = makePbr(new THREE.MeshStandardMaterial({ vertexColors: true }));
  readonly glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  /** Same as solid / glow, for meshes with wind weights (parasol tags, parols, laundry). */
  readonly solidSway = makePbr(makeSway(new THREE.MeshStandardMaterial({ vertexColors: true })));
  readonly glowSway = makeSway(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  private ghostSolid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, transparent: true, opacity: 0.55, depthWrite: false });
  private boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private sphereGeo = new THREE.SphereGeometry(0.5, 12, 8);
  private mats = new Map<string, THREE.MeshStandardMaterial>();
  private geos = new Map<string, THREE.BufferGeometry | null>();

  async load(base: string): Promise<boolean> {
    try {
      const gltf = await new GLTFLoader().loadAsync(`${base}models/kit.glb`);
      for (const node of [...gltf.scene.children]) {
        node.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const glow = m.name.endsWith('|glow');
          dequantize(m.geometry);
          adoptPbr(m.geometry);
          const sway = hasSway(m.geometry);
          if (!sway && m.geometry.getAttribute(SWAY_ATTR)) m.geometry.deleteAttribute(SWAY_ATTR);
          m.material = glow ? (sway ? this.glowSway : this.glow) : sway ? this.solidSway : this.solid;
          m.castShadow = !glow;
          m.receiveShadow = !glow;
        });
        node.position.set(0, 0, 0);
        this.protos.set(node.name, node);
      }
      this.geos.clear();
      this.sizes.clear();
      this.ready = true;
      this.version++;
      return true;
    } catch (e) {
      console.warn('3D kit not found (run `npm run models`); using stand-in shapes.', e);
      return false;
    }
  }

  has(key: string): boolean {
    return this.protos.has(key);
  }

  make(key: string): THREE.Object3D | null {
    const p = this.protos.get(key);
    return p ? p.clone(true) : null;
  }

  /** Local bounding box of a model (cached), or null when the kit lacks it. */
  bounds(key: string): THREE.Box3 | null {
    const hit = this.sizes.get(key);
    if (hit) return hit;
    const p = this.protos.get(key);
    if (!p) return null;
    p.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(p);
    this.sizes.set(key, b);
    return b;
  }

  /** A character part: its (unlit-free) geometry in pivot space and the pivot. */
  part(key: string): { geo: THREE.BufferGeometry; pivot: THREE.Vector3 } | null {
    const p = this.protos.get(key);
    if (!p) return null;
    let mesh: THREE.Mesh | undefined;
    p.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!mesh && m.isMesh && !m.name.endsWith('|glow')) mesh = m;
    });
    return mesh ? { geo: mesh.geometry, pivot: mesh.position.clone() } : null;
  }

  /** All solid (or glow) meshes of a model merged into one geometry in model space,
   * for instancing. Cached; null when the kit lacks the model. */
  geometry(key: string, glow = false): THREE.BufferGeometry | null {
    const ck = `${key}|${glow}`;
    if (this.geos.has(ck)) return this.geos.get(ck) ?? null;
    const p = this.protos.get(key);
    let out: THREE.BufferGeometry | null = null;
    if (p) {
      p.updateMatrixWorld(true);
      const parts: THREE.BufferGeometry[] = [];
      p.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.name.endsWith('|glow') !== glow) return;
        const g = m.geometry.clone();
        for (const name of Object.keys(g.attributes)) if (!KEEP.has(name)) g.deleteAttribute(name);
        g.applyMatrix4(m.matrixWorld);
        parts.push(g);
      });
      out = parts.length === 1 ? (parts[0] ?? null) : parts.length ? mergeGeometries(parts, false) : null;
    }
    this.geos.set(ck, out);
    return out;
  }

  mat(color: string): THREE.MeshStandardMaterial {
    let m = this.mats.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
      this.mats.set(color, m);
    }
    return m;
  }

  /** A box of size (w, h, d) whose bottom centre sits at (x, y, z). */
  box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0): THREE.Mesh {
    const m = new THREE.Mesh(this.boxGeo, this.mat(color));
    m.scale.set(w, h, d);
    m.position.set(x, y + h / 2, z);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  ball(r: number, color: string, x = 0, y = 0, z = 0): THREE.Mesh {
    const m = new THREE.Mesh(this.sphereGeo, this.mat(color));
    m.scale.setScalar(r * 2);
    m.position.set(x, y, z);
    m.castShadow = true;
    return m;
  }

  /** The model, or a box of the given footprint standing on its south-centre anchor. */
  makeOr(key: string, w: number, h: number, d: number, color: string): THREE.Object3D {
    const m = this.make(key);
    if (m) return m;
    const g = new THREE.Group();
    g.add(this.box(w, h, d, color, 0, 0, -d / 2));
    return g;
  }

  isKitMaterial(m: THREE.Material): boolean {
    return m === this.solid || m === this.glow || m === this.solidSway || m === this.glowSway;
  }

  isGlow(m: THREE.Material): boolean {
    return m === this.glow || m === this.glowSway;
  }

  /** Same model drawn see-through (placement ghost). */
  ghostOf(obj: THREE.Object3D): THREE.Object3D {
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = false;
      if (m.material === this.solid || m.material === this.solidSway) m.material = this.ghostSolid;
      else if (!this.isGlow(m.material as THREE.Material)) {
        const src = m.material as THREE.MeshStandardMaterial;
        m.material = new THREE.MeshStandardMaterial({ color: src.color, roughness: 0.8, transparent: true, opacity: 0.55, depthWrite: false });
      }
    });
    return obj;
  }
}
