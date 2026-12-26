import {createHash,createHmac} from 'node:crypto';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';

const sha=b=>createHash('sha256').update(b).digest('hex');
const hmac=(k,v)=>createHmac('sha256',k).update(v).digest();
const enc=s=>encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
const cloudKeys=['R2_ENDPOINT','R2_BUCKET','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY'];
export function r2Config(env=process.env){
 if(!cloudKeys.some(k=>env[k]))return null;
 if(!cloudKeys.every(k=>env[k]))throw Error('Faltan datos de Cloudflare R2 en el archivo privado.');
 let endpoint;try{endpoint=new URL(env.R2_ENDPOINT)}catch{throw Error('Endpoint R2 inválido.')}
 if(endpoint.protocol!=='https:'||!(/^[a-f0-9]{32}(?:\.(?:eu|fedramp|us))?\.r2\.cloudflarestorage\.com$/i).test(endpoint.hostname)||endpoint.pathname!=='/'||endpoint.search||endpoint.hash||endpoint.username||endpoint.password||endpoint.port)throw Error('Usa el S3 API Endpoint de Cloudflare, sin ruta adicional.');
 if(!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(env.R2_BUCKET))throw Error('Nombre del bucket inválido.');
 return {endpoint:endpoint.origin,bucket:env.R2_BUCKET,access:env.R2_ACCESS_KEY_ID,secret:env.R2_SECRET_ACCESS_KEY};
}
// Narrow S3 SigV4 client: only list/check, PUT and GET objects, and DELETE on partial publication.
// Never logs tokens, authorization headers or error bodies from the remote.
export function makeR2(c,{fetchImpl=fetch,now=()=>new Date()}={}){
 async function request(method,key='',{body,hash=sha(''),length,type,query={}}={}){
  const uri='/'+enc(c.bucket)+(key?'/'+key.split('/').map(enc).join('/'):'');
  const qs=Object.entries(query).map(([k,v])=>[enc(k),enc(String(v))]).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('&');
  const date=now().toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8),scope=day+'/auto/s3/aws4_request';
  const headers={'host':new URL(c.endpoint).host,'x-amz-content-sha256':hash,'x-amz-date':date};
  if(type)headers['content-type']=type;
  const names=Object.keys(headers).sort(),signed=names.join(';'),canonical=names.map(k=>k+':'+headers[k]+'\n').join('');
  const text=[method,uri,qs,canonical,signed,hash].join('\n');
  const signing=hmac(hmac(hmac(hmac('AWS4'+c.secret,day),'auto'),'s3'),'aws4_request');
  headers.authorization='AWS4-HMAC-SHA256 Credential='+c.access+'/'+scope+', SignedHeaders='+signed+', Signature='+hmac(signing,'AWS4-HMAC-SHA256\n'+date+'\n'+scope+'\n'+sha(text)).toString('hex');
  if(length!==undefined)headers['content-length']=String(length);
  let response;try{response=await fetchImpl(c.endpoint+uri+(qs?'?'+qs:''),{method,headers,body,duplex:body&&typeof body.pipe==='function'?'half':undefined,redirect:'error',signal:AbortSignal.timeout(method==='PUT'||(method==='GET'&&key)?600000:30000)})}catch{throw Error('No se pudo contactar con Cloudflare R2. Comprueba la conexión.')}
  if(!response.ok){await response.body?.cancel().catch(()=>{});if(method==='GET'&&key&&response.status===404)return null;throw Error('Cloudflare R2 respondió HTTP '+response.status+'. Comprueba bucket y permisos.')}
  return response;
 }
 return {
  async check(){const r=await request('GET','',{query:{'list-type':2,'max-keys':1}});await r.body?.cancel()},
  async putFile(key,file,type){const st=await fs.stat(file),digest=createHash('sha256');for await(const chunk of createReadStream(file))digest.update(chunk);const r=await request('PUT',key,{body:createReadStream(file),hash:digest.digest('hex'),length:st.size,type});await r.body?.cancel()},
  async putJSON(key,value){const body=Buffer.from(JSON.stringify(value));const r=await request('PUT',key,{body,hash:sha(body),length:body.length,type:'application/json'});await r.body?.cancel()},
  async get(key){return request('GET',key)},
  async remove(key){const r=await request('DELETE',key);await r?.body?.cancel()}
 };
}
export const manifestKey=id=>'projects/'+id+'/manifest.json';
export const objectKey=(id,role,extension)=>'projects/'+id+'/'+role+extension;
