import {randomBytes,createHash} from 'node:crypto';
import {SITE,validSlug,validLink,validRevision,linkKey,manifestKey,knownObject} from '../worker/links.mjs';
import {publishToR2,readR2Manifest,cleanStaging} from './r2-delivery.mjs';
const problem=(message,status=400)=>Object.assign(Error(message),{status});
// R2 conditional PUT requires a strong, quoted ETag. Some HTTP clients
// expose it without quotes or weaken it for content encoding. Only recover
// a weak tag when it is demonstrably the MD5 of the exact JSON bytes read.
function strongEtag(value,bytes){
 const tag=(value||'').trim();
 const m=tag.match(/^(W\/)?(?:"([a-f0-9]+(?:-[0-9]+)?)"|([a-f0-9]+(?:-[0-9]+)?))$/i);
 if(!m)return null;
 const token=m[2]||m[3];
 if(m[1]&&createHash('md5').update(bytes).digest('hex')!==token.toLowerCase())return null;
 return '"'+token+'"';
}
export async function getLink(r2,slug){
 if(!validSlug(slug))throw problem('Nombre de enlace inválido.');
 const r=await r2.get(linkKey(slug));if(!r)return null;
 const bytes=Buffer.from(await r.arrayBuffer());const link=JSON.parse(bytes.toString('utf8'));if(!validLink(link,slug))throw problem('Registro de publicación inválido.',500);
 return {link,etag:strongEtag(r.headers.get('etag'),bytes),fingerprint:createHash('sha256').update(bytes).digest('hex')};
}
// Re-read on a precondition failure and retry only if the exact original
// registry is still present. A real concurrent update is never overwritten.
async function replaceLink(r2,slug,record,old){
 const key=linkKey(slug);
 if(!old)return r2.putJSON(key,record,{'if-none-match':'*'});
 if(!old.etag)throw problem('No se pudo verificar la etiqueta de versión de R2.',503);
 try{return await r2.putJSON(key,record,{'if-match':old.etag})}
 catch(e){
  if(e.status!==412)throw e;
  const fresh=await getLink(r2,slug);
  if(!fresh?.etag||fresh.fingerprint!==old.fingerprint)throw e;
  try{return await r2.putJSON(key,record,{'if-match':fresh.etag})}
  catch(retry){if(retry.status===412)retry.unchanged=true;throw retry}
 }
}
export function localView(link){return {...link,url:SITE+'/'+link.slug,bytes:link.versions.reduce((n,v)=>n+(Number(v.bytes)||0),0)}}
export async function listLinks(r2){
 const keys=await r2.listLinks(),items=[];
 for(let i=0;i<keys.length;i+=8){
  const batch=await Promise.all(keys.slice(i,i+8).map(k=>getLink(r2,k.slice(6,-5))));
  for(const x of batch)if(x&&x.link.status!=='deleted')items.push(localView(x.link));
 }
 return items.sort((a,b)=>b.updated.localeCompare(a.updated));
}
export async function publishCommercial(r2,revision,meta,staging,options){
 const update=options.mode==='update';
 const slug=update?options.slug:options.visibility==='unlisted'?'p-'+randomBytes(12).toString('hex'):options.slug;
 if(!validSlug(slug))throw problem('Usa letras minúsculas, números o guiones (máximo 64).');
 const old=await getLink(r2,slug);
 if(update&&(!old||old.link.status==='deleted'))throw problem('No existe una publicación actualizable.',404);
 if(!update&&old)throw problem('Ese enlace ya está reservado.',409);
 if(update&&!old.etag)throw problem('No se pudo verificar la versión actual.',503);
 const bytes=await publishToR2(r2,revision,meta,staging,{cleanup:false});
 const now=new Date().toISOString(),version={id:revision,title:meta.config.title,created:now,bytes};
 const record={slug,status:update?old.link.status:'active',visibility:update?old.link.visibility:options.visibility==='unlisted'?'unlisted':'named',title:meta.config.title,created:old?.link.created||now,updated:now,current:revision,versions:[version,...(old?.link.versions||[])]};
 // Publish version first, then atomically switch the stable link. An interrupted update never overwrites an unrelated customer's link.
 try{await replaceLink(r2,slug,record,update?old:null)}
 catch(e){if(e.status===412){
  // A definite compare-and-swap failure means no public link points to this fresh revision.
  try{const m=await readR2Manifest(r2,revision);if(m){for(const [role,key] of Object.entries(m.objects))if(knownObject(revision,role,key))await r2.remove(key);await r2.remove(manifestKey(revision))}}catch{}
  throw problem(e.unchanged?'R2 rechazó la comprobación de versión aunque el enlace no cambió. Se conserva la publicación anterior.':'El enlace cambió durante la publicación; no se ha sobrescrito. Vuelve a intentarlo.',409);
 }throw e}
 await cleanStaging(meta,staging);
 return localView(record);
}
export async function changeLink(r2,slug,action,version){
 const old=await getLink(r2,slug);if(!old||old.link.status==='deleted')throw problem('Publicación no encontrada.',404);
 if(!old.etag)throw problem('No se pudo verificar el registro.',503);
 const link=structuredClone(old.link);
 if(action==='disable')link.status='disabled';
 else if(action==='activate')link.status='active';
 else if(action==='restore'){
  if(!validRevision(version)||!link.versions.some(v=>v.id===version))throw problem('Versión no válida.');
  const m=await readR2Manifest(r2,version);if(!m)throw problem('Versión no disponible.',404);
  link.current=version;link.title=m.config.title;
 }else if(action==='delete'){
  // Tombstone first, preventing reallocation of a customer's old URL. Then remove only this publication's revisions.
  link.status='deleted';link.updated=new Date().toISOString();
  await replaceLink(r2,slug,link,old);
  let failed=0;
  for(const v of link.versions){
   try{
    if(!validRevision(v.id))continue;
    const m=await readR2Manifest(r2,v.id);if(!m)continue;
    for(const [role,key] of Object.entries(m.objects))if(knownObject(v.id,role,key))await r2.remove(key);
    await r2.remove(manifestKey(v.id));
   }catch{failed++}
  }
  return {deleted:true,failed};
 }else throw problem('Acción no válida.');
 link.updated=new Date().toISOString();
 await replaceLink(r2,slug,link,old);return localView(link);
}
