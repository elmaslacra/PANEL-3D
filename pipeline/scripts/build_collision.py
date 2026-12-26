"""Run inside Blender: blender -b --disable-autoexec --python-exit-code 1 --python build_collision.py -- --input model.gltf --output collision.glb."""
import argparse, json, os, sys, time
from pathlib import Path
import bpy
from mathutils import Vector

def args():
    p = argparse.ArgumentParser()
    p.add_argument('--input',required=True,type=Path)
    p.add_argument('--output',required=True,type=Path)
    p.add_argument('--report',required=True,type=Path)
    p.add_argument('--ratio',type=float,default=.035)
    p.add_argument('--exclude-prefix',action='append',default=[])
    a=p.parse_args(sys.argv[sys.argv.index('--')+1:])
    if not 0 < a.ratio <= 1: p.error('ratio must be >0 and <=1')
    return a

def bounds(objects):
    points=[o.matrix_world @ Vector(v) for o in objects for v in o.bound_box]
    return [[min(p[i] for p in points) for i in range(3)],[max(p[i] for p in points) for i in range(3)]]

def triangles(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)

def main():
    a=args(); start=time.monotonic()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    suffix=a.input.suffix.lower()
    if suffix=='.blend':
        bpy.ops.wm.open_mainfile(filepath=str(a.input.resolve()),load_ui=False,use_scripts=False)
    elif suffix in {'.gltf','.glb'}:
        bpy.ops.import_scene.gltf(filepath=str(a.input.resolve()))
    else: raise ValueError(f'Unsupported input {suffix}; convert first')
    deps=bpy.context.evaluated_depsgraph_get()
    originals=[o for o in bpy.context.scene.objects if o.type=='MESH' and not any(o.name.startswith(x) for x in a.exclude_prefix)]
    if not originals: raise RuntimeError('No eligible meshes found')
    parts=[]; metrics=[]
    # Bake evaluated geometry into fresh world-space objects; never write the source.
    for o in originals:
        evaluated=o.evaluated_get(deps)
        data=bpy.data.meshes.new_from_object(evaluated,preserve_all_data_layers=False,depsgraph=deps)
        data.transform(evaluated.matrix_world)
        new=bpy.data.objects.new('COL_'+o.name,data)
        bpy.context.collection.objects.link(new)
        data.materials.clear()
        while len(data.uv_layers): data.uv_layers.remove(data.uv_layers[0])
        while len(data.color_attributes): data.color_attributes.remove(data.color_attributes[0])
        before=triangles(new); parts.append(new)
        metrics.append({'name':o.name,'input_triangles':before})
    original_bounds=bounds(parts)
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:o.select_set(True)
    for o,m in zip(parts,metrics):
        bpy.context.view_layer.objects.active=o
        if m['input_triangles']>500 and a.ratio<1:
            dec=o.modifiers.new('Collision simplification','DECIMATE'); dec.ratio=a.ratio
            bpy.ops.object.modifier_apply(modifier=dec.name)
        m['output_triangles']=triangles(o)
    a.output.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(a.output.resolve()),export_format='GLB',use_selection=True,export_materials='NONE',export_texcoords=False,export_normals=False,export_animations=False,export_cameras=False,export_lights=False)
    report={'source':a.input.name,'algorithm':'evaluated world-space geometry, per-object collapse decimation; static approximate collision proxy','ratio':a.ratio,'objects':metrics,'source_bounds_blender_z_up':original_bounds,'collision_bounds_blender_z_up':bounds(parts),'input_triangles':sum(m['input_triangles'] for m in metrics),'output_triangles':sum(m['output_triangles'] for m in metrics),'bytes':a.output.stat().st_size,'runtime_seconds':round(time.monotonic()-start,2),'requires_manual_review':True}
    a.report.parent.mkdir(parents=True,exist_ok=True); a.report.write_text(json.dumps(report,indent=2))
    print(json.dumps(report),flush=True)

if __name__=='__main__': main()
