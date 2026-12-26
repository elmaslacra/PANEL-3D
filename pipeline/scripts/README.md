Scripts are invoked from the project root. Requirements: Python 3.11+, Blender 4.3+, Node 24 (or compatible).
1. npm ci
2. python scripts/produce.py --source ORIGINAL.gltf --visual APPROVED_BASELINE.glb --out JOB-001
3. Prepare the configuration using web/public/scene.json as an example and provide authorized branding/ground/HDR.
4. python scripts/assemble_web.py --job JOB-001 --config scene.json --assets ASSET_DIRECTORY
5. Verify the actual model and proxy in a browser before approval/publication.
For .blend inputs omit --visual to export the original visual. Not tested with a .blend in the park pilot.
GLBs using EXT_meshopt_compression may not import into Blender; provide original uncompressed GLTF/BLEND for source.
