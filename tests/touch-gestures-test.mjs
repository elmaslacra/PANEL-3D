import assert from 'node:assert/strict';
import {bindJumpInput,guardPointerSurface} from '../source/viewer/touch-gestures.mjs';
function target(){
 const handlers=new Map();
 return {handlers,addEventListener(name,fn,opts){handlers.set(name,{fn,opts})},fire(name,props={}){
  const event={cancelable:true,button:0,detail:1,pointerType:'touch',prevented:false,preventDefault(){this.prevented=true},...props};
  handlers.get(name)?.fn(event);return event;
 }};
}
const jump=target();let count=0;bindJumpInput(jump,()=>count++);
for(let i=0;i<8;i++){
 jump.fire('pointerdown');const start=jump.fire('touchstart');const end=jump.fire('touchend');jump.fire('click');
 assert.ok(start.prevented&&end.prevented);
}
assert.equal(count,8);
assert.equal(jump.handlers.get('touchstart').opts.passive,false);
assert.ok(jump.fire('dblclick').prevented);
jump.fire('pointerdown',{pointerType:'mouse'});jump.fire('click',{pointerType:'mouse',detail:1});
assert.equal(count,9);
jump.fire('click',{pointerType:'',detail:0});assert.equal(count,10);
jump.fire('pointerdown',{button:2,pointerType:'mouse'});assert.equal(count,10);
const surface=target();guardPointerSurface(surface);
for(const name of ['touchstart','touchmove','touchend','dblclick'])assert.ok(surface.fire(name).prevented);
assert.equal(surface.handlers.has('pointermove'),false);
console.log('PASS: repeated touch jump, native gesture cancellation, mouse and keyboard, pointer-driven canvas retained');
