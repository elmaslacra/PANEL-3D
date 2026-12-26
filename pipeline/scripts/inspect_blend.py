"""Inspect a .blend without executing its embedded scripts. Run only on an isolated worker."""
import bpy, json, os, sys
from pathlib import Path
src,out=map(Path,sys.argv[sys.argv.index('--')+1:][:2])
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
meshes=list(bpy.data.meshes)
images=[im for im in bpy.data.images if im.source not in {'VIEWER','GENERATED'}]
missing=[]
for im in images:
    if im.packed_file or im.packed_files:continue
    if im.source in {'FILE','TILED','SEQUENCE','MOVIE'}:
        p=bpy.path.abspath(im.filepath,library=im.library)
        if not p or not os.path.isfile(p):missing.append(im.name+' ('+im.filepath+')')
for lib in bpy.data.libraries:
    if not getattr(lib,'packed_file',None) and not os.path.isfile(bpy.path.abspath(lib.filepath)):missing.append('Biblioteca: '+lib.filepath)
notes=['Triángulos estimados de mallas base, sin evaluar modificadores ni instancias.','Materiales y nodos de Blender necesitan revisión al exportar.']
if any(o.modifiers for o in bpy.data.objects if o.type=='MESH'):notes.append('Hay modificadores de geometría.')
report={'tris':sum(sum(max(0,len(p.vertices)-2) for p in m.polygons) for m in meshes),'vertices':sum(len(m.vertices) for m in meshes),'meshes':len(meshes),'materials':len(bpy.data.materials),'images':len(images),'textureBytes':None,'attributes':{},'missing':missing,'external':len(missing),'lights':sum(o.type=='LIGHT' for o in bpy.data.objects),'notes':notes}
out.write_text(json.dumps(report,ensure_ascii=False))
