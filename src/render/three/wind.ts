// Wind: one shared clock and strength for everything that sways (bunting, parasol tags,
// parols, lanterns, laundry, parade flags). The Blender kit bakes a per-vertex weight
// "_sway" (0 = rigid, 1 = free tip); a patched vertex shader pushes those vertices
// around in world-space waves, so rigid geometry costs nothing extra.
import * as THREE from 'three';

export const SWAY_ATTR = '_sway';

/** Shared uniforms: update `time` and `wind` once per frame. */
export const windUniforms = {
  uWindTime: { value: 0 },
  /** 0 calm .. 1 breezy .. 2.5 storm. */
  uWind: { value: 0.6 },
};

/** Sway amplitude (m) at weight 1 and wind 1. Exported for tests and tuning. */
export const SWAY_AMP = 0.09;

/** CPU copy of the shader's offset, for tests and to keep the two in step. */
export function swayOffset(weight: number, wind: number, time: number, wx: number, wz: number): { x: number; y: number; z: number } {
  if (weight <= 0 || wind <= 0) return { x: 0, y: 0, z: 0 };
  const ph = time * 1.7 + wx * 0.6 + wz * 0.45;
  const k = wind * weight * SWAY_AMP;
  return { x: Math.sin(ph) * k, y: Math.sin(ph * 2.1) * k * 0.15, z: Math.cos(ph * 1.3) * k * 0.65 };
}

/** Patch a built-in material so vertices with a `_sway` attribute move in the wind. */
export function makeSway<T extends THREE.Material>(mat: T): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWind = windUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float ${SWAY_ATTR};\nuniform float uWindTime;\nuniform float uWind;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec4 swW = modelMatrix * vec4(transformed, 1.0);
          float ph = uWindTime * 1.7 + swW.x * 0.6 + swW.z * 0.45;
          float k = uWind * ${SWAY_ATTR} * ${SWAY_AMP.toFixed(3)};
          transformed += vec3(sin(ph) * k, sin(ph * 2.1) * k * 0.15, cos(ph * 1.3) * k * 0.65);
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'sway';
  return mat;
}

/** Does this geometry carry any non-zero sway weight? */
export function hasSway(g: THREE.BufferGeometry): boolean {
  const a = g.getAttribute(SWAY_ATTR) as THREE.BufferAttribute | undefined;
  if (!a) return false;
  for (let i = 0; i < a.count; i++) if (a.getX(i) > 0) return true;
  return false;
}
