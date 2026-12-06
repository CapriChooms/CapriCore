# SPDX-License-Identifier: GPL-3.0-only
"""CapriCore's local 3D character editor. Run with Blender 5.x."""
from pathlib import Path
import subprocess
import sys

import bpy
from bpy.props import EnumProperty, FloatProperty, PointerProperty, StringProperty
from bpy.types import Operator, Panel
from bpy_extras.io_utils import ImportHelper

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import capri_studio_model as model

# Blender's search pop-up borrows the strings in a dynamic enum until it closes.
_menus = {"body": [], "face": []}
_error = ""


def active(context):
    return model.active_rig(context.scene)


def choose_menu(role, operator, context):
    rig = active(context)
    if not rig:
        return {"CANCELLED"}
    actions = sorted(model.choices(rig, role), key=lambda a: a.name.casefold())
    _menus[role] = []
    for action in actions:
        name = action.name.removeprefix("Face · ")
        label = model.clip_label(action)
        _menus[role].append((action.name, label if name == label else f"{label}  ·  {name}",
                             str(action.get("game_animation_set", ""))))
    if not actions:
        operator.report({"INFO"}, "Для этого скелета нет подходящих клипов")
        return {"CANCELLED"}
    context.window_manager.invoke_search_popup(operator)
    return {"FINISHED"}


def choose_clip(operator, context, role):
    rig = active(context)
    clip = bpy.data.actions.get(operator.clip)
    if not rig or not clip:
        return {"CANCELLED"}
    try:
        model.apply_clip(context.scene, rig, clip, role)
    except (ValueError, RuntimeError) as err:
        operator.report({"ERROR"}, str(err))
        return {"CANCELLED"}
    return {"FINISHED"}


class CAPRI_OT_body(Operator):
    bl_idname = "capri_studio.body"
    bl_label = "Движение тела"
    bl_description = "Найти и применить движение к скелету"
    bl_options = {"REGISTER", "UNDO"}
    bl_property = "clip"
    clip: EnumProperty(items=lambda self, ctx: _menus["body"])

    def invoke(self, context, event):
        return choose_menu("body", self, context)

    def execute(self, context):
        return choose_clip(self, context, "body")


class CAPRI_OT_face(Operator):
    bl_idname = "capri_studio.face"
    bl_label = "Мимика"
    bl_description = "Найти мимику и наложить её на выбранное движение"
    bl_options = {"REGISTER", "UNDO"}
    bl_property = "clip"
    clip: EnumProperty(items=lambda self, ctx: _menus["face"])

    def invoke(self, context, event):
        return choose_menu("face", self, context)

    def execute(self, context):
        return choose_clip(self, context, "face")


class CAPRI_OT_clear_face(Operator):
    bl_idname = "capri_studio.clear_face"
    bl_label = "Снять слой мимики"
    bl_options = {"UNDO"}

    def execute(self, context):
        rig = active(context)
        if not rig or not model.face_action(rig):
            return {"CANCELLED"}
        model.clear_face(context.scene, rig)
        return {"FINISHED"}


class CAPRI_OT_open(Operator, ImportHelper):
    bl_idname = "capri_studio.open_model"
    bl_label = "Открыть модель"
    bl_description = "Открыть BLEND, GLB или glTF в отдельном окне студии"
    filename_ext = ".blend"
    filter_glob: StringProperty(default="*.blend;*.glb;*.gltf", options={"HIDDEN"})

    def execute(self, context):
        path = Path(bpy.path.abspath(self.filepath)).resolve()
        if not path.is_file() or path.suffix.lower() not in {".blend", ".glb", ".gltf"}:
            self.report({"ERROR"}, "Выберите файл BLEND, GLB или glTF")
            return {"CANCELLED"}
        subprocess.Popen([bpy.app.binary_path, "--factory-startup", "--disable-autoexec",
                          "--python", str(HERE / "studio.py"), "--", str(path)])
        return {"FINISHED"}


class CAPRI_OT_save(Operator):
    bl_idname = "capri_studio.save"
    bl_label = "Сохранить сцену"
    bl_description = "Сохранить модель, выбранные клипы и позы в рабочем проекте Blender"

    def execute(self, context):
        if not bpy.data.filepath:
            return bpy.ops.wm.save_as_mainfile("INVOKE_DEFAULT")
        result = bpy.ops.wm.save_as_mainfile(filepath=bpy.data.filepath, compress=True)
        if "FINISHED" in result:
            self.report({"INFO"}, f"Сохранено: {bpy.data.filepath}")
        return result


class CAPRI_OT_center(Operator):
    bl_idname = "capri_studio.center"
    bl_label = "Вписать модель"
    bl_description = "Показать персонажа целиком и вернуть фронтальный вид"

    def execute(self, context):
        model.frame_view(context)
        return {"FINISHED"}


class CAPRI_OT_pose(Operator):
    bl_idname = "capri_studio.pose"
    bl_label = "Создать позу"
    bl_description = "Скопировать текущую позу и открыть кости для редактирования"
    bl_options = {"REGISTER", "UNDO"}
    name: StringProperty(name="Название", default="Моя поза", maxlen=55)

    def invoke(self, context, event):
        return context.window_manager.invoke_props_dialog(self)

    def execute(self, context):
        rig = active(context)
        if not rig or not self.name.strip():
            return {"CANCELLED"}
        if rig.animation_data and rig.animation_data.use_tweak_mode:
            self.report({"ERROR"}, "Завершите редактирование полосы в NLA")
            return {"CANCELLED"}
        if context.mode != "OBJECT":
            bpy.ops.object.mode_set(mode="OBJECT")
        bpy.ops.object.select_all(action="DESELECT")
        rig.hide_set(False)
        rig.select_set(True)
        context.view_layer.objects.active = rig
        action = bpy.data.actions.new("Поза · " + self.name.strip())
        action["capri_studio_pose"] = True
        action.use_fake_user = True
        slot = model.write_pose(rig, action, new=True)
        data = rig.animation_data_create()
        data.action = action
        data.action_slot = slot
        data.action_blend_type = "REPLACE"
        data.action_influence = 1
        context.scene.frame_set(0)
        model.update_range(context.scene, rig)
        bpy.ops.object.mode_set(mode="POSE")
        rig.show_in_front = True
        if context.area.type == "VIEW_3D":
            context.space_data.overlay.show_overlays = True
        return {"FINISHED"}


class CAPRI_OT_store_pose(Operator):
    bl_idname = "capri_studio.store_pose"
    bl_label = "Записать изменения позы"
    bl_description = "Записать положение костей в созданную позу и вернуться к просмотру"
    bl_options = {"UNDO"}

    def execute(self, context):
        rig = active(context)
        action = rig.animation_data.action if rig and rig.animation_data else None
        if not action or not action.get("capri_studio_pose"):
            return {"CANCELLED"}
        model.write_pose(rig, action, new=False)
        bpy.ops.object.mode_set(mode="OBJECT")
        rig.show_in_front = False
        if context.area.type == "VIEW_3D":
            context.space_data.overlay.show_overlays = False
        context.scene.frame_set(0)
        return {"FINISHED"}


def get_time(scene):
    return max(0.0, min(1.0, (scene.frame_current - scene.frame_start) / max(1, scene.frame_end - scene.frame_start)))


def set_time(scene, progress):
    scene.frame_set(round(scene.frame_start + progress * (scene.frame_end - scene.frame_start)))


class CAPRI_PT_character(Panel):
    bl_label = "CapriCore · 3D-студия"
    bl_idname = "CAPRI_PT_character_studio"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "CapriCore"

    def draw(self, context):
        layout = self.layout
        scene = context.scene
        rig = active(context)
        if _error:
            box = layout.box()
            box.alert = True
            box.label(text=_error, icon="ERROR")
        source = scene.get(model.SOURCE_KEY)
        if source:
            name = ("Джонни Сильверхенд" if scene.get("appearance") == "silverhand_riot__no_glasses"
                    else Path(source).stem)
            layout.label(text=name, icon="OUTLINER_OB_MESH")
        row = layout.row(align=True)
        row.operator("capri_studio.open_model", text="Открыть…", icon="FILE_FOLDER")
        row.operator("capri_studio.save", text="Сохранить", icon="FILE_TICK")
        row = layout.row(align=True)
        row.operator("capri_studio.center", text="Вписать модель", icon="VIEWZOOM")
        row.prop_enum(context.space_data.shading, "type", "SOLID", text="", icon="SHADING_SOLID")
        row.prop_enum(context.space_data.shading, "type", "MATERIAL", text="", icon="SHADING_TEXTURE")
        if not rig:
            return
        layout.separator()
        if sum(o.type == "ARMATURE" for o in scene.objects) > 1:
            layout.prop(scene, "capri_studio_rig", text="Скелет")
        body, face = model.body_action(scene, rig), model.face_action(rig)
        layout.label(text="Движение тела")
        layout.operator("capri_studio.body", text=model.clip_label(body) if body else "Выбрать движение…", icon="ARMATURE_DATA")
        layout.label(text="Мимика")
        row = layout.row(align=True)
        row.operator("capri_studio.face", text=model.clip_label(face) if face else "Выбрать мимику…", icon="SHAPEKEY_DATA")
        if face:
            row.operator("capri_studio.clear_face", text="", icon="X")
        layout.separator()
        row = layout.row(align=True)
        row.operator("screen.frame_jump", text="", icon="REW").end = False
        playing = context.screen.is_animation_playing
        row.operator("screen.animation_play", text="Пауза" if playing else "Воспроизвести",
                     icon="PAUSE" if playing else "PLAY")
        row.operator("screen.frame_jump", text="", icon="FF").end = True
        layout.prop(scene, "capri_studio_time", slider=True, text=f"Кадр {scene.frame_current} / {scene.frame_end}")
        layout.separator()
        action = rig.animation_data.action if rig.animation_data else None
        if context.mode == "POSE" and action and action.get("capri_studio_pose"):
            layout.operator("capri_studio.store_pose", icon="CHECKMARK")
        else:
            layout.operator("capri_studio.pose", text="Создать позу…", icon="POSE_HLT")


CLASSES = (CAPRI_OT_body, CAPRI_OT_face, CAPRI_OT_clear_face, CAPRI_OT_open, CAPRI_OT_save,
           CAPRI_OT_center, CAPRI_OT_pose, CAPRI_OT_store_pose, CAPRI_PT_character)


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.Scene.capri_studio_rig = PointerProperty(type=bpy.types.Object, name="Скелет",
        poll=lambda scene, obj: obj.type == "ARMATURE" and scene.objects.get(obj.name) == obj)
    bpy.types.Scene.capri_studio_time = FloatProperty(name="Время", min=0, max=1, precision=2,
                                                    get=get_time, set=set_time, options={"SKIP_SAVE"})


def prepare_view():
    context = bpy.context
    # Give the dedicated editor a full viewport. Ctrl+Space restores the regular layout.
    view_area = next((a for a in context.screen.areas if a.type == "VIEW_3D"), None)
    if view_area and not context.screen.show_fullscreen:
        with context.temp_override(area=view_area):
            bpy.ops.screen.screen_full_area(use_hide_panels=False)
    context.workspace.name = "CapriCore 3D"
    rig = active(context)
    if rig:
        context.scene.capri_studio_rig = rig
        context.view_layer.objects.active = rig
    for area in context.screen.areas:
        if area.type == "VIEW_3D":
            sp = area.spaces.active
            sp.overlay.show_overlays = False
            sp.show_region_toolbar = False
            sp.show_region_ui = True
            sp.shading.type = "MATERIAL"
            scene_lights = any(obj.type == "LIGHT" and not obj.hide_viewport for obj in context.scene.objects)
            sp.shading.use_scene_lights = scene_lights
            sp.shading.use_scene_world = bool(scene_lights and context.scene.world)
    model.frame_view(context)

    def activate_tab():
        for area in context.screen.areas:
            if area.type == "VIEW_3D":
                region = next((r for r in area.regions if r.type == "UI"), None)
                if region:
                    try:
                        region.active_panel_category = CAPRI_PT_character.bl_category
                        area.tag_redraw()
                    except RuntimeError:
                        return 0.25
        return None
    bpy.app.timers.register(activate_tab, first_interval=0.45)


def main(args):
    global _error
    bpy.context.preferences.view.show_splash = False
    source = Path(args[0]).expanduser().resolve() if args else model.default_model()
    try:
        if source:
            model.open_model(source)
        else:
            bpy.ops.wm.read_factory_settings(use_empty=True)
    except (ValueError, RuntimeError, OSError) as err:
        if bpy.app.background:
            raise
        bpy.ops.wm.read_factory_settings(use_empty=True)
        _error = str(err)
        print(_error, flush=True)
    register()
    if not bpy.app.background:
        # Loading a .blend replaces the window context; let Blender finish the event first.
        bpy.app.timers.register(prepare_view, first_interval=0.15)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
