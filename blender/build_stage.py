"""PromptShift — Blender 3.6.23 3D Latent-Space Stage Asset Builder.

Builds 5 named objects centered at (0, 0, 0) under strict polygon budget (< 8,000 tris):
  1. stage_cage         (equatorial titanium ring r=5.2, 2 meridian arcs, origin crosshairs)
  2. boundary_membrane  (curved 8.4x8.4 translucent plane, Alpha=0.22, blend_method='BLEND')
  3. node_crystal       (beveled octahedron r=0.11, < 120 tris, pure white Base Color)
  4. node_beacon        (thin torus ring r=0.20, < 180 tris)
  5. trail_arrow        (low-poly cone length=0.18, < 64 tris, pointing +Z -> Three.js +Y)

Exports cleanly via Blender 3.6.23 glTF exporter to web/assets/promptshift_stage.glb.
"""

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT_DIR = Path(r"c:\Users\PHK\Documents\CyberSecurity\promptshift")
ASSETS_DIR = ROOT_DIR / "web" / "assets"
GLB_PATH = ASSETS_DIR / "promptshift_stage.glb"
BLEND_PATH = ROOT_DIR / "blender" / "promptshift_stage.blend"


def clear_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col)
    for block in (bpy.data.meshes, bpy.data.curves, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
        for item in list(block):
            if item.users == 0:
                block.remove(item)


def set_bsdf(bsdf: bpy.types.Node, name: str, val):
    if name in bsdf.inputs:
        bsdf.inputs[name].default_value = val


def add_torus_to_bm(bm: bmesh.types.BMesh, major_r: float, minor_r: float, major_segs: int, minor_segs: int, rot_euler=(0.0, 0.0, 0.0)):
    rot = Matrix.Rotation(rot_euler[0], 4, "X") @ Matrix.Rotation(rot_euler[1], 4, "Y") @ Matrix.Rotation(rot_euler[2], 4, "Z")
    rings = []
    for i in range(major_segs):
        theta = 2.0 * math.pi * i / major_segs
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(minor_segs):
            phi = 2.0 * math.pi * j / minor_segs
            cp, sp = math.cos(phi), math.sin(phi)
            r = major_r + minor_r * cp
            p = rot @ Vector((r * ct, r * st, minor_r * sp))
            ring.append(bm.verts.new(p))
        rings.append(ring)

    for i in range(major_segs):
        ni = (i + 1) % major_segs
        r0, r1 = rings[i], rings[ni]
        for j in range(minor_segs):
            nj = (j + 1) % minor_segs
            bm.faces.new((r0[j], r1[j], r1[nj], r0[nj]))


def add_axis_bar(bm: bmesh.types.BMesh, axis: str, half_len: float, radius: float):
    """Add an octagonal thin crosshair strut along X, Y, or Z."""
    segs = 6
    rot = Matrix.Identity(4)
    if axis == "X":
        rot = Matrix.Rotation(math.pi / 2.0, 4, "Y")
    elif axis == "Y":
        rot = Matrix.Rotation(-math.pi / 2.0, 4, "X")

    bot = [bm.verts.new(rot @ Vector((radius * math.cos(2 * math.pi * k / segs), radius * math.sin(2 * math.pi * k / segs), -half_len))) for k in range(segs)]
    top = [bm.verts.new(rot @ Vector((radius * math.cos(2 * math.pi * k / segs), radius * math.sin(2 * math.pi * k / segs), +half_len))) for k in range(segs)]
    for k in range(segs):
        nk = (k + 1) % segs
        bm.faces.new((bot[k], bot[nk], top[nk], top[k]))
    bm.faces.new(bot[::-1])
    bm.faces.new(top)


def build_stage_cage(col: bpy.types.Collection) -> bpy.types.Object:
    mat = bpy.data.materials.new("MAT_StageCage_Titanium")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    set_bsdf(bsdf, "Base Color", (0.08, 0.10, 0.14, 1.0))
    set_bsdf(bsdf, "Metallic", 0.88)
    set_bsdf(bsdf, "Roughness", 0.34)
    set_bsdf(bsdf, "Specular", 0.5)

    bm = bmesh.new()
    # Equatorial ring (r = 5.2 BU)
    add_torus_to_bm(bm, 5.2, 0.045, 72, 8, (0.0, 0.0, 0.0))
    # Two perpendicular meridian arcs (XZ and YZ planes)
    add_torus_to_bm(bm, 5.2, 0.032, 64, 6, (math.pi / 2.0, 0.0, 0.0))
    add_torus_to_bm(bm, 5.2, 0.032, 64, 6, (0.0, math.pi / 2.0, 0.0))
    # Origin crosshairs
    add_axis_bar(bm, "X", 5.2, 0.018)
    add_axis_bar(bm, "Y", 5.2, 0.018)
    add_axis_bar(bm, "Z", 5.2, 0.018)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new("stage_cage")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True

    obj = bpy.data.objects.new("stage_cage", mesh)
    obj.location = (0.0, 0.0, 0.0)
    col.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def build_boundary_membrane(col: bpy.types.Collection) -> bpy.types.Object:
    mat = bpy.data.materials.new("MAT_BoundaryMembrane")
    mat.use_nodes = True
    mat.blend_method = "BLEND"
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    set_bsdf(bsdf, "Base Color", (0.16, 0.58, 0.92, 1.0))
    set_bsdf(bsdf, "Metallic", 0.05)
    set_bsdf(bsdf, "Roughness", 0.25)
    set_bsdf(bsdf, "Specular", 0.5)
    set_bsdf(bsdf, "Alpha", 0.22)
    set_bsdf(bsdf, "Emission", (0.12, 0.45, 0.85, 1.0))
    set_bsdf(bsdf, "Emission Strength", 0.18)

    bm = bmesh.new()
    n = 24
    half = 4.2  # 8.4 x 8.4 BU
    grid = []
    for iy in range(n + 1):
        row = []
        y = -half + (2.0 * half) * (iy / n)
        for ix in range(n + 1):
            x = -half + (2.0 * half) * (ix / n)
            # Subtle curved saddle membrane through origin (0,0,0)
            z = 0.22 * math.sin(x * 0.45) * math.cos(y * 0.45)
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)

    for iy in range(n):
        for ix in range(n):
            bm.faces.new((grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new("boundary_membrane")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True

    obj = bpy.data.objects.new("boundary_membrane", mesh)
    obj.location = (0.0, 0.0, 0.0)
    col.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def build_node_crystal(col: bpy.types.Collection) -> bpy.types.Object:
    """Beveled octahedron (r=0.11 BU, <120 tris) with pure white Base Color for InstancedMesh tinting."""
    mat = bpy.data.materials.new("MAT_NodeCrystal")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    set_bsdf(bsdf, "Base Color", (1.0, 1.0, 1.0, 1.0))
    set_bsdf(bsdf, "Metallic", 0.15)
    set_bsdf(bsdf, "Roughness", 0.22)
    set_bsdf(bsdf, "Specular", 0.65)

    bm = bmesh.new()
    r = 0.11
    vx_p = bm.verts.new((+r, 0.0, 0.0))
    vx_n = bm.verts.new((-r, 0.0, 0.0))
    vy_p = bm.verts.new((0.0, +r, 0.0))
    vy_n = bm.verts.new((0.0, -r, 0.0))
    vz_p = bm.verts.new((0.0, 0.0, +r * 1.15))
    vz_n = bm.verts.new((0.0, 0.0, -r * 1.15))

    for tri in (
        (vx_p, vy_p, vz_p),
        (vy_p, vx_n, vz_p),
        (vx_n, vy_n, vz_p),
        (vy_n, vx_p, vz_p),
        (vy_p, vx_p, vz_n),
        (vx_n, vy_p, vz_n),
        (vy_n, vx_n, vz_n),
        (vx_p, vy_n, vz_n),
    ):
        bm.faces.new(tri)

    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.016, segments=1, affect="EDGES", clamp_overlap=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new("node_crystal")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("node_crystal", mesh)
    obj.location = (0.0, 0.0, 0.0)
    col.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def build_node_beacon(col: bpy.types.Collection) -> bpy.types.Object:
    """Thin torus ring (r=0.20 BU, <180 tris) at (0,0,0)."""
    mat = bpy.data.materials.new("MAT_NodeBeacon")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    set_bsdf(bsdf, "Base Color", (1.0, 1.0, 1.0, 1.0))
    set_bsdf(bsdf, "Metallic", 0.35)
    set_bsdf(bsdf, "Roughness", 0.20)
    set_bsdf(bsdf, "Specular", 0.6)
    set_bsdf(bsdf, "Emission", (1.0, 1.0, 1.0, 1.0))
    set_bsdf(bsdf, "Emission Strength", 0.35)

    bm = bmesh.new()
    # 20 x 4 = 80 quads = 160 tris (< 180 tris)
    add_torus_to_bm(bm, 0.20, 0.020, 20, 4, (0.0, 0.0, 0.0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new("node_beacon")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True

    obj = bpy.data.objects.new("node_beacon", mesh)
    obj.location = (0.0, 0.0, 0.0)
    col.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def build_trail_arrow(col: bpy.types.Collection) -> bpy.types.Object:
    """Low-poly cone (length=0.18 BU, <64 tris) pointing along +Z -> exports along Three.js +Y."""
    mat = bpy.data.materials.new("MAT_TrailArrow")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    set_bsdf(bsdf, "Base Color", (1.0, 1.0, 1.0, 1.0))
    set_bsdf(bsdf, "Metallic", 0.2)
    set_bsdf(bsdf, "Roughness", 0.28)
    set_bsdf(bsdf, "Specular", 0.5)

    bm = bmesh.new()
    # 12 radial segments -> 22 tris (< 64 tris), pointing +Z
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=12, radius1=0.052, radius2=0.0, depth=0.18)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new("trail_arrow")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True

    obj = bpy.data.objects.new("trail_arrow", mesh)
    obj.location = (0.0, 0.0, 0.0)
    col.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def setup_preview_scene(scene: bpy.types.Scene):
    scene.view_settings.view_transform = "Filmic"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0

    world = bpy.data.worlds.new("PromptShift_PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.02, 0.03, 0.05, 1.0)
        bg.inputs["Strength"].default_value = 1.0

    l_key = bpy.data.lights.new("LGT_StageKey", type="AREA")
    l_key.energy = 600.0
    l_key.size = 6.0
    o_key = bpy.data.objects.new("LGT_StageKey", l_key)
    o_key.location = (6.0, -7.0, 8.0)
    direction = Vector((0.0, 0.0, 0.0)) - o_key.location
    o_key.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o_key)

    cam_d = bpy.data.cameras.new("StageCam")
    cam_d.lens = 35.0
    cam = bpy.data.objects.new("StageCam", cam_d)
    cam.location = (7.8, -8.4, 5.2)
    cam.rotation_euler = (Vector((0.0, 0.0, 0.0)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam


def main():
    clear_scene()
    scene = bpy.context.scene
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)

    col = bpy.data.collections.new("PromptShift_Stage")
    scene.collection.children.link(col)

    objs = [
        build_stage_cage(col),
        build_boundary_membrane(col),
        build_node_crystal(col),
        build_node_beacon(col),
        build_trail_arrow(col),
    ]
    setup_preview_scene(scene)

    total_tris = 0
    for obj in objs:
        tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
        total_tris += tris
        print(f"[build_stage] {obj.name:18s}: {tris:4d} tris")

    assert total_tris < 8000, f"Exceeded 8000 tri budget: {total_tris}"
    print(f"[build_stage] Total stage tris = {total_tris} (< 8000 limit)")

    # Verify individual object budgets from spec
    assert sum(max(1, len(p.vertices) - 2) for p in bpy.data.objects["node_crystal"].data.polygons) < 120
    assert sum(max(1, len(p.vertices) - 2) for p in bpy.data.objects["node_beacon"].data.polygons) < 180
    assert sum(max(1, len(p.vertices) - 2) for p in bpy.data.objects["trail_arrow"].data.polygons) < 64

    # Export strictly the 5 named objects (keep preview light/cam out of GLB)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=False,
        export_materials="EXPORT",
    )
    print(f"[build_stage] Exported GLB -> {GLB_PATH} ({GLB_PATH.stat().st_size / 1024:.1f} KB)")

    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    print(f"[build_stage] Saved blend -> {BLEND_PATH}")

    if bpy.context.screen:
        for area in bpy.context.screen.areas:
            if area.type == "VIEW_3D":
                for sp in area.spaces:
                    if sp.type == "VIEW_3D":
                        sp.region_3d.view_perspective = "CAMERA"
                        sp.shading.type = "MATERIAL"


if __name__ == "__main__":
    main()
