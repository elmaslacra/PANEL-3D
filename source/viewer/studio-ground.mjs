import * as THREE from 'three';

// Only excavate the synthetic studio floor where real model vertices extend
// below its grade. Keep a normal approach surface everywhere else.
const DEPTH_THRESHOLD=.04, PAD=.025;
export function studioGroundProfile(root,grade=0){
 const regions=[];root.updateWorldMatrix(true,true);
 const v=new THREE.Vector3();
 root.traverse(obj=>{
  if(!obj.isMesh||!obj.geometry?.attributes.position)return;
  const g=obj.geometry;g.computeBoundingBox();
  const box=g.boundingBox.clone().applyMatrix4(obj.matrixWorld);
  if(box.min.y>=grade-DEPTH_THRESHOLD)return;
  const pos=g.attributes.position;
  let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity,minY=Infinity;
  for(let i=0;i<pos.count;i++){
   v.fromBufferAttribute(pos,i).applyMatrix4(obj.matrixWorld);
   if(v.y>=grade-DEPTH_THRESHOLD||!Number.isFinite(v.x+v.y+v.z))continue;
   minX=Math.min(minX,v.x);maxX=Math.max(maxX,v.x);minZ=Math.min(minZ,v.z);maxZ=Math.max(maxZ,v.z);minY=Math.min(minY,v.y);
  }
  if(Number.isFinite(minY))regions.push({minX:minX-PAD,maxX:maxX+PAD,minZ:minZ-PAD,maxZ:maxZ+PAD,y:minY-PAD});
 });
 // Limit subdivision complexity for heavily fragmented scenes. Overlapping
 // rectangles need not merge: the lowest elevation wins in their overlap.
 if(regions.length>24){
  const merged={minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity,y:grade};
  for(const r of regions){merged.minX=Math.min(merged.minX,r.minX);merged.maxX=Math.max(merged.maxX,r.maxX);merged.minZ=Math.min(merged.minZ,r.minZ);merged.maxZ=Math.max(merged.maxZ,r.maxZ);merged.y=Math.min(merged.y,r.y)}
  regions.splice(0,regions.length,merged);
 }
 return {grade,regions,minY:Math.min(grade,...regions.map(r=>r.y))};
}
export function floorAt(profile,x,z,fallback=0){
 let y=profile?.grade??fallback;
 for(const r of profile?.regions??[])if(x>=r.minX&&x<=r.maxX&&z>=r.minZ&&z<=r.maxZ)y=Math.min(y,r.y);
 return y;
}
export function groundGeometryFor(size,profile,tile=1){
 const half=size/2,clamp=x=>Math.max(-half,Math.min(half,x));
 const cuts=(a,b)=>[...new Set([-half,half,...profile.regions.flatMap(r=>[clamp(r[a]),clamp(r[b])])])].sort((a,b)=>a-b);
 const xs=cuts('minX','maxX'),zs=cuts('minZ','maxZ'),p=[],normals=[],uv=[],indices=[];
 for(let ix=0;ix<xs.length-1;ix++)for(let iz=0;iz<zs.length-1;iz++){
  const x0=xs[ix],x1=xs[ix+1],z0=zs[iz],z1=zs[iz+1];
  if(x1-x0<1e-8||z1-z0<1e-8)continue;
  const y=floorAt(profile,(x0+x1)/2,(z0+z1)/2),i=p.length/3;
  for(const [x,z] of [[x0,z0],[x0,z1],[x1,z1],[x1,z0]]){p.push(x,y,z);normals.push(0,1,0);uv.push(x/tile,-z/tile)}
  indices.push(i,i+1,i+2,i,i+2,i+3);
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeBoundingBox();return g;
}
