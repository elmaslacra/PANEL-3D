"""Blender visual export of a supplied .blend; does not execute embedded scripts or save source."""
import bpy,sys
from pathlib import Path
source,output=map(Path,sys.argv[sys.argv.index('--')+1:])
bpy.ops.wm.open_mainfile(filepath=str(source.resolve()),load_ui=False,use_scripts=False)
bpy.ops.export_scene.gltf(filepath=str(output.resolve()),export_format='GLB',export_cameras=False,export_lights=False)
