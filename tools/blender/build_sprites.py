"""
Merkado de Colon - Blender kit generator (3D models and 2D sprites).

The 3D kit (public/models/kit.glb, `npm run models`) is built by build_models.py,
which imports this file for its Builder and shared models.

2D sprites:  procedurally models the night-market kit (tents, stalls, NPCs, vehicles, props,
furniture, appliances) as low-poly meshes, applies the game's oblique 3/4
projection (y += K * z) so a straight-down orthographic camera matches the
in-game view, renders everything with Workbench into packed sprite sheets and
writes public/sprites/atlas.json for the game.

Run headless (from the repo root):
  blender -b --factory-startup --python-exit-code 1 -P tools/blender/build_sprites.py -- --out public/sprites
or simply:  npm run sprites

Conventions (must match src/render/*):
  1 Blender unit = 1 game tile. South (toward the viewer) = -Y. East = +X.
  Each sprite's origin is its ground anchor (feet / south-centre of footprint).
  PPM = 64 pixels per tile in the atlas (the game draws at 32 px/tile).
"""
import bpy
import bmesh
import json
import math
import os
import sys
import time
from mathutils import Matrix, Vector

PPM = 64
K = 0.7  # oblique lift: screen-up per unit of height
PAD = 0.08  # metres of padding around each sprite cell
SHEET = 2048

OUT = "public/sprites"
ONLY = None
if __name__ == "__main__":  # run by Blender (-P); build_models.py imports this file for its helpers
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    for i, a in enumerate(argv):
        if a == "--out" and i + 1 < len(argv):
            OUT = argv[i + 1]
        if a == "--only" and i + 1 < len(argv):
            ONLY = argv[i + 1]
OUT = os.path.abspath(OUT)

# ----------------------------------------------------------------- palette

SKINS = ["#F1C9A5", "#C68E62", "#8D5A3B"]
OUTFITS = [
    ("#D93A2B", "#2B3A55", "#1B1B1B", 0),
    ("#2F5FD0", "#3A3A3A", "#2A1A10", 1),
    ("#F2B134", "#4A3B2A", "#1B1B1B", 2),
    ("#3E9B4F", "#2B2B2B", "#3B2416", 0),
    ("#FFF8E7", "#1F4E79", "#1B1B1B", 1),
    ("#FF3D9A", "#2B2B2B", "#5A3A22", 2),
    ("#7A4FD0", "#5B5B5B", "#1B1B1B", 0),
    ("#F08A24", "#1F3B2B", "#2A1A10", 1),
]
APRONS = {"white": "#FFF8E7", "terracotta": "#C8553D", "mango": "#F2B134", "leaf": "#3E7C4F"}
TENTS = {"blue": "#2F5FD0", "red": "#D93A2B", "orange": "#F08A24", "green": "#3E9B4F", "gray": "#7A8088"}


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(h, a=1.0):
    h = h.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    return (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b), a)


def mix(h1, h2, t):
    a = [int(h1.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4)]
    b = [int(h2.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4)]
    return "#" + "".join(f"{round(x + (y - x) * t):02X}" for x, y in zip(a, b))


_mats = {}


def material(hexcol):
    m = _mats.get(hexcol)
    if m:
        return m
    m = bpy.data.materials.new(f"M_{hexcol.lstrip('#')}")
    m.diffuse_color = hex_rgba(hexcol)
    m.roughness = 0.8
    m.metallic = 0.0
    _mats[hexcol] = m
    return m


# ----------------------------------------------------------------- builder


class Builder:
    """Accumulates primitives into one bmesh with per-face material slots."""

    def __init__(self):
        self.bm = bmesh.new()
        self.colors = []
        self.xf = Matrix.Identity(4)

    def _mi(self, col):
        if col not in self.colors:
            self.colors.append(col)
        return self.colors.index(col)

    def _tag(self, verts, col, smooth=False):
        mi = self._mi(col)
        faces = {f for v in verts for f in v.link_faces}
        for f in faces:
            f.material_index = mi
            f.smooth = smooth

    def box(self, sx, sy, sz, x, y, z, col, rz=0.0, pivot=None, rx=0.0, ry=0.0):
        """Box of size (sx,sy,sz) whose bottom-centre sits at (x,y,z)."""
        m = Matrix.Translation((x, y, z + sz / 2)) @ Matrix.Rotation(rz, 4, "Z") @ Matrix.Diagonal((sx, sy, sz, 1))
        m = self._pivot(pivot, rx, ry) @ m
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=self.xf @ m)
        self._tag(r["verts"], col)

    def cyl(self, r, h, x, y, z, col, segs=12, r2=None, axis="Z", pivot=None, rx=0.0, ry=0.0):
        """Cylinder/cone with base centre at (x,y,z) along an axis."""
        rot = Matrix.Identity(4)
        off = Vector((0, 0, h / 2))
        if axis == "X":
            rot = Matrix.Rotation(math.pi / 2, 4, "Y")
            off = Vector((h / 2, 0, 0))
        elif axis == "Y":
            rot = Matrix.Rotation(math.pi / 2, 4, "X")
            off = Vector((0, -h / 2, 0))
        m = Matrix.Translation(Vector((x, y, z)) + off) @ rot
        m = self._pivot(pivot, rx, ry) @ m
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=h, matrix=self.xf @ m)
        self._tag(res["verts"], col, smooth=True)

    def sphere(self, r, x, y, z, col, sx=1.0, sy=1.0, sz=1.0, segs=12, rings=8, pivot=None, rx=0.0, ry=0.0):
        m = Matrix.Translation((x, y, z)) @ Matrix.Diagonal((sx, sy, sz, 1))
        m = self._pivot(pivot, rx, ry) @ m
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=rings, radius=r, matrix=self.xf @ m)
        self._tag(res["verts"], col, smooth=True)

    def prism_y(self, profile, y0, y1, col):
        """Extrude an XZ polygon (list of (x,z)) along Y from y0 to y1."""
        a = [self.bm.verts.new(self.xf @ Vector((px, y0, pz))) for px, pz in profile]
        b = [self.bm.verts.new(self.xf @ Vector((px, y1, pz))) for px, pz in profile]
        n = len(profile)
        made = [self.bm.faces.new(a[::-1]), self.bm.faces.new(b)]
        for i in range(n):
            j = (i + 1) % n
            made.append(self.bm.faces.new((a[i], a[j], b[j], b[i])))
        mi = self._mi(col)
        for f in made:
            f.material_index = mi
        bmesh.ops.recalc_face_normals(self.bm, faces=made)

    @staticmethod
    def _pivot(pivot, rx, ry):
        if pivot is None or (rx == 0 and ry == 0):
            return Matrix.Identity(4)
        p = Vector(pivot)
        return Matrix.Translation(p) @ Matrix.Rotation(rx, 4, "X") @ Matrix.Rotation(ry, 4, "Y") @ Matrix.Translation(-p)

    def facing(self, rz):
        self.xf = Matrix.Rotation(rz, 4, "Z")


# ----------------------------------------------------------------- characters

DIR_ROT = {0: 0.0, 2: math.pi, 3: math.pi / 2}  # S, N, E (W = mirrored E in game)


def character(b, skin, shirt, pants, hair, style, d, frame, apron=None, bag=False, part=None):
    """part=None builds the whole figure (sprites). For the 3D kit each limb is built
    on its own ('leg_a', 'leg_b', 'arm_a', 'arm_b') so the game can swing it."""
    b.facing(DIR_ROT[d])
    swing = {0: 0.0, 1: 0.45, 2: -0.45}[frame]
    hip = (0, 0, 0.42)

    def want(p):
        return part is None or part == p

    # shoes + legs
    for name, side, s in (("leg_a", -1, swing), ("leg_b", 1, -swing)):
        if want(name):
            b.box(0.14, 0.2, 0.08, side * 0.085, -0.03, 0.0, "#2B2B2B", pivot=hip, rx=s)
            b.box(0.13, 0.13, 0.36, side * 0.085, 0.0, 0.06, pants, pivot=hip, rx=s)
    # arms (opposite swing)
    sh = (0, 0, 0.8)
    for name, side, s in (("arm_a", -1, -swing * 0.8), ("arm_b", 1, swing * 0.8)):
        if want(name):
            b.box(0.1, 0.11, 0.22, side * 0.245, 0, 0.6, shirt, pivot=sh, rx=s)
            b.box(0.09, 0.09, 0.18, side * 0.245, 0, 0.44, skin, pivot=sh, rx=s)
    if not want("body"):
        b.facing(0)
        return
    # torso
    b.box(0.38, 0.24, 0.42, 0, 0, 0.42, shirt)
    b.box(0.4, 0.26, 0.06, 0, 0, 0.42, pants)  # belt line
    if apron:
        b.box(0.32, 0.03, 0.5, 0, -0.13, 0.32, apron)
        b.box(0.03, 0.02, 0.18, -0.12, -0.12, 0.72, apron)
        b.box(0.03, 0.02, 0.18, 0.12, -0.12, 0.72, apron)
    if bag:
        b.box(0.16, 0.08, 0.2, 0.33, 0.02, 0.28, "#E8E2D0", pivot=sh, rx=-swing * 0.8)
    # neck + head
    b.cyl(0.07, 0.08, 0, 0, 0.84, skin, segs=8)
    b.sphere(0.23, 0, 0, 1.1, skin, segs=14, rings=10)
    # hair
    if style == 0:  # short crop
        b.sphere(0.245, 0, 0.03, 1.15, hair, sz=0.78, segs=14, rings=8)
    elif style == 1:  # bob
        b.sphere(0.25, 0, 0.04, 1.12, hair, sx=1.04, sy=1.0, sz=0.92, segs=14, rings=8)
        b.box(0.48, 0.2, 0.2, 0, 0.1, 0.92, hair)
    else:  # long with bun
        b.sphere(0.245, 0, 0.04, 1.14, hair, sz=0.85, segs=14, rings=8)
        b.sphere(0.11, 0, 0.24, 1.2, hair, segs=10, rings=6)
        b.box(0.4, 0.12, 0.34, 0, 0.12, 0.8, hair)
    # face (front = -Y): eyes and cheeks
    for side in (-1, 1):
        b.sphere(0.032, side * 0.08, -0.205, 1.1, "#1B1B1B", segs=8, rings=6)
        b.sphere(0.03, side * 0.13, -0.19, 1.04, mix(skin, "#FF7B7B", 0.35), segs=8, rings=6)
    b.facing(0)


CHAR_PARTS = {"body": (0, 0, 0), "leg_a": (0, 0, 0.42), "leg_b": (0, 0, 0.42), "arm_a": (0, 0, 0.8), "arm_b": (0, 0, 0.8)}


# ----------------------------------------------------------------- tents & stalls


TENT_FRONT = -0.22  # local x of the awning's aisle edge (tent footprint is x -1.5..1.5)


def tent(b, col, length):
    """Lean-to awning over the two back (vendor) columns, along +Y from -0.2 to
    length-0.2, aisle side on +X. The counter column (local x 0.6..1.4) is left
    open so the goods on the stall stay visible in the oblique view, where a
    full-width canopy would cover them. Vertical faces pointing +-X are seen
    edge-on in this projection, so the fringe is a sloped valance that reads
    from above."""
    y0, y1 = -0.2, length - 0.2
    light = mix(col, "#FFFFFF", 0.3)
    dark = mix(col, "#000000", 0.3)
    fx = TENT_FRONT
    back_z, front_z = 1.9, 2.35
    # poles
    for px in (-1.42, fx - 0.06):
        for py in (y0 + 0.12, y1 - 0.12):
            b.cyl(0.04, (back_z if px < 0 else front_z) - 0.02, px, py, 0.0, "#A0A6AD", segs=6)
    # sloped roof (thin slab), higher at the aisle edge
    b.prism_y([(-1.55, back_z), (fx, front_z), (fx, front_z + 0.06), (-1.55, back_z + 0.06)], y0, y1, col)
    # roof seams every tile, so long tents read as several panels
    for k in range(1, int(length)):
        yy = y0 + k * (length / int(length))
        b.prism_y([(-1.55, back_z + 0.06), (fx, front_z + 0.06), (fx, front_z + 0.075), (-1.55, back_z + 0.075)], yy - 0.03, yy + 0.03, dark)
    # back wall (vendor side): visible as the canopy's shadowed underside strip
    b.box(0.03, length - 0.1, back_z - 0.9, -1.52, y0 + length / 2, 0.9, dark)
    # sloped valance with scallops along the aisle edge
    n = max(4, int(length / 0.36))
    seg = length / n
    for i in range(n):
        c = light if i % 2 == 0 else col
        ya = y0 + i * seg
        b.prism_y([(fx, front_z + 0.06), (fx + 0.28, front_z - 0.22), (fx + 0.29, front_z - 0.19), (fx + 0.01, front_z + 0.09)], ya, ya + seg, c)
        b.sphere(seg * 0.5, fx + 0.3, ya + seg / 2, front_z - 0.24, c, sx=0.25, sz=0.5, segs=10, rings=6)
    # warm bulbs hanging under the valance
    for i in range(max(2, int(length / 0.8))):
        b.cyl(0.006, 0.18, fx + 0.12, y0 + 0.4 + i * 0.8, front_z - 0.36, "#2B2B2B", segs=4)
        b.sphere(0.07, fx + 0.12, y0 + 0.4 + i * 0.8, front_z - 0.4, "#FFE7A6", segs=8, rings=6)


def table_top(b, x0=-0.42, x1=0.42, y0=0.2, y1=2.8, h=0.85, col="#8A6238"):
    b.box(x1 - x0, y1 - y0, 0.06, (x0 + x1) / 2, (y0 + y1) / 2, h - 0.06, col)
    b.box(x1 - x0 - 0.04, y1 - y0 - 0.04, h - 0.06, (x0 + x1) / 2, (y0 + y1) / 2, 0.0, mix(col, "#000000", 0.35))


def price_board(b, y=1.5):
    b.cyl(0.02, 0.6, 0.48, y, 0.85, "#5A3A22", segs=6)
    b.box(0.04, 0.5, 0.32, 0.5, y, 1.38, "#FFF8E7")
    b.box(0.045, 0.36, 0.04, 0.5, y, 1.56, "#C8553D")
    b.box(0.045, 0.3, 0.03, 0.5, y, 1.46, "#3E7C4F")


def scatter_grid(b, fn, nx=3, ny=6, x0=-0.3, x1=0.3, y0=0.4, y1=2.6):
    for j in range(ny):
        for i in range(nx):
            x = x0 + (x1 - x0) * (i + 0.5) / nx
            y = y0 + (y1 - y0) * (j + 0.5) / ny
            fn(i, j, x, y)


def stall(b, cat):
    food = cat not in ("clothes", "shoes", "bags", "toys", "phones")
    if cat == "clothes":
        b.cyl(0.025, 1.6, 0, 0.3, 0, "#9AA0A6", segs=6)
        b.cyl(0.025, 1.6, 0, 2.7, 0, "#9AA0A6", segs=6)
        b.cyl(0.02, 2.4, 0, 0.3, 1.58, "#9AA0A6", segs=6, axis="Y", r2=0.02)
        cols = ["#E91E63", "#3F51B5", "#FFC107", "#4CAF50", "#FFFFFF", "#9C27B0", "#FF5722"]
        for i in range(9):
            b.box(0.08, 0.22, 0.6, 0, 0.45 + i * 0.25, 0.95, cols[i % len(cols)])
        return
    table_top(b, col="#8A6238" if food else "#6D7A8A")
    if food:
        price_board(b)
    top = 0.85

    def blob(col, r=0.09, sz=0.7):
        return lambda i, j, x, y: b.sphere(r, x, y, top + r * sz, col if not isinstance(col, list) else col[(i + j) % len(col)], sz=sz, segs=8, rings=6)

    if cat == "Meat":
        scatter_grid(b, lambda i, j, x, y: b.box(0.2, 0.3, 0.05, x, y, top, ["#C0392B", "#E57373", "#B03A2E"][(i + j) % 3]), nx=2, ny=6)
        for i in range(4):
            b.box(0.12, 0.06, 0.3, -0.2, 0.5 + i * 0.6, 1.45, "#B03A2E")
    elif cat == "Seafood":
        b.box(0.7, 2.4, 0.05, 0, 1.5, top, "#BFE6FF")
        scatter_grid(b, lambda i, j, x, y: b.sphere(0.07, x, y, top + 0.07, ["#90A4AE", "#B0BEC5", "#E57373"][(i + j) % 3], sy=2.4, sz=0.6, segs=8, rings=6), nx=3, ny=7)
    elif cat == "Vegetables":
        scatter_grid(b, blob(["#43A047", "#7CB342", "#FB8C00", "#8E24AA"], r=0.1), nx=3, ny=7)
    elif cat == "Rice and Grains":
        for i in range(5):
            y = 0.45 + i * 0.5
            b.cyl(0.18, 0.32, 0, y, top, "#EFE6CF", segs=10)
            b.cyl(0.16, 0.02, 0, y, top + 0.32, ["#FFFFFF", "#D7CCC8", "#FFF3E0"][i % 3], segs=10)
    elif cat == "Condiments":
        scatter_grid(b, lambda i, j, x, y: b.cyl(0.05, 0.24 + 0.05 * (i % 2), x, y, top, ["#6D4C41", "#FF7043", "#FFCA28", "#D84315"][(i + j) % 4], segs=8), nx=3, ny=7)
    elif cat == "Dairy and Eggs":
        for k in range(3):
            y0 = 0.4 + k * 0.8
            b.box(0.6, 0.6, 0.04, 0, y0 + 0.3, top, "#C9A66B")
            scatter_grid(b, lambda i, j, x, y: b.sphere(0.045, x, y, top + 0.06, "#FFF8E1", sz=1.2, segs=8, rings=6), nx=4, ny=4, x0=-0.25, x1=0.25, y0=y0 + 0.05, y1=y0 + 0.55)
    elif cat == "Fruits":
        scatter_grid(b, blob(["#FFB300", "#7CB342", "#4E7A2B", "#E53935"], r=0.11), nx=3, ny=7)
        b.sphere(0.06, 0.2, 2.5, top + 0.06, "#FFD54F", sy=3, segs=8, rings=6)
    elif cat == "Street Snacks":
        for i in range(4):
            y = 0.5 + i * 0.6
            b.box(0.6, 0.45, 0.04, 0, y, top, "#B0BEC5")
            for k in range(4):
                b.cyl(0.01, 0.4, -0.2 + k * 0.13, y, top + 0.05, "#D7B98E", segs=4, axis="Y")
                b.sphere(0.05, -0.2 + k * 0.13, y - 0.05, top + 0.07, ["#FF8A65", "#A1887F", "#FFD54F"][k % 3], sy=2, segs=8, rings=6)
    elif cat == "Pungko-pungko Supplies":
        for i in range(3):
            y = 0.6 + i * 0.85
            b.cyl(0.32, 0.06, 0, y, top, "#B0BEC5", segs=12)
            scatter_grid(b, blob(["#FFB74D", "#F57C00", "#E0A060"], r=0.07), nx=3, ny=2, x0=-0.18, x1=0.18, y0=y - 0.18, y1=y + 0.18)
    elif cat == "Barbecue":
        b.box(0.5, 2.2, 0.16, 0, 1.5, top, "#3A3A3A")
        b.box(0.44, 2.1, 0.02, 0, 1.5, top + 0.16, "#FF6E2E")
        for i in range(10):
            b.cyl(0.012, 0.55, -0.27, 0.55 + i * 0.2, top + 0.2, "#D7B98E", segs=4, axis="X")
            b.sphere(0.05, 0.0, 0.55 + i * 0.2, top + 0.22, "#8D3B2B", sx=3, segs=8, rings=6)
    elif cat == "Lechon":
        b.box(0.7, 2.4, 0.04, 0, 1.5, top, "#C9A66B")
        b.sphere(0.26, 0, 1.4, top + 0.2, "#C17A3A", sy=3.4, sz=0.85, segs=16, rings=10)
        b.sphere(0.16, 0, 2.35, top + 0.18, "#B06A2E", segs=12, rings=8)
        b.sphere(0.04, 0, 2.5, top + 0.2, "#E53935", segs=6, rings=4)
    elif cat == "shoes":
        scatter_grid(b, lambda i, j, x, y: b.box(0.1, 0.22, 0.08, x, y, top, ["#212121", "#795548", "#F5F5F5", "#E53935"][(i + j) % 4]), nx=3, ny=6)
    elif cat == "bags":
        for i in range(5):
            b.box(0.3, 0.12, 0.3, 0, 0.4 + i * 0.5, top, ["#8E24AA", "#6D4C41", "#26A69A", "#F06292"][i % 4])
            b.cyl(0.08, 0.02, 0, 0.4 + i * 0.5, top + 0.3, "#3A3A3A", segs=8, axis="Y")
    elif cat == "toys":
        scatter_grid(b, lambda i, j, x, y: (b.sphere(0.08, x, y, top + 0.08, ["#F44336", "#2196F3", "#FFEB3B", "#4CAF50"][(i + j) % 4], segs=10, rings=6) if (i + j) % 2 else b.box(0.14, 0.14, 0.14, x, y, top, ["#FF9800", "#9C27B0"][i % 2])), nx=3, ny=6)
    elif cat == "phones":
        scatter_grid(b, lambda i, j, x, y: b.box(0.12, 0.22, 0.02, x, y, top, ["#263238", "#00BCD4", "#FF4081", "#FFEB3B"][(i + j) % 4]), nx=3, ny=7)
        b.box(0.1, 2.4, 0.5, -0.38, 1.5, top, "#37474F")


def tarp_pile(b):
    for i, c in enumerate(["#5B6B7A", "#2F5FD0", "#7A8088", "#D93A2B"]):
        b.box(1.6 - i * 0.15, 0.9 - i * 0.05, 0.08, 0.05 * i, 0.5, i * 0.08, c, rz=0.08 * i)
    for k in range(3):
        b.cyl(0.035, 2.2, -0.7 + k * 0.2, 0.15, 0.05, "#A0A6AD", segs=6, axis="X")


# ----------------------------------------------------------------- vehicles


def wheels(b, xs, w, r=0.32):
    for x in xs:
        for side in (-1, 1):
            # axis Y cylinders extend toward -Y from their base point
            b.cyl(r, 0.18, x, side * (w / 2) + 0.09, r, "#1B1B1B", segs=12, axis="Y")


def jeepney(b, scheme):
    bases = ["#F5F5F5", "#D93A2B", "#2F5FD0", "#F2B134"]
    stripes = ["#D93A2B", "#F2B134", "#FFF8E7", "#2F5FD0"]
    body = bases[scheme]
    st = stripes[scheme]
    L = 5.2
    wheels(b, (-1.7, 1.6), 1.7)
    b.box(3.9, 1.8, 1.15, -0.55, 0, 0.35, body)  # passenger body
    b.box(3.9, 1.84, 0.1, -0.55, 0, 0.75, st)
    b.box(3.9, 1.84, 0.06, -0.55, 0, 0.62, "#2B2B2B")
    b.box(4.0, 1.9, 0.12, -0.55, 0, 1.95, mix(body, "#000000", 0.15))  # roof
    for i in range(6):
        b.box(0.5, 1.86, 0.36, -2.25 + i * 0.66, 0, 1.55, "#1B2A3A")
    b.box(3.9, 1.8, 0.04, -0.55, 0, 1.5, body)
    b.box(3.9, 1.8, 0.05, -0.55, 0, 1.9, body)
    b.box(1.3, 1.7, 0.7, 2.0, 0, 0.35, body)  # hood
    b.box(0.12, 1.4, 0.55, 2.66, 0, 0.42, "#C0C6CC")  # grille
    b.box(0.5, 1.6, 0.55, 1.35, 0, 1.05, "#1B2A3A")  # windshield
    b.box(0.25, 0.9, 0.22, 1.25, 0, 2.05, "#FFF8E7")  # route placard housing
    for side in (-1, 1):
        b.sphere(0.12, 2.7, side * 0.6, 0.75, "#FFF3C4", segs=8, rings=6)
        b.cyl(0.03, 0.5, 2.0, side * 0.72, 1.05, "#C0C6CC", segs=6)  # side mirrors posts
    b.box(0.6, 0.05, 0.5, 2.1, 0, 1.05, "#C0C6CC")  # chrome horse stand-in
    b.box(4.2, 0.08, 0.08, -0.5, 0.92, 2.08, "#C0C6CC")  # roof rack rails
    b.box(4.2, 0.08, 0.08, -0.5, -0.92, 2.08, "#C0C6CC")


def sedan(b, col):
    wheels(b, (-1.3, 1.3), 1.6, 0.3)
    b.box(4.0, 1.7, 0.6, 0, 0, 0.25, col)
    b.box(2.1, 1.55, 0.55, -0.2, 0, 0.85, mix(col, "#000000", 0.1))
    b.box(2.0, 1.58, 0.36, -0.2, 0, 0.92, "#1B2A3A")
    for side in (-1, 1):
        b.sphere(0.1, 2.0, side * 0.6, 0.6, "#FFF3C4", segs=8, rings=6)


def van(b, col):
    wheels(b, (-1.4, 1.4), 1.7, 0.32)
    b.box(4.3, 1.8, 1.6, 0, 0, 0.3, col)
    b.box(2.6, 1.82, 0.45, -0.6, 0, 1.15, "#1B2A3A")
    b.box(0.4, 1.6, 0.55, 2.0, 0, 1.0, "#1B2A3A")
    b.box(4.3, 1.82, 0.08, 0, 0, 0.7, "#2F5FD0")
    for side in (-1, 1):
        b.sphere(0.1, 2.15, side * 0.6, 0.6, "#FFF3C4", segs=8, rings=6)


def rider(b, x, col, helmet):
    b.box(0.3, 0.36, 0.5, x, 0, 0.75, col)
    b.sphere(0.17, x + 0.05, 0, 1.38, helmet, segs=10, rings=8)
    b.box(0.12, 0.12, 0.4, x + 0.1, 0.2, 0.45, "#2B3A55")
    b.box(0.12, 0.12, 0.4, x + 0.1, -0.2, 0.45, "#2B3A55")


def motorbike(b, col, riders):
    b.cyl(0.3, 0.1, -0.65, -0.05, 0.3, "#1B1B1B", segs=12, axis="Y")
    b.cyl(0.3, 0.1, 0.7, -0.05, 0.3, "#1B1B1B", segs=12, axis="Y")
    b.box(1.2, 0.3, 0.3, 0, 0, 0.35, col)
    b.box(0.6, 0.32, 0.12, -0.25, 0, 0.7, "#2B2B2B")
    b.box(0.08, 0.6, 0.06, 0.6, 0, 1.0, "#9AA0A6")
    b.sphere(0.08, 0.78, 0, 0.82, "#FFF3C4", segs=8, rings=6)
    rider(b, -0.05, "#37474F", col)
    if riders > 1:
        rider(b, -0.45, "#7A4FD0", "#FFF8E7")


def tricycle(b, col):
    motorbike(b, "#2B2B2B", 1)
    b.cyl(0.26, 0.1, 0.1, 1.05, 0.26, "#1B1B1B", segs=12, axis="Y")
    b.box(1.6, 0.9, 1.1, 0.05, 0.62, 0.3, col)
    b.box(1.3, 0.92, 0.4, 0.05, 0.62, 0.9, "#1B2A3A")
    b.box(1.7, 1.4, 0.08, 0.0, 0.35, 1.5, mix(col, "#000000", 0.2))
    b.box(1.6, 0.94, 0.08, 0.05, 0.62, 0.62, "#F2B134")


# ----------------------------------------------------------------- props


def prop(b, kind):
    if kind == "street_lamp":
        b.cyl(0.08, 0.2, 0, 0, 0, "#3A3F47", segs=8)
        b.cyl(0.04, 3.2, 0, 0, 0.2, "#4A4F57", segs=8)
        b.box(0.5, 0.06, 0.06, 0.22, 0, 3.3, "#4A4F57")
        b.box(0.3, 0.2, 0.1, 0.45, 0, 3.22, "#FFE3A8")
    elif kind == "traffic_light":
        b.cyl(0.07, 0.15, 0, 0, 0, "#3A3F47", segs=8)
        b.cyl(0.045, 2.7, 0, 0, 0.15, "#5A5F66", segs=8)
    elif kind == "bus_stop":
        for x in (-1.3, 1.3):
            b.cyl(0.04, 2.1, x, 0.2, 0, "#9AA0A6", segs=6)
        b.box(3.0, 1.1, 0.08, 0, 0.5, 2.1, "#3D6E8F")
        b.box(2.8, 0.04, 1.2, 0, 0.95, 0.7, "#BFE6FF")
        b.box(2.2, 0.35, 0.06, 0, 0.6, 0.45, "#8A6238")
        b.box(1.0, 0.05, 0.5, 0.9, 0.97, 1.3, "#F2B134")
    elif kind == "obelisk":
        b.box(1.4, 1.4, 0.3, 0, 0.6, 0, "#6F7178")
        b.box(1.0, 1.0, 0.35, 0, 0.6, 0.3, "#7D7F86")
        b.cyl(0.38, 2.6, 0, 0.6, 0.65, "#9A9CA3", r2=0.22, segs=4)
        b.cyl(0.22, 0.4, 0, 0.6, 3.25, "#A8AAB0", r2=0.0, segs=4)
        b.box(0.5, 0.04, 0.32, 0, 0.08, 0.38, "#C9A25E")
    elif kind == "arch":
        for x in (-3.5, 3.5):
            b.box(0.3, 0.3, 3.2, x, 0, 0, "#6B4A2B")
        b.box(7.8, 0.4, 0.8, 0, 0, 3.2, "#C8553D")
        b.box(7.4, 0.42, 0.1, 0, 0, 3.6, "#F2B134")
    elif kind == "hand_cart":
        b.box(1.0, 0.6, 0.12, 0, 0.35, 0.55, "#C8553D")
        b.box(1.0, 0.6, 0.35, 0, 0.35, 0.2, "#8A6238")
        for x in (-0.35, 0.35):
            b.cyl(0.18, 0.06, x, 0.02, 0.18, "#2B2B2B", segs=10, axis="Y")
        for i in range(6):
            b.sphere(0.09, -0.3 + (i % 3) * 0.3, 0.2 + (i // 3) * 0.3, 0.75, ["#FFB300", "#7CB342", "#E53935"][i % 3], segs=8, rings=6)
        b.cyl(0.02, 0.6, 0.5, 0.35, 0.6, "#5A3A22", segs=6, axis="X")
    elif kind == "umbrella_vendor":
        b.box(0.6, 0.45, 0.6, 0, 0.3, 0, "#8A6238")
        b.box(0.62, 0.47, 0.05, 0, 0.3, 0.6, "#B0BEC5")
        for i in range(4):
            b.cyl(0.05, 0.08, -0.2 + i * 0.13, 0.3, 0.65, ["#FF8A65", "#FFD54F", "#8D3B2B", "#FFF3E0"][i], segs=8)
        b.cyl(0.02, 2.0, 0.2, 0.45, 0.0, "#9AA0A6", segs=6)
        b.cyl(0.85, 0.35, 0.2, 0.45, 1.85, "#D93A2B", r2=0.05, segs=8)
    elif kind == "box_stack":
        b.box(0.7, 0.6, 0.4, 0, 0.35, 0, "#B08A5A")
        b.box(0.6, 0.5, 0.35, 0.05, 0.35, 0.4, "#C49A66", rz=0.15)
        b.box(0.45, 0.4, 0.3, -0.05, 0.35, 0.75, "#B08A5A", rz=-0.1)
    elif kind == "cooler":  # stacked styro boxes
        for i, (x, z) in enumerate([(-0.5, 0), (0.5, 0), (-0.5, 0.45), (0.5, 0.45), (0.0, 0.9)]):
            b.box(0.92, 0.7, 0.42, x, 0.4, z, "#F5F5F5")
            b.box(0.94, 0.72, 0.04, x, 0.4, z + 0.42, "#E3E7EA")
        b.box(0.5, 0.05, 0.12, 0, 0.03, 1.1, "#3DB5FF")
    elif kind == "wash_basin":
        b.cyl(0.04, 0.45, 0, 0.45, 0, "#8A6238", segs=6)
        b.cyl(0.38, 0.18, 0, 0.45, 0.45, "#3DB5FF", r2=0.42, segs=14)
        b.cyl(0.34, 0.02, 0, 0.45, 0.6, "#BFE6FF", segs=14)
    elif kind == "water_jug":
        b.box(0.5, 0.5, 0.5, 0, 0.45, 0, "#8A6238")
        b.cyl(0.18, 0.4, 0, 0.45, 0.5, "#7FC8FF", segs=12)
        b.cyl(0.07, 0.12, 0, 0.45, 0.9, "#3DB5FF", segs=10)
    elif kind == "radio":
        b.box(0.45, 0.2, 0.28, 0, 0.3, 0.0, "#8A5A2B")
        b.cyl(0.08, 0.02, -0.1, 0.19, 0.12, "#2B2B2B", segs=10, axis="Y")
        b.box(0.12, 0.02, 0.1, 0.12, 0.19, 0.1, "#F2B134")
        b.cyl(0.008, 0.4, 0.18, 0.3, 0.28, "#C0C6CC", segs=4)
    elif kind == "pole":
        b.cyl(0.06, 2.3, 0, -0.3, 0, "#A0A6AD", segs=8)
    elif kind == "chest":
        b.box(1.6, 0.8, 0.6, 0, 0.5, 0, "#8A5A2B")
        b.box(1.62, 0.82, 0.12, 0, 0.5, 0.6, "#6B4A2B")
        b.box(0.18, 0.04, 0.16, 0, 0.09, 0.45, "#F2B134")
    elif kind == "sofa":
        b.box(1.8, 0.8, 0.4, 0, 0.45, 0, "#C8553D")
        b.box(1.8, 0.25, 0.5, 0, 0.75, 0.4, "#A84330")
        for x in (-0.85, 0.85):
            b.box(0.2, 0.8, 0.3, x, 0.45, 0.4, "#A84330")
    elif kind == "bed":
        b.box(1.8, 1.9, 0.4, 0, 1.0, 0, "#7A4A22")
        b.box(1.7, 1.8, 0.15, 0, 1.0, 0.4, "#FFF8E7")
        b.box(1.7, 1.0, 0.08, 0, 0.6, 0.55, "#2F5FD0")
        b.box(0.6, 0.35, 0.12, -0.4, 1.7, 0.55, "#FFFFFF")
        b.box(0.6, 0.35, 0.12, 0.4, 1.7, 0.55, "#FFFFFF")
        b.box(1.8, 0.1, 0.9, 0, 1.95, 0, "#6B4A2B")
    elif kind == "wardrobe":
        b.box(1.8, 0.6, 1.9, 0, 0.35, 0, "#7A4A22")
        b.box(0.02, 0.02, 1.7, 0, 0.04, 0.1, "#3A2410")
        for x in (-0.1, 0.1):
            b.box(0.04, 0.03, 0.2, x, 0.04, 0.9, "#F2B134")
    elif kind == "ac_unit":
        b.box(0.8, 0.5, 0.55, 0, 0.3, 0, "#D8DCE0")
        b.cyl(0.18, 0.02, -0.15, 0.04, 0.27, "#9AA0A6", segs=12, axis="Y")
    elif kind == "pedestal":
        b.box(1.6, 1.4, 0.35, 0, 0.75, 0, "#E9EEF5")
        b.box(1.5, 1.3, 0.05, 0, 0.75, 0.35, "#FF3D9A")
    elif kind == "cashier":
        b.box(4.6, 0.8, 0.95, 0, 0.5, 0, "#3DB5FF")
        b.box(4.7, 0.9, 0.06, 0, 0.5, 0.95, "#FFF8E7")
        b.box(0.5, 0.4, 0.35, 1.2, 0.5, 1.0, "#2B2B2B")
    elif kind == "stop_sign":
        b.cyl(0.03, 1.6, 0, 0, 0, "#666666", segs=6)
        b.cyl(0.3, 0.03, 0, -0.03, 1.75, "#FF3B30", segs=8, axis="Y")
    elif kind == "cat":
        b.sphere(0.2, 0, 0.1, 0.18, "#E39B45", sy=1.5, sz=0.8, segs=10, rings=8)
        b.sphere(0.13, 0, -0.22, 0.32, "#E39B45", segs=10, rings=8)
        for s in (-1, 1):
            b.cyl(0.05, 0.1, s * 0.07, -0.22, 0.42, "#E39B45", r2=0.0, segs=4)
            b.sphere(0.02, s * 0.05, -0.34, 0.34, "#1B1B1B", segs=6, rings=4)


# ----------------------------------------------------------------- furniture


def furniture(b, fid):
    if fid in ("table_plastic", "table_wood"):
        top = "#D93A2B" if fid == "table_plastic" else "#8A5A2B"
        leg = "#B02E22" if fid == "table_plastic" else "#5A3A1A"
        for x in (-0.7, 0.7):
            for y in (0.3, 1.7):
                b.cyl(0.05, 0.7, x, y, 0, leg, segs=8)
        b.box(1.75, 1.75, 0.06, 0, 1.0, 0.7, top)
        b.box(1.7, 1.7, 0.03, 0, 1.0, 0.76, mix(top, "#FFFFFF", 0.12))
    elif fid == "bench_long":
        for y in (0.3, 3.7):
            b.box(0.6, 0.1, 0.45, 0, y, 0, "#7A4A22")
        b.box(0.8, 3.8, 0.08, 0, 2.0, 0.45, "#A0703C")
    elif fid == "bench_long_r1":
        for x in (-1.7, 1.7):
            b.box(0.1, 0.6, 0.45, x, 0.5, 0, "#7A4A22")
        b.box(3.8, 0.8, 0.08, 0, 0.5, 0.45, "#A0703C")
    elif fid in ("stool", "stool_low"):
        h = 0.45 if fid == "stool" else 0.3
        col = "#2F5FD0" if fid == "stool" else "#3E9B4F"
        b.cyl(0.2, h, 0, 0.5, 0, col, r2=0.17, segs=12)
        b.cyl(0.21, 0.04, 0, 0.5, h, mix(col, "#FFFFFF", 0.2), segs=12)
    elif fid == "monobloc":
        for x in (-0.18, 0.18):
            for y in (0.32, 0.68):
                b.cyl(0.025, 0.42, x, y, 0, "#F2F2F2", segs=6)
        b.box(0.45, 0.42, 0.05, 0, 0.5, 0.42, "#FFFFFF")
        b.box(0.45, 0.05, 0.45, 0, 0.72, 0.45, "#F5F5F5")
    elif fid == "decor_radio":
        prop(b, "radio")
    elif fid == "decor_plant":
        b.cyl(0.2, 0.35, 0, 0.5, 0, "#C8553D", r2=0.25, segs=10)
        for i in range(7):
            a = i * 0.9
            b.sphere(0.13, math.cos(a) * 0.12, 0.5 + math.sin(a) * 0.12, 0.5 + (i % 3) * 0.12, "#3E7C4F", segs=8, rings=6)
    elif fid == "decor_jug":
        prop(b, "water_jug")
    elif fid == "decor_parol":
        b.cyl(0.03, 1.4, 0, 0.5, 0, "#5A3A22", segs=6)
        for i in range(5):
            a = i * 2 * math.pi / 5
            b.cyl(0.08, 0.3, 0, 0.5, 1.55, "#F2B134", r2=0.0, segs=4, pivot=(0, 0.5, 1.55), ry=a)
        b.sphere(0.12, 0, 0.5, 1.55, "#FFE7A6", segs=10, rings=8)
    elif fid == "decor_videoke":
        b.box(0.7, 0.5, 1.1, 0, 0.5, 0, "#2B2B2B")
        b.box(0.6, 0.02, 0.4, 0, 0.24, 0.6, "#FF3D9A")
        b.box(0.5, 0.02, 0.2, 0, 0.24, 0.25, "#3DB5FF")
    elif fid.startswith("counter_"):
        skin = fid[len("counter_"):]
        body = {"basic": "#B98B5E", "tile": "#3DB5FF", "steel": "#C0C6CC", "narra": "#7A4A22"}[skin]
        top = {"basic": "#D9B17E", "tile": "#FFF8E7", "steel": "#E3E7EA", "narra": "#A0703C"}[skin]
        b.box(0.9, 1.0, 0.85, 0, 0.5, 0, body)
        b.box(0.98, 1.0, 0.06, 0, 0.5, 0.85, top)
        if skin == "tile":
            for k in range(3):
                b.box(0.92, 0.02, 0.2, 0, 0.0, 0.1 + k * 0.25, "#2F5FD0")
    else:
        appliance(b, fid)


def appliance(b, fid):
    fam, tier = fid.split("_")
    trim = {"basic": "#7A7F87", "standard": "#C0C6CC", "deluxe": "#F2B134"}[tier]
    s = {"basic": 0.85, "standard": 0.95, "deluxe": 1.05}[tier]
    if fam == "grill":
        if tier == "basic":  # half-drum ihawan
            for x in (-0.3, 0.3):
                b.cyl(0.03, 0.55, x, 0.5, 0, "#3A3A3A", segs=6)
            b.cyl(0.3, 0.8, -0.4, 0.5, 0.75, "#4A4A4A", segs=12, axis="X")
        else:
            b.box(0.85 * s, 0.7 * s, 0.7, 0, 0.5, 0, "#3A3A3A")
            b.box(0.9 * s, 0.75 * s, 0.05, 0, 0.5, 0.7, trim)
        b.box(0.7 * s, 0.55 * s, 0.03, 0, 0.5, 0.88 if tier == "basic" else 0.75, "#FF6E2E")
        for i in range(5):
            b.cyl(0.012, 0.6 * s, -0.3 * s, 0.32 + i * 0.09 * s, 0.92 if tier == "basic" else 0.8, "#D7B98E", segs=4, axis="X")
            b.sphere(0.04, 0, 0.32 + i * 0.09 * s, 0.94 if tier == "basic" else 0.82, "#8D3B2B", sx=3, segs=6, rings=4)
        if tier == "deluxe":
            b.box(0.95, 0.08, 0.5, 0, 0.88, 0.75, "#2B2B2B")
    elif fam == "kawali":
        b.box(0.7 * s, 0.6 * s, 0.6, 0, 0.5, 0, "#3B3B3B")
        b.box(0.74 * s, 0.64 * s, 0.04, 0, 0.5, 0.6, trim)
        n = {"basic": 1, "standard": 2, "deluxe": 3}[tier]
        for k in range(n):
            x = (k - (n - 1) / 2) * 0.28
            b.sphere(0.26 if n == 1 else 0.17, x, 0.5, 0.78, "#2B2B2B", sz=0.45, segs=12, rings=8)
            b.cyl(0.22 if n == 1 else 0.14, 0.02, x, 0.5, 0.74, "#E8B04A", segs=12)
    elif fam == "kaldero":
        b.box(0.7 * s, 0.6 * s, 0.45, 0, 0.5, 0, "#3B3B3B")
        b.box(0.74 * s, 0.64 * s, 0.04, 0, 0.5, 0.45, trim)
        b.cyl(0.28 * s, 0.4, 0, 0.5, 0.49, "#8C8C8C", segs=14)
        b.cyl(0.29 * s, 0.05, 0, 0.5, 0.89, trim, segs=14)
        b.sphere(0.05, 0, 0.5, 0.97, "#2B2B2B", segs=8, rings=6)
    elif fam == "steamer":
        b.cyl(0.3 * s, 0.35, 0, 0.5, 0, "#8C8C8C", segs=14)
        levels = {"basic": 2, "standard": 3, "deluxe": 4}[tier]
        for k in range(levels):
            b.cyl(0.32 * s, 0.16, 0, 0.5, 0.35 + k * 0.17, "#C9A66B", segs=14)
            b.cyl(0.33 * s, 0.02, 0, 0.5, 0.35 + k * 0.17 + 0.14, trim, segs=14)
        b.cyl(0.3 * s, 0.08, 0, 0.5, 0.35 + levels * 0.17, "#C9A66B", r2=0.1, segs=14)
    elif fam == "chiller":
        h = {"basic": 0.6, "standard": 1.0, "deluxe": 1.4}[tier]
        b.box(0.8 * s, 0.65, h, 0, 0.5, 0, "#4FA3D9" if tier == "basic" else "#E3E7EA")
        b.box(0.7 * s, 0.03, h - 0.15, 0, 0.17, 0.08, "#BFE6FF")
        b.box(0.82 * s, 0.67, 0.05, 0, 0.5, h, trim)
        for k in range(3):
            b.cyl(0.05, 0.16, -0.2 + k * 0.2, 0.3, 0.12, ["#FFF8E7", "#7CB342", "#FFB300"][k], segs=8)


# ----------------------------------------------------------------- sprite list

SPRITES = []  # (key, builder fn)


def add(key, fn):
    if ONLY and not key.startswith(ONLY):
        return
    SPRITES.append((key, fn))


for v in range(24):
    skin = SKINS[v // 8]
    shirt, pants, hair, style = OUTFITS[v % 8]
    for d in (0, 2, 3):
        for f in (0, 1, 2):
            add(f"char_{v}_{d}_{f}", lambda b, skin=skin, shirt=shirt, pants=pants, hair=hair, style=style, d=d, f=f: character(b, skin, shirt, pants, hair, style, d, f))
for name, col in APRONS.items():
    for d in (0, 2, 3):
        for f in (0, 1, 2):
            add(f"player_{name}_{d}_{f}", lambda b, col=col, d=d, f=f: character(b, "#C68E62", "#FFFFFF", "#2B3A55", "#1B1B1B", 0, d, f, apron=col))
for name, col in TENTS.items():
    add(f"tent_{name}_single", lambda b, col=col: tent(b, col, 3.4))
    add(f"tent_{name}_double", lambda b, col=col: tent(b, col, 6.4))
CATS = ["Meat", "Seafood", "Vegetables", "Rice and Grains", "Condiments", "Dairy and Eggs", "Fruits", "Street Snacks", "Pungko-pungko Supplies", "Barbecue", "Lechon", "clothes", "shoes", "bags", "toys", "phones"]


def slug(s):
    out = "".join(ch.lower() if ch.isalnum() else "_" for ch in s)
    while "__" in out:
        out = out.replace("__", "_")
    return out.strip("_")


for c in CATS:
    add(f"stall_{slug(c)}", lambda b, c=c: stall(b, c))
add("tarp_pile", tarp_pile)
for s in range(4):
    add(f"veh_jeepney_{s}", lambda b, s=s: jeepney(b, s))
for i, col in enumerate(["#B0BEC5", "#263238", "#C62828"]):
    add(f"veh_sedan_{i}", lambda b, col=col: sedan(b, col))
for i, col in enumerate(["#F5F5F5", "#E3E7EA"]):
    add(f"veh_van_{i}", lambda b, col=col: van(b, col))
for i, col in enumerate(["#D93A2B", "#2F5FD0", "#3E9B4F"]):
    for r in (1, 2):
        add(f"veh_motorbike_{i}_{r}", lambda b, col=col, r=r: motorbike(b, col, r))
for i, col in enumerate(["#2F5FD0", "#D93A2B"]):
    add(f"veh_tricycle_{i}", lambda b, col=col: tricycle(b, col))
for k in ["street_lamp", "traffic_light", "bus_stop", "obelisk", "arch", "hand_cart", "umbrella_vendor", "box_stack", "cooler", "wash_basin", "water_jug", "radio", "pole", "chest", "sofa", "bed", "wardrobe", "ac_unit", "pedestal", "cashier", "stop_sign", "cat"]:
    add(f"prop_{k}", lambda b, k=k: prop(b, k))
FURN = ["table_plastic", "table_wood", "bench_long", "bench_long_r1", "stool", "stool_low", "monobloc", "decor_radio", "decor_plant", "decor_jug", "decor_parol", "decor_videoke"]
for fam in ["grill", "kawali", "kaldero", "steamer", "chiller"]:
    for tier in ["basic", "standard", "deluxe"]:
        FURN.append(f"{fam}_{tier}")
for fid in FURN:
    add(f"furn_{fid}", lambda b, fid=fid: furniture(b, fid))
for skin in ["basic", "tile", "steel", "narra"]:
    add(f"counter_{skin}", lambda b, skin=skin: furniture(b, f"counter_{skin}"))

# ----------------------------------------------------------------- build + pack


def reset_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)


def build_all():
    built = []
    for key, fn in SPRITES:
        b = Builder()
        fn(b)
        bm = b.bm
        # Oblique 3/4 projection baked into the geometry.
        for v in bm.verts:
            v.co.y += K * v.co.z
        xs = [v.co.x for v in bm.verts]
        ys = [v.co.y for v in bm.verts]
        minx, maxx, miny, maxy = min(xs), max(xs), min(ys), max(ys)
        w = math.ceil((maxx - minx + 2 * PAD) * PPM)
        h = math.ceil((maxy - miny + 2 * PAD) * PPM)
        ax = (-minx + PAD) * PPM
        ay = (maxy + PAD) * PPM
        built.append({"key": key, "b": b, "w": w, "h": h, "ax": ax, "ay": ay})
    return built


def pack(items):
    """Shelf packing into SHEET x SHEET pages, tallest first."""
    items.sort(key=lambda it: (-it["h"], -it["w"]))
    sheet, x, y, shelf = 0, 0, 0, 0
    for it in items:
        if x + it["w"] > SHEET:
            x, y, shelf = 0, y + shelf + 2, 0
        if y + it["h"] > SHEET:
            sheet, x, y, shelf = sheet + 1, 0, 0, 0
        it["s"], it["x"], it["y"] = sheet, x, y
        x += it["w"] + 2
        shelf = max(shelf, it["h"])
    return sheet + 1


def setup_render(scene):
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_percentage = 100
    scene.display.render_aa = "16"
    sh = scene.display.shading
    sh.light = "STUDIO"
    sh.color_type = "MATERIAL"
    sh.show_cavity = True
    sh.cavity_type = "BOTH"
    sh.cavity_ridge_factor = 0.6
    sh.cavity_valley_factor = 1.0
    sh.show_object_outline = True
    sh.object_outline_color = (0.05, 0.05, 0.08)
    sh.show_shadows = False
    sh.show_specular_highlight = False
    try:
        scene.view_settings.view_transform = "Standard"
    except TypeError:
        pass


def main():
    os.makedirs(OUT, exist_ok=True)
    t0 = time.time()
    reset_scene()
    scene = bpy.context.scene
    setup_render(scene)
    items = build_all()
    n_sheets = pack(items)
    frames = {}
    cols = {}
    for it in items:
        s = it["s"]
        coll = cols.get(s)
        if coll is None:
            coll = bpy.data.collections.new(f"sheet{s}")
            scene.collection.children.link(coll)
            cols[s] = coll
        # Sheet s lives at world x offset s*100 m. Pixel (px,py) -> world (px/PPM, -py/PPM).
        ox = s * 100 + (it["x"] + it["ax"]) / PPM
        oy = -(it["y"] + it["ay"]) / PPM
        bm = it["b"].bm
        for v in bm.verts:
            v.co.x += ox
            v.co.y += oy
            v.co.z -= 50  # keep everything below the camera
        me = bpy.data.meshes.new(it["key"])
        bm.to_mesh(me)
        bm.free()
        for col in it["b"].colors:
            me.materials.append(material(col))
        ob = bpy.data.objects.new(it["key"], me)
        coll.objects.link(ob)
        frames[it["key"]] = {"s": s, "x": it["x"], "y": it["y"], "w": it["w"], "h": it["h"], "ax": round(it["ax"], 2), "ay": round(it["ay"], 2)}
    cam_data = bpy.data.cameras.new("SheetCam")
    cam_data.type = "ORTHO"
    cam = bpy.data.objects.new("SheetCam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    sheets = []
    for s in range(n_sheets):
        used_h = max(it["y"] + it["h"] for it in items if it["s"] == s)
        H = min(SHEET, int(math.ceil(used_h / 4) * 4))
        W = SHEET
        for i, c in cols.items():
            c.hide_render = i != s
        scene.render.resolution_x = W
        scene.render.resolution_y = H
        cam_data.ortho_scale = max(W, H) / PPM
        cam.location = (s * 100 + W / PPM / 2, -H / PPM / 2, 10)
        cam.rotation_euler = (0, 0, 0)
        cam_data.clip_start = 0.1
        cam_data.clip_end = 200
        name = f"sheet{s}.png"
        scene.render.filepath = os.path.join(OUT, name)
        bpy.ops.render.render(write_still=True)
        sheets.append(name)
    atlas = {"ppm": PPM, "k": K, "sheets": sheets, "frames": frames, "generator": "tools/blender/build_sprites.py", "blender": bpy.app.version_string}
    with open(os.path.join(OUT, "atlas.json"), "w") as fh:
        json.dump(atlas, fh, separators=(",", ":"))
    tris = sum(sum(len(p.vertices) - 2 for p in ob.data.polygons) for ob in bpy.data.objects if ob.type == "MESH")
    print("@@JSON@@" + json.dumps({"sprites": len(frames), "sheets": sheets, "tris": tris, "seconds": round(time.time() - t0, 1), "out": OUT}))



if __name__ == "__main__":
    main()
