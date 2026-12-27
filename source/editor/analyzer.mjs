const types={5120:'8 bits',5121:'8 bits',5122:'16 bits',5123:'16 bits',5125:'32 bits',5126:'32 bits float'};
const arrays=x=>Array.isArray(x)?x:[];
const isEmbedded=u=>!u||u.startsWith('data:');
export async function readModel(file){
 if(file.name.toLowerCase().endsWith('.gltf'))return JSON.parse(await file.text());
 const hdr=new DataView(await file.slice(0,20).arrayBuffer());
 if(hdr.byteLength<20||hdr.getUint32(0,true)!==0x46546c67||hdr.getUint32(4,true)!==2||hdr.getUint32(8,true)!==file.size||hdr.getUint32(16,true)!==0x4e4f534a)throw Error('El archivo no es un GLB 2.0 válido.');
 const n=hdr.getUint32(12,true);if(n>file.size-20||n>25_000_000)throw Error('La cabecera JSON es demasiado grande o está dañada.');
 return JSON.parse(await file.slice(20,20+n).text());
}
export function inspectModel(doc,{name='Modelo',bytes=0,dependencies=[],collision=false}={}){
 if(doc?.asset?.version?.split('.')[0]!=='2')throw Error('El documento no es glTF 2.0.');
 const attrs={};let tris=0,vertices=0,nonTriangle=0;const access=arrays(doc.accessors);
 for(const mesh of arrays(doc.meshes))for(const p of arrays(mesh.primitives)){
   const count=access[p.indices??p.attributes?.POSITION]?.count||0;const mode=p.mode??4;
   if(mode===4)tris+=Math.floor(count/3);else if(mode===5||mode===6)tris+=Math.max(0,count-2);else nonTriangle++;
   vertices+=access[p.attributes?.POSITION]?.count||0;
   for(const [k,i] of Object.entries(p.attributes||{})){const x=types[access[i]?.componentType];if(x)(attrs[k]??=new Set()).add(x)}
 }
 const resources=[...arrays(doc.images),...arrays(doc.buffers)].filter(x=>!isEmbedded(x.uri));
 const supplied=dependencies.map(x=>typeof x==='string'?{name:x}:x);
 function found(uri){let u;try{u=decodeURIComponent(uri).replace(/\\/g,'/').replace(/^\.\//,'')}catch{return false}
   if(/^(https?:|file:)/i.test(u))return false;
   return supplied.some(f=>f.path===u||f.name===u||(!u.includes('/')&&f.name===u));}
 const missing=[...new Set(resources.filter(x=>!found(x.uri)).map(x=>x.uri))];
 const views=arrays(doc.bufferViews);
 const images=arrays(doc.images);let textureBytes=0,textureSizeKnown=true;
 for(const i of images){if(i.bufferView!==undefined)textureBytes+=views[i.bufferView]?.byteLength||0;else if(i.uri?.startsWith('data:'))textureBytes+=Math.floor((i.uri.split(',')[1]?.length||0)*.75);else{let f=supplied.find(f=>f.path===i.uri||f.name===i.uri);if(f&&Number.isFinite(f.size))textureBytes+=f.size;else textureSizeKnown=false}}
 return {name,bytes,tris,vertices,meshes:arrays(doc.meshes).length,materials:arrays(doc.materials).length,images:images.length,textureBytes:textureSizeKnown?textureBytes:null,attributes:Object.fromEntries(Object.entries(attrs).map(([k,v])=>[k,[...v].join(' / ')])),external:resources.length,missing,nonTriangle,extensions:arrays(doc.extensionsUsed),required:arrays(doc.extensionsRequired),lights:arrays(doc.extensions?.KHR_lights_punctual?.lights).length,collision};
}
export function recommend(report,kind,pilot=false){
 const nav=kind==='park'?{precision:45,height:.85,jump:.65,jumpEnabled:true,crouchEnabled:true}:kind==='interior'?{precision:100,height:1.6,jump:.3,jumpEnabled:false,crouchEnabled:true}:{precision:85,height:1.6,jump:.3,jumpEnabled:false,crouchEnabled:true};
 const look=pilot?{exposure:.8,light:1,reflection:3,shadow:false,shadowAmount:.7,ao:0,resolution:1,antialias:true,hdri:true,hdriRotation:0,lightMode:'original'}:{exposure:1,toneMapping:'neutral',light:1,reflection:1.5,shadow:false,shadowAmount:.7,ao:0,resolution:1,antialias:true,hdri:true,hdriRotation:0,lightMode:'neutral'};
 return {profile:pilot?'native':null,nav,look,notes:[
  report?.missing?.length?'Resolver los recursos externos antes de convertir.':'Conservar el modelo de origen y comparar con las referencias.',
  'Mantener los triángulos visuales; simplificar únicamente la colisión.',
  'Comprimir texturas sin reducir su resolución inicial; comprobar materiales.',
  report?.tris>1000000?'Malla de alta densidad: medir FPS y carga en ordenador y móvil antes de reducir polígonos.':'Medir carga y FPS reales, no estimar fluidez únicamente por peso.',
  kind==='park'?'Comprobar pasos, techos y saltos entre plataformas.':'Verificar escala, altura de cámara y accesos.',
 ]};
}
