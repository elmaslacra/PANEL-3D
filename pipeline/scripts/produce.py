#!/usr/bin/env python3
"""One-shot static model production. Source and optional approved visual are kept untouched."""
import argparse, hashlib, json, shutil, struct, subprocess, sys, tempfile, time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def run(*cmd):
    print('+',' '.join(map(str,cmd)),flush=True)
    subprocess.run([str(x) for x in cmd],check=True)
def metrics(path):
    if path.suffix=='.gltf': d=json.loads(path.read_text())
    else:
        with path.open('rb') as f:
            magic,version,length=struct.unpack('<4sII',f.read(12))
            if magic!=b'glTF' or version!=2 or length!=path.stat().st_size: raise ValueError(f'Invalid GLB: {path}')
            n,kind=struct.unpack('<II',f.read(8))
            if kind!=0x4e4f534a:raise ValueError('Missing JSON chunk')
            d=json.loads(f.read(n))
    triangles=0
    for m in d.get('meshes',[]):
        for p in m['primitives']:
            if p.get('mode',4)!=4: raise ValueError('Non-triangle topology requires separate review')
            i=p.get('indices',p['attributes']['POSITION'])
            triangles+=d['accessors'][i]['count']//3
    return {'bytes':path.stat().st_size,'sha256':hashlib.file_digest(path.open('rb'),'sha256').hexdigest(),'triangles_unique_meshes':triangles,'materials':len(d.get('materials',[])),'images':len(d.get('images',[])),'extensions':d.get('extensionsUsed',[])}
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source',required=True,type=Path,help='Uncompressed GLTF/GLB or .blend for Blender collision generation')
    p.add_argument('--visual',type=Path,help='Optional supplied visual GLB; otherwise package source')
    p.add_argument('--out',required=True,type=Path)
    p.add_argument('--collision-ratio',type=float,default=.035)
    p.add_argument('--blender',default='blender')
    p.add_argument('--skip-visual-opt',action='store_true')
    p.add_argument('--visual-profile',choices=['balanced','fidelity','native-position'],default='balanced',help='Fidelity: high-precision geometry; native-position: preserve original float32 positions. Use the original client source, not a prequantized visual.')
    a=p.parse_args()
    source=a.source.resolve(); out=a.out.resolve(); visual=(a.visual or source).resolve()
    if not source.is_file() or not visual.is_file():p.error('Input does not exist')
    if out.exists() and any(out.iterdir()):p.error('Output directory must be new or empty')
    out.mkdir(parents=True,exist_ok=True)
    export=out/'03_export';qa=out/'05_qa'; export.mkdir();qa.mkdir()
    cli=ROOT/'node_modules/@gltf-transform/cli/bin/cli.js'
    if not cli.exists():p.error('Run npm ci in the factory root first')
    start=time.monotonic()
    with tempfile.TemporaryDirectory(prefix='factory-') as tmp:
        tmp=Path(tmp);base=tmp/'baseline.glb'; webp=tmp/'webp.glb'; optimized=tmp/'optimized.glb'
        if visual.suffix.lower()=='.glb':shutil.copy2(visual,base)
        elif visual.suffix.lower()=='.gltf':run('node',cli,'copy',visual,base)
        elif visual.suffix.lower()=='.blend':
            run(a.blender,'-b','--disable-autoexec','--python-exit-code','1','--python',ROOT/'scripts/export_visual.py','--',visual,base)
        else:p.error('Supported inputs: gltf/glb/blend')
        baseline=metrics(base); chosen=base;decision='baseline; no optimization'
        candidate=None
        if not a.skip_visual_opt and 'EXT_meshopt_compression' not in baseline['extensions']:
            run('node',cli,'webp',base,webp,'--formats','png','--lossless','true','--effort','80')
            if a.visual_profile=='native-position':
                run('node',ROOT/'scripts/meshopt-native.mjs',webp,optimized,'position')
            elif a.visual_profile=='fidelity':
                run('node',cli,'meshopt',webp,optimized,'--level','medium','--quantize-position','16','--quantize-normal','16','--quantize-texcoord','16','--quantize-color','16')
            else:run('node',cli,'meshopt',webp,optimized,'--level','medium')
            candidate=metrics(optimized)
            invariant=['triangles_unique_meshes','materials','images']
            if candidate['bytes']<baseline['bytes'] and all(candidate[k]==baseline[k] for k in invariant):
                chosen=optimized;decision='smaller candidate; visual comparison and browser QA required'
            else:decision='baseline retained; candidate not smaller or counts changed'
        if 'EXT_meshopt_compression' in baseline['extensions']:decision='baseline retained; source already meshopt compressed'
        shutil.copy2(chosen,export/'scene.glb')
    # Blender may not read Meshopt/Draco-compressed geometry. Decode a temporary
    # geometry-only copy for collision generation, while keeping the source intact.
    with tempfile.TemporaryDirectory(prefix='factory-collision-') as tmp:
        collision_input=source
        if source.suffix.lower()=='.glb' and any(x in metrics(source)['extensions'] for x in ('EXT_meshopt_compression','KHR_draco_mesh_compression')):
            collision_input=Path(tmp)/'collision-input.glb'
            run('node',ROOT/'scripts/decode-collision.mjs',source,collision_input)
        run(a.blender,'-b','--disable-autoexec','--python-exit-code','1','--python',ROOT/'scripts/build_collision.py','--','--input',collision_input,'--output',export/'collision.glb','--report',qa/'collision-report.json','--ratio',a.collision_ratio)
    report={'source':str(source.name),'source_sha256':hashlib.file_digest(source.open('rb'),'sha256').hexdigest(),'visual_input':visual.name,'visual_profile':a.visual_profile,'visual_before':baseline,'visual_candidate':candidate,'visual_after':metrics(export/'scene.glb'),'decision':decision,'collision':metrics(export/'collision.glb'),'elapsed_seconds':round(time.monotonic()-start,2),'publication_allowed':False,'remaining':['check source units','configure scene.json and branded assets','review geometry and materials visually','review collision openings, stairs and camera paths','test target desktop/mobile']}
    (qa/'production-report.json').write_text(json.dumps(report,indent=2)); print(json.dumps(report,indent=2))
if __name__=='__main__':main()
