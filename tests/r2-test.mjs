import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {makeR2,r2Config,manifestKey} from '../server/r2.mjs';
import {publishToR2,readR2Manifest} from '../server/r2-delivery.mjs';
const endpoint='https://'+'a'.repeat(32)+'.r2.cloudflarestorage.com',cfg=r2Config({R2_ENDPOINT:endpoint,R2_BUCKET:'panel-3d',R2_ACCESS_KEY_ID:'example-id',R2_SECRET_ACCESS_KEY:'example-secret'});
assert.equal(r2Config({}),null);assert.throws(()=>r2Config({R2_ENDPOINT:endpoint}),/Faltan/);assert.throws(()=>r2Config({R2_ENDPOINT:'https://evil.example',R2_BUCKET:'panel-3d',R2_ACCESS_KEY_ID:'example',R2_SECRET_ACCESS_KEY:'example'}),/Endpoint|Endpoint|endpoint/);
const localEnv={R2_ENDPOINT:endpoint,R2_BUCKET:'panel-3d',R2_ACCESS_KEY_ID:'example-id',R2_SECRET_ACCESS_KEY:'example-secret'};
for (const suffix of ['', '/', '/panel-3d', '/panel-3d/']) assert.equal(r2Config({...localEnv,R2_ENDPOINT:endpoint+suffix}).endpoint,endpoint);
for (const suffix of ['/another-bucket','/panel-3d/file.glb','/panel-3d?x=1','/panel-3d#fragment']) assert.throws(()=>r2Config({...localEnv,R2_ENDPOINT:endpoint+suffix}),/Endpoint/);
const eu=endpoint.replace('.r2.','.eu.r2.');assert.equal(r2Config({...localEnv,R2_ENDPOINT:eu+'/panel-3d'}).endpoint,eu);
const objects=new Map(),calls=[];
let failKey=null;
const mock=async(url,options)=>{
 const u=new URL(url),key=decodeURIComponent(u.pathname.slice('/panel-3d/'.length));calls.push([options.method,key]);
 assert.match(options.headers.authorization,/Credential=example-id\/20261226\/auto\/s3\/aws4_request/);
 assert.equal(options.headers['x-amz-date'],'20261226T120000Z');
 if(options.method==='PUT'){
  let bytes;if(Buffer.isBuffer(options.body))bytes=options.body;else{const chunks=[];for await(const chunk of options.body)chunks.push(chunk);bytes=Buffer.concat(chunks)}
  assert.equal(Number(options.headers['content-length']),bytes.length);assert.equal(options.headers['x-amz-content-sha256'],createHash('sha256').update(bytes).digest('hex'));
  if(key===failKey)return new Response('fail',{status:500});
  objects.set(key,bytes);return new Response('');
 }
 if(options.method==='DELETE'){objects.delete(key);return new Response(null,{status:204})}
 if(u.searchParams.has('list-type'))return new Response('<ListBucketResult/>');
 return objects.has(key)?new Response(objects.get(key)):new Response(null,{status:404});
};
const r2=makeR2(r2Config({...localEnv,R2_ENDPOINT:endpoint+'/panel-3d'}),{fetchImpl:mock,now:()=>new Date('2026-12-26T12:00:00Z')});
await r2.check();
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'panel-r2-test-'));
try{
 const visual='a'.repeat(40)+'.glb',collision='b'.repeat(40)+'.glb',texture='c'.repeat(40)+'.png',share='d'.repeat(40);
 const fixtures=[[visual,'visual'],[collision,'collision'],[texture,'texture']];
 for(const [f,v] of fixtures)await fs.writeFile(path.join(dir,f),v);
 const meta={config:{title:'Test',visual:'/api/public/'+share+'/visual'},assets:{visual,collision,floorTexture:texture}};
 await publishToR2(r2,share,meta,dir);
 const manifest=await readR2Manifest(r2,share);assert.equal(manifest.config.title,'Test');assert.equal(await (await r2.get(manifest.objects.floorTexture)).text(),'texture');
 assert.deepEqual(await fs.readdir(dir),[]);assert.ok(!JSON.stringify(manifest).includes('example-secret'));assert.equal(calls.findLast(x=>x[0]==='PUT')[1],manifestKey(share));
 assert.equal(await readR2Manifest(r2,'absent'),null);
 for(const [f,v] of fixtures)await fs.writeFile(path.join(dir,f),v);
 failKey='projects/failed/collision.glb';
 await assert.rejects(publishToR2(r2,'failed',meta,dir),/HTTP 500/);
 assert.equal(await readR2Manifest(r2,'failed'),null);assert.ok(!objects.has('projects/failed/visual.glb'));assert.equal((await fs.readdir(dir)).length,3);
 console.log('PASS: R2 signed requests, publication, manifest last, texture retrieval, staging cleanup, failed publication rollback.');
}finally{await fs.rm(dir,{recursive:true,force:true})}
