import {NodeIO,getBounds} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import fs from 'node:fs';
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const result=[];
const outputDir=process.env.METRICS_OUT_DIR??'visual-qa';fs.mkdirSync(outputDir,{recursive:true});
for(const [i,path] of process.argv.slice(2).entries()){
 const doc=await io.read(path),root=doc.getRoot();
 const scene=root.getDefaultScene()??root.listScenes()[0];const bounds=getBounds(scene);
 const attrs={};let vertexCount=0,triangles=0;
 const parts=[];
 for(const n of root.listNodes()){
  const m=n.getMesh();if(!m)continue;
  const matrix=n.getWorldMatrix();
  for(const p of m.listPrimitives()){
   const pos=p.getAttribute('POSITION');const b=new Float32Array(pos.getCount()*3);const v=[0,0,0];
   vertexCount+=pos.getCount();triangles+=(p.getIndices()?.getCount()??pos.getCount())/3;
   for(let j=0;j<pos.getCount();j++){
    pos.getElement(j,v);
    for(let k=0;k<3;k++)b[j*3+k]=matrix[k]*v[0]+matrix[k+4]*v[1]+matrix[k+8]*v[2]+matrix[k+12];
   }
   parts.push(Buffer.from(b.buffer));
   for(const name of p.listSemantics()){
    const a=p.getAttribute(name);
    (attrs[name]??=new Set()).add(a.getComponentType());
   }
  }
 }
 fs.writeFileSync(outputDir+'/coords-'+i+'.f32',Buffer.concat(parts));
 result.push({path,bytes:fs.statSync(path).size,bounds,vertexCount,triangles,materials:root.listMaterials().length,textures:root.listTextures().length,attrs:Object.fromEntries(Object.entries(attrs).map(([k,v])=>[k,[...v]]))});
}
console.log(JSON.stringify(result,null,2));
