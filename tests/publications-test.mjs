import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import worker from '../worker/index.mjs';
import {publishCommercial,listLinks,changeLink} from '../server/publications.mjs';
import {linkKey,manifestKey} from '../worker/links.mjs';
const store=new Map();let responseTag='bare',failOnce=false,raceOnce=false;
const save=(key,bytes)=>store.set(key,{bytes:Buffer.from(bytes),etag:'"'+createHash('md5').update(bytes).digest('hex')+'"'});
const r2={
 async get(key){const v=store.get(key);return v?new Response(v.bytes,{headers:{etag:responseTag==='bare'?v.etag.slice(1,-1):responseTag==='weak'?'W/'+v.etag:v.etag}}):null},
 async putJSON(key,value,condition={}){let old=store.get(key);if(condition['if-match']&&raceOnce){raceOnce=false;const changed=JSON.parse(old.bytes);changed.updated='2026-12-27T00:00:00Z';save(key,JSON.stringify(changed));old=store.get(key)}if(condition['if-match']&&failOnce){failOnce=false;throw Object.assign(Error('transient conflict'),{status:412})}if(condition['if-none-match']&&old||condition['if-match']&&old?.etag!==condition['if-match'])throw Object.assign(Error('conflict'),{status:412});save(key,JSON.stringify(value))},
 async putFile(key,file){save(key,await fs.readFile(file))},
 async remove(key){store.delete(key)},
 async listLinks(){return [...store.keys()].filter(k=>k.startsWith('links/'))}
};
const env={PROJECTS:{async get(key){const v=store.get(key);return v?{json:()=>JSON.parse(v.bytes),size:v.bytes.length,body:new Response(v.bytes).body}:null},async head(key){const v=store.get(key);return v?{size:v.bytes.length}:null}},ASSETS:{async fetch(req){return new Response('<html><title>Recorrido interactivo</title><base href="/viewer/"></html>',{headers:{'Content-Type':'text/html'}})}}};
const req=p=>worker.fetch(new Request('https://inmersia.dev'+p),env);
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pub-test-'));
const A='a'.repeat(40),B='b'.repeat(40),C='c'.repeat(40);
const visual='d'.repeat(40)+'.glb',collision='e'.repeat(40)+'.glb',floor='f'.repeat(40)+'.png';
async function staging(label){for(const [f,v] of [[visual,label],[collision,'collision'],[floor,'texture']])await fs.writeFile(path.join(dir,f),v);return {config:{title:label},assets:{visual,collision,floorTexture:floor}}}
try{
 let p=await publishCommercial(r2,A,await staging('Primero'),dir,{mode:'new',slug:'parque',visibility:'named'});
 assert.equal(p.url,'https://inmersia.dev/parque');assert.equal((await req('/parque')).status,200);
 let cfg=await (await req('/api/public/parque/config')).json();assert.equal(cfg.title,'Primero');assert.equal(await (await req(cfg.visual)).text(),'Primero');assert.equal(await (await req(cfg.surfaceTextures.floor)).text(),'texture');
 assert.equal((await req('/api/public/'+A+'/config')).status,404);assert.equal((await req('/admin')).status,404);assert.equal((await req('/editor.js')).status,404);
 await assert.rejects(publishCommercial(r2,B,await staging('Segundo'),dir,{mode:'new',slug:'parque'}),/reservado/);
 failOnce=true;
 p=await publishCommercial(r2,B,await staging('Segundo'),dir,{mode:'update',slug:'parque'});
 assert.equal(p.versions.length,2);assert.equal((await listLinks(r2)).length,1);assert.equal((await req(cfg.visual)).status,404);
 cfg=await (await req('/api/public/parque/config')).json();assert.equal(cfg.title,'Segundo');
 responseTag='weak';
 await changeLink(r2,'parque','disable');assert.equal((await req('/parque')).status,404);assert.equal((await req(cfg.visual)).status,404);
 await changeLink(r2,'parque','activate');await changeLink(r2,'parque','restore',A);assert.equal((await (await req('/api/public/parque/config')).json()).title,'Primero');
 responseTag='quoted';raceOnce=true;
 await assert.rejects(publishCommercial(r2,'9'.repeat(40),await staging('Conflicto'),dir,{mode:'update',slug:'parque'}),/no se ha sobrescrito/);
 assert.equal((await (await req('/api/public/parque/config')).json()).title,'Primero');assert.ok(!store.has(manifestKey('9'.repeat(40))));
 const card=await staging('Otro');
 card.config.studio={clickWalk:true};
 card.config.cover='data:image/jpeg;base64,/9j/2Q==';
 card.config.description='"><script>alert(1)</script>';
 const other=await publishCommercial(r2,C,card,dir,{mode:'new',visibility:'unlisted',slug:'ignored'});assert.match(other.slug,/^p-[0-9a-f]{24}$/);
 const html=await (await req('/'+other.slug)).text();
 assert.match(html,/og:image/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);
 const info=await (await req('/api/public/'+other.slug+'/config')).json();
 assert.equal(info.cover,undefined);assert.equal(info.studio.clickWalk,true);
 const image='/api/public/'+other.slug+'/'+C+'/cover';
 assert.equal((await req(image)).headers.get('Content-Type'),'image/jpeg');
 assert.equal((await req(image.replace(C,A))).status,404);
 assert.equal((await req('/api/studio/projects')).status,404);
 const deleted=await changeLink(r2,'parque','delete');assert.equal(deleted.failed,0);assert.equal((await req('/parque')).status,404);assert.ok(!store.has(manifestKey(A)));assert.ok(!store.has(manifestKey(B)));assert.ok(store.has(manifestKey(C)));assert.ok(store.has(linkKey('parque')));assert.equal((await listLinks(r2)).length,1);
 console.log('PASS: public worker, unique stable URL, streaming files, no editor, update, disable/reactivate, restore, unlink/delete, independent unlisted delivery');
}finally{await fs.rm(dir,{recursive:true,force:true})}
