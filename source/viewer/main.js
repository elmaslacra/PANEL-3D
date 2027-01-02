import {studioOptions,mountContact} from './studio.mjs';

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { AdaptiveCollisionWorld, makePlayer, cameraY, resolveMovement, isGrounded, jumpVelocity } from './collision-world.mjs';
import { Capsule } from 'three/addons/math/Capsule.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { configureLook,normalizeLook } from './look.mjs';
import {studioGroundProfile,groundGeometryFor} from './studio-ground.mjs';
import {configureGenericScene} from './project-config.mjs';
import {normalizeExperience,DirectionInput,walkArea,limitPoint,withinArea,PanoramaMotion,logoLayout} from './experience.mjs';
import {createAutoFullscreen} from './fullscreen.mjs';
import {bindJumpInput,guardPointerSurface} from './touch-gestures.mjs';
import {readViewerSize,createViewportSync} from './viewport.mjs';
import {installOrientationGate} from './orientation.mjs';
import {normalizeDelivery} from './delivery-language.mjs';
import {translate,localizeStatic,poseHintKey} from './i18n.mjs';
import baseConfig from './scene-config.json';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';


// ==========================================
// 1. CONFIGURACIÓN DEL PERSONAJE
// ==========================================

const base = import.meta.env.BASE_URL;
const params=new URLSearchParams(location.search);
const publishedSlug=location.pathname.match(/^\/([a-z0-9][a-z0-9-]{0,63})\/?$/)?.[1];
if(publishedSlug&&!params.has('published')&&publishedSlug!=='viewer')params.set('published',publishedSlug);
const previewId=params.get('previewId');
let incoming=null,malformedLink=false;
try{const encoded=params.get('config')||(location.hash?decodeURIComponent(location.hash.slice(1)):null);if(encoded)incoming=JSON.parse(encoded);}catch{malformedLink=true;}
let language=normalizeDelivery({language:incoming?.language||params.get('lang')}).language;
const t=key=>translate(language,key);
document.documentElement.lang=language;localizeStatic(document,t);
const orientation=installOrientationGate(window,document,language);
let selectedProfile='native';
function reportPreview(state,message=''){
  if(previewId&&window.parent!==window)window.parent.postMessage({type:'factory-preview',id:previewId,status:state,message,profile:selectedProfile},location.origin);
}
function reportError(message){const label=document.querySelector('#status');if(label){label.textContent=message;label.dataset.error='true';}const enter=document.querySelector('#enter');if(enter)enter.disabled=true;reportPreview('error',message)}
window.addEventListener('error',e=>{if(e.error||e.message){console.error(e.error||e.message);if(!document.querySelector('#status')?.dataset.error)reportError(t('unexpected'))}});
window.addEventListener('unhandledrejection',e=>{console.error(e.reason);if(!document.querySelector('#status')?.dataset.error)reportError(t('unexpected'))});
reportPreview('loading',t('initializing'));
// The bundle is placed in viewer/assets; resolve all paths from its own URL
// rather than the address bar (which can change during sign-in redirects).
const viewerBase=import.meta.env.DEV?new URL(base,location.href):new URL('../',import.meta.url);
const asset=p=>new URL(p,viewerBase).href;
function accessMessage(status){return status===401||status===403?t('restricted'):null}
async function loadPublishedConfig(id){
 const response=await fetch('/api/public/'+encodeURIComponent(id)+'/config',{credentials:'same-origin',cache:'no-store'});
 if(!response.ok)throw Error(accessMessage(response.status)||t('configError')+' (HTTP '+response.status+')');
 if(!response.headers.get('content-type')?.includes('application/json'))throw Error(t('configInvalid'));
 return response.json();
}
// The generic configuration is compiled into the viewer. A direct
// authenticated link no longer needs a second JSON request before starting.
let config;
try{config=params.has('published')?await loadPublishedConfig(params.get('published')):structuredClone(baseConfig);}
catch(error){reportError(error.message);throw error;}
if(malformedLink&&!params.has('published')){reportError(t('brokenLink'));throw Error(t('brokenLink'));}
if(!params.has('published') && incoming){
 try{
  const patch=incoming;config.studio=patch.studio;
  const num=(v,d,min,max)=>Number.isFinite(+v)?Math.min(max,Math.max(min,+v)):d;
  config.player.eyeHeight=num(patch.height,config.player.eyeHeight,.6,1.9);
  config.player.jumpHeight=patch.jumpEnabled===false?0:num(patch.jump,config.player.jumpHeight,0,1.0);
  config.player.crouchEnabled=patch.crouchEnabled!==false;
  config.collisionSettings.precision=num(patch.precision,config.collisionSettings.precision,0,100);
  if(patch.title){config.title=String(patch.title).slice(0,100);config.heading=config.title;config.enterLabel='Entrar al recorrido';}
  if(patch.visual?.startsWith('blob:')&&patch.collision?.startsWith('blob:')) {selectedProfile='custom';config.visual=patch.visual;config.collision=patch.collision;configureGenericScene(config);}
  if(patch.logo?.startsWith('blob:')||patch.logo?.startsWith('data:image/'))config.logo=patch.logo;
  config.logoPlacement=patch.placement;
  config.logoEnabled=patch.logoEnabled!==false;
  config.experience=normalizeExperience(patch.experience);
  Object.assign(config,normalizeDelivery(patch));
  if(patch.look)configureLook(config,patch.look);
  config.surfaceTextures=Object.fromEntries(['floor','walls'].filter(k=>typeof patch.surfaceTextures?.[k]==='string'&&patch.surfaceTextures[k].startsWith('blob:')).map(k=>[k,patch.surfaceTextures[k]]));
 }catch(e){console.warn('Configuración inválida',e);}
}
if(!config.visual||!config.collision){reportError('No hay ningún modelo cargado.');throw Error('No hay ningún modelo cargado.');}
const delivery=normalizeDelivery(config);
language=delivery.language;document.documentElement.lang=language;localizeStatic(document,t);orientation.setLanguage(language);
// An explicitly supplied description is rendered literally, never as HTML.
// With no custom copy the viewer supplies a neutral text in the chosen language.
config.description=delivery.description||t('defaultDescription');
config.enterLabel=t('enter');
config.navigationParameters=[];
document.querySelector('#nav-settings-details').hidden=true;
const look=normalizeLook(config.look);
const experience=normalizeExperience(config.experience);
let navigationArea=null,overviewBounds=null;
const panorama=new PanoramaMotion();

const physicalSettings={...config.player,...config.collisionSettings,floorY:config.ground.y,floorSize:config.ground.size};
let precision=config.collisionSettings?.precision??100;
let standingEyeHeight=config.player.eyeHeight;
let crouched=!!config.player.startCrouched;
const crouchHeight=()=>Math.min(standingEyeHeight,Math.max(config.player.minCrouchHeight??.45,standingEyeHeight*(config.player.crouchRatio??.73)));
let eyeHeight=crouched?crouchHeight():standingEyeHeight;
let worldReady=false;
const walkSpeed = config.player.walkSpeed;
const gravity = config.player.gravity??9.81;
let jumpHeight=config.player.jumpHeight??0;
let jumpBuffer=0;
document.title = config.title;
document.querySelector('#panel h1').textContent = config.heading;
document.querySelector('#panel > p').textContent = config.description;
document.querySelector('#enter').textContent = config.enterLabel;
const logo=document.querySelector('#heading img'),heading=document.querySelector('#heading');
const viewer=document.querySelector('#viewer');
if(config.logo)logo.src = asset(config.logo);else logo.removeAttribute('src');
const place={x:50,y:9,size:15,...config.logoPlacement};
heading.style.cssText='position:fixed;transform:translate(-50%,-50%);pointer-events:none;z-index:18;';
logo.style.cssText='width:100%;height:auto;max-height:min(20dvh,150px);object-fit:contain;display:block;';
if(!config.logo||config.logoEnabled===false)heading.hidden=true;
function positionLogo(){
 const size=readViewerSize(viewer);if(!size)return;
 const w=size.width,h=size.height,mobile=orientation.device!=='desktop'||matchMedia('(pointer:coarse)').matches||w<600;
 const width=logoLayout(w,h,Math.max(5,Math.min(40,place.size??15)),experience.mobileLogoScale,mobile);
 heading.style.width=width+'px';
 const halfW=width/2,halfH=(logo.getBoundingClientRect().height||width*.45)/2;
 const x=Math.max(halfW+12,Math.min(w-halfW-12,w*place.x/100));
 const y=Math.max(halfH+16,Math.min(h-halfH-16,h*place.y/100));
 heading.style.left=x+'px';heading.style.top=y+'px';
 // Keep the pause control on the opposite side to a top-corner logo.
 document.documentElement.style.setProperty('--pause-left',x>w*.65&&y<h*.28?'max(14px, env(safe-area-inset-left))':'auto');
 document.documentElement.style.setProperty('--pause-right',x>w*.65&&y<h*.28?'auto':'max(14px, env(safe-area-inset-right))');
}
logo.addEventListener('load',positionLogo);window.addEventListener('resize',positionLogo);positionLogo();

document.querySelector('#heading img').alt = config.title;

// ==========================================
// 2. RENDERIZADO
// ==========================================

const renderQuality=config.renderQuality??{};
const isTouchDevice=matchMedia('(pointer: coarse)').matches;
const pixelRatioCap=isTouchDevice?(renderQuality.mobilePixelRatio??1):(renderQuality.desktopPixelRatio??1);
let renderer;try {renderer=new THREE.WebGLRenderer({antialias:renderQuality.antialias??false});}catch(error){reportError(t('webgl'));throw error;}

window.addEventListener('pagehide',()=>{try{renderer.setAnimationLoop(null);if(typeof composer!=='undefined'&&composer){for(const pass of composer.passes)pass.dispose?.();composer.dispose()}renderer.dispose();renderer.forceContextLoss()}catch{}},{once:true});
renderer.domElement.addEventListener('webglcontextlost',event=>{event.preventDefault();reportError(t('contextLost'))});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = look.toneMapping==='neutral' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = config.exposure ?? 1;

const initialViewport=readViewerSize(viewer)||{width:Math.max(1,window.innerWidth),height:Math.max(1,window.innerHeight)};
renderer.setSize(initialViewport.width,initialViewport.height,false);

const studio=look.environment;
renderer.setClearColor(new THREE.Color(studio.walls.color));

renderer.setPixelRatio(
    Math.max(.5,Math.min(window.devicePixelRatio,pixelRatioCap)*look.resolution)
);

renderer.shadowMap.enabled = look.shadow;
renderer.shadowMap.type = THREE.PCFShadowMap;

viewer.appendChild(renderer.domElement);

// ==========================================
// 3. ESCENA
// ==========================================

const scene = new THREE.Scene();

// ==========================================
// 4. HDRI Y REFLEJOS
// ==========================================

const pmrem = new THREE.PMREMGenerator(renderer);

if(look.hdri&&look.toneMapping==='neutral'&&look.lightMode==='neutral'){
 const room=new RoomEnvironment();
 const target=pmrem.fromScene(room,.05);
 scene.environment=target.texture;
 scene.environmentRotation.y=THREE.MathUtils.degToRad(look.hdriRotation);
 room.dispose();pmrem.dispose();
 window.addEventListener('pagehide',()=>target.dispose(),{once:true});
}else if(look.hdri&&config.environment)new RGBELoader()
    .load(asset(config.environment), (hdr) => {

        const envMap = pmrem
            .fromEquirectangular(hdr)
            .texture;

        scene.environment = envMap;
        scene.environmentRotation.y=THREE.MathUtils.degToRad(look.hdriRotation);

        hdr.dispose();
        pmrem.dispose();

    }, undefined, (error) => {
        console.error('Error cargando HDRI:', error);
        pmrem.dispose();
    });

// ==========================================
// 5. CÁMARA
// ==========================================

const camera = new THREE.PerspectiveCamera(
    65,
    initialViewport.width / initialViewport.height,
    0.04,
    1000
);

camera.position.set(4, 5, 11);
camera.lookAt(0, 1, 0);
const droneCamera=new THREE.PerspectiveCamera(56,camera.aspect,.04,1000);
let composer=null;
if(look.ao>0){
 const target=new THREE.WebGLRenderTarget(initialViewport.width,initialViewport.height,{type:THREE.HalfFloatType,samples:look.antialias?Math.min(renderer.capabilities.maxSamples||0,4):0});
 composer=new EffectComposer(renderer,target);
 composer.setPixelRatio(renderer.getPixelRatio());
 composer.addPass(new RenderPass(scene,camera));
 const gtao=new GTAOPass(scene,camera,initialViewport.width,initialViewport.height);
 gtao.blendIntensity=look.ao;
 composer.addPass(gtao);composer.addPass(new OutputPass());
}


// ==========================================
// 6. CONTROLES EN PRIMERA PERSONA
// ==========================================

const controls = new PointerLockControls(
    camera,
    renderer.domElement
);

const panel = document.querySelector('#panel');
const enter = document.querySelector('#enter');
const status = document.querySelector('#status');
const statusObserver=new MutationObserver(()=>{if(enter.disabled&&status.textContent.startsWith(t('loading'))||enter.disabled&&status.textContent.startsWith(t('preparing')))reportPreview('loading',status.textContent)});
statusObserver.observe(status,{childList:true,characterData:true,subtree:true});
const crosshair = document.querySelector('#crosshair');
const touchControls = document.querySelector('#touch-controls');
const exitTour = document.querySelector('#exit-tour');
const fullscreenToggle=document.querySelector('#fullscreen-toggle'),fullscreenHint=document.querySelector('#fullscreen-hint');
const fullElement=()=>document.fullscreenElement||document.webkitFullscreenElement;
const fullRequest=()=>document.documentElement.requestFullscreen||document.documentElement.webkitRequestFullscreen||document.documentElement.webkitRequestFullScreen;
const fullSupported=()=>!!fullRequest()&&(document.fullscreenEnabled!==false||!!document.webkitFullscreenEnabled);
const autoFullscreen=createAutoFullscreen({
  eligible:()=>orientation.device!=='desktop'&&window.self===window.top&&!orientation.blocked&&fullSupported(),
  active:()=>!!fullElement()||navigator.standalone===true||matchMedia('(display-mode: standalone)').matches,
  request:()=>fullRequest().call(document.documentElement)
});
// A touch pointerup or click has transient activation, unlike device rotation.
// Request on rotation when allowed and otherwise on the first actual gesture.
document.addEventListener('pointerup',e=>{if(e.isTrusted)autoFullscreen.gesture()},true);
document.addEventListener('click',e=>{if(e.isTrusted)autoFullscreen.gesture()},true);

function syncFullscreen(){
 fullscreenToggle.hidden=!fullSupported();
 const full=!!fullElement(),label=t(full?'exitFullscreen':'fullscreen');
 fullscreenToggle.setAttribute('aria-pressed',String(full));fullscreenToggle.setAttribute('aria-label',label);fullscreenToggle.title=label;
}
let hintTimer;
function notifyFullscreen(){fullscreenHint.textContent=t('fullscreenUnavailable');fullscreenHint.hidden=false;clearTimeout(hintTimer);hintTimer=setTimeout(()=>fullscreenHint.hidden=true,4200)}
async function requestFull(explicit=false){
 const root=document.documentElement;
 const request=fullRequest();
 if(fullElement()){
  if(explicit){try{await (document.exitFullscreen||document.webkitExitFullscreen).call(document)}catch{notifyFullscreen()}}
  return;
 }
 if(!fullSupported()){if(explicit)notifyFullscreen();return}
 try{await request.call(root);syncFullscreen()}catch{if(explicit)notifyFullscreen()}
}
fullscreenToggle.addEventListener('click',()=>requestFull(true));
document.addEventListener('fullscreenchange',syncFullscreen);
document.addEventListener('webkitfullscreenchange',syncFullscreen);
syncFullscreen();

const heightToggle=document.querySelector('#height-toggle');
const jumpButton=document.querySelector('#jump-button');
function updateCrouchLabel(){const label=crouched?t('stand'):t('crouch');heightToggle.querySelector('.control-label').textContent=label;heightToggle.setAttribute('aria-label',crouched?t('standAria'):t('crouch'));heightToggle.setAttribute('aria-pressed',String(crouched));heightToggle.querySelector('.crouch-icon').textContent=crouched?'↑':'↓'}
const enableJump=()=>jumpHeight>0;
function requestJump(){if(worldReady&&enableJump()&&(touchActive||controls.isLocked))jumpBuffer=.16;}
bindJumpInput(jumpButton,requestJump);
const modeHint=document.querySelector('#mode-hint');
let requestingLock=false;
const touchMode = orientation.device!=='desktop'||matchMedia('(pointer: coarse)').matches ||
    navigator.maxTouchPoints > 0 && matchMedia('(any-pointer: coarse)').matches ||
    !renderer.domElement.requestPointerLock;
const touchKeys = new DirectionInput();
const padPointers=new Map();
const pad=touchControls.querySelector('.direction-pad');
guardPointerSurface(pad);
function syncPad(){for(const button of pad.querySelectorAll('[data-key]'))button.classList.toggle('pressed',touchKeys.has(button.dataset.key))}
function clearTouch(){touchKeys.clear();padPointers.clear();lookPointer=null;syncPad()}
function directionAt(x,y){const button=document.elementFromPoint(x,y)?.closest('[data-key]');return button&&pad.contains(button)?button.dataset.key:null}
const lookRotation = new THREE.Euler(0, 0, 0, 'YXZ');
let touchActive = false;
let lookPointer = null;
let lookX = 0;
let lookY = 0;

document.querySelector('#desktop-instructions').hidden = touchMode;
if(config.player.jumpHeight<=0)document.querySelector('#desktop-instructions p:nth-child(3)').hidden=true;
if(config.player.crouchEnabled===false)document.querySelector('#desktop-instructions p:nth-child(4)').hidden=true;
document.querySelector('#touch-instructions').hidden = !touchMode;
if(!enableJump())document.querySelector('#touch-look-instruction').textContent=t('touchNoJump');

function activateDragTour() {
    if(orientation.blocked)return;
    requestingLock=false;
    touchActive=true;
    panorama.cancel();
    exitTour.hidden=false;
    document.body.classList.remove('is-overview');
    panel.hidden=true;
    crosshair.hidden=false;
    touchControls.hidden=false;
    renderer.domElement.classList.add('touch-look');
    // Do not focus the pause button on touch devices; it can steal gestures.
    modeHint.textContent=touchMode?t('touchHint'):t('dragHint');
    modeHint.hidden=false;
    heightToggle.hidden=config.player.crouchEnabled===false;
    jumpButton.hidden=!enableJump();
    updateCrouchLabel();
}
enter.addEventListener('click', () => {
    if (enter.disabled||orientation.blocked) return;
    if(orientation.device!=='desktop')autoFullscreen.gesture();
    if (touchMode || window.self !== window.top) {
        activateDragTour(); return;
    }
    requestingLock=true;
    try { controls.lock(); } catch { activateDragTour(); return; }
    setTimeout(()=>{if(requestingLock && !controls.isLocked) activateDragTour();},800);
});

function showPanel() {
    destination=null;press=null;
    requestingLock=false;
    touchActive = false;
    panorama.reset();
    exitTour.hidden=true;
    document.body.classList.add('is-overview');
    modeHint.hidden=true;
    heightToggle.hidden=true;
    jumpButton.hidden=true;
    jumpBuffer=0;
    touchControls.hidden = true;
    renderer.domElement.classList.remove('touch-look');
    panel.hidden = false;
    panel.classList.add('is-paused');
    if(worldReady&&!status.dataset.error)status.textContent=t('panoramaHint');
    crosshair.hidden = true;

    enter.textContent = t('resume');

    keys.clear();
    clearTouch();
    if(!orientation.blocked)enter.focus();
}

exitTour.addEventListener('click', showPanel);
controls.addEventListener('unlock', showPanel);

controls.addEventListener('lock', () => {
    if(orientation.blocked){controls.unlock();return;}
    requestingLock=false;
    touchActive=false;
    panorama.cancel();
    exitTour.hidden=true;
    document.body.classList.remove('is-overview');
    touchControls.hidden=true;
    modeHint.hidden=false;
    modeHint.textContent=t('desktopHint');
    panel.hidden = true;
    crosshair.hidden = false;
});

// Delegate the full D-pad gesture to the pad, and track each pointer separately.
pad.addEventListener('pointerdown',event=>{
 if(!touchActive||event.button!==0)return;
 const direction=directionAt(event.clientX,event.clientY);if(!direction)return;
 event.preventDefault();
 try{pad.setPointerCapture(event.pointerId)}catch{}
 padPointers.set(event.pointerId,direction);touchKeys.press(event.pointerId,direction);syncPad();
});
window.addEventListener('pointermove',event=>{
 if(!padPointers.has(event.pointerId))return;
 if(event.pointerType==='mouse'&&!(event.buttons&1)){releasePointer(event);return;}
 const direction=directionAt(event.clientX,event.clientY);
 if(direction===padPointers.get(event.pointerId))return;
 padPointers.set(event.pointerId,direction);touchKeys.press(event.pointerId,direction);syncPad();
});
function releasePointer(event){
 padPointers.delete(event.pointerId);touchKeys.release(event.pointerId);if(event.pointerId===lookPointer)lookPointer=null;syncPad();
}
for(const type of ['pointerup','pointercancel'])window.addEventListener(type,releasePointer,true);
pad.addEventListener('lostpointercapture',event=>{if(event.target===pad)releasePointer(event)});
document.addEventListener('visibilitychange',()=>{if(document.hidden){panorama.cancel();keys.clear();clearTouch();jumpBuffer=0;if(touchActive)showPanel();else if(controls.isLocked)controls.unlock();}});
window.addEventListener('pagehide',clearTouch);
document.addEventListener('contextmenu',event=>{if(pad.contains(event.target)||touchActive)event.preventDefault()});

const canvas = renderer.domElement;
const tourFeatures=studioOptions(config.studio);
mountContact(tourFeatures.contact,language);
// Pick a destination only on an intentional tap in first person. Keep normal physics.
let destination=null,press=null,walkDeadline=0;
if(tourFeatures.clickWalk){
 canvas.addEventListener('pointerdown',e=>{
  if(e.button===0&&e.isPrimary&&panel.hidden&&!orientation.blocked)
   press={id:e.pointerId,x:e.clientX,y:e.clientY,time:performance.now()};
 });
 canvas.addEventListener('pointermove',e=>{
  if(press?.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>7)press=null;
 });
 canvas.addEventListener('pointercancel',()=>{press=null});
 canvas.addEventListener('pointerup',e=>{
  if(press?.id!==e.pointerId)return;
  const start=press;press=null;
  if(!panel.hidden||orientation.blocked||!worldReady||performance.now()-start.time>450)return;
  const box=canvas.getBoundingClientRect(),raycaster=new THREE.Raycaster();
  const point=controls.isLocked?new THREE.Vector2():new THREE.Vector2(
   2*(e.clientX-box.left)/box.width-1,1-2*(e.clientY-box.top)/box.height);
  raycaster.setFromCamera(point,camera);
  const hit=world.rayIntersect(raycaster.ray);
  destination=null;
  if(!hit||raycaster.ray.direction.y>=0||!withinArea(hit.position.x,hit.position.z,navigationArea))return;
  if(hit.triangle&&Math.abs(hit.triangle.getNormal(new THREE.Vector3()).y)<.65)return;
  destination=hit.position;
  walkDeadline=performance.now()+Math.min(15000,1000*hit.distance/walkSpeed+500);
 });
}
if(previewId&&window.parent!==window)window.addEventListener('message',e=>{
 if(e.origin!==location.origin||e.source!==window.parent||e.data?.type!=='read-entry'||e.data.id!==previewId)return;
 const entry=worldReady&&!crouched&&panel.classList.contains('is-paused')&&isGrounded(world,player)
  ?{position:feetPosition().toArray(),direction:camera.getWorldDirection(new THREE.Vector3()).toArray()}:null;
 window.parent.postMessage({type:'entry',id:previewId,entry},location.origin);
});

// The canvas owns its pinch interaction in PanoramaMotion, not the browser.
guardPointerSurface(canvas);
for(const eventName of ['gesturestart','gesturechange','gestureend']){
    document.addEventListener(eventName,event=>{
        if((touchActive||event.target===canvas||(event.target?.nodeType&&viewer.contains(event.target)))&&event.cancelable)event.preventDefault();
    },{passive:false});
}
document.body.classList.add('is-overview');

canvas.addEventListener('pointerdown', (event) => {
    if(event.button!==0||orientation.blocked)return;
    if(!touchActive&&!controls.isLocked&&overviewBounds){
        if(panorama.begin(event.pointerId,event.clientX,event.clientY,event.pointerType==='touch')){
            event.preventDefault();try{canvas.setPointerCapture(event.pointerId)}catch{}
            canvas.classList.add('orbit-dragging');
        }return;
    }
    if (!touchActive || lookPointer !== null) return;

    try{canvas.setPointerCapture(event.pointerId)}catch{}
    lookPointer = event.pointerId;
    lookX = event.clientX;
    lookY = event.clientY;
});

canvas.addEventListener('pointermove', (event) => {
    if(panorama.has(event.pointerId)){
        if(event.pointerType==='mouse'&&!(event.buttons&1)){panorama.end(event.pointerId);if(panorama.pointer===null)canvas.classList.remove('orbit-dragging');return}
        panorama.move(event.pointerId,event.clientX,event.clientY);return;
    }
    if (event.pointerId !== lookPointer) return;

    lookRotation.setFromQuaternion(camera.quaternion);
    lookRotation.y -= (event.clientX - lookX) * 0.004;
    lookRotation.x = THREE.MathUtils.clamp(
        lookRotation.x - (event.clientY - lookY) * 0.004,
        -Math.PI / 2 + 0.01,
        Math.PI / 2 - 0.01
    );
    camera.quaternion.setFromEuler(lookRotation);
    lookX = event.clientX;
    lookY = event.clientY;
});

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, (event) => {
        if(panorama.has(event.pointerId)){panorama.end(event.pointerId);if(panorama.pointer===null)canvas.classList.remove('orbit-dragging')}
        if (event.pointerId === lookPointer) lookPointer = null;
    });
}

canvas.addEventListener('wheel',event=>{
 if(orientation.blocked||touchActive||controls.isLocked||!overviewBounds)return;
 event.preventDefault();
 const pixels=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?window.innerHeight:1);
 panorama.zoomBy(Math.exp(-THREE.MathUtils.clamp(pixels,-300,300)*.0018));
},{passive:false});

document.addEventListener('pointerlockerror', () => {
    if(requestingLock) activateDragTour();
});

// ==========================================
// 7. SISTEMA DE COLISIONES
// ==========================================

const world=new AdaptiveCollisionWorld(physicalSettings);

const player = new Capsule(
    new THREE.Vector3(),
    new THREE.Vector3(),
    config.player.radius
);

const spawn = new THREE.Vector3();

const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const movement = new THREE.Vector3();


let verticalSpeed = 0;

// Colocar al personaje sobre el suelo

function feetPosition(){return new THREE.Vector3(player.start.x,player.start.y-player.radius-.015,player.start.z);}
function syncCamera(){camera.position.set(player.end.x,cameraY(player,eyeHeight,precision,physicalSettings),player.end.z);}
function placePlayer(ground){
    player.copy(makePlayer(ground,eyeHeight,precision,physicalSettings));
    syncCamera();
    verticalSpeed=0;
}

// ==========================================
// 8. TECLADO
// ==========================================


function fitPose(foot,height,fidelity){
    if(!withinArea(foot.x,foot.z,navigationArea))return null;
    const candidate=makePlayer(foot,height,fidelity,physicalSettings);
    const hit=world.capsuleIntersect(candidate);
    return !hit || hit.depth<=.025 ? candidate:null;
}
function toggleHeight(){
  if(!worldReady||config.player.crouchEnabled===false)return;
  const targetCrouch=!crouched;
  const target=targetCrouch?crouchHeight():standingEyeHeight;
  const foot=feetPosition();
  const proposed=fitPose(foot,target,precision);
  if(!proposed){modeHint.textContent=t('lowCeiling');return;}
  player.copy(proposed);crouched=targetCrouch;eyeHeight=target;
  syncCamera();
  updateCrouchLabel();
  modeHint.textContent=t(poseHintKey(crouched,touchMode));
}
heightToggle.addEventListener('click',toggleHeight);
const settingsBox=document.querySelector('#navigation-settings');
const settingsFeedback=document.querySelector('#settings-feedback');
const sliderControls=new Map();
const navParams=config.navigationParameters??[];
function formatSetting(p,value){return p.unit==='m'?value.toFixed(2).replace('.',',')+' m':Math.round(value)+p.unit;}
function refreshSettings(){
    for(const [key,{p,input,output}] of sliderControls){
        const value=key==='height'?standingEyeHeight:key==='jumpHeight'?jumpHeight:precision;
        input.value=value;output.value=formatSetting(p,value);
    }
}
function applySettings(key,value){
    if(key==='jumpHeight'){jumpHeight=value;settingsFeedback.textContent=t('adjustJump');refreshSettings();return;}
    const previous={height:standingEyeHeight,precision,eyeHeight,crouched};
    if(key==='height') standingEyeHeight=value;
    else if(key==='precision')precision=value;
    world.precision=precision;
    const target=crouched?crouchHeight():standingEyeHeight;
    if(!worldReady){eyeHeight=target;refreshSettings();return;}
    const foot=feetPosition();
    let candidate=fitPose(foot,target,precision),newCrouch=crouched,selected=target,moved=false;
    if(!candidate){candidate=fitPose(foot,crouchHeight(),precision);if(candidate){newCrouch=true;selected=crouchHeight();}}
    if(!candidate){
        // Only relocate to a nearby clear space or a prevalidated start, never silently clip the new body.
        const candidates=[];
        for(let distance of [.25,.5,.75,1,1.5])for(let i=0;i<8;i++){
            const angle=i*Math.PI/4;candidates.push(foot.clone().add(new THREE.Vector3(distance*Math.cos(angle),.025,distance*Math.sin(angle))));
        }
        candidates.push(...config.spawnCandidates.map(p=>new THREE.Vector3(...p)));
        for(const pos of candidates){
            candidate=fitPose(pos,target,precision);
            if(candidate){selected=target;newCrouch=crouched;moved=true;break;}
            candidate=fitPose(pos,crouchHeight(),precision);
            if(candidate){selected=crouchHeight();newCrouch=true;moved=true;break;}
        }
    }
    if(!candidate){
        standingEyeHeight=previous.height;precision=previous.precision;eyeHeight=previous.eyeHeight;crouched=previous.crouched;world.precision=precision;
        settingsFeedback.textContent=t('adjustNoSpace');
    }else{
        player.copy(candidate);crouched=newCrouch;eyeHeight=selected;verticalSpeed=0;syncCamera();
        settingsFeedback.textContent=moved?t('adjustMoved'):crouched?t('adjustCrouched'):t('adjustDone');
        updateCrouchLabel();
    }
    refreshSettings();
}
for(const p of navParams){
    if(!['height','precision','jumpHeight'].includes(p.key))continue;
    const wrap=document.createElement('div');wrap.className='nav-param';
    const line=document.createElement('div');line.className='nav-param-line';
    const label=document.createElement('label');label.htmlFor='setting-'+p.key;label.textContent=p.label;
    const output=document.createElement('output');output.htmlFor=label.htmlFor;line.append(label,output);
    const input=document.createElement('input');input.type='range';input.id=label.htmlFor;input.min=p.min;input.max=p.max;input.step=p.step;
    wrap.append(line,input);
    if(p.minLabel||p.maxLabel){const scale=document.createElement('div');scale.className='nav-scale';const left=document.createElement('span'),right=document.createElement('span');left.textContent=p.minLabel??'';right.textContent=p.maxLabel??'';scale.append(left,right);wrap.append(scale);}
    input.addEventListener('input',()=>{output.value=formatSetting(p,+input.value);});
    input.addEventListener('change',()=>applySettings(p.key,+input.value));
    settingsBox.append(wrap);sliderControls.set(p.key,{p,input,output});
}
refreshSettings();
if(!navParams.length) document.querySelector('#nav-settings-details').hidden=true;

const keys = new Set();
orientation.setOnChange(blocked=>{
    if(!blocked){positionLogo();if(navigator.userActivation?.isActive)autoFullscreen.landscape();return;}
    autoFullscreen.portrait();
    requestingLock=false;jumpBuffer=0;keys.clear();clearTouch();panorama.cancel();canvas.classList.remove('orbit-dragging');
    if(touchActive)showPanel();
    if(controls.isLocked)controls.unlock();
});

const movementKeys = new Set([
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight'
]);

window.addEventListener('keydown', (event) => {
    if(orientation.blocked)return;

    if (touchActive && event.code === 'Escape') {
        showPanel();
        return;
    }

    if (!controls.isLocked && !touchActive) {
        if(overviewBounds&&!event.ctrlKey&&!event.metaKey&&['+','=','-','_'].includes(event.key)){
            event.preventDefault();panorama.zoomBy(event.key==='-'||event.key==='_'?1/1.15:1.15);
        }return;
    }

    if(event.code==='Space'){event.preventDefault();if(!event.repeat)requestJump();return;}
    if(config.player.crouchEnabled!==false && event.code==='KeyC' && !event.repeat){event.preventDefault();toggleHeight();return;}
    if (!movementKeys.has(event.code)) return;

    event.preventDefault();

    keys.add(event.code);
});

window.addEventListener('keyup', (event) => {
    keys.delete(event.code);
});

window.addEventListener('blur', () => {
    panorama.cancel();canvas.classList.remove('orbit-dragging');
    jumpBuffer=0;
    keys.clear();
    clearTouch();
});

function isMoving(key,arrow){return keys.has(key)||keys.has(arrow)}

// ==========================================
// 9. ENTORNO DEL ESTUDIO (independiente del modelo y las colisiones).
// ==========================================
const floorBaseSize=config.ground.size;
let floorProfile={grade:config.ground.y,regions:[],minY:config.ground.y};
let studioFloorSize=floorBaseSize;
function studioMaterial(settings,side=THREE.FrontSide,textureURL){
 const color=new THREE.Color(settings.color);
 const material=new THREE.MeshPhysicalMaterial({
  color:color.clone().multiplyScalar(settings.metalness),
  emissive:color.clone().multiplyScalar(1-settings.metalness),
  emissiveIntensity:1,metalness:settings.metalness,roughness:settings.roughness,
  specularIntensity:settings.reflection,envMapIntensity:settings.reflection*1.6,
  toneMapped:false,side
 });
 if(textureURL){
  const texture=new THREE.TextureLoader().load(asset(textureURL),undefined,undefined,()=>console.warn('No se pudo cargar la textura del entorno.'));
  texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  material.map=texture;material.emissiveMap=texture;
 }
 return material;
}
function tileGeometry(geometry,width,height,tile){
 const uv=geometry.attributes.uv;uv.setXY(0,0,height/tile);uv.setXY(1,width/tile,height/tile);uv.setXY(2,0,0);uv.setXY(3,width/tile,0);uv.needsUpdate=true;
}
let groundGeometry=groundGeometryFor(floorBaseSize,floorProfile,studio.floor.tile);
const groundMaterial=studioMaterial(studio.floor,THREE.DoubleSide,config.surfaceTextures?.floor);
const groundMesh=new THREE.Mesh(groundGeometry,groundMaterial);
groundMesh.castShadow=false;groundMesh.receiveShadow=false;
let shadowLayer=null;
function resizeStudioFloor(size){
 studioFloorSize=size;
 const old=groundGeometry;groundGeometry=groundGeometryFor(size,floorProfile,studio.floor.tile);
 groundMesh.geometry=groundGeometry;if(shadowLayer)shadowLayer.geometry=groundGeometry;old.dispose();
}
if(look.shadow){
 shadowLayer=new THREE.Mesh(groundGeometry,new THREE.ShadowMaterial({
  color:0x000000,opacity:1,depthWrite:false,polygonOffset:true,
  polygonOffsetFactor:-1,polygonOffsetUnits:-1,side:THREE.DoubleSide
 }));
 shadowLayer.receiveShadow=true;shadowLayer.renderOrder=1;groundMesh.add(shadowLayer);
}
scene.add(groundMesh);
function addStudioWalls(area,bounds){
 if(studio.walls.material==='backdrop')return;
 const w=studio.walls,d=w.margin;
 // The four planes sit outside the permitted walking area. They never enter collision detection.
 const x0=Math.max(-area.edge,area.x-area.radius)-d,x1=Math.min(area.edge,area.x+area.radius)+d;
 const z0=Math.max(-area.edge,area.z-area.radius)-d,z1=Math.min(area.edge,area.z+area.radius)+d;
 const width=x1-x0,depth=z1-z0,height=Math.max(w.height,bounds.max.y-config.ground.y+.5);
 const cx=(x0+x1)/2,cz=(z0+z1)/2,y=config.ground.y+height/2;
 const material=studioMaterial(w,THREE.FrontSide,config.surfaceTextures?.walls);
 const add=(size,x,z,rotation)=>{
  const geometry=new THREE.PlaneGeometry(size,height,1,1);
  if(config.surfaceTextures?.walls)tileGeometry(geometry,size,height,w.tile);
  const wall=new THREE.Mesh(geometry,material);
  wall.position.set(x,y,z);wall.rotation.y=rotation;
  // Front faces face inward. From a drone camera outside, the near plane is invisible.
  wall.castShadow=false;wall.receiveShadow=false;scene.add(wall);
 };
 add(width,cx,z0,0);add(width,cx,z1,Math.PI);
 add(depth,x0,cz,Math.PI/2);add(depth,x1,cz,-Math.PI/2);
 // Expand just the visible surface if necessary; navigation bounds remain untouched.
 resizeStudioFloor(Math.max(config.ground.size,2*Math.max(Math.abs(x0),Math.abs(x1),Math.abs(z0),Math.abs(z1))));
}

// ==========================================
// 11. ILUMINACIÓN ORIGINAL
// ==========================================

// Neutral material preview needs a soft, colorless fill: use it only in the
// fidelity profile, retaining the existing lighting for ACES publications.
if(look.toneMapping==='neutral')scene.add(new THREE.HemisphereLight(0xffffff,0xe5e5e5,1.35*look.light));
const shadowLights=[];
for (const light of config.lights ?? []) {
    const source = light.type === 'directional'
      ? new THREE.DirectionalLight(look.lightMode==='neutral'?'#ffffff':light.color,light.intensity*look.light)
      : new THREE.PointLight(look.lightMode==='neutral'?'#ffffff':light.color,light.intensity*look.light);
    source.position.fromArray(light.position);
    if(look.shadow&&source.isDirectionalLight){source.castShadow=true;source.shadow.mapSize.set(2048,2048);source.shadow.bias=-.0002;source.shadow.normalBias=.02;source.shadow.intensity=look.shadowAmount;shadowLights.push(source);scene.add(source.target)}
    scene.add(source);
}

// ==========================================
// 12. CARGAR MODELO DEL CLIENTE
// ==========================================

const loader = new GLTFLoader();

loader.setMeshoptDecoder(MeshoptDecoder);
loader.setPath('');

const visualURL = asset(config.visual);
loader.load(

    visualURL,

    async (gltf) => {
        try {

        console.log('Modelo cargado correctamente');

        const mesh = gltf.scene;

        mesh.traverse((child) => {

            if(child.isLight)child.intensity*=look.light;
            if (!child.isMesh) return;

            child.castShadow = true;
            child.receiveShadow = true;

            // Conservar los materiales originales

            const mats = Array.isArray(child.material)
                ? child.material
                : [child.material];

            for (const m of mats) {

                if (
                    !m.isMeshStandardMaterial &&
                    !m.isMeshPhysicalMaterial
                ) continue;

                const overrides = config.materialOverrides ?? {};
                if (overrides.metalness !== undefined) m.metalness = overrides.metalness;
                if (overrides.roughness !== undefined) m.roughness = overrides.roughness;
                if (overrides.envMapIntensity !== undefined) m.envMapIntensity = overrides.envMapIntensity;

                // Improve texture sampling at oblique viewing angles without changing textures.
                if (renderQuality.anisotropy) {
                    const anisotropy=Math.min(renderQuality.anisotropy,renderer.capabilities.getMaxAnisotropy());
                    for (const texture of [m.map,m.normalMap,m.roughnessMap,m.metalnessMap,m.aoMap,m.emissiveMap]) {
                        if (texture?.isTexture) { texture.anisotropy=anisotropy; texture.needsUpdate=true; }
                    }
                }
                if (m.map) {
                    m.map.colorSpace =
                        THREE.SRGBColorSpace;
                }

                if (m.isMeshPhysicalMaterial) {
                    if (overrides.clearcoat !== undefined) m.clearcoat = overrides.clearcoat;
                    if (overrides.clearcoatRoughness !== undefined) m.clearcoatRoughness = overrides.clearcoatRoughness;
                }

                m.needsUpdate = true;
            }
        });

        // Posición original del modelo

        mesh.position.fromArray(config.offset);

        scene.add(mesh);

        // Actualizar transformaciones

        scene.updateMatrixWorld(true);

        const visualBounds = new THREE.Box3().setFromObject(mesh);
        if(visualBounds.isEmpty())throw Error(t('emptyModel'));
        overviewBounds=visualBounds.clone();
        floorProfile=studioGroundProfile(mesh,config.ground.y);
        world.floorProfile=floorProfile;
        resizeStudioFloor(studioFloorSize);
        status.textContent = t('preparing');
        const physical = (await loader.loadAsync(asset(config.collision))).scene;
        physical.position.fromArray(config.offset);
        physical.updateMatrixWorld(true);
        const isCustom=selectedProfile==='custom'||config.ground.texture===null;
        if(isCustom){
          const extent=Math.max(Math.abs(visualBounds.min.x),Math.abs(visualBounds.max.x),Math.abs(visualBounds.min.z),Math.abs(visualBounds.max.z));
          const newSize=Math.max(config.ground.size,2*(extent+experience.walkMargin+3));
          if(newSize>config.ground.size){resizeStudioFloor(newSize);config.ground.size=newSize;physicalSettings.floorSize=newSize;world.floorSize=newSize;}
        }
        navigationArea=walkArea(visualBounds,experience.walkMargin,config.ground.size);
        addStudioWalls(navigationArea,visualBounds);
        world.fromModel(physical);
        if(shadowLights.length){const center=visualBounds.getCenter(new THREE.Vector3()),radius=Math.max(2,visualBounds.getSize(new THREE.Vector3()).length()/2);
          for(const l of shadowLights){const direction=l.position.clone().normalize();l.position.copy(center).addScaledVector(direction,radius*2);l.target.position.copy(center);l.shadow.camera.left=-radius;l.shadow.camera.right=radius;l.shadow.camera.top=radius;l.shadow.camera.bottom=-radius;l.shadow.camera.near=.1;l.shadow.camera.far=radius*5;l.shadow.camera.updateProjectionMatrix();l.target.updateMatrixWorld();}
        }
        const collisionBounds = new THREE.Box3().setFromObject(physical);
        const boundError = Math.max(visualBounds.min.distanceTo(collisionBounds.min), visualBounds.max.distanceTo(collisionBounds.max));
        if (boundError > config.maxBoundsError) throw new Error(`${t('misaligned')}: ${boundError.toFixed(3)} m`);
        // Test a representative upward/downward/side ray and expose diagnostics only in explicit QA mode.
        if (new URLSearchParams(location.search).has('qa')) {
            const count = root => { let n = 0; root.traverse(o => {if(o.isMesh) n += (o.geometry.index?.count ?? o.geometry.attributes.position.count)/3;}); return n;};
            window.__factoryQA = {visualTriangles:count(mesh),collisionTriangles:count(physical),boundError,visualBounds: {min:visualBounds.min.toArray(),max:visualBounds.max.toArray()},collisionBounds:{min:collisionBounds.min.toArray(),max:collisionBounds.max.toArray()},testCollisionAt:(x,y,z)=> !!world.capsuleIntersect(makePlayer(new THREE.Vector3(x,y,z),eyeHeight,precision,physicalSettings)),getSettings:()=>({height:standingEyeHeight,eyeHeight,precision,crouched,jumpHeight}),collisionStats:world.stats,testRay:(origin,direction)=>{const ray=new THREE.Ray(new THREE.Vector3(...origin),new THREE.Vector3(...direction).normalize()); const hit=world.rayIntersect(ray); return hit ? {distance:hit.distance,position:hit.position.toArray()}:null;},cameraPosition:()=>camera.position.toArray(),drawCalls:()=>renderer.info.render.calls };
        }

        // Punto de aparición

        const bounds = new THREE.Box3()
            .setFromObject(mesh);

        const center = bounds.getCenter(
            new THREE.Vector3()
        );

        const preferred=tourFeatures.entry?new THREE.Vector3(...tourFeatures.entry.position):null;
        const candidates = [
            ...(preferred?[preferred]:[]),
            ...config.spawnCandidates.map(p => new THREE.Vector3(...p)),
            new THREE.Vector3(
                center.x, config.ground.y, bounds.max.z + 2
            ),
            new THREE.Vector3(
                bounds.max.x + 2, config.ground.y, center.z
            ),
            new THREE.Vector3(4, 0, 11),
            new THREE.Vector3(0, 0, 8)
        ];

        let foundSpawn = false;

        for (const point of candidates) {

            if (!withinArea(point.x,point.z,navigationArea)) continue;

            placePlayer(point);

            if (point===preferred&&!isGrounded(world,player))continue;
            if (!world.capsuleIntersect(player)) {
                if(point===preferred)config.spawnDirection=tourFeatures.entry.direction;
                spawn.copy(point);
                foundSpawn = true;
                break;
            }
        }

        if (!foundSpawn) {
            reportError(t('noSpawn'));
            return;
        }

        // Colocar la mirada hacia el parque

        if(config.spawnDirection){camera.lookAt(camera.position.clone().add(new THREE.Vector3(...config.spawnDirection)));} else {camera.lookAt(center.x,camera.position.y,center.z);}

        // Habilitar recorrido

        worldReady=true;
        status.textContent = t('ready');

        enter.disabled = false;
        panel.classList.add('is-ready');
        reportPreview('ready',t('ready'));
        if(window.__factoryQA)window.__factoryQA.getSettings=()=>({height:standingEyeHeight,eyeHeight,precision,crouched,jumpHeight});
        if(window.__factoryQA){window.__factoryQA.spawn=spawn.toArray();window.__factoryQA.navigationArea=navigationArea;}
        } catch(error) {console.error(error); reportError(t('physicsError'));}
    },

    // Progreso de carga

    (xhr) => {

        if (xhr.total > 0) {

            const progress = Math.round(
                xhr.loaded / xhr.total * 100
            );

            status.textContent =
                `${t('loading')} ${progress}%`;

        } else {

            status.textContent =
                t('loading');

        }
    },

    // Error de carga

    (error) => {

        console.error(error);

        reportError(accessMessage(error?.response?.status)||t('visualError'));

    }
);

// ==========================================
// 13. MOVIMIENTO DEL PERSONAJE
// ==========================================

function movePlayer(delta) {

    const z = touchKeys.axis('z') || (Number(isMoving('KeyW','ArrowUp'))-Number(isMoving('KeyS','ArrowDown')));
    const x = touchKeys.axis('x') || (Number(isMoving('KeyD','ArrowRight'))-Number(isMoving('KeyA','ArrowLeft')));

    // Dirección de la cámara

    camera.getWorldDirection(forward);

    forward.y = 0;
    forward.normalize();

    right.crossVectors(forward, camera.up);
    right.normalize();

    // Movimiento horizontal

    movement.copy(forward)
        .multiplyScalar(z)
        .addScaledVector(right, x);

    if(destination){
        const dx=destination.x-player.start.x,dz=destination.z-player.start.z;
        if(x||z||Math.hypot(dx,dz)<.08||performance.now()>walkDeadline)destination=null;
        else movement.set(dx,0,dz);
    }
    movement.normalize();

    movement.multiplyScalar(
        walkSpeed * delta
    );

    // Project the requested horizontal step onto the model's permitted area.
    const dest=limitPoint(player.start.x+movement.x,player.start.z+movement.z,navigationArea);
    movement.x=dest.x-player.start.x;movement.z=dest.z-player.start.z;
    // A brief input buffer permits a jump just after landing, not double jumping.
    if(jumpBuffer>0){
        if(verticalSpeed<=.01&&isGrounded(world,player)&&enableJump()){
            verticalSpeed=jumpVelocity(jumpHeight,gravity);jumpBuffer=0;
        }else jumpBuffer=Math.max(0,jumpBuffer-delta);
    }
    verticalSpeed -= gravity * delta;

    movement.y = verticalSpeed * delta;

    const before=player.clone(),beforeSpeed=verticalSpeed;
    verticalSpeed=resolveMovement(world,player,movement,verticalSpeed,precision,physicalSettings);
    if(!withinArea(player.start.x,player.start.z,navigationArea)){
      // Collision correction must not push the capsule across the boundary.
      player.copy(before);verticalSpeed=resolveMovement(world,player,new THREE.Vector3(0,movement.y,0),beforeSpeed,precision,physicalSettings);
      if(!withinArea(player.start.x,player.start.z,navigationArea)){player.copy(before);verticalSpeed=0;}
    }
    if (player.start.y < floorProfile.minY - 3 || Math.abs(player.start.x)>config.ground.size/2 || Math.abs(player.start.z)>config.ground.size/2) {
        crouched=true;eyeHeight=crouchHeight();placePlayer(spawn);
    }
    syncCamera();
}

// ==========================================
// 14. TAMAÑO DE PANTALLA
// ==========================================

// Keep CSS layout, the drawing buffer, both cameras and the optional
// postprocessor in agreement. No inline pixel width/height on the canvas.
const syncViewport=createViewportSync(viewer,(width,height)=>{
    camera.aspect=width/height;
    camera.updateProjectionMatrix();
    droneCamera.aspect=camera.aspect;
    droneCamera.updateProjectionMatrix();
    renderer.setSize(width,height,false);
    renderer.setViewport(0,0,width,height);
    if(composer)composer.setSize(width,height);
    positionLogo();
});
const checkViewport=()=>syncViewport();
if(typeof ResizeObserver!=='undefined'){
    const observer=new ResizeObserver(checkViewport);
    observer.observe(viewer);
}
for(const event of ['resize','orientationchange','pageshow'])window.addEventListener(event,checkViewport);
window.visualViewport?.addEventListener('resize',checkViewport);
document.addEventListener('fullscreenchange',checkViewport);
document.addEventListener('webkitfullscreenchange',checkViewport);
syncViewport(true);

// ==========================================
// 15. BUCLE DE ANIMACIÓN
// ==========================================

let previousTime = performance.now(),fpsStart=0,fpsFrames=0;

renderer.setAnimationLoop((time) => {
    // Reconcile late mobile layout changes even if the browser skipped resize.
    syncViewport();

    const delta = Math.min(
        0.05,
        Math.max(0, (time - previousTime) / 1000)
    );

    const elapsed=Math.max(0,Math.min(.25,(time-previousTime)/1000));
    previousTime = time;
    if (!orientation.blocked&&(controls.isLocked || touchActive)) {

        for (let step = 0; step < 3; step++) {
            movePlayer(delta / 3);
        }
    }

    let viewCamera=camera;
    if(overviewBounds&&(orientation.blocked||(!controls.isLocked&&!touchActive))){
        // A separate cinematic camera leaves the player's location, look and crouch intact.
        const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
        panorama.update(elapsed,experience.pauseOrbit,reduced);
        const pose=panorama.pose(overviewBounds,droneCamera.aspect,droneCamera.fov);
        droneCamera.position.set(pose.x,pose.y,pose.z);
        droneCamera.lookAt(pose.target.x,pose.target.y,pose.target.z);
        droneCamera.far=Math.max(1000,droneCamera.position.distanceTo(new THREE.Vector3(pose.target.x,pose.target.y,pose.target.z))*4);
        droneCamera.zoom=panorama.zoom;
        droneCamera.updateProjectionMatrix();viewCamera=droneCamera;
    }
    if(composer){for(const pass of composer.passes)if(pass.camera)pass.camera=viewCamera;composer.render();}else renderer.render(scene,viewCamera);
    if(worldReady&&previewId&&document.visibilityState==='visible'){
      if(!fpsStart)fpsStart=time;fpsFrames++;
      if(time-fpsStart>=2000){const ms=(time-fpsStart)/fpsFrames;window.parent.postMessage({type:'factory-preview',id:previewId,status:'performance',fps:1000/ms,frameMs:ms},location.origin);fpsStart=time;fpsFrames=0;}
    }
});

