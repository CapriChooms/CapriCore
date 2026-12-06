# SPDX-License-Identifier: GPL-3.0-only
"""Render the installer progress sprite from the local Johnny character-studio scene.

Use Blender in background mode with the local scene open and pass an output PNG after --.
"""
from math import pi
from pathlib import Path
import runpy
import sys

import bpy
from mathutils import Matrix

scene = bpy.context.scene
rig = bpy.data.objects['silverhand_rig']
rest = runpy.run_path(str(Path(__file__).with_name('johnny-window-rest-pose.py')))
head, feet, longitudinal, camera_side, _ = rest['installer_rest_pose'](rig)
up = rest['UP']

camera = scene.camera
collection = bpy.data.collections['silverhand_riot__no_glasses']
depsgraph = bpy.context.evaluated_depsgraph_get()
points = []
for source in collection.all_objects:
    if source.type != 'MESH' or source.hide_render:
        continue
    obj = source.evaluated_get(depsgraph)
    points.extend(obj.matrix_world @ v.co for v in obj.data.vertices)

center = (head + feet) / 2
camera.data.type = 'ORTHO'
direction = (-camera_side * .95 + up * .32).normalized()
camera.location = center + direction * 4
basis = (-direction).to_track_quat('-Z', 'Y').to_matrix()
if longitudinal.dot(basis.col[0]) > 0:
    basis @= Matrix.Rotation(pi, 3, 'Z')
# Feet left, head right, retaining the same view as the current progress sprite.
camera.rotation_euler = basis.to_euler()
px = [(p - center).dot(basis.col[0]) for p in points]
py = [(p - center).dot(basis.col[1]) for p in points]
camera.location += basis.col[0] * ((min(px) + max(px)) / 2) + basis.col[1] * ((min(py) + max(py)) / 2)
camera.data.ortho_scale = max(max(px) - min(px), (max(py) - min(py)) * 2.7) * 1.12
scene.render.resolution_x = 920
scene.render.resolution_y = 342
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.use_border = False
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.filepath = str(Path(sys.argv[sys.argv.index('--') + 1]).resolve())
bpy.ops.render.render(write_still=True)
