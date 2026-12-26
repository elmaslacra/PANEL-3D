import path from 'node:path';
import fs from 'node:fs/promises';
import {manifestKey,objectKey} from './r2.mjs';

export const assetTypes={'.glb':'model/gltf-binary','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'};
export async function publishToR2(r2,share,meta,staging){
 const objects={},uploaded=[];let manifestAttempted=false;
 try{
  for(const [role,file] of Object.entries(meta.assets)){
   const ext=path.extname(file),key=objectKey(share,role,ext);
   uploaded.push(key);await r2.putFile(key,path.join(staging,file),assetTypes[ext]);objects[role]=key;
  }
  // The manifest is written last. No incomplete delivery can be opened.
  manifestAttempted=true;await r2.putJSON(manifestKey(share),{version:1,config:meta.config,logo:meta.logo,objects});
 }catch(e){
  if(manifestAttempted){try{await r2.remove(manifestKey(share))}catch{throw e}}
  await Promise.allSettled(uploaded.map(k=>r2.remove(k)));throw e;
 }
 // Only this publication's staged copies, never the originals or previous local deliveries.
 await Promise.allSettled([...new Set(Object.values(meta.assets))].map(file=>fs.rm(path.join(staging,file),{force:true})));
}
export async function readR2Manifest(r2,share){
 const r=await r2.get(manifestKey(share));if(!r)return null;
 const meta=await r.json();if(meta.version!==1||!meta.config||!meta.objects)throw Error('Configuración R2 inválida.');
 return meta;
}
