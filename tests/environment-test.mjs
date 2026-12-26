import assert from 'node:assert/strict';
import {ENVIRONMENT_DEFAULTS,normalizeEnvironment,normalizeLook,configureLook} from '../dist/look.mjs';
assert.deepEqual(normalizeEnvironment(),ENVIRONMENT_DEFAULTS);
assert.deepEqual(normalizeLook({}).environment,ENVIRONMENT_DEFAULTS);
const custom=normalizeEnvironment({floor:{color:'#ABCDEF',material:'invalid',metalness:9,reflection:-1,roughness:0},walls:{material:'invalid',color:'url(evil)',height:50,margin:-3}});
assert.equal(custom.floor.color,'#abcdef');assert.equal(custom.floor.material,'solid');assert.equal(custom.floor.metalness,1);assert.equal(custom.floor.reflection,0);assert.equal(custom.floor.roughness,.05);
assert.equal(custom.walls.color,'#d6d6d6');assert.equal(custom.walls.material,'backdrop');assert.equal(custom.walls.height,20);assert.equal(custom.walls.margin,1);
assert.deepEqual(configureLook({}, {environment:custom}).look.environment,custom);
console.log('PASS: floor and walls defaults, validation, limits, and delivery config');
