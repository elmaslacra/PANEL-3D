import * as THREE from 'three';
import {floorAt} from './studio-ground.mjs';
import {Octree} from 'three/addons/math/Octree.js';
import {Capsule} from 'three/addons/math/Capsule.js';

// Separate structural collisions from small details, based on welded connected components.
// The rendered GLB remains unchanged. This classifier is project-specific and configurable.
export class AdaptiveCollisionWorld extends Octree {
  constructor(settings={}) {
    super();
    this.settings=settings;
    this.precision=settings.precision??100;
    this.floorY=settings.floorY??0;
    this.floorSize=settings.floorSize??60;
    // Keep broad triangles from exploding into excessively deep trees.
    this.maxLevel=8;
    this.trianglesPerLeaf=24;
    this.stats={components:0,triangles:0,detail:{},thresholds:{},protectedSurfaces:0};
  }
  fromModel(root) {
    root.updateWorldMatrix(true,true);
    root.traverse(obj=>{
      if(!obj.isMesh)return;
      const g=obj.geometry;const pos=g.getAttribute('position');const idx=g.index;
      const points=Array.from({length:pos.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(pos,i).applyMatrix4(obj.matrixWorld));
      const parent=Int32Array.from(points,(_,i)=>i);
      const find=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i};
      const union=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent[b]=a;};
      const welded=new Map();
      for(let i=0;i<points.length;i++){
        const p=points[i],key=[p.x,p.y,p.z].map(x=>Math.round(x/0.0001)).join(',');
        if(welded.has(key))union(i,welded.get(key));else welded.set(key,i);
      }
      const n=idx?idx.count:pos.count;const vi=i=>idx?idx.getX(i):i;
      for(let i=0;i+2<n;i+=3){union(vi(i),vi(i+1));union(vi(i),vi(i+2))}
      const components=new Map();
      points.forEach((v,i)=>{const k=find(i);if(!components.has(k))components.set(k,new THREE.Box3());components.get(k).expandByPoint(v);});
      const tags=new Map();
      for(const [k,b] of components){
        const d=b.getSize(new THREE.Vector3()),dims=[d.x,d.y,d.z].sort((a,b)=>a-b);
        let tag=0,name='structure';
        // Horizontal flat platforms continue to collide, even in relaxed mode.
        const platform=d.y<.09 && d.x>.2 && d.z>.2;
        if(!platform && this.settings.filterDetails){
          if(dims[2] <= (this.settings.compactDetailSize??.4)){tag=85;name='compact detail';}
          else if(d.y <= (this.settings.paddedRailThickness??.22) && dims[1] <= (this.settings.paddedRailThickness??.22)){tag=60;name='padded horizontal rail';}
          else if(dims[1] <= (this.settings.thinDetailSize??.11)){tag=25;name='thin vertical detail';}
        }
        tags.set(k,tag);this.stats.components++;this.stats.detail[name]=(this.stats.detail[name]??0)+1;
      }
      for(let i=0;i+2<n;i+=3){
        const a=vi(i),b=vi(i+1),c=vi(i+2);
        const t=new THREE.Triangle(points[a],points[b],points[c]);
        if(t.getArea()<1e-10)continue;
        t.detailThreshold=tags.get(find(a))??0;
        // Two-sided structural surfaces are independent of the detail slider.
        const normal=t.getNormal(new THREE.Vector3());
        if(this.settings.protectPlatforms!==false && t.detailThreshold===0 && Math.abs(normal.y)>.85){
          t.protectedPlane=t.getPlane(new THREE.Plane());
          t.reverse=new THREE.Triangle(t.c,t.b,t.a);
          this.stats.protectedSurfaces++;
        }
        this.stats.thresholds[t.detailThreshold]=(this.stats.thresholds[t.detailThreshold]??0)+1;
        this.stats.triangles++;this.addTriangle(t);
      }
    });
    this.build();return this;
  }
  // Same capsule solver as Octree, but conditionally ignores detail components.
  capsuleIntersect(body,reference=body) {
    const probe=body.clone(), start=probe.getCenter(new THREE.Vector3()),triangles=[];
    const previousCenter=reference.getCenter(new THREE.Vector3());
    this.getCapsuleTriangles(probe,triangles);
    for(const t of triangles){
      if(t.detailThreshold>this.precision)continue;
      // A platform must push away from the side the capsule came from, not
      // eject the head through its top face when approached from below.
      const surface=t.protectedPlane&&t.protectedPlane.distanceToPoint(previousCenter)<0?t.reverse:t;
      const hit=this.triangleCapsuleIntersect(probe,surface);
      if(hit&&Number.isFinite(hit.depth)&&hit.depth>0)probe.translate(hit.normal.multiplyScalar(hit.depth));
    }
    const minY=Math.min(probe.start.y,probe.end.y)-probe.radius;
    const floorDist=floorAt(this.floorProfile,probe.start.x,probe.start.z,this.floorY)-minY;
    if(floorDist>0 && Math.abs(probe.start.x)<=this.floorSize/2 && Math.abs(probe.start.z)<=this.floorSize/2)probe.translate(new THREE.Vector3(0,floorDist,0));
    const delta=probe.getCenter(new THREE.Vector3()).sub(start),depth=delta.length();
    return depth>1e-7?{normal:delta.normalize(),depth}:false;
  }
  rayIntersect(ray){
    const triangles=[];this.getRayTriangles(ray,triangles);
    let hit=false;
    const point=new THREE.Vector3();
    for(const t of triangles){
      if(t.detailThreshold>this.precision)continue;
      if(!ray.intersectTriangle(t.a,t.b,t.c,true,point))continue;
      const distance=point.distanceTo(ray.origin);
      if(!hit||distance<hit.distance)hit={distance,position:point.clone(),triangle:t};
    }
    if(ray.direction.y<0){
      const levels=[...new Set([this.floorY,...(this.floorProfile?.regions??[]).map(r=>r.y)])];
      for(const y of levels){
        const t=(y-ray.origin.y)/ray.direction.y;
        if(t<=0||(hit&&t>=hit.distance))continue;
        const p=ray.at(t,new THREE.Vector3());
        if(Math.abs(p.x)<=this.floorSize/2&&Math.abs(p.z)<=this.floorSize/2&&Math.abs(floorAt(this.floorProfile,p.x,p.z,this.floorY)-y)<1e-6)hit={distance:t,position:p};
      }
    }return hit;
  }
}
export function radiusFor(precision,settings){return THREE.MathUtils.lerp(settings.minRadius??.07,settings.radius??.16,precision/100);}
export function headroomFor(precision,settings){
  const clearance=THREE.MathUtils.lerp(settings.relaxedHeadroom??.025,settings.strictHeadroom??.12,precision/100);
  return settings.protectPlatforms===false?clearance:Math.max(settings.minProtectedHeadroom??.025,clearance);
}
export function makePlayer(feet,height,precision,settings){
  const r=radiusFor(precision,settings),top=height+headroomFor(precision,settings);
  return new Capsule(feet.clone().add(new THREE.Vector3(0,r+.015,0)),feet.clone().add(new THREE.Vector3(0,Math.max(r+.015,top-r),0)),r);
}
export function cameraY(body,height,precision,settings){return body.end.y+body.radius-headroomFor(precision,settings);}

// Collision response and small-step assistance; never disables the ground plane.
export function resolveMovement(world,body,motion,verticalSpeed,precision,settings){
  const before=body.clone();
  function solve(){
    for(let i=0;i<4;i++){
      const hit=world.capsuleIntersect(body,before);
      if(!hit)break;
      body.translate(hit.normal.clone().multiplyScalar(hit.depth));
      if(hit.normal.y>.5&&verticalSpeed<0)verticalSpeed=0;
      if(hit.normal.y<-.35&&verticalSpeed>0)verticalSpeed=0;
    }
  }
  body.translate(motion);
  solve();
  const dist=Math.hypot(motion.x,motion.z);
  const projected=dist>0?((body.end.x-before.end.x)*motion.x+(body.end.z-before.end.z)*motion.z)/dist:0;
  if(dist>1e-5 && projected<dist*.55 && verticalSpeed<=0.01){
    const maxStep=THREE.MathUtils.lerp(settings.maxStep??.14,0,precision/100);
    // Only attempt a short step when feet are close to a surface; do not jump up walls.
    const feet=before.start.y-before.radius;
    const support=world.rayIntersect(new THREE.Ray(new THREE.Vector3(before.start.x,feet+.07,before.start.z),new THREE.Vector3(0,-1,0)));
    if(support&&Math.abs(feet-support.position.y)<.13){
      for(const lift of [maxStep*.55,maxStep]){
        if(lift<.015)continue;
        const candidate=before.clone().translate(new THREE.Vector3(motion.x,lift,motion.z));
        const hit=world.capsuleIntersect(candidate,before);
        if(!hit||hit.depth<.008){body.copy(candidate);verticalSpeed=0;break;}
      }
    }
  }
  return verticalSpeed;
}


// A jump can start only on a collision surface, never in mid-air.
export function isGrounded(world,body,tolerance=.065){
  const feet=body.start.y-body.radius;
  const r=body.radius*.55;
  for(const [x,z] of [[0,0],[r,0],[-r,0],[0,r],[0,-r]]){
    const hit=world.rayIntersect(new THREE.Ray(new THREE.Vector3(body.start.x+x,feet+.025,body.start.z+z),new THREE.Vector3(0,-1,0)));
    if(hit&&feet-hit.position.y<=tolerance&&feet-hit.position.y>=-.025)return true;
  }
  return false;
}
export function jumpVelocity(height,gravity=9.81){
  return Math.sqrt(2*gravity*Math.max(0,height));
}
