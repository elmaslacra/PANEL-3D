import http from 'node:http';
import fs from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {normalizeExperience} from '../source/viewer/experience.mjs';
import {normalizeDelivery} from '../source/viewer/delivery-language.mjs';
import {configureGenericScene} from '../source/viewer/project-config.mjs';
import {configureLook} from '../source/viewer/look.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dist=path.join(root,'dist'),data=path.resolve(process.env.FACTORY_DATA||path.join(root,'data'));
const token=process.env.ADMIN_TOKEN;if(!token||token.length<24)throw Error('Define ADMIN_TOKEN con al menos 24 caracteres aleatorios.');
const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT||8080),max=Number(process.env.MAX_UPLOAD_MB||300)*1024*1024;
const session=randomBytes(32).toString('hex'),jobs=new Map();
for(const d of ['uploads','published','jobs'])await fs.mkdir(path.join(data,d),{recursive:true});
const model=JSON.parse(await fs.readFile(path.join(dist,'viewer','scene.json'),'utf8'));
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.glb':'model/gltf-binary','.hdr':'application/octet-stream'};
const json=(res,x,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(x))};
const fail=(res,msg,status=400)=>json(res,{error:msg},status);
const id=()=>randomBytes(20).toString('hex'),valid=x=>/^[a-f0-9]{40}$/.test(x);
const safeEq=(a,b)=>{const a1=Buffer.from(a||''),b1=Buffer.from(b||'');return a1.length===b1.length&&timingSafeEqual(a1,b1)};
const auth=req=>safeEq((req.headers.cookie||'').match(/(?:^|; )factory_session=([a-f0-9]+)/)?.[1],session);
async function body(req,limit=250000){let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>limit)throw Error('Petición demasiado grande');chunks.push(chunk)}return Buffer.concat(chunks).toString('utf8')}
async function upload(req,target){let size=0;const meter=new Transform({transform(chunk,_,cb){size+=chunk.length;if(size>max)return cb(Error('Archivo demasiado grande'));cb(null,chunk)}});try{await pipeline(req,meter,createWriteStream(target,{flags:'wx'}));}catch(e){await fs.rm(target,{force:true});throw e}if(!size){await fs.rm(target,{force:true});throw Error('Archivo vacío')}}
async function file(res,p){try{const st=await fs.stat(p);if(!st.isFile())throw Error();res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream','Content-Length':st.size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});createReadStream(p).pipe(res)}catch{fail(res,'No encontrado',404)}}
const bounded=(n,d,a,b)=>Number.isFinite(+n)?Math.max(a,Math.min(b,+n)):d;
function configFor(input,assets,share){const v=structuredClone(model),p=input||{};v.title=String(p.title||'Recorrido 3D').slice(0,100);v.heading=v.title;v.enterLabel='Entrar al recorrido';v.description='Explora el espacio en primera persona.';v.navigationParameters=[];v.player.eyeHeight=bounded(p.height,1.6,.6,1.9);v.player.jumpHeight=p.jumpEnabled===false?0:bounded(p.jump,.65,0,.75);v.player.crouchEnabled=p.crouchEnabled!==false;v.collisionSettings.precision=bounded(p.precision,100,0,100);v.logoPlacement={x:bounded(p.placement?.x,50,4,96),y:bounded(p.placement?.y,10,4,96),size:bounded(p.placement?.size,15,5,40)};v.logoEnabled=p.logoEnabled!==false;v.logo='/api/public/'+share+'/logo';v.visual='/api/public/'+share+'/visual';v.collision='/api/public/'+share+'/collision';v.environment='/api/public/'+share+'/environment';v.ground.texture=null;if(assets.visual){configureGenericScene(v);v.logo=p.logo?'/api/public/'+share+'/logo':null;v.logoEnabled=!!p.logo&&p.logoEnabled!==false}Object.assign(v,normalizeDelivery(p));v.experience=normalizeExperience(p.experience);if(p.look)configureLook(v,p.look);return v}
const loginPage='<meta name="viewport" content="width=device-width"><style>body{background:#151a22;color:white;font:16px system-ui;display:grid;place-items:center;height:90vh}form{background:#252b36;border-radius:12px;padding:24px;width:min(320px,90vw)}input,button{box-sizing:border-box;width:100%;padding:12px;margin:10px 0}</style><form method="post" action="/login"><h1>Fábrica 3D</h1><label>Clave privada<input type="password" name="token" required></label><button>Entrar</button></form>';
let converting=false,inspecting=false;
const server=http.createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost'),p=decodeURIComponent(u.pathname);const method=req.method;
 if(method==='POST'&&p==='/login'){const input=new URLSearchParams(await body(req,4096));if(!safeEq(input.get('token'),token)){res.writeHead(403,{'Content-Type':'text/html'});return res.end('Acceso denegado')}res.writeHead(303,{'Set-Cookie':'factory_session='+session+'; HttpOnly; SameSite=Strict; Path=/'+(process.env.HTTPS==='1'?'; Secure':''),'Location':'/'});return res.end()}
 // Public delivery routes expose only frozen configuration and approved assets.
 const match=p.match(/^\/api\/public\/([a-f0-9]{40})\/(config|visual|collision|logo|environment|ground)$/);
 if(match&&method==='GET'){let meta;try{meta=JSON.parse(await fs.readFile(path.join(data,'published',match[1]+'.json'),'utf8'))}catch{return fail(res,'Entrega no encontrada',404)}const k=match[2];if(k==='config')return json(res,meta.config);if(k==='logo'&&meta.logo){const m=meta.logo.match(/^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/);if(!m)return fail(res,'Logo inválido');res.writeHead(200,{'Content-Type':'image/'+m[1],'Cache-Control':'no-store'});return res.end(Buffer.from(m[2],'base64'))}
 const paths={visual:meta.assets.visual?path.join(data,'uploads',meta.assets.visual):null,collision:meta.assets.collision?path.join(data,'uploads',meta.assets.collision):null,environment:path.join(dist,'viewer',model.environment)};return paths[k]?file(res,paths[k]):fail(res,'Recurso no disponible',404)}
 const delivery=p.match(/^\/r\/([a-f0-9]{40})\/?$/);if(method==='GET'&&delivery){let meta;try{meta=JSON.parse(await fs.readFile(path.join(data,'published',delivery[1]+'.json'),'utf8'))}catch{return fail(res,'Entrega no encontrada',404)}res.writeHead(302,{Location:'/viewer/?published='+delivery[1]+'&lang='+normalizeDelivery(meta.config).language});return res.end()}
 // Shared viewer shell and JS/CSS are public; bundled GLBs and editor are not.
 if(method==='GET'&&(/^\/viewer\/(?:index\.html|index\.css|assets\/index-[A-Za-z0-9_-]+\.js)?$/.test(p))){return file(res,path.join(dist,p==='\/viewer/'?'viewer/index.html':p.slice(1)))}
 if(!auth(req)){if(p.startsWith('/api/'))return fail(res,'Inicia sesión',401);res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(loginPage)}
 if(method==='POST'&&req.headers.origin){const expected=(process.env.PUBLIC_ORIGIN||'http://'+req.headers.host).replace(/\/$/,'');if(req.headers.origin!==expected)return fail(res,'Origen no autorizado',403)}
 if(method==='GET'&&p==='/api/status')return json(res,{server:true});
 if(method==='POST'&&p==='/api/upload'){const name=String(u.searchParams.get('name')||'');if(!name.toLowerCase().endsWith('.glb'))return fail(res,'Solo GLB');const key=id()+'.glb',dest=path.join(data,'uploads',key);await upload(req,dest);const f=await fs.open(dest);const b=Buffer.alloc(4);await f.read(b,0,4,0);await f.close();if(b.toString()!=='glTF'){await fs.rm(dest);return fail(res,'No es un GLB válido')}return json(res,{key})}
 if(method==='POST'&&p==='/api/publish'){const input=JSON.parse(await body(req));const assets=input.assets||{};if(!assets.visual||!assets.collision)return fail(res,'Selecciona ambos GLB');for(const k of ['visual','collision'])if(assets[k]){if(!/^[a-f0-9]{40}\.glb$/.test(assets[k]))return fail(res,'Archivo inválido');await fs.access(path.join(data,'uploads',assets[k]))}const share=id();let logo=input.config?.logo;if(logo&&!/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo))return fail(res,'Logo inválido');const meta={config:configFor(input.config,assets,share),assets,profile:input.config?.profile,logo};await fs.writeFile(path.join(data,'published',share+'.json'),JSON.stringify(meta),{flag:'wx'});return json(res,{url:'/r/'+share})}
 if(method==='POST'&&p==='/api/analyze-blend'){
  if(inspecting||converting)return fail(res,'Hay un trabajo de Blender en curso',409);
  const name=String(u.searchParams.get('name')||'');if(!name.toLowerCase().endsWith('.blend'))return fail(res,'Solo .blend');
  inspecting=true;const work=await fs.mkdtemp(path.join(data,'jobs','inspection-'));const input=path.join(work,'input.blend'),output=path.join(work,'report.json');
  try{await upload(req,input);const st=await fs.stat(input);await new Promise((resolve,reject)=>{const proc=spawn(process.env.BLENDER||'blender',['-b','--disable-autoexec','--python-exit-code','1','--python',path.join(root,'pipeline/scripts/inspect_blend.py'),'--',input,output],{stdio:'ignore'});const timer=setTimeout(()=>{proc.kill('SIGKILL');reject(Error('El análisis de Blender excedió el tiempo máximo'))},120000);proc.once('error',e=>{clearTimeout(timer);reject(e)});proc.once('close',code=>{clearTimeout(timer);code===0?resolve():reject(Error('Blender no pudo inspeccionar el proyecto'))})});const report=JSON.parse(await fs.readFile(output,'utf8'));return json(res,{...report,name,bytes:st.size});}
  finally{inspecting=false;await fs.rm(work,{recursive:true,force:true})}
 }
 if(method==='POST'&&p==='/api/convert'){if(converting||inspecting)return fail(res,'Ya hay un trabajo en curso',409);const ext=path.extname(u.searchParams.get('name')||'').toLowerCase();if(!['.blend','.glb'].includes(ext))return fail(res,'Formato no admitido');converting=true;const job=id(),work=path.join(data,'jobs',job);await fs.mkdir(work);const source=path.join(work,'input'+ext);try{await upload(req,source)}catch(e){converting=false;throw e}jobs.set(job,{status:'running'});const proc=spawn(process.env.PYTHON||'python',['scripts/produce.py','--source',source,'--out',path.join(work,'out'),'--visual-profile','native-position','--blender',process.env.BLENDER||'blender'],{cwd:path.join(root,'pipeline'),stdio:['ignore','pipe','pipe']});const log=createWriteStream(path.join(work,'process.log'));proc.stdout.pipe(log,{end:false});proc.stderr.pipe(log,{end:false});proc.once('error',e=>{converting=false;jobs.set(job,{status:'error',error:e.message});log.end()});proc.once('close',code=>{converting=false;log.end();jobs.set(job,code===0?{status:'done'}:{status:'error',error:'Conversión fallida. Comprueba Blender, Python y dependencias del pipeline.'})});return json(res,{id:job})}
 const job=p.match(/^\/api\/job\/([a-f0-9]{40})(?:\/(visual|collision))?$/);if(method==='GET'&&job){const j=jobs.get(job[1]);if(!j)return fail(res,'Trabajo no encontrado',404);if(!job[2])return json(res,j);if(j.status!=='done')return fail(res,'Trabajo no terminado',409);return file(res,path.join(data,'jobs',job[1],'out','03_export',job[2]==='visual'?'scene.glb':'collision.glb'))}
 if(method==='GET'){const target=path.resolve(dist,p==='/'?'index.html':p.slice(1));if(!target.startsWith(dist+path.sep))return fail(res,'No autorizado',403);return file(res,target)}
 return fail(res,'No encontrado',404)
}catch(e){if(!res.headersSent)fail(res,e.message||'Error',500);else res.end()}});
server.listen(port,host,()=>console.log('Fábrica 3D: http://'+host+':'+port));
