"""
ASSET-67 — Tractor: a small, old utility tractor with no cab, parked in the farm yard.  Generator.

    blender -b --python-exit-code 1 --python assets/models/src/tractor.py      build, check, export, save .blend

Built for: Blender 5.2  |  Targets: assets/models/tractor.glb  ·  source: assets/models/src/tractor.blend
Style brief: .planning/research/ART-STYLE.md  ·  Mechanics: .planning/research/ASSETS.md

REFERENCE (proportions, not detail; photos listed in the ticket): McCormick International B-250 / B-275
(1956-68, the all-red utility with a front exhaust stack and a box grille), Ford 801 Powermaster and
Ford 8N (side profile, wheel sizes), Farmall Cub (the sprung pan seat, the hitch from behind).
Built to B-250-class numbers: wheelbase 1.85 m, rear tyres 11-28 (1.26 m, 0.29 wide) on a 1.30 m
track, fronts 6.00-16 (0.72 m) on 1.25 m, hood top 1.25 m, stack top 2.0 m.  3.08 x 1.63 m overall.

AXES.  Nose along Blender +Y (= glTF -Z, the project's forward: the side that faces the road).
Base-seated (the rear lugs touch z = 0), centred on the footprint's bounding box.

TRI BUDGET.  The ticket says <= 600; the owner's 2026-10-09 quality floor ("a thousand triangles minimum
unless you can really justifiably sell the idea with much fewer") and ART-STYLE's vehicle row
(1200-4000) are newer and win.  Budget 3600 (one per farm, never scattered).  The tyres are ~40% of it:
the chevron lugs are the silhouette the brief asks for, as geometry.

MATERIALS (names are the runtime API; none recolourable, no palette):
  TractorPaint  IH red: sheet metal, castings, centre discs, links
  TractorRim    light grey: rim rings, lamp lenses (the one light value, ART-STYLE rule 5)
  TractorTyre   near-black rubber
  TractorIron   dark iron: seat, steering wheel, stack, engine ancillaries, footplates, drawbar

COLLISION: one box, the body and wheels together (ticket): size [1.63, 2.00, 3.08] m (x, y-up, z),
centred on the footprint, base on the ground.  Static yard clutter, not drivable.
"""
import bpy, bmesh, importlib.util, math, os
from mathutils import Vector, Matrix

SRC = os.path.dirname(os.path.abspath(__file__))                         # assets/models/src
OUT_DIR = os.path.dirname(SRC)                                             # this checkout's assets/models
NAME = "tractor"
OUT_BLEND = f"{SRC}/{NAME}.blend"
TRI_BUDGET = 3600

# ---------------------------------------------------------------- params (metres; rear axle at y = 0)
R_REAR, W_REAR, RIM_REAR = 0.63, 0.29, 0.356   # 11-28: radius over the lugs, width, 28 in rim
LUG_H, LUGS = 0.040, 14                         # lug height, lugs per half-tread
LUG_SWEEP, LUG_W = 0.20, 0.056                  # chevron sweep (rad) shoulder vs centre, lug width
TRACK_REAR = 1.30
R_FRONT, W_FRONT, RIM_FRONT = 0.36, 0.15, 0.205  # 6.00-16
TRACK_FRONT = 1.25
WHEELBASE = 1.85
SEG_REAR, SEG_FRONT = 16, 12                    # sides round a tyre

HOOD_HW, HOOD_TOP, HOOD_BOT, HOOD_C = 0.28, 1.25, 0.90, 0.07   # hood half-width, top, skirt, corner
HOOD_Y = (0.62, 2.06)
GRILLE_Y, GRILLE_BOT = (2.06, 2.21), 0.50
COWL = (0.50, 0.66, 1.33)                       # y0, y1, top
FENDER_R, FENDER_IN, FENDER_OUT = 0.71, -0.18, 0.165   # radius, inner/outer edge from the wheel centre
FENDER_TH = (0.30, 3.05)                        # arc start (front) / end (rear), rad from forward
STACK = (-0.12, 1.78, 1.20, 1.70, 2.00)         # x, y, muffler from, pipe from, top
SEAT = (0.0, -0.25, 1.12)                       # pan centre x, y, underside z
CASTING_TINT, ENGINE_TINT = (0.80, 0.80, 0.80), (0.50, 0.50, 0.50)   # COLOR_0 multipliers on TractorPaint
WHEEL_C, WHEEL_N, WHEEL_R = (0.0, 0.30, 1.45), (0.0, -0.5, 0.866), 0.21

MATS = {
    "TractorPaint": ((0.55, 0.030, 0.020, 1), 0.50),
    "TractorRim":   ((0.55, 0.55, 0.52, 1), 0.45),
    "TractorTyre":  ((0.020, 0.021, 0.022, 1), 0.85),
    "TractorIron":  ((0.030, 0.030, 0.032, 1), 0.50),
}


def _load(name, file):
    spec = importlib.util.spec_from_file_location(name, f"{SRC}/{file}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


fr = _load("freight", "freight.py")    # Builder, checks, scene helpers
fr.MATS.clear(); fr.MATS.update(MATS)  # the Builder's slots and get_material read this dict


# ---------------------------------------------------------------- primitives through a transform
class W:
    """Writes faces through a 4x4 transform; a mirroring transform reverses the winding."""
    def __init__(self, b, xf=Matrix.Identity(4), tint=(1, 1, 1)):
        self.b, self.xf, self.flip, self.tint = b, xf, xf.determinant() < 0, tint

    def face(self, pts, mat):
        P = [self.xf @ Vector(p) for p in pts]
        self.b.face(P[::-1] if self.flip else P, mat, self.tint)


def sides():
    """(+x, -x) writers for the mirrored halves."""
    return [Matrix.Identity(4), Matrix.Diagonal((-1, 1, 1, 1))]


QUADS = {"-z": (0, 3, 2, 1), "+z": (4, 5, 6, 7), "-y": (0, 1, 5, 4), "+x": (1, 2, 6, 5), "+y": (2, 3, 7, 6), "-x": (3, 0, 4, 7)}


def hexa(w, c, mat, skip=()):
    """Deformed box: c = 8 corners in Builder.box order (bottom ring CCW from above, then top)."""
    for k, q in QUADS.items():
        if k not in skip:
            w.face([c[i] for i in q], mat)


def box(w, lo, hi, mat, skip=()):
    x0, y0, z0 = lo; x1, y1, z1 = hi
    hexa(w, [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
             (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], mat, skip)


def prism(w, p0, p1, r, n, mat, caps=(True, True), cap_mat=None, phase=0.0):
    """n-sided prism from p0 to p1; rings CCW about the axis so the sides face out."""
    p0, p1 = Vector(p0), Vector(p1)
    d = (p1 - p0).normalized()
    u = d.orthogonal().normalized(); v = d.cross(u)
    ring = lambda c: [c + r * (u * math.cos(phase + 2 * math.pi * k / n) + v * math.sin(phase + 2 * math.pi * k / n)) for k in range(n)]
    A, B = ring(p0), ring(p1)
    for k in range(n):
        j = (k + 1) % n
        w.face([A[k], A[j], B[j], B[k]], mat)
    if caps[0]:
        w.face(A[::-1], mat)
    if caps[1]:
        w.face(B, cap_mat or mat)


def revolve(w, prof, n, mat, th=(0.0, 2 * math.pi), phase=0.0):
    """Sweep an (a, r) profile about local +X: point = (a, r cos t, r sin t).  Walk the profile with
    the solid on its RIGHT (clockwise, a to the right, r up) and the faces point out."""
    full = abs(th[1] - th[0] - 2 * math.pi) < 1e-9
    m = n if full else n + 1
    ts = [th[0] + phase + (th[1] - th[0]) * k / n for k in range(m)]
    P = lambda a, r, t: (a, r * math.cos(t), r * math.sin(t))
    for (a0, r0), (a1, r1) in zip(prof, prof[1:]):
        for k in range(n):
            t0, t1 = ts[k], ts[(k + 1) % m]
            w.face([P(a0, r0, t0), P(a0, r0, t1), P(a1, r1, t1), P(a1, r1, t0)], mat)
    return ts


def extrude_y(w, prof, y0, y1, mat, caps=(True, True)):
    """Sweep an (x, z) profile along +Y; walk it clockwise (x right, z up) and the faces point out."""
    for (x0, z0), (x1, z1) in zip(prof, prof[1:] + prof[:1]):
        w.face([(x0, y0, z0), (x1, y0, z1), (x1, y1, z1), (x0, y1, z0)], mat)
    if caps[0]:
        w.face([(x, y0, z) for x, z in prof[::-1]], mat)
    if caps[1]:
        w.face([(x, y1, z) for x, z in prof], mat)


def rounded_box_profile(hw, zb, zt, c):
    """Clockwise (x right, z up) section: square bottom, two chamfered-round top corners."""
    k = 0.29 * c
    return [(-hw, zb), (-hw, zt - c), (-hw + k, zt - k), (-hw + c, zt), (hw - c, zt), (hw - k, zt - k), (hw, zt - c), (hw, zb)]


# ---------------------------------------------------------------- wheels (local: axle along +x, outboard)
def rear_tyre(w):
    w2, Rc = W_REAR / 2, R_REAR - LUG_H
    prof = [(-w2 + 0.03, RIM_REAR), (-w2, RIM_REAR + 0.14), (-w2, Rc), (w2, Rc), (w2, RIM_REAR + 0.14), (w2 - 0.03, RIM_REAR)]
    revolve(w, prof, SEG_REAR, "TractorTyre")
    hw = LUG_W / 2 / R_REAR
    a_in, a_out = 0.012, w2 + 0.004
    for sa in (1, -1):
        for k in range(LUGS):
            t0 = 2 * math.pi * k / LUGS + (0 if sa > 0 else math.pi / LUGS)
            c = []
            for wz in (0, 1):
                for u, v in ((0, 0), (1, 0), (1, 1), (0, 1)):
                    uu = u if sa > 0 else 1 - u           # keep the corner order right-handed on the -a half
                    t = t0 + v * LUG_SWEEP + (2 * uu - 1) * hw
                    a = sa * (a_in + v * (a_out - a_in))
                    r = R_REAR if wz else (Rc - 0.014 if v == 0 else Rc - 0.045)
                    c.append((a, r * math.cos(t), r * math.sin(t)))
            # corner order for hexa: local x = around (t), local y = across (a), local z = radial
            hexa(w, c, "TractorTyre", skip=("-z",))


def front_tyre(w):
    w2, R = W_FRONT / 2, R_FRONT
    prof = [(-w2 + 0.02, RIM_FRONT), (-w2, R - 0.045), (-w2 + 0.02, R), (-0.028, R), (-0.022, R - 0.012),
            (-0.016, R), (0.016, R), (0.022, R - 0.012), (0.028, R), (w2 - 0.02, R), (w2, R - 0.045), (w2 - 0.02, RIM_FRONT)]
    revolve(w, prof, SEG_FRONT, "TractorTyre")


def rim(w, r_rim, width, n, disc_a, hub_r, hub_out, hub_n):
    """Light rim band (outer face, bore, inner face), red centre disc both faces, red hub + boss."""
    a0, a1 = -width / 2 + 0.02, width / 2 - 0.02
    rb = r_rim - 0.06
    revolve(w, [(a1, r_rim + 0.015), (a1, rb), (a0, rb), (a0, r_rim + 0.015)], n, "TractorRim")
    revolve(w, [(disc_a + 0.006, rb + 0.01), (disc_a + 0.006, hub_r * 0.9)], n, "TractorPaint")
    revolve(w, [(disc_a - 0.006, hub_r * 0.9), (disc_a - 0.006, rb + 0.01)], n, "TractorPaint")
    # hub + centre boss as ONE stepped revolve: a separate boss would cover the hub face's centre and
    # fool fix_normals' probe into flipping it (memory: model quality floor, the open-bottom-box case)
    hub = [(disc_a - 0.03, 0.0), (disc_a - 0.03, hub_r), (hub_out, hub_r), (hub_out, hub_r * 0.45), (hub_out + 0.04, hub_r * 0.45), (hub_out + 0.04, 0.0)]
    revolve(w, hub, hub_n, "TractorPaint")


def wheels(b):
    for sx in (1, -1):
        M = Matrix.Diagonal((sx, 1, 1, 1))
        w = W(b, M @ Matrix.Translation((TRACK_REAR / 2, 0, R_REAR)))
        rear_tyre(w); rim(w, RIM_REAR, W_REAR, SEG_REAR, -0.02, 0.11, 0.08, 8)
        fender(w)
        w = W(b, M @ Matrix.Translation((TRACK_FRONT / 2, WHEELBASE, R_FRONT)))
        front_tyre(w); rim(w, RIM_FRONT, W_FRONT, SEG_FRONT, 0.0, 0.07, 0.06, 6)


def fender(w):
    """Crowned sheet-steel fender: a thin C-section swept round the rear axle, capped at both ends."""
    R, t, lip = FENDER_R, 0.008, 0.06
    a0, a1 = FENDER_IN, FENDER_OUT
    top = [(a0, R - lip), (a0 + 0.035, R), (a1 - 0.035, R), (a1, R - lip)]
    under = [(a1 - t, R - lip), (a1 - 0.035, R - t), (a0 + 0.035, R - t), (a0 + t, R - lip)]
    prof = top + under + top[:1]
    ts = revolve(w, prof, 10, "TractorPaint", th=FENDER_TH)
    P = lambda a, r, th: (a, r * math.cos(th), r * math.sin(th))
    for th, rev in ((ts[0], True), (ts[-1], False)):
        for k in range(3):
            q = [P(*top[k], th), P(*top[k + 1], th), P(*under[2 - k], th), P(*under[3 - k], th)]
            w.face(q[::-1] if rev else q, "TractorPaint")


# ---------------------------------------------------------------- body
def body(b):
    w = W(b)
    P, I = "TractorPaint", "TractorIron"
    # castings: rear axle centre, gearbox, engine block, sump.  The engine is the same red, oily and in
    # the hood's shadow: a COLOR_0 tint (ART-STYLE rule 1, per-piece tint) darkens it in one draw call
    c = W(b, tint=CASTING_TINT); e = W(b, tint=ENGINE_TINT)
    box(c, (-0.27, -0.32, 0.38), (0.27, 0.12, 0.90), P)
    box(c, (-0.21, 0.12, 0.42), (0.21, 0.70, 0.88), P)
    box(e, (-0.17, 0.70, 0.48), (0.17, 2.06, 0.80), P)                 # crankcase
    box(e, (-0.13, 0.80, 0.80), (0.13, 1.95, 0.96), P, skip=("-z",))    # cylinder head, stepped in
    box(e, (-0.15, 0.95, 0.40), (0.15, 1.90, 0.48), P, skip=("+z",))
    # hood, cowl, grille shell
    extrude_y(w, rounded_box_profile(HOOD_HW, HOOD_BOT, HOOD_TOP, HOOD_C), HOOD_Y[0], HOOD_Y[1], P, caps=(True, False))
    w.face([(-HOOD_HW, HOOD_Y[0], HOOD_BOT), (-HOOD_HW, HOOD_Y[1], HOOD_BOT), (HOOD_HW, HOOD_Y[1], HOOD_BOT), (HOOD_HW, HOOD_Y[0], HOOD_BOT)], I)   # underside: dark, the shadow over the engine
    box(w, (-0.26, COWL[0], 0.84), (0.26, COWL[1], COWL[2]), P)
    gy0, gy1 = GRILLE_Y
    extrude_y(w, rounded_box_profile(HOOD_HW + 0.012, GRILLE_BOT, HOOD_TOP + 0.012, HOOD_C), gy0, gy1, P)
    # grille: dark panel proud of the shell, red louvres, the centre strip
    box(w, (-0.22, gy1, 0.58), (0.22, gy1 + 0.004, 1.17), I, skip=("-y",))
    for k in range(9):
        z = 0.61 + k * 0.063
        hexa(w, [(-0.21, gy1, z), (0.21, gy1, z), (0.21, gy1 + 0.022, z - 0.012), (-0.21, gy1 + 0.022, z - 0.012),
                 (-0.21, gy1, z + 0.028), (0.21, gy1, z + 0.028), (0.21, gy1 + 0.022, z + 0.012), (-0.21, gy1 + 0.022, z + 0.012)],
             P, skip=("-y",))
    box(w, (-0.03, gy1, 0.58), (0.03, gy1 + 0.03, 1.17), P, skip=("-y",))
    # front: axle beam, pivot bracket, bumper
    box(w, (-0.53, WHEELBASE - 0.05, 0.40), (0.53, WHEELBASE + 0.05, 0.50), P)
    box(w, (-0.12, WHEELBASE - 0.10, 0.48), (0.12, gy1, 0.56), P)
    box(w, (-0.34, gy1 + 0.03, 0.40), (0.34, gy1 + 0.11, 0.54), I)
    for sx in (-0.2, 0.2):
        box(w, (sx - 0.03, gy1, 0.43), (sx + 0.03, gy1 + 0.03, 0.51), P, skip=("-y", "+y"))
    for sm in sides():
        s = W(b, sm)
        box(s, (0.51, WHEELBASE - 0.04, 0.31), (0.57, WHEELBASE + 0.04, 0.52), P)                 # kingpin
        prism(s, (0.57, WHEELBASE, R_FRONT), (TRACK_FRONT / 2 - 0.03, WHEELBASE, R_FRONT), 0.03, 6, P, caps=(False, False))
        prism(s, (0.26, 0.0, R_REAR), (TRACK_REAR / 2 - 0.05, 0.0, R_REAR), 0.085, 8, P, caps=(False, False))   # axle trumpet
        box(s, (0.22, 0.34, 0.50), (0.50, 0.80, 0.53), I)                                          # footplate
        prism(s, (0.33, 2.03, 0.98), (0.33, 2.17, 0.98), 0.085, 10, P, cap_mat="TractorRim")       # headlamp
        box(s, (0.27, 2.06, 0.95), (0.29, 2.10, 1.01), P, skip=("-x",))                            # lamp bracket
        prism(s, (0.22, -0.15, 0.48), (0.32, -0.72, 0.40), 0.03, 4, P, phase=math.pi / 4)          # lower link
    # engine ancillaries (the exposed block): manifold, starter, injector pump, oil filter
    box(w, (-0.19, 1.00, 0.82), (-0.13, 1.85, 0.89), I, skip=("+x",))                       # exhaust manifold
    prism(w, (0.21, 0.85, 0.60), (0.21, 1.12, 0.60), 0.055, 8, I)                           # starter
    box(e, (0.17, 1.25, 0.58), (0.24, 1.50, 0.76), P, skip=("-x",))                         # injector pump
    prism(w, (-0.215, 1.45, 0.52), (-0.215, 1.45, 0.72), 0.045, 8, I)                       # oil filter
    # stack + air pre-cleaner through the hood
    x, y, z0, z1, z2 = STACK
    prism(w, (x, y, HOOD_TOP - 0.02), (x, y, z0), 0.035, 8, I, caps=(False, False))
    prism(w, (x, y, z0), (x, y, z1), 0.06, 8, I)
    prism(w, (x, y, z1), (x, y, z2), 0.035, 8, I, caps=(False, True))
    prism(w, (0.12, 1.55, HOOD_TOP - 0.02), (0.12, 1.55, 1.40), 0.03, 6, I, caps=(False, False))
    prism(w, (0.12, 1.55, 1.40), (0.12, 1.55, 1.50), 0.065, 8, I)
    prism(w, (0.0, 0.82, HOOD_TOP - 0.01), (0.0, 0.82, HOOD_TOP + 0.03), 0.045, 6, P, caps=(False, True))   # fuel cap
    prism(w, (0.0, 1.98, HOOD_TOP - 0.01), (0.0, 1.98, HOOD_TOP + 0.025), 0.035, 6, P, caps=(False, True))  # radiator cap
    # rear: drawbar, top link, PTO stub
    box(w, (-0.36, -0.76, 0.37), (0.36, -0.70, 0.43), I)
    prism(w, (0.0, -0.30, 0.84), (0.0, -0.70, 0.72), 0.025, 6, I)
    prism(w, (0.0, -0.32, 0.55), (0.0, -0.42, 0.55), 0.04, 8, I, caps=(False, True))
    seat(w); steering(w)


def seat(w):
    """Pressed-steel pan on a coil-sprung post: a closed dish, back raised."""
    cx, cy, z = SEAT
    n, hx, hy = 12, 0.23, 0.20
    ang = [2 * math.pi * k / n for k in range(n)]
    def ringp(s, zfn):
        return [(cx + s * hx * math.cos(a), cy + s * hy * math.sin(a), zfn(math.sin(a))) for a in ang]
    back = lambda sy: 0.13 * max(0.0, -sy) ** 1.5         # the rim rises toward the back (-y)
    bot = ringp(0.62, lambda sy: z)
    rim_o = ringp(1.0, lambda sy: z + 0.07 + back(sy))
    rim_i = ringp(0.88, lambda sy: z + 0.06 + back(sy))
    floor = ringp(0.55, lambda sy: z + 0.035)
    I = "TractorIron"
    w.face(bot[::-1], I)
    for A, B in ((bot, rim_o), (rim_o, rim_i), (rim_i, floor)):
        for k in range(n):
            j = (k + 1) % n
            w.face([A[k], A[j], B[j], B[k]], I)
    w.face(floor, I)
    prism(w, (cx, cy, 0.88), (cx, cy, z + 0.01), 0.045, 6, "TractorPaint", caps=(False, False))   # spring
    hexa(w, [(-0.03, -0.02, 0.88), (0.03, -0.02, 0.88), (0.03, 0.05, 0.88), (-0.03, 0.05, 0.88),
             (-0.03, cy - 0.03, z - 0.01), (0.03, cy - 0.03, z - 0.01), (0.03, cy + 0.04, z - 0.01), (-0.03, cy + 0.04, z - 0.01)], I)


def steering(w):
    c, nrm, R = Vector(WHEEL_C), Vector(WHEEL_N).normalized(), WHEEL_R
    prism(w, c - nrm * 0.50, c + nrm * 0.02, 0.025, 6, "TractorIron")
    u = Vector((1, 0, 0)); v = nrm.cross(u)
    n, tr = 12, 0.016
    secs = []
    for k in range(n):
        a = 2 * math.pi * k / n
        rad = u * math.cos(a) + v * math.sin(a)
        secs.append([c + rad * (R + tr * math.cos(b)) + nrm * (tr * math.sin(b)) for b in (0, math.pi / 2, math.pi, 1.5 * math.pi)])
    for k in range(n):
        A, B = secs[k], secs[(k + 1) % n]
        for i in range(4):
            j = (i + 1) % 4
            w.face([A[i], B[i], B[j], A[j]], "TractorIron")
    for k in range(3):
        a = 2 * math.pi * k / 3 + math.pi / 2
        rad = u * math.cos(a) + v * math.sin(a)
        prism(w, c, c + rad * (R - 0.01), 0.012, 4, "TractorIron", caps=(False, False))


def build():
    b = fr.Builder()
    body(b); wheels(b)
    bm = b.bm
    xs = [v.co.x for v in bm.verts]; ys = [v.co.y for v in bm.verts]; zs = [v.co.z for v in bm.verts]
    bmesh.ops.translate(bm, verts=bm.verts, vec=(-(min(xs) + max(xs)) / 2, -(min(ys) + max(ys)) / 2, -min(zs)))
    return b.finish("Tractor")


def export():
    fr.fresh_scene(); ob = build(); bpy.context.view_layer.update()
    tris = fr.evaluated_tris(ob); hit, bad = fr.check_normals(ob)
    per = {c.name.split("_", 1)[-1]: sum(len(p.vertices) - 2 for p in c.data.polygons) for c in ob.children}
    print(f"{NAME}: {tris}/{TRI_BUDGET} tris {per}, {bad} inverted of {hit} rays, dims {fr.bounds(ob)}")
    with bpy.context.temp_override(**fr._ui_override()):
        bpy.ops.export_scene.gltf(
            filepath=f"{OUT_DIR}/{NAME}.glb", export_format="GLB",
            export_draco_mesh_compression_enable=False, export_yup=True, export_apply=True,
            export_materials="EXPORT", export_vertex_color="ACTIVE", export_texcoords=False,
            export_normals=True, export_cameras=False, export_lights=False, use_selection=False)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)


if __name__ == "__main__":
    export()
