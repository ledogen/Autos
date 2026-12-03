"""
ASSET-95 — coopered oak barrel (a ~225 L wine/whiskey barrique), parametric generator.

Built for: Blender 5.x  |  Target: assets/models/barrel-wood.glb
Style brief: .planning/research/ART-STYLE.md  ·  Mechanics: .planning/research/ASSETS.md
Siblings (same accumulator, same yard pool): barrel-plastic.py, steel-drum.py;
per-piece vertex tint as in pallet.py / crate.py.

Run headless (DEC-115):
    blender -b --python-exit-code 1 --python assets/models/src/barrel-wood.py
It writes barrel-wood.glb + src/barrel-wood.blend into THIS checkout.

WHAT MAKES IT A COOPERED BARREL AND NOT A BROWN DRUM
  * STAVES are separate boards: N flat-faced boards following the bilge curve
    (faceted — one facet across each board), a V seam cut between neighbours,
    and alternate boards set a few mm proud/shy so the facets step.  Each board
    carries its own COLOR_0 tint (ART-STYLE rule 1: per-piece tint).
  * HOOPS are steel bands standing proud of the wood, their inner edge starting
    IN the seam (ART-STYLE rule 2 trap) so no slot shows under them.
  * HEADS sit recessed below the stave ends: the stave end grain and the
    inside of the chime are modelled, and each head is boards with tints.
  * BUNG: a wooden plug on the bilge stave that faces forward (glTF -Z).

AXIS.  Barrel axis = Blender +Z, base at z = 0 (base-seated), centred on X/Y.
Blender +Y -> glTF -Z (the project's forward), so the bung stave faces +Y.

Materials (2): BarrelWood (slot 0 — it is the only tinted one; the Blender
5.2 exporter writes COLOR_0 for the FIRST slot only, later slots get white,
which is exactly right for the untinted steel), BarrelHoop.  Neither is a
recolour hook.
"""

import bpy
import os
import math

# ---------------------------------------------------------------------------
# PARAMETERS
# ---------------------------------------------------------------------------

NAME = "barrel-wood"
TRI_BUDGET = 1400
MODELS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # this checkout's assets/models
OUT_GLB = f"{MODELS_DIR}/barrel-wood.glb"
OUT_BLEND = f"{MODELS_DIR}/src/barrel-wood.blend"

H = 0.95          # height, stave end to stave end
R_BILGE = 0.35    # outer stave radius at mid-height (0.70 m dia)
R_HEAD = 0.28     # outer stave radius at the ends (0.56 m dia)
N = 16            # staves.  A real barrique has ~30; 16 still reads as boards at 20 m
T = 0.026         # stave thickness (shows only at the chime)
RECESS = 0.032    # head sits this far below the stave ends (the chime)
SEAM_D = 0.006    # V seam depth between staves
SEAM_W = 0.005    # V seam half-width at the surface [m]
STEP = 0.0025     # alternate staves set +/- this proud
# Stations up the stave (faceted bulge).  Symmetric, with one AT the bilge so
# the bilge is the widest ring.
STATIONS = [0.0, 0.15, 0.31, H / 2, H - 0.31, H - 0.15, H]

HOOP_TH = 0.007   # proud of the proudest stave
HOOPS = [  # (z0, z1) — head, quarter, bilge hoops, mirrored
    (0.030, 0.085), (0.205, 0.245), (0.345, 0.385),
]
HOOPS = HOOPS + [(H - z1, H - z0) for (z0, z1) in reversed(HOOPS)]

HEAD_CUTS = [-0.13, 0.0, 0.13]    # head boards: chords at these X
BUNG_R, BUNG_OUT, BUNG_SEG = 0.028, 0.012, 6
BUNG_Z = H / 2

# Colours: ART-STYLE rule 5 palette only (linear).  The wood is the palette's
# DOOR (0.45 0.33 0.24, man-made timber) as the LIGHTEST stave; per-board tints
# only darken/grey it (weathered oak).  The steel is the palette's METAL.
WOOD = (0.45, 0.33, 0.24)
STEEL = (0.14, 0.15, 0.16)
MATS = {
    #  name          base colour (linear)   rough
    "BarrelWood": (WOOD, 0.90),
    "BarrelHoop": (STEEL, 0.45),
}
TINTS = [  # linear multipliers <= 1, dealt per board (crate.py's set)
    (1.00, 1.00, 1.00),
    (0.80, 0.84, 0.92),
    (0.76, 0.74, 0.72),
    (0.98, 0.88, 0.72),
    (0.90, 0.92, 0.96),
    (0.85, 0.82, 0.78),
]
TINT_STRIDE = 5
END_GRAIN = (0.70, 0.66, 0.62)    # stave end grain + chime inside: darker
BUNG_TINT = (0.55, 0.50, 0.45)
WHITE = (1.0, 1.0, 1.0)


# ---------------------------------------------------------------------------
# Geometry accumulator
# ---------------------------------------------------------------------------
class Part:
    def __init__(self, name):
        self.name = name
        self.v, self.f, self.m, self.c = [], [], [], []

    def face(self, pts, mat, tint=WHITE):
        o = len(self.v)
        self.v.extend(pts)
        self.f.append(list(range(o, o + len(pts))))
        self.m.append(mat)
        self.c.append(tint)

    def quad(self, a, b, c, d, mat, tint=WHITE):
        self.face([a, b, c, d], mat, tint)


def pol(r, a, z):
    return (r * math.cos(a), r * math.sin(a), z)


def r_true(z):
    u = (z - H / 2) / (H / 2)
    return R_HEAD + (R_BILGE - R_HEAD) * (1 - u * u)


def r_facet(z):
    """The staves' faceted radius: linear between stations."""
    for z0, z1 in zip(STATIONS, STATIONS[1:]):
        if z0 <= z <= z1:
            t = (z - z0) / (z1 - z0)
            return r_true(z0) * (1 - t) + r_true(z1) * t
    raise ValueError(z)


DA = 2 * math.pi / N
A0 = math.pi / 2 - DA / 2          # stave 0 is centred on +Y (forward)


def stave_angles(k):
    return A0 + k * DA, A0 + (k + 1) * DA


def step(k):
    return STEP if k % 2 == 0 else -STEP


def tint(k):
    return TINTS[(k * TINT_STRIDE) % len(TINTS)]


def stave_section(k, z):
    """Cross-section at height z: seam bottom L, face L, face R, seam bottom R."""
    a0, a1 = stave_angles(k)
    r = r_facet(z)
    R = r + step(k)
    g = SEAM_W / R
    # The seam bottom is SHARED by both neighbours (no step): stepped seam bottoms
    # left a radial slit you could see the sky through (v1 sheet).
    return [pol(r - SEAM_D, a0, z), pol(R, a0 + g, z), pol(R, a1 - g, z), pol(r - SEAM_D, a1, z)]


def build_staves(p):
    for k in range(N):
        tk = tint(k)
        for z0, z1 in zip(STATIONS, STATIONS[1:]):
            lo, hi = stave_section(k, z0), stave_section(k, z1)
            for j in range(3):   # seam bevel L, face, seam bevel R — wound outward
                p.quad(lo[j], lo[j + 1], hi[j + 1], hi[j], "BarrelWood", tk)


def build_end(p, top):
    """Stave end grain, the inside of the chime, and the recessed head boards."""
    z = H if top else 0.0
    zh = H - RECESS if top else RECESS
    r_in = r_facet(z) - T
    for k in range(N):
        a0, a1 = stave_angles(k)
        s = stave_section(k, z)
        ring = s + [pol(r_in, a1, z), pol(r_in, a0, z)]   # CCW seen from outside... checked below
        # Outward is +Z on top: ring order L->R runs CCW about +Z, inner points back R->L.
        p.face(ring if top else ring[::-1], "BarrelWood", END_GRAIN)
        # Chime inside wall, facing the axis.
        w = [pol(r_in, a0, z), pol(r_in, a1, z), pol(r_in, a1, zh), pol(r_in, a0, zh)]
        p.face(w if top else w[::-1], "BarrelWood", END_GRAIN)
    # Head: the N-gon at r_in, cut into boards by chords at HEAD_CUTS.
    poly = [(r_in * math.cos(A0 + k * DA), r_in * math.sin(A0 + k * DA)) for k in range(N)]
    edges = [-1e9] + HEAD_CUTS + [1e9]
    for b, (x0, x1) in enumerate(zip(edges, edges[1:])):
        piece = clip(clip(poly, x0, +1), x1, -1)
        pts = [(x, y, zh) for x, y in piece]
        p.face(pts if top else pts[::-1], "BarrelWood", TINTS[(b * 2 + (0 if top else 3)) % len(TINTS)])


def clip(poly, x0, sign):
    """Keep the part of a CCW polygon with sign*(x - x0) >= 0 (Sutherland-Hodgman)."""
    out = []
    for i in range(len(poly)):
        P, Q = poly[i], poly[(i + 1) % len(poly)]
        dp, dq = sign * (P[0] - x0), sign * (Q[0] - x0)
        if dp >= 0:
            out.append(P)
        if (dp >= 0) != (dq >= 0):
            t = dp / (dp - dq)
            out.append((P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])))
    return out


def build_hoops(p):
    c = math.cos(DA / 2)
    for z0, z1 in HOOPS:
        def ring(z, outer):
            r = r_facet(z)
            if outer:   # chord parallel to the stave faces, HOOP_TH clear of the proudest one
                rho = ((r + STEP) * math.cos(DA / 2 - SEAM_W / r) + HOOP_TH) / c
            else:       # starts IN the seam, below the shyest stave's seam bottom
                rho = r - SEAM_D - 0.002
            return [pol(rho, A0 + k * DA, z) for k in range(N)]
        bi, bo, to, ti = ring(z0, False), ring(z0, True), ring(z1, True), ring(z1, False)
        for k in range(N):
            k2 = (k + 1) % N
            p.quad(bi[k], bi[k2], bo[k2], bo[k], "BarrelHoop")   # underside step
            p.quad(bo[k], bo[k2], to[k2], to[k], "BarrelHoop")   # band
            p.quad(to[k], to[k2], ti[k2], ti[k], "BarrelHoop")   # top step


def build_bung(p):
    """A wooden plug on stave 0's bilge, axis +Y, its root buried in the stave."""
    R = r_facet(BUNG_Z) + step(0)
    face_y = R * math.cos(DA / 2 - SEAM_W / R)
    y0, y1 = face_y - 0.006, face_y + BUNG_OUT
    ang = [2 * math.pi * i / BUNG_SEG for i in range(BUNG_SEG)]
    ring = lambda y: [(BUNG_R * math.cos(a), y, BUNG_Z + BUNG_R * math.sin(a)) for a in ang]
    lo, hi = ring(y0), ring(y1)
    for i in range(BUNG_SEG):
        j = (i + 1) % BUNG_SEG
        p.quad(lo[i], hi[i], hi[j], lo[j], "BarrelWood", BUNG_TINT)
    p.face(hi[::-1], "BarrelWood", BUNG_TINT)   # +Y outward (the a-order winds -Y)


# ---------------------------------------------------------------------------
# Bake / verify / export
# ---------------------------------------------------------------------------
def make_material(name):
    col, rough = MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    if name == "BarrelWood":   # Base Color = WOOD x vertex tint: the multiply glTF does
        attr = nt.nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Col"
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs[6].default_value = (*col, 1.0)
        nt.links.new(attr.outputs["Color"], mix.inputs[7])
        nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    else:
        b.inputs["Base Color"].default_value = (*col, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = 0.0
    m.diffuse_color = (*col, 1.0)
    m.use_backface_culling = True
    return m


def bake(part):
    me = bpy.data.meshes.new(part.name)
    me.from_pydata(part.v, [], part.f)
    me.update()
    used = []
    for m in part.m:
        if m not in used:
            used.append(m)
    assert used[0] == "BarrelWood", "the tinted material must be slot 0 (exporter COLOR_0 trap)"
    for n in used:
        me.materials.append(make_material(n))
    idx = {n: i for i, n in enumerate(used)}
    # Every face is wound outward by construction (check_normals proves it):
    # no recalc_face_normals pass — on open board shells it guesses.
    col = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    for poly in me.polygons:
        poly.material_index = idx[part.m[poly.index]]
        poly.use_smooth = False
        r, g, b = part.c[poly.index]
        for li in poly.loop_indices:
            col.data[li].color = (r, g, b, 1.0)
    me.color_attributes.active_color = col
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


def build():
    bpy.ops.wm.read_homefile(use_empty=True)
    for d in (bpy.data.objects, bpy.data.meshes, bpy.data.materials):
        for x in list(d):
            d.remove(x)
    p = Part("BarrelWood")
    build_staves(p)            # first: BarrelWood is slot 0
    build_end(p, True)
    build_end(p, False)
    build_bung(p)
    build_hoops(p)
    ob = bake(p)

    t = evaluated_tris(ob)
    ext = [(min(c[i] for c in p.v), max(c[i] for c in p.v)) for i in range(3)]
    print("=" * 60)
    print(f"  BarrelWood   {t:5d} tris   (budget {TRI_BUDGET})")
    print(f"  materials    {len(bpy.data.materials)}   images {len(bpy.data.images)}")
    print(f"  X x Y x Z = {ext[0][1]-ext[0][0]:.3f} x {ext[1][1]-ext[1][0]:.3f} x {ext[2][1]-ext[2][0]:.3f} m"
          f"  (ticket ~0.70 bilge x 0.95)")
    print(f"  base z = {ext[2][0]:.4f} (must be 0)   centre x {sum(ext[0])/2:+.4f} y {sum(ext[1])/2:+.4f}")
    print(f"  wood bilge dia {2*(R_BILGE+STEP):.3f}  head dia {2*R_HEAD:.3f}")
    print("=" * 60)
    return ob


def check_normals(ob, samples=400):
    """Rays from outside toward the barrel axis: the first face hit must face the ray."""
    import mathutils
    bad = tested = 0
    for i in range(samples):
        t = (i + 0.5) / samples
        phi = math.acos(1 - 2 * t)
        theta = math.pi * (1 + 5 ** 0.5) * i
        d = mathutils.Vector((math.sin(phi) * math.cos(theta), math.sin(phi) * math.sin(theta), math.cos(phi)))
        c = mathutils.Vector((0.0, 0.0, H / 2 + (i % 7 - 3) * 0.12))
        hit, loc, nrm, idx = ob.ray_cast(c + d * 5.0, -d)
        if not hit:
            continue
        tested += 1
        if nrm.dot(-d) >= 0.0:
            bad += 1
    print(f"  normals: {tested} rays hit, {bad} pointing away  ({'OK' if bad == 0 else 'INVERTED FACES'})")
    return bad


def export():
    ob = build()
    ov = dict(scene=bpy.context.scene, view_layer=bpy.context.view_layer)   # headless: no window (DEC-115)
    with bpy.context.temp_override(**ov):
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bad = check_normals(ob)
    with bpy.context.temp_override(**ov):
        bpy.ops.export_scene.gltf(
            filepath=OUT_GLB,
            export_format="GLB",
            export_draco_mesh_compression_enable=False,
            export_yup=True,
            export_apply=True,
            export_materials="EXPORT",
            export_vertex_color="ACTIVE",   # MATERIAL mode drops it
            export_texcoords=False,
            export_normals=True,
            export_cameras=False,
            export_lights=False,
            use_selection=False,
        )
    print(f"  wrote {OUT_GLB}")
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print(f"  wrote {OUT_BLEND}")
    if bad:
        raise SystemExit(1)


if __name__ == "__main__":
    export()
