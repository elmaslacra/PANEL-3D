#!/usr/bin/env python3
"""Assemble a new web project from exported GLBs and per-job assets; no publication."""
import argparse,json,shutil,subprocess
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--job',type=Path,required=True);p.add_argument('--config',type=Path,required=True);p.add_argument('--assets',type=Path,required=True,help='Directory containing logo, environment, ground texture at relative config paths')
a=p.parse_args(); project=a.job/'04_web'; export=a.job/'03_export'
if project.exists():raise SystemExit('04_web already exists; choose a fresh job')
c=json.loads(a.config.read_text())
files={c['visual']:export/'scene.glb',c['collision']:export/'collision.glb',c['logo']:a.assets/c['logo'],c['environment']:a.assets/c['environment'],c['ground']['texture']:a.assets/c['ground']['texture']}
def normalized(name):
    f=Path(name)
    if f.is_absolute() or '..' in f.parts or not f.parts: raise ValueError('Unsafe asset path')
    return f
for name,source in files.items():
    normalized(name)
    if not source.is_file():raise SystemExit(f'Missing source file: {source}')
project.mkdir(parents=True)
for f in ('main.js','collision-world.mjs','index.html','package.json','package-lock.json','vite.config.mjs'):shutil.copy2(ROOT/'web'/f,project/f)
(project/'public').mkdir(); shutil.copy2(ROOT/'web/public/index.css',project/'public/index.css')
for name,source in files.items():
    dest=project/'public'/normalized(name);dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source,dest)
shutil.copy2(a.config,project/'public/scene.json')
subprocess.run(['npm','ci','--no-audit','--no-fund'],cwd=project,check=True)
subprocess.run(['npm','run','build'],cwd=project,check=True)
print('Build:',project/'dist')
