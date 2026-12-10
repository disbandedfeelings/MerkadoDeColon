// Interior-mapped lit windows: each lit pane ray-casts into a fake room behind it (back
// wall, side walls, floor, ceiling with a lamp, part-drawn curtains), so a window shows
// depth and parallax instead of a flat glowing card. No extra geometry: the room is
// worked out per pixel from the pane's own instance transform. Each window gets its own
// room size, wall tint, curtain and lamp position from a hash of where it is.
import * as THREE from 'three';

const VERT_HEAD = /* glsl */ `
varying vec3 vRoomP;
varying vec3 vRoomD;
flat varying float vRoomSeed;
varying float vMuntin;
flat varying vec2 vPane;
`;

const VERT_BODY = /* glsl */ `
{
  #ifdef USE_INSTANCING
    mat4 rIM = modelMatrix * instanceMatrix;
  #else
    mat4 rIM = modelMatrix;
  #endif
  // Work in the pane's own frame, in metres: x across, y up from the sill, z out.
  vec3 rScale = vec3(length(rIM[0].xyz), length(rIM[1].xyz), length(rIM[2].xyz));
  vec3 rWorld = (rIM * vec4(position, 1.0)).xyz;
  mat3 rRot = mat3(rIM[0].xyz / rScale.x, rIM[1].xyz / rScale.y, rIM[2].xyz / rScale.z);
  vRoomP = position * rScale;
  vPane = rScale.xy;
  vRoomD = transpose(rRot) * (rWorld - cameraPosition);
  vec3 rOrigin = rIM[3].xyz;
  vRoomSeed = fract(sin(dot(floor(rOrigin * 4.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  #ifdef USE_COLOR
    vMuntin = step(color.r, 0.9);
  #else
    vMuntin = 0.0;
  #endif
}
`;

const FRAG_HEAD = /* glsl */ `
varying vec3 vRoomP;
varying vec3 vRoomD;
flat varying float vRoomSeed;
varying float vMuntin;
flat varying vec2 vPane;
float rHash(float n) { return fract(sin(n) * 43758.5453); }
vec3 roomColour(vec3 p, vec3 d, vec2 pane, float seed) {
  // Room size per window: 2.4-4 m wide (always wider than the opening), 2.5-4.5 m deep.
  // Upper-floor windows sit 0.95 m above the floor; tall shopfront panes 0.3 m.
  bool shop = pane.y > 1.8;
  float hw = max(1.2 + 0.8 * rHash(seed * 11.0), pane.x * 0.5 + 0.4);
  float depth = 2.5 + 2.0 * rHash(seed * 13.0);
  float y0 = shop ? -0.3 : -0.95;
  float y1 = max(1.95 + 0.2 * rHash(seed * 17.0), pane.y + 0.25);
  vec3 dd = vec3(d.x, d.y, abs(d.z) + 1e-4);
  float tx = ((dd.x > 0.0 ? hw : -hw) - p.x) / (abs(dd.x) < 1e-4 ? 1e-4 : dd.x);
  float ty = ((dd.y > 0.0 ? y1 : y0) - p.y) / (abs(dd.y) < 1e-4 ? 1e-4 : dd.y);
  float tz = depth / dd.z;
  float t = min(tx, min(ty, tz));
  vec3 h = p + dd * t;
  // Wall tints: cream, pale green, pale blue, pink; floors: wood or tile.
  vec3 wall = mix(vec3(0.95, 0.88, 0.74), vec3(0.78, 0.88, 0.76), step(0.55, rHash(seed * 19.0)));
  wall = mix(wall, vec3(0.75, 0.84, 0.95), step(0.8, rHash(seed * 23.0)));
  wall = mix(wall, vec3(0.95, 0.78, 0.78), step(0.92, rHash(seed * 29.0)));
  vec3 floorC = mix(vec3(0.45, 0.3, 0.18), vec3(0.62, 0.6, 0.56), step(0.6, rHash(seed * 31.0)));
  vec3 c;
  // The lamp: a bright spot on the ceiling; light falls off away from it.
  vec3 lamp = vec3((rHash(seed * 37.0) - 0.5) * hw, y1, depth * (0.35 + 0.3 * rHash(seed * 41.0)));
  float shade;
  if (t == ty && dd.y > 0.0) {
    c = vec3(0.97, 0.95, 0.9);
    float r = length(h.xz - lamp.xz);
    c += vec3(1.6, 1.4, 1.0) * smoothstep(0.22, 0.12, r);
    shade = 1.0;
  } else if (t == ty) {
    c = floorC;
    // Floor planks / tile lines and a rug.
    c *= 0.9 + 0.1 * step(0.08, fract(h.z * 3.0));
    vec2 rug = abs(h.xz - vec2(0.0, depth * 0.5)) - vec2(hw * 0.5, depth * 0.25);
    c = mix(c, vec3(0.6, 0.18, 0.15), step(max(rug.x, rug.y), 0.0) * step(0.5, rHash(seed * 43.0)));
    shade = 0.8;
  } else if (t == tz) {
    c = wall;
    // Back wall: a picture or a cabinet, and a skirting board.
    vec2 q = abs(h.xy - vec2((rHash(seed * 47.0) - 0.5) * hw, 0.55)) - vec2(0.35, 0.25);
    c = mix(c, mix(vec3(0.25, 0.4, 0.55), vec3(0.55, 0.3, 0.2), rHash(seed * 53.0)), step(max(q.x, q.y), 0.0));
    vec2 cab = abs(h.xy - vec2(hw * 0.55, y0 + 0.5)) - vec2(0.4, 0.5);
    c = mix(c, vec3(0.42, 0.28, 0.17), step(max(cab.x, cab.y), 0.0) * step(0.4, rHash(seed * 59.0)));
    c *= 1.0 - 0.3 * step(h.y, y0 + 0.1);
    shade = 0.9;
  } else {
    c = wall * 0.88;
    c *= 1.0 - 0.3 * step(h.y, y0 + 0.1);
    shade = 0.85;
  }
  // Lamp falloff and a little darkening with depth.
  float dl = length(h - lamp);
  c *= shade * (0.22 + 0.8 / (1.0 + dl * dl * 0.45));
  // Curtains: hang either side of the opening, drawn a seeded amount.
  float cw = 0.06 + 0.22 * rHash(seed * 61.0);
  float edge = 0.5 - abs(p.x) / max(1e-3, pane.x);
  vec3 curt = mix(vec3(0.85, 0.55, 0.3), vec3(0.55, 0.62, 0.8), rHash(seed * 67.0));
  float fold = 0.8 + 0.2 * sin(p.x * 60.0);
  return mix(c, curt * fold * 0.9, step(edge, cw) * step(0.3, rHash(seed * 71.0)) * (shop ? 0.0 : 1.0));
}
`;

/** Patch the lit-window material (MeshBasicMaterial with instance colours). */
export function patchInteriorWindows<T extends THREE.MeshBasicMaterial>(mat: T): T {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_BODY}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_HEAD}`).replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      if (vMuntin < 0.5) {
        vec3 rd = normalize(vRoomD);
        vec3 room = roomColour(vRoomP, rd, vPane, vRoomSeed);
        // Glass: a faint sky sheen that grows at grazing angles.
        float fres = pow(1.0 - abs(rd.z), 4.0);
        diffuseColor.rgb *= mix(room, vec3(0.6), 0.06 + 0.5 * fres);
      }`,
    );
  };
  mat.customProgramCacheKey = () => 'interior-window';
  return mat;
}
