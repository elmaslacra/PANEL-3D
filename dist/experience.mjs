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
