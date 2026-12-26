// Decode compressed glTF geometry for Blender without changing the source or visual.
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
import draco3d from 'draco3dgltf';
const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('Usage: decode-collision.mjs input.glb output.glb');
await MeshoptDecoder.ready;await MeshoptEncoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
 'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder,
 'draco3d.decoder':await draco3d.createDecoderModule(),
 'draco3d.encoder':await draco3d.createEncoderModule()
});
const doc=await io.read(input);
// Geometry and node transforms remain intact; material textures are irrelevant to collisions.
for(const mesh of doc.getRoot().listMeshes())for(const primitive of mesh.listPrimitives())primitive.setMaterial(null);
for(const material of doc.getRoot().listMaterials())material.dispose();
for(const texture of doc.getRoot().listTextures())texture.dispose();
for(const ext of doc.getRoot().listExtensionsUsed())if(['EXT_meshopt_compression','KHR_draco_mesh_compression','EXT_texture_webp','KHR_texture_basisu','EXT_texture_avif'].includes(ext.extensionName))ext.dispose();
await io.write(output,doc);
