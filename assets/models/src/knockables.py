"""
DEC-837 — the knockable-props kit: things to drive through, one generator, one .glb per loose body.

By the road:  traffic-cone, delineator, sawhorse, sandwich-sign-work, water-barrier, old-tire, hay-bale
In yards:     sandwich-sign-eggs, bird-bath-pedestal + bird-bath-bowl, wheelbarrow, trash-can + trash-can-lid,
              plastic-chair, garden-windmill

Built for: Blender 5.x  |  Targets: assets/models/<name>.glb  ·  source view: assets/models/src/knockables.blend
Style brief: .planning/research/ART-STYLE.md  ·  Mechanics: .planning/research/ASSETS.md

Run headless (DEC-115), all or by name; it writes into THIS checkout:
    blender -b --python-exit-code 1 --python assets/models/src/knockables.py
    blender -b --python-exit-code 1 --python assets/models/src/knockables.py -- wheelbarrow old-tire
A run by name leaves knockables.blend alone.

FRAME.  Blender +Y is the front (glTF -Z), z = 0 the ground.  finish() seats each model on z = 0 and centres its
bounding box on the origin: main.js stands a knockable's body straight above its base point, so an off-centre box
would jump sideways when the body takes over.

A prop that comes apart (bird bath, trash can) is one .glb PER BODY; the upper piece's seat height lives in
data/prop-models.js `stack`.

Colours are linear, one flat colour a material, no textures.  Every part is a closed solid (mod_partlib.Mesh), so
nothing is see-through from behind.
"""
import bpy, math, os, random, sys
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mod_partlib as P

MODELS = P.MODELS
OUT_BLEND = f"{P.SRC}/knockables.blend"
rad = math.radians

MATS = {   # name: (linear colour, roughness)
    "HazardOrange": ((0.78, 0.12, 0.008), 0.55),
    "HazardWhite":  ((0.80, 0.80, 0.77), 0.45),
    "LampAmber":    ((0.80, 0.35, 0.01), 0.30),
    "RubberBlack":  ((0.022, 0.022, 0.024), 0.90),
    "TireRubber":   ((0.030, 0.029, 0.028), 0.92),
    "TireDust":     ((0.095, 0.080, 0.062), 0.95),     # the sidewall, dusty from lying in a yard
    "SignInk":      ((0.012, 0.012, 0.012), 0.70),
    "BarnRed":      ((0.300, 0.022, 0.016), 0.70),
    "EggCream":     ((0.700, 0.620, 0.440), 0.80),
    "Timber":       ((0.330, 0.215, 0.120), 0.90),
    "HayLight":     ((0.560, 0.390, 0.125), 1.00),
    "HayDark":      ((0.400, 0.260, 0.075), 1.00),
    "Twine":        ((0.720, 0.130, 0.020), 0.80),
    "Concrete":     ((0.420, 0.405, 0.370), 0.95),
    "Water":        ((0.030, 0.140, 0.190), 0.15),
    "BarrowTray":   ((0.020, 0.150, 0.055), 0.50),
    "SteelDark":    ((0.080, 0.085, 0.090), 0.50),
    "Galvanized":   ((0.330, 0.350, 0.365), 0.45),
    "BinBag":       ((0.016, 0.016, 0.019), 0.35),
    "ChairPlastic": ((0.760, 0.760, 0.730), 0.50),
    "MillWhite":    ((0.780, 0.770, 0.720), 0.70),
    "MillRed":      ((0.420, 0.028, 0.020), 0.60),
    "MillBlue":     ((0.025, 0.110, 0.300), 0.60),
}


class Prop(P.Mesh):
    def __init__(self):
        super().__init__(MATS)

    def onto(self, M, fn):
        """Build with fn() in a local frame, then carry the new vertices through matrix M."""
        n = len(self.bm.verts)
        fn()
        for v in list(self.bm.verts)[n:]:
            v.co = M @ v.co
            v.co.z = max(v.co.z, 0.0)                        # a leaning leg is sawn level where it meets the ground

    def rings(self, rings, mats, caps=True):
        """Bridge point rings; `mats` is one material, or one per band (the end caps take the end bands')."""
        R = [[self.v(p) for p in r] for r in rings]
        if isinstance(mats, str):
            mats = [mats] * (len(R) - 1)
        for a, b, mt in zip(R, R[1:], mats):
            self.ring_bridge([a, b], mt, caps=False)
        if caps:
            self.f(R[0][::-1], mats[0]); self.f(R[-1], mats[-1])

    def slab(self, poly, y0, y1, mat):
        """A polygon in the local x-z plane, y0..y1 thick."""
        self.extrude(poly, "y", y0, y1, mat)


def circle(r, z, n, phase=0.0, alt=None):
    """n points round +Z; `alt` = the radius of every other point (flutes, scallops)."""
    out = []
    for k in range(n):
        a, q = 2 * math.pi * k / n + phase, (alt if alt is not None and k % 2 else r)
        out.append((q * math.cos(a), q * math.sin(a), z))
    return out


def octo(hx, y0, y1, c, z, cx=0.0):
    """A rectangle with its corners cut by c."""
    return [(cx + x, y, z) for x, y in ((hx - c, y0), (hx, y0 + c), (hx, y1 - c), (hx - c, y1),
                                        (-hx + c, y1), (-hx, y1 - c), (-hx, y0 + c), (-hx + c, y0))]


def flat(hw, ht):
    """A flat-bar section for sweep()."""
    return [(-hw, -ht), (hw, -ht), (hw, ht), (-hw, ht)]


def clip(poly, k, sign, lim):
    """Keep the part of a polygon with sign * (p[k] - lim) >= 0."""
    out = []
    for a, b in zip(poly, poly[1:] + poly[:1]):
        da, db = sign * (a[k] - lim), sign * (b[k] - lim)
        if da >= 0:
            out.append(a)
        if da * db < 0:
            t = da / (da - db)
            out.append(tuple(a[i] + t * (b[i] - a[i]) for i in range(2)))
    return out


def stripes(m, w, z0, z1, y0, y1, n):
    """A board w wide and z0..z1 tall cut into 45-degree orange and white blocks."""
    h, pitch = z1 - z0, w / n
    for i in range(-3, n + 1):
        x = -w / 2 + i * pitch
        q = [(x, z0), (x + pitch, z0), (x + pitch + h, z1), (x + h, z1)]
        q = clip(clip(q, 0, 1, -w / 2), 0, -1, w / 2)
        if len(q) >= 3:
            m.slab(q, y0, y1, "HazardOrange" if i % 2 else "HazardWhite")


def leaning(sy, S, tilt):
    """The frame of one side of an A-frame: x along it, z up its slope, +y out of its face, foot at y = sy * S."""
    M = Matrix.Rotation(tilt, 4, "X")
    return (Matrix.Rotation(math.pi, 4, "Z") if sy < 0 else Matrix()) @ Matrix.Translation((0, S, 0)) @ M


# Block letters: strokes on a 4 x 6 grid.
FONT = {
    "R": [(0, 0, 0, 6), (0, 6, 3.4, 6), (3.6, 5.8, 3.6, 3.2), (0, 3, 3.4, 3), (1.8, 3, 3.8, 0)],
    "O": [(0, 0.3, 0, 5.7), (0, 6, 4, 6), (4, 5.7, 4, 0.3), (0, 0, 4, 0)],
    "A": [(0, 0, 1.9, 6), (2.1, 6, 4, 0), (0.9, 2, 3.1, 2)],
    "D": [(0, 0, 0, 6), (0, 6, 2.8, 6), (2.8, 6, 4, 4.7), (4, 4.7, 4, 1.3), (4, 1.3, 2.8, 0), (2.8, 0, 0, 0)],
    "W": [(0, 6, 1, 0), (1, 0, 2, 4), (2, 4, 3, 0), (3, 0, 4, 6)],
    "K": [(0, 0, 0, 6), (0.3, 2.6, 3.8, 6), (1.3, 3.5, 4, 0)],
    "E": [(0, 0, 0, 6), (0.3, 6, 3.7, 6), (0.3, 3, 3.2, 3), (0.3, 0, 3.7, 0)],
    "G": [(0, 0.3, 0, 5.7), (0, 6, 3.8, 6), (0, 0, 4, 0), (4, 0.3, 4, 2.8), (2.2, 2.9, 4, 2.9)],
    "S": [(3.8, 6, 0, 6), (0, 5.7, 0, 3.3), (0, 3, 4, 3), (4, 2.7, 4, 0.3), (4, 0, 0.1, 0)],
}


def word(m, text, z, h, width, mat, y=0.0):
    """Raised letters on the local plane y, read from +y (so the text runs toward -x), centred on x = 0."""
    cell = width / (len(text) - 0.22); sx, sz = cell * 0.70 / 4, h / 6; t = 0.115 * h
    for i, ch in enumerate(text):
        x0 = -width / 2 + i * cell
        for j, (ax, az, bx, bz) in enumerate(FONT[ch]):
            a, b = Vector((-(x0 + ax * sx), 0, z + az * sz)), Vector((-(x0 + bx * sx), 0, z + bz * sz))
            d = (b - a).normalized()
            c = (a + b) / 2 + Vector((0, y + 0.0015 + 0.0002 * j, 0))   # crossing strokes at their own depth: no shimmer
            m.obox(c, d, d.cross(Vector((0, 1, 0))), (0, 1, 0), (b - a).length / 2 + t / 2, t / 2, 0.0035, mat)


# ------------------------------------------------------------------------------------------------ by the road
def traffic_cone(m):
    """28 in highway cone: a black weighted base on four pads, a flared orange body, two raised white collars, an open top."""
    B, H = 0.185, 0.71
    m.rings([octo(B - 0.008, -B + 0.008, B - 0.008, 0.045, 0.006), octo(B, -B, B, 0.05, 0.014), octo(B, -B, B, 0.05, 0.030),
             octo(B - 0.02, -B + 0.02, B - 0.02, 0.045, 0.042)], "RubberBlack")
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.box((sx * 0.13, sy * 0.13, 0.005), (0.05, 0.05, 0.010), "RubberBlack")
    r = lambda z: 0.128 + (0.030 - 0.128) * (z - 0.07) / (H - 0.07)
    prof, bands = [(0.150, 0.038), (0.150, 0.050), (0.135, 0.060), (r(0.07), 0.07)], ["HazardOrange"] * 4
    for z0, z1 in ((0.300, 0.400), (0.475, 0.625)):          # the collars: proud of the body, square-edged
        prof += [(r(z0), z0), (r(z0) + 0.004, z0), (r(z1) + 0.004, z1), (r(z1), z1)]
        bands += ["HazardWhite"] * 3 + ["HazardOrange"]
    prof += [(r(H), H), (r(H) - 0.007, H), (r(H) - 0.004, H - 0.10)]
    bands += ["HazardOrange"] * 2
    m.rings([circle(q, z, 20) for q, z in prof], bands)


def delineator(m):
    """42 in tubular post: a heavy recycled-rubber foot in two steps, two white bands, a grab loop on top."""
    ph, R = rad(22.5), 0.050
    m.rings([circle(q, z, 8, ph) for q, z in ((0.200, 0.0), (0.205, 0.012), (0.200, 0.040), (0.120, 0.058), (0.085, 0.085))], "RubberBlack")
    for k in range(8):                                       # moulded grip blocks round the foot
        a = 2 * math.pi * k / 8; o, t = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
        d = (o - Vector((0, 0, 0.22))).normalized()
        m.obox(o * 0.155 + Vector((0, 0, 0.050)), d, t, d.cross(t), 0.022, 0.030, 0.008, "RubberBlack")
    prof, bands = [(0.064, 0.075), (0.064, 0.105), (R, 0.125)], ["HazardOrange"] * 3
    for z0, z1 in ((0.560, 0.660), (0.740, 0.840)):
        prof += [(R, z0), (R + 0.003, z0), (R + 0.003, z1), (R, z1)]
        bands += ["HazardWhite"] * 3 + ["HazardOrange"]
    prof += [(R, 0.930), (0.034, 0.965), (0.028, 0.985)]
    bands += ["HazardOrange"] * 2
    m.rings([circle(q, z, 16) for q, z in prof], bands)
    m.sweep([(0.055 * math.sin(2 * math.pi * k / 12), 0, 1.030 - 0.055 * math.cos(2 * math.pi * k / 12)) for k in range(12)],
            "HazardOrange", r=0.013, sides=6, closed=True)


def sawhorse(m):
    """A Type I sawhorse barricade: two timber A-frames, a striped rail front and back, a lower brace, an amber lamp."""
    H, S, TOP, X, W = 0.98, 0.29, 0.030, 0.44, 1.22
    tilt = math.atan2(S - TOP, H); L = H / math.cos(tilt)
    for sy in (1, -1):
        def frame():
            for sx in (-1, 1):
                m.boxm((sx * X - 0.045, -0.038, 0.0), (sx * X + 0.045, 0.0, L), "Timber")
                for dz in (-0.05, 0.05):                     # carriage bolts through the rail
                    m.lathe([(0.013, 0.018), (0.013, 0.025), (0.007, 0.029)], (sx * X, 0, L - 0.135 + dz), (0, 1, 0), "SteelDark", segs=6)
            stripes(m, W, L - 0.24, L - 0.03, 0.0, 0.020, 8)
            m.boxm((-W / 2 + 0.05, 0.0, 0.26), (W / 2 - 0.05, 0.020, 0.36), "HazardWhite")
        m.onto(leaning(sy, S, tilt), frame)
    for sx in (-1, 1):                                       # spreader boards that hold the legs apart
        x = sx * (X - 0.062)
        m.boxm((x - 0.017, -0.185, 0.300), (x + 0.017, 0.185, 0.360), "Timber")
        m.boxm((sx * X - 0.044, -0.045, H - 0.05), (sx * X + 0.044, 0.045, H + 0.004), "SteelDark")   # hinge plate
    c = Vector((-X, 0, H))                                   # the flasher on its bracket
    m.boxm(c + Vector((-0.055, -0.040, 0.0)), c + Vector((0.055, 0.040, 0.085)), "RubberBlack")
    lens = c + Vector((0, 0, 0.165))
    for sy in (1, -1):
        m.lathe([(0.088, 0.0), (0.088, 0.020), (0.074, 0.034), (0.030, 0.044)], lens, (0, sy, 0), "LampAmber", segs=12)
    m.lathe([(0.096, -0.012), (0.096, 0.012)], lens, (0, 1, 0), "RubberBlack", segs=12)


def sandwich(m, face, edge, art):
    """An A-frame board: two framed panels hinged at the top, limit straps, a rope handle; `art()` letters each face."""
    W, H, S = 0.62, 0.94, 0.27
    tilt = math.atan2(S - 0.022, H); L = H / math.cos(tilt)
    for sy in (1, -1):
        def panel():
            for sx in (-1, 1):                               # stiles run past the board as feet
                m.boxm((sx * (W / 2 - 0.025) - 0.025, -0.034, 0.0), (sx * (W / 2 - 0.025) + 0.025, 0.006, L), edge)
            m.boxm((-W / 2 + 0.05, -0.034, L - 0.05), (W / 2 - 0.05, 0.006, L), edge)
            m.boxm((-W / 2 + 0.05, -0.034, 0.12), (W / 2 - 0.05, 0.006, 0.17), edge)
            m.boxm((-W / 2 + 0.045, -0.022, 0.165), (W / 2 - 0.045, -0.004, L - 0.045), face)
            art()
        m.onto(leaning(sy, S, tilt), panel)
    for sx in (-1, 1):
        m.tube((sx * (W / 2 - 0.10), -0.045, H + 0.003), (sx * (W / 2 - 0.10), 0.045, H + 0.003), "SteelDark", r=0.016, sides=6)
        m.boxm((sx * (W / 2 - 0.045) - 0.004, -0.165, 0.330), (sx * (W / 2 - 0.045) + 0.004, 0.165, 0.355), "SteelDark")
    m.sweep([(-0.09, 0, H - 0.012), (-0.07, 0, H + 0.055), (0.07, 0, H + 0.055), (0.09, 0, H - 0.012)], "RubberBlack", r=0.011, sides=6)


def sandwich_sign_work(m):
    def art():
        word(m, "ROAD", 0.585, 0.200, 0.46, "SignInk", -0.004)
        word(m, "WORK", 0.310, 0.200, 0.46, "SignInk", -0.004)
    sandwich(m, "HazardOrange", "HazardWhite", art)


def sandwich_sign_eggs(m):
    def art():
        word(m, "EGGS", 0.255, 0.215, 0.46, "BarnRed", -0.004)
        for cx, tilt in ((-0.095, 0.25), (0.095, -0.20)):    # two eggs, small end up
            for grow, y1, mat in ((1.12, -0.001, "BarnRed"), (1.0, 0.002, "HazardWhite")):
                egg = []
                for k in range(14):
                    a = 2 * math.pi * k / 14
                    x, z = grow * 0.070 * math.cos(a) * (1 - 0.18 * math.sin(a)), grow * 0.096 * math.sin(a)
                    egg.append((cx + x * math.cos(tilt) - z * math.sin(tilt), 0.665 + x * math.sin(tilt) + z * math.cos(tilt)))
                m.slab(egg, -0.008, y1, mat)
    sandwich(m, "EggCream", "BarnRed", art)


def water_barrier(m):
    """A 1.2 m water-filled plastic barrier: jersey section with moulded grooves, three feet with fork pockets between, pin lugs."""
    HL = 0.60
    sec = [(0.235, 0.095), (0.240, 0.190), (0.150, 0.360), (0.105, 0.760), (0.085, 0.800)]

    def ring(x, inset, drop):
        half = [(y - inset, z - (drop if z > 0.7 else 0)) for y, z in sec]
        return [(x, y, z) for y, z in half] + [(x, -y, z) for y, z in reversed(half)]
    st = [(-HL + 0.020, 0.022, 0.020), (-HL + 0.045, 0.0, 0.0)]
    for c in (-0.36, -0.12, 0.12, 0.36):
        st += [(c - 0.040, 0.0, 0.0), (c - 0.024, 0.016, 0.0), (c + 0.024, 0.016, 0.0), (c + 0.040, 0.0, 0.0)]
    st += [(HL - 0.045, 0.0, 0.0), (HL - 0.020, 0.022, 0.020)]
    m.rings([ring(*s) for s in st], "HazardOrange")
    for cx, hx in ((-0.48, 0.095), (0.0, 0.115), (0.48, 0.095)):
        m.rings([octo(hx - 0.012, -0.228, 0.228, 0.03, 0.0, cx), octo(hx, -0.238, 0.238, 0.03, 0.020, cx), octo(hx, -0.235, 0.235, 0.03, 0.110, cx)], "HazardOrange")
    lean = math.atan2(0.150 - 0.105, 0.400)
    for sy in (1, -1):                                       # white reflective panels on the upper wall, between the grooves
        for c in (-0.24, 0.0, 0.24):
            m.obox((c, sy * (0.150 - 0.185 * math.tan(lean)), 0.545), (1, 0, 0), (0, -sy * math.sin(lean), math.cos(lean)),
                   (0, sy * math.cos(lean), math.sin(lean)), 0.066, 0.105, 0.006, "HazardWhite")
    for x, zs in ((HL - 0.010, ((0.24, 0.32), (0.56, 0.64))), (-HL + 0.010, ((0.32, 0.40), (0.64, 0.72)))):   # pin lugs, staggered end to end
        for z0, z1 in zs:
            m.lathe([(0.048, 0.0), (0.048, z1 - z0)], (x, 0, z0), (0, 0, 1), "HazardOrange", segs=10)
    m.lathe([(0.052, -0.01), (0.052, 0.018), (0.040, 0.026)], (0.24, 0, 0.800), (0, 0, 1), "RubberBlack", segs=10)   # fill cap
    m.lathe([(0.026, 0.0), (0.026, 0.018)], (HL - 0.14, 0.232, 0.145), (0, 1, 0), "RubberBlack", segs=8)              # drain plug


def old_tire(m):
    """One worn 235/75R15 lying flat, no wheel: bulged sidewalls, open bead, two rows of tread blocks."""
    n, R, HW, up = 24, 0.355, 0.112, Vector((0, 0, 1))
    K, D = "TireRubber", "TireDust"
    half = [(R - 0.004, 0.72, K), (R - 0.022, 0.93, D), (0.305, 1.00, D), (0.250, 1.02, K), (0.205, 0.80, K), (0.190, 0.66, K), (0.215, 0.60, K), (0.318, 0.70, K)]
    prof = [(r, HW * s, mt) for r, s, mt in half] + [(r, -HW * s, mt) for (r, s, _), mt in zip(half[::-1], [K, K, K, K, D, D, K, K])]
    rings = [[m.v(p) for p in circle(r, z + HW * 1.02, n)] for r, z, _ in prof]
    for i in range(len(prof)):
        m.ring_bridge([rings[i], rings[(i + 1) % len(prof)]], prof[i][2], caps=False)
    for k in range(n):
        a = 2 * math.pi * (k + 0.5) / n
        t, o = Vector((-math.sin(a), math.cos(a), 0)), Vector((math.cos(a), math.sin(a), 0))
        for s in (-1, 1):                                    # a skewed block each side of the centre groove
            sk = (up + t * 0.35 * s).normalized()
            m.obox(o * ((R - 0.004) * math.cos(math.pi / n) + 0.002) + up * (HW * 1.02 + 0.042 * s), t, sk, o, 0.034, 0.034, 0.007, K)


def hay_bale(m):
    """A small square bale on its side: a dozen uneven flakes, two rounds of orange twine, loose straw."""
    rnd = random.Random(837)
    HL, HW, H, N = 0.475, 0.225, 0.36, 12
    jit = lambda: rnd.uniform(-0.007, 0.007)

    def sec(x, inset):
        c, out = 0.040, []
        for y, z in [(HW - c, 0), (HW, c), (HW + 0.006, H / 2), (HW, H - c), (HW - c, H), (0, H + 0.006),
                     (-HW + c, H), (-HW, H - c), (-HW - 0.006, H / 2), (-HW, c), (-HW + c, 0), (0, 0)]:
            zz = H / 2 + (z - H / 2) * (1 - 2 * inset / H) + jit()
            out.append((x + 0.6 * jit(), y * (1 - inset / HW) + jit(), 0.0 if z == 0 and inset == 0 else max(zz, 0.004)))
        return out
    w, rings, mats = 2 * HL / N, [], []
    for i in range(N):                                       # each flake: a full face, then a pinched seam
        x0 = -HL + i * w
        rings += [sec(x0 + 0.006, 0.016 if i else 0.030), sec(x0 + 0.018, 0.0), sec(x0 + w - 0.012, 0.0)]
        mats += ["HayDark", "HayDark" if (i * 5) % 3 == 0 else "HayLight", "HayDark"]
    rings.append(sec(HL, 0.030))
    m.rings(rings, mats)
    o = 0.011
    for x in (-0.20, 0.20):                                  # the twine, a hair proud of the straw
        loop = [(HW - 0.030, 0.007), (HW + o, 0.045), (HW + o, H - 0.045), (HW - 0.030, H + o), (0, H + o + 0.004),
                (-HW + 0.030, H + o), (-HW - o, H - 0.045), (-HW - o, 0.045), (-HW + 0.030, 0.007)]
        m.sweep([(x, y, z) for y, z in loop], "Twine", r=0.007, sides=5, closed=True)
        m.obox((x, 0.05, H + 0.020), (1, 0.5, 0), (-0.5, 1, 0), (0, 0, 1), 0.024, 0.009, 0.008, "Twine")   # the knot
    for _ in range(46):                                      # straws: thin three-sided spikes rooted inside the bale
        side, s, q = rnd.randrange(3), rnd.choice((-1, 1)), lambda: rnd.uniform(-1, 1)
        x, y, z = q() * (HL - 0.04), q() * (HW - 0.05), rnd.uniform(0.08, H - 0.05)
        p, d = [((x, y, H - 0.02), (q(), q(), 0.8)), ((x, s * (HW - 0.02), z), (q(), 0.9 * s, 0.6 * q())), ((s * (HL - 0.02), y, z), (s, 0.6 * q(), 0.6 * q()))][side]
        p, d = Vector(p), Vector(d).normalized(); u, v = P._frame(d)
        b = [m.v(p + (u * math.cos(a) + v * math.sin(a)) * 0.006) for a in (0, 2.094, 4.189)]
        tip, mt = m.v(p + d * rnd.uniform(0.055, 0.085)), "HayLight" if rnd.random() < 0.6 else "HayDark"
        m.f(b[::-1], mt)
        for i in range(3):
            m.f([b[i], b[(i + 1) % 3], tip], mt)


# ------------------------------------------------------------------------------------------------- in yards
def bird_bath_pedestal(m):
    """Cast concrete column, 0.64 m: square plinth, turned foot, fluted shaft, the flat collar the bowl sits on."""
    C = "Concrete"
    m.rings([octo(0.170, -0.170, 0.170, 0.018, 0.0), octo(0.170, -0.170, 0.170, 0.018, 0.055), octo(0.150, -0.150, 0.150, 0.018, 0.075)], C)
    m.rings([circle(q, z, 16) for q, z in ((0.142, 0.070), (0.146, 0.092), (0.128, 0.112), (0.104, 0.122), (0.110, 0.140), (0.098, 0.156))], C)
    m.rings([circle(q, z, 24, alt=q * 0.86) for q, z in ((0.090, 0.150), (0.084, 0.200), (0.068, 0.360), (0.064, 0.480), (0.072, 0.545))], C)
    m.rings([circle(q, z, 16) for q, z in ((0.074, 0.535), (0.092, 0.552), (0.092, 0.572), (0.080, 0.582), (0.118, 0.612), (0.122, 0.640))], C)


def bird_bath_bowl(m):
    """The loose bowl: scalloped rim, a disc of water, a cast bird on the edge."""
    n, C = 24, "Concrete"
    wave = lambda r, z: circle(r, z, n, alt=r * 0.958)
    # Convex hull kept to 44 corners (an eight-sided foot, walls no fuller than a cone, scallops inside the rim's
    # polygon): past the engine's limit debris.js thins it, and the thinned foot was lopsided enough to roll off.
    m.rings([circle(0.110, 0.0, 8, rad(22.5)), circle(0.114, 0.030, 8, rad(22.5))], C)
    m.rings([circle(0.098, 0.016, n), circle(0.190, 0.072, n), circle(0.262, 0.116, n), wave(0.296, 0.132), wave(0.300, 0.150),
             wave(0.278, 0.152), circle(0.240, 0.126, n), circle(0.232, 0.120, n)], [C] * 6 + ["Water"])

    def bird():                                              # built facing +x at the origin
        body = [(-0.052, 0.010, 0.052), (-0.036, 0.024, 0.050), (-0.006, 0.032, 0.046), (0.022, 0.026, 0.056), (0.036, 0.018, 0.070)]
        m.rings([[(x, r * math.cos(2 * math.pi * k / 8), z + r * math.sin(2 * math.pi * k / 8)) for k in range(8)] for x, r, z in body], C)
        m.lathe([(0.010, -0.024), (0.022, -0.014), (0.026, 0.0), (0.020, 0.016), (0.008, 0.024)], (0.042, 0, 0.086), (0, 0, 1), C, segs=8)
        m.lathe([(0.008, 0.0), (0.0, 0.024)], (0.064, 0, 0.086), (1, 0, -0.15), C, segs=5)
        m.obox((-0.078, 0, 0.062), (1, 0, -0.35), (0, 1, 0), (0.35, 0, 1), 0.036, 0.012, 0.005, C)
        for sy in (-1, 1):
            m.obox((-0.014, sy * 0.030, 0.050), (1, 0, -0.18), (0.18, 0, 1), (0, 1, 0), 0.036, 0.015, 0.006, C)
            m.tube((0.0, sy * 0.010, 0.026), (0.004, sy * 0.012, -0.012), C, r=0.0045, sides=5)
    a = rad(118)
    m.onto(Matrix.Translation((0.286 * math.cos(a), 0.286 * math.sin(a), 0.154)) @ Matrix.Rotation(a + math.pi - 0.5, 4, "Z") @ Matrix.Scale(1.25, 4), bird)


def wheelbarrow(m):
    """A contractor's barrow standing on its wheel and legs: folded steel tray, ash handles, tube legs, a rubber tire in front."""
    AX, WR, S = Vector((0, 0.560, 0.195)), 0.195, "SteelDark"
    g0, g1 = Vector((0.095, 0.600, 0.205)), Vector((0.290, -0.850, 0.535))      # one handle's centre line, axle to grip
    along = lambda y: g0 + (g1 - g0) * ((g0.y - y) / (g0.y - g1.y))
    slope = math.atan2(g1.z - g0.z, g0.y - g1.y)
    lift = lambda dz: Vector((0, 0, dz))
    for s in (-1, 1):
        fl = lambda p: Vector((s * p.x, p.y, p.z))
        m.sweep([fl(g0), fl(along(-0.68))], "Timber", section=flat(0.019, 0.024))
        m.sweep([fl(along(-0.655)), fl(g1)], "RubberBlack", r=0.027, sides=8)
        # leg: down from the handle, along the ground, back up
        m.sweep([fl(along(0.02)) - lift(0.01), Vector((s * 0.205, -0.200, 0.015)), Vector((s * 0.215, -0.330, 0.015)), fl(along(-0.42)) - lift(0.01)], S, r=0.015, sides=8)
        m.tube((s * 0.209, -0.262, 0.015), (s * 0.209, -0.262, 0.098), S, r=0.009, sides=6)          # spreader post, off the foot
        m.box((s * 0.076, AX.y, AX.z + 0.004), (0.016, 0.070, 0.060), S)                               # axle block
        m.sweep([fl(along(0.50)) + lift(0.02), Vector((s * 0.150, 0.493, 0.512))], S, section=flat(0.014, 0.004))   # nose brace
    m.tube((-0.213, -0.262, 0.095), (0.213, -0.262, 0.095), S, r=0.011, sides=6)
    m.tube((-0.105, AX.y, AX.z), (0.105, AX.y, AX.z), S, r=0.012, sides=8)
    m.lathe([(0.112, -0.030), (WR - 0.028, -0.043), (WR - 0.008, -0.034), (WR, -0.016), (WR, 0.016), (WR - 0.008, 0.034), (WR - 0.028, 0.043), (0.112, 0.030)],
            AX, (1, 0, 0), "RubberBlack", segs=20, loop=True)
    m.lathe([(0.030, -0.045), (0.034, -0.030), (0.116, -0.022), (0.116, 0.022), (0.034, 0.030), (0.030, 0.045)], AX, (1, 0, 0), "HazardWhite", segs=20)

    def tray():                                              # in the handles' tilted frame, z = 0 their top face
        m.rings([octo(0.205, -0.330, 0.170, 0.05, 0.0), octo(0.215, -0.345, 0.190, 0.06, 0.015), octo(0.325, -0.455, 0.455, 0.09, 0.250),
                 octo(0.348, -0.478, 0.478, 0.10, 0.250), octo(0.348, -0.478, 0.478, 0.10, 0.268),      # bottom, wall, rolled rim, and back down inside
                 octo(0.318, -0.448, 0.448, 0.09, 0.268), octo(0.210, -0.338, 0.182, 0.06, 0.022), octo(0.200, -0.325, 0.165, 0.05, 0.012)], "BarrowTray")
        for sx in (-1, 1):                                   # risers between the handles and the tray
            m.boxm((sx * 0.170 - 0.02, -0.300, -0.02), (sx * 0.170 + 0.02, 0.130, 0.004), "Timber")
    m.onto(Matrix.Translation(lift(along(0.0).z + 0.024 / math.cos(slope) + 0.010)) @ Matrix.Rotation(-slope, 4, "X"), tray)


def trash_can(m):
    """31 gal galvanized can: fluted wall, rolled hoops, two bail handles, a full black bag under the lid."""
    n, H, G = 40, 0.680, "Galvanized"
    r = lambda z: 0.222 + 0.036 * z / H
    ring = lambda z, d=0.0: circle(r(z) + d, z, n)
    fl = lambda z: circle(r(z), z, n, alt=r(z) * 0.965)
    m.rings([circle(0.226, 0.0, n), circle(0.226, 0.030, n), ring(0.036), fl(0.060), fl(0.300),
             ring(0.312), ring(0.322, 0.006), ring(0.344, 0.006), ring(0.354),
             fl(0.366), fl(0.610), ring(0.628), ring(0.655), ring(0.662, 0.009), ring(H, 0.009),
             ring(H, -0.004), ring(0.500, -0.022)], G)
    rnd, bag = random.Random(31), []                         # the bag: a slumped, creased dome tied off in the middle
    for q, z in ((0.222, 0.505), (0.226, 0.600), (0.190, 0.645), (0.110, 0.662), (0.030, 0.650), (0.018, 0.672)):
        bag.append([(x, y, z + (rnd.uniform(-0.014, 0.008) if 0.03 < q < 0.2 else 0)) for x, y, _ in circle(q, z, 16, alt=q * 0.93)])
    m.rings(bag, "BinBag")
    for s in (-1, 1):
        x = s * (r(0.50) - 0.006)
        m.box((x + s * 0.006, 0, 0.500), (0.016, 0.130, 0.050), G)
        m.sweep([(x + s * a, b, z) for a, b, z in ((0.010, -0.050, 0.500), (0.050, -0.052, 0.480), (0.058, -0.030, 0.452),
                                                  (0.058, 0.030, 0.452), (0.050, 0.052, 0.480), (0.010, 0.050, 0.500))], "SteelDark", r=0.007, sides=6)


def trash_can_lid(m):
    """The loose lid: a stepped dome with a turned-down skirt and a strap handle."""
    m.rings([circle(q, z, 32) for q, z in ((0.262, 0.004), (0.272, 0.0), (0.282, 0.0), (0.284, 0.034), (0.276, 0.042), (0.232, 0.048), (0.222, 0.060),
                                           (0.140, 0.084), (0.128, 0.080), (0.050, 0.092))], "Galvanized")
    for k in range(8):                                       # pressed ribs up the dome
        a = 2 * math.pi * (k + 0.5) / 8
        d, t = Vector((math.cos(a), math.sin(a), -0.29)).normalized(), Vector((-math.sin(a), math.cos(a), 0))
        m.obox((0.181 * math.cos(a), 0.181 * math.sin(a), 0.0725), d, t, d.cross(t), 0.036, 0.007, 0.005, "Galvanized")
    m.sweep([(-0.074, 0, 0.084), (-0.060, 0, 0.122), (0.060, 0, 0.122), (0.074, 0, 0.084)], "SteelDark", section=flat(0.013, 0.004))


def plastic_chair(m):
    """The one-piece white patio chair: splayed channel legs, dished seat, fanned back slats, flat arms."""
    C, SZ = "ChairPlastic", 0.425
    m.extrude([(-0.225, SZ + 0.006), (-0.060, SZ - 0.012), (0.120, SZ - 0.004), (0.200, SZ - 0.004), (0.238, SZ - 0.030), (0.236, SZ - 0.052),
               (0.222, SZ - 0.050), (0.196, SZ - 0.026), (0.110, SZ - 0.028), (-0.060, SZ - 0.036), (-0.225, SZ - 0.018)], "x", -0.215, 0.215, C)
    for sx in (-1, 1):
        m.boxm((sx * 0.222 - 0.010, -0.235, SZ - 0.060), (sx * 0.222 + 0.010, 0.215, SZ + 0.004), C)       # seat side skirt
        for (tx, ty), (fx, fy), ey in (((0.236, 0.236), (0.275, 0.285), 1), ((0.236, -0.232), (0.262, -0.335), -1)):
            def ell(x, y, a, t, z):                          # an L-section leg, its corner outward
                return [(sx * (x - u), y - ey * v, z) for u, v in ((0, 0), (a, 0), (a, t), (t, t), (t, a), (0, a))]
            m.rings([ell(fx, fy, 0.044, 0.012, 0.0), ell((tx + fx) / 2, (ty + fy) / 2, 0.056, 0.012, SZ / 2), ell(tx, ty, 0.085, 0.014, SZ)], C)
        m.sweep([(sx * x, y, z) for x, y, z in ((0.222, -0.300, 0.665), (0.262, -0.230, 0.650), (0.284, 0.120, 0.640), (0.280, 0.215, 0.622), (0.262, 0.250, 0.560), (0.238, 0.222, SZ - 0.015))],
                C, section=flat(0.024, 0.008))               # arm, curling down to the front leg
        m.sweep([(sx * 0.212, -0.215, SZ - 0.050), (sx * 0.216, -0.290, 0.660), (sx * 0.200, -0.325, 0.765)], C, section=flat(0.020, 0.010))
    m.sweep([(0.205 * math.sin(a), -0.332 - 0.016 * math.cos(a), 0.750 + 0.085 * math.cos(a)) for a in (rad(d) for d in (-88, -60, -30, 0, 30, 60, 88))],
            C, section=flat(0.010, 0.026))                   # top rail
    for i in range(-2, 3):                                   # the slats fan out toward it
        x0, x1 = i * 0.060, i * 0.077
        zt = 0.742 + 0.085 * math.sqrt(1 - (x1 / 0.205) ** 2)
        bar = lambda x, w, y, z: [(x - w, y - 0.007, z), (x + w, y - 0.007, z), (x + w, y + 0.007, z), (x - w, y + 0.007, z)]
        m.rings([bar(x0, 0.021, -0.219, SZ - 0.010), bar(x1, 0.028, -0.290, 0.640), bar(x1, 0.028, -0.343, zt)], C)


def garden_windmill(m):
    """A knee-high lawn windmill: lapped octagonal tower, gallery, door and windows, a red cap, four lattice sails."""
    ph, W, B, R = rad(22.5), "MillWhite", "MillBlue", "MillRed"
    m.rings([circle(q, z, 8, ph) for q, z in ((0.196, 0.0), (0.196, 0.040), (0.178, 0.052))], B)
    r = lambda z: 0.165 - 0.078 * z / 0.60                   # circumradius of the tower
    rows, dz = [], 0.055
    for i in range(10):                                      # lapped boards: each course flares at its foot
        z = 0.050 + i * dz
        rows += [(r(z) + 0.007, z), (r(z + dz) - 0.001, z + dz)]
    m.rings([circle(q, z, 8, ph) for q, z in rows], W)
    m.rings([circle(q, z, 8, ph) for q, z in ((0.110, 0.255), (0.215, 0.268), (0.215, 0.284), (0.110, 0.284))], B)   # gallery deck
    for x, y, _ in circle(0.200, 0, 8, ph):
        m.tube((x, y, 0.280), (x, y, 0.345), W, r=0.0065, sides=4)
    m.sweep(circle(0.200, 0.345, 8, ph), W, section=flat(0.008, 0.006), closed=True)
    ap = math.cos(ph); lean = math.atan2(0.078 * ap, 0.60)

    def wall(face, z, hw, hh, d, mat):                       # a plate on tower face `face` (0 = the front, +y)
        a = face * rad(45); o, up = Vector((math.sin(a), math.cos(a), 0)), Vector((0, 0, 1))
        m.obox(o * (r(z) * ap + 0.004) + up * z, o.cross(up), up * math.cos(lean) - o * math.sin(lean), o * math.cos(lean) + up * math.sin(lean), hw, hh, d, mat)
    wall(0, 0.130, 0.044, 0.078, 0.008, B); wall(0, 0.126, 0.034, 0.068, 0.012, R)
    for face, z in ((2, 0.17), (6, 0.17), (4, 0.17), (0, 0.42), (3, 0.44), (5, 0.44)):
        wall(face, z, 0.028, 0.032, 0.008, B); wall(face, z, 0.020, 0.024, 0.011, "SignInk"); wall(face, z, 0.003, 0.024, 0.013, W)
    m.rings([circle(q, z, 8, ph) for q, z in ((0.090, 0.590), (0.116, 0.598), (0.112, 0.632), (0.088, 0.682), (0.048, 0.716), (0.012, 0.728))], R)
    hub = Vector((0, 0.150, 0.650))
    m.tube((0, 0.050, 0.645), hub + Vector((0, 0.022, 0)), "SteelDark", r=0.013, sides=8)
    m.lathe([(0.030, -0.014), (0.034, 0.0), (0.030, 0.014), (0.012, 0.030)], hub, (0, 1, 0), R, segs=8)

    def sail():                                              # along +z from the hub, facing +y
        m.boxm((-0.008, -0.007, 0.020), (0.008, 0.007, 0.340), R)
        m.boxm((0.084, -0.005, 0.085), (0.094, 0.005, 0.335), W)
        m.boxm((0.046, -0.0045, 0.087), (0.054, 0.0045, 0.333), W)
        for i in range(5):
            m.boxm((0.004, -0.004, 0.085 + 0.060 * i), (0.089, 0.004, 0.095 + 0.060 * i), W)
    for k in range(4):
        m.onto(Matrix.Translation(hub) @ Matrix.Rotation(rad(38 + 90 * k), 4, "Y") @ Matrix.Rotation(rad(9), 4, "Z"), sail)


# --------------------------------------------------------------------------------------------------- the kit
BUILD = {
    "traffic-cone": traffic_cone, "delineator": delineator, "sawhorse": sawhorse, "sandwich-sign-work": sandwich_sign_work,
    "water-barrier": water_barrier, "old-tire": old_tire, "hay-bale": hay_bale,
    "sandwich-sign-eggs": sandwich_sign_eggs, "bird-bath-pedestal": bird_bath_pedestal, "bird-bath-bowl": bird_bath_bowl,
    "wheelbarrow": wheelbarrow, "trash-can": trash_can, "trash-can-lid": trash_can_lid, "plastic-chair": plastic_chair,
    "garden-windmill": garden_windmill,
}


def finish(name):
    for k, (col, rough) in MATS.items():
        P.material(k, col, rough)
    m = Prop(); BUILD[name](m)
    ob = m.finish(name); me = ob.data
    lo = [min(v.co[i] for v in me.vertices) for i in range(3)]; hi = [max(v.co[i] for v in me.vertices) for i in range(3)]
    assert abs(lo[2]) < 0.004, f"{name}: lowest point at {lo[2]:.4f}, it was not modelled standing on the ground"
    me.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))); me.update()
    used = sorted({p.material_index for p in me.polygons})   # only the slots this prop wears
    mats, idx = [me.materials[i] for i in used], [used.index(p.material_index) for p in me.polygons]
    me.materials.clear()
    for mt in mats:
        me.materials.append(mt)
    me.polygons.foreach_set("material_index", idx)
    print(f"  {name:20s} {P.tris(ob):5d} tris  {len(mats)} materials  glTF size [{hi[0]-lo[0]:.3f}, {hi[2]-lo[2]:.3f}, {hi[1]-lo[1]:.3f}]")
    return ob


def main():
    names = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    bad = 0
    for name in names or BUILD:                              # each .glb from a scene of its own
        P.reset()
        ob = finish(name)
        bad += P.check_normals(ob, 1500)
        P.export_glb([ob], f"{MODELS}/{name}.glb")
    if not names:                                            # the source view: the whole kit in a row
        P.reset(); x = 0.0
        for name in BUILD:
            ob = finish(name); x += ob.dimensions.x / 2; ob.location.x = x; x += ob.dimensions.x / 2 + 0.4
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND, compress=True)
    if bad:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
