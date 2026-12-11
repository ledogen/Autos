"""
ASSET-75 — IBC tote: a caged 1000 L bulk water tank on a plastic pallet, strapped to the bed.  Generator.

    blender -b --python-exit-code 1 --python assets/models/src/ibc-tote.py      build, check, export, save .blend

Built for: Blender 5.2  |  Targets: assets/models/ibc-tote.glb  ·  source: assets/models/src/ibc-tote.blend
Style brief: .planning/research/ART-STYLE.md  ·  Mechanics: .planning/research/ASSETS.md

REFERENCE (proportions, not detail): Schütz MX 1000 spec sheet, 1200 x 1000 x 1160 mm; Wikipedia
"Intermediate bulk container" (1000 L caged IBC about 1200 x 1000 x 1150 mm) and the Commons photos
listed in the ticket.  Built at 1.20 x 1.00 m, 1.16 m to the top of the cage, 1.17 m over the cap.

AXES.  Long axis (1.2 m) along Blender +Y (= glTF -Z, the project's forward).  The drain valve is on
the +Y end face (a 1.0 m face, as on the real tote), so the asset's forward is the valve end; the
placement code turns it to face the tailgate.  Base-seated, centred on the pallet footprint (the
valve stands 4 cm proud of it).

CONSTRUCTION
  * Cage: 7 horizontal rings of 20 mm square tube swept round a chamfered rectangle (mitred joints),
    verticals standing half a tube proud of the rings (the welded crossings of the real cage), corner
    posts turned 45 deg on the chamfers, two top tubes either side of the cap, and the galvanised
    ID plate on the valve face.  The cage is the silhouette; it gets the most tris.
  * Bottle: one loft of a rounded rectangle whose faces bulge out to the cage at mid-height.  Its
    lowest band is ToteBase: the black moulded tray of the plastic pallet the bottle sits in.
    Open underneath (it sits on the deck).  No water line (orchestrator brief 2026-12-10).
  * Pallet: deck, 3 x 3 feet, three runners: four-way fork entry, black plastic.
  * Valve: hex stub, body, outlet and a red lever, bottom-centre of the +Y face.
  * Straps: two, across the bed over the top ring, out to the bed-wall tie-downs (freight.py
    hull_strap + BED_ANCHORS, the shared convention).

MATERIALS (names are the runtime API; none recolourable):
  ToteTank  translucent white, alpha 0.82, single-sided (ART-STYLE rule 7: a closed wrap)
  ToteCage  galvanised grey: cage, plate, valve body
  ToteBase  near-black: pallet + the tray band of the bottle
  ToteCap   red: fill cap and valve lever (one material for both accents; the ticket's ToteValve merged)
  Strap     the freight kits' strap material (double-sided)

COLLISION: box 1.20 x 1.00 x 1.17 m.  Mass: tote ~60 kg tare; a full 1000 L is ~1060 kg, over the
Ranger's payload, so the job's tote is partly filled (ticket: 400-700 kg).
"""
import bpy, bmesh, importlib.util, math, os
from mathutils import Vector, Matrix

SRC = os.path.dirname(os.path.abspath(__file__))                         # assets/models/src
OUT_DIR = os.path.dirname(SRC)                                             # this checkout's assets/models
NAME = "ibc-tote"
OUT_BLEND = f"{SRC}/{NAME}.blend"
TRI_BUDGET = 1500

# ---------------------------------------------------------------- params (metres)
HX, HY = 0.50, 0.60          # cage outer half-extents (1.0 x 1.2 footprint)
T = 0.020                    # square tube
H_TOP = 1.16                 # top of the cage
N_RING = 7                   # horizontal rings, bottom one on the deck
CH = 0.07                    # corner chamfer of the ring path
N_VERT_X, N_VERT_Y = 5, 6    # interior verticals on the 1.0 m end faces / the 1.2 m side faces
TOP_TUBE_X = 0.17            # the two top tubes, either side of the cap
PLATE = (0.50, 0.34, 0.33)   # ID plate width, height, bottom z (valve face)

DECK_Z0, DECK_Z1 = 0.115, 0.14   # pallet deck
FOOT = 0.12                      # foot block side; feet from RUN_H to DECK_Z0
RUN_H, RUN_W = 0.022, 0.12       # runners along Y under the feet

TRAY_TOP = 0.26                  # the bottle's black tray band ends here
BOTTLE_R = 0.10                  # plan corner radius of the bottle
BOTTLE_TOP = 1.125
BULGE = 0.012                    # mid-height face bulge (to the cage's inner face)
CLEAR = 0.002                    # air between the bulge and the rings' inner faces
# elevation profile: (z, inset from the base rectangle, bulge weight)
PROFILE = [(DECK_Z1, 0.030, 0), (0.17, 0.006, 0), (TRAY_TOP, 0.0, 0.1), (0.45, 0.0, 0.7), (0.66, 0.0, 1.0),
           (0.87, 0.0, 0.7), (1.05, 0.0, 0.1), (1.10, 0.014, 0), (BOTTLE_TOP, 0.045, 0)]

NECK_R, CAP_R, CAP_TOP = 0.075, 0.090, 1.17
VALVE_Z = 0.215

STRAP_Y = (-0.36, 0.36)
STRAP_W = 0.05

MATS = {
    "ToteTank": ((0.82, 0.83, 0.80, 1), 0.35),
    "ToteCage": ((0.20, 0.21, 0.22, 1), 0.40),
    "ToteBase": ((0.020, 0.020, 0.021, 1), 0.80),
    "ToteCap":  ((0.55, 0.030, 0.020, 1), 0.50),
}
TANK_ALPHA = 0.82


def _load(name, file):
    spec = importlib.util.spec_from_file_location(name, f"{SRC}/{file}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


fr = _load("freight", "freight.py")    # Builder, hull_strap, BED_ANCHORS, checks, scene helpers
fr.MATS.update(MATS)                   # the Builder's slots and get_material read this dict


# ---------------------------------------------------------------- geometry helpers
def chamfer_rect(hx, hy, c):
    """CCW (seen from +Z) rectangle with its four corners cut by c."""
    return [(hx - c, -hy), (hx, -hy + c), (hx, hy - c), (hx - c, hy),
            (-hx + c, hy), (-hx, hy - c), (-hx, -hy + c), (-hx + c, -hy)]


def ring(b, pts, z, t, mat):
    """Square tube swept round a closed CCW polygon at height z, mitred at every vertex."""
    n = len(pts)
    P = [Vector((x, y, 0)) for x, y in pts]
    up = Vector((0, 0, 1))
    secs = []
    for i in range(n):
        d0 = (P[i] - P[i - 1]).normalized(); d1 = (P[(i + 1) % n] - P[i]).normalized()
        n0, n1 = d0.cross(up), d1.cross(up)                    # outward edge normals
        m = (n0 + n1) / (1 + n0.dot(n1))                       # mitre: offset d along each edge normal
        o, i_ = P[i] + m * t / 2, P[i] - m * t / 2
        lo, hi = Vector((0, 0, z - t / 2)), Vector((0, 0, z + t / 2))
        secs.append((o + lo, o + hi, i_ + hi, i_ + lo))       # out-low, out-high, in-high, in-low
    for i in range(n):
        A, B = secs[i], secs[(i + 1) % n]
        b.face([A[0], B[0], B[1], A[1]], mat)    # outer
        b.face([A[1], B[1], B[2], A[2]], mat)    # top
        b.face([A[2], B[2], B[3], A[3]], mat)    # inner
        b.face([A[3], B[3], B[0], A[0]], mat)    # bottom


def prism(b, centre, axis_rot, r, n, z0, z1, mat, cap=True, phase=0.0):
    """n-sided prism along local Z from z0 to z1, turned by the rotation matrix axis_rot (proper, so
    winding survives), placed at centre.  Sides + the far cap (z1)."""
    M = Matrix.Translation(centre) @ axis_rot
    ring0 = [M @ Vector((r * math.cos(phase + 2 * math.pi * k / n), r * math.sin(phase + 2 * math.pi * k / n), z0)) for k in range(n)]
    ring1 = [M @ Vector((r * math.cos(phase + 2 * math.pi * k / n), r * math.sin(phase + 2 * math.pi * k / n), z1)) for k in range(n)]
    for k in range(n):
        j = (k + 1) % n
        b.face([ring0[k], ring0[j], ring1[j], ring1[k]], mat)
    if cap:
        b.face(ring1, mat)


def bottle_plan(inset, bulge_w):
    """CCW plan ring of the bottle: rounded corners (3 segments) + two bulging points per side."""
    hx, hy = HX - 1.5 * T - BULGE - CLEAR - inset, HY - 1.5 * T - BULGE - CLEAR - inset
    r = max(BOTTLE_R - inset, 0.02)
    pts = []
    corners = [(hx - r, -hy + r, -90), (hx - r, hy - r, 0), (-hx + r, hy - r, 90), (-hx + r, -hy + r, 180)]
    for ci, (cx, cy, a0) in enumerate(corners):
        for s in range(4):
            a = math.radians(a0 + 30 * s)
            g = BULGE * bulge_w * 0.35
            pts.append((cx + (r + g) * math.cos(a), cy + (r + g) * math.sin(a)))
        # two points along the side to the next corner, pushed out by the bulge
        nx, ny, _ = corners[(ci + 1) % 4]
        ex, ey = pts[-1]
        nxt_a = math.radians(corners[(ci + 1) % 4][2])
        sx, sy = nx + (r) * math.cos(nxt_a), ny + (r) * math.sin(nxt_a)
        out = Vector((math.cos(math.radians(a0 + 90)), math.sin(math.radians(a0 + 90))))
        for f in (1 / 3, 2 / 3):
            px, py = ex + (sx - ex) * f, ey + (sy - ey) * f
            pts.append((px + out.x * BULGE * bulge_w, py + out.y * BULGE * bulge_w))
    return pts


# ---------------------------------------------------------------- parts
def build_pallet(b):
    m = "ToteBase"
    b.box((-HX, -HY, DECK_Z0), (HX, HY, DECK_Z1), m)
    fx = [-HX + FOOT / 2, 0.0, HX - FOOT / 2]
    fy = [-HY + FOOT / 2, 0.0, HY - FOOT / 2]
    for x in fx:
        for y in fy:
            b.box((x - FOOT / 2, y - FOOT / 2, RUN_H), (x + FOOT / 2, y + FOOT / 2, DECK_Z0), m, skip=("+z", "-z"))
    for x in fx:   # runners along Y: fork entry from the ends over them, from the sides between them
        x0, x1 = max(x - RUN_W / 2, -HX), min(x + RUN_W / 2, HX)
        b.box((x0, -HY, 0.0), (x1, HY, RUN_H), m, skip=("+z",))


def build_cage(b):
    m = "ToteCage"
    path = chamfer_rect(HX - T, HY - T, CH)                     # ring centreline: one tube in
    z0, z1 = DECK_Z1 + T / 2, H_TOP - T / 2
    ring_z = [z0 + (z1 - z0) * k / (N_RING - 1) for k in range(N_RING)]
    for z in ring_z:
        ring(b, path, z, T, m)
    vz0, vz1 = DECK_Z1, H_TOP - 0.008                           # verticals stop inside the top ring
    h = T / 2
    for k in range(1, N_VERT_X + 1):                            # the two 1.0 m end faces (+-Y)
        x = -HX + 2 * HX * k / (N_VERT_X + 1)
        for sy in (-1, 1):
            zb = ring_z[1] if (sy > 0 and abs(x) < 0.05) else vz0   # the centre post clears the valve
            b.box((x - h, sy * (HY - h) - h, zb), (x + h, sy * (HY - h) + h, vz1), m, skip=("-z",))
    for k in range(1, N_VERT_Y + 1):                            # the two 1.2 m side faces (+-X)
        y = -HY + 2 * HY * k / (N_VERT_Y + 1)
        for sx in (-1, 1):
            b.box((sx * (HX - h) - h, y - h, vz0), (sx * (HX - h) + h, y + h, vz1), m, skip=("-z",))
    # corner posts on the chamfers, turned 45 deg, half a tube proud of the rings like the rest
    for sx in (-1, 1):
        for sy in (-1, 1):
            cx = sx * (HX - T - CH / 2 + h * 0.707)
            cy = sy * (HY - T - CH / 2 + h * 0.707)
            xf = Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(math.radians(45), 4, "Z")
            b.box((-h, -h, vz0), (h, h, vz1), m, xform=xf, skip=("-z",))
    for sx in (-1, 1):                                          # top tubes, either side of the cap
        x = sx * TOP_TUBE_X
        b.box((x - h, -HY + T, z1 - h), (x + h, HY - T, z1 + h), m, skip=("+y", "-y"))
    # galvanised ID plate on the valve face, bolted flat to the verticals (its back sunk 2 mm into them)
    pw, ph, pz = PLATE
    b.box((-pw / 2, HY - 0.002, pz), (pw / 2, HY + 0.004, pz + ph), m, skip=("-y",))


def build_bottle(b):
    rings = [(z, bottle_plan(inset, w)) for z, inset, w in PROFILE]
    for (za, A), (zb, B) in zip(rings, rings[1:]):
        mat = "ToteBase" if zb <= TRAY_TOP + 1e-6 else "ToteTank"
        n = len(A)
        for i in range(n):
            j = (i + 1) % n
            b.face([(*A[i], za), (*A[j], za), (*B[j], zb), (*B[i], zb)], mat)
    b.face([(*p, BOTTLE_TOP) for p in rings[-1][1]], "ToteTank")       # flat top; the neck sits on it
    up = Matrix.Identity(4)
    prism(b, Vector((0, 0, 0)), up, NECK_R, 8, BOTTLE_TOP, BOTTLE_TOP + 0.018, "ToteTank", cap=False)
    prism(b, Vector((0, 0, 0)), up, CAP_R, 10, BOTTLE_TOP + 0.018, CAP_TOP, "ToteCap")


def build_valve(b):
    face_y = HY - 1.5 * T - BULGE - CLEAR            # the bottle's +Y face in the tray band
    to_y = Matrix.Rotation(math.radians(-90), 4, "X")           # local +Z -> world +Y
    c = Vector((0, 0, VALVE_Z))
    prism(b, c, to_y, 0.045, 6, face_y - 0.01, HY - 0.012, "ToteCage", phase=math.pi / 6)   # stub
    b.box((-0.05, HY - 0.012, VALVE_Z - 0.05), (0.05, HY + 0.025, VALVE_Z + 0.05), "ToteCage", skip=("-y",))  # body
    prism(b, c, to_y, 0.032, 6, HY + 0.025, HY + 0.045, "ToteCage", phase=math.pi / 6)    # outlet
    b.box((-0.008, HY + 0.000, VALVE_Z + 0.05), (0.008, HY + 0.014, VALVE_Z + 0.075), "ToteCap")   # stem
    b.box((-0.008, HY - 0.004, VALVE_Z + 0.075), (0.13, HY + 0.018, VALVE_Z + 0.088), "ToteCap")   # lever


def build_straps(b):
    top = [(-HX - 0.004, H_TOP - 0.006), (-HX + T / 2, H_TOP + 0.004), (HX - T / 2, H_TOP + 0.004), (HX + 0.004, H_TOP - 0.006)]
    for y in STRAP_Y:
        fr.hull_strap(b, top, y, fr.BED_ANCHORS, w=STRAP_W)


def build():
    b = fr.Builder()
    build_pallet(b); build_cage(b); build_bottle(b); build_valve(b); build_straps(b)
    root = b.finish("IbcTote")
    tank = bpy.data.materials["ToteTank"]
    bs = next(n for n in tank.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Alpha"].default_value = TANK_ALPHA
    tank.use_backface_culling = True                  # single-sided: a closed wrap (rule 7)
    try:
        tank.surface_render_method = "BLENDED"
    except (AttributeError, TypeError):
        tank.blend_method = "BLEND"
    return root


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
