"""Headless 4-angle renders of a .glb (ASSET-10 quality loop).

    blender -b --python render.py -- <out_prefix> <model.glb> [<other.glb> <dx,dy>]

Writes <out_prefix>-front34.png, -rear34.png, -side.png, -top.png at 1200 px.  With a second
model it is placed beside the first at its true scale (for a scale comparison) and only
-front34 is written as <out_prefix>-scale.png.  Blender's glTF import maps the model's -Z
forward back to blender +Y, so "front" here is +Y and the curb side +X.
"""
import bpy, math, sys
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
prefix, glb = args[0], args[1]
other = args[2:4]

for d in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
    for x in list(d):
        d.remove(x)
sc = bpy.context.scene


def load(path, off="0,0"):
    dx, dy = (float(v) for v in off.split(","))
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.parent is None:
            o.location.x += dx
            o.location.y += dy
    return new


objs = load(glb)
if other:
    objs += load(other[0], other[1])
bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in objs if o.type == "MESH" for c in o.bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)])
hi = Vector([max(p[i] for p in pts) for i in range(3)])
ctr, rad = (lo + hi) / 2, (hi - lo).length / 2

# ground, sky, sun (sun from front-left-high, like a mid-morning game sun)
bpy.ops.mesh.primitive_plane_add(size=60, location=(ctr.x, ctr.y, 0))
g = bpy.context.object
gm = bpy.data.materials.new("Ground"); gm.use_nodes = True
bs = next(n for n in gm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
bs.inputs["Base Color"].default_value = (0.16, 0.18, 0.12, 1); bs.inputs["Roughness"].default_value = 1
g.data.materials.append(gm)
w = bpy.data.worlds.new("Sky") if not sc.world else sc.world
sc.world = w; w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value = (0.45, 0.62, 0.85, 1); bg.inputs["Strength"].default_value = 0.9
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
sun.data.energy = 3.5
sun.data.angle = math.radians(2)
sun.rotation_euler = (math.radians(50), 0, math.radians(-140))
sc.collection.objects.link(sun)

sc.render.engine = "BLENDER_EEVEE"
sc.render.resolution_x = sc.render.resolution_y = 1200
sc.render.resolution_percentage = 100
sc.render.film_transparent = False
try:
    sc.view_settings.view_transform = "AgX"
except TypeError:
    pass
try:
    sc.eevee.use_shadows = True
except AttributeError:
    pass

cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
sc.collection.objects.link(cam)
sc.camera = cam


def shoot(name, direction, ortho=False):
    d = Vector(direction).normalized()
    cam.data.type = "ORTHO" if ortho else "PERSP"
    if ortho:
        cam.data.ortho_scale = (hi - lo).length * 1.05
        dist = rad * 4
    else:
        cam.data.lens = 50
        dist = rad / math.sin(math.radians(39.6) / 2) * 1.02
    cam.location = ctr + d * dist
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = f"{prefix}-{name}.png"
    bpy.ops.render.render(write_still=True)
    print("wrote", sc.render.filepath)


if other:
    shoot("scale", (1.0, 1.1, 0.45))
else:
    shoot("front34", (1.0, 1.1, 0.40))
    shoot("rear34", (-1.0, -1.1, 0.40))
    shoot("side", (1.0, 0.0, 0.12))
    shoot("top", (0.0, -0.0001, 1.0), ortho=True)
    shoot("front", (0.0, 1.0, 0.10))
