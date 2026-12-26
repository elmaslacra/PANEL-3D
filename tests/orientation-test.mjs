import assert from 'node:assert/strict';
import {portableKind,needsLandscape,installOrientationGate} from '../source/viewer/orientation.mjs';
const mobile={userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',platform:'iPhone',touchPoints:5,coarse:true,screenWidth:390,screenHeight:844};
const ipad={userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit',platform:'MacIntel',touchPoints:5,coarse:false,screenWidth:1024,screenHeight:1366};
const androidTablet={userAgent:'Mozilla/5.0 (Linux; Android 15; Tablet) AppleWebKit',touchPoints:10,coarse:true,screenWidth:800,screenHeight:1280};
const androidPhone={userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel) Mobile Safari',touchPoints:5,coarse:true,screenWidth:412,screenHeight:915};
const desktop={userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',platform:'Win32',touchPoints:0,coarse:false,screenWidth:1080,screenHeight:1920};
const hybrid={...desktop,touchPoints:10};
assert.equal(portableKind(mobile),'phone');
assert.equal(portableKind(ipad),'tablet');
assert.equal(portableKind(androidTablet),'tablet');
assert.equal(portableKind(androidPhone),'phone');
assert.equal(portableKind(desktop),'desktop');
assert.equal(portableKind(hybrid),'desktop');
assert.equal(portableKind({...desktop,touchPoints:5,coarse:true,screenWidth:700,screenHeight:1120}),'tablet');
for(const device of ['tablet','phone']){
 assert.equal(needsLandscape({device,width:390,height:844,screenOrientation:'portrait-primary'}),true);
 assert.equal(needsLandscape({device,width:844,height:390,screenOrientation:'landscape-primary'}),false);
 assert.equal(needsLandscape({device,width:844,height:390,screenOrientation:'portrait-primary'}),true);
 assert.equal(needsLandscape({device,width:390,height:844,screenOrientation:'landscape-primary'}),true);
 assert.equal(needsLandscape({device,width:844,height:390,legacyAngle:90}),false);
 assert.equal(needsLandscape({device,width:390,height:844,legacyAngle:0}),true);
}
assert.equal(needsLandscape({device:'desktop',width:400,height:900,screenOrientation:'portrait-primary'}),false);
console.log('PASS: iPhone, Android phone, Android tablet, desktop-UA iPad, touch laptop, portrait/landscape rotation and narrow desktop');

const nodes=new Map();
for(const id of ['orientation-gate','orientation-title','orientation-description','heading','viewer','panel','crosshair','mode-hint','jump-button','height-toggle','touch-controls']){
 nodes.set(id,{dataset:{},hidden:true,inert:false,focus(){this.focused=true},getClientRects(){return [1]},isConnected:true});
}
const doc={getElementById:id=>nodes.get(id),documentElement:{dataset:{}},body:{}};doc.activeElement=doc.body;
const mockWin=new EventTarget();
Object.assign(mockWin,{innerWidth:390,innerHeight:844,navigator:{userAgent:mobile.userAgent,platform:mobile.platform,maxTouchPoints:5},screen:{width:390,height:844,orientation:Object.assign(new EventTarget(),{type:'portrait-primary'})},matchMedia:q=>Object.assign(new EventTarget(),{matches:q.includes('coarse')||q.includes('portrait')})});
mockWin.top=mockWin;mockWin.location={origin:'http://localhost'};
const gate=installOrientationGate(mockWin,doc),calls=[];
gate.setOnChange(blocked=>calls.push(blocked));
assert.equal(gate.blocked,true);assert.equal(nodes.get('orientation-gate').hidden,false);assert.equal(nodes.get('panel').inert,true);
mockWin.innerWidth=844;mockWin.innerHeight=390;mockWin.screen.orientation.type='landscape-primary';mockWin.dispatchEvent(new Event('resize'));
assert.equal(gate.blocked,false);assert.equal(nodes.get('orientation-gate').hidden,true);assert.equal(nodes.get('panel').inert,false);
mockWin.innerWidth=390;mockWin.innerHeight=844;mockWin.screen.orientation.type='portrait-primary';mockWin.dispatchEvent(new Event('orientationchange'));
assert.equal(gate.blocked,true);assert.deepEqual(calls,[true,false,true]);
console.log('PASS: gate opens, unlocks after rotation, then safely reopens on portrait');
