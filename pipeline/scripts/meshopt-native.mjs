import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS,EXTMeshoptCompression,KHRMeshQuantization} from '@gltf-transform/extensions';
import {reorder,quantize} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';
const [input,output,mode='position']=process.argv.slice(2);
if(!input||!output)throw new Error('Usage: node meshopt-native.mjs input.glb output.glb');
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const document=await io.read(input);
// Reorder the vertices, preserving original position values. Quantize only other attributes in position mode.
await document.transform(reorder({encoder:MeshoptEncoder,target:'size',cleanup:false}));
if(mode==='position'){
 await document.transform(quantize({pattern:/^(NORMAL|TANGENT|TEXCOORD_[0-9]+|COLOR_[0-9]+)$/,quantizeNormal:16,quantizeTexcoord:16,quantizeColor:16}));
 document.createExtension(KHRMeshQuantization).setRequired(true);
}
else if(mode!=='all')throw new Error('Unsupported mode');
document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
await io.write(output,document);
