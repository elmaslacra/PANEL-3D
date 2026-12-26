import {translate} from './i18n.mjs';
// Device classification combines touch capability and device hints; viewport
// dimensions alone would incorrectly classify a narrow desktop preview.
export function portableKind({userAgent='',platform='',touchPoints=0,coarse=false,screenWidth=0,screenHeight=0,uaMobile=false}={}){
 const ua=String(userAgent),short=Math.min(screenWidth||Infinity,screenHeight||Infinity);
 const ipad=/iPad/i.test(ua)||(/MacIntel|Macintosh/i.test(platform+' '+ua)&&touchPoints>1);
 if(ipad||/Tablet|PlayBook|Silk|Kindle/i.test(ua)||(/Android/i.test(ua)&&!/Mobile/i.test(ua)))return 'tablet';
 if(uaMobile||/iPhone|iPod|Android|Windows Phone|Mobile/i.test(ua))return 'phone';
 if(coarse&&touchPoints>0)return short>=600?'tablet':'phone';
 return 'desktop';
}
export function needsLandscape({device,width,height,screenOrientation='',legacyAngle=null}){
 if(device==='desktop')return false;
 // Device orientation catches portrait phones with a temporarily wide viewport,
 // e.g. after opening the software keyboard or an embedded preview.
 const physicalPortrait=screenOrientation.startsWith('portrait')||
   (!screenOrientation&&typeof legacyAngle==='number'&&Math.abs(legacyAngle)%180===0);
 return physicalPortrait||!(width>height);
}
export function installOrientationGate(win=window,doc=document,initialLanguage='es'){
 let language=initialLanguage;
 const overlay=doc.getElementById('orientation-gate');
 const coarse=win.matchMedia('(pointer: coarse)');
 const orientationMedia=win.matchMedia('(orientation: portrait)');
 const nav=win.navigator;
 const screen=win.screen;
 let blocked=false,device='desktop',callback=()=>{},priorFocus=null;
 const under=['heading','viewer','panel','crosshair','mode-hint','jump-button','height-toggle','touch-controls','view-actions','fullscreen-hint']
   .map(id=>doc.getElementById(id)).filter(Boolean);
 function update(){
  device=portableKind({userAgent:nav.userAgent,platform:nav.platform,touchPoints:nav.maxTouchPoints||0,coarse:coarse.matches,screenWidth:screen.width,screenHeight:screen.height,uaMobile:!!nav.userAgentData?.mobile});
  doc.documentElement.dataset.device=device;
  // In the editor iframe, the actual device/window orientation matters rather
  // than the aspect ratio of its preview rectangle.
  let frame=win;
  try{if(win.top&&win.top.location.origin===win.location.origin)frame=win.top}catch{}
  const width=frame.innerWidth,height=frame.innerHeight;
  const next=needsLandscape({device,width,height,screenOrientation:screen.orientation?.type||'',legacyAngle:typeof win.orientation==='number'?win.orientation:null});
  overlay.dataset.device=device==='tablet'?'tablet':'phone';
  doc.getElementById('orientation-title').textContent=translate(language,device==='tablet'?'rotateTablet':'rotatePhone');
  doc.getElementById('orientation-description').textContent=translate(language,device==='tablet'?'rotateTabletHelp':'rotatePhoneHelp');
  if(next===blocked){overlay.hidden=!next;return}
  blocked=next;
  doc.documentElement.dataset.orientationBlocked=String(blocked);
  if(blocked){
   priorFocus=doc.activeElement;
   overlay.hidden=false;
   for(const node of under)node.inert=true;
   callback(true);
   overlay.focus({preventScroll:true});
  }else{
   overlay.hidden=true;
   for(const node of under)node.inert=false;
   callback(false);
   if(priorFocus&&priorFocus!==doc.body&&priorFocus.isConnected&&!priorFocus.disabled&&priorFocus.getClientRects().length)priorFocus.focus({preventScroll:true});
   priorFocus=null;
  }
 }
 for(const event of ['resize','orientationchange','pageshow'])win.addEventListener(event,update);
 screen.orientation?.addEventListener?.('change',update);
 for(const media of [coarse,orientationMedia]){
  if(media.addEventListener)media.addEventListener('change',update);else media.addListener?.(update);
 }
 update();
 return {get blocked(){return blocked},get device(){return device},setOnChange(fn){callback=fn;fn(blocked)},setLanguage(next){language=next;update()}};
}
