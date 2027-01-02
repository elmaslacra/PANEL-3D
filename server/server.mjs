import {studioOptions} from '../source/viewer/studio.mjs';
import http from 'node:http';
import fs from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {Transform,Readable} from 'node:stream';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {normalizeExperience} from '../source/viewer/experience.mjs';
import {normalizeDelivery} from '../source/viewer/delivery-language.mjs';
import {configureGenericScene} from '../source/viewer/project-config.mjs';
import {configureLook} from '../source/viewer/look.mjs';
import {makeR2,r2Config} from './r2.mjs';
import {publishToR2,readR2Manifest,assetTypes} from './r2-delivery.mjs';
import {getLink,listLinks,publishCommercial,changeLink} from './publications.mjs';
import {validSlug} from '../worker/links.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dist=path.join(root,'dist'),data=path.resolve(process.env.FACTORY_DATA||path.join(root,'data'));
const token=process.env.ADMIN_TOKEN;if(!token||token.length<24)throw Error('Define ADMIN_TOKEN con al menos 24 caracteres aleatorios.');
const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT||8080),max=Number(process.env.MAX_UPLOAD_MB||300)*1024*1024;
const session=randomBytes(32).toString('hex'),jobs=new Map();
let r2=null,r2Error=null,cloudRequested=false;
try{const cfg=r2Config();cloudRequested=!!cfg;if(cfg)r2=makeR2(cfg);}catch(e){cloudRequested=true;r2Error=e.message}
const uploadDir=path.join(data,cloudRequested?'staging':'uploads');
const workerEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('R2_')&&k!=='ADMIN_TOKEN'));
for(const d of ['uploads','published','jobs','staging'])await fs.mkdir(path.join(data,d),{recursive:true});
const model=JSON.parse(await fs.readFile(path.join(dist,'viewer','scene.json'),'utf8'));
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.glb':'model/gltf-binary','.hdr':'application/octet-stream'};
const json=(res,x,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(x))};
const fail=(res,msg,status=400)=>json(res,{error:msg},status);
const id=()=>randomBytes(20).toString('hex'),valid=x=>/^[a-f0-9]{40}$/.test(x);
const safeEq=(a,b)=>{const a1=Buffer.from(a||''),b1=Buffer.from(b||'');return a1.length===b1.length&&timingSafeEqual(a1,b1)};
const auth=req=>safeEq((req.headers.cookie||'').match(/(?:^|; )factory_session=([a-f0-9]+)/)?.[1],session);
async function body(req,limit=250000){let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>limit)throw Error('Petición demasiado grande');chunks.push(chunk)}return Buffer.concat(chunks).toString('utf8')}
async function upload(req,target,limit=max){let size=0;const meter=new Transform({transform(chunk,_,cb){size+=chunk.length;if(size>limit)return cb(Error('Archivo demasiado grande'));cb(null,chunk)}});try{await pipeline(req,meter,createWriteStream(target,{flags:'wx'}));}catch(e){await fs.rm(target,{force:true});throw e}if(!size){await fs.rm(target,{force:true});throw Error('Archivo vacío')}}
async function file(res,p){try{const st=await fs.stat(p);if(!st.isFile())throw Error();res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream','Content-Length':st.size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});createReadStream(p).pipe(res)}catch{fail(res,'No encontrado',404)}}
const bounded=(n,d,a,b)=>Number.isFinite(+n)?Math.max(a,Math.min(b,+n)):d;
function configFor(input,assets,share){const v=structuredClone(model),p=input||{};v.title=String(p.title||'Recorrido 3D').slice(0,100);v.heading=v.title;v.enterLabel='Entrar al recorrido';v.description='Explora el espacio en primera persona.';v.navigationParameters=[];v.player.eyeHeight=bounded(p.height,1.6,.6,1.9);v.player.jumpHeight=p.jumpEnabled===false?0:bounded(p.jump,.65,0,.75);v.player.crouchEnabled=p.crouchEnabled!==false;v.collisionSettings.precision=bounded(p.precision,100,0,100);v.logoPlacement={x:bounded(p.placement?.x,50,4,96),y:bounded(p.placement?.y,10,4,96),size:bounded(p.placement?.size,15,5,40)};v.logoEnabled=p.logoEnabled!==false;v.logo='/api/public/'+share+'/logo';v.visual='/api/public/'+share+'/visual';v.collision='/api/public/'+share+'/collision';v.environment='/api/public/'+share+'/environment';v.ground.texture=null;if(assets.visual){configureGenericScene(v);v.logo=p.logo?'/api/public/'+share+'/logo':null;v.logoEnabled=!!p.logo&&p.logoEnabled!==false}Object.assign(v,normalizeDelivery(p));
if(p.studio)v.studio=studioOptions(p.studio);
if(typeof p.cover==='string'&&p.cover.length<300000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.cover))v.cover=p.cover;
v.experience=normalizeExperience(p.experience);if(p.look)configureLook(v,p.look);v.surfaceTextures=Object.fromEntries(['floor','walls'].filter(k=>assets[k+'Texture']).map(k=>[k,'/api/public/'+share+'/'+k+'Texture']));return v}
async function readManifest(share){
 try{return JSON.parse(await fs.readFile(path.join(data,'published',share+'.json'),'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
 return r2?readR2Manifest(r2,share):null;
}
async function cloudAsset(res,meta,share,role){
 const key=meta.objects[role];if(!key)return fail(res,'Recurso no disponible',404);
 const ext=path.extname(key);
 if(!assetTypes[ext]||key!=='projects/'+share+'/'+role+ext)return fail(res,'Recurso inválido',404);
 const response=await r2.get(key);if(!response)return fail(res,'Recurso no disponible',404);
 const headers={'Content-Type':assetTypes[ext],'Cache-Control':'private, max-age=3600','X-Content-Type-Options':'nosniff'};
 const length=response.headers.get('content-length');if(length)headers['Content-Length']=length;
 res.writeHead(200,headers);await pipeline(Readable.fromWeb(response.body),res);
}
const loginPage=(invalid=false)=>`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Acceso privado · INMERSIA</title><style>
:root{font:15px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#191919;background:#fafafa;color-scheme:light}
*{box-sizing:border-box}body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:20px}
.card{width:min(100%,382px);background:#fff;border:1px solid #e6e6e6;border-radius:16px;padding:40px 32px 32px;box-shadow:0 6px 24px #00000005;text-align:center}
.brand{margin-bottom:32px}.brand h1{font-size:22px;letter-spacing:.065em;line-height:1.2;font-weight:750;margin:0 0 6px}
.brand p{margin:0;color:#666;font-size:14px}label{display:block;font-size:13px;font-weight:600}
input,button{display:block;width:100%;height:44px;padding:0 14px;border:1px solid #d6d6d6;border-radius:8px;font:inherit;text-align:center;transition:border-color 150ms ease,background-color 150ms ease,transform 160ms cubic-bezier(.23,1,.32,1)}
input{margin:9px 0 16px;color:#161616;background:#fff;font-size:14px}input::placeholder{color:#717171}input:focus{border-color:#292929;outline:3px solid #ededed}
button{color:white;background:#181818;border-color:transparent;font-size:14px;font-weight:600;cursor:pointer}button:focus-visible{outline:2px solid #333;outline-offset:3px}
@media(hover:hover) and (pointer:fine){button:hover{background:#323232}}
@media(prefers-reduced-motion:no-preference){button:active:not(:focus-visible){transform:scale(.97)}}
.error{font-size:13px;background:#f3f3f3;font-weight:500;margin:0 0 20px;padding:10px;border-radius:7px;overflow-wrap:anywhere}
@media(max-width:480px){.card{padding:32px 20px 24px}input{font-size:16px}}
</style></head><body><form class="card" method="post" action="/login"><div class="brand"><h1>INMERSIA</h1><p>Estudio privado</p></div>${invalid?'<p role="alert" class="error">La clave no es correcta. Inténtalo otra vez.</p>':''}<label for="token">Clave privada</label><input id="token" type="password" name="token" autocomplete="current-password" placeholder="Introduce tu clave" required autofocus><button type="submit">Entrar</button></form></body></html>`;
let converting=false,inspecting=false;
const server=http.createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost'),p=decodeURIComponent(u.pathname);const method=req.method;
 if(method==='POST'&&p==='/login'){const input=new URLSearchParams(await body(req,4096));if(!safeEq(input.get('token'),token)){res.writeHead(403,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(loginPage(true))}res.writeHead(303,{'Set-Cookie':'factory_session='+session+'; HttpOnly; SameSite=Strict; Path=/'+(process.env.HTTPS==='1'?'; Secure':''),'Location':'/'});return res.end()}
 // Public delivery routes expose only frozen configuration and approved assets.
 const match=p.match(/^\/api\/public\/([a-f0-9]{40})\/(config|visual|collision|logo|environment|ground|floorTexture|wallsTexture)$/);
 if(match&&method==='GET'){const meta=await readManifest(match[1]);if(!meta)return fail(res,'Entrega no encontrada',404);const k=match[2];if(k==='config')return json(res,meta.config);if(k==='logo'&&meta.logo){const m=meta.logo.match(/^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/);if(!m)return fail(res,'Logo inválido');res.writeHead(200,{'Content-Type':'image/'+m[1],'Cache-Control':'no-store'});return res.end(Buffer.from(m[2],'base64'))}
 if(meta.objects&&k!=='environment')return await cloudAsset(res,meta,match[1],k);
 const localAssets=meta.assets||{};const paths={visual:localAssets.visual?path.join(data,'uploads',localAssets.visual):null,collision:localAssets.collision?path.join(data,'uploads',localAssets.collision):null,environment:path.join(dist,'viewer',model.environment),floorTexture:localAssets.floorTexture?path.join(data,'uploads',localAssets.floorTexture):null,wallsTexture:localAssets.wallsTexture?path.join(data,'uploads',localAssets.wallsTexture):null};return paths[k]?file(res,paths[k]):fail(res,'Recurso no disponible',404)}
 const delivery=p.match(/^\/r\/([a-f0-9]{40})\/?$/);if(method==='GET'&&delivery){const meta=await readManifest(delivery[1]);if(!meta)return fail(res,'Entrega no encontrada',404);res.writeHead(302,{Location:'/viewer/?published='+delivery[1]+'&lang='+normalizeDelivery(meta.config).language});return res.end()}
 // Shared viewer shell and JS/CSS are public; bundled GLBs and editor are not.
 if(method==='GET'&&(/^\/viewer\/(?:index\.html|index\.css|assets\/index-[A-Za-z0-9_-]+\.js)?$/.test(p))){return file(res,path.join(dist,p==='\/viewer/'?'viewer/index.html':p.slice(1)))}
 if(!auth(req)){if(p.startsWith('/api/'))return fail(res,'Inicia sesión',401);res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(loginPage())}
 if(method==='POST'&&req.headers.origin){const expected=(process.env.PUBLIC_ORIGIN||'http://'+req.headers.host).replace(/\/$/,'');if(req.headers.origin!==expected)return fail(res,'Origen no autorizado',403)}
 // Private local files. Names supplied by the editor never become filesystem paths.
 if(p.startsWith('/api/studio/')){
  const match=p.match(/^\/api\/studio\/(projects|clients|templates|assets)(?:\/([a-f0-9]{40}))?$/);
  if(!match)return fail(res,'Ruta no válida',404);
  const [,kind,key]=match,dir=path.join(data,'studio',kind);
  await fs.mkdir(dir,{recursive:true});
  if(kind==='assets'){
   if(method==='POST'&&!key){
    const ref=id();await upload(req,path.join(dir,ref));return json(res,{ref});
   }
   if(method==='GET'&&key)return file(res,path.join(dir,key));
  } else {
   const read=async ref=>JSON.parse(await fs.readFile(path.join(dir,ref+'.json'),'utf8'));
   if(method==='GET'&&!key){
    const items=[];
    for(const name of await fs.readdir(dir)){
     if(!/^[a-f0-9]{40}\.json$/.test(name))continue;
     const row=await read(name.slice(0,-5));
     const {id,title,client,updated,template}=row;
     items.push(kind==='projects'?{id,title,client,updated,template}:row);
    }
    return json(res,items.sort((a,b)=>b.updated-a.updated));
   }
   if(method==='GET'&&key)return json(res,await read(key));
   if(method==='POST'){
    const row=JSON.parse(await body(req,2500000));
    if(!row||typeof row.title!=='string'||!row.title.trim())return fail(res,'Falta el nombre');
    if(key){
     const old=await read(key);
     if(row.updated!==old.updated)return fail(res,'Hay una versión más reciente. Abre el proyecto de nuevo.',409);
    }
    row.id=key||id();row.updated=Date.now();
    const tmp=path.join(dir,id()+'.tmp');
    await fs.writeFile(tmp,JSON.stringify(row),{flag:'wx'});
    await fs.rename(tmp,path.join(dir,row.id+'.json'));
    return json(res,{id:row.id,updated:row.updated});
   }
  }
  return fail(res,'Operación no disponible',405);
 }
 if(method==='GET'&&p==='/api/status')return json(res,{server:true,storage:cloudRequested?'r2':'local',r2Configured:!!r2});
 if(method==='GET'&&p==='/api/r2/status'){if(!r2)return json(res,{connected:false,message:r2Error||'Cloudflare sin configurar'});try{await r2.check();return json(res,{connected:true,message:'Cloudflare R2 conectado'})}catch(e){return json(res,{connected:false,message:e.message})}}
 const kit=p.match(/^\/api\/publications\/([a-z0-9-]+)\/kit$/);
 if(method==='GET'&&kit&&r2){
  const current=await getLink(r2,kit[1]);
  if(current?.link.status!=='active')return fail(res,'Publicación inactiva',404);
  const meta=await readR2Manifest(r2,current.link.current);
  if(!meta)return fail(res,'Versión no disponible',404);
  const {title,language,studio,cover,player}=meta.config;
  return json(res,{title,language,studio,cover,jumpEnabled:player?.jumpHeight>0,crouchEnabled:player?.crouchEnabled});
 }
 if(p==='/api/publications'&&method==='GET'){if(!r2)return fail(res,'Cloudflare no configurado',503);return json(res,{items:await listLinks(r2)})}
 if(p==='/api/publications/check'&&method==='GET'){if(!r2)return fail(res,'Cloudflare no configurado',503);const slug=u.searchParams.get('slug');if(!validSlug(slug))return fail(res,'Nombre de enlace inválido');return json(res,{available:!(await getLink(r2,slug))})}
 const manage=p.match(/^\/api\/publications\/([a-z0-9-]+)$/);
 if(manage&&method==='POST'){if(!r2)return fail(res,'Cloudflare no configurado',503);const input=JSON.parse(await body(req,4000));return json(res,await changeLink(r2,manage[1],input.action,input.version))}
 if(method==='POST'&&p==='/api/upload'){const name=String(u.searchParams.get('name')||'');if(!name.toLowerCase().endsWith('.glb'))return fail(res,'Solo GLB');const key=id()+'.glb',dest=path.join(uploadDir,key);await upload(req,dest);const f=await fs.open(dest);const b=Buffer.alloc(4);await f.read(b,0,4,0);await f.close();if(b.toString()!=='glTF'){await fs.rm(dest);return fail(res,'No es un GLB válido')}return json(res,{key})}
 if(method==='POST'&&p==='/api/upload-texture'){
  const name=String(u.searchParams.get('name')||''),ext=path.extname(name).toLowerCase().replace(/^\.jpeg$/,'.jpg');
  if(!['.jpg','.png','.webp'].includes(ext))return fail(res,'Solo JPG, PNG o WebP');
  const key=id()+ext,dest=path.join(uploadDir,key);
  await upload(req,dest,32*1024*1024);
  const buffer=Buffer.alloc(12),f=await fs.open(dest);try{await f.read(buffer,0,12,0)}finally{await f.close()}
  const validImage=ext==='.png'?buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):ext==='.jpg'?buffer[0]===255&&buffer[1]===216&&buffer[2]===255:buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP';
  if(!validImage){await fs.rm(dest,{force:true});return fail(res,'Imagen inválida')}
  return json(res,{key})
 }
 if(method==='POST'&&p==='/api/publish'){if(cloudRequested&&!r2)return fail(res,r2Error||'Cloudflare no configurado',503);const input=JSON.parse(await body(req,800000));const supplied=input.assets||{},assets=Object.fromEntries(['visual','collision','floorTexture','wallsTexture'].filter(k=>supplied[k]).map(k=>[k,supplied[k]]));if(!assets.visual||!assets.collision)return fail(res,'Selecciona ambos GLB');for(const k of ['visual','collision'])if(assets[k]){if(!/^[a-f0-9]{40}\.glb$/.test(assets[k]))return fail(res,'Archivo inválido');await fs.access(path.join(uploadDir,assets[k]))}for(const k of ['floorTexture','wallsTexture'])if(assets[k]){if(typeof assets[k]!=='string'||!(/^[a-f0-9]{40}\.(?:jpg|png|webp)$/).test(assets[k]))return fail(res,'Textura inválida');await fs.access(path.join(uploadDir,assets[k]))}const share=id();let logo=input.config?.logo;if(logo&&!/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo))return fail(res,'Logo inválido');const meta={config:configFor(input.config,assets,share),assets,profile:input.config?.profile,logo};if(r2&&input.publication){const publication=await publishCommercial(r2,share,meta,uploadDir,input.publication);return json(res,{url:publication.url,storage:'r2',publication})}if(r2)await publishToR2(r2,share,meta,uploadDir);else await fs.writeFile(path.join(data,'published',share+'.json'),JSON.stringify(meta),{flag:'wx'});return json(res,{url:'/r/'+share,storage:r2?'r2':'local'})}
 if(method==='POST'&&p==='/api/analyze-blend'){
  if(inspecting||converting)return fail(res,'Hay un trabajo de Blender en curso',409);
  const name=String(u.searchParams.get('name')||'');if(!name.toLowerCase().endsWith('.blend'))return fail(res,'Solo .blend');
  inspecting=true;const work=await fs.mkdtemp(path.join(data,'jobs','inspection-'));const input=path.join(work,'input.blend'),output=path.join(work,'report.json');
  try{await upload(req,input);const st=await fs.stat(input);await new Promise((resolve,reject)=>{const proc=spawn(process.env.BLENDER||'blender',['-b','--disable-autoexec','--python-exit-code','1','--python',path.join(root,'pipeline/scripts/inspect_blend.py'),'--',input,output],{stdio:'ignore',env:workerEnv});const timer=setTimeout(()=>{proc.kill('SIGKILL');reject(Error('El análisis de Blender excedió el tiempo máximo'))},120000);proc.once('error',e=>{clearTimeout(timer);reject(e)});proc.once('close',code=>{clearTimeout(timer);code===0?resolve():reject(Error('Blender no pudo inspeccionar el proyecto'))})});const report=JSON.parse(await fs.readFile(output,'utf8'));return json(res,{...report,name,bytes:st.size});}
  finally{inspecting=false;await fs.rm(work,{recursive:true,force:true})}
 }
 if(method==='POST'&&p==='/api/convert'){if(converting||inspecting)return fail(res,'Ya hay un trabajo en curso',409);const ext=path.extname(u.searchParams.get('name')||'').toLowerCase();if(!['.blend','.glb'].includes(ext))return fail(res,'Formato no admitido');converting=true;const job=id(),work=path.join(data,'jobs',job);await fs.mkdir(work);const source=path.join(work,'input'+ext);try{await upload(req,source)}catch(e){converting=false;throw e}jobs.set(job,{status:'running'});const proc=spawn(process.env.PYTHON||'python',['scripts/produce.py','--source',source,'--out',path.join(work,'out'),'--visual-profile','native-position','--blender',process.env.BLENDER||'blender'],{cwd:path.join(root,'pipeline'),stdio:['ignore','pipe','pipe'],env:workerEnv});const log=createWriteStream(path.join(work,'process.log'));proc.stdout.pipe(log,{end:false});proc.stderr.pipe(log,{end:false});proc.once('error',e=>{converting=false;jobs.set(job,{status:'error',error:e.message});log.end()});proc.once('close',code=>{converting=false;log.end();jobs.set(job,code===0?{status:'done'}:{status:'error',error:'Conversión fallida. Comprueba Blender, Python y dependencias del pipeline.'})});return json(res,{id:job})}
 const job=p.match(/^\/api\/job\/([a-f0-9]{40})(?:\/(visual|collision))?$/);if(method==='GET'&&job){const j=jobs.get(job[1]);if(!j)return fail(res,'Trabajo no encontrado',404);if(!job[2])return json(res,j);if(j.status!=='done')return fail(res,'Trabajo no terminado',409);return file(res,path.join(data,'jobs',job[1],'out','03_export',job[2]==='visual'?'scene.glb':'collision.glb'))}
 if(method==='GET'){const target=path.resolve(dist,p==='/'?'index.html':p.slice(1));if(!target.startsWith(dist+path.sep))return fail(res,'No autorizado',403);return file(res,target)}
 return fail(res,'No encontrado',404)
}catch(e){if(!res.headersSent)fail(res,e.message||'Error',[400,404,409,503].includes(e.status)?e.status:500);else res.end()}});
server.listen(port,host,()=>console.log('INMERSIA: http://'+host+':'+port));

