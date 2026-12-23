"""
DEC-836 — PEOPLE: static low-poly figures, the same people as the portraits.  One generator, one .glb per person and pose.

A face is a recipe in portraits.py (FACES).  This file reads that table, its colours and its skull, and adds only what a
bust cannot show: BODY below (height, girth, trousers or skirt, shoes, what the idle arm does).

Built for: Blender 5.x  |  Targets: assets/models/person-<face>-<pose>.glb  ·  rows: data/people.js
Style brief: .planning/research/ART-STYLE.md  ·  Mechanics: .planning/research/ASSETS.md

Run headless (DEC-115), all or some; it writes into THIS checkout:
    blender -b --python-exit-code 1 --python assets/models/src/people.py [-- katie-sit m4-wave ...]
The review sheet (every figure beside its portrait, the truck and a 1 m bar), from the .glb files as shipped:
    blender -b --python-exit-code 1 --python assets/models/src/people.py -- --sheet=<file.png>

FRAME.  Built facing -Y like the portraits, in metres for a 1.75 m person, then scaled to the person's height and turned to
Blender +Y (glTF -Z).  The origin is on the ground at the middle of the feet, seated figures too.  +X is the figure's LEFT.
Every part is a closed solid except small decals (eyes, mouth, a belt), which lie a few mm proud of one.
"""
import bmesh, bpy, math, os, random, sys
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mod_partlib as P
import portraits as F

rad = math.radians
V = Vector
UP = V((0, 0, 1))
N = 12
COLS = [-180 + (k + .5) * 360 / N for k in range(N)]
TORSO = [-180 + k * 36 + 18 for k in range(10)]
HEAD = V((.268, .262, .248))   # metres per head unit: wider and shorter than the portrait's bust, whose heads run long

# What the bust cannot show.  h: height, m.  build: girth.  idle: the left arm of the standing poses.  roll: sleeves to the elbow.
JEANS, DARK, KHAKI, BROWN = "#35506E", "#2F2D33", "#7A6A4A", "#4A3524"
BOOT, BLACK = "#4A3020", "#26231F"
BODY = {
    "mom":     dict(h=1.64, build=1.04, skirt="#35506E", apron="#F4ECD6", trim="#C4302A", shoes=BOOT, idle="hip"),
    "larry":   dict(h=1.78, build=1.08, pants=KHAKI, shoes=BOOT, idle="pocket"),
    "katie":   dict(h=1.67, build=.95, pants=JEANS, shoes=BOOT, idle="hip"),
    "manager": dict(h=1.80, build=1.28, pants=DARK, shoes=BLACK, idle="hip", roll=True),
    "dell":    dict(h=1.73, build=.92, pants=KHAKI, shoes=BOOT, idle="pocket"),
    "m0": dict(h=1.80, pants=JEANS, shoes=BOOT, idle="pocket"),
    "m1": dict(h=1.83, build=.97, pants=JEANS, shoes=BOOT, idle="hip"),
    "m2": dict(h=1.77, pants=DARK, shoes=BLACK, idle="down"),
    "m3": dict(h=1.82, build=1.16, pants=BROWN, shoes=BLACK, idle="hip", roll=True),
    "m4": dict(h=1.76, build=1.12, shoes=BOOT, idle="pocket"),
    "m5": dict(h=1.79, build=.92, pants=KHAKI, shoes=BLACK, idle="down"),
    "m6": dict(h=1.72, pants=DARK, shoes=BLACK, idle="hip", roll=True),
    "m7": dict(h=1.85, build=1.20, shoes=BOOT, idle="hip", roll=True),
    "m8": dict(h=1.75, build=.95, pants=BROWN, shoes=BLACK, idle="down"),
    "m9": dict(h=1.70, build=.94, pants="#4A4640", shoes=BOOT, idle="pocket"),
    "f0": dict(h=1.70, pants=JEANS, shoes=BOOT, idle="hip"),
    "f1": dict(h=1.58, build=1.10, skirt="#4B4A5E", shoes=BLACK, idle="down"),
    "f2": dict(h=1.68, pants=DARK, shoes=BLACK, idle="hip"),
    "f3": dict(h=1.66, shoes=BOOT, idle="down"),
    "f4": dict(h=1.63, pants=DARK, shoes=BLACK, idle="pocket"),
    "f5": dict(h=1.67, build=1.05, skirt="#8A3B2A", shoes=BROWN, idle="down"),
    "f6": dict(h=1.61, build=.94, skirt="#6B5A40", shoes=BOOT, idle="hip"),
    "f7": dict(h=1.66, pants=KHAKI, shoes=BOOT, idle="pocket"),
    "f8": dict(h=1.72, build=.94, pants="#3A3F4A", shoes=BLACK, idle="down"),
    "f9": dict(h=1.60, build=1.08, pants="#5B5A48", shoes=BOOT, idle="hip"),
}
POOL = [f"{s}{i}" for s in "mf" for i in range(10)]
# Which figures ship.  src/portraits.js figureFor falls back to 'stand'; data/people.js states the same list.
SHIP = {"mom": ["stand", "wave"], "larry": ["stand", "lean"], "katie": ["sit", "stand"], "manager": ["stand"],
        "dell": ["stand", "chair"], **{k: ["stand", "wave"] for k in POOL}}

UPPER, FORE, THIGH, SHIN = .285, .255, .425, .405


def arm(wrist, pole, hand, palm):
    return dict(wrist=V(wrist), pole=V(pole), hand=V(hand).normalized(), palm=V(palm))


IDLE = {   # the left arm (+X); a right arm is its mirror
    "down":   arm((.275, -.035, .880), (.3, 1, 0), (.02, -.14, -1), (-1, 0, 0)),
    "pocket": arm((.232, -.060, .935), (.9, 1, 0), (-.30, -.20, -1), (-1, 0, 0)),
    "hip":    arm((.232, -.030, 1.010), (1, .45, 0), (-.75, -.45, -.45), (-.4, .3, -1)),
}
# Joints in metres, 1.75 m person: hip centre, spine (pitch forward, roll to +X), the two ankles (x, y, toe-out yaw), arms.
POSES = {
    "stand": dict(hip=(.012, 0, .905), spine=(1, 0), feet=((-.095, .035, -14), (.120, -.045, 20)), arms=("down", None)),
    "wave":  dict(hip=(.012, 0, .905), spine=(0, 3), feet=((-.110, .030, -16), (.120, -.040, 20)),
                  arms=(arm((.375, -.050, 1.800), (1, .2, -.2), (.22, -.08, 1), (0, -1, 0)), "down"), head=(0, 0)),
    "lean":  dict(hip=(.050, 0, .895), spine=(0, 13), feet=((-.115, .040, -8), (-.150, -.125, 24)), arms=("cross", "cross"), head=(2, -6)),
    "sit":   dict(hip=(0, .520, .140), spine=(20, 0), feet=((-.115, .015, -10), (.125, -.050, 14)),
                  arms=(arm((.150, -.045, .530), (1, .3, -.2), (-.55, -.65, -.45), (0, 0, -1)),
                        arm((.135, -.080, .520), (1, .3, -.2), (-.70, -.55, -.30), (0, 0, -1))), head=(-2, 0)),
    "chair": dict(hip=(0, .400, .530), spine=(4, 0), feet=((-.125, .010, -10), (.140, -.040, 14)),
                  arms=(arm((.150, .110, .640), (1, .6, 0), (-.12, -1, -.16), (0, 0, -1)),
                        arm((.160, .085, .640), (1, .6, 0), (-.18, -1, -.16), (0, 0, -1))), head=(0, 0)),
}


def ik(a, c, l1, l2, pole):
    """The middle joint of a two-bone limb from a to c, bent toward pole; and c, pulled in if it is out of reach."""
    d = c - a
    L = min(d.length, (l1 + l2) * .998)
    d.normalize()
    c = a + d * L
    k = (l1 * l1 - l2 * l2 + L * L) / (2 * L)
    side = (pole - d * pole.dot(d)).normalized()
    return a + d * k + side * math.sqrt(max(0, l1 * l1 - k * k)), c


class Fig(P.Mesh):
    """partlib's mesh plus a current frame M, colours by role, and lofts / slabs / decals laid on a portraits.Surf."""

    def __init__(self):
        super().__init__([])
        self.M, self.hex, self.tubes = Matrix(), {}, []

    def c(self, role, hex_):
        """The material for a colour: one per colour, named by the first role that wears it."""
        if hex_ not in self.hex:
            lin = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in (x / 255 for x in F.rgb(hex_))]
            self.hex[hex_] = f"Person{role}"
            P.material(self.hex[hex_], lin, .9)
            self.mats.append(self.hex[hex_])
        return self.hex[hex_]

    def v(self, p):
        return self.bm.verts.new(self.M @ V(p))

    def loft(self, rings, mat, closed=False, caps=True):
        self.ring_bridge([[self.v(p) for p in r] for r in rings], mat, closed=closed, caps=caps)

    def open(self, rings, mat):
        """A tube whose ends are hidden in something: no caps. Rings run counter-clockwise round the way it goes. An open
        shell has no inside for recalc_face_normals to find, so it is wound here and added late, like a decal."""
        n = len(rings[0])
        self.tubes += [([self.M @ V(p) for p in (a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])], mat) for a, b in zip(rings, rings[1:]) for i in range(n)]

    def decal(self, pts, out, mat):
        """A flat face looking along `out`; open, so it is wound by hand and added after the solids are oriented."""
        pts = [V(p) for p in pts]
        n = sum((a.cross(b) for a, b in zip(pts, pts[1:] + pts[:1])), V())
        if n.dot(V(out)) < 0:
            pts.reverse()
        self.late.append(([self.M @ p for p in pts], mat))

    def finish(self, name):
        self.M, self.late = Matrix(), self.tubes + self.late
        return super().finish(name)

    def limb(self, pts, radii, mat, sides=6, squash=1.0, hint=(0, 1, 0), caps=False):
        """A tapered tube through pts; at a bend the ring lies on the mitre plane. Its ends are inside something else, so open."""
        pts, rings = [V(p) for p in pts], []
        axis = (pts[1] - pts[0]).normalized().cross((pts[-1] - pts[-2]).normalized())
        if axis.length > .08:   # square to every bone, so the rings cannot flip at a sharp knee
            hint = axis
        for i, (p, r) in enumerate(zip(pts, radii)):
            a = (p - pts[i - 1]).normalized() if i else (pts[1] - p).normalized()
            b = (pts[i + 1] - p).normalized() if i < len(pts) - 1 else a
            t = (a + b).normalized()
            u = (V(hint) - t * t.dot(V(hint))).normalized()
            w = t.cross(u)
            bend = b - a
            stretch = min(1.35, 1 / max(.3, math.sqrt(max(0, (1 + a.dot(b)) / 2))))
            ring = []
            for k in range(sides):
                an = (k + .5) * math.tau / sides
                o = (u * math.cos(an) + w * math.sin(an) * squash) * r
                if bend.length > .05:
                    e = (bend - t * bend.dot(t)).normalized()
                    o += e * o.dot(e) * (stretch - 1)
                ring.append(p + o)
            rings.append(ring)
        self.loft(rings, mat) if caps else self.open(rings, mat)

    def gem(self, c, r, mat, squash=(1, 1, 1), n=6):
        """A faceted lump: two rings and two poles."""
        c = V(c)
        ring = lambda k, z, ph: [c + V((math.cos((i + ph) * math.tau / n) * r * k * squash[0],
                                        math.sin((i + ph) * math.tau / n) * r * k * squash[1], z * r * squash[2])) for i in range(n)]
        self.loft([ring(.45, -.95, 0), ring(1, -.25, 0), ring(.9, .45, 0), ring(.35, 1, 0)], mat)

    def bar(self, S, x, z, w, h, mat, off=.012, tilt=0.0, thick=.03):
        """A small raised bar on the front of S: a brow, half a moustache."""
        t = (S.at(x + .02, z) - S.at(x - .02, z)).normalized()
        n = t.cross(UP)
        a = Matrix.Rotation(rad(tilt), 3, n) @ t
        self.obox(S.at(x, z) + n * (off - thick / 2), a, n.cross(a), n, w, h, thick / 2, mat)

    def rows(self, S, rows):
        """rows of (z, x from, x to) plus one on every ring of S they cross, or the cloth cuts through the chest."""
        full = [rows[0]]
        for lo in rows[1:]:
            hi = full[-1]
            for z in sorted((q[0] for q in S.rings if lo[0] + .02 < q[0] < hi[0] - .02), reverse=True):
                f = (z - hi[0]) / (lo[0] - hi[0])
                full.append((z, hi[1] + (lo[1] - hi[1]) * f, hi[2] + (lo[2] - hi[2]) * f))
            full.append(lo)
        return full

    def slab(self, S, rows, mat, off=.010, k=2):
        """Cloth lying on the front of S, a closed solid rooted under the surface."""
        loops = []
        for z, a, b in self.rows(S, rows):
            xs = [a + (b - a) * i / k for i in range(k + 1)]
            loops.append([S.at(x, z, off) for x in xs] + [S.at(xs[-1], z, -.014), S.at(xs[0], z, -.014)])
        self.loft(loops, mat)

    def strip(self, S, rows, mat, off=.012, back=False):
        """A strap, a placket, a reflective stripe: decals down the front of S, or down its back."""
        def pt(x, z):
            p = S.at(x, z, off)
            if back:
                _, w, _, yc, yb = S.ring(z)
                p.y = yc + (yb - yc) * max(0, 1 - (abs(x) / w) ** S.p) ** (1 / S.p) + off
            return p
        full = self.rows(S, rows)
        for (z, a, b), (y, c, d) in zip(full, full[1:]):
            self.decal([pt(a, z), pt(b, z), pt(d, y), pt(c, y)], (0, 1 if back else -1, 0), mat)

    def belt(self, S, z0, z1, mat, off=.006):
        for a, b in zip(TORSO, TORSO[1:] + TORSO[:1]):
            m = (S.pt(a, z0) + S.pt(b, z0)) / 2 - V((0, S.ring(z0)[3], z0))
            self.decal([S.pt(a, z0, off), S.pt(b, z0, off), S.pt(b, z1, off), S.pt(a, z1, off)], m, mat)


# --------------------------------------------------------------------------------------------------- the head
def dome(m, H, line, vol, mat, seed, curl, flare=.15):
    """Hair as one closed cap: hairline, sides, a raised crown (the portraits' crowns read flat)."""
    rnd = random.Random(seed)
    j = lambda k=0: (.075 if k % 2 else -.035) + rnd.uniform(-.02, .02) if curl else rnd.uniform(-.010, .010)
    rows = [[F.hang(H, u, line(u), -.05, flare=flare) for u in COLS]]
    for i, t in enumerate((0, .33, .66, 1) if curl else (0, .5, 1)):
        z = lambda u: .62 if t == .5 and line(u) < .45 else line(u) + (.90 - line(u)) * t   # long hair: a row where the skull is widest
        rows.append([F.hang(H, u, z(u), vol + j(i + k), flare=flare) + V((0, 0, .02 * t)) for k, u in enumerate(COLS)])
    top = [H.pt(u, .985, vol * .9 + j(k) * .5) for k, u in enumerate(COLS)]
    mid = V((0, sum(p.y for p in top) / N, 0))
    rows.append([p + V((0, 0, vol * .95)) for p in top])
    rows.append([V((p.x * .45, mid.y + (p.y - mid.y) * .45, p.z + vol * 1.35 + .008)) for p in top])
    m.loft(rows, mat)


def fringe(m, H, line, top, vol, mat, bald, flare=.12):
    """Hair under a hat, or the ring round a bald head: one arc from cheek to cheek round the back."""
    us = [u % 360 for u in (range(75, 286, 30) if bald else range(45, 316, 30))]
    loops = []
    for u in us:
        s = u if u <= 180 else u - 360
        t = top(s)
        b = min(line(s), t - .03)
        P_ = lambda z, o: F.hang(H, s, z, o, flare=flare)
        loops.append([P_(b, -.04), P_(b, vol), P_((b + t) / 2, vol), P_(t, vol * (.25 if bald else 1)), P_(t, -.04)])
    m.loft(loops, mat)


def hat(m, H, wear, hex_, panel, vol):
    """portraits.HATS on this skull, the brim shorter and lifted so the face stays out of its shadow. Returns the band's z(u)."""
    rings, front, back, brim = F.HATS[wear]
    mat, off = m.c("Hat", hex_), vol + .035
    lift = .035 if brim else 0
    band = lambda u: front + lift + (back - front) * (1 - math.cos(rad(u))) / 2
    base = [H.pt(u, band(u), off) for u in COLS]
    mid = sum(p.y for p in base) / N
    crown = [[V((p.x * sx, mid + (p.y - mid) * sy, p.z + h)) for p in base] for h, sx, sy in rings]
    m.loft(crown, mat)
    if brim:
        reach, drop = brim
        us = [u for u in COLS if reach(u) > .02]
        full = len(us) == N
        if not full:
            us = [-56, -34, -12, 12, 34, 56]
        loops = []
        for u in us:
            p = H.pt(u, band(u), off)
            o = V((p.x, p.y - mid, 0)).normalized()
            d = drop(u)
            q = p + o * reach(u) * .80 + V((0, 0, d * (.35 if d < 0 else 1)))
            loops.append([p - o * .05, q, p - o * .05 + V((0, 0, .060))])
        m.loft(loops, mat, closed=full)
    if panel:
        for a, b in ((-32, -11), (-11, 11), (11, 32)):
            q = [H.pt(u, band(u), off + .012) for u in (a, b)]
            m.decal([q[0] + V((0, 0, .04)), q[1] + V((0, 0, .04)), q[1] + V((0, .01, .17)), q[0] + V((0, .01, .17))], (0, -1, 0), m.c("HatPanel", panel))
    if wear in ("cowboy", "straw"):
        ribbon = m.c("HatBand", "#5C3E26" if wear == "cowboy" else "#C4302A")
        for i in range(N):
            a, b = base[i], base[(i + 1) % N]
            q = [V((p.x * 1.03, mid + (p.y - mid) * 1.03, p.z + h)) for p, h in ((a, .04), (b, .04), (b, .11), (a, .11))]
            m.decal(q, (a + b) / 2 - V((0, mid, a.z)), ribbon)
    return band


def head(m, r):
    """The portrait's face, drawn for ten metres away: the same recipe, fewer and bolder pieces.  Head units, chin at z 0."""
    g = r.get
    w, vol = g("width", 1.0), g("vol", .05)
    skin, hair = F.SKIN[g("skin", "fair")], F.HAIR[g("hair", "brown")]
    cut, wear = g("cut", "crop"), g("wear")
    H, Z = F.skull(w, g("jaw", 1.0), g("long", 1.0))
    sk, hr = m.c("Skin", skin), m.c("Hair", hair)
    shade = m.c("SkinShade", F.tint(skin, .78)) if g("age") or g("freckles") else None
    white, ink = m.c("EyeWhite", F.EYE_WHITE), m.c("Ink", F.INK)
    bald = cut == "bald" and not wear
    rings = [H.rings[i] for i in ((0, 1, 3, 4, 6, 7, 8) if bald else (0, 1, 3, 5, 7))]
    body = [[H.pt(u, q[0]) for u in COLS] for q in rings]
    if bald:
        body.append([V((p.x * .4, .045 + (p.y - .045) * .4, p.z + .022)) for p in body[-1]])
    m.loft(body, sk)

    F_ = (0, -1, 0)
    hexa = lambda x, z, a, b, off: [H.at(x + a * math.cos(k * math.tau / 6), z + b * math.sin(k * math.tau / 6), off) for k in range(6)]
    quad = lambda x, z, a, b, off, up=0.0: [H.at(x - a, z - b + up, off), H.at(x, z - b, off), H.at(x + a, z - b + up, off),
                                           H.at(x + a, z + b + up, off), H.at(x, z + b, off), H.at(x - a, z + b + up, off)]
    brow = F.HAIR["grey"] if g("hair") == "white" else hair
    for d in (-1, 1):
        x = d * .150 * w
        m.decal(hexa(x, Z(.503), .078, .042, .014), F_, white)
        eye = g("eye", F.INK)
        m.decal(hexa(d * .146 * w, Z(.503), .038, .044, .024), F_, m.c("Eye", eye) if eye != F.INK else ink)
        m.bar(H, x, Z(.615), .092, max(.017, g("brow_w", .016)), m.c("Brow", brow), .026, tilt=d * g("brow", 0))
        covered = cut in ("bob", "long", "fringe", "swept") or g("curl") or wear in ("beanie", "scarf")
        if not covered:
            e = lambda x, k: [H.pt(d * 92, Z(.46), 0) + V((d * x, y * k, z * k)) for y, z in ((-.045, .02), (.035, .10), (.02, -.09))]
            m.loft([e(-.03, 1), e(.045, .9)], sk)
        if g("earring"):
            m.gem(H.pt(d * 84, Z(.33), .05), .042, m.c("Earring", g("earring")), n=4)
        if g("age"):
            a, b = H.at(d * .185 * w, Z(.335), .010), H.at(d * .215 * w, Z(.215), .010)
            m.decal([a, a + V((d * .022, .012, 0)), b + V((d * .020, .012, 0)), b], F_, shade)
        if g("freckles"):
            for fx, fz in ((.13, .385), (.19, .395), (.16, .355)):
                m.decal([H.at(d * fx * w + a, Z(fz) + b, .012) for a, b in ((-.013, 0), (0, -.013), (.013, 0), (0, .013))], F_, shade)
    n = g("nose", 1.0)
    fl = .070 * n
    top, tip = H.at(0, Z(.56), -.01), H.at(0, Z(.345), .125 * n)
    base = [H.at(-fl, Z(.320), .0), H.at(fl, Z(.320), .0)]
    m.loft([[top + V((-.024, 0, 0)), top + V((.024, 0, 0)), top + V((0, .04, 0))],
            [base[0], base[1], H.at(0, Z(.32), -.05)]], sk)
    m.decal([top + V((-.024, -.004, 0)), tip, base[0]], (-1, -1, 0), sk)
    m.decal([top + V((.024, -.004, 0)), base[1], tip], (1, -1, 0), sk)
    m.decal([top + V((-.024, -.004, 0)), top + V((.024, -.004, 0)), tip], F_, sk)
    m.decal([base[0], tip, base[1]], (0, 0, -1), sk)
    smile = g("smile", .02)
    lips = m.c("Lips", g("lips") or F.tint(skin, .66, .46, .46))
    m.decal(quad(0, Z(.195), .100, .026 if g("lips") else .019, .014, smile * 1.2), F_, lips)
    if smile > .025:
        m.decal(quad(0, Z(.203), .070, .010, .022, smile), F_, white)

    band = hat(m, H, wear, g("wear_col", "#C4302A"), g("panel"), vol) if wear else None
    if cut:
        line = F.keys(F.CUTS[cut])
        if band or cut == "bald":
            fringe(m, H, line, (lambda u: band(u) + .04) if band else (lambda u: .72), vol, hr, bald)
        else:
            dome(m, H, line, vol * (1.7 if g("curl") else 1), hr, g("seed", 1), g("curl"))
    bun = g("bun")
    if bun == "top":
        m.gem((0, .10, 1.13), .165, hr, (1, 1, .85))
    if bun == "pony":
        m.limb([(.10, .30, .88), (.30, .40, 1.02), (.46, .46, .82), (.46, .48, .48), (.36, .50, .20)], [.07, .13, .17, .13, .04], hr, 5, caps=True)
    if bun == "braids":
        red = m.c("Ribbon", "#C4302A")
        for d in (-1, 1):
            p = [V((d * (.36 + .018 * k), -.12 - .065 * k, .26 - .150 * k)) for k in range(5)]
            m.limb(p, [.06, .095, .062, .09, .055], hr, 4, caps=True)
            m.gem(p[-1] + V((0, 0, -.02)), .06, red, n=4)
    beard, tache = g("beard"), g("tache")
    if beard:
        low, thick = F.BEARDS[beard]
        lo, hi, fl = F.keys(F.beard_low(low)), F.keys(F.BEARD_TOP), 0 if beard == "short" else -.9
        loops = []
        for u in (-98, -72, -46, -22, 0, 22, 46, 72, 98):
            a, b = lo(u), hi(u)
            pt = lambda z, o: F.hang(H, u, z, o, .10, fl)
            loops.append([pt(a, -.05), pt(a, thick * .8), pt((a + b) / 2, thick * 1.1), pt(b, thick * .7), pt(b, -.04)])
        m.loft(loops, hr)
        tache = tache or "small"
    if tache:
        for d in (-1, 1):
            m.bar(H, d * .072, Z(.258), .092, .046 if tache == "big" else .030, hr, .055, -d * (20 if tache == "big" else 14), .08)
    if g("glasses"):
        col, rr, sides = g("glasses")
        gm, rr = m.c("Glasses", col), rr * 1.08
        for d in (-1, 1):
            c, t = H.at(d * .150 * w, Z(.50), .060), V((1, d * .22, 0)).normalized()
            ang = [(k + .5) * math.tau / sides for k in range(sides)]
            ring = lambda q: [c + (t * math.cos(a) * 1.12 + UP * math.sin(a)) * q for a in ang]
            o, i = ring(rr * 1.10), ring(rr * .80)
            for k in range(sides):
                e = (k + 1) % sides
                m.decal([o[k], o[e], i[e], i[k]], F_, gm)
            m.tube(c + t * d * rr * 1.08, H.pt(d * 90, Z(.53), .03), gm, r=.016, sides=3)
        a, b = H.at(-.045, Z(.515), .075), H.at(.045, Z(.515), .075)
        m.decal([a, b, b + V((0, 0, .028)), a + V((0, 0, .028))], F_, gm)


# --------------------------------------------------------------------------------------------------- the body
def hand(m, wrist, d, palm, side, mat, spread=False):
    """A mitten and a thumb; spread, four fingers."""
    n = (palm - d * palm.dot(d)).normalized()
    s = d.cross(n)
    if s.dot(V((0, -1, 0)) if abs(d.z) > .5 and d.z < 0 else V((-side, 0, 0))) < 0:   # the thumb's side: forward, or inward
        s = -s
    box = lambda p, a, b, o=0: [p + s * (a + o) + n * b, p + s * (-a + o) + n * b, p + s * (-a + o) - n * b, p + s * (a + o) - n * b]
    a = V(wrist) - d * .012
    if spread:
        m.loft([box(a, .024, .019), box(a + d * .055, .042, .017), box(a + d * .100, .044, .014)], mat)
        for k in range(4):
            o = (k - 1.5) * .0225
            q = a + d * .094 + s * o
            tip = q + (d + s * o * 5).normalized() * (.082 if k in (1, 2) else .068)
            m.loft([box(q, .0100, .011)[1:], box(tip, .0075, .008)[1:]], mat)
    else:
        m.loft([box(a, .025, .020), box(a + d * .050, .042, .018), box(a + d * .105, .038, .017), box(a + d * .170 + n * .022, .024, .011)], mat)
    q = a + d * .030 + s * .030
    e = (d + s * (1.1 if spread else .45) + n * .15).normalized()
    m.loft([box(q, .015, .013), box(q + e * .070, .010, .009)], mat)


def shoe(m, ankle, yaw, mat):
    """Heel, instep, toe; the ankle joint is .085 up."""
    keep = m.M
    m.M = m.M @ Matrix.Translation((ankle.x, ankle.y, 0)) @ Matrix.Rotation(rad(yaw), 4, "Z")
    sec = lambda y, w, h: [(-w, y, 0), (w, y, 0), (w, y, h * .55), (w * .62, y, h), (-w * .62, y, h), (-w, y, h * .55)]
    m.loft([sec(.078, .036, .095), sec(.030, .045, .128), sec(-.090, .053, .088), sec(-.185, .036, .056)], mat)
    m.M = keep


def figure(m, key, pose):
    r, b, p = F.FACES[key], BODY[key], POSES[pose]
    g = r.get
    fem = key[0] == "f" or key in ("mom", "katie")
    top, col = g("top", "shirt"), g("col", "#2F6FA8")
    under_hex = g("under", "#E9E1CB")
    bib = top in ("overalls", "apron")
    pants_hex = under_hex if top == "overalls" else b.get("pants")
    build, sh = b.get("build", 1.0), 1 + (g("shoulders", 1.0) - 1) * .75
    sk = m.c("Skin", F.SKIN[g("skin", "fair")])
    tp, dk = m.c("Top", col), m.c("TopDark", F.tint(col, .72))
    under = m.c("Under", under_hex)
    pants = m.c("Pants", pants_hex) if pants_hex else None
    shoes = m.c("Shoes", b["shoes"])
    m.M = Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Scale(b["h"] / 1.75, 4)
    base = m.M

    # The torso stands on the hip centre in its own frame T; surfaces are portraits.Surf rings (z, half width, front, centre, back).
    hip = V(p["hip"])
    T = Matrix.Translation(hip) @ Matrix.Rotation(rad(p["spine"][1]), 4, "Y") @ Matrix.Rotation(rad(p["spine"][0]), 4, "X")
    belly = max(0, build - 1)
    q, waist, hips, bust = build ** .8, (.136 if fem else .152) * build, (.172 if fem else .160) * build ** .8, (.018 if fem else 0)
    hem = -.010 if pose in ("sit", "chair") else .080 if b.get("skirt") else -.055 if top in ("jacket", "vest") else .035 if top in ("tee", "shirt", "crew") and not b.get("skirt") else .055
    low = F.Surf([(-.105, .060 * q, -.060, 0, .080), (-.030, hips, -.118 * q, 0, .128 * q),
                  (.110, waist * 1.04, -.110 * q - belly * .10, 0, .100 * q)], 2.4)
    body = F.Surf([(hem, (waist * 1.16 if b.get("skirt") else hips * 1.07 + .004), -.130 * q - belly * .08, 0, .142 * q), (.150, waist * 1.08, -.116 * q - belly * .20, 0, .104 * q),
                   (.330, .172 * q * sh, -.122 * q - bust - belly * .08, 0, .118 * q), (.450, .176 * sh * build ** .4, -.098, .004, .108),
                   (.515, .118 * sh, -.072, .008, .084), (.555, .064, -.050, .010, .066)], 2.4)
    m.M = base @ T
    if b.get("skirt"):
        pass
    else:
        m.loft([[low.pt(u, z[0]) for u in TORSO] for z in low.rings], pants)
    m.loft([[body.pt(u, z[0]) for u in TORSO] for z in body.rings], tp)

    # Clothes on the torso
    F_ = (0, -1, 0)
    if top in ("shirt", "tee"):
        d, w = (.13, .050) if top == "shirt" else (.055, .060)
        m.decal([body.at(-w, .548, .010), body.at(0, .515 - d, .010), body.at(w, .548, .010)], F_, sk)
    if top in ("jacket", "vest"):
        m.strip(body, [(.545, -.045, .045), (hem + .005, -.036, .036)], under, .008)
    if top in ("shirt", "jacket", "vest"):
        drop = .17 if top == "jacket" else .085
        for d in (-1, 1):
            m.slab(body, [(.553, d * .030, d * .058), (.553 - drop * .5, d * .046, d * .100), (.553 - drop, d * .044, d * .056)], dk, .016, 1)
    if top == "shirt":
        m.strip(body, [(.40, -.010, .010), (hem + .01, -.010, .010)], dk, .008)
    if top == "jacket":
        for d in (-1, 1):
            m.strip(body, [(.355, d * .085, d * .135), (.290, d * .085, d * .135)], dk, .012)
    if top in ("crew", "overalls", "apron"):
        ring = lambda z, k: [V((x.x * k, .01 + (x.y - .01) * k, z)) for x in (body.pt(u, .545, .004) for u in TORSO)]
        m.open([ring(.520, 1.22), ring(.570, 1.02), ring(.572, .70)], dk)
    if top == "vest":
        for d in (-1, 1):
            m.strip(body, [(.47, d * .095, d * .125), (hem + .01, d * .095, d * .125)], m.c("Reflect", "#E9E1CB"), .009)
        m.belt(body, .135, .180, m.c("Reflect", "#E9E1CB"), .008)
    if bib:
        for d in (-1, 1):
            m.strip(body, [(.505, d * .062, d * .096), (.33, d * .072, d * .108)], under, .014)
            m.strip(body, [(.505, d * .062, d * .096), (hem + .005, d * .010, d * .050)], under, .012, back=True)
        m.slab(body, [(.345, -.108, .108), (.20, -.125 * q, .125 * q), (hem - .01, -.140 * q, .140 * q)], under, .018, 4)
    if hem > 0 and not bib and not b.get("skirt"):
        m.belt(low, .010, .040, m.c("Shoes", b["shoes"]), .010)
    if top == "apron" or b.get("apron"):   # the cook's or mom's apron: from the waist over the thighs
        ap = under if top == "apron" else m.c("Apron", b["apron"])
        flare = .080 if b.get("skirt") else .035
        drape = F.Surf([(-.34, hips * 1.05 + flare, -.135 * q - belly * .10 - flare, 0, .13), (-.05, hips * 1.05 + flare * .4, -.138 * q - belly * .10 - flare * .3, 0, .13),
                        (.07, waist * 1.12, -.132 * q - belly * .16, 0, .12)], 2.4)
        m.slab(drape, [(.07, -.115 * q, .115 * q), (-.05, -.140 * q, .140 * q), (-.34, -.135 * q, .135 * q)], ap, .016, 4)
        m.belt(body, .062, .100, m.c("Trim", b["trim"]) if b.get("trim") else ap, .010)

    # Neck and head: the head stays level whatever the spine does, but for the pose's own nod and tilt
    nk = V((0, .014, .515))
    m.M = base
    a = T @ nk
    nod, tilt = p.get("head", (0, 0))
    c = T @ V((0, .000, .572)) + V((0, -.004, 0))
    nr = .27 * max(.155, g("neck", .17)) * .98
    m.limb([a, c + V((0, .010, .050))], [nr * 1.12, nr], sk, 6)
    m.M = base @ Matrix.Translation(c) @ Matrix.Rotation(rad(tilt), 4, "Y") @ Matrix.Rotation(rad(nod), 4, "X") @ Matrix.Diagonal((*HEAD, 1))
    head(m, r)
    m.M = base

    # Legs, or a skirt over them
    ankles = [V((x, y, .085)) for x, y, _ in p["feet"]]
    for d, ank, (_, _, yaw) in zip((-1, 1), ankles, p["feet"]):
        h = T @ V((d * .083 * q, 0, -.01)) if pose != "lean" else hip + V((d * .083 * q, 0, -.01))
        ank2 = V((ank.x, ank.y, .10))
        toe = V((math.sin(rad(yaw)), -math.cos(rad(yaw)), 0))
        slack = (ank2 - h).length / (THIGH + SHIN) * 1.003 if b.get("skirt") else 1   # straight legs, or a knee comes through the skirt
        knee, _ = ik(h, ank2, THIGH * slack, SHIN * slack, toe + V((0, 0, .35)) if pose in ("sit", "chair") else toe)
        if b.get("skirt"):
            m.limb([knee, knee.lerp(ank2, .4), ank2], [.047, .052, .036], sk, 6, caps=True)
        else:
            s = build ** .55
            up = (knee - ank2).normalized()
            seated = pose in ("sit", "chair")   # the thigh starts well inside the hip, closed: it is seen from behind
            m.limb([h - (knee - h).normalized() * (.05 if seated else 0), knee, ank2 - up * .020], [(.096 if hem > 0 else .084) * s, .064 * s, .057 * s], pants, 6, hint=toe, caps=seated)
        shoe(m, ank, yaw, shoes)
    if b.get("skirt"):
        cloth = m.c("Skirt", b["skirt"])
        ring = lambda z, w, d, pl: [V((hip.x + (w + (pl if i % 2 else -pl)) * math.sin(rad(u * 1.0)), (d + (pl if i % 2 else -pl)) * -math.cos(rad(u)), z))
                                    for i, u in enumerate(-180 + k * 360 / 16 for k in range(16))]
        m.loft([ring(.45, .240 * q, .235 * q, .010), ring(.70, .212 * q, .185 * q, .006), ring(.90, hips * 1.08, .142 * q, .002),
                ring(1.01, waist * 1.05, .112 * q, 0)], cloth)

    # Arms
    long_, roll = top not in ("tee",), b.get("roll")
    sleeve = under if top == "vest" else tp
    for d, spec in zip((-1, 1), p["arms"]):
        spec = spec or b["idle"]
        s = T @ V((d * (.176 * sh * build ** .4 - .004), .004, .452))
        if spec == "cross":   # folded: each wrist lies over the other elbow, the left forearm on top
            f = -.180 - belly * .1 if d > 0 else -.145 - belly * .1
            spec = dict(wrist=T @ V((-d * .085, f, .275 if d > 0 else .245)), pole=T.to_3x3() @ V((d * .9, .5, -1)), hand=T.to_3x3() @ V((-d, .70, .16)), palm=T.to_3x3() @ V((0, 1, 0)))
            mir = V((1, 1, 1))
        else:
            spec = IDLE[spec] if isinstance(spec, str) else spec
            mir = V((d, 1, 1))
        flip = lambda v: V((v.x * mir.x, v.y, v.z))
        wrist = flip(spec["wrist"])
        if belly and abs(wrist.x) > .2 and wrist.z < 1.2:
            wrist.x += d * belly * .16
        el, wrist = ik(s, wrist, UPPER, FORE, flip(spec["pole"]))
        k = build ** .4 * (.90 if fem else 1)
        out = (el - s).normalized()
        start = s - out * .034 + T.to_3x3() @ V((-d * .018, 0, 0))
        if long_ and not roll:
            m.limb([start, s + out * .012, el, wrist], [.030 * k, .061 * k, .050 * k, .038 * k], sleeve, 6, caps=True)
        else:
            e = s.lerp(el, .62) if not long_ else el.lerp(s, .10)
            m.limb([e - out * .02, el, el.lerp(wrist, .35), wrist], [.040 * k, .040 * k, .041 * k, .027 * k], sk, 6)
            m.limb([start, s + out * .012, s.lerp(el, .45), e], [.030 * k, .061 * k, .058 * k, .054 * k], sleeve, 6, caps=True)
        hd = flip(spec["hand"]).normalized()
        hand(m, wrist, hd, flip(spec["palm"]), d, sk, spread=pose == "wave" and d < 0)


def inverted(ob, solid, samples=1500):
    """partlib.check_normals, but a ray may pass the BACK of a decal (faces from `solid` on): the game culls it."""
    bb = [V(c) for c in ob.bound_box]
    c = sum(bb, V()) / 8
    R = max((p - c).length for p in bb) * 2 + .5
    tree = BVHTree.FromPolygons([v.co for v in ob.data.vertices], [p.vertices for p in ob.data.polygons])
    bad = {}
    for i in range(samples):
        t = (i + .5) / samples
        phi, th = math.acos(1 - 2 * t), math.pi * (1 + 5 ** .5) * i
        o = c + V((math.sin(phi) * math.cos(th), math.sin(phi) * math.sin(th), math.cos(phi))) * R
        d = (c + V(((i * .37) % 1 - .5, (i * .61) % 1 - .5, (i * .13) % 1 - .5)) * (R / 3) - o).normalized()
        if o.z < 0 or (c - o).z > 1.2 * R:
            continue   # nobody looks up from under the ground
        while True:
            hit, n, k, _ = tree.ray_cast(o, d)
            if hit is None or n.dot(d) <= 0:
                break
            if k < solid:
                name = ob.data.materials[ob.data.polygons[k].material_index].name
                bad.setdefault(name, []).append(tuple(round(x, 2) for x in hit))
                break
            o = hit + d * 1e-4
    if bad:
        print(f"  INVERTED {ob.name}: {bad}")
    return sum(map(len, bad.values())) > 4   # a stray ray through the seam of two solids is not a flipped face


def finish(key, pose):
    m = Fig()
    figure(m, key, pose)
    decals = len(m.late)
    ob = m.finish(f"person-{key}-{pose}")
    me = ob.data
    lo = [min(v.co[i] for v in me.vertices) for i in range(3)]
    hi = [max(v.co[i] for v in me.vertices) for i in range(3)]
    fx, fy, _ = zip(*POSES[pose]["feet"])
    k = BODY[key]["h"] / 1.75   # the origin to the middle of the feet (their soles reach .05 forward of the ankles)
    me.transform(Matrix.Translation((sum(fx) / 2 * k, (sum(fy) / 2 - .05) * k, 0)))
    me.update()
    assert abs(lo[2]) < .004, f"{ob.name}: lowest point at {lo[2]:.4f}"
    n = P.tris(ob)
    assert 600 <= n <= 1500, f"{ob.name}: {n} tris"
    print(f"  {ob.name:20s} {n:5d} tris  {len(me.materials):2d} materials  x {lo[0]:+.2f}..{hi[0]:+.2f}  y {lo[1]:+.2f}..{hi[1]:+.2f}  top {hi[2]:.2f}")
    return ob, inverted(ob, len(me.polygons) - decals)


# --------------------------------------------------------------------------------------------------- the review sheet
def text(s, x, z, size, col="#2B2620"):
    cu = bpy.data.curves.new("t", "FONT")
    cu.body, cu.size, cu.align_x = s, size, "CENTER"
    ob = bpy.data.objects.new("t", cu)
    cu.materials.append(F.material(col, emit=True))
    ob.location, ob.rotation_euler = (x, 0, z), (rad(90), 0, 0)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def sheet(path):
    """Two views of the shipped .glb files: a flat board (each figure, front three-quarter, beside its portrait), and the
    truck with a few of them at the game camera's distance (<path>-truck.png)."""
    def load(name):
        old = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=f"{P.MODELS}/{name}.glb")
        return [o for o in bpy.data.objects if o not in old]

    def stand(name, x, y, z, deg):
        for o in load(name):
            if o.parent is None:
                o.matrix_world = Matrix.Translation((x, y, z)) @ Matrix.Rotation(rad(deg), 4, "Z") @ o.matrix_world

    sc = F.scene(256)
    for o in list(sc.collection.objects):
        if o.type == "MESH":
            bpy.data.objects.remove(o)
    names = [(k, SHIP[k]) for k in SHIP]
    cells, x, row = [], 0, 0
    WIDE, TALL, PER = 1.02, 2.55, 14
    items = []
    for k, poses in names:
        items.append([("face", k)] + [("fig", k, q) for q in poses])
    rows, cur = [], []
    for it in items:
        if len(cur) + len(it) > PER:
            rows.append(cur); cur = []
        cur += it
    rows.append(cur)
    for i, line in enumerate(rows):
        z = -i * TALL
        for j, c in enumerate(line):
            x = j * WIDE
            if c[0] == "face":
                me = bpy.data.meshes.new("card")
                me.from_pydata([(x - .42, 0, z + .75), (x + .42, 0, z + .75), (x + .42, 0, z + 1.59), (x - .42, 0, z + 1.59)], [], [(0, 1, 2, 3)])
                uv = me.uv_layers.new()
                for q, co in zip(uv.data, ((0, 0), (1, 0), (1, 1), (0, 1))):
                    q.uv = co
                mt = bpy.data.materials.new("card"); mt.use_nodes = True
                t = mt.node_tree; t.nodes.clear()
                im = t.nodes.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(os.path.join(F.OUT_DIR, f"{c[1]}.png"))
                em = t.nodes.new("ShaderNodeEmission")
                t.links.new(im.outputs[0], em.inputs[0]); t.links.new(em.outputs[0], t.nodes.new("ShaderNodeOutputMaterial").inputs[0])
                me.materials.append(mt)
                sc.collection.objects.link(bpy.data.objects.new("card", me))
                text(c[1], x, z + .52, .17)
            else:
                stand(f"person-{c[1]}-{c[2]}", x, 0, z, 180 - (62 if c[2] in ("sit", "chair") else 24))
                text(c[2], x, z - .20, .13)
        bx = len(line) * WIDE - .30
        F.mesh([(bx, 0, z), (bx + .04, 0, z), (bx + .04, 0, z + 1), (bx, 0, z + 1)], [(0, 1, 2, 3)], "#C4302A", emit=True)
        text("1 m", bx + .02, z + 1.05, .12)
    w, h = PER * WIDE + .5, len(rows) * TALL
    F.mesh([(-1, 3, -h), (w, 3, -h), (w, 3, 3), (-1, 3, 3)], [(0, 1, 2, 3)], F.BG, emit=True)
    cam = sc.camera
    cam.data.ortho_scale = max(w, h) + .1
    cam.location, cam.rotation_euler = (w / 2 - .62, -20, -h / 2 + 2.15), (rad(90), 0, 0)
    sc.render.resolution_x, sc.render.resolution_y = 2800, int(2800 * h / w)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)

    sc = F.scene(256)
    for o in list(sc.collection.objects):
        if o.type == "MESH":
            bpy.data.objects.remove(o)
    load("ranger")
    F.mesh([(-40, -40, 0), (40, -40, 0), (40, 90, 0), (-40, 90, 0)], [(0, 1, 2, 3)], "#7E8458")
    for name, x, y, deg in (("person-larry-lean", -1.62, .55, 90), ("person-m4-wave", 2.6, 4.2, 160), ("person-katie-sit", -3.1, 3.6, 215),
                            ("person-mom-stand", -2.0, 5.6, 190), ("person-manager-stand", 1.4, 6.4, 180), ("person-f3-stand", 3.9, 5.6, 170),
                            ("person-dell-chair", 4.6, 2.6, 130), ("person-m1-stand", -4.4, 5.2, 200)):
        stand(name, x, y, 0, deg)
    F.mesh([(2.0, 3.2, 0), (2.05, 3.2, 0), (2.05, 3.2, 1), (2.0, 3.2, 1)], [(0, 1, 2, 3)], "#C4302A", emit=True)
    cam = sc.camera
    cam.data.type, cam.data.angle = "PERSP", rad(75)
    cam.location = (0, -8, 3.0)
    cam.rotation_euler = (V((0, 3, 1.0)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
    sc.render.filepath = path.replace(".png", "-truck.png")
    bpy.ops.render.render(write_still=True)


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = next((a[8:] for a in args if a.startswith("--sheet=")), None)
    if out:
        return sheet(os.path.abspath(out))
    bad = size = 0
    for name in args or [f"{k}-{q}" for k in SHIP for q in SHIP[k]]:
        P.reset()
        ob, k = finish(*name.split("-"))
        bad += k
        path = f"{P.MODELS}/{ob.name}.glb"
        P.export_glb([ob], path)
        size += os.path.getsize(path)
    print(f"PEOPLE: {size} bytes")
    if bad:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
