import bpy
import bmesh
import math
import os
from mathutils import Vector, Euler

OUT_DIR = "/workspace/assets/models"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, base_color, roughness=0.35, metallic=0.0, emission_color=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission_color is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission_color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_uv_and_smooth(obj, shade_smooth=True):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=66.0, island_margin=0.02)
    bpy.ops.object.mode_set(mode='OBJECT')
    if shade_smooth:
        for poly in obj.data.polygons:
            poly.use_smooth = True
    obj.select_set(False)


def ground_objects(objs):
    min_z = float('inf')
    for obj in objs:
        if obj.type != 'MESH':
            continue
        for v in obj.data.vertices:
            wz = (obj.matrix_world @ v.co).z
            if wz < min_z:
                min_z = wz
    if min_z != float('inf') and abs(min_z) > 1e-5:
        for obj in objs:
            if obj.parent is None:
                obj.location.z -= min_z


def export_glb(filepath):
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        export_lights=False,
        export_cameras=False,
        export_yup=True,
        export_apply=True,
    )


def build_penguin():
    clear_scene()
    mat_navy = make_mat("PenguinNavy", (0.07, 0.14, 0.28), roughness=0.28, metallic=0.05)
    mat_white = make_mat("PenguinBelly", (0.94, 0.97, 1.0), roughness=0.35)
    mat_orange = make_mat("PenguinBeak", (1.0, 0.56, 0.10), roughness=0.30)
    mat_eye = make_mat("PenguinEye", (0.02, 0.03, 0.06), roughness=0.08, metallic=0.1)
    mat_eye_glint = make_mat("EyeGlint", (1.0, 1.0, 1.0), roughness=0.1, emission_color=(1.0, 1.0, 1.0), emission_strength=0.6)
    mat_scarf = make_mat("ScarfRed", (0.88, 0.16, 0.24), roughness=0.65)
    mat_scarf_stripe = make_mat("ScarfGold", (1.0, 0.80, 0.25), roughness=0.55)
    mat_cheek = make_mat("CheekBlush", (1.0, 0.58, 0.66), roughness=0.55)

    created = []

    # Body (plump teardrop)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=20, radius=0.46, location=(0, 0, 0.52))
    body = bpy.context.active_object
    body.name = "Body"
    body.scale = (0.96, 0.90, 1.18)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    body.data.materials.append(mat_navy)
    add_uv_and_smooth(body)
    created.append(body)

    # White Belly patch (slightly forward in +Y which maps to -Z or +Z; let's face +Y in Blender -> -Z in glTF, or face -Y -> +Z)
    # In glTF export_yup=True: Blender +X -> glTF +X, Blender +Y -> glTF -Z, Blender +Z -> glTF +Y.
    # Let's face -Y in Blender so it faces +Z in Three.js!
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=18, radius=0.39, location=(0, -0.14, 0.48))
    belly = bpy.context.active_object
    belly.name = "Belly"
    belly.scale = (0.86, 0.72, 1.12)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    belly.data.materials.append(mat_white)
    add_uv_and_smooth(belly)
    created.append(belly)

    # Head
    bpy.ops.mesh.primitive_uv_sphere_add(segments=26, ring_count=18, radius=0.34, location=(0, -0.02, 1.04))
    head = bpy.context.active_object
    head.name = "Head"
    head.scale = (1.02, 0.98, 0.96)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    head.data.materials.append(mat_navy)
    add_uv_and_smooth(head)
    created.append(head)

    # White face cheeks
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=14, radius=0.17, location=(side * 0.12, -0.22, 1.00))
        fpatch = bpy.context.active_object
        fpatch.name = f"FacePatch_{sname}"
        fpatch.scale = (0.95, 0.65, 1.05)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        fpatch.data.materials.append(mat_white)
        add_uv_and_smooth(fpatch)
        created.append(fpatch)

        # Eye
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.058, location=(side * 0.135, -0.30, 1.06))
        eye = bpy.context.active_object
        eye.name = f"Eye_{sname}"
        eye.data.materials.append(mat_eye)
        add_uv_and_smooth(eye)
        created.append(eye)

        # Eye highlight glint
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.020, location=(side * 0.122, -0.348, 1.082))
        glint = bpy.context.active_object
        glint.name = f"EyeGlint_{sname}"
        glint.data.materials.append(mat_eye_glint)
        add_uv_and_smooth(glint)
        created.append(glint)

        # Rosy cheek
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=10, radius=0.042, location=(side * 0.21, -0.26, 0.97))
        cheek = bpy.context.active_object
        cheek.name = f"Cheek_{sname}"
        cheek.scale = (1.1, 0.5, 0.75)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        cheek.data.materials.append(mat_cheek)
        add_uv_and_smooth(cheek)
        created.append(cheek)

    # Beak (smooth tapered cone)
    bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=0.095, radius2=0.015, depth=0.22, location=(0, -0.38, 0.98), rotation=(math.radians(96), 0, 0))
    beak = bpy.context.active_object
    beak.name = "Beak"
    beak.scale = (1.15, 0.78, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    beak.data.materials.append(mat_orange)
    add_uv_and_smooth(beak)
    created.append(beak)

    # Cozy Scarf Ring
    bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=14, major_radius=0.31, minor_radius=0.075, location=(0, -0.02, 0.80))
    scarf = bpy.context.active_object
    scarf.name = "Scarf"
    scarf.scale = (1.02, 0.98, 0.90)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    scarf.data.materials.append(mat_scarf)
    add_uv_and_smooth(scarf)
    created.append(scarf)

    # Scarf Tail fluttering behind
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.14, 0.30, 0.72), rotation=(math.radians(28), math.radians(12), math.radians(-18)))
    stail = bpy.context.active_object
    stail.name = "ScarfTail"
    stail.scale = (0.14, 0.30, 0.045)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    mod = stail.modifiers.new("Bevel", 'BEVEL')
    mod.width = 0.015
    mod.segments = 2
    bpy.context.view_layer.objects.active = stail
    bpy.ops.object.modifier_apply(modifier="Bevel")
    stail.data.materials.append(mat_scarf)
    add_uv_and_smooth(stail)
    created.append(stail)

    # Gold scarf accent stripe
    bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=10, major_radius=0.32, minor_radius=0.025, location=(0, -0.02, 0.80))
    sstripe = bpy.context.active_object
    sstripe.name = "ScarfStripe"
    sstripe.data.materials.append(mat_scarf_stripe)
    add_uv_and_smooth(sstripe)
    created.append(sstripe)

    # Flippers (with origin at shoulder pivot)
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=14, radius=0.18, location=(side * 0.47, -0.02, 0.56))
        flip = bpy.context.active_object
        flip.name = f"Flipper_{sname}"
        flip.scale = (0.38, 0.72, 1.55)
        flip.rotation_euler = (math.radians(8), math.radians(side * -26), 0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        flip.data.materials.append(mat_navy)
        add_uv_and_smooth(flip)
        created.append(flip)

    # Feet
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.14, location=(side * 0.17, -0.14, 0.07))
        foot = bpy.context.active_object
        foot.name = f"Foot_{sname}"
        foot.scale = (0.95, 1.45, 0.45)
        foot.rotation_euler = (0, 0, math.radians(side * -14))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        foot.data.materials.append(mat_orange)
        add_uv_and_smooth(foot)
        created.append(foot)

    # Cute little tail
    bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=0.14, radius2=0.02, depth=0.22, location=(0, 0.40, 0.24), rotation=(math.radians(-68), 0, 0))
    tail = bpy.context.active_object
    tail.name = "Tail"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    tail.data.materials.append(mat_navy)
    add_uv_and_smooth(tail)
    created.append(tail)

    ground_objects(created)
    export_glb(os.path.join(OUT_DIR, "penguin.glb"))


def build_ice_gem():
    clear_scene()
    mat_gem = make_mat("CrystalGem", (0.35, 0.90, 1.0), roughness=0.08, metallic=0.15, emission_color=(0.25, 0.82, 1.0), emission_strength=0.85)
    mat_core = make_mat("CrystalCore", (0.85, 0.98, 1.0), roughness=0.05, metallic=0.1, emission_color=(0.75, 0.96, 1.0), emission_strength=1.4)

    # Faceted double-pyramid crystal
    bm = bmesh.new()
    sides = 8
    r_mid = 0.36
    h_top = 0.56
    h_bot = -0.44
    top_v = bm.verts.new((0, 0, h_top))
    bot_v = bm.verts.new((0, 0, h_bot))
    ring_upper = []
    ring_lower = []
    for i in range(sides):
        a = (i / sides) * math.tau
        r = r_mid * (1.0 if i % 2 == 0 else 0.78)
        ring_upper.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, 0.12)))
        ring_lower.append(bm.verts.new((math.cos(a) * r * 0.88, math.sin(a) * r * 0.88, -0.08)))
    for i in range(sides):
        ni = (i + 1) % sides
        bm.faces.new((top_v, ring_upper[i], ring_upper[ni]))
        bm.faces.new((ring_upper[i], ring_lower[i], ring_lower[ni], ring_upper[ni]))
        bm.faces.new((bot_v, ring_lower[ni], ring_lower[i]))

    mesh = bpy.data.meshes.new("IceGemMesh")
    bm.to_mesh(mesh)
    bm.free()
    gem = bpy.data.objects.new("IceGem", mesh)
    bpy.context.collection.objects.link(gem)
    gem.location = (0, 0, 0.44)
    bpy.ops.object.select_all(action='DESELECT')
    gem.select_set(True)
    bpy.context.view_layer.objects.active = gem
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    gem.data.materials.append(mat_gem)
    add_uv_and_smooth(gem, shade_smooth=False)

    # Inner glowing core crystal
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.14, location=(0, 0, 0.48))
    core = bpy.context.active_object
    core.name = "GemCore"
    core.data.materials.append(mat_core)
    add_uv_and_smooth(core, shade_smooth=False)

    ground_objects([gem, core])
    export_glb(os.path.join(OUT_DIR, "ice_gem.glb"))


def build_shield_powerup():
    clear_scene()
    mat_rim = make_mat("ShieldRim", (0.70, 0.95, 1.0), roughness=0.14, metallic=0.65, emission_color=(0.35, 0.85, 1.0), emission_strength=0.7)
    mat_face = make_mat("ShieldFace", (0.12, 0.58, 0.96), roughness=0.10, metallic=0.2, emission_color=(0.20, 0.72, 1.0), emission_strength=0.9)

    # Shield emblem built from beveled hexagonal crest
    bm = bmesh.new()
    pts = [
        (0.0, 0.52),
        (0.36, 0.34),
        (0.32, -0.08),
        (0.0, -0.48),
        (-0.32, -0.08),
        (-0.36, 0.34),
    ]
    depth = 0.14
    front = [bm.verts.new((x, -depth * 0.5, z + 0.50)) for x, z in pts]
    back = [bm.verts.new((x, depth * 0.5, z + 0.50)) for x, z in pts]
    center_f = bm.verts.new((0, -depth * 0.9, 0.52))
    center_b = bm.verts.new((0, depth * 0.9, 0.52))
    n = len(pts)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((center_f, front[ni], front[i]))
        bm.faces.new((center_b, back[i], back[ni]))
        bm.faces.new((front[i], front[ni], back[ni], back[i]))

    mesh = bpy.data.meshes.new("ShieldMesh")
    bm.to_mesh(mesh)
    bm.free()
    shield = bpy.data.objects.new("IceShield", mesh)
    bpy.context.collection.objects.link(shield)
    shield.data.materials.append(mat_face)
    add_uv_and_smooth(shield, shade_smooth=False)

    # Halo ring around shield
    bpy.ops.mesh.primitive_torus_add(major_segments=32, minor_segments=12, major_radius=0.48, minor_radius=0.04, location=(0, 0, 0.50), rotation=(math.radians(90), 0, 0))
    ring = bpy.context.active_object
    ring.name = "ShieldHalo"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    ring.data.materials.append(mat_rim)
    add_uv_and_smooth(ring, shade_smooth=True)

    ground_objects([shield, ring])
    export_glb(os.path.join(OUT_DIR, "shield_powerup.glb"))


def build_speed_powerup():
    clear_scene()
    mat_bolt = make_mat("SpeedBolt", (1.0, 0.84, 0.22), roughness=0.12, metallic=0.35, emission_color=(1.0, 0.72, 0.12), emission_strength=1.2)
    mat_ring = make_mat("SpeedRing", (0.35, 0.94, 1.0), roughness=0.14, metallic=0.5, emission_color=(0.25, 0.90, 1.0), emission_strength=0.7)

    # Stylized 3D lightning bolt prism
    pts = [
        (0.08, 0.52),
        (-0.26, 0.04),
        (0.02, 0.04),
        (-0.12, -0.50),
        (0.28, -0.02),
        (0.00, -0.02),
    ]
    bm = bmesh.new()
    d = 0.12
    f = [bm.verts.new((x, -d * 0.5, z + 0.52)) for x, z in pts]
    b = [bm.verts.new((x, d * 0.5, z + 0.52)) for x, z in pts]
    bm.faces.new(f[::-1])
    bm.faces.new(b)
    n = len(pts)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((f[i], f[ni], b[ni], b[i]))
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new("SpeedBoltMesh")
    bm.to_mesh(mesh)
    bm.free()
    bolt = bpy.data.objects.new("SpeedBolt", mesh)
    bpy.context.collection.objects.link(bolt)
    bolt.data.materials.append(mat_bolt)
    add_uv_and_smooth(bolt, shade_smooth=False)

    # Outer sleek ring
    bpy.ops.mesh.primitive_torus_add(major_segments=32, minor_segments=12, major_radius=0.48, minor_radius=0.036, location=(0, 0, 0.52), rotation=(math.radians(90), 0, 0))
    ring = bpy.context.active_object
    ring.name = "SpeedRing"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    ring.data.materials.append(mat_ring)
    add_uv_and_smooth(ring, shade_smooth=True)

    ground_objects([bolt, ring])
    export_glb(os.path.join(OUT_DIR, "speed_powerup.glb"))


def build_frost_elemental():
    clear_scene()
    mat_deep_ice = make_mat("BossDeepIce", (0.12, 0.42, 0.78), roughness=0.14, metallic=0.18, emission_color=(0.06, 0.28, 0.62), emission_strength=0.45)
    mat_bright_ice = make_mat("BossBrightIce", (0.52, 0.90, 1.0), roughness=0.08, metallic=0.14, emission_color=(0.22, 0.76, 1.0), emission_strength=0.85)
    mat_core = make_mat("BossCoreGlow", (0.40, 1.0, 0.94), roughness=0.05, metallic=0.10, emission_color=(0.30, 0.96, 1.0), emission_strength=2.2)
    mat_eye = make_mat("BossEyeGlow", (1.0, 0.88, 0.45), roughness=0.05, metallic=0.10, emission_color=(1.0, 0.82, 0.30), emission_strength=2.5)
    mat_armor = make_mat("BossGlacierArmor", (0.08, 0.24, 0.48), roughness=0.22, metallic=0.42, emission_color=(0.05, 0.20, 0.44), emission_strength=0.30)

    created = []

    # 1. Grounded crystalline frost vortex pedestal (min_z = 0)
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.72, radius2=0.38, depth=0.68, location=(0, 0, 0.34))
    base = bpy.context.active_object
    base.name = "BossBase"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    base.data.materials.append(mat_armor)
    add_uv_and_smooth(base, shade_smooth=False)
    created.append(base)

    # Floating frost pedestal crystal spikes around the base
    for i in range(6):
        a = (i / 6.0) * math.tau
        bpy.ops.mesh.primitive_cone_add(
            vertices=5,
            radius1=0.18,
            radius2=0.02,
            depth=0.62,
            location=(math.cos(a) * 0.58, math.sin(a) * 0.58, 0.36),
            rotation=(math.sin(a) * 0.34, -math.cos(a) * 0.34, a),
        )
        sp = bpy.context.active_object
        sp.name = f"BaseShard_{i}"
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        sp.data.materials.append(mat_bright_ice)
        add_uv_and_smooth(sp, shade_smooth=False)
        created.append(sp)

    # 2. Massive faceted crystalline chest/torso
    bm = bmesh.new()
    # Sculpted hexagonal broad-shouldered crystal golem torso
    rings = [
        (0.68, 0.34, 0.28),
        (1.05, 0.62, 0.46),
        (1.52, 0.86, 0.56),
        (1.88, 0.68, 0.44),
        (2.04, 0.32, 0.26),
    ]
    verts_rings = []
    segs = 8
    for z_h, rx, ry in rings:
        ring_v = []
        for s in range(segs):
            a = (s / segs) * math.tau + math.pi / 8.0
            ring_v.append(bm.verts.new((math.cos(a) * rx, math.sin(a) * ry, z_h)))
        verts_rings.append(ring_v)
    for r_idx in range(len(verts_rings) - 1):
        r0 = verts_rings[r_idx]
        r1 = verts_rings[r_idx + 1]
        for s in range(segs):
            ns = (s + 1) % segs
            bm.faces.new((r0[s], r0[ns], r1[ns], r1[s]))
    bm.faces.new(verts_rings[0][::-1])
    bm.faces.new(verts_rings[-1])
    torso_mesh = bpy.data.meshes.new("BossTorsoMesh")
    bm.to_mesh(torso_mesh)
    bm.free()
    torso = bpy.data.objects.new("BossTorso", torso_mesh)
    bpy.context.collection.objects.link(torso)
    torso.data.materials.append(mat_deep_ice)
    add_uv_and_smooth(torso, shade_smooth=False)
    created.append(torso)

    # 3. Glowing Frost Core embedded in the chest (-Y is front -> +Z in Three.js)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.28, location=(0, -0.44, 1.38))
    core = bpy.context.active_object
    core.name = "BossCore"
    core.scale = (1.05, 0.65, 1.28)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    core.data.materials.append(mat_core)
    add_uv_and_smooth(core, shade_smooth=False)
    created.append(core)

    # Back dorsal crystal ridge spires
    for idx, (ox, oz, h, tilt) in enumerate([
        (0.0, 1.88, 0.92, -0.32),
        (-0.38, 1.72, 0.72, -0.42),
        (0.38, 1.72, 0.72, -0.42),
    ]):
        bpy.ops.mesh.primitive_cone_add(
            vertices=5,
            radius1=0.17,
            radius2=0.02,
            depth=h,
            location=(ox, 0.42, oz),
            rotation=(tilt, ox * 0.6, 0),
        )
        dorsal = bpy.context.active_object
        dorsal.name = f"DorsalSpire_{idx}"
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        dorsal.data.materials.append(mat_bright_ice)
        add_uv_and_smooth(dorsal, shade_smooth=False)
        created.append(dorsal)

    # 4. Crowned Crystalline Head with glowing eyes
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.38, location=(0, -0.08, 2.26))
    head = bpy.context.active_object
    head.name = "BossHead"
    head.scale = (1.02, 0.94, 1.15)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    head.data.materials.append(mat_deep_ice)
    add_uv_and_smooth(head, shade_smooth=False)
    created.append(head)

    # Glacial Crown Horns on Head
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_cone_add(
            vertices=5,
            radius1=0.12,
            radius2=0.015,
            depth=0.62,
            location=(side * 0.28, -0.02, 2.66),
            rotation=(math.radians(-16), math.radians(side * 28), 0),
        )
        horn = bpy.context.active_object
        horn.name = f"CrownHorn_{sname}"
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        horn.data.materials.append(mat_bright_ice)
        add_uv_and_smooth(horn, shade_smooth=False)
        created.append(horn)

        # Glowing visor eyes
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.14, -0.40, 2.28), rotation=(0, 0, math.radians(side * -14)))
        eye = bpy.context.active_object
        eye.name = f"BossEye_{sname}"
        eye.scale = (0.14, 0.06, 0.07)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        eye.data.materials.append(mat_eye)
        add_uv_and_smooth(eye, shade_smooth=False)
        created.append(eye)

    # Center crown crest
    bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=0.14, radius2=0.015, depth=0.55, location=(0, -0.06, 2.74))
    crest = bpy.context.active_object
    crest.name = "CrownCrest"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    crest.data.materials.append(mat_core)
    add_uv_and_smooth(crest, shade_smooth=False)
    created.append(crest)

    # 5. Articulated Heavy Ice Arms (with origin at shoulder pivot for boulder-throwing animation!)
    for side, sname in [(-1, "L"), (1, "R")]:
        shoulder_pos = (side * 1.04, -0.04, 1.62)
        arm_empty = bpy.data.objects.new(f"BossArm_{sname}", None)
        arm_empty.location = shoulder_pos
        bpy.context.collection.objects.link(arm_empty)

        # Shoulder crystal pauldron (local to shoulder)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.34, location=(side * 0.06, 0, 0.08))
        pauldron = bpy.context.active_object
        pauldron.name = f"Pauldron_{sname}"
        pauldron.scale = (1.18, 0.92, 0.88)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        pauldron.data.materials.append(mat_bright_ice)
        add_uv_and_smooth(pauldron, shade_smooth=False)
        pauldron.parent = arm_empty

        # Upper arm shard
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.18, depth=0.56, location=(side * 0.14, -0.06, -0.34), rotation=(0.14, side * -0.18, 0))
        uarm = bpy.context.active_object
        uarm.name = f"UpperArm_{sname}"
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        uarm.data.materials.append(mat_armor)
        add_uv_and_smooth(uarm, shade_smooth=False)
        uarm.parent = arm_empty

        # Massive crystalline gauntlet fist
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.34, location=(side * 0.22, -0.22, -0.78))
        fist = bpy.context.active_object
        fist.name = f"Fist_{sname}"
        fist.scale = (0.95, 1.15, 1.12)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        fist.data.materials.append(mat_deep_ice)
        add_uv_and_smooth(fist, shade_smooth=False)
        fist.parent = arm_empty

        # Knuckle ice spikes
        bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=0.12, radius2=0.015, depth=0.42, location=(side * 0.26, -0.44, -0.86), rotation=(math.radians(78), 0, 0))
        knuckle = bpy.context.active_object
        knuckle.name = f"KnuckleSpire_{sname}"
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        knuckle.data.materials.append(mat_core)
        add_uv_and_smooth(knuckle, shade_smooth=False)
        knuckle.parent = arm_empty

        created.extend([pauldron, uarm, fist, knuckle])

    # Ground root objects only (base already starts at z=0)
    export_glb(os.path.join(OUT_DIR, "frost_elemental.glb"))


def build_husky():
    clear_scene()
    mat_grey = make_mat("HuskyGrey", (0.36, 0.42, 0.50), roughness=0.58, metallic=0.02)
    mat_dark = make_mat("HuskyCharcoal", (0.16, 0.20, 0.28), roughness=0.52, metallic=0.04)
    mat_white = make_mat("HuskyWhite", (0.95, 0.97, 1.0), roughness=0.55)
    mat_ear_pink = make_mat("HuskyEarPink", (0.94, 0.62, 0.68), roughness=0.60)
    mat_eye_blue = make_mat("HuskyEyeBlue", (0.28, 0.78, 1.0), roughness=0.08, metallic=0.1, emission_color=(0.24, 0.72, 1.0), emission_strength=0.45)
    mat_pupil = make_mat("HuskyPupil", (0.02, 0.03, 0.06), roughness=0.06)
    mat_glint = make_mat("HuskyGlint", (1.0, 1.0, 1.0), roughness=0.05, emission_color=(1.0, 1.0, 1.0), emission_strength=0.8)
    mat_nose = make_mat("HuskyNose", (0.08, 0.09, 0.12), roughness=0.22)
    mat_collar = make_mat("HuskyCollar", (0.86, 0.18, 0.24), roughness=0.48)
    mat_buckle = make_mat("HuskyBuckle", (1.0, 0.80, 0.24), roughness=0.22, metallic=0.75, emission_color=(1.0, 0.74, 0.18), emission_strength=0.25)

    # Note: In glTF export_yup=True, Blender -Y -> Three.js +Z (forward).
    # Build husky facing -Y so it matches penguin.glb (+Z forward in Three.js).
    created = []

    # 1. Torso (plump, sturdy arctic sled pup body)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=0.42, location=(0, 0.04, 0.56))
    torso = bpy.context.active_object
    torso.name = "HuskyTorso"
    torso.scale = (0.92, 1.48, 0.88)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    torso.data.materials.append(mat_grey)
    add_uv_and_smooth(torso)
    created.append(torso)

    # Fluffy snow-white chest & underbelly
    bpy.ops.mesh.primitive_uv_sphere_add(segments=22, ring_count=14, radius=0.38, location=(0, -0.08, 0.46))
    chest = bpy.context.active_object
    chest.name = "HuskyChest"
    chest.scale = (0.86, 1.32, 0.72)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    chest.data.materials.append(mat_white)
    add_uv_and_smooth(chest)
    created.append(chest)

    # Dark saddle fur stripe across back (cozy seat for the penguin!)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.36, location=(0, 0.08, 0.72))
    saddle = bpy.context.active_object
    saddle.name = "HuskySaddle"
    saddle.scale = (0.84, 1.15, 0.48)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    saddle.data.materials.append(mat_dark)
    add_uv_and_smooth(saddle)
    created.append(saddle)

    # 2. Cozy Red & Gold Sled Harness Collar
    bpy.ops.mesh.primitive_torus_add(
        major_segments=26,
        minor_segments=12,
        major_radius=0.32,
        minor_radius=0.068,
        location=(0, -0.44, 0.68),
        rotation=(math.radians(52), 0, 0),
    )
    collar = bpy.context.active_object
    collar.name = "HuskyCollar"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    collar.data.materials.append(mat_collar)
    add_uv_and_smooth(collar)
    created.append(collar)

    # Golden collar tag/bell
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.075, location=(0, -0.71, 0.52))
    tag = bpy.context.active_object
    tag.name = "HuskyBell"
    tag.data.materials.append(mat_buckle)
    add_uv_and_smooth(tag)
    created.append(tag)

    # 3. Cute Husky Head (slightly oversized for adorable silhouette)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=0.36, location=(0, -0.62, 0.94))
    head = bpy.context.active_object
    head.name = "HuskyHead"
    head.scale = (1.04, 0.98, 0.94)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    head.data.materials.append(mat_grey)
    add_uv_and_smooth(head)
    created.append(head)

    # White husky facial mask cheeks & fluffy ruff
    for side, sname in [(-1, "L"), (1, "R")]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.22, location=(side * 0.14, -0.76, 0.88))
        mask = bpy.context.active_object
        mask.name = f"HuskyMask_{sname}"
        mask.scale = (0.98, 0.85, 0.90)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        mask.data.materials.append(mat_white)
        add_uv_and_smooth(mask)
        created.append(mask)

        # Bright ice-blue husky eyes + pupil + glint
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.064, location=(side * 0.15, -0.92, 0.98))
        eye = bpy.context.active_object
        eye.name = f"HuskyEye_{sname}"
        eye.data.materials.append(mat_eye_blue)
        add_uv_and_smooth(eye)
        created.append(eye)

        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.036, location=(side * 0.15, -0.968, 0.982))
        pupil = bpy.context.active_object
        pupil.name = f"HuskyPupil_{sname}"
        pupil.data.materials.append(mat_pupil)
        add_uv_and_smooth(pupil)
        created.append(pupil)

        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.018, location=(side * 0.135, -0.988, 1.002))
        glint = bpy.context.active_object
        glint.name = f"HuskyGlint_{sname}"
        glint.data.materials.append(mat_glint)
        add_uv_and_smooth(glint)
        created.append(glint)

        # Pointed triangular husky ears
        bpy.ops.mesh.primitive_cone_add(
            vertices=12,
            radius1=0.125,
            radius2=0.02,
            depth=0.28,
            location=(side * 0.21, -0.56, 1.28),
            rotation=(math.radians(8), math.radians(side * 16), 0),
        )
        ear = bpy.context.active_object
        ear.name = f"HuskyEar_{sname}"
        ear.scale = (0.88, 0.58, 1.0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        ear.data.materials.append(mat_dark)
        add_uv_and_smooth(ear)
        created.append(ear)

        bpy.ops.mesh.primitive_cone_add(
            vertices=10,
            radius1=0.072,
            radius2=0.012,
            depth=0.19,
            location=(side * 0.20, -0.60, 1.26),
            rotation=(math.radians(8), math.radians(side * 16), 0),
        )
        iear = bpy.context.active_object
        iear.name = f"HuskyInnerEar_{sname}"
        iear.scale = (0.82, 0.42, 1.0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        iear.data.materials.append(mat_ear_pink)
        add_uv_and_smooth(iear)
        created.append(iear)

    # White snout / muzzle + shiny black button nose
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.17, location=(0, -0.96, 0.86))
    snout = bpy.context.active_object
    snout.name = "HuskySnout"
    snout.scale = (0.98, 1.15, 0.78)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    snout.data.materials.append(mat_white)
    add_uv_and_smooth(snout)
    created.append(snout)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.062, location=(0, -1.14, 0.90))
    nose = bpy.context.active_object
    nose.name = "HuskyNose"
    nose.scale = (1.18, 0.82, 0.78)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    nose.data.materials.append(mat_nose)
    add_uv_and_smooth(nose)
    created.append(nose)

    # 4. Articulated Fluffy Curled Tail (pivoted at tail base for happy wagging!)
    tail_pivot = bpy.data.objects.new("HuskyTail", None)
    tail_pivot.location = (0, 0.56, 0.66)
    bpy.context.collection.objects.link(tail_pivot)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.16, location=(0, 0.14, 0.14))
    t1 = bpy.context.active_object
    t1.name = "TailBase"
    t1.scale = (0.85, 1.35, 1.05)
    t1.rotation_euler = (math.radians(-42), 0, 0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    t1.data.materials.append(mat_grey)
    add_uv_and_smooth(t1)
    t1.parent = tail_pivot

    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.145, location=(0, 0.22, 0.34))
    t2 = bpy.context.active_object
    t2.name = "TailTip"
    t2.scale = (0.80, 1.25, 0.95)
    t2.rotation_euler = (math.radians(32), 0, 0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    t2.data.materials.append(mat_white)
    add_uv_and_smooth(t2)
    t2.parent = tail_pivot
    created.extend([t1, t2])

    # 5. Four Articulated Legs (pivoted at hip/shoulder for galloping animation!)
    leg_specs = [
        ("Leg_FL", -0.22, -0.34),
        ("Leg_FR",  0.22, -0.34),
        ("Leg_BL", -0.22,  0.34),
        ("Leg_BR",  0.22,  0.34),
    ]
    for lname, lx, ly in leg_specs:
        leg_pivot = bpy.data.objects.new(lname, None)
        leg_pivot.location = (lx, ly, 0.38)
        bpy.context.collection.objects.link(leg_pivot)

        bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.105, depth=0.34, location=(0, 0, -0.17))
        shaft = bpy.context.active_object
        shaft.name = f"{lname}_Shaft"
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        shaft.data.materials.append(mat_white)
        add_uv_and_smooth(shaft)
        shaft.parent = leg_pivot

        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.12, location=(0, -0.05, -0.32))
        paw = bpy.context.active_object
        paw.name = f"{lname}_Paw"
        paw.scale = (0.95, 1.28, 0.56)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        paw.data.materials.append(mat_white)
        add_uv_and_smooth(paw)
        paw.parent = leg_pivot

        created.extend([shaft, paw])

    # Ground root objects so min_z = 0 (paws rest cleanly at y = 0 in Three.js)
    export_glb(os.path.join(OUT_DIR, "husky.glb"))


if __name__ == "__main__":
    build_penguin()
    build_ice_gem()
    build_shield_powerup()
    build_speed_powerup()
    build_frost_elemental()
    build_husky()
    print("Exported all 3D models successfully.")

