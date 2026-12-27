"""Run inside Blender: blender -b --disable-autoexec --python-exit-code 1 --python build_collision.py -- --input model.gltf --output collision.glb."""
import argparse, json, math, os, sys, time
from pathlib import Path
import bpy
import numpy as np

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

# Blender's object bound_box can be stale after a modifier, and can include
# loose vertices that the GLB exporter omits. Measure the actual face vertices.
LIGHT_MODEL_TRIANGLES = 25000
MAX_OBJECT_BOUNDS_ERROR = .10  # metres, below the viewer's .20 m tolerance

def mesh_bounds(mesh):
    if not len(mesh.loops):return None
    indices=np.empty(len(mesh.loops),dtype=np.int32)
    mesh.loops.foreach_get('vertex_index',indices)
    used=np.zeros(len(mesh.vertices),dtype=bool)
    used[indices]=True
    coords=np.empty(len(mesh.vertices)*3,dtype=np.float32)
    mesh.vertices.foreach_get('co',coords)
    points=coords.reshape(-1,3)[used]
    return [points.min(axis=0).tolist(),points.max(axis=0).tolist()]

def combine_bounds(boxes):
    boxes=[b for b in boxes if b is not None]
    if not boxes: raise RuntimeError('No collision surfaces found')
    return [[min(b[0][i] for b in boxes) for i in range(3)],
            [max(b[1][i] for b in boxes) for i in range(3)]]

def bounds_error(before,after):
    if after is None:return math.inf
    return max(math.dist(before[0],after[0]),math.dist(before[1],after[1]))

def simplify(obj,ratio,original_bounds):
    # Retry a less aggressive reduction or retain original faces if an
    # extremity, floor, wall or roof shrinks out of alignment.
    original=obj.data
    for candidate in sorted({ratio,max(.15,ratio),max(.5,ratio)}):
        if candidate>=1:break
        obj.data=original.copy()
        bpy.context.view_layer.objects.active=obj
        dec=obj.modifiers.new('Collision simplification','DECIMATE'); dec.ratio=candidate
        bpy.ops.object.modifier_apply(modifier=dec.name)
        actual=mesh_bounds(obj.data)
        if bounds_error(original_bounds,actual)<=MAX_OBJECT_BOUNDS_ERROR:
            if original.users==0:bpy.data.meshes.remove(original)
            return candidate,actual
        rejected=obj.data
        obj.data=original
        if rejected.users==0:bpy.data.meshes.remove(rejected)
    return 1,original_bounds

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
        before=triangles(new)
        if not before:
            bpy.data.objects.remove(new,do_unlink=True)
            if data.users==0:bpy.data.meshes.remove(data)
            continue
        parts.append(new)
        metrics.append({'name':o.name,'input_triangles':before,'source_bounds':mesh_bounds(data)})
    original_bounds=combine_bounds(m['source_bounds'] for m in metrics)
    light_model=sum(m['input_triangles'] for m in metrics)<=LIGHT_MODEL_TRIANGLES
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:o.select_set(True)
    for o,m in zip(parts,metrics):
        bpy.context.view_layer.objects.active=o
        b=m['source_bounds']; ratio=1
        if not light_model and m['input_triangles']>500 and a.ratio<1:
            ratio,b=simplify(o,a.ratio,b)
        m['output_triangles']=triangles(o)
        m['ratio_used']=ratio
        m['collision_bounds']=b
        m['bounds_error_m']=bounds_error(m['source_bounds'],b)
    final_bounds=combine_bounds(m['collision_bounds'] for m in metrics)
    if bounds_error(original_bounds,final_bounds)>.18:raise RuntimeError('Collision bounds drift; reduce simplification')
    a.output.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(a.output.resolve()),export_format='GLB',use_selection=True,export_materials='NONE',export_texcoords=False,export_normals=False,export_animations=False,export_cameras=False,export_lights=False)
    report={'source':a.input.name,'algorithm':'evaluated world-space geometry; preserve light scenes; bounds-checked adaptive per-object decimation','ratio':a.ratio,'preserved_light_model':light_model,'bounds_error_m':bounds_error(original_bounds,final_bounds),'objects':metrics,'source_bounds_blender_z_up':original_bounds,'collision_bounds_blender_z_up':final_bounds,'input_triangles':sum(m['input_triangles'] for m in metrics),'output_triangles':sum(m['output_triangles'] for m in metrics),'bytes':a.output.stat().st_size,'runtime_seconds':round(time.monotonic()-start,2),'requires_manual_review':True}
    a.report.parent.mkdir(parents=True,exist_ok=True); a.report.write_text(json.dumps(report,indent=2))
    print(json.dumps(report),flush=True)

if __name__=='__main__': main()
