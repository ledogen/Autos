"""
Expedition load (ASSET-94, DEC-532): the boss run's bed load. A blue tarp drawn over the front half of the bed,
draped over a pile of crates, a duffel and a bedroll, two straps over it; behind it, near the tailgate, a crate
pile: a long crate with a small one on top, two jerry cans, a wooden crate carrying a spool of det cord, and the
crew's red magazine box with an orange explosives placard; two straps over the tailgate pair.

Built for: Blender 5.2, headless only:  Blender -b --python-exit-code 1 --python <this file>
Targets: assets/models/expedition-load.glb  ·  source: assets/models/src/expedition-load.blend
Style brief: .planning/research/ART-STYLE.md  ·  Mechanics: .planning/research/ASSETS.md

Authored in BED coordinates, so it fits the truck by construction: x across (bed walls at ±0.70), Blender
Y = −(distance back from the bed's front wall) (so +Y = forward = glTF −Z), z up from the rib crests. Every
bed number is data/vehicle-models.js `bed` (floorY 0.077 is z = 0 here). The loader (main.js _loadFreight with
`floorSeated`) puts the bbox's bottom on the ribs and its front 2 cm behind the front wall; the load already
sits around the wheelhouses in its own geometry. Nothing hidden under the tarp is modelled: the tarp's shape
is solved over SUPPORT shapes (a membrane with gravity, below), which costs no triangles.

Materials (all fixed, no recolour hook): Tarp, CrateWood, CrateBatten, MagRed, MagSteel, Steel, JerryGreen, CordOrange,
Rope, Strap. Tarp and Strap are double-sided (the tarp's hem and the straps are single sheets).
"""
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

OUT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # this checkout's assets/models
OUT_BLEND = f"{OUT_DIR}/src/expedition-load.blend"
NAME = "expedition-load"

MATS = {   # name: (linear rgba, roughness)
    "Tarp":        ((0.025, 0.10, 0.30, 1), 0.92),
    "CrateWood":   ((0.40, 0.27, 0.14, 1), 0.85),
    "CrateBatten": ((0.20, 0.12, 0.06, 1), 0.85),
    "MagRed":      ((0.42, 0.025, 0.018, 1), 0.55),
    "MagSteel":    ((0.26, 0.27, 0.28, 1), 0.5),
    "Steel":       ((0.07, 0.07, 0.08, 1), 0.45),
    "JerryGreen":  ((0.07, 0.11, 0.035, 1), 0.6),
    "CordOrange":  ((0.80, 0.22, 0.015, 1), 0.7),
    "Rope":        ((0.48, 0.38, 0.22, 1), 0.95),
    "Strap":       ((0.55, 0.36, 0.01, 1), 0.6),
}
DOUBLE_SIDED = {"Tarp", "Strap"}

# ── the bed (data/vehicle-models.js bed, relative to the rib crests and the front wall) ──
BED_HALF_W = 0.70                       # innerHalfW: strap tie-downs at the wall, on the floor
WH_HALF_W = 0.545                       # wheelhouseHalfW
WH_TOP = 0.284 - 0.077                  # wheelhouseY − floorY = 0.207
WH_D0, WH_D1 = 1.0975 - 0.605, 2.0375 - 0.605   # archZ0/1 − frontZ: 0.4925 .. 1.4325 back from the wall
BED_LEN = 2.4405 - 0.605                # tailZ − frontZ = 1.835
ANCHORS = [(-BED_HALF_W, 0.0), (BED_HALF_W, 0.0)]


def get_material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    col, rough = MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = col; p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = 0.0
    m.diffuse_color = col; m.roughness = rough; m.use_backface_culling = name not in DOUBLE_SIDED
    return m


def D(d):
    """Bed distance back from the front wall → Blender Y."""
    return -d


class Builder:
    def __init__(self):
        self.bm = bmesh.new(); self.slots = list(MATS)

    def face(self, pts, mat):
        f = self.bm.faces.new([self.bm.verts.new(Vector(p)) for p in pts])
        f.material_index = self.slots.index(mat); f.smooth = False
        return f

    def box(self, lo, hi, mat, xform=Matrix.Identity(4), skip=(), mats=None):
        """Axis box in a local frame, outward-wound; `skip` drops hidden faces."""
        x0, y0, z0 = lo; x1, y1, z1 = hi
        c = [xform @ Vector(p) for p in [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
                                         (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]]
        q = {"-z": (0, 3, 2, 1), "+z": (4, 5, 6, 7), "-y": (0, 1, 5, 4), "+x": (1, 2, 6, 5), "+y": (2, 3, 7, 6), "-x": (3, 0, 4, 7)}
        for k, a in q.items():
            if k not in skip:
                self.face([c[i] for i in a], (mats or {}).get(k, mat))

    def bar(self, p0, p1, w, mat, caps=True, up=None):
        """Square bar p0→p1; `up` fixes the cross-section's orientation (a flat brace lies on its face)."""
        p0, p1 = Vector(p0), Vector(p1)
        ax = (p1 - p0).normalized()
        ref = Vector(up) if up else (Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((0, 1, 0)))
        u = ax.cross(ref).normalized(); v = ax.cross(u).normalized()
        if isinstance(w, tuple):
            wu, wv = w
        else:
            wu = wv = w
        ring = lambda c: [c + u * wu / 2 + v * wv / 2, c - u * wu / 2 + v * wv / 2, c - u * wu / 2 - v * wv / 2, c + u * wu / 2 - v * wv / 2]
        a, t = ring(p0), ring(p1)
        for k in range(4):
            j = (k + 1) % 4
            self.face([a[k], a[j], t[j], t[k]], mat)
        if caps:
            self.face(list(reversed(a)), mat); self.face(t, mat)

    def lathe(self, profile, seg, mats, xform=Matrix.Identity(4), phase=0.0):
        """profile: (radius, z) bottom→top about local z; mats: one per span. Caps both ends."""
        if isinstance(mats, str):
            mats = [mats] * (len(profile) - 1)
        ang = [2 * math.pi * k / seg + phase for k in range(seg)]
        pt = lambda r, z, k: xform @ Vector((r * math.cos(ang[k]), r * math.sin(ang[k]), z))
        for s, ((ra, za), (rb, zb)) in enumerate(zip(profile, profile[1:])):
            for k in range(seg):
                j = (k + 1) % seg
                self.face([pt(ra, za, k), pt(ra, za, j), pt(rb, zb, j), pt(rb, zb, k)], mats[s])
        if profile[0][0] > 0:
            self.face([pt(profile[0][0], profile[0][1], k) for k in reversed(range(seg))], mats[0])
        if profile[-1][0] > 0:
            self.face([pt(profile[-1][0], profile[-1][1], k) for k in range(seg)], mats[-1])

    def finish(self, name):
        bm = self.bm
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        for s in self.slots:
            me.materials.append(get_material(s))
        for p in me.polygons:
            p.use_smooth = False
        ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
        return ob


def place(x, d, z=0.0, yaw=0.0):
    """Local frame → bed: origin at bed (x, d, z), turned `yaw` degrees about z."""
    return Matrix.Translation((x, D(d), z)) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')


# ── pieces ───────────────────────────────────────────────────────────────────────────────────────
def crate(b, W, L, H, xf, brace=True, handles=True):
    """A nailed wooden crate, local x 0..W, y 0..L (L runs along local −y, i.e. rearward), z 0..H: a framed box with
    edge battens on every side, a diagonal brace on each long side, two lid cleats, plank seams, rope end handles.
    Returns the lid's top z (the cleats)."""
    t, bw = 0.014, 0.045                        # batten thickness (proud) and width
    b.box((0, -L, 0), (W, 0, H), "CrateWood", xform=xf, skip=("-z",))
    # plank seams: thin dark strips 2 mm proud, three planks a side
    for k in (1, 2):
        z = H * k / 3
        b.box((bw, -L - 0.002, z - 0.004), (W - bw, -L, z + 0.004), "CrateBatten", xform=xf, skip=("+y",))
        b.box((bw, 0, z - 0.004), (W - bw, 0.002, z + 0.004), "CrateBatten", xform=xf, skip=("-y",))
        b.box((-0.002, -L + bw, z - 0.004), (0, -bw, z + 0.004), "CrateBatten", xform=xf, skip=("+x",))
        b.box((W, -L + bw, z - 0.004), (W + 0.002, -bw, z + 0.004), "CrateBatten", xform=xf, skip=("-x",))
    for k in range(1, 4):                      # lid plank seams along the crate's length
        x = W * k / 4
        b.box((x - 0.004, -L + 0.01, H), (x + 0.004, -0.01, H + 0.002), "CrateBatten", xform=xf, skip=("-z",))
    # frame battens on the two long faces (±x) and the two ends (±y)
    for x0, x1, sk in ((-t, 0, "+x"), (W, W + t, "-x")):
        for y0, y1 in ((-L, -L + bw), (-bw, 0)):
            b.box((x0, y0, 0), (x1, y1, H), "CrateBatten", xform=xf, skip=(sk, "-z"))
        for z0, z1 in ((0, bw), (H - bw, H)):
            b.box((x0, -L + bw, z0), (x1, -bw, z1), "CrateBatten", xform=xf, skip=(sk, "-y", "+y"))
        if brace:
            xm = (x0 + x1) / 2
            b.bar(xf @ Vector((xm, -L + bw, bw)), xf @ Vector((xm, -bw, H - bw)), (bw * 0.9, t), "CrateBatten", caps=False,
                  up=(xf.to_3x3() @ Vector((1, 0, 0))))
    for y0, y1, sk in ((-L - t, -L, "+y"), (0, t, "-y")):
        for z0, z1 in ((0, bw), (H - bw, H)):
            b.box((-t, y0, z0), (W + t, y1, z1), "CrateBatten", xform=xf, skip=(sk,))
        if handles:                            # rope loop through two holes
            yy = y0 if sk == "+y" else y1
            s = -1 if sk == "+y" else 1
            hz = H * 0.62
            p = [(W / 2 - 0.08, yy, hz), (W / 2 - 0.07, yy + s * 0.035, hz - 0.03), (W / 2 + 0.07, yy + s * 0.035, hz - 0.03), (W / 2 + 0.08, yy, hz)]
            for a, c in zip(p, p[1:]):
                b.bar(xf @ Vector(a), xf @ Vector(c), 0.016, "Rope")
    for y in (-L + 0.06, -0.06):                # lid cleats across the short way
        b.box((-t, y - bw / 2, H), (W + t, y + bw / 2, H + t), "CrateBatten", xform=xf, skip=("-z",))
    return H + t


MAG_H = 0.40   # the day box's height: its lid and top placard show over the 0.413 m rail from the chase camera


def magazine_box(b, W, L, H, xf):
    """The crew's day box: galvanised steel, a red lid, a deeper lid with a dark lip, two hinges at the front, a hasp and padlock
    at the back (it opens toward the tailgate), end handles, and an orange explosives placard (a diamond) on
    the tailgate face, the right side and the lid. Local x 0..W, y 0..−L."""
    LID = 0.07
    b.box((0, -L, 0), (W, 0, H - LID), "MagSteel", xform=xf, skip=("-z",))
    b.box((-0.012, -L - 0.012, H - LID), (W + 0.012, 0.012, H), "MagRed", xform=xf)
    b.box((-0.014, -L - 0.014, H - LID), (W + 0.014, 0.014, H - LID + 0.012), "Steel", xform=xf)
    for x in (0.12, W - 0.12):                  # hinges, front
        b.box((x - 0.04, 0.012, H - LID - 0.05), (x + 0.04, 0.022, H - 0.01), "Steel", xform=xf, skip=("-y",))
    xm = W / 2                                   # hasp + padlock, back
    b.box((xm - 0.03, -L - 0.024, H - LID - 0.06), (xm + 0.03, -L - 0.012, H - 0.015), "Steel", xform=xf, skip=("+y",))
    b.box((xm - 0.025, -L - 0.05, H - LID - 0.11), (xm + 0.025, -L - 0.024, H - LID - 0.05), "Steel", xform=xf, skip=("+y",))
    for sx, x0, x1 in ((-1, -0.03, 0), (1, W, W + 0.03)):   # end handles
        xh = x0 if sx < 0 else x1
        b.bar(xf @ Vector((xh, -L / 2 - 0.09, H * 0.55)), xf @ Vector((xh, -L / 2 + 0.09, H * 0.55)), 0.018, "Steel")
        for yy in (-L / 2 - 0.09, -L / 2 + 0.09):
            b.bar(xf @ Vector((xh, yy, H * 0.55)), xf @ Vector((0 if sx < 0 else W, yy, H * 0.55)), 0.014, "Steel", caps=False)
    # 1.1 explosives placard, 0.18 m on a side, turned 45°: on the tailgate face (−y) and the right side (+x)
    r = 0.18 / math.sqrt(2); zc = (H - LID) / 2 + 0.005
    top = [xf @ Vector((W / 2 + r * math.cos(a * math.pi / 2), -L / 2 + r * math.sin(a * math.pi / 2), H + 0.003)) for a in range(4)]
    b.face(top, "CordOrange")                   # and on the lid, for the camera behind the truck
    for kind in ("back", "side"):
        pts = []
        for a in range(4):
            u, v = r * math.cos(a * math.pi / 2), r * math.sin(a * math.pi / 2)
            if kind == "back":
                pts.append(xf @ Vector((W * 0.35 - u, -L - 0.003, zc + v)))
            else:
                pts.append(xf @ Vector((W + 0.003, -L / 2 - u, zc + v)))
        b.face(list(reversed(pts)), "CordOrange")


def jerry_can(b, xf):
    """A 20 L jerry can standing: 0.165 thick (local x), 0.345 long (local −y), 0.47 tall, chamfered profile,
    the stamped X on both big faces, three top handles, a spout at the front corner."""
    T, L, H, c = 0.165, 0.345, 0.47, 0.03
    prof = [(0, 0), (L, 0), (L, H - c), (L - c, H), (c, H), (0, H - c)]     # (back-along-y, z), CCW seen from +x
    prof = [(-y, z) for y, z in prof]
    for (y0, z0), (y1, z1) in zip(prof, prof[1:] + prof[:1]):
        if z0 == 0 and z1 == 0:
            continue                            # bottom: on the floor
        b.face([xf @ Vector((0, y1, z1)), xf @ Vector((0, y0, z0)), xf @ Vector((T, y0, z0)), xf @ Vector((T, y1, z1))], "JerryGreen")
    b.face([xf @ Vector((T, y, z)) for y, z in reversed(prof)], "JerryGreen")
    b.face([xf @ Vector((0, y, z)) for y, z in prof], "JerryGreen")
    for x, s in ((-0.005, -1), (T + 0.005, 1)):  # the X stamp, proud
        for (ya, za), (yb, zb) in (((-0.05, 0.06), (-L + 0.05, H - 0.07)), ((-L + 0.05, 0.06), (-0.05, H - 0.07))):
            b.bar(xf @ Vector((x - s * 0.004, ya, za)), xf @ Vector((x - s * 0.004, yb, zb)), (0.025, 0.012), "JerryGreen", caps=False,
                  up=(xf.to_3x3() @ Vector((1, 0, 0))))
    for k in range(3):                          # handles along the top
        xk = T * (k + 1) / 4
        y0, y1 = -0.08, -0.25
        b.bar(xf @ Vector((xk, y0, H)), xf @ Vector((xk, y0, H + 0.05)), 0.016, "JerryGreen", caps=False)
        b.bar(xf @ Vector((xk, y1, H)), xf @ Vector((xk, y1, H + 0.05)), 0.016, "JerryGreen", caps=False)
        b.bar(xf @ Vector((xk, y0 + 0.008, H + 0.05)), xf @ Vector((xk, y1 - 0.008, H + 0.05)), 0.02, "JerryGreen")
    sp = xf @ Matrix.Translation((T / 2, -L + 0.045, H - 0.02)) @ Matrix.Rotation(math.radians(-35), 4, 'X')
    b.lathe([(0.025, 0), (0.025, 0.05), (0.03, 0.05), (0.03, 0.075)], 8, "Steel", xform=sp)


def spool(b, xf):
    """A spool of orange detonating cord lying flat: wooden flanges, the cord wound between them."""
    b.lathe([(0.15, 0), (0.15, 0.02), (0.125, 0.02), (0.125, 0.105), (0.15, 0.105), (0.15, 0.125), (0.035, 0.125)], 16,
            ["CrateBatten", "CrateBatten", "CordOrange", "CrateBatten", "CrateBatten", "CrateBatten"], xform=xf, phase=0.2)
    # a loose tail of cord off the reel, down the crate's side
    p = [xf @ Vector(v) for v in [(0.12, -0.07, 0.07), (0.17, -0.10, 0.06), (0.21, -0.12, 0.0)]]
    for a, c in zip(p, p[1:]):
        b.bar(a, c, 0.012, "CordOrange", caps=False)


# ── the tarp: a membrane solved over support shapes ──────────────────────────────────────────────
# Under the tarp (none of it modelled: the tarp's shape says it). Bed frame: (x0, x1, d0, d1, top, yaw°).
UNDER_BOXES = [
    (-0.58, -0.10, 0.05, 0.44, 0.50, 4),     # a tall crate against the front wall, left, 10 cm off the wall
    (-0.50, -0.20, 0.10, 0.34, 0.68, -7),    # a case stacked on it, turned
    (0.02, 0.56, 0.06, 0.42, 0.36, -3),      # a lower crate, right
    (-0.44, 0.06, 0.56, 0.90, 0.30, 5),      # a crate between the wheelhouses
]
UNDER_LUMPS = [   # ellipsoids (cx, cd, cz, rx, rd, rz): the duffel on the right crate
    (0.29, 0.24, 0.37, 0.26, 0.14, 0.16),
]
UNDER_ROLLS = [   # cylinders across the bed (x0, x1, cd, r, z0): a bedroll on the floor
    (0.10, 0.50, 0.84, 0.10, 0.0),
]
UNDER_DRUMS = [   # upright cylinders (cx, cd, r, top): a bucket of stemming plugs
    (0.36, 0.61, 0.12, 0.40),
]
TARP_X = (-0.69, 0.69)
TARP_D = (0.025, 0.96)
NX, ND = 30, 20


def support(x, d):
    z = 0.006                                    # the floor (rib crests) + clearance
    if abs(x) > WH_HALF_W - 0.01 and WH_D0 - 0.01 < d < WH_D1:
        z = max(z, WH_TOP + 0.008)
    for x0, x1, d0, d1, top, yaw in UNDER_BOXES:
        cx, cd = (x0 + x1) / 2, (d0 + d1) / 2
        a = math.radians(yaw); u = (x - cx) * math.cos(a) + (d - cd) * math.sin(a); v = -(x - cx) * math.sin(a) + (d - cd) * math.cos(a)
        e = min((x1 - x0) / 2 - abs(u), (d1 - d0) / 2 - abs(v))   # distance in from the nearest side
        if e >= 0:
            z = max(z, top + 0.01 - 0.6 * max(0.0, 0.035 - e) ** 1.0)   # cloth rounds over the edge, ~2 cm
    for cx, cd, r, top in UNDER_DRUMS:
        if math.hypot(x - cx, d - cd) <= r:
            z = max(z, top + 0.01)
    for cx, cd, cz, rx, rd, rz in UNDER_LUMPS:
        q = 1 - ((x - cx) / rx) ** 2 - ((d - cd) / rd) ** 2
        if q > 0:
            z = max(z, cz + rz * math.sqrt(q) + 0.005)
    for x0, x1, cd, r, z0 in UNDER_ROLLS:
        if x0 <= x <= x1 and abs(d - cd) < r:
            z = max(z, z0 + r + math.sqrt(r * r - (d - cd) ** 2) + 0.005)
    return z


def solve_tarp():
    """Heights C on an NX×ND grid: the edges are tucked down (C = support), inside the cloth satisfies
    T·∇²C = q (its weight) wherever it is off the pile, and C ≥ support everywhere (it cannot pass through).
    Projected Gauss–Seidel; q gives ~5 cm of sag over a 0.3 m span (q·L²/8). Then low folds where it hangs free."""
    xs = [TARP_X[0] + (TARP_X[1] - TARP_X[0]) * i / NX for i in range(NX + 1)]
    ds = [TARP_D[0] + (TARP_D[1] - TARP_D[0]) * j / ND for j in range(ND + 1)]
    hx, hd = xs[1] - xs[0], ds[1] - ds[0]
    S = [[support(x, d) for d in ds] for x in xs]
    C = [row[:] for row in S]
    q = 4.5
    for _ in range(1500):
        for i in range(1, NX):
            for j in range(1, ND):
                m = ((C[i - 1][j] + C[i + 1][j]) / hx ** 2 + (C[i][j - 1] + C[i][j + 1]) / hd ** 2 - q) / (2 / hx ** 2 + 2 / hd ** 2)
                C[i][j] = max(S[i][j], m)
    # folds: where the cloth hangs free, a few long shallow ripples (flat shading turns them into bands)
    for i in range(1, NX):
        for j in range(1, ND):
            free = min(1.0, (C[i][j] - S[i][j]) / 0.05)
            if free > 0:
                x, d = xs[i], ds[j]
                w = 0.016 * math.sin(x * 21 + d * 8) + 0.011 * math.sin(d * 27 - x * 9 + 1.3)
                C[i][j] = max(S[i][j], C[i][j] + w * free)
    return xs, ds, C


def tarp(b):
    xs, ds, C = solve_tarp()
    P = lambda i, j: (xs[i], D(ds[j]), C[i][j])
    for i in range(NX):
        for j in range(ND):
            a, bb, c, dd = P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)
            # wound to face up (+z): x right, Blender y = −d, so (i,j)→(i+1,j)→(i+1,j+1) turns clockwise seen
            # from above; reverse it. Split each quad on the diagonal that follows the ridge (smaller height jump).
            if abs(C[i][j] - C[i + 1][j + 1]) <= abs(C[i + 1][j] - C[i][j + 1]):
                b.face([a, c, bb], "Tarp"); b.face([a, dd, c], "Tarp")
            else:
                b.face([a, dd, bb], "Tarp"); b.face([bb, dd, c], "Tarp")
    # grommets along the rear hem: small dark tabs
    for i in range(2, NX - 1, 4):
        x = xs[i]; z = C[i][ND]
        b.box((x - 0.012, D(ds[ND]) - 0.004, z), (x + 0.012, D(ds[ND]) + 0.004, z + 0.03), "Steel", skip=("-z",))

    def height(x, d):
        fi = (x - xs[0]) / (xs[1] - xs[0]); fj = (d - ds[0]) / (ds[1] - ds[0])
        i = min(NX - 1, max(0, int(fi))); j = min(ND - 1, max(0, int(fj))); u, v = fi - i, fj - j
        return (C[i][j] * (1 - u) * (1 - v) + C[i + 1][j] * u * (1 - v) + C[i][j + 1] * (1 - u) * v + C[i + 1][j + 1] * u * v)
    return height


# ── straps ───────────────────────────────────────────────────────────────────────────────────────
def _upper_hull(P):
    """Upper convex hull of 2D points, left to right — the path a tensioned strap takes."""
    P = sorted(set((round(a, 5), round(c, 5)) for a, c in P))
    def cross(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    hull = []
    for p in reversed(P):
        while len(hull) >= 2 and cross(hull[-2], hull[-1], p) <= 0:
            hull.pop()
        hull.append(p)
    return hull[::-1]


def strap(b, pts, d, w=0.035):
    """Double-sided ribbon across the bed at distance d: the upper hull of the section points + the floor
    tie-downs at the bed walls, 4 mm proud of what it rides on."""
    path = _upper_hull([(x, z + 0.004) for x, z in pts] + ANCHORS)
    y = D(d)
    for (a0, c0), (a1, c1) in zip(path, path[1:]):
        b.face([(a0, y + w / 2, c0), (a1, y + w / 2, c1), (a1, y - w / 2, c1), (a0, y - w / 2, c0)], "Strap")
    for x, z in (path[0], path[-1]):            # the hook at each tie-down
        b.box((x if x < 0 else x - 0.018, y - 0.02, 0), (x + 0.018 if x < 0 else x, y + 0.02, 0.04), "Steel", skip=("-z",))


def section_box(x0, x1, top, pad=0.016):
    return [(x0 - pad, top), (x1 + pad, top), (x0 - pad, 0.0), (x1 + pad, 0.0)]


# ── the whole load ───────────────────────────────────────────────────────────────────────────────
def build(b):
    h = tarp(b)
    for d in (0.13, 0.38):                      # two straps over the tarp, ahead of the wheelhouses
        strap(b, [(TARP_X[0] + (TARP_X[1] - TARP_X[0]) * k / 60, h(TARP_X[0] + (TARP_X[1] - TARP_X[0]) * k / 60, d)) for k in range(61)], d)

    # between the wheelhouses, behind the tarp: a long crate with a small one on it, two jerry cans
    top_c = crate(b, 0.66, 0.42, 0.42, place(-0.52, 0.99, 0, 0))
    crate(b, 0.44, 0.30, 0.22, place(-0.44, 1.05, top_c, -6), brace=False)
    jerry_can(b, place(0.19, 1.02, 0, 0))
    jerry_can(b, place(0.37, 1.03, 0, 2))

    # at the tailgate, behind the wheelhouses: a crate with the det-cord spool, and the magazine box
    top_a = crate(b, 0.60, 0.32, 0.38, place(-0.68, 1.44, 0, 0))
    spool(b, place(-0.38, 1.60, 0.38, 0))
    magazine_box(b, 0.58, 0.30, MAG_H, place(0.06, 1.455, 0, 0))
    for d in (1.49, 1.72):                      # straps clear of the lid's placard
        pts = section_box(-0.68, -0.08, top_a) + section_box(0.06, 0.64, MAG_H)
        half = math.sqrt(max(0.0, 0.15 ** 2 - (d - 1.60) ** 2))
        if half > 0:
            pts += [(-0.38 - half, 0.38 + 0.125), (-0.38 + half, 0.38 + 0.125)]
        strap(b, pts, d)


def evaluated_tris(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = ob.evaluated_get(dg).to_mesh()
    return sum(len(p.vertices) - 2 for p in me.polygons)


def check_normals(ob, samples=600):
    """Rays from a dome over the load (where the player sees it from) at the bbox centre: a hit on
    a single-sided face whose normal points away from the ray's origin is an inverted face."""
    bb = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
    c = sum(bb, Vector()) / 8
    bad = tested = 0; where = {}
    for i in range(samples):
        t = (i + 0.5) / samples
        phi = math.acos(1 - 1.087 * t)          # down to 5° below the horizon (the bed floor hides the open bottoms)
        th = math.pi * (1 + 5 ** 0.5) * i
        dvec = Vector((math.sin(phi) * math.cos(th), math.sin(phi) * math.sin(th), math.cos(phi)))
        for off in (Vector(), Vector((0.3, 0, 0)), Vector((-0.3, 0, 0)), Vector((0, 0.5, 0)), Vector((0, -0.5, 0))):
            hit, loc, nrm, idx = ob.ray_cast(c + off + dvec * 6.0, -dvec)
            if not hit or ob.data.materials[ob.data.polygons[idx].material_index].name in DOUBLE_SIDED:
                continue
            tested += 1
            if nrm.dot(-dvec) >= 0.0:
                bad += 1
                k = ob.data.materials[ob.data.polygons[idx].material_index].name
                where[k] = where.get(k, 0) + 1
    print(f"  normals: {tested} rays on single-sided faces, {bad} pointing away ({'OK' if bad == 0 else 'INVERTED FACES'}) {where}")
    return bad


def fresh_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        if m.users == 0:
            bpy.data.meshes.remove(m)
    for m in list(bpy.data.materials):          # else a re-run keeps stale colours / culling flags
        if m.users == 0:
            bpy.data.materials.remove(m)


def export():
    fresh_scene()
    b = Builder(); build(b); ob = b.finish("ExpeditionLoad")
    bpy.context.view_layer.update()
    # drop unused material slots (none should be, but a slot with no faces exports an empty primitive)
    used = {p.material_index for p in ob.data.polygons}
    assert used == set(range(len(MATS))), f"unused material slots: {set(range(len(MATS))) - used}"
    dims = ob.dimensions
    lo = Vector([min(v.co[k] for v in ob.data.vertices) for k in range(3)])
    hi = Vector([max(v.co[k] for v in ob.data.vertices) for k in range(3)])
    print(f"{NAME}: {evaluated_tris(ob)} tris, {len(MATS)} materials, dims x {dims.x:.3f} y(len) {dims.y:.3f} z {dims.z:.3f}; "
          f"x {lo.x:.3f}..{hi.x:.3f}, back {-hi.y:.3f}..{-lo.y:.3f} m from the front wall, z {lo.z:.3f}..{hi.z:.3f}")
    assert lo.z >= -1e-6 and hi.x <= BED_HALF_W + 1e-6 and lo.x >= -BED_HALF_W - 1e-6, "outside the bed"
    assert dims.y + 0.02 <= BED_LEN, f"longer than the bed: {dims.y:.3f} + 0.02 > {BED_LEN:.3f}"
    bad = check_normals(ob)
    assert bad == 0
    bpy.ops.export_scene.gltf(
        filepath=f"{OUT_DIR}/{NAME}.glb", export_format="GLB",
        export_draco_mesh_compression_enable=False, export_yup=True, export_apply=True,
        export_materials="EXPORT", export_texcoords=False, export_normals=True,
        export_cameras=False, export_lights=False, use_selection=False)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)


if __name__ == "__main__":
    export()
