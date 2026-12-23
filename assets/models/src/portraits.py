"""
DEC-832 — speaker PORTRAITS.  One parametric low-poly bust + a recipe per face, rendered small.

Built for: Blender 5.2, headless:
    blender -b --python-exit-code 1 --python assets/models/src/portraits.py [-- [--big=<dir>] [name ...]]
Targets: assets/portraits/<name>.png (128 px = 2x the dialogue card's 64 px slot; src/portraits.js picks one).
--big=<dir> writes 256 px copies there instead, for a review sheet.
Style: .planning/research/ART-STYLE.md (flat colour, faceted, no textures).

Units: the head is 1 tall, chin at z 0, crown at z 1; the face looks down -Y; +X is screen right.  Everything is laid on
two lofted surfaces, HEAD and TORSO, through Surf.at / Surf.pt, so a feature follows the skull when a recipe changes it.
u = angle round the head in degrees, 0 at the nose, +-180 at the nape.
"""
import bmesh, bpy, math, os, random, sys
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT_DIR = os.path.join(ROOT, "assets", "portraits")
RES = 128
BG = "#C9BFA6"   # UI palette --r-rule
INK = "#2B2620"  # UI palette --r-ink: pupils, dark frames
EYE_WHITE = "#EFE8DA"


# -- Mesh helpers ---------------------------------------------------------------------------------

def rgb(hex_):
    return [int(hex_[i:i + 2], 16) for i in (1, 3, 5)]


def tint(hex_, *k):
    """The colour times k (one factor, or one per channel)."""
    k = k * 3 if len(k) == 1 else k
    return "#%02X%02X%02X" % tuple(min(255, int(c * f)) for c, f in zip(rgb(hex_), k))


def material(hex_, emit=False):
    key = hex_ + ("E" if emit else "")
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    s = t.nodes.new("ShaderNodeEmission" if emit else "ShaderNodeBsdfDiffuse")
    lin = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in (c / 255 for c in rgb(hex_))]
    s.inputs[0].default_value = (*lin, 1)
    t.links.new(s.outputs[0], t.nodes.new("ShaderNodeOutputMaterial").inputs[0])
    return m


def link(me, hex_, emit=False):
    me.materials.append(material(hex_, emit))
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("part", me))


def mesh(verts, faces, hex_, emit=False):
    me = bpy.data.meshes.new("part")
    me.from_pydata([tuple(v) for v in verts], [], faces)
    link(me, hex_, emit)


def loft(rings, hex_, caps=(True, True), wrap=True):
    n = len(rings[0])
    v = [p for r in rings for p in r]
    f = []
    for i in range(len(rings) - 1):
        for j in range(n if wrap else n - 1):
            a, b = i * n + j, i * n + (j + 1) % n
            f.append((a, b, b + n, a + n))
    if caps[0]:
        f.append(tuple(range(n)))
    if caps[1]:
        f.append(tuple(range(len(v) - n, len(v))))
    mesh(v, f, hex_)


def blob(c, r, hex_, seed=0, squash=(1, 1, 1), jit=0.12):
    rnd = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1)
    for v in bm.verts:
        k = r * (1 + rnd.uniform(-jit, jit))
        v.co = Vector([v.co[i] * squash[i] * k + c[i] for i in range(3)])
    me = bpy.data.meshes.new("blob")
    bm.to_mesh(me)
    bm.free()
    link(me, hex_)


def tube(a, b, r, hex_, n=4):
    a, b = Vector(a), Vector(b)
    q = (b - a).to_track_quat("Z", "Y")
    ring = [q @ Vector((math.cos(k * math.tau / n) * r, math.sin(k * math.tau / n) * r, 0)) for k in range(n)]
    loft([[a + p for p in ring], [b + p for p in ring]], hex_)


def keys(table):
    """(u, value) keyframes -> f(u); a table with no negative u is mirrored."""
    sym = all(k[0] >= 0 for k in table)

    def f(u):
        u = abs(u) if sym else u
        if u <= table[0][0]:
            return table[0][1]
        for (a, x), (b, y) in zip(table, table[1:]):
            if u <= b:
                return x + (y - x) * (u - a) / (b - a)
        return table[-1][1]
    return f


class Surf:
    """Lofted body: rings of (z, half width, front y, centre y, back y), superellipse section of power p."""

    def __init__(self, rings, p):
        self.rings, self.p = sorted(rings), p

    def ring(self, z):
        r = self.rings
        z = max(r[0][0], min(r[-1][0], z))
        for a, b in zip(r, r[1:]):
            if z <= b[0]:
                t = (z - a[0]) / (b[0] - a[0])
                return [x + (y - x) * t for x, y in zip(a, b)]

    def pt(self, u, z, off=0.0):
        _, w, yf, yc, yb = self.ring(z)
        s, c, e = math.sin(math.radians(u)), math.cos(math.radians(u)), 2 / self.p
        depth = (yf - yc - off) if c > 0 else (yb - yc + off)
        return Vector(((w + off) * math.copysign(abs(s) ** e, s), yc + depth * abs(c) ** e, z))

    def at(self, x, z, off=0.0):
        """The point on the FRONT at sideways x."""
        _, w, yf, yc, _ = self.ring(z)
        return Vector((x, yc + (yf - yc) * max(0, 1 - (abs(x) / w) ** self.p) ** (1 / self.p) - off, z))

    def solid(self, hex_):
        loft([[self.pt(u, r[0]) for u in COLS] for r in self.rings], hex_)

    def plate(self, x, z, w, h, hex_, off=0.012, tilt=0.0, n=6, thick=0.03, arc=0.0):
        """An n-gon prism lying on the surface; n=4 is a bar, tilt in degrees, arc bends a bar's ends up."""
        t = (self.at(x + 0.02, z) - self.at(x - 0.02, z)).normalized()
        up = Vector((0, 0, 1))
        nrm = t.cross(up)
        c = self.at(x, z) + nrm * off
        if n == 4:
            loop = [(-1, -1), (0, -1), (1, -1), (1, 1), (0, 1), (-1, 1)]
        else:
            loop = [(math.cos((k + 0.5) * math.tau / n), math.sin((k + 0.5) * math.tau / n)) for k in range(n)]
        co, si = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
        pts = []
        for a, b in loop:
            a, b = a * w, b * h + arc * a * a
            pts.append(c + t * (a * co - b * si) + up * (a * si + b * co))
        loft([[p - nrm * thick for p in pts], pts], hex_)

    def patch(self, rows, hex_, off=0.02):
        """A sheet on the front: rows of (z, x from, x to)."""
        loft([[self.at(a + (b - a) * k / 4, z, off) for k in range(5)] for z, a, b in rows], hex_, (False, False), wrap=False)


# -- The bust -------------------------------------------------------------------------------------

SKIN = {"pale": "#E6B492", "fair": "#D99E78", "tan": "#BE7F56", "olive": "#AC7549", "brown": "#87552F", "deep": "#5E3920"}
HAIR = {"black": "#2A2422", "brown": "#553522", "chest": "#7A4526", "ginger": "#B4531F", "blond": "#CFA04C",
        "grey": "#918C84", "white": "#D5D0C5", "salt": "#6B655E"}
N = 16
COLS = [-180 + (k + 0.5) * 360 / N for k in range(N)]

# Hair: where the shell ends, u -> z (hairline at the front, over the ear at ~95, nape at 180).
CUTS = {
    "crop":   [(0, .84), (35, .82), (58, .72), (75, .56), (105, .56), (125, .36), (180, .24)],
    "part":   [(-105, .54), (-75, .56), (-58, .70), (-34, .74), (-10, .82), (15, .87), (36, .84), (58, .72), (75, .56), (105, .54)],
    "bob":    [(0, .80), (24, .80), (46, .72), (62, .30), (85, .10), (180, .06)],
    "fringe": [(0, .69), (34, .69), (50, .60), (62, .26), (85, .04), (180, .02)],
    "long":   [(0, .84), (20, .82), (46, .70), (64, .18), (85, -.32), (180, -.36)],
    "swept":  [(-180, -.10), (-85, -.10), (-64, .16), (-46, .62), (-20, .70), (12, .84), (34, .82), (50, .70), (64, .14),
               (85, -.16), (180, -.10)],
    "back":   [(0, .85), (35, .83), (58, .74), (76, .60), (105, .58), (125, .38), (180, .28)],
    "bald":   [(0, .54), (105, .54), (125, .36), (180, .26)],
}


def hang(S, u, z, o, pin=.36, flare=0.0):
    """The point o off S at (u, z); below z=pin it hangs from that ring, flaring (hair past the jaw, a long beard)."""
    if z >= pin:
        return S.pt(u, z, o)
    p, k = S.pt(u, pin, o), 1 + flare * (pin - z)
    return Vector((p.x * k, p.y * k, z))


def shell(S, cols, top, bot, off, hex_, rows=6, closed=False, seed=1, jit=0.012, pin=0.36, flare=0.0):
    """A skin of thickness off(z) over S between bot(u) and top(u). Below z=pin it hangs from that ring, flaring."""
    rnd = random.Random(seed)

    def P(u, z, o):
        return hang(S, u, z, o, pin, flare)

    grid = [[P(u, bot(u), -.03) for u in cols]]
    for i in range(rows + 1):
        row = []
        for u in cols:
            z = bot(u) + (top(u) - bot(u)) * i / rows
            row.append(P(u, z, off(z) + rnd.uniform(-jit, jit)) + Vector((0, 0, off(z) * max(0, z - .75) * 3)))
        grid.append(row)
    if not closed:
        grid.append([P(u, top(u), -.03) for u in cols])
    loft(grid, hex_, (False, closed), wrap=closed)


def hat(H, rings, hex_, front, back, off, brim=None):
    """rings: (height, scale x, scale y) of the band outline; brim: (reach(u), lift(u)). Returns the band's z(u)."""
    def band(u):
        return front + (back - front) * (1 - math.cos(math.radians(u))) / 2
    base = [H.pt(u, band(u), off) for u in COLS]
    mid = sum(p.y for p in base) / N
    loft([[Vector((p.x * sx, mid + (p.y - mid) * sy, p.z + h)) for p in base] for h, sx, sy in rings], hex_)
    if brim:
        reach, lift = brim
        a, b, t = [], [], Vector((0, 0, .03))
        for k in range(32):
            u = -180 + (k + .5) * 360 / 32
            p = H.pt(u, band(u), off - .02)
            a.append(p)
            b.append(p + Vector((p.x, p.y - mid, 0)).normalized() * (reach(u) + .02) + Vector((0, 0, lift(u))))
        loft([a, b, [p + t for p in b], [p + t for p in a]], hex_, (False, False))
    return band


HATS = {   # rings, front z, back z, brim (reach, lift)
    "cap":    ([(0, 1, 1), (.14, 1, 1), (.27, .86, .88), (.36, .5, .52)], .74, .60,
               (keys([(0, .30), (32, .27), (52, .10), (62, 0)]), keys([(0, -.06), (50, -.12)]))),
    "beanie": ([(0, 1.05, 1.05), (.13, 1.07, 1.07), (.135, 1, 1), (.28, .9, .9), (.38, .55, .55)], .72, .52, None),
    "cowboy": ([(0, 1, 1), (.20, .94, .94), (.38, .80, .86), (.45, .56, .80), (.38, .22, .62)], .76, .64,
               (keys([(0, .24), (90, .26), (180, .22)]), keys([(0, -.05), (50, .04), (90, .16), (130, .06), (180, -.04)]))),
    "bucket": ([(0, 1.02, 1.02), (.26, .86, .86), (.31, .74, .74)], .74, .62, (keys([(0, .17)]), keys([(0, -.13)]))),
    "straw":  ([(0, 1, 1), (.24, .88, .88), (.33, .66, .66)], .76, .62, (keys([(0, .32)]), keys([(0, -.04), (90, -.06)]))),
    "flat":   ([(0, 1, 1), (.10, 1.08, 1.10), (.24, .98, 1.02), (.33, .5, .5)], .76, .62,
               (keys([(0, .15), (40, .10), (58, 0)]), keys([(0, -.05)]))),
    "paper":  ([(0, 1, 1), (.26, .94, 1.06), (.265, .3, .98), (.30, .05, .9)], .78, .70, None),
    "scarf":  ([(0, 1, 1), (.14, .98, .98), (.25, .84, .84), (.31, .4, .4)], .80, .42, None),
}


# Beard: how low it hangs at the chin, how thick; its top edge, u -> z.
BEARDS = {"short": (-.03, .035), "full": (-.13, .065), "long": (-.36, .075)}
BEARD_TOP = [(0, .15), (17, .15), (30, .30), (62, .34), (80, .48), (98, .56)]


def beard_low(low):
    return [(0, low), (28, low * .8), (56, .06), (98, .34)]


def skull(width=1.0, jaw=1.0, long=1.0):
    """The head surface of a recipe, and Z(z), which stretches a face height with it. people.py stands on the same skull."""
    w = width

    def Z(z):
        return z * long + (1 - long) * .5

    return Surf([(Z(z), x * w, f, c, b) for z, x, f, c, b in [
        (0, .13 * jaw, -.36, -.22, -.08), (.07, .215 * jaw, -.405, -.18, .06), (.19, .285 * jaw, -.395, -.08, .20),
        (.34, .335, -.385, -.02, .31), (.50, .36, -.365, 0, .39), (.66, .365, -.385, 0, .42), (.80, .34, -.345, .01, .41),
        (.91, .26, -.235, .02, .33), (.985, .11, -.08, .03, .17)]], 2.35), Z


def bust(skin="fair", hair="brown", cut="crop", vol=.05, wear=None, wear_col="#C4302A", panel=None, glasses=None,
         beard=None, tache=None, top="shirt", col="#2F6FA8", under="#E9E1CB", jaw=1.0, width=1.0, long=1.0, neck=.17,
         shoulders=1.0, age=False, smile=.02, brow=0, brow_w=.016, eye=INK, nose=1.0, lips=None, bun=None,
         freckles=False, earring=None, curl=False, seed=1):
    sk, hr = SKIN[skin], HAIR[hair]
    shade, dark = tint(sk, .78), tint(col, .72)
    w = width

    H, Z = skull(w, jaw, long)
    H.solid(sk)

    # Neck and torso
    loft([[Vector((math.sin(k * math.tau / 10) * neck * r, .05 + math.cos(k * math.tau / 10) * neck * r, z)) for k in range(10)]
          for z, r in ((-.34, 1.15), (-.12, 1), (.2, 1))], sk)
    s = shoulders
    T = Surf([(-1.3, .80 * s, -.40, 0, .34), (-.62, .80 * s, -.38, .02, .34), (-.46, .74 * s, -.32, .04, .32),
              (-.33, .56 * s, -.25, .06, .29), (-.22, .33 * s, -.18, .06, .26), (-.15, neck + .055, -.155, .05, .26)], 2.3)
    T.solid(col)

    def opening(depth, half, hex_):
        T.patch([(-.15, -half, half), (-.26, -half * .9, half * .9), (-.15 - depth, -.01, .01)], hex_, .018)

    if top == "shirt":
        opening(.22, .13, sk)
    if top in ("jacket", "vest"):
        opening(.75, .19, under)
    if top in ("shirt", "jacket", "vest"):
        drop = .60 if top == "jacket" else .24   # lapels, or collar points
        for d in (-1, 1):
            T.patch([(-.13, d * .10, d * .24), (-.13 - drop * .45, d * .10, d * .27), (-.13 - drop, d * .04, d * .09)], dark, .04)
    if top == "tee":
        opening(.13, .17, sk)
    if top in ("crew", "overalls", "apron"):
        neckline = [T.pt(u, -.16, .02) for u in COLS]
        loft([[Vector((p.x * k, .05 + (p.y - .05) * k, p.z + dz)) for p in neckline]
              for k, dz in ((1.08, -.05), (1.04, .05), (.85, .07))], dark, (False, False))
    if top in ("overalls", "apron"):
        for d in (-1, 1):
            T.patch([(-.20, d * .17, d * .27), (-.40, d * .19, d * .31), (-.60, d * .19, d * .32)], under, .03)
        T.patch([(-.52, -.33, .33), (-.9, -.36, .36)], under, .035)
    if top == "vest":
        for d in (-1, 1):
            T.patch([(z, d * .30, d * .42) for z in (-.29, -.33, -.40, -.46, -.62, -.95)], "#E9E1CB", .035)

    # Face
    for d in (-1, 1):
        x = d * .145 * w
        H.plate(x, Z(.505), .068, .044, EYE_WHITE, .004, n=8)
        H.plate(d * .142 * w, Z(.502), .034, .040, eye, .010)
        H.plate(x, Z(.548), .078, .014, shade, .016, n=4, tilt=-d * 4, arc=-.010)
        H.plate(d * .150 * w, Z(.615), .085, brow_w, HAIR["grey"] if hair == "white" else hr, .022, n=4, tilt=d * brow, arc=-.014)
        blob(H.pt(d * 92, Z(.46), .01), .075, sk, 3, (.55, .8, 1.15), .05)
        if earring:
            blob(H.pt(d * 86, Z(.355), .035), .034, earring, jit=0)
        if age:   # a cheek fold, and a line under the eye
            H.plate(x, Z(.275), .010, .060, shade, .006, n=4, tilt=d * 24)
            H.plate(x, Z(.443), .055, .009, shade, .006, n=4, arc=.010)
        if freckles:
            for fx, fz in ((.13, .38), (.18, .40), (.22, .37), (.165, .355)):
                H.plate(d * fx * w, Z(fz), .010, .010, shade, .006, n=5)
    b, f = H.at(0, Z(.55), .005), .068 * nose
    mesh([b + Vector((-.028, .01, 0)), b + Vector((.028, .01, 0)), H.at(0, Z(.345), .115 * nose),
          H.at(-f, Z(.325), -.01), H.at(f, Z(.325), -.01), H.at(0, Z(.300), -.01)],
         [(0, 1, 2), (0, 2, 3), (1, 4, 2), (3, 2, 5), (2, 4, 5)], sk)
    H.plate(0, Z(.195), .095, .022 if lips else .016, lips or tint(sk, .66, .46, .46), .010, n=4, arc=smile)
    if smile > .025:
        H.plate(0, Z(.200), .070, .008, EYE_WHITE, .016, n=4, arc=smile)

    # Headwear first: it says where the hair starts
    band = None
    if wear:
        rings, fr, bk, brim = HATS[wear]
        band = hat(H, rings, wear_col, fr, bk, vol + .025, brim)
        if panel:
            q = [H.pt(u, band(u), vol + .045) for u in (-34, -11, 11, 34)]
            loft([q, [p + Vector((0, 0, .14)) for p in q]], panel, (False, False), wrap=False)
        if wear in ("cowboy", "straw"):
            hat(H, [(.015, 1.02, 1.02), (.08, 1, 1)], "#5C3E26" if wear == "cowboy" else "#C4302A", fr, bk, vol + .03)

    # Hair
    if cut:
        line = keys(CUTS[cut])
        if band or cut == "bald":
            top_z = (lambda u: band(u) + .03) if band else (lambda u: .74)
            for d in (-1, 1):
                cols = [d * u for u in range(74 if cut == "bald" else 28, 181, 15)][::d]
                shell(H, cols, top_z, lambda u: min(line(u), top_z(u) - .02), lambda z: vol * (min(1, max(.1, (.74 - z) * 6)) if cut == "bald" else 1), hr, seed=seed, flare=.12)
        else:
            shell(H, COLS, lambda u: .985, line, lambda z: vol, hr, rows=7, closed=True, seed=seed, flare=.15)
        if curl:   # lumps along the shell
            rnd = random.Random(seed)
            for u in range(-170, 180, 20):
                for k in range(5):
                    z = line(u) + .05 + (1 - line(u)) * k / 4.4
                    if not band or z < band(u) - .02:
                        blob(H.pt(u + rnd.uniform(-6, 6), min(z, .97), vol * .8), rnd.uniform(.085, .12), hr, u + k * 7, jit=.16)
    if bun == "top":
        blob((0, .10, 1.09), .16, hr, 5, (1, 1, .85))
    if bun == "pony":   # high off the crown, falling behind to one side
        for c, r, sq in (((.10, .34, .95), .13, 1), ((.30, .46, .84), .15, 1.1), ((.42, .48, .60), .14, 1.5), ((.44, .46, .36), .09, 1.5)):
            blob(c, r, hr, 6, (1, 1, sq))
    if bun == "braids":
        for d in (-1, 1):
            for k in range(5):
                blob((d * (.34 + .015 * k), -.10 - .035 * k, .20 - .12 * k), .085 - .006 * k, hr, k, (1, .9, .95))
            blob((d * .40, -.27, -.40), .05, "#C4302A", 2)

    # Face hair
    if beard:
        low, thick = BEARDS[beard]
        shell(H, [-98 + k * 14 for k in range(15)], keys(BEARD_TOP), keys(beard_low(low)), lambda z: thick * (1 if z < .3 else .6), hr, rows=5,
              pin=.10, flare=0 if beard == "short" else -.9, seed=seed)
        tache = tache or "small"
    if tache:
        big = tache == "big"
        for d in (-1, 1):
            H.plate(d * .068, Z(.258), .085, .042 if big else .028, hr, .045, n=4, tilt=-d * (20 if big else 14), thick=.06)

    if glasses:
        colour, r, sides = glasses
        inner = []
        for d in (-1, 1):
            c, t = H.at(d * .150 * w, Z(.50), .055), Vector((1, d * .22, 0)).normalized()
            pts = [c + (t * math.cos(a) * 1.12 + Vector((0, 0, math.sin(a)))) * r for a in ((k + .5) * math.tau / sides for k in range(sides))]
            for p, q in zip(pts, pts[1:] + pts[:1]):
                tube(p, q, .013, colour)
            tube(c + t * d * r * 1.08, H.pt(d * 88, Z(.53), .03), .011, colour)
            inner.append(c - t * d * r * 1.05)
        tube(*inner, .012, colour)


def phone():
    """The ring card's own picture: an open flip phone."""
    R = Matrix.Translation((0, 0, .39)) @ Matrix.Scale(.88, 4) @ Matrix.Rotation(math.radians(-12), 4, "Y") @ Matrix.Rotation(math.radians(8), 4, "Z")

    def box(x, y, z, hx, hy, hz, hex_, lean):
        M = R @ Matrix.Rotation(math.radians(lean), 4, "X")
        c = .22 * min(hx, hz)
        out = [(-hx + c, -hz), (hx - c, -hz), (hx, -hz + c), (hx, hz - c), (hx - c, hz), (-hx + c, hz), (-hx, hz - c), (-hx, -hz + c)]
        loft([[M @ Vector((x + a, y + s * hy, z + b)) for a, b in out] for s in (-1, 1)], hex_)

    box(0, 0, -.38, .28, .06, .36, "#2F6FA8", -14)
    box(0, 0, .38, .28, .05, .36, "#2F6FA8", 8)
    box(0, -.06, .40, .21, .01, .23, INK, 8)
    box(0, -.075, .41, .175, .01, .19, "#B9CC8A", 8)
    for i in range(3):
        for k in range(4):
            box(-.16 + .16 * i, -.07, -.20 - .125 * k, .056, .02, .040, "#F4ECD6", -14)
    box(.21, .03, .84, .032, .03, .14, INK, 8)


# -- Recipes --------------------------------------------------------------------------------------

CAST = {
    # Mom: warm, fifty-odd, a soft bob, red reading glasses, mustard cardigan.
    "mom": dict(skin="fair", hair="chest", cut="bob", vol=.09, glasses=("#C4302A", .092, 8), top="jacket", col="#A8862A", under="#F4ECD6", width=1.04,
                age=True, smile=.035, lips="#A8483C", shoulders=.86, neck=.15, jaw=.95, earring="#F4ECD6", brow=-6),
    # Uncle Larry: the carefree mentor, trucker cap, big grey moustache, denim jacket.
    "larry": dict(skin="tan", hair="grey", wear="cap", wear_col="#B5622A", panel="#F4ECD6", tache="big", top="jacket", col="#3D5A78",
                  age=True, smile=.035, jaw=1.08, nose=1.25, brow=-8, brow_w=.022, neck=.19),
    # Katie: the best friend, Billy's age, ginger ponytail, freckles, olive jacket.
    "katie": dict(skin="pale", hair="ginger", cut="part", vol=.055, bun="pony", top="jacket", col="#556B1C", under="#F4ECD6", smile=.045,
                  freckles=True, shoulders=.80, neck=.14, jaw=.90, nose=.85, lips="#B0564A", eye="#33502A", brow=-5),
    # The manager, "greasebeard": wide, scowling, black beard, paper hat, red shirt and apron.
    "manager": dict(skin="fair", hair="black", wear="paper", wear_col="#F4ECD6", beard="full", top="apron", col="#C4302A", under="#F4ECD6",
                    width=1.10, jaw=1.22, neck=.23, shoulders=1.08, smile=-.03, brow=16, brow_w=.028, nose=1.2),
    # Dell Marrow (DEC-716): retired surveyor, past sixty, dry; bald, white fringe, thin frames, orange site vest.
    "dell": dict(skin="fair", hair="white", cut="bald", vol=.055, glasses=(INK, .088, 6), top="vest", col="#D9661F", under="#8C8462", age=True,
                 smile=-.008, width=.93, long=1.05, jaw=.92, neck=.15, shoulders=.9, nose=1.2, brow=3, tache="small"),
    "phone": None,
}
# The generated people: src/portraits.js picks by a hash of the name, within the sex the name was rolled with.
ROUND = (INK, .098, 8)
POOL_M = [
    dict(skin="tan", hair="brown", cut="part", vol=.07, beard="short", top="jacket", col="#7A4A2A"),
    dict(skin="fair", hair="white", wear="cowboy", wear_col="#8A6A42", tache="big", top="shirt", col="#7C2F2A", age=True, nose=1.15, long=1.04, width=.96),
    dict(skin="deep", hair="black", vol=.03, beard="short", glasses=ROUND, top="crew", col="#A8862A", smile=.035),
    dict(skin="pale", hair="ginger", wear="beanie", wear_col="#3F5E4A", beard="long", top="shirt", col="#8A3B2A", jaw=1.1, width=1.04, neck=.2),
    dict(skin="brown", hair="salt", wear="cap", wear_col="#2F4F7A", top="overalls", col="#C9BFA6", under="#35506E", age=True, jaw=1.1, shoulders=1.05, nose=1.2),
    dict(skin="fair", hair="blond", cut="part", vol=.09, top="tee", col="#3E7F7A", smile=.035, jaw=.95, width=.95, shoulders=.92),
    dict(skin="olive", hair="black", cut="back", vol=.075, tache="small", top="shirt", col="#E4DBC2", brow=4, brow_w=.024, nose=1.2),
    dict(skin="pale", hair="grey", cut="bald", beard="full", top="overalls", col="#A33A2C", under="#3D5A78", age=True, width=1.08, jaw=1.12, neck=.22),
    dict(skin="brown", hair="black", vol=.07, curl=True, top="jacket", col="#6B7A3A", under="#C4302A", smile=.035, jaw=.96),
    dict(skin="tan", hair="grey", wear="flat", wear_col="#5B5A55", glasses=("#5C3E26", .098, 4), top="crew", col="#4B5E6E", age=True, long=1.04, jaw=.92, width=.94, neck=.15, smile=0),
]
POOL_F = [
    dict(skin="tan", hair="brown", cut="long", vol=.06, col="#B5622A", lips="#96463A", smile=.035),
    dict(skin="fair", hair="white", cut="bob", vol=.08, curl=True, glasses=("#2F6FA8", .096, 8), top="crew", col="#7E5A86", age=True, lips="#A8564C"),
    dict(skin="deep", hair="black", vol=.10, curl=True, top="jacket", col="#C4902A", under="#F4ECD6", earring="#A8862A", lips="#7A2F2C", smile=.035),
    dict(skin="pale", hair="blond", bun="braids", wear="straw", wear_col="#D8BC78", top="overalls", col="#E4DBC2", under="#3D5A78", lips="#B0564A", smile=.035),
    dict(skin="olive", hair="black", cut="fringe", vol=.055, top="tee", col="#A33A2C", lips="#8E3E34", glasses=ROUND, smile=0),
    dict(skin="brown", wear="scarf", wear_col="#2F7A74", hair="black", cut=None, top="crew", col="#D3B27A", lips="#7E342E", earring="#A8862A", smile=.03),
    dict(skin="fair", hair="grey", cut="back", vol=.055, bun="top", col="#4E6B4A", age=True, lips="#9C544A", nose=1.1, brow=3, smile=-.005, width=.95),
    dict(skin="tan", hair="chest", cut="bob", wear="cap", wear_col="#A33A2C", top="vest", col="#5B6B7A", lips="#96463A"),
    dict(skin="pale", hair="black", cut="swept", vol=.07, top="jacket", col="#5C3E26", under="#C9BFA6", lips="#A3342F", brow=4, smile=.012),
    dict(skin="brown", hair="salt", vol=.06, wear="bucket", wear_col="#7A8250", col="#C08A4A", age=True, lips="#7E3E34", smile=.035),
]
SLIGHT = dict(jaw=.92, neck=.145, shoulders=.84, nose=.9, brow=-4, brow_w=.012)
FACES = {**CAST, **{f"m{i}": r for i, r in enumerate(POOL_M)}, **{f"f{i}": {**SLIGHT, **r} for i, r in enumerate(POOL_F)}}


# -- Render rig -----------------------------------------------------------------------------------

def scene(res):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    R = sc.render
    R.engine = "BLENDER_EEVEE"
    R.resolution_x = R.resolution_y = res
    R.resolution_percentage = 100
    R.image_settings.file_format = "PNG"
    R.image_settings.color_mode = "RGB"
    R.image_settings.compression = 100
    R.dither_intensity = 0   # ART-STYLE: dither defeats PNG's filters, and the stamps make every re-run a new file
    for p in R.bl_rna.properties:
        if p.identifier.startswith("use_stamp") and not p.is_readonly:
            setattr(R, p.identifier, False)
    sc.view_settings.view_transform = "Standard"
    w = bpy.data.worlds.new("Sky")
    sc.world = w
    w.use_nodes = True
    n = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    n.inputs[0].default_value = (.80, .88, 1, 1)
    n.inputs[1].default_value = .62
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy, sun.data.angle, sun.data.color = 2.6, .1, (1, .95, .86)
    sun.rotation_euler = Vector((-.55, -1, .85)).to_track_quat("Z", "Y").to_euler()
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type, cam.data.ortho_scale = "ORTHO", 1.60
    v, aim = Vector((math.sin(math.radians(20)), -math.cos(math.radians(20)), .06)).normalized(), Vector((0, 0, .44))
    q = v.to_track_quat("Z", "Y")
    cam.location, cam.rotation_euler = aim + v * 6, q.to_euler()
    mesh([aim - v * 3 + q @ Vector((x, y, 0)) for x, y in ((-3, -3), (3, -3), (3, 3), (-3, 3))], [(0, 1, 2, 3)], BG, emit=True)
    return sc


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    big = next((a[6:] for a in args if a.startswith("--big=")), None)
    out = big or OUT_DIR
    os.makedirs(out, exist_ok=True)
    for name in [a for a in args if not a.startswith("--")] or FACES:
        sc = scene(256 if big else RES)
        if FACES[name]:
            bust(**FACES[name])
        else:
            phone()
        sc.render.filepath = os.path.join(out, f"{name}.png")
        bpy.ops.render.render(write_still=True)
