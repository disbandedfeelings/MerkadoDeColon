"""
Merkado de Colon - Blender 3D kit (public/models/kit.glb).  Run:  npm run models

  blender -b --factory-startup --python-exit-code 1 -P tools/blender/build_models.py -- --glb public/models/kit.glb

Street-level kit for the third-person view:
  * characters: one skinned body (chr_body, per-vertex "_skin" bone weights the game
    skins on the GPU) plus rigid parts (head, hair, hats, apron, bag; the old torso,
    sleeve, hand and leg boxes stay as a fallback), built white so the game tints each
    instance with skin / shirt / pants / hair colours. Rigid parts sit on their pivots.
  * open wooden booths, glowing signboards, square market parasols with a warm bulb,
    parol stars and paper lanterns, the district banner on poles.
  * 1 m x 3 m building facade modules (walls, glass, shopfront, shutter, cornice,
    corner, sign frame) that the game instances across every building face.
  * the shared models from build_sprites.py: stall goods, vehicles, props, furniture.

Conventions: 1 unit = 1 m, Z up, front = -Y (exported Y-up, so front = +Z in three.js,
which is map south). Colours are baked per corner; colours in GLOW become separate
"|glow" meshes the game draws unlit (and the bloom pass picks up).
"""
import bpy
import bmesh
import json
import math
import os
import sys
import time
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_sprites as S  # noqa: E402  (Builder, shared models, colour helpers)

Builder, hex_rgba, mix = S.Builder, S.hex_rgba, S.mix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
GLB = "public/models/kit.glb"
for i, a in enumerate(argv):
    if a == "--glb" and i + 1 < len(argv):
        GLB = argv[i + 1]

GLOW = {
    "#FFE7A6", "#FFE3A8", "#FF6E2E", "#FFF3C4",  # bulbs, coals (shared models)
    "#FFF6E0",  # signboard face
    "#FFC94A", "#FF4A5A", "#5AB8FF",  # parols
    "#FF3B2F",  # paper lantern
    "#EAF6FF",  # fluorescent tube
    "#9FD8FF",  # TV screen
    "#FFD27A",  # altar candle flame
}

WHITE = "#FFFFFF"
DARK = "#1A1A1A"
SWAY = "_sway"  # per-vertex wind weight (0 rigid .. 1 free tip), exported as a glTF custom attribute


# ----------------------------------------------------------------- helpers


def sway_from(b, start, anchor_z, length, base=0.0):
    """Give every vertex made since `start` (a len(b.bm.verts) taken before building it)
    a wind weight: `base` at the anchor height, rising to 1 `length` metres below it."""
    lay = b.bm.verts.layers.float.get(SWAY) or b.bm.verts.layers.float.new(SWAY)
    b.bm.verts.ensure_lookup_table()
    for v in b.bm.verts[start:]:
        t = max(0.0, min(1.0, (anchor_z - v.co.z) / max(1e-4, length)))
        v[lay] = base + (1.0 - base) * t


def nverts(b):
    return len(b.bm.verts)


def bbox(b, sx, sy, sz, x, y, z, col, bevel=0.015):
    """Box like Builder.box, with its edges bevelled (blocky but not razor sharp)."""
    m = Matrix.Translation((x, y, z + sz / 2)) @ Matrix.Diagonal((sx, sy, sz, 1))
    r = bmesh.ops.create_cube(b.bm, size=1.0, matrix=b.xf @ m)
    verts = r["verts"]
    b._tag(verts, col)
    if bevel > 0:
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(b.bm, geom=list(verts) + edges, offset=bevel, offset_type="OFFSET", segments=1, profile=0.5,
                        affect="EDGES", clamp_overlap=True, material=b._mi(col))


def poly(b, pts, col, back=None, thick=0.0):
    """A flat polygon (list of 3D points, counter-clockwise seen from the front).
    back: colour of a reversed copy pushed `thick` along -normal, so thin sheets
    (parasol canopies, bunting) show from both sides."""
    vs = [b.bm.verts.new(b.xf @ Vector(p)) for p in pts]
    f = b.bm.faces.new(vs)
    f.material_index = b._mi(col)
    if back is not None:
        f.normal_update()
        n = f.normal.copy()
        vs2 = [b.bm.verts.new(v.co - n * thick) for v in vs]
        f2 = b.bm.faces.new(vs2[::-1])
        f2.material_index = b._mi(back)


# ----------------------------------------------------------------- characters

# Pivots (Blender coordinates) - the game reads them back from the node positions.
HIP_Y, SHOULDER_Z, NECK_Z, WAIST_Z = 0.8, 1.36, 1.4, 0.8


def chr_head(b):
    bbox(b, 0.18, 0.18, 0.05, 0, 0, -0.01, WHITE, 0.0)  # neck
    bbox(b, 0.4, 0.38, 0.4, 0, 0, 0.02, WHITE, 0.02)
    f = -0.19 - 0.006
    for side in (-1, 1):
        b.box(0.065, 0.02, 0.085, side * 0.09, f, 0.19, DARK)  # eyes
        b.box(0.022, 0.021, 0.025, side * 0.09 + 0.015, f - 0.001, 0.245, "#FFFFFF")  # eye glint
        b.box(0.1, 0.02, 0.025, side * 0.09, f, 0.3, "#3A2A20")  # brows
    b.box(0.11, 0.02, 0.022, 0, f, 0.1, "#7A3A30")  # mouth


def chr_blink(b):
    """Closed eyelids drawn over the eyes for a blink (white: tinted with the skin)."""
    f = -0.19 - 0.012
    for side in (-1, 1):
        b.box(0.075, 0.012, 0.095, side * 0.09, f, 0.185, WHITE)
        b.box(0.075, 0.013, 0.014, side * 0.09, f - 0.001, 0.19, "#5A4A40")  # lash line


def chr_hair(b, style):
    bbox(b, 0.43, 0.41, 0.1, 0, 0.0, 0.36, WHITE, 0.02)  # cap
    if style == 0:  # short crop with a fringe
        bbox(b, 0.43, 0.12, 0.26, 0, 0.15, 0.14, WHITE)
        bbox(b, 0.43, 0.05, 0.07, 0, -0.19, 0.31, WHITE, 0.01)
        for side in (-1, 1):
            bbox(b, 0.04, 0.2, 0.16, side * 0.215, 0.08, 0.22, WHITE, 0.01)
    elif style == 1:  # bob
        bbox(b, 0.43, 0.13, 0.36, 0, 0.15, 0.04, WHITE)
        for side in (-1, 1):
            bbox(b, 0.06, 0.4, 0.3, side * 0.215, 0.0, 0.08, WHITE, 0.015)
        bbox(b, 0.43, 0.05, 0.08, 0, -0.19, 0.3, WHITE, 0.01)
    else:  # long with a bun
        bbox(b, 0.43, 0.1, 0.56, 0, 0.17, -0.16, WHITE)
        bbox(b, 0.17, 0.15, 0.15, 0, 0.14, 0.45, WHITE, 0.02)
        for side in (-1, 1):
            bbox(b, 0.05, 0.3, 0.32, side * 0.215, 0.05, 0.06, WHITE, 0.015)


def chr_hat(b, kind):
    if kind == "fedora":  # wide square brim, as worn along the market at dusk
        bbox(b, 0.66, 0.64, 0.035, 0, 0, 0.38, WHITE, 0.01)
        bbox(b, 0.42, 0.42, 0.06, 0, 0, 0.41, "#4A4A4A", 0.0)  # band
        bbox(b, 0.41, 0.41, 0.2, 0, 0, 0.47, WHITE, 0.03)
        b.box(0.3, 0.06, 0.03, 0, 0, 0.66, mix(WHITE, "#000000", 0.12))  # crease
    elif kind == "cap":
        bbox(b, 0.44, 0.43, 0.13, 0, 0.0, 0.37, WHITE, 0.03)
        bbox(b, 0.38, 0.2, 0.03, 0, -0.29, 0.37, mix(WHITE, "#000000", 0.2), 0.01)
        b.box(0.06, 0.06, 0.03, 0, 0, 0.5, "#4A4A4A")
    elif kind == "salakot":
        b.cyl(0.45, 0.24, 0, 0, 0.37, WHITE, segs=8, r2=0.05)
        b.cyl(0.46, 0.03, 0, 0, 0.36, mix(WHITE, "#000000", 0.25), segs=8)
        b.cyl(0.05, 0.08, 0, 0, 0.6, "#4A4A4A", segs=6)
    else:  # bandana
        bbox(b, 0.44, 0.42, 0.12, 0, 0, 0.3, WHITE, 0.02)
        bbox(b, 0.12, 0.08, 0.1, 0, 0.23, 0.28, WHITE, 0.02)
        bbox(b, 0.06, 0.04, 0.16, 0.04, 0.26, 0.14, WHITE, 0.01)


def chr_torso(b):
    bbox(b, 0.52, 0.28, 0.6, 0, 0, 0.0, WHITE, 0.025)
    b.box(0.535, 0.295, 0.07, 0, 0, 0.0, "#6A6A6A")  # belt (darkened shirt)
    b.box(0.2, 0.02, 0.1, 0, -0.142, 0.5, mix(WHITE, "#000000", 0.18))  # collar shadow


def chr_sleeve(b):
    bbox(b, 0.18, 0.22, 0.36, 0, 0, -0.32, WHITE, 0.02)


def chr_hand(b):
    bbox(b, 0.16, 0.2, 0.3, 0, 0, -0.6, WHITE, 0.02)


def chr_leg(b):
    bbox(b, 0.22, 0.25, 0.74, 0, 0, -0.74, WHITE, 0.02)
    bbox(b, 0.23, 0.31, 0.08, 0, -0.03, -0.8, "#2E2E2E", 0.015)  # shoe
    b.box(0.231, 0.311, 0.015, 0, -0.03, -0.8, "#BDBDBD")  # sole


def chr_apron(b):
    bbox(b, 0.46, 0.03, 0.62, 0, -0.152, -0.16, WHITE, 0.008)
    b.box(0.2, 0.035, 0.12, 0, -0.17, 0.08, mix(WHITE, "#000000", 0.15))  # pocket
    for side in (-1, 1):
        b.box(0.04, 0.03, 0.2, side * 0.14, -0.15, 0.44, WHITE)


def chr_bag(b):
    # shoulder bag hanging at the right hip, strap across the chest
    bbox(b, 0.07, 0.26, 0.24, 0.3, 0.0, -0.06, WHITE, 0.02)
    b.box(0.072, 0.2, 0.06, 0.3, 0.0, 0.12, mix(WHITE, "#000000", 0.2))
    for k in range(8):
        t = k / 7
        b.box(0.06, 0.03, 0.08, 0.26 - t * 0.5, -0.15, 0.1 + t * 0.48, "#4A4A4A")


# ---- Skinned body (one mesh, smooth elbows / knees / shoulders / hips) --------------
# The game skins it on the GPU from a fixed 10-bone skeleton (chars.ts, SKEL: keep the
# numbers in step). Each vertex carries "_skin" = (boneA + 16 * region, boneB, weight of B):
# bones  0 root (hips)  1 thigh L  2 shin L  3 thigh R  4 shin R  5 upper arm L  6 forearm L
#        7 upper arm R  8 forearm R  9 chest (leans and twists at the waist; carries the
#        arms)       (L = +X, the character's left; it faces -Y)
# regions 0 skin  1 shirt  2 pants  3 shoes  4 forearm (sleeve or skin)  5 shin (pants or skin)
# so one mesh wears short or long sleeves, shorts or trousers, tinted per instance.
SKIN = "_skin"
ROOT, THIGH_L, SHIN_L, THIGH_R, SHIN_R, UARM_L, FARM_L, UARM_R, FARM_R, CHEST = range(10)
R_SKIN, R_SHIRT, R_PANTS, R_SHOE, R_FOREARM, R_SHIN = range(6)
SK_HIP_X, SK_HIP_Z, SK_KNEE_Z, SK_SH_X, SK_SH_Z, SK_ELBOW_Z = 0.115, 0.8, 0.44, 0.33, 1.33, 1.05
SK_CHEST_Z, SK_NECK_Z = 0.95, 1.4  # chest pivot (waist) and neck, where the head parts sit


def _ring(cx, z, a, c, n=8, cy=0.0):
    """Rounded-box cross-section (counter-clockwise seen from above)."""
    pts = []
    for i in range(n):
        t = (i + 0.5) / n * 2 * math.pi
        ct, st = math.cos(t), math.sin(t)
        pts.append((cx + a * math.copysign(abs(ct) ** 0.6, ct), cy + c * math.copysign(abs(st) ** 0.6, st), z))
    return pts


def _loft(b, rings, region, col=WHITE, cap_bottom=True, cap_top=True):
    """Join rings (bottom to top: (z, a, c, cx, cy, boneA, boneB, w)) into a smooth tube."""
    lay = b.bm.verts.layers.float_vector.get(SKIN) or b.bm.verts.layers.float_vector.new(SKIN)
    mi = b._mi(col)
    vr = []
    for z, a, c, cx, cy, ba, bb, w in rings:
        vs = [b.bm.verts.new(p) for p in _ring(cx, z, a, c, cy=cy)]
        for v in vs:
            v[lay] = Vector((ba + 16 * region, bb, w))
        vr.append(vs)
    n = len(vr[0])

    def face(vs, smooth=True):
        f = b.bm.faces.new(vs)
        f.material_index = mi
        f.smooth = smooth

    for r0, r1 in zip(vr, vr[1:]):
        for i in range(n):
            j = (i + 1) % n
            face((r0[i], r0[j], r1[j], r1[i]))
    if cap_bottom:
        face(vr[0][::-1], False)
    if cap_top:
        face(vr[-1], False)


def _weigh(b, start, ba, bb, w, region):
    """Skin every vertex made since `start` (e.g. a bevelled box) to one bone pair."""
    lay = b.bm.verts.layers.float_vector.get(SKIN) or b.bm.verts.layers.float_vector.new(SKIN)
    b.bm.verts.ensure_lookup_table()
    for v in b.bm.verts[start:]:
        v[lay] = Vector((ba + 16 * region, bb, w))


def _blend(z, z0, z1):
    """0 at z0 .. 1 at z1 (smooth)."""
    t = max(0.0, min(1.0, (z - z0) / (z1 - z0)))
    return t * t * (3 - 2 * t)


def chr_body(b):
    """One low-poly body: torso, arms, hands, legs and shoes, about 1.2k triangles."""
    # Hips / shorts waistband and the shirt over it.
    _loft(b, [(z, a, c, 0, 0, ROOT, ROOT, 0) for z, a, c in ((0.74, 0.215, 0.125), (0.82, 0.228, 0.13), (0.9, 0.225, 0.126))], R_PANTS)
    # The shirt bends at the waist: hips below 0.9 m, chest above 1.1 m.
    _loft(b, [(z, a, c, 0, cy, ROOT, CHEST, _blend(z, 0.88, 1.1)) for z, a, c, cy in (
        (0.86, 0.245, 0.142, 0), (0.94, 0.236, 0.135, 0), (1.04, 0.228, 0.13, -0.005), (1.16, 0.25, 0.142, -0.012),
        (1.27, 0.255, 0.14, -0.008), (1.34, 0.232, 0.128, 0), (1.39, 0.15, 0.1, 0.005), (1.42, 0.08, 0.07, 0.01))], R_SHIRT)
    for side, thigh, shin, uarm, farm in ((1, THIGH_L, SHIN_L, UARM_L, FARM_L), (-1, THIGH_R, SHIN_R, UARM_R, FARM_R)):
        hx, sx = side * SK_HIP_X, side * SK_SH_X
        # Thigh (always trousers / shorts), tucked into the hips at the top.
        _loft(b, [(z, a, c, hx, 0, ROOT, thigh, 1 - 0.5 * _blend(z, 0.76, 0.86)) if z > 0.7 else (z, a, c, hx, 0, thigh, shin, 0.15 * (1 - _blend(z, 0.46, 0.5)))
                  for z, a, c in ((0.48, 0.084, 0.094), (0.56, 0.09, 0.1), (0.66, 0.098, 0.11), (0.76, 0.104, 0.116), (0.86, 0.1, 0.11))], R_PANTS)
        # Knee to ankle: trouser leg or bare shin; the knee blends thigh -> shin.
        _loft(b, [(z, a, c, hx, cy, thigh, shin, 1 - _blend(z, 0.36, 0.52)) for z, a, c, cy in (
            (0.09, 0.056, 0.06, 0), (0.18, 0.065, 0.07, 0.005), (0.3, 0.076, 0.086, 0.01), (0.38, 0.078, 0.086, 0.004),
            (0.42, 0.08, 0.088, 0), (0.46, 0.081, 0.09, 0), (0.5, 0.082, 0.091, 0))], R_SHIN)
        # Shoe (front is -Y), with a lighter sole.
        k = nverts(b)
        bbox(b, 0.125, 0.27, 0.095, hx, -0.045, 0.0, WHITE, 0.02)
        b.box(0.128, 0.273, 0.022, hx, -0.045, 0.0, "#D0D0D0")
        _weigh(b, k, shin, shin, 0, R_SHOE)
        # Upper arm (sleeve) with a rounded shoulder; it follows the arm, blending into the
        # torso right at the top.
        _loft(b, [(z, a, c, sx, 0, CHEST, uarm, 1 - 0.5 * _blend(z, 1.34, 1.42)) for z, a, c in (
            (1.11, 0.084, 0.09), (1.18, 0.082, 0.088), (1.26, 0.083, 0.09), (1.34, 0.08, 0.088), (1.39, 0.066, 0.075), (1.42, 0.04, 0.048))], R_SHIRT)
        # Forearm (bare, or the rest of a long sleeve); the elbow blends upper arm -> forearm.
        _loft(b, [(z, a, c, sx, 0, uarm, farm, 1 - _blend(z, 0.98, 1.12)) for z, a, c in (
            (0.8, 0.052, 0.056), (0.9, 0.06, 0.064), (0.97, 0.064, 0.068), (1.01, 0.066, 0.07), (1.05, 0.068, 0.072), (1.09, 0.07, 0.074), (1.13, 0.07, 0.074))], R_FOREARM)
        # Hand: flat (palm facing in), slightly cupped forward.
        _loft(b, [(z, a, c, sx, cy, farm, farm, 0) for z, a, c, cy in (
            (0.64, 0.026, 0.045, -0.012), (0.69, 0.034, 0.06, -0.008), (0.75, 0.038, 0.062, -0.004), (0.83, 0.045, 0.054, 0))], R_SKIN)


CHAR_MODELS = [
    ("chr_body", chr_body, (0, 0, 0)),
    ("chr_head", chr_head, (0, 0, NECK_Z)),
    ("chr_blink", chr_blink, (0, 0, NECK_Z)),
    ("chr_hair_0", lambda b: chr_hair(b, 0), (0, 0, NECK_Z)),
    ("chr_hair_1", lambda b: chr_hair(b, 1), (0, 0, NECK_Z)),
    ("chr_hair_2", lambda b: chr_hair(b, 2), (0, 0, NECK_Z)),
    ("chr_hat_fedora", lambda b: chr_hat(b, "fedora"), (0, 0, NECK_Z)),
    ("chr_hat_cap", lambda b: chr_hat(b, "cap"), (0, 0, NECK_Z)),
    ("chr_hat_salakot", lambda b: chr_hat(b, "salakot"), (0, 0, NECK_Z)),
    ("chr_hat_bandana", lambda b: chr_hat(b, "bandana"), (0, 0, NECK_Z)),
    ("chr_torso", chr_torso, (0, 0, WAIST_Z)),
    ("chr_apron", chr_apron, (0, 0, WAIST_Z)),
    ("chr_bag", chr_bag, (0, 0, WAIST_Z)),
    ("chr_sleeve", chr_sleeve, (0.355, 0, SHOULDER_Z)),
    ("chr_hand", chr_hand, (0.355, 0, SHOULDER_Z)),
    ("chr_leg", chr_leg, (0.115, 0, HIP_Y)),
]

# ----------------------------------------------------------------- market dressing

WOOD = "#8A6238"
WOOD_D = "#5E4128"
WOOD_L = "#A97C4E"


def booth(b):
    """Open wooden booth over a 3-tile tent footprint (x -2.5..0.5, aisle side +X,
    length 0..3 along +Y; the game scales Y to the stall length). The goods counter
    (stall_* models) sits at x = 0; the vendor stands at x = -0.66."""
    y0, y1 = 0.1, 2.9
    for px in (0.42, -2.36):
        for py in (y0, y1):
            bbox(b, 0.1, 0.1, 2.3, px, py, 0.0, WOOD_D, 0.01)
    # top frame
    for px in (0.42, -2.36):
        bbox(b, 0.12, y1 - y0 + 0.1, 0.1, px, 1.5, 2.25, WOOD, 0.01)
    for py in (y0, y1):
        bbox(b, 2.9, 0.1, 0.1, -0.97, py, 2.25, WOOD, 0.01)
    # back wall of planks with a shelf of crates
    for k in range(5):
        bbox(b, 0.05, y1 - y0, 0.24, -2.4, 1.5, 0.05 + k * 0.27, WOOD_L if k % 2 else WOOD, 0.005)
    bbox(b, 0.5, y1 - y0 - 0.1, 0.05, -2.1, 1.5, 0.95, WOOD_D, 0.005)
    bbox(b, 0.5, y1 - y0 - 0.1, 0.05, -2.1, 1.5, 1.5, WOOD_D, 0.005)
    crate_cols = ["#C9A66B", "#B0BEC5", "#D7B98E", "#A1887F"]
    for k in range(4):
        bbox(b, 0.4, 0.5, 0.32, -2.1, 0.5 + k * 0.67, 1.0, crate_cols[k % 4], 0.01)
        bbox(b, 0.36, 0.44, 0.06, -2.1, 0.5 + k * 0.67, 1.3, ["#E53935", "#7CB342", "#FFB300", "#8E24AA"][k % 4], 0.01)
    for k in range(3):
        bbox(b, 0.3, 0.3, 0.3, -2.1, 0.7 + k * 0.85, 0.0, "#5B6B7A" if k % 2 else "#2F5FD0", 0.01)
    # low side rails
    for py in (y0, y1):
        bbox(b, 2.7, 0.04, 0.06, -0.97, py, 0.95, WOOD_D, 0.0)
    # hanging bulb strand along the front beam
    for k in range(4):
        y = 0.4 + k * 0.72
        b.cyl(0.006, 0.16, 0.38, y, 2.09, "#2B2B2B", segs=4)
        b.sphere(0.06, 0.38, y, 2.05, "#FFE7A6", segs=8, rings=6)


def signboard(b):
    """Glowing white board (1.7 x 0.55) on a wooden frame; the game prints the stall
    name on both faces. Centre at the origin's height 0, board faces +-Y."""
    bbox(b, 1.8, 0.1, 0.65, 0, 0, -0.325, WOOD_D, 0.015)
    b.box(1.68, 0.106, 0.53, 0, 0, -0.265, "#FFF6E0")
    for x in (-0.6, 0.6):
        b.cyl(0.012, 0.35, x, 0, 0.32, "#2B2B2B", segs=4)


PARASOLS = {"orange": "#F08A24", "red": "#D93A2B", "pink": "#FF5FA2", "blue": "#2F7FD0", "green": "#3E9B4F", "yellow": "#F2C23A"}


def parasol(b, col):
    """Square market parasol: 2.9 m canopy, apex 3.25 m, eaves 2.7 m, centre pole,
    alternating panels, valance, small hanging tags and a warm bulb under it."""
    R, apex, eave = 1.45, 3.25, 2.72
    light = mix(col, "#FFFFFF", 0.22)
    under = mix(col, "#000000", 0.25)
    corners = [(R, R), (-R, R), (-R, -R), (R, -R)]
    A = (0, 0, apex)
    for i in range(4):
        (x1, y1), (x2, y2) = corners[i], corners[(i + 1) % 4]
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2
        poly(b, [A, (x1, y1, eave), (mx, my, eave)], col if i % 2 == 0 else light, back=under, thick=0.02)
        poly(b, [A, (mx, my, eave), (x2, y2, eave)], light if i % 2 == 0 else col, back=under, thick=0.02)
        # valance strip hanging from the eave
        poly(b, [(x1, y1, eave), (x1, y1, eave - 0.16), (x2, y2, eave - 0.16), (x2, y2, eave)], col, back=under, thick=0.01)
    for (x1, y1) in corners:
        n = 10
        for k in range(n):
            t = k / n
            b.box(0.025, 0.025, 0.06, x1 * t, y1 * t, apex - (apex - eave) * t - 0.07, "#CFCFCF")
    # pole + finial + hub
    b.cyl(0.035, apex + 0.1, 0, 0, 0.0, "#E0E0E0", segs=8)
    b.cyl(0.05, 0.12, 0, 0, apex, "#FFFFFF", segs=8, r2=0.0)
    b.cyl(0.13, 0.04, 0, 0, 0.0, "#6A6A6A", segs=8)
    b.cyl(0.08, 0.08, 0, 0, 2.2, "#BDBDBD", segs=8)
    # tags dangling along the valance
    tag_cols = ["#FFF8E7", "#FFD23D", "#3DB5FF", "#FF3D9A", "#34C759"]
    k = 0
    s0 = nverts(b)
    for i in range(4):
        (x1, y1), (x2, y2) = corners[i], corners[(i + 1) % 4]
        for j in range(1, 5):
            t = j / 5
            x, y = x1 + (x2 - x1) * t, y1 + (y2 - y1) * t
            b.box(0.008, 0.008, 0.12, x * 0.99, y * 0.99, eave - 0.3, "#3A3A3A")
            b.box(0.09 if abs(x1 - x2) > 0.1 else 0.012, 0.09 if abs(y1 - y2) > 0.1 else 0.012, 0.12, x * 0.99, y * 0.99, eave - 0.43, tag_cols[k % len(tag_cols)])
            k += 1
    sway_from(b, s0, eave - 0.18, 0.37)
    # warm bulb under the hub
    b.cyl(0.006, 0.3, 0.0, 0.18, 2.35, "#2B2B2B", segs=4)
    b.sphere(0.09, 0.0, 0.18, 2.3, "#FFE3A8", segs=10, rings=8)


def star_pts(r_out, r_in, n=5, rot=math.pi / 2):
    pts = []
    for i in range(n * 2):
        r = r_out if i % 2 == 0 else r_in
        a = rot + i * math.pi / n
        pts.append((math.cos(a) * r, math.sin(a) * r))
    return pts


def parol(b, col):
    """Five-point star lantern (glow), facing +-Y, hung from its top (origin)."""
    s0 = nverts(b)
    ring = star_pts(0.36, 0.16)
    cy = -0.42
    front, back = -0.05, 0.05
    vf = [b.bm.verts.new(b.xf @ Vector((x, front, cy + z))) for x, z in ring]
    vb = [b.bm.verts.new(b.xf @ Vector((x, back, cy + z))) for x, z in ring]
    cf = b.bm.verts.new(b.xf @ Vector((0, front - 0.06, cy)))
    cb = b.bm.verts.new(b.xf @ Vector((0, back + 0.06, cy)))
    mi = b._mi(col)
    n = len(ring)
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append(b.bm.faces.new((cf, vf[j], vf[i])))
        faces.append(b.bm.faces.new((cb, vb[i], vb[j])))
        faces.append(b.bm.faces.new((vf[i], vf[j], vb[j], vb[i])))
    for f in faces:
        f.material_index = mi
    bmesh.ops.recalc_face_normals(b.bm, faces=faces)
    # inner star highlight
    for x, z in [star_pts(0.14, 0.06)[k] for k in range(0, 10, 2)]:
        b.box(0.05, 0.13, 0.05, x, 0, cy + z, "#FFF3C4")
    # tails
    for x in (-0.12, 0.12):
        for k in range(3):
            b.box(0.05, 0.012, 0.16, x + k * 0.01, 0, cy - 0.34 - k * 0.16, mix(col, "#FFFFFF", 0.3) if k % 2 else col)
    b.cyl(0.006, 0.12, 0, 0, -0.12, "#2B2B2B", segs=4)
    sway_from(b, s0, 0.0, 1.3)  # swings from its hook, tails most


def lantern(b):
    """Round red paper lantern (glow) with gold caps and a tassel, hung from the origin."""
    s0 = nverts(b)
    b.cyl(0.006, 0.12, 0, 0, -0.12, "#2B2B2B", segs=4)
    b.cyl(0.08, 0.05, 0, 0, -0.17, "#C9A25E", segs=10)
    b.sphere(0.22, 0, 0, -0.37, "#FF3B2F", sz=0.85, segs=14, rings=10)
    for k in range(6):  # ribs
        a = k * math.pi / 6
        b.box(0.008 + abs(math.cos(a)) * 0.43, 0.008 + abs(math.sin(a)) * 0.43, 0.006, 0, 0, -0.37, "#B71C1C")
    b.cyl(0.08, 0.05, 0, 0, -0.6, "#C9A25E", segs=10)
    b.cyl(0.03, 0.18, 0, 0, -0.78, "#FFD23D", segs=6)
    sway_from(b, s0, 0.0, 1.0)


def banner_pole(b):
    """District banner: two poles at x = +-3.3 carrying a 4.6 x 1.1 sign box (the game
    draws the glowing district name on its south face)."""
    for x in (-3.3, 3.3):
        bbox(b, 0.22, 0.22, 0.3, x, 0, 0, "#3A3F47", 0.02)
        b.cyl(0.07, 4.9, x, 0, 0.3, "#4A4F57", segs=10)
        b.sphere(0.11, x, 0, 5.25, "#C9A25E", segs=10, rings=6)
        bbox(b, 1.1, 0.08, 0.08, x * 0.84, 0, 4.5, "#4A4F57", 0.0)
    bbox(b, 4.8, 0.24, 1.3, 0, 0, 3.75, "#2A1A12", 0.03)
    bbox(b, 4.9, 0.28, 0.08, 0, 0, 3.7, "#C9A25E", 0.01)
    bbox(b, 4.9, 0.28, 0.08, 0, 0, 5.0, "#C9A25E", 0.01)
    for k in range(9):  # bulbs along the frame
        x = -2.2 + k * 0.55
        b.sphere(0.05, x, -0.15, 3.68, "#FFE7A6", segs=8, rings=6)
        b.sphere(0.05, x, -0.15, 5.12, "#FFE7A6", segs=8, rings=6)


# ----------------------------------------------------------------- building modules
# Each module is 1 m wide (x -0.5..0.5), one 3 m floor tall (z 0..3); its face is on
# y = 0 and it reaches 0.3 m back (+Y) into the building's core, so recesses have depth.
# Built near-white so the game tints them with the building's facade colour.

TRIM = "#D9D9D9"
RECESS = "#3B3B42"
SILL = "#BFBFBF"
FH = 3.0


def bw_window_frame(b, w=0.56, z0=0.95, z1=2.25, depth=0.3, arch=False):
    hw = w / 2
    bbox(b, 0.5 - hw, depth, FH, -0.5 + (0.5 - hw) / 2, depth / 2, 0, WHITE, 0.0)
    bbox(b, 0.5 - hw, depth, FH, 0.5 - (0.5 - hw) / 2, depth / 2, 0, WHITE, 0.0)
    bbox(b, w, depth, z0, 0, depth / 2, 0, WHITE, 0.0)
    bbox(b, w, depth, FH - z1, 0, depth / 2, z1, WHITE, 0.0)
    b.box(w, 0.02, z1 - z0, 0, depth - 0.06, z0, RECESS)  # reveal back
    for side in (-1, 1):  # reveal sides
        b.box(0.01, depth - 0.08, z1 - z0, side * (hw - 0.005), depth / 2 - 0.02, z0, mix(RECESS, WHITE, 0.25))
    b.box(w, depth - 0.08, 0.01, 0, depth / 2 - 0.02, z1 - 0.01, mix(RECESS, WHITE, 0.15))
    bbox(b, w + 0.12, 0.12, 0.06, 0, -0.03, z0 - 0.06, SILL, 0.01)  # sill
    if arch:  # stepped arch fill + keystone
        for k in range(3):
            t = (k + 1) / 4
            ww = w * (1 - math.sqrt(1 - t * t)) * 0.5
            for side in (-1, 1):
                b.box(ww, 0.04, 0.09, side * (hw - ww / 2), 0.0, z1 - 0.09 * (k + 1), WHITE)
        bbox(b, 0.1, 0.06, 0.16, 0, -0.03, z1 - 0.02, TRIM, 0.01)
    else:
        bbox(b, w + 0.08, 0.06, 0.08, 0, -0.02, z1, TRIM, 0.01)  # lintel


def bw_wall_plain(b):
    bw_window_frame(b)
    b.box(1.0, 0.04, 0.08, 0, -0.02, 0.0, mix(WHITE, "#000000", 0.18))  # floor band


def bw_wall_heritage(b):
    bw_window_frame(b, w=0.5, z0=0.8, z1=2.35, arch=True)
    for side in (-1, 1):  # pilasters + open shutters
        bbox(b, 0.08, 0.06, FH, side * 0.46, -0.03, 0, TRIM, 0.01)
        b.box(0.12, 0.03, 1.3, side * 0.34, -0.03, 0.95, "#6B6B6B")
        for k in range(6):
            b.box(0.11, 0.04, 0.02, side * 0.34, -0.045, 1.0 + k * 0.21, "#565656")
    bbox(b, 1.0, 0.1, 0.12, 0, -0.04, 0.0, TRIM, 0.01)  # floor cornice


def bw_wall_glass(b):
    # curtain wall: thin mullions around a full-height pane
    bbox(b, 1.0, 0.3, 0.3, 0, 0.15, 0, WHITE, 0.0)  # spandrel
    for side in (-1, 1):
        bbox(b, 0.06, 0.32, FH - 0.3, side * 0.47, 0.14, 0.3, "#8E9AA6", 0.0)
    bbox(b, 1.0, 0.32, 0.05, 0, 0.14, FH - 0.05, "#8E9AA6", 0.0)
    b.box(0.88, 0.02, FH - 0.36, 0, 0.26, 0.3, RECESS)


def bw_glass(b):
    """Unit window pane (1 x 1 m, faces -Y) with a muntin cross; the game scales it into
    each opening and draws it lit (warm) or dark."""
    b.box(1.0, 0.01, 1.0, 0, 0, 0, WHITE)
    b.box(0.03, 0.012, 1.0, 0, -0.002, 0, "#7A7A7A")
    b.box(1.0, 0.012, 0.03, 0, -0.002, 0.62, "#7A7A7A")


def bw_shopfront(b):
    """Ground-floor shopfront: thin frame, big opening (glass added by the game),
    bulkhead and a sign band above."""
    for side in (-1, 1):
        bbox(b, 0.06, 0.3, 2.4, side * 0.47, 0.15, 0, "#E8E8E8", 0.0)
    bbox(b, 1.0, 0.3, 0.3, 0, 0.15, 0, "#BDBDBD", 0.0)  # bulkhead
    bbox(b, 1.0, 0.3, FH - 2.4, 0, 0.15, 2.4, WHITE, 0.0)  # sign band / fascia
    bbox(b, 1.0, 0.1, 0.05, 0, -0.05, 2.4, "#9E9E9E", 0.0)
    b.box(0.88, 0.02, 2.1, 0, 0.28, 0.3, "#F5F5F0")  # bright back wall of the shop
    b.box(0.86, 0.3, 0.04, 0, 0.13, 1.1, "#CFCFCF")  # display shelf


def bw_shutter(b):
    for side in (-1, 1):
        bbox(b, 0.06, 0.3, 2.4, side * 0.47, 0.15, 0, "#BDBDBD", 0.0)
    bbox(b, 1.0, 0.3, FH - 2.4, 0, 0.15, 2.4, "#E0E0E0", 0.0)
    b.box(0.9, 0.04, 0.22, 0, 0.0, 2.18, "#9A9A9A")  # roll box
    for k in range(18):  # corrugated slats
        b.box(0.88, 0.03 if k % 2 else 0.05, 0.12, 0, 0.04, 0.02 + k * 0.12, WHITE if k % 2 else "#E6E6E6")
    b.box(0.2, 0.06, 0.04, 0, -0.01, 0.1, "#555555")  # handle


def bw_cornice(b):
    bbox(b, 1.0, 0.36, 0.12, 0, -0.06, 0.0, TRIM, 0.0)
    bbox(b, 1.0, 0.46, 0.1, 0, -0.11, 0.12, WHITE, 0.0)
    for k in range(3):  # dentils
        b.box(0.12, 0.08, 0.06, -0.33 + k * 0.33, -0.27, 0.06, TRIM)
    bbox(b, 1.0, 0.3, 0.45, 0, 0.15, 0.22, mix(WHITE, "#000000", 0.08), 0.0)  # parapet


def bw_corner(b):
    bbox(b, 0.3, 0.3, FH, 0, 0, 0, WHITE, 0.0)
    bbox(b, 0.34, 0.34, 0.1, 0, 0, 0, TRIM, 0.01)


def bw_sign_frame(b):
    """1 m segment of a ground-floor shop sign box (scaled along X); the game puts the
    lettering on its face (y = -0.16)."""
    bbox(b, 1.0, 0.16, 0.8, 0, -0.08, 0, "#2B2B2B", 0.0)
    b.box(1.0, 0.03, 0.06, 0, -0.17, 0.0, "#5A5A5A")
    b.box(1.0, 0.03, 0.06, 0, -0.17, 0.74, "#5A5A5A")


# ----------------------------------------------------------------- food
# Dishes are ~0.26 m across, base on z = 0, centred; the game puts them in hands, on
# tables and on the pass counter. Raw food sits on an appliance's cooking surface and
# the game darkens it (instance tint) as it cooks.

PLATE = "#F5F3EC"
PLATE_RIM = "#D9D4C7"
RICE = "#FBF8EF"
PORK = "#B5532E"
CHAR = "#5A2A18"
GOLD = "#D9A441"
PUSO = "#B9C77A"
SAUCE = "#4A2414"


def plate(b, r=0.13, col=PLATE, rim=PLATE_RIM):
    b.cyl(r * 0.7, 0.012, 0, 0, 0.0, mix(col, "#000000", 0.1), segs=8)
    b.cyl(r, 0.014, 0, 0, 0.012, rim, segs=10, r2=r * 0.9)
    return 0.026


def bowl(b, r=0.1, h=0.07, col="#E8E2D0", soup=None):
    b.cyl(r * 0.55, 0.012, 0, 0, 0.0, mix(col, "#000000", 0.12), segs=10)
    b.cyl(r * 0.6, h, 0, 0, 0.012, col, segs=12, r2=r)
    if soup:
        b.cyl(r * 0.93, 0.006, 0, 0, h - 0.004, soup, segs=12)
    return h + 0.012


def skewer(b, x, y, z, meat, n=4, length=0.2, rz=0.0):
    b.cyl(0.006, length + 0.06, x - (length + 0.06) / 2, y, z + 0.012, "#D7B98E", segs=4, axis="X")
    for k in range(n):
        px = x - length / 2 + (k + 0.5) * length / n
        b.box(0.036, 0.034, 0.03, px, y, z, meat if k % 2 == 0 else mix(meat, CHAR, 0.35), rz=0.15 * (k % 3))


def puso(b, x, y, z, s=1.0):
    """Woven rice pouch: a squashed diamond."""
    b.sphere(0.03 * s, x, y, z + 0.026 * s, PUSO, sx=1.1, sy=0.8, sz=1.0, segs=4, rings=3)
    b.box(0.004, 0.004, 0.02 * s, x, y, z + 0.05 * s, "#7A8A4A")


def dish(b, did):
    if did == "sinugba_baboy":
        z = plate(b)
        for k in range(2):
            skewer(b, 0.01, -0.04 + k * 0.05, z, PORK, n=3)
        puso(b, -0.06, 0.07, z)
        puso(b, 0.0, 0.08, z)
        b.cyl(0.028, 0.02, 0.08, 0.06, z, "#E8E2D0", segs=8)
        b.cyl(0.024, 0.004, 0.08, 0.06, z + 0.017, SAUCE, segs=8)
    elif did == "ngohiong":
        z = plate(b)
        for k in range(3):
            b.cyl(0.022, 0.15, -0.075, -0.05 + k * 0.048, z + 0.022, GOLD if k != 1 else mix(GOLD, "#8A5A1A", 0.25), segs=7, axis="X")
        b.cyl(0.026, 0.016, 0.07, 0.07, z, "#E8E2D0", segs=8)
        b.cyl(0.022, 0.004, 0.07, 0.07, z + 0.013, "#E2552B", segs=8)
    elif did == "pungko_platter":
        z = plate(b, 0.14)
        cols = [GOLD, "#C98A3A", "#B8742E", "#E0B060", "#A9652A", "#D49A48"]
        for k in range(6):
            a = k * math.pi / 3
            b.sphere(0.034, math.cos(a) * 0.06, math.sin(a) * 0.06, z + 0.02, cols[k], sz=0.6, segs=6, rings=3)
        b.cyl(0.028, 0.02, 0, 0, z, "#E8E2D0", segs=8)
        b.cyl(0.024, 0.004, 0, 0, z + 0.017, "#3A2A1A", segs=8)
    elif did == "siomai":
        z = plate(b, 0.12)
        for k in range(4):
            x, y = (k % 2 - 0.5) * 0.08, (k // 2 - 0.5) * 0.08
            b.cyl(0.028, 0.034, x, y, z, "#F3E2A8", segs=6, r2=0.022)
            b.cyl(0.016, 0.006, x, y, z + 0.034, "#E07A3A", segs=6)
        b.cyl(0.02, 0.004, 0.0, 0.0, z, "#C62828", segs=8)
    elif did == "danggit_rice":
        z = plate(b)
        b.sphere(0.06, -0.04, 0.02, z, RICE, sz=0.6, segs=10, rings=5)
        for k in range(4):
            b.box(0.008, 0.008, 0.006, -0.06 + k * 0.014, 0.0 + (k % 2) * 0.03, z + 0.035, "#E9C46A")
        for k in range(2):
            y = -0.05 + k * 0.05
            b.box(0.11, 0.035, 0.008, 0.055, y, z, "#9C6A3A", rz=0.2)
            b.box(0.025, 0.04, 0.006, 0.115, y + 0.012, z, "#7A4A22", rz=0.6)
    elif did == "sikwate":
        b.cyl(0.04, 0.008, 0.05, 0, 0, "#E8E2D0", segs=10)
        b.cyl(0.035, 0.07, 0.05, 0, 0.008, "#F5F3EC", segs=10)
        b.cyl(0.031, 0.004, 0.05, 0, 0.074, "#5A2E16", segs=10)
        b.box(0.012, 0.022, 0.04, 0.09, 0, 0.025, "#F5F3EC")  # handle
        z = 0.0
        b.cyl(0.055, 0.01, -0.06, 0.02, z, PLATE, segs=10)
        b.sphere(0.035, -0.06, 0.02, z + 0.01, "#5B2A6E", sz=0.6, segs=8, rings=4)  # puto maya
        b.box(0.03, 0.015, 0.012, -0.05, 0.05, z + 0.012, "#F2B134")  # mango slice
    elif did == "buko_juice":
        b.sphere(0.075, 0, 0, 0.065, "#5E8C31", sz=1.05, segs=10, rings=7)
        b.cyl(0.05, 0.012, 0, 0, 0.13, "#F2EFE3", segs=10)
        b.cyl(0.006, 0.12, 0.015, 0, 0.12, "#FF5FA2", segs=5)
    elif did == "tuslob_buwa":
        b.cyl(0.11, 0.02, 0, 0, 0.0, "#2B2B2B", segs=10)
        b.cyl(0.1, 0.035, 0, 0, 0.02, "#3A3A3A", segs=10, r2=0.11)
        b.cyl(0.095, 0.006, 0, 0, 0.05, "#8A5A2B", segs=12)
        for k in range(5):
            a = k * 1.3
            b.sphere(0.012, math.cos(a) * 0.05, math.sin(a) * 0.05, 0.056, "#C49A5E", segs=6, rings=3)
        puso(b, 0.13, 0.03, 0.0)
        puso(b, 0.13, -0.04, 0.0)
    elif did == "bam_i":
        z = plate(b)
        for k in range(10):
            a = k * 0.63
            b.box(0.09, 0.006, 0.008, math.cos(a) * 0.025, math.sin(a) * 0.025, z + 0.006 + (k % 3) * 0.008,
                  "#E8C25A" if k % 2 else "#C89A50", rz=a)
        for k, c in enumerate(["#4CAF50", "#E07A3A", "#8D3B2B", "#4CAF50"]):
            b.box(0.018, 0.018, 0.01, -0.04 + k * 0.026, 0.04 - (k % 2) * 0.07, z + 0.03, c)
        b.sphere(0.014, 0.08, -0.06, z + 0.01, "#7CB342", segs=6, rings=4)  # calamansi
    elif did == "sinugba_isda":
        z = plate(b, 0.14)
        b.sphere(0.04, 0.0, 0.0, z + 0.018, "#8A8F96", sx=2.6, sz=0.6, segs=10, rings=6)
        b.box(0.04, 0.05, 0.01, 0.12, 0, z + 0.012, "#6A6F76", rz=0.0)
        for k in range(4):
            b.box(0.008, 0.06, 0.006, -0.05 + k * 0.03, 0, z + 0.038, CHAR)
        b.box(0.02, 0.02, 0.02, -0.06, 0.08, z, "#D93A2B")
        b.box(0.02, 0.02, 0.02, -0.03, 0.09, z, "#D93A2B")
    elif did == "humba":
        z = bowl(b, 0.1, 0.06, "#E8E2D0", "#4A2414")
        for k in range(5):
            a = k * 1.25
            b.box(0.034, 0.03, 0.026, math.cos(a) * 0.04, math.sin(a) * 0.04, z - 0.012, "#6A2F17", rz=a)
        b.sphere(0.022, 0.02, -0.02, z, "#E6C38A", sz=0.8, segs=8, rings=5)  # egg
    elif did == "balbacua":
        z = bowl(b, 0.11, 0.075, "#D8D2C4", "#B8642A")
        for k in range(4):
            a = k * 1.6
            b.box(0.03, 0.03, 0.022, math.cos(a) * 0.045, math.sin(a) * 0.045, z - 0.012, "#8A4A26", rz=a)
        for k in range(6):
            b.box(0.008, 0.008, 0.006, -0.03 + k * 0.012, 0.01 * (k % 2), z, "#5FAE3E")
    elif did == "lechon_plate":
        z = plate(b, 0.14)
        b.sphere(0.055, 0.05, 0.03, z, RICE, sz=0.6, segs=8, rings=4)
        for k in range(4):
            b.box(0.05, 0.035, 0.022, -0.05 + (k % 2) * 0.045, -0.05 + (k // 2) * 0.045, z, "#B5541C", rz=0.3 * k)
            b.box(0.046, 0.031, 0.014, -0.05 + (k % 2) * 0.045, -0.05 + (k // 2) * 0.045, z - 0.004, "#F3E2C6", rz=0.3 * k)
        b.cyl(0.024, 0.018, 0.08, -0.07, z, "#E8E2D0", segs=8)
        b.cyl(0.02, 0.004, 0.08, -0.07, z + 0.015, "#7A4A22", segs=8)


def dish_empty(b):
    """A finished plate: crumbs, a smear of sauce, spoon and fork laid across."""
    z = plate(b)
    b.box(0.07, 0.03, 0.002, -0.02, 0.03, z, "#8A5A3A", rz=0.4)
    for k in range(5):
        b.box(0.008, 0.008, 0.004, -0.05 + k * 0.022, -0.03 + (k % 2) * 0.02, z, RICE)
    b.box(0.17, 0.012, 0.006, 0.0, -0.05, z + 0.004, "#BDBDBD", rz=0.5)
    b.box(0.17, 0.012, 0.006, 0.02, -0.02, z + 0.004, "#BDBDBD", rz=0.55)


DISHES = ["sinugba_baboy", "ngohiong", "pungko_platter", "siomai", "danggit_rice", "sikwate", "buko_juice", "tuslob_buwa",
          "bam_i", "sinugba_isda", "humba", "balbacua", "lechon_plate"]


def food_raw(b, family):
    """What cooks on an appliance's top (the game lifts it to the appliance's top)."""
    if family == "grill":
        for k in range(4):
            skewer(b, 0, -0.18 + k * 0.12, 0.0, "#E58A80", n=5, length=0.34)
        b.sphere(0.05, 0.12, 0.2, 0.0, "#C9CDD2", sx=2.2, sz=0.5, segs=8, rings=4)  # fish
    elif family == "kawali":
        b.cyl(0.2, 0.006, 0, 0, 0.0, "#E8B04A", segs=12)  # oil
        for k in range(5):
            a = k * 1.26
            b.cyl(0.018, 0.11, math.cos(a) * 0.08 - 0.05, math.sin(a) * 0.08, 0.012, "#E9CF8E", segs=6, axis="X")
    elif family == "kaldero":
        b.cyl(0.24, 0.006, 0, 0, 0.0, "#9A5A2A", segs=14)
        for k in range(6):
            a = k * 1.05
            b.box(0.05, 0.05, 0.03, math.cos(a) * 0.12, math.sin(a) * 0.12, 0.0, "#7A3A1E", rz=a)
        for k in range(4):
            b.sphere(0.018, math.cos(k * 1.7) * 0.06, math.sin(k * 1.7) * 0.06, 0.006, "#C68A50", sz=0.5, segs=6, rings=3)
    elif family == "steamer":
        for k in range(4):
            b.cyl(0.03, 0.035, (k % 2 - 0.5) * 0.1, (k // 2 - 0.5) * 0.1, 0.0, "#F3E2A8", segs=8, r2=0.024)
    else:  # chiller: bottles poking up
        for k in range(3):
            b.cyl(0.03, 0.12, -0.1 + k * 0.1, 0, 0.0, ["#7FC8FF", "#FFB300", "#7CB342"][k], segs=8)


def puso_hanging(b):
    """A cluster of woven rice pouches on strings, hung from the origin (sways)."""
    s0 = nverts(b)
    for k in range(7):
        x = (k - 3) * 0.075
        drop = 0.18 + (k % 3) * 0.09
        b.box(0.006, 0.006, drop, x, 0, -drop, "#7A6A4A")
        puso(b, x, 0, -drop - 0.07, 1.5)
    b.box(0.6, 0.02, 0.02, 0, 0, -0.01, "#6A4A2A")
    sway_from(b, s0, 0.0, 0.5)


# ----------------------------------------------------------------- rain and festival


def umbrella(b):
    """Umbrella held at its grip (origin); canopy built white so the game tints it."""
    b.box(0.03, 0.03, 0.12, 0, 0, -0.04, "#3A2A20")  # grip
    b.cyl(0.012, 0.95, 0, 0, 0.06, "#BDBDBD", segs=5)
    R, top, eave, n = 0.52, 1.02, 0.84, 8
    A = (0, 0, top)
    for i in range(n):
        a1, a2 = i * 2 * math.pi / n, (i + 1) * 2 * math.pi / n
        p1 = (math.cos(a1) * R, math.sin(a1) * R, eave)
        p2 = (math.cos(a2) * R, math.sin(a2) * R, eave)
        poly(b, [A, p1, p2], WHITE if i % 2 == 0 else mix(WHITE, "#000000", 0.12), back=mix(WHITE, "#000000", 0.35), thick=0.01)
    b.cyl(0.02, 0.06, 0, 0, top - 0.01, "#BDBDBD", segs=5)


def flag_sinulog(b):
    """Parade banner on a pole: red and gold cloth with the Santo Nino crown (sways)."""
    b.cyl(0.02, 2.6, 0, 0, 0, "#8A6238", segs=6)
    b.sphere(0.05, 0, 0, 2.62, "#F2C23A", segs=8, rings=5)
    s0 = nverts(b)
    b.box(0.7, 0.015, 0.05, 0.35, 0, 2.45, "#8A6238")
    b.box(0.66, 0.012, 0.9, 0.35, 0, 1.55, "#C62828")
    b.box(0.66, 0.014, 0.08, 0.35, 0, 1.55, "#F2C23A")
    b.box(0.66, 0.014, 0.08, 0.35, 0, 2.3, "#F2C23A")
    # crown
    b.box(0.22, 0.016, 0.08, 0.35, 0, 1.85, "#F2C23A")
    for k in range(3):
        b.box(0.04, 0.016, 0.08, 0.27 + k * 0.08, 0, 1.93, "#F2C23A")
    for k in range(5):  # fringe
        b.box(0.03, 0.012, 0.12, 0.07 + k * 0.14, 0, 1.43, "#F2C23A")
    sway_from(b, s0, 2.45, 1.1, base=0.15)


def drum(b):
    """Parade drum worn at the waist (origin at the drummer's hip front)."""
    b.cyl(0.2, 0.26, 0, -0.08, -0.1, "#C62828", segs=12, axis="Y")
    for y in (-0.08, -0.34):
        b.cyl(0.205, 0.02, 0, y + 0.01, -0.1, "#F2C23A", segs=12, axis="Y")
    b.cyl(0.19, 0.005, 0, -0.345, -0.1, "#F5F3EC", segs=12, axis="Y")


# ----------------------------------------------------------------- interiors


def int_shelf(b):
    """Wall shelf unit (2 m long, 0.35 deep, back against y = +0.35), stocked."""
    for x in (-0.98, 0.98):
        bbox(b, 0.04, 0.35, 2.1, x, 0.17, 0, "#7A5A3A", 0.005)
    bbox(b, 2.0, 0.02, 2.1, 0, 0.34, 0, "#6A4A2A", 0.0)
    goods = ["#E53935", "#FFB300", "#1E88E5", "#43A047", "#FFFFFF", "#8E24AA", "#F4511E", "#00ACC1"]
    for lv in range(4):
        z = 0.1 + lv * 0.5
        bbox(b, 1.96, 0.33, 0.03, 0, 0.17, z, "#9A7A52", 0.0)
        for k in range(9):
            col = goods[(k * 3 + lv) % len(goods)]
            h = 0.14 + ((k + lv) % 3) * 0.06
            if (k + lv) % 4 == 0:
                b.cyl(0.05, h, -0.85 + k * 0.21, 0.12, z + 0.03, col, segs=8)
            else:
                b.box(0.16, 0.18, h, -0.85 + k * 0.21, 0.12, z + 0.03, col)
                b.box(0.16, 0.005, 0.03, -0.85 + k * 0.21, 0.03, z + 0.03 + h * 0.4, "#FFFFFF")


def int_candy_jars(b):
    """A row of sari-sari candy jars with coloured sweets (on a counter top)."""
    cols = ["#FF5FA2", "#FFD23D", "#34C759", "#3DB5FF", "#FF7A2E"]
    for k in range(5):
        x = (k - 2) * 0.2
        b.cyl(0.075, 0.2, x, 0, 0.0, "#D8EEF5", segs=10)
        b.cyl(0.068, 0.12, x, 0, 0.01, cols[k], segs=10)
        b.cyl(0.08, 0.04, x, 0, 0.2, "#E53935" if k % 2 else "#1E88E5", segs=10)


def int_fluoro(b):
    """Ceiling fluorescent tube in a white housing, hung from the origin."""
    b.box(0.006, 0.006, 0.3, -0.5, 0, -0.3, "#555555")
    b.box(0.006, 0.006, 0.3, 0.5, 0, -0.3, "#555555")
    bbox(b, 1.25, 0.12, 0.06, 0, 0, -0.36, "#F0F0F0", 0.01)
    b.cyl(0.025, 1.15, -0.575, 0, -0.38, "#EAF6FF", segs=8, axis="X")


def int_fan_mount(b):
    b.cyl(0.015, 0.45, 0, 0, -0.45, "#E0E0E0", segs=6)
    b.cyl(0.09, 0.1, 0, 0, -0.55, "#F0F0F0", segs=10)


def int_fan_blades(b):
    """Ceiling fan blades around the origin (the game spins this part)."""
    for k in range(3):
        a = k * 2 * math.pi / 3
        b.box(0.5, 0.11, 0.012, math.cos(a) * 0.32, math.sin(a) * 0.32, 0.0, "#C9A66B", rz=a)
    b.cyl(0.07, 0.04, 0, 0, -0.02, "#F0F0F0", segs=10)


def int_banig(b):
    """Woven banig sleeping mat (1.8 x 0.95) with a striped pattern and two pillows."""
    for k in range(9):
        b.box(0.95, 0.2, 0.012, 0, -0.8 + k * 0.2, 0.0, ["#D9B26B", "#C2574A", "#3E7C8F"][k % 3] if k % 2 else "#E8CC8E")
    for x in (-0.22, 0.22):
        bbox(b, 0.38, 0.22, 0.1, x, 0.72, 0.012, "#F5F3EC", 0.03)


def int_altar(b):
    """Altar shelf with a small Santo Nino figure, candles and flowers."""
    bbox(b, 0.8, 0.3, 0.05, 0, 0, 1.2, "#6A3A1E", 0.01)
    for x in (-0.3, 0.3):
        b.box(0.04, 0.2, 0.15, x, 0.05, 1.05, "#6A3A1E")
    # figure: red robe, gold crown, globe
    b.cyl(0.07, 0.24, 0, 0, 1.25, "#C62828", segs=8, r2=0.05)
    b.sphere(0.045, 0, 0, 1.53, "#E8C39E", segs=8, rings=5)
    b.cyl(0.05, 0.05, 0, 0, 1.57, "#F2C23A", segs=8, r2=0.035)
    b.sphere(0.025, 0.06, -0.06, 1.4, "#F2C23A", segs=6, rings=4)
    for x in (-0.25, 0.25):
        b.cyl(0.018, 0.12, x, -0.05, 1.25, "#FFF8E7", segs=6)
        b.sphere(0.014, x, -0.05, 1.39, "#FFD27A", sz=1.6, segs=6, rings=4)
        b.cyl(0.03, 0.08, x * 0.6, 0.05, 1.25, "#3E9B4F", segs=6)
        b.sphere(0.03, x * 0.6, 0.05, 1.36, "#FF5FA2", segs=6, rings=4)


def int_tv(b):
    """Old CRT TV on a low wooden stand, screen glowing."""
    bbox(b, 0.9, 0.45, 0.45, 0, 0, 0, "#7A4A22", 0.01)
    bbox(b, 0.62, 0.5, 0.5, 0, 0.02, 0.45, "#2B2B2B", 0.03)
    b.box(0.5, 0.02, 0.36, -0.04, -0.235, 0.52, "#9FD8FF")
    for k in range(2):
        b.cyl(0.015, 0.03, 0.25, -0.24, 0.62 + k * 0.1, "#BDBDBD", segs=6, axis="Y")
    b.cyl(0.005, 0.35, 0.1, 0.1, 0.95, "#BDBDBD", segs=4, r2=0.002, pivot=(0.1, 0.1, 0.95), rx=0.5)


def int_laundry(b):
    """Laundry line 4 m long (x 0..4) at 2.1 m, with shirts and towels pegged on (sways)."""
    for x in (0.0, 4.0):
        b.cyl(0.025, 2.15, x, 0, 0, "#9E9E9E", segs=6)
    b.box(4.0, 0.006, 0.006, 2.0, 0, 2.08, "#DDDDDD")
    s0 = nverts(b)
    cols = ["#FF5FA2", "#3DB5FF", "#FFFFFF", "#FFD23D", "#3E9B4F", "#D93A2B"]
    x = 0.35
    k = 0
    while x < 3.7:
        w = 0.4 if k % 3 else 0.55
        h = 0.5 if k % 2 else 0.65
        b.box(w, 0.01, h, x + w / 2, 0, 2.06 - h, cols[k % len(cols)])
        if k % 3 == 0:  # shirt sleeves
            for s in (-1, 1):
                b.box(0.14, 0.01, 0.16, x + w / 2 + s * (w / 2 + 0.06), 0, 1.9, cols[k % len(cols)])
        x += w + 0.12
        k += 1
    sway_from(b, s0, 2.08, 0.7)


DRESSING = [
    ("booth", booth),
    ("signboard", signboard),
    *[(f"parasol_{n}", (lambda b, c=c: parasol(b, c))) for n, c in PARASOLS.items()],
    ("parol_gold", lambda b: parol(b, "#FFC94A")),
    ("parol_red", lambda b: parol(b, "#FF4A5A")),
    ("parol_blue", lambda b: parol(b, "#5AB8FF")),
    ("lantern_red", lantern),
    ("banner_pole", banner_pole),
    ("bw_wall_plain", bw_wall_plain),
    ("bw_wall_heritage", bw_wall_heritage),
    ("bw_wall_glass", bw_wall_glass),
    ("bw_glass", bw_glass),
    ("bw_shopfront", bw_shopfront),
    ("bw_shutter", bw_shutter),
    ("bw_cornice", bw_cornice),
    ("bw_corner", bw_corner),
    ("bw_sign_frame", bw_sign_frame),
    *[(f"dish_{d}", (lambda b, d=d: dish(b, d))) for d in DISHES],
    *[(f"food_raw_{f}", (lambda b, f=f: food_raw(b, f))) for f in ["grill", "kawali", "kaldero", "steamer", "chiller"]],
    ("dish_empty", dish_empty),
    ("puso_hanging", puso_hanging),
    ("umbrella", umbrella),
    ("flag_sinulog", flag_sinulog),
    ("drum", drum),
    ("int_shelf", int_shelf),
    ("int_candy_jars", int_candy_jars),
    ("int_fluoro", int_fluoro),
    ("int_fan_mount", int_fan_mount),
    ("int_fan_blades", int_fan_blades),
    ("int_banig", int_banig),
    ("int_altar", int_altar),
    ("int_tv", int_tv),
    ("int_laundry", int_laundry),
]


def kit_models():
    """(key, builder, pivot) for every model in the kit."""
    out = [(k, fn, p) for k, fn, p in CHAR_MODELS]
    out += [(k, fn, (0, 0, 0)) for k, fn in DRESSING]
    for key, fn in S.SPRITES:  # shared models; the 3D view has its own characters
        if key.startswith(("char_", "player_")):
            continue
        out.append((key, fn, (0, 0, 0)))
    return out


# ----------------------------------------------------------------- surfaces (PBR)
# Every face gets a roughness and a metalness, chosen by the model it belongs to and its
# part colour. They travel in the second UV set as (1 - roughness, metalness), so a face
# without them (or a game stand-in box) reads as matte and non-metallic.

METAL = {"#BDBDBD", "#C0C6CC", "#E3E7EA", "#E0E0E0", "#9AA0A6", "#B0BEC5", "#A0A6AD", "#8E9AA6", "#4A4F57",
         "#C9CDD2", "#A8AAB0", "#9A9CA3", "#8A8F96", "#7D7F86", "#7A7F87", "#6A6F76", "#5A5F66", "#3A3F47",
         "#90A4AE", "#B0B4BA", "#6D7A8A", "#8A939C"}
GLASS = {"#BFE6FF", "#BFE3FF", "#7FC8FF", "#D8EEF5"}
CERAMIC = {"#F5F3EC", "#D9D4C7", "#F5F5F5", "#F5F5F0", "#E8E2D0", "#FFFFFF"}
RUBBER = {"#1B1B1B", "#2B2B2B", "#212121", "#1A1A1A", "#2E2E2E"}
APPLIANCE = ("furn_grill", "furn_kawali", "furn_kaldero", "furn_steamer", "furn_chiller", "counter_steel", "int_fan", "int_fluoro")
PLASTIC = ("furn_table_plastic", "furn_monobloc", "furn_stool", "prop_water_jug", "prop_wash_basin", "prop_cooler", "int_candy_jars")
FABRIC = ("parasol_", "tent_", "flag_", "umbrella", "int_banig", "int_laundry", "stall_clothes", "puso")


def surface(key, col):
    """(roughness, metalness) of a face of model `key` painted `col`."""
    c = col.upper()
    if key.startswith("chr_"):
        if c == DARK:
            return 0.15, 0.0  # wet eyes
        if key in ("chr_head", "chr_hand", "chr_blink"):
            return 0.55, 0.0  # skin
        if key.startswith("chr_hair"):
            return 0.5, 0.0
        if c in RUBBER:
            return 0.5, 0.0  # shoes
        return 0.88, 0.0  # cloth
    if key.startswith(("dish_", "food_raw_")):
        if c in CERAMIC:
            return 0.2, 0.0
        if c in METAL:
            return 0.3, 1.0  # spoons, forks, skewer tips
        return 0.42, 0.0  # moist, glossy food
    if c in GLASS:
        return 0.06, 0.0
    if key.startswith("veh_"):
        if c in METAL:
            return 0.18, 1.0  # chrome
        if c in RUBBER:
            return 0.85, 0.0  # tyres, seats
        return 0.3, 0.0  # lacquered paint
    if key.startswith(APPLIANCE):
        if c in METAL or c == "#8C8C8C":
            return 0.3, 1.0  # stainless steel pots and trims
        if c == "#2B2B2B":
            return 0.45, 0.8  # seasoned cast-iron woks
        if c in ("#3A3A3A", "#3B3B3B", "#4A4A4A"):
            return 0.55, 0.5  # blackened steel bodies
        if c == "#F2B134":
            return 0.3, 1.0  # brass trim (deluxe)
        if c == "#E8B04A":
            return 0.1, 0.0  # hot oil
    if key.startswith(PLASTIC):
        return 0.38, 0.0
    if c in METAL:
        return 0.45, 0.85  # poles, frames, fixtures
    if key.startswith(FABRIC):
        return 0.92, 0.0
    if key.startswith("bw_"):
        return 0.9, 0.0  # painted plaster and concrete
    return 0.8, 0.0


# ----------------------------------------------------------------- export


def mesh_from(bm, colors, name, keep_glow, key=""):
    """Copy of bm with only glow (or only non-glow) faces, colours baked per corner."""
    bm2 = bm.copy()
    drop = [f for f in bm2.faces if (colors[f.material_index] in GLOW) != keep_glow]
    if drop:
        bmesh.ops.delete(bm2, geom=drop, context="FACES")
    if not bm2.faces:
        bm2.free()
        return None, 0
    me = bpy.data.meshes.new(name)
    bm2.to_mesh(me)
    bm2.free()
    attr = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    lin = [hex_rgba(c) for c in colors]
    data = []
    for poly_ in me.polygons:
        c = lin[poly_.material_index]
        for _ in poly_.loop_indices:
            data.extend(c)
    attr.data.foreach_set("color", data)
    # UV 0: box projection in metres (ready for tiling textures). UV 1: the surface
    # (1 - roughness, metalness); glTF flips V on export, so V is stored as 1 - metalness.
    surf = [surface(key, c) for c in colors]
    uv0 = me.uv_layers.new(name="UVMap")
    uv1 = me.uv_layers.new(name="PBR")
    d0, d1 = [], []
    verts, loops = me.vertices, me.loops
    for poly_ in me.polygons:
        n = poly_.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        r, mt = surf[poly_.material_index]
        for li in poly_.loop_indices:
            co = verts[loops[li].vertex_index].co
            d0.extend((co.x, co.y) if ax == 2 else (co.y, co.z) if ax == 0 else (co.x, co.z))
            d1.extend((1.0 - r, 1.0 - mt))
    uv0.data.foreach_set("uv", d0)
    uv1.data.foreach_set("uv", d1)
    me.uv_layers.active_index = 0
    me.color_attributes.active_color = attr
    try:
        me.color_attributes.render_color_index = 0
    except AttributeError:
        pass
    return me, sum(len(p.vertices) - 2 for p in me.polygons)


def main():
    t0 = time.time()
    S.reset_scene()
    scene = bpy.context.scene
    tris = 0
    keys = []
    per = {}
    for key, fn, pivot in kit_models():
        root = bpy.data.objects.new(key, None)
        scene.collection.objects.link(root)
        b = Builder()
        fn(b)
        pv = Vector(pivot)
        n_model = 0
        for glow in (False, True):
            me, n = mesh_from(b.bm, b.colors, f"{key}|body{'|glow' if glow else ''}", glow, key)
            if me is None:
                continue
            n_model += n
            ob = bpy.data.objects.new(me.name, me)
            scene.collection.objects.link(ob)
            ob.parent = root
            ob.location = pv
        b.bm.free()
        tris += n_model
        per[key] = n_model
        keys.append(key)
    path = os.path.abspath(GLB)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    kw = dict(filepath=path, export_format="GLB", use_selection=False, export_yup=True, export_apply=False,
              export_texcoords=True, export_normals=True, export_animations=False, export_cameras=False,
              export_lights=False, export_extras=False)
    res = None
    # export_attributes writes the "_sway" wind weights as a custom vertex attribute.
    for extra in ({"export_vertex_color": "ACTIVE", "export_materials": "NONE", "export_attributes": True},
                  {"export_colors": True, "export_materials": "NONE", "export_attributes": True},
                  {"export_vertex_color": "ACTIVE", "export_materials": "NONE"}, {}):
        try:
            res = bpy.ops.export_scene.gltf(**kw, **extra)
            break
        except TypeError:
            continue
    heavy = sorted(per.items(), key=lambda kv: -kv[1])[:6]
    print("@@JSON@@" + json.dumps({"models": len(keys), "tris": tris, "bytes": os.path.getsize(path), "seconds": round(time.time() - t0, 1),
                                   "out": path, "result": list(res or []), "heaviest": heavy,
                                   "chr_tris": sum(v for k, v in per.items() if k.startswith("chr_"))}))


main()
