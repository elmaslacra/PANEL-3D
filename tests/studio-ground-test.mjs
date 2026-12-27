// Run after npm ci in source/viewer: node tests/studio-ground-test.mjs
import assert from 'node:assert/strict';
import * as THREE from '../source/viewer/node_modules/three/build/three.module.js';
import {studioGroundProfile,floorAt,groundGeometryFor} from '../source/viewer/studio-ground.mjs';
import {AdaptiveCollisionWorld} from '../source/viewer/collision-world.mjs';
import {normalizeLook} from '../source/viewer/look.mjs';
const root=new THREE.Group(),deck=new THREE.Mesh(new THREE.BoxGeometry(8,.3,5)),pool=new THREE.Mesh(new THREE.BoxGeometry(3,.1,2));
deck.position.set(12,.15,4);pool.position.set(-5,-1,7);root.add(deck,pool);
const profile=studioGroundProfile(root,0);
assert.equal(profile.regions.length,1);
assert.ok(floorAt(profile,-5,7)<-1.05);assert.equal(floorAt(profile,12,4),0);
const studio=new THREE.Mesh(groundGeometryFor(60,profile,2),new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
const down=new THREE.Vector3(0,-1,0),ray=(x,z)=>new THREE.Raycaster(new THREE.Vector3(x,5,z),down).intersectObject(studio)[0];
assert.ok(ray(-5,7).point.y<-1.05);assert.equal(ray(12,4).point.y,0);
const world=new AdaptiveCollisionWorld({floorY:0,floorSize:60});world.floorProfile=profile;world.fromModel(root);
assert.ok(world.rayIntersect(new THREE.Ray(new THREE.Vector3(-5,5,7),down)).position.y<-.9);
assert.equal(world.rayIntersect(new THREE.Ray(new THREE.Vector3(20,5,20),down)).position.y,0);
assert.equal(normalizeLook({}).toneMapping,'aces');assert.equal(normalizeLook({toneMapping:'neutral'}).toneMapping,'neutral');
console.log('PASS: subgrade studio floor, matching physical support, existing tone mapping preserved');
