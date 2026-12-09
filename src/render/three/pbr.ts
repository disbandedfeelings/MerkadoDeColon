// Physically based surfaces for the Blender kit. build_models.py gives every face a
// roughness and a metalness (steel pots, chrome trims, lacquered paint, ceramic plates,
// moist food, cloth, plaster, skin) and exports them in the second UV set as
// (1 - roughness, metalness). The kit loader renames that set to `pbr`, and this patch
// reads it in a MeshStandardMaterial, so the whole kit still draws with one material.
// A geometry without the attribute (stand-in boxes) reads (0, 0): matte, non-metallic.
import * as THREE from 'three';

export const PBR_ATTR = 'pbr';

/** Patch a MeshStandardMaterial so the `pbr` vertex attribute scales its roughness and
 * metalness. Chains with any onBeforeCompile already set (e.g. the wind sway). */
export function makePbr<T extends THREE.MeshStandardMaterial>(mat: T): T {
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.roughness = 1;
  mat.metalness = 1;
  // Built-in materials honour this too: a geometry without `pbr` gets (0, 0), not
  // whatever value another draw left at that attribute slot.
  (mat as unknown as { defaultAttributeValues: Record<string, number[]> }).defaultAttributeValues = { [PBR_ATTR]: [0, 0] };
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 ${PBR_ATTR};\nvarying vec2 vPbr;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvPbr = ${PBR_ATTR};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPbr;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - vPbr.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vPbr.y;');
  };
  mat.customProgramCacheKey = () => `${prevKey()}|pbr`;
  return mat;
}

/** Take the kit's second UV set (TEXCOORD_1, `uv1` in three) as the `pbr` attribute. */
export function adoptPbr(g: THREE.BufferGeometry): void {
  const a = g.getAttribute('uv1');
  if (!a) return;
  g.setAttribute(PBR_ATTR, a);
  g.deleteAttribute('uv1');
}
