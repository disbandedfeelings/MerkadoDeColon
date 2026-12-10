import { describe, expect, it } from 'vitest';
import { cameraRelative, yawForDir } from '../render/three/camera3p';
import { DETAIL_SIZE, LAYER, detailData, layerForTile } from '../render/three/groundDetail';
import { Tile } from '../world/tiles';
import { charLook, pedName, shopName, stallName } from '../render/three/names3d';

describe('street camera movement', () => {
  const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.y).toBeCloseTo(b.y, 6);
  };

  it('W walks away from the camera', () => {
    close(cameraRelative(0, -1, 0), { x: 0, y: -1 }); // looking north
    close(cameraRelative(0, -1, Math.PI / 2), { x: 1, y: 0 }); // looking east
    close(cameraRelative(0, -1, Math.PI), { x: 0, y: 1 }); // looking south
  });

  it('D strafes right of the view', () => {
    close(cameraRelative(1, 0, 0), { x: 1, y: 0 });
    close(cameraRelative(1, 0, Math.PI / 2), { x: 0, y: 1 });
  });

  it('keeps the input length (joystick speed)', () => {
    for (const yaw of [0, 0.3, 1.9, -2.5]) {
      const v = cameraRelative(0.6, 0.3, yaw);
      expect(Math.hypot(v.x, v.y)).toBeCloseTo(Math.hypot(0.6, 0.3), 6);
    }
  });

  it('snaps the camera to look the way the player faces', () => {
    // Facing north (dir 2) -> W keeps walking north.
    close(cameraRelative(0, -1, yawForDir(2)), { x: 0, y: -1 });
    // Facing east (dir 3) -> W walks east.
    close(cameraRelative(0, -1, yawForDir(3)), { x: 1, y: 0 });
  });
});

describe('street names and looks', () => {
  it('stall names are deterministic, non-empty and vacant slots say BAKANTE', () => {
    const a = stallName(4, 'Lechon', 1234);
    expect(a).toBe(stallName(4, 'Lechon', 1234));
    expect(a.length).toBeGreaterThan(3);
    expect(stallName(9, 'empty', 1)).toBe('BAKANTE');
    for (let i = 0; i < 40; i++) expect(stallName(i, 'Unknown Category', 7).length).toBeGreaterThan(3);
    expect(stallName(1, 'Seafood', 5)).not.toContain('{');
  });

  it('shop and passer-by names are stable', () => {
    expect(shopName(3, 40, 99)).toBe(shopName(3, 40, 99));
    expect(shopName(3, 40, 99)).not.toMatch(/[{}]/);
    expect(pedName(17)).toBe(pedName(17));
    expect(pedName(17).length).toBeGreaterThan(0);
  });

  it('a character variant always wears the same outfit', () => {
    for (let v = 0; v < 24; v++) {
      const a = charLook(v);
      expect(a).toEqual(charLook(v));
      expect(a.skin).toMatch(/^#[0-9A-F]{6}$/i);
      expect(['none', 'fedora', 'cap', 'salakot', 'bandana']).toContain(a.hat);
      expect([0, 1, 2]).toContain(a.style);
    }
    const hats = new Set(Array.from({ length: 24 }, (_, v) => charLook(v).hat));
    expect(hats.size).toBeGreaterThan(1);
  });
});

// ------------------------------------------------------------ "even cooler" additions
import { readFileSync } from 'node:fs';
import { DISHES } from '../data/dishes';
import { MAX_VOICES, VOICE_CAPS, pickVoices, type SoundEmitter } from '../engine/spatial';
import { CharacterBatch, SKEL, blinking, buildOf, chestRoll, vendorAct } from '../render/three/chars';
import { BAKED, BAKED_SHOTS, CH, FRAMES, CHANNELS, addShot, fadeIn, poseAt, stepLength, type ClipName } from '../render/three/clips';
import { cookTint, dishModelKey } from '../render/three/food3d';
import { followK, introEase } from '../render/three/camera3p';
import { clampPhoto, focusDistance, photoFileName } from '../render/three/photo';
import { MOON_DIR, atmosphere, sunDirection, sunTransmittance } from '../render/three/sky';
import { neonLevel } from '../render/three/tex';
import { swayOffset } from '../render/three/wind';
import { dequantize } from '../render/three/kit';
import * as THREE from 'three';

/** Each top-level kit model -> the attribute names used by its meshes. */
function kitModels(): Map<string, Set<string>> {
  const buf = readFileSync(new URL('../../public/models/kit.glb', import.meta.url));
  const len = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(12, true);
  const j = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + len))) as {
    scenes: { nodes: number[] }[];
    scene?: number;
    nodes: { name: string; mesh?: number; children?: number[] }[];
    meshes: { primitives: { attributes: Record<string, number> }[] }[];
  };
  const out = new Map<string, Set<string>>();
  const walk = (i: number, into: Set<string>) => {
    const n = j.nodes[i];
    if (!n) return;
    if (n.mesh !== undefined) for (const p of j.meshes[n.mesh]?.primitives ?? []) for (const a of Object.keys(p.attributes)) into.add(a);
    for (const c of n.children ?? []) walk(c, into);
  };
  for (const i of j.scenes[j.scene ?? 0]?.nodes ?? []) {
    const set = new Set<string>();
    walk(i, set);
    out.set(j.nodes[i]?.name ?? '', set);
  }
  return out;
}

describe('kit: food, props and wind weights', () => {
  const kit = kitModels();

  it('has a 3D model for every dish on the menu', () => {
    for (const d of DISHES) expect(kit.has(dishModelKey(d.id)), d.id).toBe(true);
    for (const k of ['dish_empty', 'food_raw_grill', 'food_raw_kawali', 'food_raw_kaldero', 'puso_hanging', 'umbrella', 'flag_sinulog', 'drum', 'int_shelf', 'int_fan_blades'])
      expect(kit.has(k), k).toBe(true);
  });

  it('bakes sway weights into cloth and lanterns only', () => {
    expect(kit.get('parasol_red')?.has('_SWAY')).toBe(true);
    expect(kit.get('flag_sinulog')?.has('_SWAY')).toBe(true);
    for (const [name, attrs] of kit) if (name.startsWith('bw_') || name.startsWith('dish_')) expect(attrs.has('_SWAY'), name).toBe(false);
  });

  it('rigid geometry (weight 0) never moves in the wind', () => {
    expect(swayOffset(0, 2.5, 12.3, 4, 9)).toEqual({ x: 0, y: 0, z: 0 });
    const o = swayOffset(1, 1, 0.7, 2, 3);
    expect(Math.hypot(o.x, o.y, o.z)).toBeGreaterThan(0);
    expect(Math.hypot(o.x, o.y, o.z)).toBeLessThan(0.2);
  });
});

describe('vendors and characters', () => {
  it('vendor jobs are deterministic: grill stalls fan, others chop or idle', () => {
    expect(vendorAct('BBQ', 3, true)).toBe('fan');
    for (let i = 0; i < 20; i++) expect(vendorAct('Fruits', i, false)).toBe(vendorAct('Fruits', i, false));
    expect(new Set(Array.from({ length: 30 }, (_, i) => vendorAct('Fruits', i, false)))).toEqual(new Set(['chop', 'idle']));
  });

  it('action poses stay in a sane range', () => {
    for (const act of ['idle', 'fan', 'chop', 'wave', 'eat', 'carry', 'umbrella', 'dance', 'drum'] as const)
      for (let t = 0; t < 5; t += 0.37) {
        const p = poseAt({ act, t, phase: 0.5, gait: t * 0.7, walk: 0.8 });
        for (const v of p) expect(Math.abs(v)).toBeLessThan(Math.PI);
        expect(p[CH.bob]).toBeGreaterThanOrEqual(0);
      }
    // Carrying: forearms held out in front (shoulder plus elbow well past 80 degrees).
    const carry = poseAt({ act: 'carry', t: 1 });
    expect((carry[CH.armR] as number) + (carry[CH.elbowR] as number)).toBeLessThan(-1.4);
  });

  it('blinks are short and rare', () => {
    let n = 0;
    for (let t = 0; t < 100; t += 0.01) if (blinking(t, 42)) n++;
    expect(n / 10000).toBeGreaterThan(0.01);
    expect(n / 10000).toBeLessThan(0.08);
  });

  it('food darkens as it cooks', () => {
    const raw = cookTint(0, false, 0, new THREE.Color()).getHSL({ h: 0, s: 0, l: 0 }).l;
    const cooked = cookTint(0.95, false, 0, new THREE.Color()).getHSL({ h: 0, s: 0, l: 0 }).l;
    expect(cooked).toBeLessThan(raw);
  });
});

describe('signs, sound and camera', () => {
  it('a steady sign never flickers; a broken one drops out sometimes', () => {
    for (let t = 0; t < 20; t += 0.13) expect(neonLevel(t, 0)).toBe(1);
    let low = 0;
    for (let t = 0; t < 60; t += 1 / 12) if (neonLevel(t, 0.95) < 0.5) low++;
    expect(low).toBeGreaterThan(0);
  });

  it('street voices go to the nearest emitters, capped per kind and in total', () => {
    const em: SoundEmitter[] = [];
    for (let i = 0; i < 20; i++) em.push({ id: `s${i}`, kind: 'sizzle', x: i, y: 0, h: 1, gain: 1 });
    for (let i = 0; i < 20; i++) em.push({ id: `c${i}`, kind: 'call', x: 0, y: i, h: 1.6, gain: 1 });
    em.push({ id: 'far', kind: 'horn', x: 500, y: 500, h: 1, gain: 1 });
    const v = pickVoices(em, 0, 0);
    expect(v.length).toBeLessThanOrEqual(MAX_VOICES);
    expect(v.filter((e) => e.kind === 'sizzle').map((e) => e.id)).toEqual(['s0', 's1', 's2'].slice(0, VOICE_CAPS.sizzle));
    expect(v.filter((e) => e.kind === 'call').length).toBe(VOICE_CAPS.call);
    expect(v.some((e) => e.id === 'far')).toBe(false);
    expect(pickVoices(em, 0, 0)).toEqual(v);
  });

  it('the follow camera lags smoothly and the fly-in eases', () => {
    expect(followK(0)).toBe(1);
    expect(followK(1 / 60)).toBeGreaterThan(0);
    expect(followK(1 / 60)).toBeLessThan(0.2);
    expect(followK(1 / 30)).toBeCloseTo(1 - (1 - followK(1 / 60)) ** 2, 6);
    expect(introEase(0)).toBe(0);
    expect(introEase(1)).toBe(1);
    expect(introEase(0.5)).toBeCloseTo(0.5, 6);
  });

  it('photo mode stays near the district and focuses on what is ahead', () => {
    const p = clampPhoto(new THREE.Vector3(-100, 99, 500), 28, 120);
    expect(p.x).toBe(-8);
    expect(p.y).toBe(40);
    expect(p.z).toBe(128);
    // Looking straight down from 5 m: the ground is 5 m away.
    expect(focusDistance(new THREE.Vector3(3, 5, 3), new THREE.Vector3(0, -1, 0), () => 0)).toBeCloseTo(5, 0);
    // A 10 m wall 4 m ahead.
    expect(focusDistance(new THREE.Vector3(0, 1.6, 0), new THREE.Vector3(1, 0, 0), (x) => (x >= 4 ? 10 : 0))).toBeCloseTo(4, 0);
    expect(photoFileName(3, 21.25)).toBe('merkado-day3-2115.png');
  });
});

describe('character batch', () => {
  it('limb buffers hold two per character, so a big crowd still draws legs and hands', async () => {
    const THREE = await import('three');
    const { CharacterBatch, partsPerChar } = await import('../render/three/chars');
    // A kit with no loaded models: every part falls back to a box.
    const kit = { version: 0, solid: new THREE.MeshLambertMaterial(), part: () => null };
    const batch = new CharacterBatch(kit as unknown as ConstructorParameters<typeof CharacterBatch>[0]);
    for (const n of [10, 70, 175, 300]) {
      batch.begin();
      for (let i = 0; i < n; i++) batch.add({ x: i, y: 0, yaw: 0, gait: i * 0.1, walk: 0.8, bob: 0, seated: i % 4 === 0, look: charLook(i) });
      batch.end();
      for (const mesh of batch.group.children as InstanceType<typeof THREE.InstancedMesh>[]) {
        expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
      }
      const legs = (batch.group.children as InstanceType<typeof THREE.InstancedMesh>[]).find((m) => m.count === n * partsPerChar('leg'));
      expect(legs).toBeDefined();
    }
  });
});

describe('physically based kit and sky', () => {
  const kit = kitModels();

  it('every kit model carries box UVs and a surface (roughness / metalness) set', () => {
    for (const [name, attrs] of kit) {
      if (!attrs.has('POSITION')) continue;
      expect(attrs.has('TEXCOORD_0'), name).toBe(true);
      expect(attrs.has('TEXCOORD_1'), name).toBe(true);
    }
  });

  it('the sun is high in the south-west at opening and sets in the west around 18:10', () => {
    const at15 = sunDirection(15);
    expect(at15.y).toBeGreaterThan(0.6);
    expect(at15.x).toBeLessThan(0); // west
    expect(at15.z).toBeGreaterThan(0); // a little south (December)
    expect(sunDirection(17.5).y).toBeGreaterThan(0);
    expect(sunDirection(17.5).y).toBeLessThan(at15.y);
    expect(sunDirection(18.4).y).toBeLessThan(0);
    for (const h of [15, 16.5, 18, 21]) expect(sunDirection(h).length()).toBeCloseTo(1, 6);
  });

  it('the moon sits above the horizon for the night shadows', () => {
    expect(MOON_DIR.y).toBeGreaterThan(0.5);
    expect(MOON_DIR.length()).toBeCloseTo(1, 6);
  });
});

describe('street surface detail', () => {
  const N = DETAIL_SIZE;
  const data = detailData();
  const at = (layer: number, x: number, y: number, ch: number) => data[(layer * N * N + y * N + x) * 4 + ch] as number;

  it('builds five RGBA layers', () => {
    expect(data.length).toBe(N * N * 4 * 5);
  });

  it('each layer tiles without a seam', () => {
    for (let layer = 0; layer < 5; layer++) {
      for (const ch of [0, 1]) {
        let seam = 0;
        let inner = 0;
        for (let i = 0; i < N; i++) {
          seam += Math.abs(at(layer, N - 1, i, ch) - at(layer, 0, i, ch)) + Math.abs(at(layer, i, N - 1, ch) - at(layer, i, 0, ch));
          inner += Math.abs(at(layer, N / 2 - 1, i, ch) - at(layer, N / 2, i, ch)) + Math.abs(at(layer, i, N / 2 - 1, ch) - at(layer, i, N / 2, ch));
        }
        // The wrap edge is no rougher than any other neighbouring pair (allow for joints).
        expect(seam).toBeLessThanOrEqual(inner * 2.5 + N * 2);
      }
    }
  });

  it('maps each tile to its surface', () => {
    expect(layerForTile(Tile.ASPHALT)).toBe(LAYER.asphalt);
    expect(layerForTile(Tile.CROSSWALK)).toBe(LAYER.asphalt);
    expect(layerForTile(Tile.SIDEWALK)).toBe(LAYER.pavers);
    expect(layerForTile(Tile.FLOOR_WOOD)).toBe(LAYER.wood);
    expect(layerForTile(Tile.FLOOR_TILE)).toBe(LAYER.ceramic);
    expect(layerForTile(Tile.TENT_FLOOR)).toBe(LAYER.concrete);
  });
});

describe('quantized kit', () => {
  it('declares KHR_mesh_quantization and stores positions as int16 with a scale', () => {
    const buf = readFileSync(new URL('../../public/models/kit.glb', import.meta.url));
    const len = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(12, true);
    const j = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + len))) as {
      extensionsRequired?: string[];
      accessors: { componentType: number }[];
      meshes: { primitives: { attributes: Record<string, number>; extras?: { quant?: Record<string, number> } }[] }[];
    };
    expect(j.extensionsRequired).toContain('KHR_mesh_quantization');
    for (const m of j.meshes)
      for (const p of m.primitives) {
        expect(j.accessors[p.attributes.POSITION as number]?.componentType).toBe(5122);
        expect(p.extras?.quant?.POSITION).toBeGreaterThan(0);
      }
  });

  it('dequantize restores floats from scaled and normalized integers', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Int16Array([32767, -32767, 100]), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array([0, 127, -127]), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array([255, 0, 128, 255]), 4, true));
    g.userData.quant = { POSITION: 6 / 32767 };
    dequantize(g);
    const p = g.getAttribute('position');
    expect(p.array).toBeInstanceOf(Float32Array);
    expect(p.getX(0)).toBeCloseTo(6, 4);
    expect(p.getY(0)).toBeCloseTo(-6, 4);
    expect(g.getAttribute('normal').getY(0)).toBeCloseTo(1, 6);
    expect(g.getAttribute('normal').getZ(0)).toBeCloseTo(-1, 6);
    expect(g.getAttribute('color').getZ(0)).toBeCloseTo(128 / 255, 6);
    expect(g.userData.quant).toBeUndefined();
    expect(g.boundingBox?.max.x).toBeCloseTo(6, 4);
  });
});

describe('physically based sky', () => {
  const up = new THREE.Vector3(0, 1, 0);
  const afternoon = sunDirection(15.5);
  const sunset = sunDirection(18.0);

  it('the afternoon zenith is blue, and the horizon is paler than it', () => {
    const z = atmosphere(up, afternoon);
    expect(z.b).toBeGreaterThan(z.g);
    expect(z.g).toBeGreaterThan(z.r);
    const h = atmosphere(new THREE.Vector3(1, 0.02, 0).normalize(), afternoon);
    // Paler = less saturated: red/blue ratio closer to 1 at the horizon.
    expect(h.r / h.b).toBeGreaterThan(z.r / z.b);
  });

  it('the sun reddens as it sinks', () => {
    const hi = sunTransmittance(afternoon);
    const lo = sunTransmittance(sunset);
    expect(hi.b / hi.r).toBeGreaterThan(0.7);
    expect(lo.b / lo.r).toBeLessThan(hi.b / hi.r);
    expect(lo.r).toBeGreaterThan(lo.b);
  });

  it('the sky goes dark once the sun is well below the horizon', () => {
    const day = atmosphere(up, afternoon);
    const below = atmosphere(up, new THREE.Vector3(-1, -0.25, 0).normalize());
    expect(below.r + below.g + below.b).toBeLessThan((day.r + day.g + day.b) * 0.05);
  });
});

describe('skinned characters', () => {
  /** chr_body's positions (metres, model space) and skin data, read from the packed kit. */
  function bodyMesh(): { pos: number[][]; skin: number[][]; tris: number } {
    const buf = readFileSync(new URL('../../public/models/kit.glb', import.meta.url));
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const len = dv.getUint32(12, true);
    const j = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + len))) as {
      nodes: { name: string; mesh?: number; children?: number[]; translation?: number[] }[];
      meshes: { primitives: { attributes: Record<string, number>; indices: number; extras?: { quant?: Record<string, number> } }[] }[];
      accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }[];
      bufferViews: { byteOffset?: number; byteStride?: number }[];
    };
    const bin = 20 + len + 8;
    const size = { 5126: 4, 5122: 2, 5120: 1, 5121: 1, 5123: 2, 5125: 4 } as Record<number, number>;
    const read = (ai: number, scale = 1): number[][] => {
      const a = j.accessors[ai]!;
      const v = j.bufferViews[a.bufferView]!;
      const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type] as number;
      const cs = size[a.componentType] as number;
      const stride = v.byteStride ?? n * cs;
      const out: number[][] = [];
      for (let i = 0; i < a.count; i++) {
        const o = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * stride;
        const e: number[] = [];
        for (let k = 0; k < n; k++)
          e.push((a.componentType === 5126 ? dv.getFloat32(o + 4 * k, true) : a.componentType === 5122 ? dv.getInt16(o + 2 * k, true) : dv.getUint8(o + k)) * scale);
        out.push(e);
      }
      return out;
    };
    const root = j.nodes.find((n) => n.name === 'chr_body');
    expect(root).toBeDefined();
    const node = j.nodes[root?.children?.[0] ?? -1];
    const prim = j.meshes[node?.mesh ?? -1]?.primitives[0];
    expect(prim?.attributes._SKIN).toBeDefined();
    const t = node?.translation ?? [0, 0, 0];
    const pos = read(prim!.attributes.POSITION as number, prim!.extras?.quant?.POSITION ?? 1).map((p) => p.map((x, k) => x + (t[k] ?? 0)));
    return { pos, skin: read(prim!.attributes._SKIN as number), tris: j.accessors[prim!.indices]!.count / 3 };
  }

  /** The vertex shader's skinning, on the CPU: rotations about X at each joint, and the
   * chest's lean and twist at the waist carrying the arms. */
  function skinPoint(p: number[], bone: number, pose: Float32Array): number[] {
    const rot = (q: number[], a: number, y0: number) => {
      const c = Math.cos(a);
      const s = Math.sin(a);
      return [q[0]!, y0 + c * (q[1]! - y0) - s * q[2]!, s * (q[1]! - y0) + c * q[2]!];
    };
    const rollZ = (q: number[], a: number, y0: number) => {
      const c = Math.cos(a);
      const s = Math.sin(a);
      return [c * q[0]! - s * (q[1]! - y0), s * q[0]! + c * (q[1]! - y0) + y0, q[2]!];
    };
    const chest = (q: number[]) => {
      const r = rollZ(rot(q, pose[CH.lean]!, SKEL.chestY), chestRoll(pose), SKEL.chestY);
      const c = Math.cos(pose[CH.twist]!);
      const s = Math.sin(pose[CH.twist]!);
      return [c * r[0]! + s * r[2]!, r[1]!, -s * r[0]! + c * r[2]!];
    };
    // The instance's root: pelvis roll about the hips, then the sideways shift.
    const pelvis = (q: number[]) => {
      const r = rollZ(q, pose[CH.roll]!, SKEL.hipY);
      return [r[0]! + pose[CH.shift]!, r[1]!, r[2]!];
    };
    return pelvis(local());
    function local(): number[] {
    if (bone === 0) return p;
    if (bone === 9) return chest(p);
    const leg = bone <= 4;
    const left = leg ? bone <= 2 : bone <= 6;
    const child = bone % 2 === 0;
    const a = pose[leg ? (left ? CH.legL : CH.legR) : left ? CH.armL : CH.armR]!;
    const b = pose[leg ? (left ? CH.kneeL : CH.kneeR) : left ? CH.elbowL : CH.elbowR]!;
    const [y0, y1] = leg ? [SKEL.hipY, SKEL.kneeY] : [SKEL.shoulderY, SKEL.elbowY];
    const q = rot(child ? rot(p, b, y1) : p, a, y0);
    return leg ? q : chest(q);
    }
  }

  it('the body is one low-poly mesh with valid bones, regions and weights', () => {
    const { pos, skin, tris } = bodyMesh();
    expect(tris).toBeGreaterThan(800);
    expect(tris).toBeLessThan(3000);
    const regions = new Set<number>();
    for (const [a, b, w] of skin) {
      const region = Math.floor((a! + 0.5) / 16);
      regions.add(region);
      expect(a! - 16 * region).toBeGreaterThanOrEqual(0);
      expect(a! - 16 * region).toBeLessThanOrEqual(9);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThanOrEqual(9);
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThanOrEqual(1);
    }
    expect([...regions].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    // Standing on the ground, about 1.45 m to the neck.
    expect(Math.min(...pos.map((p) => p[1]!))).toBeCloseTo(0, 2);
    expect(Math.max(...pos.map((p) => p[1]!))).toBeGreaterThan(1.4);
  });

  it('props held with handAt land on the skinned hand, whatever the pose', () => {
    const { pos, skin } = bodyMesh();
    const out = new THREE.Vector3();
    const poses = [
      poseAt({ t: 0 }),
      poseAt({ act: 'umbrella', t: 1, gait: 0.3, walk: 1 }),
      poseAt({ act: 'carry', t: 2, gait: 0.8, walk: 1.2 }),
      poseAt({ act: 'wave', t: 0.2 }),
      poseAt({ act: 'eat', t: 0.5 }),
      poseAt({ t: 3, gait: 0.62, walk: 1.3 }),
    ];
    for (const pose of poses)
      for (const [side, bone] of [[-1, 8], [1, 6]] as const) {
        // A hand: skin region, its forearm bone.
        const hand = pos.filter((_, i) => skin[i]![0] === bone).map((p) => skinPoint(p, bone, pose));
        expect(hand.length).toBeGreaterThan(10);
        const c = [0, 1, 2].map((k) => hand.reduce((s, p) => s + p[k]!, 0) / hand.length);
        CharacterBatch.handAt({ x: 0, y: 0, yaw: 0, bob: -(pose[CH.bob] as number) }, side, pose, out);
        expect(Math.hypot(out.x - c[0]!, out.y - c[1]!, out.z - c[2]!)).toBeLessThan(0.05);
      }
  });

  it('joints bend the right way and stay in range', () => {
    for (const act of ['idle', 'fan', 'chop', 'wave', 'eat', 'carry', 'umbrella', 'dance', 'drum'] as const)
      for (let t = 0; t < 5; t += 0.13)
        for (const walk of [0, 0.6, 1, 1.4]) {
          const p = poseAt({ act, t, phase: 0.5, gait: t * 0.83, walk });
          // Elbows only fold forward, knees only fold back; the shin never swings past level.
          for (const e of [p[CH.elbowL]!, p[CH.elbowR]!]) expect(e).toBeLessThanOrEqual(0);
          for (const [leg, knee] of [[p[CH.legL]!, p[CH.kneeL]!], [p[CH.legR]!, p[CH.kneeR]!]] as const) {
            expect(knee).toBeGreaterThanOrEqual(0);
            expect(leg + knee).toBeLessThan(1.4);
          }
          expect(Math.abs(p[CH.turn]!)).toBeLessThan(0.6);
        }
  });

  it('each look keeps its own height, build and clothing cut', () => {
    const seen = new Set<string>();
    for (let v = 0; v < 24; v++) {
      const b = buildOf(charLook(v));
      expect(buildOf(charLook(v))).toEqual(b);
      expect(b.height).toBeGreaterThan(0.93);
      expect(b.height).toBeLessThan(1.06);
      expect(b.girth).toBeGreaterThan(0.92);
      expect(b.girth).toBeLessThan(1.11);
      seen.add(`${b.longSleeves}${b.longPants}`);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('motion clips', () => {
  it('every baked clip loops without a jump', () => {
    for (const [name, clip] of Object.entries(BAKED) as [ClipName, (typeof BAKED)[ClipName]][]) {
      for (let c = 0; c < CHANNELS; c++) {
        const first = clip.data[c] as number;
        const last = clip.data[(FRAMES - 1) * CHANNELS + c] as number;
        if (Number.isNaN(first)) continue;
        let step = 0;
        for (let f = 1; f < FRAMES; f++) step = Math.max(step, Math.abs((clip.data[f * CHANNELS + c] as number) - (clip.data[(f - 1) * CHANNELS + c] as number)));
        // Wrapping from the last frame to the first is no bigger than any other step.
        expect(Math.abs(first - last), `${name} channel ${c}`).toBeLessThanOrEqual(step + 1e-6);
      }
    }
  });

  it('the walk is a mirror: the left leg plays the right half a cycle later', () => {
    let corr = 0;
    for (let g = 0; g < 1; g += 0.05) {
      const a = poseAt({ t: 0, gait: g, walk: 1 });
      const b = poseAt({ t: 0, gait: g + 0.5, walk: 1 });
      expect(a[CH.legL]).toBeCloseTo(b[CH.legR] as number, 2);
      expect(a[CH.kneeL]).toBeCloseTo(b[CH.kneeR] as number, 2);
      corr += (a[CH.armR] as number) * (a[CH.legR] as number);
    }
    // Over the cycle, each arm swings against the leg on its side.
    expect(corr).toBeLessThan(0);
  });

  it('actions fade in, and strides lengthen with speed', () => {
    expect(fadeIn(0)).toBe(0);
    expect(fadeIn(0.15)).toBeCloseTo(0.5, 2);
    expect(fadeIn(1)).toBe(1);
    expect(stepLength(2)).toBeGreaterThan(stepLength(1));
    expect(stepLength(1.3)).toBeGreaterThan(0.55);
    expect(stepLength(1.3)).toBeLessThan(0.75);
  });

  it('start and stop one-shots begin and end at rest', () => {
    for (const name of ['start', 'stop'] as const) {
      const { period } = BAKED_SHOTS[name];
      for (const age of [0, period - 1e-4, period + 1]) {
        const p = addShot(name, age, new Float32Array(CHANNELS));
        for (const v of p) expect(Math.abs(v)).toBeLessThan(0.01);
      }
      // ...and actually move in between.
      const mid = addShot(name, period * 0.3, new Float32Array(CHANNELS));
      expect(Math.abs(mid[CH.lean] as number)).toBeGreaterThan(0.03);
    }
  });

  it('the hips sway over the standing foot', () => {
    // Right foot planted at mid-stance (a quarter cycle): pelvis to the right (-X), left
    // hip dipping; half a cycle later the other way.
    const r = poseAt({ t: 0, gait: 0.25, walk: 1 });
    const l = poseAt({ t: 0, gait: 0.75, walk: 1 });
    expect(r[CH.shift]).toBeLessThan(-0.01);
    expect(r[CH.roll]).toBeLessThan(0);
    expect(l[CH.shift]).toBeGreaterThan(0.01);
    expect(l[CH.roll]).toBeGreaterThan(0);
  });

  it('a character switching action blends over instead of snapping', async () => {
    const { CharacterBatch } = await import('../render/three/chars');
    const kit = { version: 0, solid: new THREE.MeshLambertMaterial(), part: () => null };
    const batch = new CharacterBatch(kit as unknown as ConstructorParameters<typeof CharacterBatch>[0]);
    const draw = (act: 'idle' | 'wave', t: number) => {
      batch.begin();
      const c = { id: 'x', x: 0, y: 0, yaw: 0, bob: 0, seated: false, look: charLook(1), act, t };
      batch.add(c);
      batch.end();
      return batch.poseOf(c)[CH.armR] as number;
    };
    const before = draw('idle', 1);
    const start = draw('wave', 1.05);
    const later = draw('wave', 1.5);
    expect(Math.abs(start - before)).toBeLessThan(0.3);
    expect(later).toBeLessThan(-2.4);
  });
});

describe('day-start fly-in', () => {
  // A market street like the grocery district: 28 x 120 m, 20 m blocks either side.
  const street = (x: number, z: number) => (x < 0 || z < 0 || x >= 28 || z >= 120 ? 0 : x < 6 || x >= 22 ? 20 : 0);
  const end = { pos: [13.5, 3.2, 66] as [number, number, number], look: [13.5, 1.9, 60] as [number, number, number], fov: 58 };

  it('stays in the street and above the roofs, and lands on the follow camera', async () => {
    const { planIntro, sampleIntro, INTRO_LENGTH } = await import('../render/three/intro');
    for (const pz of [10, 60, 112]) {
      const plan = planIntro(13.5, pz, 28, 120, street);
      const e = { ...end, pos: [13.5, 3.2, pz + 6] as [number, number, number], look: [13.5, 1.9, pz] as [number, number, number] };
      for (let t = 0; t <= INTRO_LENGTH; t += 0.05) {
        const f = sampleIntro(plan, t, e);
        expect(f.pos[1]).toBeGreaterThan(street(f.pos[0], f.pos[2]) + 0.3);
        expect(f.fov).toBeGreaterThan(35);
        expect(f.fov).toBeLessThan(70);
        expect(Math.abs(f.roll)).toBeLessThan(0.1);
      }
      const last = sampleIntro(plan, INTRO_LENGTH, e);
      for (let k = 0; k < 3; k++) {
        expect(last.pos[k]).toBeCloseTo(e.pos[k] as number, 5);
        expect(last.look[k]).toBeCloseTo(e.look[k] as number, 5);
      }
      expect(last.fov).toBeCloseTo(58, 5);
      expect(last.roll).toBeCloseTo(0, 5);
      expect(last.bars).toBeLessThan(0.01);
    }
  });

  it('opens from black on a low dolly and shows the title mid-way', async () => {
    const { planIntro, sampleIntro } = await import('../render/three/intro');
    const plan = planIntro(13.5, 60, 28, 120, street);
    const f0 = sampleIntro(plan, 0, end);
    expect(f0.fade).toBe(1);
    expect(f0.bars).toBe(1);
    expect(f0.pos[1]).toBeLessThan(2.5);
    expect(sampleIntro(plan, 5, end).title).toBe(1);
    expect(sampleIntro(plan, 1, end).title).toBe(0);
    // Pigeons launch before the title, from a perch in the district.
    expect(plan.birds.t).toBeLessThan(3.4);
    expect(plan.birds.at[1]).toBeGreaterThan(2);
  });

  it('pigeons take off from their perch and fly away along the heading', async () => {
    const { flightAt } = await import('../render/three/birds');
    const v = new THREE.Vector3();
    expect(flightAt(0, 0, 1, 0, 0, v).length()).toBeCloseTo(0, 6);
    flightAt(6, 0, 1, 0, 0, v, 1, 1.6);
    expect(v.z).toBeGreaterThan(30);
    expect(v.y).toBeGreaterThan(5);
  });
});
