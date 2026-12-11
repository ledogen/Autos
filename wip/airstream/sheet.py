"""Tile PNGs into a contact sheet (no PIL here, so Blender's image API + numpy).

    blender -b --python sheet.py -- <out.png> <cols> <cell px> <img> [<img> ...]
"""
import bpy, sys
import numpy as np

a = sys.argv[sys.argv.index("--") + 1:]
out, cols, cell, paths = a[0], int(a[1]), int(a[2]), a[3:]
rows = (len(paths) + cols - 1) // cols
sheet = np.ones((rows * cell, cols * cell, 4), np.float32)
for k, p in enumerate(paths):
    im = bpy.data.images.load(p)
    im.scale(cell, cell)
    px = np.array(im.pixels[:], np.float32).reshape(cell, cell, 4)
    r, c = k // cols, k % cols
    y0 = (rows - 1 - r) * cell                      # blender pixel rows run bottom-up
    sheet[y0:y0 + cell, c * cell:(c + 1) * cell] = px
img = bpy.data.images.new("sheet", cols * cell, rows * cell, alpha=True)
img.pixels[:] = sheet.ravel()
img.filepath_raw = out
img.file_format = "PNG"
img.save()
print("wrote", out)
