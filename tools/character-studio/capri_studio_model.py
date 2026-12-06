# SPDX-License-Identifier: GPL-3.0-only
from pathlib import Path
import hashlib
import math
import os

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
JOHNNY = Path("assets/johnny/game-model-v1/Johnny-Silverhand-CapriCore.blend")
BODY_TRACK = "CapriCore · Тело"
FACE_KEY = "capri_studio_face"
SOURCE_KEY = "capri_studio_source"
_IDLE_FACES = {
    "aggression": "Агрессия", "anger": "Злость", "disappointed": "Разочарование",
    "disgust": "Отвращение", "disinterested": "Безразличие", "exertion": "Напряжение",
    "fear": "Страх", "happy": "Улыбка", "interested": "Интерес", "joy": "Радость",
    "nervous": "Нервозность", "neutral": "Нейтральное лицо", "pain": "Боль",
    "sadness": "Грусть", "surprise": "Удивление", "tiredness": "Усталость",
    "unconscious": "Без сознания",
}


def clip_label(action):
    name = action.name.removeprefix("Face · ")
    if action.get("game_animation_set") and name in {"idle_stand_01", "idle_stand_02"}:
        return "Нейтральная стойка" if name == "idle_stand_01" else "Скрещённые руки"
    parts = name.split("__")
    if len(parts) == 3 and parts[0] == "idle" and parts[2] == "male":
        return _IDLE_FACES.get(parts[1], name)
    return name


def default_model():
    if os.environ.get("CAPRI_3D_MODEL"):
        return Path(os.environ["CAPRI_3D_MODEL"]).expanduser().resolve()
    return next((p for p in (ROOT / JOHNNY, ROOT.parent / JOHNNY) if p.is_file()), None)


def project_path(source):
    home = Path(os.environ.get("CAPRI_STUDIO_HOME", ROOT / "data/character-studio")).resolve()
    if source.suffix.lower() == ".blend" and source.is_relative_to(home):
        return source
    digest = hashlib.sha256(os.path.normcase(str(source)).encode()).hexdigest()[:12]
    return home / f"{source.stem}-{digest}" / (source.stem + ".blend")


def open_model(source):
    if not source.is_file() or source.suffix.lower() not in {".blend", ".glb", ".gltf"}:
        raise ValueError(f"Файл модели недоступен: {source}")
    working = project_path(source)
    if working.is_file():
        bpy.ops.wm.open_mainfile(filepath=str(working), load_ui=False, use_scripts=False)
        return working, False
    if source.suffix.lower() == ".blend":
        bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if "FINISHED" not in bpy.ops.import_scene.gltf(filepath=str(source)):
            raise ValueError("Blender не смог импортировать модель")
        bpy.ops.file.pack_all()
    if not any(o.type == "MESH" for o in bpy.context.scene.objects):
        raise ValueError("В сцене нет полигональной модели")
    bpy.context.scene[SOURCE_KEY] = str(source)
    working.parent.mkdir(parents=True, exist_ok=True)
    # Save As rebases relative texture paths, including external glTF resources.
    if "FINISHED" not in bpy.ops.wm.save_as_mainfile(filepath=str(working), compress=True):
        raise OSError(f"Не удалось сохранить рабочую сцену: {working}")
    return working, True


def active_rig(scene):
    rig = scene.capri_studio_rig
    if rig and rig.type == "ARMATURE" and scene.objects.get(rig.name) == rig:
        return rig
    rigs = [o for o in scene.objects if o.type == "ARMATURE"]
    return max(rigs, key=lambda o: len(o.data.bones), default=None)


def facial(action):
    return action and (action.name.startswith("Face · ") or "facial" in str(action.get("game_animation_set", "")).lower())


def face_action(rig):
    data = rig.animation_data
    action = data.action if data else None
    return action if action and (facial(action) or action.name == rig.get(FACE_KEY)) else None


def body_track(scene, rig):
    data = rig.animation_data
    if not data:
        return None
    track = data.nla_tracks.get(BODY_TRACK)
    if track:
        return track
    neutral = scene.get("neutral_body")
    return next((t for t in data.nla_tracks if len(t.strips) == 1 and t.strips[0].action
                 and t.name == f"Body · {neutral}" and t.strips[0].action.name == neutral), None)


def body_action(scene, rig):
    data = rig.animation_data
    if data and data.action and not face_action(rig):
        return data.action
    track = body_track(scene, rig)
    return track.strips[0].action if track and len(track.strips) else None


def slot_for(action, rig):
    slots = [s for s in action.slots if s.target_id_type == "OBJECT"]
    for slot in slots:
        if slot.name_display == rig.name:
            return slot
    for slot in slots:
        for layer in action.layers:
            for strip in layer.strips:
                bag = strip.channelbag(slot)
                if not bag:
                    continue
                for curve in bag.fcurves:
                    path = curve.data_path
                    if path.startswith('pose.bones["'):
                        try:
                            rig.path_resolve(path)
                            return slot
                        except (ValueError, KeyError):
                            continue
    return None


def choices(rig, role):
    # Unknown naming schemes can use any compatible skeletal Action for either layer.
    actions = [a for a in bpy.data.actions if slot_for(a, rig)]
    if role == "face":
        marked = [a for a in actions if facial(a)]
        if marked:
            return marked
    return [a for a in actions if not facial(a)] if role == "body" else actions


def release_channels(rig, action):
    # Blender retains the last sampled value when an Action stops driving a bone.
    # Restore only its keyed transform components. The remaining layers evaluate again at frame_set.
    slot = slot_for(action, rig) if action else None
    if not slot:
        return
    defaults = {"location": (0, 0, 0), "scale": (1, 1, 1), "rotation_euler": (0, 0, 0),
                "rotation_quaternion": (1, 0, 0, 0), "rotation_axis_angle": (0, 0, 1, 0)}
    channels = {}
    for layer in action.layers:
        for strip in layer.strips:
            bag = strip.channelbag(slot)
            if bag:
                for curve in bag.fcurves:
                    channels.setdefault(curve.data_path, set()).add(curve.array_index)
    for path, indices in channels.items():
        bone_path, _, prop = path.rpartition(".")
        if prop not in defaults or not bone_path.startswith('pose.bones["'):
            continue
        try:
            value = getattr(rig.path_resolve(bone_path), prop)
        except (ValueError, KeyError):
            continue
        for i in indices:
            if i < len(value):
                value[i] = defaults[prop][i]


def clear_face(scene, rig):
    outgoing = face_action(rig)
    if outgoing:
        outgoing.use_fake_user = True
        rig.animation_data.action = None
        rig.pop(FACE_KEY, None)
        release_channels(rig, outgoing)
        update_range(scene, rig)


def set_body(scene, rig, action, slot):
    data = rig.animation_data_create()
    track = body_track(scene, rig)
    if track is None:
        track = data.nla_tracks.new(prev=data.nla_tracks[-1]) if data.nla_tracks else data.nla_tracks.new()
    track.name = BODY_TRACK
    for old in list(track.strips):
        track.strips.remove(old)
    strip = track.strips.new(action.name, 0, action)
    strip.action_slot = slot
    strip.extrapolation = "HOLD"
    track.mute = False
    data.use_nla = True


def apply_clip(scene, rig, action, role):
    data = rig.animation_data_create()
    if data.use_tweak_mode:
        raise ValueError("Завершите редактирование полосы в NLA")
    slot = slot_for(action, rig)
    if slot is None:
        raise ValueError("У действия нет дорожек для этого скелета")
    if role == "body":
        outgoing = body_action(scene, rig)
        if outgoing and outgoing != action:
            outgoing.use_fake_user = True
            release_channels(rig, outgoing)
        if not face_action(rig):
            data.action = None
        set_body(scene, rig, action, slot)
    else:
        outgoing = face_action(rig)
        if outgoing and outgoing != action:
            outgoing.use_fake_user = True
            release_channels(rig, outgoing)
        if data.action and not face_action(rig):
            previous = data.action
            previous_slot = data.action_slot or slot_for(previous, rig)
            if previous_slot:
                set_body(scene, rig, previous, previous_slot)
        data.action = action
        data.action_slot = slot
        data.action_blend_type = "REPLACE"
        data.action_influence = 1
        rig[FACE_KEY] = action.name
    update_range(scene, rig)


def update_range(scene, rig):
    body = body_action(scene, rig)
    face = face_action(rig)
    low = min(0, math.floor(face.frame_range[0])) if face else 0
    high = max(1, math.ceil(body.frame_range[1] - body.frame_range[0]) if body else 0,
               math.ceil(face.frame_range[1]) if face else 0)
    scene.use_preview_range = False
    scene.frame_start, scene.frame_end = low, high
    scene.frame_set(min(max(scene.frame_current, low), high))


def write_pose(rig, action, *, new):
    slot = action.slots.new("OBJECT", rig.name) if new else rig.animation_data.action_slot
    bag = (action.layers.new("Поза").strips.new(type="KEYFRAME").channelbags.new(slot) if new
           else action.layers[0].strips[0].channelbag(slot))
    evaluated = rig.evaluated_get(bpy.context.evaluated_depsgraph_get())
    curves = {(c.data_path, c.array_index): c for c in bag.fcurves}
    for bone in evaluated.pose.bones:
        rotation = {"QUATERNION": "rotation_quaternion", "AXIS_ANGLE": "rotation_axis_angle"}.get(
            bone.rotation_mode, "rotation_euler")
        for prop in ("location", rotation, "scale"):
            path = bone.path_from_id(prop)
            for i, value in enumerate(getattr(bone, prop)):
                curve = curves.get((path, i))
                if curve is None:
                    curve = bag.fcurves.new(path, index=i)
                    curve.keyframe_points.insert(0, value)
                else:
                    point = curve.keyframe_points[0]
                    point.co = (0, value)
                    curve.update()
    return slot


def frame_view(context):
    scene = context.scene
    deps = context.evaluated_depsgraph_get()
    points = []
    for o in context.visible_objects or ():
        if o.type != "MESH" or o.hide_render:
            continue
        ev = o.evaluated_get(deps)
        points.extend(ev.matrix_world @ Vector(corner) for corner in ev.bound_box)
    if not points:
        return
    low = Vector([min(v[i] for v in points) for i in range(3)])
    high = Vector([max(v[i] for v in points) for i in range(3)])
    for area in context.screen.areas:
        if area.type != "VIEW_3D":
            continue
        space = area.spaces.active
        view = space.region_3d
        view.view_perspective = "ORTHO"
        view.view_distance = max(.05, (high - low).length * max(1.16, 1.39 * area.height / max(1, area.width)))
        reference = scene.camera if scene.get("appearance") == "silverhand_riot__no_glasses" else None
        view.view_rotation = (reference.matrix_world.to_quaternion() if reference else
                              Vector((0, 1, -.08)).to_track_quat("-Z", "Y"))
        sidebar = next((r.width for r in area.regions if r.type == "UI" and r.width > 2), 280)
        inset = min(.35, sidebar / max(1, area.width)) if space.show_region_ui else 0
        right = view.view_rotation @ Vector((1, 0, 0))
        view.view_location = (low + high) / 2 + right * view.view_distance * 36 / space.lens * inset
