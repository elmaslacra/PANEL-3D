export const LOOK_DEFAULTS=Object.freeze({exposure:.8,light:1,reflection:3,shadow:false,shadowAmount:.7,ao:0,resolution:1,antialias:true,hdri:true,hdriRotation:0,lightMode:'original'});
const limits={exposure:[.2,2],light:[0,3],reflection:[0,5],shadowAmount:[0,1],ao:[0,1],resolution:[.5,1.5],hdriRotation:[0,360]};
export function normalizeLook(raw={}){
 if(!raw||typeof raw!=='object')raw={};const x={...LOOK_DEFAULTS};for(const [k,[a,b]] of Object.entries(limits))if(raw[k]!==null&&raw[k]!==undefined&&Number.isFinite(Number(raw[k])))x[k]=Math.max(a,Math.min(b,Number(raw[k])));
 if(['original','neutral'].includes(raw.lightMode))x.lightMode=raw.lightMode;
 for(const k of ['shadow','antialias','hdri'])if(typeof raw[k]==='boolean')x[k]=raw[k];return x;
}
export function configureLook(config,raw){
 const x=normalizeLook(raw);config.look=x;config.exposure=x.exposure;
 config.materialOverrides={...config.materialOverrides,envMapIntensity:x.reflection};
 config.renderQuality={...config.renderQuality,antialias:x.antialias};
 return config;
}
