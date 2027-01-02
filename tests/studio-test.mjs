import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {studioOptions} from '../source/viewer/studio.mjs';
assert.deepEqual(studioOptions({name:'interno',recipient:'privado',entry:{position:[1,2],direction:[0,1,2]}}),{clickWalk:false});
const entry={position:[1,2,3],direction:[0,0,-1]};
assert.deepEqual(studioOptions({entry,contact:{web:'data:text/html,hi',email:'x\n@example.org'}}),{entry,clickWalk:false});
for(const file of ['editor.js','editor.css','index.html','kit.mjs','delivery-vendor.mjs'])
 assert.deepEqual(await fs.readFile('dist/'+file),await fs.readFile('source/editor/'+file));
const html=await fs.readFile('dist/index.html','utf8');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(ids.length,new Set(ids).size);
for(const tab of html.matchAll(/data-tab="([^"]+)"/g))assert.ok(ids.includes(tab[1]));
console.log('PASS: studio options, privacy, editor parity and unique controls');

import {studioPresets,presetTitle} from '../source/editor/park-preset.mjs';
assert.deepEqual(await fs.readFile('dist/park-preset.mjs'),await fs.readFile('source/editor/park-preset.mjs'));
const base=[{title:'Vivienda'},{title:'General'}];
const custom={id:'local',updated:1,title:'PARQUES INFANTILES',settings:{height:1.15,precision:70,jump:.4,look:{exposure:.7}}};
const other={title:'Parques infantiles exteriores',settings:{}};
const once=await studioPresets(base,[other,custom,{preferences:true}],async (row,old)=>{
 assert.equal(old,custom);
 assert.deepEqual(row,{...custom,title:'Parque infantil'});
 return {id:old.id,updated:2};
});
assert.deepEqual(once,[base[0],{...custom,title:'Parque infantil',updated:2},base[1],other]);
const unexpected=()=>assert.fail('Se intentó volver a escribir una plantilla');
assert.deepEqual(await studioPresets(base,[other,once[1]],unexpected),once);
assert.deepEqual(await studioPresets(base,[],unexpected),base);
assert.equal(presetTitle('  Parques   Infantiles '),'Parque infantil');
assert.equal(presetTitle(other.title),other.title);
assert.deepEqual(await studioPresets(base,[custom,once[1]],unexpected),[...base,custom,once[1]]);
