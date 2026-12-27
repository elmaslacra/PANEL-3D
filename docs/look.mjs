export const ENVIRONMENT_DEFAULTS=Object.freeze({
 floor:Object.freeze({material:'solid',color:'#d6d6d6',reflection:.22,metalness:0,roughness:.74,tile:2}),
 walls:Object.freeze({material:'backdrop',color:'#d6d6d6',reflection:.15,metalness:0,roughness:.8,tile:2,height:4,margin:2})
});
const surfaceNumber=(raw,fallback,min,max)=>raw==null||!Number.isFinite(Number(raw))?fallback:Math.max(min,Math.min(max,Number(raw)));
const surfaceColor=(raw,fallback)=>typeof raw==='string'&&/^#[0-9a-f]{6}$/i.test(raw)?raw.toLowerCase():fallback;
export function normalizeEnvironment(raw={}){
 const surface=(data,defaults,choices)=>({
  material:choices.includes(data?.material)?data.material:defaults.material,
  color:surfaceColor(data?.color,defaults.color),
  reflection:surfaceNumber(data?.reflection,defaults.reflection,0,1),
  metalness:surfaceNumber(data?.metalness,defaults.metalness,0,1),
  roughness:surfaceNumber(data?.roughness,defaults.roughness,.05,1),
  tile:surfaceNumber(data?.tile,defaults.tile,.25,20)
 });
 return {floor:surface(raw?.floor,ENVIRONMENT_DEFAULTS.floor,['solid']),
 walls:{...surface(raw?.walls,ENVIRONMENT_DEFAULTS.walls,['backdrop','solid']),
 height:surfaceNumber(raw?.walls?.height,4,2,20),margin:surfaceNumber(raw?.walls?.margin,2,1,15)}};
}
export const LOOK_DEFAULTS=Object.freeze({exposure:.8,light:1,reflection:3,shadow:false,shadowAmount:.7,ao:0,resolution:1,antialias:true,hdri:true,hdriRotation:0,lightMode:'original',toneMapping:'aces',environment:ENVIRONMENT_DEFAULTS});
const limits={exposure:[.2,2],light:[0,3],reflection:[0,5],shadowAmount:[0,1],ao:[0,1],resolution:[.5,1.5],hdriRotation:[0,360]};
export function normalizeLook(raw={}){
 if(!raw||typeof raw!=='object')raw={};const x={...LOOK_DEFAULTS};for(const [k,[a,b]] of Object.entries(limits))if(raw[k]!==null&&raw[k]!==undefined&&Number.isFinite(Number(raw[k])))x[k]=Math.max(a,Math.min(b,Number(raw[k])));
 x.environment=normalizeEnvironment(raw.environment);
 if(['original','neutral'].includes(raw.lightMode))x.lightMode=raw.lightMode;
 if(['aces','neutral'].includes(raw.toneMapping))x.toneMapping=raw.toneMapping;
 for(const k of ['shadow','antialias','hdri'])if(typeof raw[k]==='boolean')x[k]=raw[k];return x;
}
export function configureLook(config,raw){
 const x=normalizeLook(raw);config.look=x;config.exposure=x.exposure;
 config.materialOverrides={...config.materialOverrides,envMapIntensity:x.reflection};
 config.renderQuality={...config.renderQuality,antialias:x.antialias};
 return config;
}
