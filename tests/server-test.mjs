import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {tinyGLB} from './fixture.mjs';
const data=await fs.mkdtemp(path.join(os.tmpdir(),'factory-test-')),token=randomBytes(32).toString('hex'),port=18942,base='http://127.0.0.1:'+port;
const p=spawn(process.execPath,['server/server.mjs'],{env:{...process.env,PORT:String(port),FACTORY_DATA:data,ADMIN_TOKEN:token},stdio:['ignore','pipe','inherit']});
try{
 await new Promise((resolve,reject)=>{p.stdout.once('data',resolve);p.once('error',reject);p.once('exit',()=>reject(Error('server stopped')))});
 assert.equal((await fetch(base+'/api/status')).status,401);
 const loginHtml=await fetch(base+'/').then(r=>r.text());
 assert.match(loginHtml,/place-items:center/);assert.match(loginHtml,/Inter,ui-sans-serif/);
 const denied=await fetch(base+'/login',{method:'POST',body:new URLSearchParams({token:'incorrect'}),redirect:'manual'});
 assert.equal(denied.status,403);assert.match(await denied.text(),/clave no es correcta/);

 const login=await fetch(base+'/login',{method:'POST',body:new URLSearchParams({token}),redirect:'manual'}),cookie=login.headers.get('set-cookie').split(';')[0];assert.equal(login.status,303);
 const headers={Cookie:cookie,'Content-Type':'application/json'};
 const route=base+'/api/studio/';
 const post=(path,value)=>fetch(route+path,{method:'POST',headers,body:JSON.stringify(value)});
 for(const path of ['projects','clients','templates','assets'])assert.equal((await fetch(route+path)).status,401);
 const source=await fetch(route+'assets',{method:'POST',headers,body:tinyGLB()}).then(r=>r.json());
 assert.match(source.ref,/^[0-9a-f]{40}$/);
 assert.equal((await fetch(route+'assets/'+source.ref)).status,401);
 const saved=await fetch(route+'assets/'+source.ref,{headers});
 assert.equal(saved.headers.get('content-type'),'application/octet-stream');
 assert.deepEqual(Buffer.from(await saved.arrayBuffer()),tinyGLB());
 const draft={title:'Prueba',draft:{recipient:'private@example.org'},assets:{source}};
 const item=await (await post('projects',draft)).json();
 const index=await fetch(route+'projects',{headers}).then(r=>r.json());
 assert.equal(index.length,1);assert.equal(index[0].draft,undefined);
 const restored=await fetch(route+'projects/'+item.id,{headers}).then(r=>r.json());
 assert.deepEqual(restored.assets,draft.assets);
 assert.equal((await post('projects/'+item.id,{...draft,updated:1})).status,409);
 assert.equal((await post('projects/'+item.id,{...draft,updated:item.updated})).status,200);
 for(const kind of ['clients','templates'])assert.equal((await post(kind,{title:'Ficha'})).status,200);
 assert.equal((await fetch(route+'clients',{method:'POST',headers:{...headers,Origin:'https://example.org'},body:'{}'})).status,403);
 const empty=await fetch(base+'/api/publish',{method:'POST',headers,body:JSON.stringify({config:{title:'Sin modelo'},assets:{}})});
 assert.equal(empty.status,400);
 assert.equal((await fetch(base+'/api/publish',{method:'POST',body:'{}'})).status,401);
 const editor=await fetch(base+'/',{headers:{Cookie:cookie}}).then(r=>r.text());
 assert.match(editor,/Sin archivo seleccionado/);assert.doesNotMatch(editor,/Parquecor|37,50 MB/);
 assert.equal((await fetch(base+'/viewer/assets/scene.glb',{headers:{Cookie:cookie}})).status,404);
 const customAssets={};
 for(const k of ['visual','collision']){
  const upload=await fetch(base+'/api/upload?name='+k+'.glb',{method:'POST',headers:{Cookie:cookie},body:tinyGLB()});
  assert.equal(upload.status,200);customAssets[k]=(await upload.json()).key;
 }
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0u0AAAAASUVORK5CYII=','base64');
 assert.equal((await fetch(base+'/api/upload-texture?name=floor.png',{method:'POST',body:png})).status,401);
 assert.equal((await fetch(base+'/api/upload-texture?name=floor.png',{method:'POST',headers:{Cookie:cookie},body:Buffer.from('not an image')})).status,400);
 for(const k of ['floorTexture','wallsTexture']){
  const upload=await fetch(base+'/api/upload-texture?name='+k+'.png',{method:'POST',headers:{Cookie:cookie},body:png});
  assert.equal(upload.status,200);customAssets[k]=(await upload.json()).key;
 }
 const custom=await fetch(base+'/api/publish',{method:'POST',headers,body:JSON.stringify({config:{title:'Otro cliente',studio:{clickWalk:true,recipient:'secret',contact:{email:'demo@example.org',web:'javascript:alert(1)',private:'secret'}},recipient:'secret',logoEnabled:true,language:'fr',description:'Découvrez ce projet.',height:1.2,precision:50,experience:{walkMargin:7,pauseOrbit:false,mobileLogoScale:180},placement:{x:80,y:25,size:12},look:{exposure:1.25,ao:.4,shadow:true,hdri:false,antialias:false,resolution:.8,lightMode:'neutral',environment:{floor:{material:'solid',color:'#ffffff',metalness:.3,reflection:.8,roughness:.65,tile:3},walls:{material:'solid',color:'#e4e6ed',height:6,margin:4,reflection:.4,roughness:.7,metalness:.1}}}},assets:customAssets})});
 assert.equal(custom.status,200);
 const customShare=(await custom.json()).url.split('/').pop();
 const customConfig=await fetch(base+'/api/public/'+customShare+'/config').then(r=>r.json());
 assert.deepEqual(customConfig.studio,{clickWalk:true,contact:{name:'',email:'demo@example.org'}});
 assert.ok(!JSON.stringify(customConfig).includes('secret'));
 assert.equal(customConfig.logo,null);assert.equal(customConfig.logoEnabled,false);assert.equal(customConfig.ground.texture,null);assert.equal(customConfig.title,'Otro cliente');assert.ok(customConfig.lights.every(l=>l.color==='#ffffff'));
 console.log('PASS: custom customer scene does not inherit pilot logo, floor or colored lights');
 const publicView=await fetch(base+(await fetch(base+'/r/'+customShare,{redirect:'manual'})).headers.get('location'));
 assert.equal(publicView.status,200);assert.doesNotMatch(await publicView.text(),/Parquecor/);
 assert.equal(customConfig.player.eyeHeight,1.2);assert.equal(customConfig.collisionSettings.precision,50);assert.equal(customConfig.language,'fr');assert.equal(customConfig.experience.walkMargin,7);assert.equal(customConfig.logoPlacement.x,80);assert.equal(customConfig.look.ao,.4);assert.equal(customConfig.look.environment.floor.material,'solid');assert.equal(customConfig.look.environment.floor.metalness,.3);assert.equal(customConfig.look.environment.walls.color,'#e4e6ed');assert.equal(customConfig.look.environment.walls.height,6);assert.equal(customConfig.look.environment.walls.margin,4);
 assert.equal(customConfig.look.environment.floor.tile,3);
 for(const k of ['floor','walls']){
  const image=await fetch(base+customConfig.surfaceTextures[k]);
  assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
 }
 const clean=await fetch(base+'/api/publish',{method:'POST',headers,body:JSON.stringify({config:{title:'Sin texturas'},assets:{visual:customAssets.visual,collision:customAssets.collision}})});
 const cleanShare=(await clean.json()).url.split('/').pop();
 const cleanConfig=await fetch(base+'/api/public/'+cleanShare+'/config').then(r=>r.json());
 assert.deepEqual(cleanConfig.surfaceTextures,{});assert.equal((await fetch(base+'/api/public/'+cleanShare+'/floorTexture')).status,404);
 console.log('PASS: independent texture upload, public delivery, invalid image rejection, and clean next project');
 assert.deepEqual(Buffer.from(await fetch(base+customConfig.visual).then(r=>r.arrayBuffer())),tinyGLB());
 console.log('PASS: empty publication rejected; uploaded model delivered unchanged');
 console.log('PASS: private editor, authentication, published link, frozen config, public collision asset, anonymous write denial');
}finally{p.kill();await fs.rm(data,{recursive:true,force:true})}
