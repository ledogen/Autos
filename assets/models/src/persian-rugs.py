"""
ASSET-58 persian-rugs (cargo): three Persian rugs, rolled and tied, stacked two-and-one.

Built for: Blender 5.2  |  Target: assets/models/persian-rugs.glb  ·  source: assets/models/src/persian-rugs.blend
Style brief: .planning/research/ART-STYLE.md  ·  Mechanics: .planning/research/ASSETS.md
Run headless:  blender -b --python-exit-code 1 --python assets/models/src/persian-rugs.py

Last build (2026-12-10): 2244 tris (RugWool 2028, RugFringe 216), 0 textures, 0.663 x 0.547 x 2.902 m (glTF x,y,z).
Budget: the ticket's <=200 tris predates DEC-114 (~1000 floor for anything in the bed); this
follows DEC-114.  Evaluated count is printed per run and recorded in the ticket.

THE TRICK.  Each roll is an Archimedean SPIRAL in section, not a cylinder:
  S(phi) = r_core + pitch * phi / 2pi, at angle theta0 + phi, phi in [0, 2pi*TURNS].
  - The skin is the last turn swept along the roll, so the outer flap ENDS in a real step
    (the lip, one pitch high) — the cue that says "rolled", not "pipe".
  - The end cap is the strips between successive turns, so the end face is a true spiral of
    rug layers, each layer split into its colour band and a thin dark gap line.
  - The rugs are rolled from a LONG edge, so the warp FRINGE sits at both roll ends (a zigzag
    collar), the END borders show as colour bands round the skin near each end, and the SIDE
    border runs the length of the roll beside the lip.
  Rugs are rolled pile-in, so the skin is the rug's back: same pattern, flat colour per band.

Materials: RugWool (every rug colour + the jute twine, authored at the lightest colour, ivory;
per-band colour is COLOR_0 vertex tint, one draw call) and RugFringe (doubleSided: the collar is an
open sheet seen from both sides).  Nothing is recolourable.  Axis: rolls run along Blender +Y
(= glTF -Z, the project forward); base-seated, centred on the footprint.
"""
import bpy, bmesh, math, random
import os
from mathutils import Vector

OUT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # this checkout's assets/models
OUT_BLEND = f"{OUT_DIR}/src/persian-rugs.blend"
NAME = "persian-rugs"
BUDGET = 2300

N = 12              # facets round a roll
TURNS = 4           # spiral turns drawn (a real 3.6 m rug makes ~4-5 round a loose core)
CORE = 0.22         # hollow core radius as a fraction of the roll radius
GAP = 0.80          # fraction of each layer drawn in its colour; the rest is the dark gap line
SQUASH = 0.93       # rolls sag under their own weight: section height / width
BANDS = (0.04, 0.20, 0.04)      # end border from the roll end inward: outer guard, main border, inner guard
FRINGE = (0.030, 0.065, 0.012, 0.030)   # fringe collar: straight run, zigzag tip (m past the roll end), droop of each
FIELD_DIV = 6       # field sections along the roll; the allover motif is a stagger of quads on them
TIE_AT = 0.50       # twine ties this far in from each roll end
TIE_W, TIE_OUT = 0.022, 0.005

# Linear colours (ART-STYLE rule 5: judge them rendered).  Persian palette: madder red, indigo,
# ivory, saffron, a madder rust, a teal-blue.
C = {
    "red":    (0.40, 0.035, 0.025),
    "navy":   (0.016, 0.026, 0.095),
    "ivory":  (0.68, 0.53, 0.30),       # ANTIQUE ivory: a clean white guard read red-white-navy, a flag
    "camel":  (0.46, 0.31, 0.14),       # Hamadan camel ground: a cream field rendered as paper
    "madder": (0.20, 0.018, 0.020),     # the motifs: LOW contrast on their field, so the allover
    "wine":   (0.13, 0.020, 0.035),     # pattern reads as pattern, never as stripes or dashes
    "tan":    (0.28, 0.16, 0.065),
    "gold":   (0.60, 0.34, 0.055),
    "rust":   (0.48, 0.11, 0.035),
    "teal":   (0.030, 0.12, 0.24),
    "gap":    (0.035, 0.022, 0.018),
    "core":   (0.020, 0.013, 0.010),
    "twine":  (0.44, 0.31, 0.15),
}
AUTHOR = C["ivory"]                        # RugWool's own colour = the lightest piece; tints are <= 1

# One rug per roll: field, main border, guard; seam = angle of the outer flap's lip (deg, from +X
# round toward +Z in the section), set so each lip faces out where the chase camera sees it.
ROLLS = [
    dict(L=2.70, r=0.170, y=0.00,  field="red",   border="navy", guard="ivory", motif="madder", seam=205, tel=(0.0, 0.05)),   # bottom left: Heriz
    dict(L=2.62, r=0.165, y=0.05,  field="navy",  border="red",  guard="gold",  motif="wine",  seam=-25, tel=(0.04, 0.0)),   # bottom right: Kashan
    dict(L=2.76, r=0.150, y=-0.03, field="camel", border="navy", guard="red",   motif="tan",   seam=120, tel=(0.0, 0.0)),   # top: Hamadan
]

MATS = {"RugWool": (AUTHOR, 0.95), "RugFringe": ((0.70, 0.62, 0.46), 1.0)}


def tint(name):
    return tuple(min(1.0, c / a) for c, a in zip(C[name], AUTHOR))


def get_material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    col, rough = MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    attr = nt.nodes.new("ShaderNodeVertexColor"); attr.layer_name = "Col"
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0; mix.inputs[6].default_value = (*col, 1)
    nt.links.new(attr.outputs["Color"], mix.inputs[7]); nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = 0.0
    m.diffuse_color = (*col, 1); m.roughness = rough; m.use_backface_culling = name != "RugFringe"
    return m


class Builder:
    def __init__(self):
        self.bm = bmesh.new(); self.slots = list(MATS)
        self.col = self.bm.loops.layers.float_color.new("Col")

    def face(self, pts, mat="RugWool", colour="ivory", out=None):
        """out: a direction the face must look toward (winding by construction: rolls touch, so a
        ray-escape test cannot orient the faces between them)."""
        pts = [Vector(p) for p in pts]
        if out is not None and (pts[1] - pts[0]).cross(pts[-1] - pts[0]).dot(Vector(out)) < 0:
            pts.reverse()
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        f.material_index = self.slots.index(mat); f.smooth = False
        t = tint(colour) if mat == "RugWool" else (1, 1, 1)
        for l in f.loops:
            l[self.col] = (*t, 1.0)
        return f

    def finish(self, name):
        bm = self.bm
        for v in bm.verts:                       # the sag: squash the whole stack about the ground,
            v.co.z *= SQUASH                     # which keeps every roll-on-roll contact tangent
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        lo = Vector([min(v.co[i] for v in bm.verts) for i in range(3)])
        hi = Vector([max(v.co[i] for v in bm.verts) for i in range(3)])
        shift = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))   # base-seated, footprint-centred
        for v in bm.verts:
            v.co -= shift
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        for s in self.slots:
            me.materials.append(get_material(s))
        me.color_attributes.active_color = me.color_attributes["Col"]
        for p in me.polygons:
            p.use_smooth = False
        ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
        return split_by_material(ob), shift


def roll(b, cx, cz, R):
    """One rolled rug, axis along +Y through (cx, cz), centred on R['y']."""
    r_out, L = R["r"], R["L"]
    r_core = CORE * r_out
    pitch = (r_out - r_core) / TURNS
    th0 = math.radians(R["seam"])
    y0, y1 = R["y"] - L / 2, R["y"] + L / 2

    def S(phi, extra=0.0, y=0.0, scale=1.0):
        rr = (r_core + pitch * phi / (2 * math.pi) + extra) * scale
        a = th0 + phi
        return (cx + rr * math.cos(a), y, cz + rr * math.sin(a))

    def rad(phi):                                # outward radial direction at spiral angle phi
        return (math.cos(th0 + phi), 0.0, math.sin(th0 + phi))

    tan0 = (-math.sin(th0), 0.0, math.cos(th0))  # the lip looks along +phi, over the lower skin
    step = 2 * math.pi / N
    outer = [2 * math.pi * (TURNS - 1) + i * step for i in range(N + 1)]   # the last turn: skin profile
    ends = ((y0, -1, R["tel"][0]), (y1, 1, R["tel"][1]))

    def Ye(end, phi):
        """The end face, TELESCOPED: rolled rugs creep, each inner layer standing proud of the one
        round it, so the end is a shallow spiral cone (tel = how far the core stands out)."""
        y, d, tel = end
        return y + d * tel * (1 - phi / (2 * math.pi * TURNS))

    # --- skin: stations at the end-border bands; the side border runs beside the lip -------------
    g0, b0, g1 = BANDS
    f0, f1 = y0 + g0 + b0 + g1, y1 - g0 - b0 - g1
    ys = ([y0, y0 + g0, y0 + g0 + b0] + [f0 + (f1 - f0) * k / FIELD_DIV for k in range(FIELD_DIV + 1)]
          + [y1 - g0 - b0, y1 - g0, y1])
    sec = [R["guard"], R["border"], R["guard"]] + [None] * FIELD_DIV + [R["guard"], R["border"], R["guard"]]

    def Ys(j, phi):                              # station j's y at spiral angle phi (ends telescope)
        return Ye(ends[0], phi) if j == 0 else Ye(ends[1], phi) if j == len(ys) - 1 else ys[j]

    for j in range(len(ys) - 1):
        for i in range(N):
            colour = sec[j]
            if colour is None:                   # the field: side border at the flap edge, a stagger of motifs
                k = j - 3
                colour = (R["border"] if i == N - 1 else R["guard"] if i == N - 2
                          else R["motif"] if (i + 2 * k) % 4 == 0 else R["field"])
            p, q = outer[i], outer[i + 1]
            b.face([S(p, y=Ys(j, p)), S(q, y=Ys(j, q)), S(q, y=Ys(j + 1, q)), S(p, y=Ys(j + 1, p))],
                   colour=colour, out=rad((p + q) / 2))
        # the lip: the flap's edge, one pitch high, the rug's dark selvage
        o0, oN = outer[0], outer[-1]
        b.face([S(o0, y=Ys(j, o0)), S(oN, y=Ys(j, oN)), S(oN, y=Ys(j + 1, oN)), S(o0, y=Ys(j + 1, o0))],
               colour="gap", out=tan0)

    # --- end caps: the spiral of layers, each a colour band + a dark gap line; dark hollow core ----
    for end in ends:
        d = end[1]
        for i in range(N):
            p, q = i * step, (i + 1) * step
            b.face([(cx, Ye(end, 0), cz), S(p, y=Ye(end, p)), S(q, y=Ye(end, q))], colour="core", out=(0, d, 0))
        for n in range(TURNS - 1):
            colour = R["field"]                   # one rug, so one colour; the dark gap draws the spiral
            for i in range(N):
                p, q = 2 * math.pi * n + i * step, 2 * math.pi * n + (i + 1) * step
                mid = GAP * pitch
                pm, qm = p + GAP * 2 * math.pi, q + GAP * 2 * math.pi   # the gap line's y follows its radius
                P2, Q2 = p + 2 * math.pi, q + 2 * math.pi
                b.face([S(p, y=Ye(end, p)), S(q, y=Ye(end, q)), S(q, mid, y=Ye(end, qm)), S(p, mid, y=Ye(end, pm))],
                       colour=colour, out=(0, d, 0))
                b.face([S(p, mid, y=Ye(end, pm)), S(q, mid, y=Ye(end, qm)), S(Q2, y=Ye(end, Q2)), S(P2, y=Ye(end, P2))],
                       colour="gap", out=(0, d, 0))

    # --- fringe: a zigzag collar of warp ends off each roll end, drooping under its own weight -----
    run, tip, sag1, sag2 = FRINGE
    for end in ends:
        d = end[1]
        for i in range(N):
            p, q = outer[i], outer[i + 1]
            a, bb = S(p, y=Ye(end, p)), S(q, y=Ye(end, q))
            a2, b2 = S(p, y=Ye(end, p) + d * run, scale=1.03), S(q, y=Ye(end, q) + d * run, scale=1.03)
            t = S((p + q) / 2, y=Ye(end, (p + q) / 2) + d * tip * (1.0, 0.7, 0.85)[i % 3], scale=1.05)
            a2, b2, t = ((v[0], v[1], max(0.004, v[2] - s)) for v, s in ((a2, sag1), (b2, sag1), (t, sag2)))  # lies on the floor
            b.face([a, bb, b2, a2], "RugFringe", out=rad((p + q) / 2)); b.face([a2, b2, t], "RugFringe", out=rad((p + q) / 2))

    # --- twine: two ties per roll, a flat band standing just proud, bridging the lip --------------
    for yc in (y0 + TIE_AT, y1 - TIE_AT):
        ya, yb = yc - TIE_W / 2, yc + TIE_W / 2
        ring = outer + [outer[0]]
        for i in range(N + 1):
            p, q = ring[i], ring[i + 1]
            b.face([S(p, TIE_OUT, y=ya), S(q, TIE_OUT, y=ya), S(q, TIE_OUT, y=yb), S(p, TIE_OUT, y=yb)], colour="twine",
                   out=rad((p + q) / 2) if i < N else tan0)
    return (cx, cz, r_out, y0, y1)


def layout():
    """Two rolls side by side on the floor, the third nested in their groove (tangent circles,
    solved before the squash; an affine squash keeps them tangent)."""
    r1, r2, r3 = (R["r"] for R in ROLLS)
    c1, c2 = Vector((-r1, r1)), Vector((r2, r2))
    a, b_ = r1 + r3, r2 + r3                     # the top roll's centre is this far from c1, c2
    u = c2 - c1; d = u.length; u /= d
    x = (a * a - b_ * b_ + d * d) / (2 * d)      # two-circle intersection, the upper root
    c3 = c1 + u * x + Vector((-u.y, u.x)) * math.sqrt(a * a - x * x)
    return [tuple(c1), tuple(c2), tuple(c3)]


def build(b):
    boxes = []
    for (cx, cz), R in zip(layout(), ROLLS):
        boxes.append(roll(b, cx, cz, R))
    return boxes


def split_by_material(ob):
    """Blender 5.2's glTF exporter writes COLOR_0 only for a mesh's FIRST material slot (ART-STYLE
    rule 1 trap), so the mesh is split into one object per material under an empty root."""
    me = ob.data; name = ob.name
    root = bpy.data.objects.new(name + "_root", None)
    bpy.context.collection.objects.link(root)
    for mi, mat in enumerate(me.materials):
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index != mi], context='FACES')
        if not bm.faces:
            bm.free(); continue
        part = bpy.data.meshes.new(f"{ob.name}_{mat.name}"); bm.to_mesh(part); bm.free()
        part.materials.append(mat)
        for p in part.polygons:
            p.material_index = 0; p.use_smooth = False
        if "Col" in part.color_attributes:
            part.color_attributes.active_color = part.color_attributes["Col"]
        po = bpy.data.objects.new(part.name, part); bpy.context.collection.objects.link(po); po.parent = root
    bpy.data.objects.remove(ob, do_unlink=True)
    root.name = name
    return root


def evaluated_tris(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    objs = [c for c in ob.children if c.type == 'MESH']
    return {o.name: sum(len(p.vertices) - 2 for p in o.evaluated_get(dg).to_mesh().polygons) for o in objs}


def check_normals(samples=400):
    """Rays from outside: the first face hit must point back at the ray (fringe excluded: it is
    a double-sided open sheet)."""
    rnd = random.Random(1); hit = bad = 0
    dg = bpy.context.evaluated_depsgraph_get()
    for _ in range(samples):
        d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(0.05, 1))).normalized()
        t = Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-1.2, 1.2), rnd.uniform(0.1, 0.5)))
        ok, loc, nrm, idx, o, m = bpy.context.scene.ray_cast(dg, t + d * 8.0, -d)
        if ok and "Fringe" not in o.name:
            hit += 1; bad += nrm.dot(d) < 0
    return hit, bad


def fresh_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for d in (bpy.data.meshes, bpy.data.materials):
        for m in list(d):
            if m.users == 0:
                d.remove(m)


def export():
    fresh_scene()
    b = Builder(); boxes = build(b)
    ob, shift = b.finish("PersianRugs")
    tris = evaluated_tris(ob); hit, bad = check_normals()
    print(f"{NAME}: {sum(tris.values())}/{BUDGET} tris {tris}, {bad} inverted of {hit} rays")
    for k, (cx, cz, r, y0, y1) in enumerate(boxes):   # collision: one box per roll, in glTF metres
        print(f"  roll {k}: box centre x {cx - shift.x:+.3f} y {(cz * SQUASH) - shift.z:.3f} "
              f"z {-((y0 + y1) / 2 - shift.y):+.3f}  size {2 * r:.3f} x {2 * r * SQUASH:.3f} x {y1 - y0:.3f}")
    bpy.ops.export_scene.gltf(
        filepath=f"{OUT_DIR}/{NAME}.glb", export_format="GLB",
        export_draco_mesh_compression_enable=False, export_yup=True, export_apply=True,
        export_materials="EXPORT", export_vertex_color="ACTIVE", export_texcoords=False,
        export_normals=True, export_cameras=False, export_lights=False, use_selection=False)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)


if __name__ == "__main__":
    export()
