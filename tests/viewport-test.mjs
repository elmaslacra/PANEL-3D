import assert from 'node:assert/strict';
import {readViewerSize,createViewportSync} from '../source/viewer/viewport.mjs';
let rect={width:390,height:844},calls=[];
const element={getBoundingClientRect:()=>rect};
const resize=createViewportSync(element,(w,h)=>calls.push([w,h]));
assert.equal(resize(),true);
assert.equal(resize(),false);
rect={width:844,height:390};
assert.equal(resize(),true);
assert.deepEqual(calls,[[390,844],[844,390]]);
// Browser toolbar/fullscreen and editor preview can resize without a window event.
rect={width:748.3,height:327.8};assert.equal(resize(),true);
assert.deepEqual(calls.at(-1),[748,328]);
rect={width:0,height:0};assert.equal(readViewerSize(element),null);assert.equal(resize(),false);
rect={width:748,height:328};assert.equal(resize(),false);
assert.equal(resize(true),true);
assert.equal(calls.length,4);
console.log('PASS: portrait/landscape reconciliation, late layout change, fractional sizes, hidden viewport and forced sync');
