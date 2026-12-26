const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const number=(v,d,min,max)=>v==null||!Number.isFinite(Number(v))?d:clamp(Number(v),min,max);
export const EXPERIENCE_DEFAULTS=Object.freeze({walkMargin:4.5,pauseOrbit:true,mobileLogoScale:165});
export function normalizeExperience(raw={}){
 return {walkMargin:number(raw?.walkMargin,4.5,1,15),pauseOrbit:raw?.pauseOrbit!==false,mobileLogoScale:number(raw?.mobileLogoScale,165,80,240)};
}
const dirs={ArrowUp:['z',1],ArrowDown:['z',-1],ArrowLeft:['x',-1],ArrowRight:['x',1]};
// Opposite inputs replace rather than queue each other, even with two fingers.
export class DirectionInput{
 constructor(){this.active=new Map();}
 press(id,direction){
  this.release(id);
  const axis=dirs[direction]?.[0];if(!axis)return;
  for(const [key,value] of this.active)if(dirs[value][0]===axis&&value!==direction)this.active.delete(key);
  this.active.set(id,direction);
 }
 release(id){this.active.delete(id)}
 clear(){this.active.clear()}
 axis(axis){let value=0;for(const direction of this.active.values())if(dirs[direction][0]===axis)value=dirs[direction][1];return value}
 has(direction){return [...this.active.values()].includes(direction)}
}
export function walkArea(bounds,margin=4.5,floorSize=60){
 const x=(bounds.min.x+bounds.max.x)/2,z=(bounds.min.z+bounds.max.z)/2;
 const radius=Math.max(2,Math.hypot((bounds.max.x-bounds.min.x)/2,(bounds.max.z-bounds.min.z)/2)+margin);
 // The circular boundary must also stay away from the floor's physical edge.
 return {x,z,radius,edge:Math.max(1,floorSize/2-2)};
}
export function limitPoint(x,z,area){
 if(!area)return {x,z};
 const dx=x-area.x,dz=z-area.z,distance=Math.hypot(dx,dz);
 if(distance>area.radius){x=area.x+dx/distance*area.radius;z=area.z+dz/distance*area.radius;}
 return {x:clamp(x,-area.edge,area.edge),z:clamp(z,-area.edge,area.edge)};
}
export function withinArea(x,z,area,eps=1e-5){
 if(!area)return true;
 return Math.hypot(x-area.x,z-area.z)<=area.radius+eps&&Math.abs(x)<=area.edge+eps&&Math.abs(z)<=area.edge+eps;
}
// 4 different oblique shots, slow orbit in each, with a smooth transition
// between angles. Frame from the bounding sphere and viewport aspect.
export function dronePose(bounds,time,aspect=1,fov=56){
 const mid={x:(bounds.min.x+bounds.max.x)/2,y:(bounds.min.y+bounds.max.y)/2,z:(bounds.min.z+bounds.max.z)/2};
 const radius=Math.max(1,Math.hypot(bounds.max.x-bounds.min.x,bounds.max.y-bounds.min.y,bounds.max.z-bounds.min.z)/2);
 const shotLength=19,shot=Math.floor(Math.max(0,time)/shotLength),phase=Math.max(0,time)%shotLength;
 const views=[{angle:.65,elev:.44},{angle:2.2,elev:.55},{angle:3.85,elev:.38},{angle:5.25,elev:.60}];
 const from=views[shot%4],to=views[(shot+1)%4],t=clamp((phase-15)/4,0,1),smooth=t*t*(3-2*t);
 const end=to.angle<=from.angle?to.angle+Math.PI*2:to.angle;
 const angle=(from.angle+Math.min(phase,15)*.024)*(1-smooth)+end*smooth;
 const elevation=from.elev+(to.elev-from.elev)*smooth;
 const v=fov*Math.PI/360,h=Math.atan(Math.tan(v)*Math.max(.25,aspect)),distance=radius/Math.sin(Math.min(v,h))*1.12;
 return {x:mid.x+Math.cos(angle)*Math.cos(elevation)*distance,y:mid.y+Math.sin(elevation)*distance,z:mid.z+Math.sin(angle)*Math.cos(elevation)*distance,target:mid};
}
export function logoLayout(viewWidth,viewHeight,size,scale,mobile){
 const fraction=clamp(size,5,40)/100*(mobile?scale/100:1);
 return Math.min(viewWidth*.60,Math.max(mobile?Math.min(84,viewWidth*.24):48,viewWidth*fraction),mobile?200:420,viewHeight*1.25);
}

// A manual orbit is an offset from the independent cinematic camera.
// Return to the exact interrupted shot before continuing its automatic motion.
export class PanoramaMotion {
 constructor(){this.reset()}
 reset(){this.time=0;this.yaw=0;this.pitch=0;this.zoom=1;this.points=new Map();this.idle=0}
 get pointer(){return this.points.keys().next().value??null}
 has(id){return this.points.has(id)}
 begin(id,x,y,multi=false){
  if(this.has(id)||this.points.size>=2||(!multi&&this.points.size))return false;
  this.points.set(id,{x,y});this.idle=0;return true;
 }
 zoomBy(factor){
  if(!Number.isFinite(factor)||factor<=0)return;
  // 1 = original framing. 2.6x is a detail view; no collision or clipping
  // from moving the camera inside a customer's mesh.
  this.zoom=clamp(this.zoom*factor,1,2.6);this.idle=0;
 }
 move(id,x,y){
  const old=this.points.get(id);if(!old)return false;
  if(this.points.size===2){
   const other=[...this.points.entries()].find(([key])=>key!==id)[1];
   const before=Math.hypot(old.x-other.x,old.y-other.y),after=Math.hypot(x-other.x,y-other.y);
   if(before>8&&after>8)this.zoomBy(after/before);
  }else{
   this.yaw=((this.yaw+(x-old.x)*.006+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;
   this.pitch=clamp(this.pitch-(y-old.y)*.005,-.7,.95);
  }
  this.points.set(id,{x,y});return true;
 }
 end(id){if(this.points.delete(id))this.idle=0}
 cancel(){if(this.points.size){this.points.clear();this.idle=0}}
 update(delta,automatic=true,reduced=false){
  if(this.points.size)return;
  if(Math.abs(this.yaw)+Math.abs(this.pitch)+Math.abs(this.zoom-1)>.002){
   this.idle+=delta;
   if(this.idle>=2.8){const factor=Math.exp(-delta*3.4);this.yaw*=factor;this.pitch*=factor;this.zoom=1+(this.zoom-1)*factor}
  }else{this.yaw=0;this.pitch=0;this.zoom=1;if(automatic&&!reduced)this.time+=delta}
 }
 pose(bounds,aspect,fov){
  const p=dronePose(bounds,this.time,aspect,fov);
  if(!this.yaw&&!this.pitch)return p;
  const dx=p.x-p.target.x,dy=p.y-p.target.y,dz=p.z-p.target.z,r=Math.hypot(dx,dy,dz);
  const a=Math.atan2(dz,dx)+this.yaw,e=clamp(Math.asin(dy/r)+this.pitch,.10,1.38);
  return {...p,x:p.target.x+r*Math.cos(e)*Math.cos(a),y:p.target.y+r*Math.sin(e),z:p.target.z+r*Math.cos(e)*Math.sin(a)};
 }
}
