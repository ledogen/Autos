"""
ASSET-16 — the LOG CABIN.  Parametric generator.

Built for: Blender 5.x, headless:  blender -b --python-exit-code 1 --python log-cabin.py -- export
Style brief: .planning/research/ART-STYLE.md  ·  Mechanics: .planning/research/ASSETS.md

A one-room round-log cabin, side-gabled: saddle-notched corners whose log ends stand
proud and alternate course by course (THE read of the asset), light chinking between
the courses, logs up both gables, a weathered shake roof, an exterior stone chimney on
the +X gable, a shed-roofed porch along the road eave with log posts and one step, a
plank door and four-pane windows with the curtains drawn (ART-STYLE rule 7).
References (Wikimedia Commons): John Oliver and Carter Shields cabins (Cades Cove),
Bales cabin (GSMNP), Lockhart Ranch (MT), Holzwarth homestead (CO), a Snohomish County
cabin ca 1911, and a HABS notch detail.  Full list in the ASSET-16 ticket.

    LogCabin    one mesh, 7 materials, NO texture, NO UVs, NO vertex colours

Rework 2026-12-12 (art-board notes): 2614 tris (budget 3500), 9 materials, 0 images; every wall log
rolls, twists and drifts (jit); deck and step are gapped boards in 3 tones.  Original 12-10 pass: 2284 tris,
7 materials.
By material: logs 852, log ends + porch boards 412, stone 412, trim 372, roof 176, red 44,
chink 16.  Crib 7.0 x 4.6 m on centrelines (log ends 7.76 x 5.36), eave 3.12, ridge 5.0,
33 deg; overall 8.59 x 7.35 x 5.65 m (chimney cap).  Audit: 0/6963 inverted ray hits;
re-export byte-identical.

AXES.  Blender +Y = glTF -Z = forward = the porch and door.  The ridge and the 8 m run
along X (the pad's long side), depth along Y.  Base-seated (z = 0), centred on the
CRIB (the wall centrelines), like cottage-porch: the porch, the step and the chimney
reach past it.

LOGS.  Hexagonal prisms, flats up and down, a ridge pointing out: flat shading gives
every course a lit upper face and a dark lower face, and the 4 cm gap between flats
shows the CHINK core behind.  Eave walls (front/back, along X) sit on whole courses,
gable walls (along Y) half a course up; at a corner the two cross and interpenetrate,
which IS the saddle notch.  Each log's projection past the corner varies a few cm
(a fixed hash, not random) so the ends do not read as a stamped stack.

WINDING.  Every face goes through Part.face(), which takes the direction the face must
point (the barn.py pattern).  check_facing() proves it by ray cast.
"""

import bpy
import os
import sys
import bmesh
import math
from mathutils import Vector

# ---------------------------------------------------------------------------
# PARAMETERS
# ---------------------------------------------------------------------------
OUT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # this checkout's assets/models
OUT_BLEND = f"{OUT_DIR}/src/log-cabin.blend"
NAME = "log-cabin"
TRI_BUDGET = 3500

# --- crib (wall centrelines) ---
CX, CY = 7.0, 4.6           # eave wall length (X), gable wall length (Y)
R = 0.15                    # log radius (vertex): 0.30 m logs
RH = R * math.sin(math.radians(60))   # half height of a flats-up hexagon (0.13)
PITCH = 0.29                # course spacing: 0.26 of log + 0.03 of chinking
F = 0.25                    # foundation top (sill course bottom)
N_EAVE = 10                 # courses in the eave walls
OH = 0.38                   # log end past the crossing centreline ...
OH_JIT = 0.06               # ... +- this, per log
LOG_ROLL = 12.0             # deg, per-log roll about its own axis (+-)
LOG_TWIST = 8.0             # deg, twist end to end
LOG_YAW = 0.012             # m, sideways drift of an end from the log's line (+-)
LOG_SAG = 0.008             # m, vertical drift of an end (+-)
CHINK = 0.07                # chink core face, out from the centreline (< R/2: inside the flats)

# --- roof ---
RIDGE = 5.0                 # top of the ridge board
ROOF_T = 0.12               # shake slab thickness (at a course's top edge)
BUTT = 0.05                 # extra thickness at each course's lower (butt) edge
SHAKE_ROW = 0.42            # course exposure along the slope
EAVE_OUT = 0.45             # past the eave wall face
RAKE_OUT = 0.15             # past the farthest gable log end

# --- porch (front, +Y) ---
PORCH_D = 1.55              # deck depth from the wall face
PORCH_FLOOR = 0.50          # deck top
PORCH_HALF = 3.30           # deck half length (inside the corner log ends)
PORCH_LOW = 2.50            # porch roof underside at the posts (1.76 m clear under the beam)
POST_X = (-3.15, -1.15, 1.15, 3.15)
POST_R = 0.09
STEP = (0.70, 0.36, 0.25)   # half width, depth, height

# --- openings: (centre along the wall, first course, last course, half width) ---
DOOR = (0.0, 1, 7, 0.46)
FRONT_WIN = [(-2.0, 4, 6, 0.42), (2.0, 4, 6, 0.42)]
BACK_WIN = [(-1.4, 4, 6, 0.42)]
SIDE_WIN = [(0.0, 4, 6, 0.42)]      # the -X gable wall (the chimney takes +X)
FRAME_W, FRAME_OUT = 0.08, 0.19     # casing width; casing face out from the centreline

# --- chimney (+X gable, outside the wall) ---
CH_X0 = CX / 2 + R          # against the log faces
BASE_D, BASE_HW, BASE_H = 0.80, 0.80, 1.90   # firebox: depth out, half width, height
STACK_D, STACK_HW = 0.62, 0.42
CH_TOP = RIDGE + 0.55
STONE_COURSE = 0.32
STONE_JIT = 0.05

MATS = {
    #  name          base colour (linear)        rough
    "CabinLog":    ((0.180, 0.095, 0.042, 1.0), 0.90),   # honey-brown round logs
    "CabinLogEnd": ((0.520, 0.360, 0.190, 1.0), 0.90),   # sawn end grain + porch boards
    "CabinChink":  ((0.640, 0.600, 0.500, 1.0), 0.95),   # lime chinking
    "CabinRoof":   ((0.085, 0.068, 0.052, 1.0), 0.95),   # weathered shakes
    "CabinPlankB": ((0.440, 0.300, 0.150, 1.0), 0.90),   # weathered deck boards, darker
    "CabinPlankC": ((0.590, 0.440, 0.260, 1.0), 0.90),   # ... and a paler one
    "CabinStone":  ((0.260, 0.215, 0.160, 1.0), 0.95),   # fieldstone
    "CabinTrim":   ((0.760, 0.730, 0.640, 1.0), 0.70),   # window + door casing, muntins
    "CabinRed":    ((0.300, 0.040, 0.025, 1.0), 0.80),   # door + drawn curtains (the warm accent)
}

X_, Y_, Z_ = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


# ---------------------------------------------------------------------------
# Geometry accumulator (barn.py's)
# ---------------------------------------------------------------------------
class Part:
    def __init__(self, name):
        self.name, self.v, self.f, self.m = name, [], [], []

    def face(self, pts, mat, out):
        """One polygon, wound so its normal points along `out`."""
        pts = [Vector(p) for p in pts]
        n = Vector()
        for i, a in enumerate(pts):          # Newell normal
            b = pts[(i + 1) % len(pts)]
            n += Vector(((a.y - b.y) * (a.z + b.z), (a.z - b.z) * (a.x + b.x),
                         (a.x - b.x) * (a.y + b.y)))
        if n.dot(Vector(out)) < 0:
            pts.reverse()
        o = len(self.v)
        self.v.extend(tuple(p) for p in pts)
        self.f.append(list(range(o, o + len(pts))))
        self.m.append(mat)


def solid(p, bot, top, mat, skip=(), cap_mat=None):
    """Convex prism between two matching rings; each face points away from the centroid.
    `skip`: side indices (ring[i] -> ring[i+1]) not to build, plus 'bot' / 'top'."""
    bot, top = [Vector(v) for v in bot], [Vector(v) for v in top]
    c = sum(bot + top, Vector()) / (2 * len(bot))
    n = len(bot)
    for i in range(n):
        if i in skip:
            continue
        q = [bot[i], bot[(i + 1) % n], top[(i + 1) % n], top[i]]
        p.face(q, mat, sum(q, Vector()) / 4 - c)
    if "bot" not in skip:
        p.face(bot, cap_mat or mat, sum(bot, Vector()) / n - c)
    if "top" not in skip:
        p.face(top, cap_mat or mat, sum(top, Vector()) / n - c)


def box(p, lo, hi, mat, skip=()):
    """Axis box.  Side order: 0 -Y, 1 +X, 2 +Y, 3 -X."""
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    ring = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    solid(p, [(x, y, z0) for x, y in ring], [(x, y, z1) for x, y in ring], mat, skip)


def hexring(r):
    """Flats-up hexagon (vertices at 0, 60 .. 300 deg) as (across, up) offsets."""
    return [(r * math.cos(math.radians(a)), r * math.sin(math.radians(a))) for a in range(0, 360, 60)]


def log(p, axis, a0, a1, c, z, r=R, caps=(True, True), mat="CabinLog", tw=None):
    """A hex log along X (axis 0) or Y (axis 1) from a0 to a1, centre (c across, z).
    Sides CabinLog, sawn ends CabinLogEnd; caps=(False, ..) leaves a hidden end open.
    tw = (lo, hi, seed, i): the wall log's full span and its identity.  It gets a roll about its
    own axis (+-LOG_ROLL), a twist along its length (+-LOG_TWIST/2 at the ends), and a few cm of
    yaw (across) and sag (z) drift between its ends, all from jit() so the export is deterministic.
    Cut-up logs (openings) share one line, so the pieces stay collinear."""
    ring = hexring(r)

    def end(a):
        if tw is None:
            return a, c, z, ring
        lo, hi, sd, i = tw
        t = (a - lo) / (hi - lo) - 0.5
        ang = math.radians(LOG_ROLL * jit(sd, i) + LOG_TWIST * jit(sd + 11, i) * t)
        dc = LOG_YAW * jit(sd + 5, i) * t * 2
        dz = LOG_SAG * jit(sd + 9, i) * t * 2
        ca, sa = math.cos(ang), math.sin(ang)
        return a, c + dc, z + dz, [(u * ca - w * sa, u * sa + w * ca) for u, w in ring]
    (A0, c0, z0, r0), (A1, c1, z1, r1) = end(a0), end(a1)
    if axis == 0:
        b = [(A0, c0 + u, z0 + w) for u, w in r0]
        t = [(A1, c1 + u, z1 + w) for u, w in r1]
    else:
        b = [(c0 + u, A0, z0 + w) for u, w in r0]
        t = [(c1 + u, A1, z1 + w) for u, w in r1]
    skip = ([] if caps[0] else ["bot"]) + ([] if caps[1] else ["top"])
    solid(p, b, t, mat, skip, cap_mat="CabinLogEnd")


def jit(i, j):
    """Fixed per-log hash in [-1, 1] (deterministic: the export must be byte-identical)."""
    h = math.sin(i * 12.9898 + j * 78.233) * 43758.5453
    return 2 * (h - math.floor(h)) - 1


# ---------------------------------------------------------------------------
# Roof geometry
# ---------------------------------------------------------------------------
WALL_FACE = CY / 2 + R                      # eave wall's outer face (y)
EAVE_Z = F + RH + (N_EAVE - 1) * PITCH + RH  # top of the top eave log
RIDGE_U = RIDGE - 0.30                      # roof underside at y = 0 (shakes + ridge board above it)
SLOPE = (RIDGE_U - EAVE_Z) / WALL_FACE      # dz per m of |y| (underside line through the plate's outer top)
COS = 1 / math.sqrt(1 + SLOPE * SLOPE)


def under(y):
    """Main roof underside height at |y|."""
    return RIDGE_U - abs(y) * SLOPE


def gable_half(z_top):
    """Half length of a gable log whose top is z_top, so its end meets the roof underside."""
    return max(0.0, (RIDGE_U - z_top) / SLOPE)


# ---------------------------------------------------------------------------
# Walls
# ---------------------------------------------------------------------------
def intervals(lo, hi, cuts):
    """[lo, hi] minus the (a, b) cuts, in order."""
    out, s = [], lo
    for a, b in sorted(cuts):
        if a > s:
            out.append((s, a))
        s = max(s, b)
    if s < hi:
        out.append((s, hi))
    return out


def wall_courses(p, axis, c, half_crib, openings, k0, kmax, seed):
    """One wall's logs.  axis 0 = along X at y = c; 1 = along Y at x = c.  Course k sits at
    F + RH + k*PITCH (k0 = 0 for eave walls, 0.5 for gable walls).  A course is cut where
    an opening spans it; the cut ends are left open (the casing covers them)."""
    k, i = k0, 0
    while k <= kmax + 1e-6:
        z = F + RH + k * PITCH
        full = half_crib + OH
        hl = min(full, gable_half(z + RH)) if axis == 1 else full
        if hl < 0.25:
            break
        lo = -hl - (OH_JIT * jit(seed, i) if hl == full else 0)
        hi = hl + (OH_JIT * jit(seed + 7, i) if hl == full else 0)
        cuts = [(oc - ow, oc + ow) for oc, ka, kb, ow in openings if ka <= k <= kb]
        for a, b in intervals(lo, hi, cuts):
            log(p, axis, a, b, c, z, caps=(abs(a - lo) < 1e-9, abs(b - hi) < 1e-9), tw=(lo, hi, seed, i))
        k += 1
        i += 1


def walls(p):
    hx, hy = CX / 2, CY / 2
    # eave walls carry whole courses; the top one is the plate the rafters sit on
    wall_courses(p, 0, hy, hx, [DOOR] + FRONT_WIN, 0, N_EAVE - 1, 1)
    wall_courses(p, 0, -hy, hx, BACK_WIN, 0, N_EAVE - 1, 2)
    # gable walls half a course up, on into the gable until the roof closes over them
    wall_courses(p, 1, -hx, hy, SIDE_WIN, 0.5, 40, 3)
    wall_courses(p, 1, hx, hy, [], 0.5, 40, 4)
    # the chink core: one closed pentagon prism, faces CHINK out from every centreline
    ex, ey = hx + CHINK, hy + CHINK
    prof = [(-ey, F), (ey, F), (ey, under(ey) - 0.01), (0, under(0) - 0.01), (-ey, under(ey) - 0.01)]   # up to the soffit: no eave slit
    solid(p, [(-ex, y, z) for y, z in prof], [(ex, y, z) for y, z in prof], "CabinChink")


def foundation(p):
    """Fieldstone sill: under the eave walls to F, under the gable walls to their first
    course's bottom (F + PITCH/2), so nothing floats."""
    hx, hy, w = CX / 2, CY / 2, 0.20
    box(p, (-hx - w, hy - w, 0), (hx + w, hy + w, F), "CabinStone")
    box(p, (-hx - w, -hy - w, 0), (hx + w, -hy + w, F), "CabinStone")
    for sx in (-1, 1):
        box(p, (sx * hx - w, -hy + w, 0), (sx * hx + w, hy - w, F + PITCH / 2 - RH + 0.13),
            "CabinStone", skip=(0, 2))


# ---------------------------------------------------------------------------
# Openings
# ---------------------------------------------------------------------------
def course_gap(k):
    """Height of the chink gap below course k (= the gap above course k-1)."""
    return F + RH + (k - 0.5) * PITCH


def casing(p, axis, c, out, oc, z0, z1, hw, sill=True):
    """Frame boards lining an opening: two jambs + head (+ sill), from the chink core
    out to FRAME_OUT, FRAME_W wide, overlapping the cut log ends.  out = +1/-1: which
    side of the wall is outside.  Returns the inner opening (a0, a1, z0, z1)."""
    d0, d1 = CHINK - 0.02, FRAME_OUT
    def bx(a0, a1, zz0, zz1, skip=()):
        if axis == 0:
            ys = sorted((c + out * d0, c + out * d1))
            box(p, (a0, ys[0], zz0), (a1, ys[1], zz1), "CabinTrim", skip)
        else:
            xs = sorted((c + out * d0, c + out * d1))
            box(p, (xs[0], a0, zz0), (xs[1], a1, zz1), "CabinTrim", skip)
    bx(oc - hw - FRAME_W, oc - hw, z0, z1 + FRAME_W)
    bx(oc + hw, oc + hw + FRAME_W, z0, z1 + FRAME_W)
    bx(oc - hw, oc + hw, z1, z1 + FRAME_W)
    if sill:
        bx(oc - hw - FRAME_W, oc + hw + FRAME_W, z0 - FRAME_W, z0)


def plate(p, axis, c, out, a0, a1, z0, z1, depth, mat, t=0.0):
    """A flat panel (or a thin box when t > 0) parallel to the wall at `depth` out."""
    if t > 0:
        if axis == 0:
            ys = sorted((c + out * depth, c + out * (depth + t)))
            box(p, (a0, ys[0], z0), (a1, ys[1], z1), mat)
        else:
            xs = sorted((c + out * depth, c + out * (depth + t)))
            box(p, (xs[0], a0, z0), (xs[1], a1, z1), mat)
        return
    if axis == 0:
        q = [(a0, c + out * depth, z0), (a1, c + out * depth, z0),
             (a1, c + out * depth, z1), (a0, c + out * depth, z1)]
        p.face(q, mat, (0, out, 0))
    else:
        q = [(c + out * depth, a0, z0), (c + out * depth, a1, z0),
             (c + out * depth, a1, z1), (c + out * depth, a0, z1)]
        p.face(q, mat, (out, 0, 0))


def window(p, axis, c, out, oc, ka, kb, hw):
    z0, z1 = course_gap(ka), course_gap(kb + 1)
    casing(p, axis, c, out, oc, z0, z1, hw)
    plate(p, axis, c, out, oc - hw, oc + hw, z0, z1, CHINK + 0.012, "CabinRed")   # drawn curtains
    mw, d = 0.035, FRAME_OUT - 0.07                                               # muntin cross
    plate(p, axis, c, out, oc - mw, oc + mw, z0, z1, d, "CabinTrim", t=0.035)
    zm = (z0 + z1) / 2
    plate(p, axis, c, out, oc - hw, oc - mw, zm - mw, zm + mw, d, "CabinTrim", t=0.035)
    plate(p, axis, c, out, oc + mw, oc + hw, zm - mw, zm + mw, d, "CabinTrim", t=0.035)


def door(p):
    oc, ka, kb, hw = DOOR
    c, z0, z1 = CY / 2, F + 2 * RH + 0.005, course_gap(kb + 1)
    casing(p, 0, c, 1, oc, z0, z1, hw, sill=False)
    plate(p, 0, c, 1, oc - hw, oc + hw, z0, z1, CHINK - 0.01, "CabinRed", t=0.05)   # plank door
    for zb in (z0 + 0.30, z1 - 0.40):                                              # battens
        plate(p, 0, c, 1, oc - hw + 0.06, oc + hw - 0.06, zb, zb + 0.12, CHINK + 0.04, "CabinRed", t=0.025)


def openings(p):
    hx, hy = CX / 2, CY / 2
    door(p)
    for w in FRONT_WIN:
        window(p, 0, hy, 1, *w)
    for w in BACK_WIN:
        window(p, 0, -hy, -1, *w)
    for w in SIDE_WIN:
        window(p, 1, -hx, -1, *w)


# ---------------------------------------------------------------------------
# Roof
# ---------------------------------------------------------------------------
def shake_slope(p, y_lo, y_hi, z_at, x0, x1, side):
    """Shake courses over a plane slope.  The slope's underside runs from (|y| = y_hi,
    z_at(y_hi)) at the eave to (y_lo, z_at(y_lo)) at the top; side = +1/-1 for which way
    it faces.  Each course is a prism thicker at its butt (lower edge) than at its top,
    so the courses step like real shakes.  Soffit is one quad under the whole slope."""
    n = max(1, round(math.hypot(y_hi - y_lo, z_at(y_lo) - z_at(y_hi)) / SHAKE_ROW))
    ys = [y_hi - (y_hi - y_lo) * i / n for i in range(n + 1)]    # eave -> top
    nu = Vector((0, side * (z_at(y_lo) - z_at(y_hi)), (y_hi - y_lo))).normalized()
    for i in range(n):
        ya, yb = ys[i], ys[i + 1]                                  # ya lower (eave side)
        pa = Vector((0, side * ya, z_at(ya)))
        pb = Vector((0, side * yb, z_at(yb)))
        ta, tb = pa + nu * (ROOF_T + BUTT), pb + nu * ROOF_T
        prof = [pa, pb, tb, ta]                                    # under-lo, under-hi, top-hi, top-lo
        rb = [Vector((x0, q.y, q.z)) for q in prof]
        rt = [Vector((x1, q.y, q.z)) for q in prof]
        # sides of the ring: 0 underside (soffit, built once below), 1 top edge (under the
        # next course; the last one is inside the ridge board, and the two slopes' would be
        # coincident there), 2 top face, 3 butt
        skip = [0, 1]
        solid(p, rb, rt, "CabinRoof", skip)
    # soffit
    q = [(x0, side * y_hi, z_at(y_hi)), (x1, side * y_hi, z_at(y_hi)),
         (x1, side * y_lo, z_at(y_lo)), (x0, side * y_lo, z_at(y_lo))]
    p.face(q, "CabinRoof", -nu)


def roof_x():
    """Rake: past the farthest gable log end, both ends the same."""
    return CX / 2 + OH + OH_JIT + RAKE_OUT


def roof(p):
    rx = roof_x()
    y_eave = WALL_FACE + EAVE_OUT
    for side in (1, -1):
        shake_slope(p, 0.0, y_eave, under, -rx, rx, side)
    # ridge board: a small box over the apex
    top = under(0) + (ROOF_T + BUTT) / COS
    box(p, (-rx, -0.10, under(0)), (rx, 0.10, max(RIDGE, top + 0.08)), "CabinRoof", skip=("bot",))   # down to the apex: fills the V between the slopes


def boards(p, x0, x1, y0, y1, z, seed, width, gap, across=True):
    """Deck/step boards on a slab whose top is z.  across=True: boards run along Y, side by side in X;
    False: they run along X, side by side in Y.  Heights (+-4 mm) and tones are hashed."""
    lo, hi = (x0, x1) if across else (y0, y1)
    n = max(1, round((hi - lo) / (width + gap)))
    w = (hi - lo) / n - gap
    for k in range(n):
        a = lo + k * (w + gap) + gap / 2
        tone = ("CabinLogEnd", "CabinPlankB", "CabinPlankC")[int((jit(seed, k) + 1) * 1.49) % 3]
        t = 0.045 + 0.004 * jit(seed + 1, k)
        if across:
            box(p, (a, y0, z), (a + w, y1, z + t), tone, skip=("bot",))
        else:
            box(p, (x0, a, z), (x1, a + w, z + t), tone, skip=("bot",))


def porch(p):
    hy = CY / 2
    y0, y1 = WALL_FACE, WALL_FACE + PORCH_D
    # deck: a dark joist slab, then individual boards across it (gapped, each a hair different in
    # height, three tones) so the deck is not one flat tone
    box(p, (-PORCH_HALF, y0 - 0.15, PORCH_FLOOR - 0.16), (PORCH_HALF, y1, PORCH_FLOOR - 0.045), "CabinLog",
        skip=(0,))
    boards(p, -PORCH_HALF, PORCH_HALF, y0 - 0.15, y1, PORCH_FLOOR - 0.045, 21, 0.20, 0.014)
    for x in (-PORCH_HALF + 0.25, 0.0, PORCH_HALF - 0.25):
        box(p, (x - 0.22, y1 - 0.42, 0), (x + 0.22, y1 - 0.02, PORCH_FLOOR - 0.16), "CabinStone",
            skip=("top",))
    # step, centred on the door
    sw, sd, sh = STEP
    box(p, (-sw, y1 - 0.06, 0), (sw, y1 + sd, sh - 0.045), "CabinLog", skip=(0,))   # tucked under the deck lip
    boards(p, -sw, sw, y1 - 0.06, y1 + sd, sh - 0.045, 31, 0.17, 0.012, across=False)
    # roof: shed from under the main eave to the post line
    z_hi = EAVE_Z - 0.35                     # underside at the wall: its top clears the main soffit by 3 cm at the eave
    y_post = y1 - 0.15
    y_out = y1 + 0.20
    slope = (z_hi - PORCH_LOW) / (y_post - y0)
    zat = lambda y: z_hi - (y - y0) * slope
    # the main roof's soffit must clear the porch roof's top where they overlap
    beam_z = zat(y_post) - 0.12
    for x in POST_X:                         # log posts, deck to beam (ends hidden)
        ring = hexring(POST_R)
        solid(p, [(x + u, y_post + w, PORCH_FLOOR) for u, w in ring],
              [(x + u, y_post + w, beam_z) for u, w in ring], "CabinLog", skip=("bot", "top"))
    log(p, 0, -PORCH_HALF - 0.20, PORCH_HALF + 0.20, y_post, beam_z, r=0.12)   # beam
    shake_porch(p, y0, y_out, zat, -PORCH_HALF - 0.30, PORCH_HALF + 0.30)


def shake_porch(p, y0, y1, zat, x0, x1):
    """The porch's shed roof: same shake courses, falling toward +Y."""
    n = max(1, round((y1 - y0) / SHAKE_ROW))
    nu = Vector((0, zat(y0) - zat(y1), y1 - y0)).normalized()
    ys = [y1 - (y1 - y0) * i / n for i in range(n + 1)]
    for i in range(n):
        ya, yb = ys[i], ys[i + 1]
        pa, pb = Vector((0, ya, zat(ya))), Vector((0, yb, zat(yb)))
        prof = [pa, pb, pb + nu * ROOF_T * 0.8, pa + nu * (ROOF_T * 0.8 + BUTT)]
        skip = [0, 1]
        solid(p, [Vector((x0, q.y, q.z)) for q in prof], [Vector((x1, q.y, q.z)) for q in prof],
              "CabinRoof", skip)
    p.face([(x0, y1, zat(y1)), (x1, y1, zat(y1)), (x1, y0, zat(y0)), (x0, y0, zat(y0))],
           "CabinRoof", -nu)


# ---------------------------------------------------------------------------
# Chimney
# ---------------------------------------------------------------------------
def stone_course(p, x0, d, hw, z0, z1, i, first=False):
    """One course of the chimney: two stones split off-centre (the split alternates side
    course by course, a running bond), each at its own depth and width, so the outline
    and the face both step like laid fieldstone."""
    s = 0.22 * hw * (1 if i % 2 else -1) + 0.08 * hw * jit(13, i)
    for k, (a, b) in enumerate(((-hw - STONE_JIT * jit(10, i), s), (s, hw + STONE_JIT * jit(12, i)))):
        dd = d + STONE_JIT * jit(9 + k, i)
        box(p, (x0, a, z0), (CH_X0 + dd, b, z1), "CabinStone", skip=() if first else ("bot",))


def chimney(p):
    """Fieldstone: a firebox base, a sloped shoulder, then the stack past the ridge."""
    x0 = CH_X0 - 0.10                        # tucked into the log faces
    z, i = 0.0, 0
    while z < BASE_H - 1e-6:
        z1 = min(BASE_H, z + STONE_COURSE)
        stone_course(p, x0, BASE_D, BASE_HW, z, z1, i, first=(i == 0))
        z, i = z1, i + 1
    # shoulder: base outline -> stack outline over 0.6 m
    zs = BASE_H + 0.6
    bot = [(x0, -BASE_HW, BASE_H), (CH_X0 + BASE_D, -BASE_HW, BASE_H),
           (CH_X0 + BASE_D, BASE_HW, BASE_H), (x0, BASE_HW, BASE_H)]
    top = [(x0, -STACK_HW, zs), (CH_X0 + STACK_D, -STACK_HW, zs),
           (CH_X0 + STACK_D, STACK_HW, zs), (x0, STACK_HW, zs)]
    solid(p, bot, top, "CabinStone", skip=("bot", "top"))
    z = zs
    while z < CH_TOP - 1e-6:
        z1 = min(CH_TOP, z + STONE_COURSE)
        stone_course(p, x0, STACK_D, STACK_HW, z, z1, i)
        z, i = z1, i + 1
    # cap slab, a touch wider
    box(p, (x0 - 0.04, -STACK_HW - 0.06, CH_TOP), (CH_X0 + STACK_D + 0.06, STACK_HW + 0.06, CH_TOP + 0.10),
        "CabinStone", skip=("bot",))


def build_part():
    p = Part("LogCabin")
    walls(p)
    foundation(p)
    openings(p)
    roof(p)
    porch(p)
    chimney(p)
    return p


# ---------------------------------------------------------------------------
# Blender side (barn.py's)
# ---------------------------------------------------------------------------
def get_material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    col, rough = MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = col
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = 0.0
    m.diffuse_color = col
    m.roughness = rough
    m.use_backface_culling = True
    return m


def bake(part):
    me = bpy.data.meshes.new(part.name)
    me.from_pydata(part.v, [], part.f)
    me.update()
    used = list(dict.fromkeys(part.m))
    idx = {n: i for i, n in enumerate(used)}
    for n in used:
        me.materials.append(get_material(n))
    for i, poly in enumerate(me.polygons):
        poly.material_index = idx[part.m[i]]
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)   # welds only; winding is authored
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = False
    ob = bpy.data.objects.new(part.name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def evaluated_tris(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    m = ev.to_mesh()
    m.calc_loop_triangles()
    n = len(m.loop_triangles)
    ev.to_mesh_clear()
    return n


def tris_by_material(ob):
    m = ob.data
    m.calc_loop_triangles()
    out = {}
    for t in m.loop_triangles:
        k = m.materials[t.material_index].name
        out[k] = out.get(k, 0) + 1
    return out


def check_facing(ob, n=24):
    """Ray-cast from a ring of eye points at the model; every first hit must be a face
    pointing back at the ray."""
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(ob, dg)
    bad = hits = 0
    where = []
    targets = [Vector((x, y, z)) for x in (-3.5, -1.5, 0, 1.5, 3.5, 4.0)
               for y in (-2.5, 0.03, 2.5, 3.5) for z in (0.4, 1.5, 2.8, 4.0, 5.0)]
    eyes = [Vector((math.cos(a) * 30, math.sin(a) * 30, h))
            for a in [2 * math.pi * k / n for k in range(n)] for h in (1.5, 6, 20)]
    for e in eyes:
        for t in targets:
            d = (t - e).normalized()
            loc, nrm, i, dist = tree.ray_cast(e, d)
            if loc is None:
                continue
            hits += 1
            if nrm.dot(d) > 0:
                bad += 1
                where.append(tuple(round(c, 2) for c in loc))
    return bad, hits, where[:6]


def _fresh_scene():
    for d in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for x in list(d):
            d.remove(x)


def build():
    _fresh_scene()
    ob = bake(build_part())
    t = evaluated_tris(ob)
    bad, hits, where = check_facing(ob)
    lo = [min(v.co[i] for v in ob.data.vertices) for i in range(3)]
    hi = [max(v.co[i] for v in ob.data.vertices) for i in range(3)]
    print("=" * 60)
    print(f"  LogCabin  {t} tris (budget {TRI_BUDGET})  materials {len(ob.data.materials)}"
          f"  images {len(bpy.data.images)}")
    print("  by material: " + "  ".join(f"{k} {v}" for k, v in tris_by_material(ob).items()))
    print(f"  bbox  x {lo[0]:.2f}..{hi[0]:.2f}  y {lo[1]:.2f}..{hi[1]:.2f}  z {lo[2]:.2f}..{hi[2]:.2f}")
    print(f"  eave {EAVE_Z:.3f}  slope {math.degrees(math.atan(SLOPE)):.1f} deg  wall face y {WALL_FACE:.2f}")
    print(f"  facing: {bad} inverted first-hits of {hits}  {where}")
    print("=" * 60)
    return ob


def export():
    build()
    bpy.ops.export_scene.gltf(
        filepath=f"{OUT_DIR}/{NAME}.glb", export_format="GLB",
        export_draco_mesh_compression_enable=False, export_yup=True,
        export_apply=True, export_materials="EXPORT", export_texcoords=False,
        export_normals=True, export_cameras=False, export_lights=False,
        use_selection=False)
    print(f"  wrote {OUT_DIR}/{NAME}.glb")
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print(f"  wrote {OUT_BLEND}")


if __name__ == "__main__":
    if "export" in sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else False:
        export()
    else:
        build()
