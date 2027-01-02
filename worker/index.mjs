import {validSlug,validRevision,validLink,linkKey,manifestKey,knownObject,types,publicConfig} from './links.mjs';
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex'}});
const missing=()=>json({error:'Recorrido no disponible'},404);
async function getJSON(bucket,key){const x=await bucket.get(key);return x?x.json():null}
async function resolve(env,slug){
 const link=await getJSON(env.PROJECTS,linkKey(slug));if(!validLink(link,slug)||link.status!=='active')return null;
 const meta=await getJSON(env.PROJECTS,manifestKey(link.current));if(meta?.version!==1||!meta.config||!meta.objects||!knownObject(link.current,'visual',meta.objects.visual)||!knownObject(link.current,'collision',meta.objects.collision))return null;
 return {link,meta};
}
function html(text,status=200){return new Response('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Inmersia</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f7f5;color:#202522;font:16px system-ui}main{text-align:center;padding:24px}h1{font-size:36px;font-weight:600;letter-spacing:-1px}p{color:#69736c}</style><main><h1>inmersia.</h1><p>'+text+'</p></main></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex'}})}
const attr=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function social(meta,slug,revision,origin){
 const cfg=meta.config,title=attr(cfg.title),desc=attr(cfg.description);
 const tags=['<title>'+title+'</title>','<meta property="og:type" content="website">',
  '<meta property="og:url" content="'+origin+'/'+slug+'">',
  '<meta property="og:title" content="'+title+'">',
  '<meta property="og:description" content="'+desc+'">',
  '<meta name="description" content="'+desc+'">'];
 if(cfg.cover)tags.push('<meta property="og:image" content="'+origin+'/api/public/'+slug+'/'+revision+'/cover">','<meta name="twitter:card" content="summary_large_image">');
 return tags.join('\n');
}
export default {async fetch(request,env){
 try{
 const u=new URL(request.url),p=u.pathname;
 if(!['GET','HEAD'].includes(request.method))return json({error:'Método no permitido'},405);
 if(p==='/')return html('Recorridos interactivos en 3D. Abre el enlace que te ha facilitado tu proveedor.');
 if(p==='/robots.txt')return new Response('User-agent: *\nDisallow: /\n',{headers:{'Content-Type':'text/plain'}});
 if(p==='/health')return json({service:'inmersia',r2:!!env.PROJECTS});
 const api=p.match(/^\/api\/public\/([a-z0-9-]+)\/(config|([a-f0-9]{40})\/(visual|collision|floorTexture|wallsTexture|logo|cover))$/);
 if(api){
  const [,slug,route,revision,role]=api;if(!validSlug(slug))return missing();
  const data=await resolve(env,slug);if(!data)return missing();
  const {link,meta}=data;if(route==='config')return json(publicConfig(meta,slug,link.current));
  if(!validRevision(revision)||revision!==link.current)return missing();
  if(role==='cover'){
   const cover=meta.config.cover;
   if(typeof cover!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(cover))return missing();
   const bytes=Uint8Array.from(atob(cover.split(',')[1]),c=>c.charCodeAt(0));
   return new Response(request.method==='HEAD'?null:bytes,{headers:{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  if(role==='logo'){
   const m=typeof meta.logo==='string'&&meta.logo.match(/^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
   if(!m)return missing();const bytes=Uint8Array.from(atob(m[2]),c=>c.charCodeAt(0));
   return new Response(request.method==='HEAD'?null:bytes,{headers:{'Content-Type':'image/'+m[1],'Content-Length':String(bytes.length),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  const key=meta.objects[role];if(!knownObject(revision,role,key))return missing();
  const object=request.method==='HEAD'?await env.PROJECTS.head(key):await env.PROJECTS.get(key);
  if(!object)return missing();
  const ext=key.slice(key.lastIndexOf('.'));return new Response(request.method==='HEAD'?null:object.body,{headers:{'Content-Type':types[ext],'Content-Length':String(object.size),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }
 // Static files are built from an explicit viewer-only allowlist; never the editor.
 if(/^\/viewer\/(?:index\.css|assets\/index-[A-Za-z0-9_-]+\.js|assets\/hdr\/abandoned_garage_1k\.hdr)$/.test(p))return env.ASSETS.fetch(request);
 const slug=p.slice(1).replace(/\/$/,'');
 if(!validSlug(slug))return html('Recorrido no disponible.',404);
 const data=await resolve(env,slug);if(!data)return html('Recorrido no disponible.',404);
 const url=new URL('/viewer/index.html',u);const page=await env.ASSETS.fetch(new Request(url));
 if(!page.ok)return html('El visor no está disponible.',503);
 const headers=new Headers(page.headers);headers.delete('Content-Length');headers.set('Cache-Control','no-store');headers.set('X-Robots-Tag','noindex');headers.set('Referrer-Policy','no-referrer');
 if(data.meta.config.studio){
  headers.delete('ETag');headers.delete('Content-Encoding');
  const body=request.method==='HEAD'?null:(await page.text()).replace('<title>Recorrido interactivo</title>',()=>social(data.meta,slug,data.link.current,u.origin));
  return new Response(body,{status:200,headers});
 }
 return new Response(request.method==='HEAD'?null:page.body,{status:200,headers});
 }catch{return json({error:'Servicio temporalmente no disponible'},503)}
}};
