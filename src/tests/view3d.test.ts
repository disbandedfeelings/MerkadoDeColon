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

