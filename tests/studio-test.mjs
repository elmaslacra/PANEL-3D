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
