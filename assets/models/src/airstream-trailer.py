"""
ASSET-10 - Airstream travel trailer, parametric generator.

    blender -b --python-exit-code 1 --python airstream-trailer.py              build + checks, save .blend
    blender -b --python-exit-code 1 --python airstream-trailer.py -- --export  also write the .glb

Built for Blender 5.2 LTS.  Ships at 2378 tris (budget 2400), 7 materials, 0 images.  Style brief: .planning/research/ART-STYLE.md (flat colour, no
textures, faceted).  Mechanics: .planning/research/ASSETS.md.

REFERENCE (proportions, not detail): Airstream Flying Cloud 25FB, 2026 brochure
(airstream.com/wp-content/uploads/2025/08/Flying-Cloud-Brochure-2026.pdf): 26'2" long
overall, 8'5.5" wide incl. awning hardware, 9'7" tall with A/C.  The lane brief asked for
~7.6 m x 2.4 m x 2.9 m, so the model is a slightly short 25-footer: 7.60 m coupler-to-bumper,
2.44 m body, 2.92 m over the A/C shroud.

AXES.  The glTF "+Y up" export maps blender (x,y,z) -> gltf (x, z, -y).  The tongue must
point gltf -Z, so it is modelled at blender +Y.  Curb side = right of travel = blender +X
(-> gltf +X): the door, the step and the rolled awning are on +X.

CONSTRUCTION
  * The hull is ONE loft of a superellipse section (flat-ish belly, near-vertical flanks,
    big-radius roof).  Its ends are domes: each end station is the section scaled about an
    end centre, s(u) a superellipse in u, closed by a fan to a tip vertex.  Facets ARE the
    orange-peel end panels of a real Airstream; the highlight walks across them.
  * The split end glass (owner 12-10: a centre pane between two curved corner panes, bare skin
    mullions between, front and rear) is PROUD panes laid on the domes by ray-casting a
    (bearing x height) grid onto the hull: horizontal, as on the real thing.  (Bands of dome faces were tried first: the domes' rings are concentric about a low
    tip, so any face band reads as a horseshoe around the nose.)
  * Side windows, the door and the awning arms are PROUD shells that follow the midsection
    profile exactly (it is a prism there), with edge faces that start 3 cm inside the hull,
    so no grazing slot can open under an edge.
  * Wheel well = the skirt rows between two arch stations are left out of the loft and a dark
    box (back wall, roof, end walls, open underneath) closes the hole.
  * The propane tanks are the shipped propane-tank.glb (ASSET-05), imported at its own size.
  * Rivets and panel seams would be texture: dropped (DEC-081).  The metal is flat light
    grey, metalness 0, low roughness (ART-STYLE rule 5) - the ticket's fallback (2).
"""

import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix

# ---------------------------------------------------------------------------
# PARAMS (metres)
# ---------------------------------------------------------------------------
NAME = "airstream-trailer"
MODELS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # this checkout's assets/models
OUT_GLB = os.path.join(MODELS_DIR, f"{NAME}.glb")
OUT_BLEND = os.path.join(MODELS_DIR, "src", f"{NAME}.blend")
TRI_BUDGET = 2400   # 1800 (ticket) + the two shipped propane tanks, 2 x 330 (owner 12-10: use the model)

W = 1.22                  # body half-width (2.44 m)
ZB, ZM, ZT = 0.58, 1.00, 2.68   # belly, widest point, roof crown
WELL_X, WELL_Z = 0.86, 0.86     # wheel-well back wall and roof
# below the widest point the section is a hand list: flat belly out to the well wall, a tight
# chine, then a skirt that comes down past the tyre tops (the wheel well is cut through it)
LOW = [(0.0, ZB), (WELL_X, ZB), (1.12, 0.60), (1.19, 0.70), (1.215, WELL_Z)]
N_UP, SEG_UP = 3.6, 8     # roof superellipse exponent and segments per side

Y_REAR, Y_FRONT = -3.76, 2.62   # dome tips
END_R, END_F = 1.70, 1.55       # dome lengths (long sweeps, short straight)
ZE_R, ZE_F = 1.18, 1.02         # dome centre heights (tail sweeps up, nose sits low)
P_END = 3.2                     # dome superellipse exponent (plan + elevation)
END_STEPS = 6

ARCH = (-1.78, 0.08)            # wheel-well stations
AXLES = (-1.27, -0.43)
TYRE_R, TYRE_W, TRACK = 0.35, 0.21, 1.0   # TRACK = half-track to tyre centre
WHEEL_SIDES = 10

COUPLER_Y = 3.84                # front tip of the coupler (overall length = 3.84 + 3.76)

# materials: name -> (linear rgb, roughness).  Names are the runtime API; keep them stable.
MATS = {
    "AirstreamSkin":   ((0.40, 0.42, 0.44), 0.25),   # polished aluminium, read by its facets
    "AirstreamGlass":  ((0.020, 0.032, 0.045), 0.10),
    "AirstreamDark":   ((0.022, 0.022, 0.024), 0.80),   # belly, well, tyres, gaskets, frame
    "AirstreamWhite":  ((0.70, 0.70, 0.67), 0.55),   # A/C shroud, vents, propane tank paint
    "AirstreamAwning": ((0.42, 0.10, 0.05), 0.90),   # rolled awning: the warm accent
    "AirstreamLamp":   ((0.55, 0.02, 0.02), 0.40),
    "AirstreamBrass":  ((0.42, 0.27, 0.07), 0.45),   # propane valves (propane-tank.glb's ValveBrass)
}
MI = {n: i for i, n in enumerate(MATS)}

# ---------------------------------------------------------------------------
# geometry collector
# ---------------------------------------------------------------------------
V, F = [], []      # verts (tuples), faces (vert idx list, mat idx)


def vid(p):
    V.append(tuple(p))
    return len(V) - 1


def face(pts, mat, out=None):
    """Add a face from points.  `out` = a direction the face must point along (flipped if not)."""
    pts = [Vector(p) for p in pts]
    if out is not None:
        n = Vector((0, 0, 0))
        for a, b in zip(pts, pts[1:] + pts[:1]):
            n += a.cross(b)
        if n.dot(Vector(out)) < 0:
            pts.reverse()
    F.append(([vid(p) for p in pts], MI[mat]))


def convex(faces, centre, mat):
    """faces: lists of points of a convex solid; orient every face away from centre."""
    c = Vector(centre)
    for pts in faces:
        cen = sum((Vector(p) for p in pts), Vector()) / len(pts)
        face(pts, mat, cen - c)


def box(lo, hi, mat):
    x0, y0, z0 = lo
    x1, y1, z1 = hi
    P = lambda i, j, k: ((x0, x1)[i], (y0, y1)[j], (z0, z1)[k])
    fs = [[P(0, 0, 0), P(0, 1, 0), P(0, 1, 1), P(0, 0, 1)], [P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1)],
          [P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)], [P(0, 1, 0), P(1, 1, 0), P(1, 1, 1), P(0, 1, 1)],
          [P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0)], [P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)]]
    convex(fs, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), mat)


def cylinder(c, axis, r, h, sides, mat, cap_mat=None, caps=(True, True), r2=None, phase=0.5):
    """Cylinder (or frustum when r2) centred at c along axis 'x'|'y'|'z', length h."""
    r2 = r if r2 is None else r2
    c = Vector(c)
    ai = "xyz".index(axis)
    u, v = [i for i in range(3) if i != ai]

    def ring(rr, off):
        out = []
        for k in range(sides):
            a = 2 * math.pi * (k + phase) / sides
            p = c.copy()
            p[ai] += off
            p[u] += rr * math.cos(a)
            p[v] += rr * math.sin(a)
            out.append(p)
        return out
    a, b = ring(r, -h / 2), ring(r2, h / 2)
    fs = [[a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]] for k in range(sides)]
    convex(fs, c, mat)
    ax = Vector((0, 0, 0)); ax[ai] = 1
    if caps[0]:
        face(a, cap_mat or mat, -ax)
    if caps[1]:
        face(b, cap_mat or mat, ax)
    return a, b


def flat_bottom(n):
    """Phase that puts a flat (an edge, not a vertex) at the bottom of an 'x'-axis ring."""
    return (0.75 * n - 0.5) % 1.0


def tube(a, b, r, mat, sides=4):
    """Square-ish tube between two points (any direction)."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
    s1 = d.cross(up).normalized()
    s2 = d.cross(s1).normalized()
    ra, rb = [], []
    for k in range(sides):
        ang = 2 * math.pi * (k + 0.5) / sides
        o = (s1 * math.cos(ang) + s2 * math.sin(ang)) * r
        ra.append(a + o); rb.append(b + o)
    fs = [[ra[k], ra[(k + 1) % sides], rb[(k + 1) % sides], rb[k]] for k in range(sides)]
    convex(fs, (a + b) / 2, mat)
    face(ra, mat, a - b)
    face(rb, mat, b - a)


# ---------------------------------------------------------------------------
# the section
# ---------------------------------------------------------------------------
def half_profile():
    """(x, z) from belly centre up the +X side to the roof crown; z is monotonic."""
    pts = list(LOW)
    for k in range(0, SEG_UP + 1):                    # t: 0 .. 90
        t = (math.pi / 2) * k / SEG_UP
        c, s = math.cos(t), math.sin(t)
        pts.append((W * abs(c) ** (2 / N_UP), ZM + (ZT - ZM) * abs(s) ** (2 / N_UP)))
    pts[-1] = (0.0, ZT)
    return pts


HALF = half_profile()
# closed ring: +X side bottom->top, then -X side top->bottom (crown and belly centre shared)
RING = HALF + [(-x, z) for x, z in reversed(HALF[1:-1])]
NR = len(RING)


def x_at(z):
    """Hull half-width of the midsection at height z (on the +X half)."""
    for (x0, z0), (x1, z1) in zip(HALF, HALF[1:]):
        if z0 <= z <= z1:
            t = (z - z0) / (z1 - z0)
            return x0 + (x1 - x0) * t
    return 0.0


def profile_span(z0, z1):
    """+X profile points from z0 to z1 with 2D outward normals."""
    pts = []
    for i, (x, z) in enumerate(HALF):
        if z0 < z < z1:
            pts.append((i, x, z))
    out = [(None, x_at(z0), z0)] + pts + [(None, x_at(z1), z1)]
    res = []
    for k, (i, x, z) in enumerate(out):
        a = out[max(k - 1, 0)]
        b = out[min(k + 1, len(out) - 1)]
        tx, tz = b[1] - a[1], b[2] - a[2]
        n = Vector((tz, -tx)).normalized()          # tangent rotated -90 deg: outward on +X side
        res.append((Vector((x, z)), n))
    return res


def panel(y0, y1, z0, z1, side, off, mat, edge_mat, depth=0.03):
    """Proud shell following the midsection profile.  side = +1 (curb) / -1 (road)."""
    prof = profile_span(z0, z1)
    P = [(p + n * off) for p, n in prof]
    Q = [(p - n * depth) for p, n in prof]
    X = lambda v, y: Vector((side * v.x, y, v.y))
    for k in range(len(prof) - 1):
        n = prof[k][1] + prof[k + 1][1]
        face([X(P[k], y0), X(P[k + 1], y0), X(P[k + 1], y1), X(P[k], y1)], mat,
             (side * n.x, 0, n.y))
        for y, o in ((y0, -1), (y1, 1)):
            face([X(Q[k], y), X(Q[k + 1], y), X(P[k + 1], y), X(P[k], y)], edge_mat, (0, o, 0))
    for k, o in ((0, -1), (len(prof) - 1, 1)):
        j = k + o if 0 <= k + o < len(prof) else k - o
        t = prof[k][0] - prof[j][0]
        face([X(Q[k], y0), X(P[k], y0), X(P[k], y1), X(Q[k], y1)], edge_mat, (side * t.x, 0, t.y))


# ---------------------------------------------------------------------------
# parts
# ---------------------------------------------------------------------------
def stations():
    """(y, scale, zc) from rear tip to front tip; tips have scale 0."""
    st = []
    for k in range(END_STEPS, 0, -1):                 # rear dome, tip first
        th = (math.pi / 2) * k / END_STEPS
        u, s = math.sin(th) ** (2 / P_END), math.cos(th) ** (2 / P_END)
        st.append((Y_REAR + END_R * (1 - u), s, ZE_R))
    y_r0, y_f0 = Y_REAR + END_R, Y_FRONT - END_F
    for y in sorted({y_r0, ARCH[0], ARCH[1], y_f0}):
        st.append((y, 1.0, None))
    for k in range(1, END_STEPS + 1):
        th = (math.pi / 2) * k / END_STEPS
        u, s = math.sin(th) ** (2 / P_END), math.cos(th) ** (2 / P_END)
        st.append((y_f0 + END_F * u, s, ZE_F))
    return st


def hull():
    st = stations()
    rings = []
    for y, s, zc in st:
        if s < 1e-6:
            rings.append(None)
            continue
        zc = zc if zc is not None else 0.0
        rings.append([Vector((x * s, y, zc + (z - zc) * s)) for x, z in RING])
    centre = Vector((0, (Y_REAR + Y_FRONT) / 2, 1.5))
    n_win = END_STEPS
    for j in range(len(st) - 1):
        a, b = rings[j], rings[j + 1]
        y0, y1 = st[j][0], st[j + 1][0]
        for i in range(NR):
            i2 = (i + 1) % NR
            if a is None:                              # rear tip fan
                tip = Vector((0, y0, ZE_R))
                pts = [tip, b[i], b[i2]]
            elif b is None:                            # front tip fan
                tip = Vector((0, y1, ZE_F))
                pts = [a[i], a[i2], tip]
            else:
                pts = [a[i], a[i2], b[i2], b[i]]
            cen = sum(pts, Vector()) / len(pts)
            c = centre.copy()
            c.y = min(max(cen.y, Y_REAR + END_R), Y_FRONT - END_F)
            mat = "AirstreamSkin"
            mz = (RING[i][1] + RING[i2][1]) / 2
            mx = (RING[i][0] + RING[i2][0]) / 2
            # belly: the down-facing bottom rows
            if mz < ZB + 0.05:
                mat = "AirstreamDark"
            # wheel well: the skirt rows between the arch stations are cut away (well() closes it)
            if (y0, y1) == ARCH and min(abs(RING[i][0]), abs(RING[i2][0])) > WELL_X - 1e-6 \
                    and max(RING[i][1], RING[i2][1]) < WELL_Z + 1e-6:
                continue
            face(pts, mat, cen - c)


# Split end glass, as on the real ends: a centre pane flanked by two curved corner panes, the
# bare skin between them reading as the mullion.  (bearing0, bearing1, columns of verts) per pane,
# bearings in degrees about the dome axis; one row-height list per end.
FRONT_ROWS = (1.40, 1.56, 1.72, 1.88)
FRONT_PANES = ((-20.0, 20.0, 5), (24.0, 62.0, 6), (-62.0, -24.0, 6))
REAR_ROWS = (1.78, 1.94, 2.10)
REAR_PANES = ((-13.0, 13.0, 3), (17.0, 40.0, 4), (-40.0, -17.0, 4))
WIN_OFF = 0.04                  # glass stand-off: clears the hull ridges between grid points


def ends():
    """(sign, rows, panes, dome-axis y) for the front and rear end glass."""
    return ((1, FRONT_ROWS, FRONT_PANES, Y_FRONT - END_F), (-1, REAR_ROWS, REAR_PANES, Y_REAR + END_R))


def bearing_ray(sgn, y_axis, ph_deg, z):
    d = Vector((-math.sin(math.radians(ph_deg)), -sgn * math.cos(math.radians(ph_deg)), 0))
    return Vector((0, y_axis, z)) - d * 6, d


def dome_windows():
    """Proud glass panes on the domes: a grid of (bearing about the dome axis, height) points
    ray-cast onto the hull, pushed out along the hull normal; dark edge faces from inside."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromPolygons([Vector(v) for v in V], [f for f, _ in F])
    for sgn, rows, panes, y_axis in ends():
        for b0, b1, ncol in panes:
            grid = []
            for z in rows:
                row = []
                for c in range(ncol):
                    loc, nrm, _, _ = tree.ray_cast(*bearing_ray(sgn, y_axis, b0 + (b1 - b0) * c / (ncol - 1), z))
                    row.append((loc, nrm))
                grid.append(row)
            P = [[l + n * WIN_OFF for l, n in r] for r in grid]
            Q = [[l - n * 0.03 for l, n in r] for r in grid]
            N = [[n for _, n in r] for r in grid]
            R, C = len(rows), ncol
            for r in range(R - 1):
                for c in range(C - 1):
                    face([P[r][c], P[r][c + 1], P[r + 1][c + 1], P[r + 1][c]], "AirstreamGlass",
                         N[r][c] + N[r + 1][c + 1])
            for r, o in ((0, -1), (R - 1, 1)):                 # sill and head
                for c in range(C - 1):
                    face([Q[r][c], Q[r][c + 1], P[r][c + 1], P[r][c]], "AirstreamDark", (0, 0, o))
            for c, o in ((0, -1), (C - 1, 1)):                 # the two jambs (mullion sides)
                side = (P[0][c] - P[0][C - 1 - c]).normalized()
                for r in range(R - 1):
                    face([Q[r][c], Q[r + 1][c], P[r + 1][c], P[r][c]], "AirstreamDark", side)


def well():
    """Dark box behind the cut-away skirt: back wall, roof, two end walls; open underneath."""
    lowside = [p for p in LOW if p[0] >= WELL_X - 1e-6]          # (WELL_X, ZB) .. (x, WELL_Z)
    y0, y1 = ARCH
    for sd in (1, -1):
        X = lambda x, y, z: (sd * x, y, z)
        xt = lowside[-1][0]
        face([X(WELL_X, y0, ZB), X(WELL_X, y1, ZB), X(WELL_X, y1, WELL_Z), X(WELL_X, y0, WELL_Z)],
             "AirstreamDark", (sd, 0, 0))
        face([X(WELL_X, y0, WELL_Z), X(WELL_X, y1, WELL_Z), X(xt, y1, WELL_Z), X(xt, y0, WELL_Z)],
             "AirstreamDark", (0, 0, -1))
        for y, o in ((y0, 1), (y1, -1)):
            face([X(x, y, z) for x, z in lowside] + [X(WELL_X, y, WELL_Z)], "AirstreamDark", (0, o, 0))


def wheels():
    for y in AXLES:
        for side in (1, -1):
            x = side * TRACK
            zc = TYRE_R * math.cos(math.pi / WHEEL_SIDES)
            a, b = cylinder((x, y, zc), "x", TYRE_R, TYRE_W, WHEEL_SIDES, "AirstreamDark",
                            caps=(False, False), phase=flat_bottom(WHEEL_SIDES))
            # outer sidewall ring + polished rim disc; inner side closed dark
            outer, inner = (b, a) if side > 0 else (a, b)
            ox = x + side * TYRE_W / 2
            rim = [Vector((ox - side * 0.02, p.y + (p.y - y) * -0.42, zc + (p.z - zc) * 0.58))
                   for p in outer]
            for k in range(WHEEL_SIDES):
                k2 = (k + 1) % WHEEL_SIDES
                face([outer[k], outer[k2], rim[k2], rim[k]], "AirstreamDark", (side, 0, 0))
            face(rim, "AirstreamSkin", (side, 0, 0))
            face(inner, "AirstreamDark", (-side, 0, 0))


TANK_GLB = os.path.join(MODELS_DIR, "propane-tank.glb")   # ASSET-05, 20 lb, 0.31 x 0.46 m
TANK_MATS = {"TankPaint": "AirstreamWhite", "TankDark": "AirstreamDark", "ValveBrass": "AirstreamBrass"}


def propane_tanks(z_plate):
    """Two of the shipped propane-tank.glb (owner 12-10: the real model, not drawn bottles), at its
    own real size, standing on the tank plate, outlets turned outboard.  Its materials fold into
    ours (TANK_MATS) so the tanks add one draw call (brass), not three."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=TANK_GLB)
    new = [o for o in bpy.data.objects if o not in before]
    for x, yaw in ((0.2, -math.pi / 2), (-0.2, math.pi / 2)):        # outlet (+Y) -> +X / -X
        rot = Matrix.Rotation(yaw, 4, "Z")
        for o in new:
            if o.type != "MESH":
                continue
            me = o.data
            m = Matrix.Translation((x, 3.08, z_plate)) @ rot @ o.matrix_world
            for p in me.polygons:
                F.append(([vid(m @ me.vertices[v].co) for v in p.vertices],
                          MI[TANK_MATS[me.materials[p.material_index].name]]))
    for o in new:
        bpy.data.objects.remove(o)


def tongue():
    zr = ZB + 0.01 - 0.06 * math.sqrt(0.5)   # square rail (corners on the diagonals): top 1 cm into the belly
    # A-frame rails: from under the floor to the coupler
    for side in (1, -1):
        tube((side * 0.56, 1.0, zr), (side * 0.07, COUPLER_Y - 0.28, zr), 0.06, "AirstreamDark")
    box((-0.09, COUPLER_Y - 0.34, zr - 0.08), (0.09, COUPLER_Y, zr + 0.05), "AirstreamDark")   # coupler
    box((-0.10, COUPLER_Y - 0.30, zr + 0.05), (0.10, COUPLER_Y - 0.16, zr + 0.10), "AirstreamDark")   # latch
    # tank plate across the rails
    box((-0.39, 2.90, zr + 0.04), (0.39, 3.26, zr + 0.07), "AirstreamDark")   # sized to the two tanks
    box((-0.39, 2.90, zr + 0.07), (0.39, 2.93, zr + 0.20), "AirstreamDark")   # tray lip behind them
    propane_tanks(zr + 0.07)
    # tongue jack: post through the tongue, crank on top, caster wheel on the ground
    jy = 3.48
    cylinder((0, jy, 0.62), "z", 0.045, 0.62, 6, "AirstreamDark")
    cylinder((0, jy, 0.25), "z", 0.035, 0.18, 6, "AirstreamSkin", caps=(False, False))
    box((-0.05, jy - 0.03, 0.08), (0.05, jy + 0.03, 0.18), "AirstreamDark")      # fork
    cylinder((0, jy, 0.075 * math.cos(math.pi / 8)), "x", 0.075, 0.07, 8, "AirstreamDark", phase=flat_bottom(8))                 # jack wheel, on z=0
    tube((0, jy, 0.93), (0.16, jy, 0.93), 0.015, "AirstreamDark")                  # crank


def windows():
    zs, zh = 1.36, 1.86
    for side, spans in ((1, [(-1.62, -0.62)]), (-1, [(0.30, 0.96), (-1.48, -0.58)])):
        for y0, y1 in spans:
            panel(y0, y1, zs, zh, side, 0.022, "AirstreamGlass", "AirstreamDark")


def door():
    y0, y1 = 0.24, 0.92
    panel(y0, y1, 0.66, 2.10, 1, 0.018, "AirstreamSkin", "AirstreamDark")
    panel(y0 + 0.14, y1 - 0.14, 1.52, 1.92, 1, 0.032, "AirstreamGlass", "AirstreamDark")
    # handle: a dark block on the door face
    x = x_at(1.12) + 0.018
    box((x - 0.01, y0 + 0.05, 1.08), (x + 0.04, y0 + 0.17, 1.15), "AirstreamDark")
    # entry step: tread + riser tucked under the belly
    box((0.86, y0 + 0.04, 0.32), (1.30, y1 - 0.04, 0.40), "AirstreamDark")
    box((0.86, y0 + 0.04, 0.40), (0.96, y1 - 0.04, ZB + 0.06), "AirstreamDark")


def awning():
    """Rolled awning along the curb-side roof shoulder, plus two stowed arms down the flank."""
    z = 2.16
    x = x_at(z)
    i = next(k for k, (px, pz) in enumerate(HALF) if pz > z)
    (xa, za), (xb, zb) = HALF[i - 1], HALF[i]
    n = Vector((zb - za, -(xb - xa))).normalized()
    r = 0.075
    c = Vector((x, z)) + n * (r - 0.01)
    cylinder((c.x, -0.5, c.y), "y", r, 3.0, 8, "AirstreamAwning")
    panel(-2.00, 1.00, z - 0.10, z - 0.06, 1, 0.025, "AirstreamSkin", "AirstreamSkin")   # rail
    for y in (-1.93, 0.94):
        panel(y - 0.03, y + 0.03, 0.78, z - 0.06, 1, 0.03, "AirstreamSkin", "AirstreamDark")


def roof():
    # A/C shroud: chamfered box sunk into the roof crown
    zr = ZT - 0.08
    xs, y0, y1, h = 0.38, -0.85, 0.15, 0.24
    top = ZT + h
    ch = 0.07
    sec = [(-xs, zr), (xs, zr), (xs, top - ch), (xs - ch, top), (-xs + ch, top), (-xs, top - ch)]
    fs = []
    for (ax, az), (bx, bz) in zip(sec, sec[1:] + sec[:1]):
        fs.append([(ax, y0, az), (bx, y0, bz), (bx, y1 - 0.08, bz), (ax, y1 - 0.08, az)])
    fs.append([(x, y0, z) for x, z in sec])
    # sloped nose of the shroud
    nose = [(x, y1, z if z < top - ch - 0.02 else top - ch - 0.04) for x, z in sec]
    for (a, b), (c, d) in zip(zip([(x, y1 - 0.08, z) for x, z in sec], nose),
                              zip([(x, y1 - 0.08, z) for x, z in sec[1:] + sec[:1]], nose[1:] + nose[:1])):
        fs.append([a, c, d, b])
    fs.append(nose)
    convex(fs, (0, (y0 + y1) / 2, (zr + top) / 2), "AirstreamWhite")
    # two roof vents
    for y in (0.7, -1.75):
        box((-0.2, y - 0.2, ZT - 0.05), (0.2, y + 0.2, ZT + 0.07), "AirstreamWhite")


def rear():
    # bumper / hose box under the tail dome, running forward into the belly
    box((-0.9, -3.56, 0.56), (0.9, -2.9, 0.74), "AirstreamDark")
    for x in (-0.78, 0.78):
        box((x - 0.10, -3.575, 0.62), (x + 0.10, -3.555, 0.70), "AirstreamLamp")


# ---------------------------------------------------------------------------
# assemble
# ---------------------------------------------------------------------------
def fresh():
    for d in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.cameras,
              bpy.data.lights):
        for x in list(d):
            d.remove(x)


def material(name, col, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*col, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = rough
    m.diffuse_color = (*col, 1.0)
    return m


def build():
    fresh()
    V.clear(); F.clear()
    hull()
    dome_windows()
    well(); wheels(); tongue(); windows(); door(); awning(); roof(); rear()

    bm = bmesh.new()
    bv = [bm.verts.new(p) for p in V]
    faces = [bm.faces.new([bv[i] for i in idx]) for idx, _ in F]
    for f, (_, m) in zip(faces, F):
        f.material_index = m
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.faces.ensure_lookup_table()
    me = bpy.data.meshes.new(NAME)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = False
    for n, (col, r) in MATS.items():
        me.materials.append(material(n, col, r))
    ob = bpy.data.objects.new("Airstream", me)
    bpy.context.collection.objects.link(ob)
    # base-seated + centred on the footprint
    lo = [min(v.co[i] for v in me.vertices) for i in range(3)]
    hi = [max(v.co[i] for v in me.vertices) for i in range(3)]
    shift = Vector((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))
    for v in me.vertices:
        v.co += shift
    return ob, shift


# ---------------------------------------------------------------------------
# checks
# ---------------------------------------------------------------------------
def evaluated_tris(ob):
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    m = ev.to_mesh(); m.calc_loop_triangles(); n = len(m.loop_triangles); ev.to_mesh_clear()
    return n


def check_facing(ob, n=24):
    """Ray-cast from a ring of eyes; every first hit must face back at the ray."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(ob, bpy.context.evaluated_depsgraph_get())
    bad = hits = 0
    targets = [Vector((x, y, z)) for x in (-1, 0, 1) for y in (-3.5, -2, -0.5, 1, 2.5, 3.5)
               for z in (0.2, 0.7, 1.4, 2.2, 2.8)]
    eyes = [Vector((math.cos(a) * 20, math.sin(a) * 20, h))
            for a in [2 * math.pi * k / n + 0.0137 for k in range(n)] for h in (0.4, 1.5, 6, 15)]
    for e in eyes:
        for t in targets:
            d = (t - e).normalized()
            loc, nrm, i, dist = tree.ray_cast(e, d)
            if loc is None:
                continue
            hits += 1
            bad += nrm.dot(d) > 0
    return bad, hits


def check_glass(ob, shift):
    """Rays into the inner 80 % of every end pane must hit glass first; rays down the centre of
    every mullion must hit the skin (the split is real, not glass)."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromObject(ob, bpy.context.evaluated_depsgraph_get())
    me = ob.data
    name = lambda i: me.materials[me.polygons[i].material_index].name
    bad = n = mull_bad = mull_n = 0
    for sgn, rows, panes, y_axis in ends():
        zs = [rows[0] + (rows[-1] - rows[0]) * (0.1 + 0.8 * b / 4) for b in range(5)]
        for b0, b1, _ in panes:
            for a in range(9):
                ph = b0 + (b1 - b0) * (0.1 + 0.8 * a / 8)
                for z in zs:
                    o, d = bearing_ray(sgn, y_axis + shift.y, ph, z + shift.z)
                    loc, nrm, i, _ = tree.ray_cast(o + Vector((shift.x, 0, 0)), d)
                    n += 1
                    bad += loc is None or name(i) != "AirstreamGlass"
        edges = sorted(b for p in panes for b in p[:2])
        for lo, hi in zip(edges[1::2], edges[2::2]):         # the gaps between neighbouring panes
            for z in zs:
                o, d = bearing_ray(sgn, y_axis + shift.y, (lo + hi) / 2, z + shift.z)
                loc, nrm, i, _ = tree.ray_cast(o + Vector((shift.x, 0, 0)), d)
                mull_n += 1
                mull_bad += loc is None or name(i) != "AirstreamSkin"
    return bad, n, mull_bad, mull_n


def report(ob, shift):
    me = ob.data
    lo = [min(v.co[i] for v in me.vertices) for i in range(3)]
    hi = [max(v.co[i] for v in me.vertices) for i in range(3)]
    by = {}
    for p in me.polygons:
        k = me.materials[p.material_index].name
        by[k] = by.get(k, 0) + len(p.vertices) - 2
    bad, hits = check_facing(ob)
    poke = check_glass(ob, shift)
    print("=" * 60)
    print(f"  {NAME}: {evaluated_tris(ob)} tris (budget {TRI_BUDGET}), {len(me.materials)} materials, "
          f"{len(bpy.data.images)} images")
    for k, v in sorted(by.items(), key=lambda kv: -kv[1]):
        print(f"     {k:<18}{v:5d}")
    print(f"  size  x {hi[0]-lo[0]:.3f}  y {hi[1]-lo[1]:.3f}  z {hi[2]-lo[2]:.3f}   (blender; y = length)")
    print(f"  shift applied {tuple(round(c, 3) for c in shift)}  -> tyre contact z = {TYRE_R - TYRE_R + shift.z:.3f}")
    print(f"  facing: {bad} inverted first-hits of {hits}")
    print(f"  end glass: {poke[0]} of {poke[1]} pane rays miss the glass; {poke[2]} of {poke[3]} mullion rays miss the skin")
    print("=" * 60)


def export():
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB, export_format="GLB", export_draco_mesh_compression_enable=False,
        export_yup=True, export_apply=True, export_materials="EXPORT", export_normals=True,
        export_cameras=False, export_lights=False, use_selection=False, use_active_scene=True)
    print(f"  wrote {OUT_GLB}")


if __name__ == "__main__":
    ob, shift = build()
    report(ob, shift)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    if "--export" in sys.argv:
        export()
