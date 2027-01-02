import {presetTitle,studioPresets} from './park-preset.mjs';
import {LOOK_DEFAULTS,normalizeLook,normalizeEnvironment} from './look.mjs';
import {readModel,inspectModel,recommend} from './analyzer.mjs';
import {normalizeExperience,EXPERIENCE_DEFAULTS} from './experience.mjs';
import {normalizeDelivery,LANGUAGES} from './delivery-language.mjs';
const $=id=>document.getElementById(id);
let cloudStorage=false,cloudMessage='';
let projects=[],state,files={},sourceFile,server=false,blobUrls=[],logoMode=false;
let referenceFiles=[],referenceURLs=[],analysisFile=null,dependencies=[],currentRecommendation=null,analysisRun=0;
const profiles={native:{name:'GLB visual',size:'—'}};
let currentPreview=null,previewTimer,selectionEpoch=0,switching=false;
let deliveryURLs=[];
const textureKinds=['floor','walls'];const textureKey=k=>k+'Texture';
let textures={},textureRevision={floor:0,walls:0};
const jobs=new Map(),publishing=new Set();
const blankProject=id=>({id,title:'Nuevo proyecto',profile:'native',precision:100,height:1.6,jump:.3,jumpEnabled:false,crouchEnabled:true,logoEnabled:false,placement:{x:50,y:10,size:15},look:{...LOOK_DEFAULTS,lightMode:'neutral',toneMapping:'neutral',exposure:1,reflection:1.5},spaceType:'general'});
const readyModel=()=>!!state&&(!!(files.visual&&files.collision));
const context=()=>({id:state.id,epoch:selectionEpoch});
const isCurrent=c=>!switching&&c.id===state?.id&&c.epoch===selectionEpoch;
function recordProject(id,changes){const p=projects.find(p=>p.id===id);if(!p)return;Object.assign(p,changes);if(!switching&&state?.id===id)Object.assign(state,changes);}
function syncConversion(){const job=jobs.get(state.id);$('sourceName').textContent=sourceFile?.name||'Sin archivo seleccionado';$('sourceFile').disabled=!!job?.running;$('convert').disabled=!(server&&sourceFile)||!!job?.running;$('convertStatus').textContent=job?.message||(sourceFile&&!server?'Para procesar, conecta el servidor Blender propio.':'');}
function clearAnalysis(){analysisRun++;currentRecommendation=null;$('analysisSource').textContent='Selecciona un archivo para inspeccionar.';$('analysisResult').replaceChildren();$('recommendation').replaceChildren();$('applyRecommendation').disabled=true;}
function setAdvanced(value){$('advanced').hidden=!value;$('advancedToggle').setAttribute('aria-expanded',String(value))}
$('advancedToggle').onclick=()=>setAdvanced($('advanced').hidden);

function selectedVisual(){return files.visual?{name:files.visual.name,size:mb(files.visual.size)}:{name:'Sin modelo',size:'—'}}
function previewSignature(){return JSON.stringify(patch())}
function samePreview(){return currentPreview?.signature===previewSignature()&&currentPreview.visual===files.visual&&currentPreview.collision===files.collision&&textureKinds.every(k=>currentPreview.textures?.[k]===files[textureKey(k)])}
function renderPreviewStatus(){
 const current=currentPreview;
 const pending=current&&!samePreview();
 $('previewProfile').textContent=current?'Vista del cliente · '+current.name+' · '+current.size:'Vista del cliente · sin cargar';
 $('stageState').textContent=logoMode?'Colocación de marca':current?(pending?'Cambios sin aplicar · '+current.message:current.message):'Sin modelo cargado';
 $('stageState').dataset.status=current?.status||'empty';
 $('loadedVisual').textContent=current?.status==='ready'?'Cargado: '+current.name+' · '+current.size:current?.status==='loading'?'Cargando: '+current.name:current?.status==='error'?'No se ha cargado el modelo':'Todavía no cargado';
 $('apply').disabled=!readyModel()||!!(current?.status==='loading'&&!pending&&!logoMode);
 $('apply').textContent=current?.status==='loading'&&!pending&&!logoMode?'Cargando previsualización…':'Aplicar y previsualizar';$('emptyStage').hidden=!!current;$('publish').disabled=!readyModel()||publishing.has(state.id);
}
function replaceFrame(url){
 const old=$('preview'),frame=document.createElement('iframe');
 frame.id='preview';frame.title='Vista previa del recorrido';frame.allow='fullscreen; pointer-lock';
 frame.src=url;
 old.replaceWith(frame);
 return frame;
}
function stopPreview(){
 $('fpsStatus').textContent='FPS: sin medir';
 clearTimeout(previewTimer);currentPreview=null;
 replaceFrame('about:blank');
 blobUrls.forEach(URL.revokeObjectURL);blobUrls=[];
}
function markPreview(status,message){if(!currentPreview)return;currentPreview.status=status;currentPreview.message=message;if(status!=='loading')clearTimeout(previewTimer);renderPreviewStatus()}
function armPreviewTimeout(){clearTimeout(previewTimer);const id=currentPreview?.id;previewTimer=setTimeout(()=>{if(currentPreview?.id===id&&currentPreview.status==='loading'){replaceFrame('about:blank');blobUrls.forEach(URL.revokeObjectURL);blobUrls=[];markPreview('error','La carga tardó demasiado. Pulsa Aplicar para reintentar.');}},120000)}
window.addEventListener('message',e=>{
 const current=currentPreview;
 if(!current||e.origin!==location.origin||e.source!==$('preview').contentWindow||e.data?.type!=='factory-preview'||e.data.id!==current.id)return;
 const msg=String(e.data.message||'').slice(0,200);
 if(e.data.status==='loading'&&current.status==='loading'){markPreview('loading',msg||'Cargando modelo…');armPreviewTimeout()}
 else if(e.data.status==='ready'&&current.status==='loading'){
   if(e.data.profile!==current.profile){markPreview('error','El visor no confirmó el perfil seleccionado. Reintenta.');return}
   markPreview('ready','Listo para caminar');
 }
 else if(e.data.status==='performance'&&current.status==='ready'&&Number.isFinite(e.data.fps))$('fpsStatus').textContent=Math.round(e.data.fps)+' FPS · '+Math.round(e.data.frameMs)+' ms';
 else if(e.data.status==='error')markPreview('error',msg||'No se pudo cargar el recorrido');
});
let active=null;
const sessionAssets=new Map();
// Draft assets exist only in the open tab, never in persistent browser storage.
async function dbOp(mode,key,value){if(mode==='readonly')return sessionAssets.get(key);if(key.startsWith(active+':'))sessionAssets.set(key,value);return value}
const notify=(message)=>{$('notice').textContent=message;$('notice').hidden=false;clearTimeout(notify.timer);notify.timer=setTimeout(()=>$('notice').hidden=true,6500)};
const mb=n=>(n/1e6).toFixed(2).replace('.',',')+' MB';
function logoURL(){return state.logo||null}
function save(){const i=projects.findIndex(p=>p.id===state.id);if(i<0)projects.push(structuredClone(state));else projects[i]=structuredClone(state);}
async function startBlank(){
 const id=crypto.randomUUID();sessionAssets.clear();jobs.clear();projects=[blankProject(id)];state=null;deliveryURLs.forEach(URL.revokeObjectURL);deliveryURLs=[];await select(id);
}
async function select(id){
 if(state&&!switching&&state.id!==id)save();
 $('save').disabled=true;
 const epoch=++selectionEpoch;switching=true;active=id;stopPreview();
 document.querySelectorAll('main .workspace,main .right,.source-drop,#analyze,#intake').forEach(e=>e.inert=true);
 for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
 for(const key of ['sourceFile','visual','collision','logo','analysisFile','dependencies','referenceImages'])$(key).value='';
 $('link').value='';$('deliveryMessage').textContent='';$('deliveryNote').textContent='';$('analysisFileLabel').textContent='';$('analysisTarget').value='source';$('referenceShelf').hidden=true;$('copyGuide').textContent='Copiar solicitud al cliente';
 $('notice').hidden=true;clearAnalysis();setAdvanced(false);setTab('filesPanel');logoMode=false;drag=false;$('placement').hidden=true;$('logoEdit').textContent='Posicionar logo';
 analysisFile=null;dependencies=[];referenceFiles=[];renderReferences();files={};textures={};for(const k of textureKinds){textureRevision[k]++;envControls[k].textureInput.value='';envControls[k].optimizeMode.value='2048';}updateTextureControls();sourceFile=null;
 state=structuredClone(projects.find(p=>p.id===id)||blankProject(id));state.look=normalizeLook(state.look);Object.assign(state,normalizeDelivery(state));state.experience=normalizeExperience(state.experience);state.spaceType=state.spaceType||'general';
 render();
 let vals;
 try{vals=await Promise.all(['visual','collision','source','refs'].map(k=>dbOp('readonly',id+':'+k)))}catch(e){if(epoch===selectionEpoch)notify('No se pudieron leer los archivos guardados: '+e.message);vals=[]}
 if(epoch!==selectionEpoch)return;
 [files.visual,files.collision,sourceFile,referenceFiles]=vals;referenceFiles=referenceFiles||[];
 switching=false;$('save').disabled=false;document.querySelectorAll('main .workspace,main .right,.source-drop,#analyze,#intake').forEach(e=>e.inert=false);
 renderReferences();render();if(readyModel())apply();
}
function readInputs(){state.title=$('title').value.trim()||'Recorrido 3D';Object.assign(state,normalizeDelivery({language:$('language').value,description:$('description').value}));for(const k of ['precision','height','jump'])state[k]=+$ (k).value;for(const k of ['jumpEnabled','crouchEnabled','logoEnabled'])state[k]=$(k).checked;state.profile=document.querySelector('[name=profile]:checked')?.value||'native';state.placement.size=+$('size').value;state.experience=normalizeExperience({walkMargin:+$('walkMargin').value,pauseOrbit:$('pauseOrbit').checked,mobileLogoScale:+$('mobileLogoScale').value});state.look=readLook();}
function render(){Object.assign(state,normalizeDelivery(state));$('language').value=state.language;$('description').value=state.description;state.experience=normalizeExperience(state.experience);$('walkMargin').value=state.experience.walkMargin;$('pauseOrbit').checked=state.experience.pauseOrbit;$('mobileLogoScale').value=state.experience.mobileLogoScale;writeLook(state.look);writeStudio();$('spaceType').value=state.spaceType;for(const k of ['title','precision','height','jump'])$(k).value=state[k];for(const k of ['jumpEnabled','crouchEnabled','logoEnabled'])$(k).checked=state[k];if(!profiles[state.profile])state.profile='native';document.querySelector('[name=profile][value='+state.profile+']').checked=true;$('size').value=state.placement.size;refresh();syncConversion()}
function refresh(){
 $('jumpKey').hidden=!state.jumpEnabled;$('crouchKey').hidden=!state.crouchEnabled;
 $('jump').closest('.param').hidden=!state.jumpEnabled;
 $('publicNote').textContent=state.showContact?'Estos datos serán públicos en la panorámica.':'Estos datos se mantendrán privados.';
 $('activeClient').textContent=state.company||'Sin asignar';
 if(!main.hidden)$('breadcrumb').textContent='Proyectos   /   '+state.title;
 $('publish').textContent=publishing.has(state.id)?'Publicando…':'Preparar entrega';
 $('walkMarginOut').value=state.experience.walkMargin.toFixed(1)+' m';$('mobileLogoScaleOut').value=state.experience.mobileLogoScale+'%';$('projectTitle').textContent=state.title; $('precisionOut').value=state.precision+'%';$('heightOut').value=state.height.toFixed(2)+' m';$('jumpOut').value=state.jump.toFixed(2)+' m';$('sizeOut').value=state.placement.size+'%';$('jump').disabled=!state.jumpEnabled;const logo=logoURL();for(const id of ['logoThumb','logoPreview']){if(logo)$(id).src=logo;else $(id).removeAttribute('src');} $('logoThumb').hidden=!logo;$('logoPlaceholder').hidden=!!logo;$('logoEnabled').disabled=!logo;$('logoEdit').disabled=!logo;$('editLogo2').disabled=!logo;document.querySelectorAll('[data-pos]').forEach(b=>b.disabled=!logo);const p=state.placement;$('logoTarget').style.cssText='left:'+p.x+'%;top:'+p.y+'%;width:'+p.size+'%;';$('logoTarget').hidden=!state.logoEnabled||!logo;const custom=!!(files.visual||files.collision);$('profiles').hidden=true;$('profileHint').hidden=false;$('profileHint').textContent=files.visual?'GLB visual propio · '+mb(files.visual.size):'Pendiente de generar o importar el GLB visual.';for(const input of document.querySelectorAll('[name=profile]'))input.disabled=custom;$('visualFile').textContent=files.visual?files.visual.name:'Pendiente';$('collisionFile').textContent=files.collision?files.collision.name:'Pendiente';$('visualSize').textContent=files.visual?mb(files.visual.size):'—';$('physicsSize').textContent=files.collision?mb(files.collision.size):'—';$('deliveryState').textContent=state.published?'Publicado':'Borrador';$('projectHint').textContent=server?(cloudStorage?'Almacenamiento: '+(cloudMessage||'Comprobando Cloudflare R2…'):'Servidor local conectado · Cloudflare sin configurar.'):'Prueba privada · los archivos se mantienen solo durante esta sesión. La entrega pública requiere el servidor propio incluido en el repositorio.';renderPreviewStatus()}
function patch(){return {studio:studioConfig(),title:state.title,...normalizeDelivery(state),profile:state.profile,precision:state.precision,height:state.height,jump:state.jump,jumpEnabled:state.jumpEnabled,crouchEnabled:state.crouchEnabled,logoEnabled:state.logoEnabled&&!!logoURL(),placement:state.placement,logo:state.logo,look:state.look,experience:normalizeExperience(state.experience)}}
function apply(){
 readInputs();save();
 if(!readyModel()){stopPreview();refresh();$('stageState').textContent='Pendiente de procesar el modelo';return}
 if((files.visual&&!files.collision)||(!files.visual&&files.collision)){notify('Selecciona los dos GLB del mismo proyecto para evitar desalineación.');return}
 if(currentPreview?.status==='loading'&&samePreview())return;
 // Tear down the previous browsing context; a fragment-only change does not reload the Three.js module.
 if(document.pointerLockElement)document.exitPointerLock();
 stopPreview();
 logoMode=false;$('placement').hidden=true;$('logoEdit').textContent='Posicionar logo';
 const p=patch(),id=crypto.randomUUID(),visual=selectedVisual();
 currentPreview={id,signature:previewSignature(),visual:files.visual,collision:files.collision,profile:files.visual?'custom':state.profile,name:visual.name,size:visual.size,textures:Object.fromEntries(textureKinds.map(k=>[k,files[textureKey(k)]])),status:'loading',message:'Cargando modelo…'};
 if(files.visual&&files.collision){p.visual=URL.createObjectURL(files.visual);p.collision=URL.createObjectURL(files.collision);blobUrls=[p.visual,p.collision]}
 p.surfaceTextures=textureURLs(files,blobUrls);
 const url=new URL('./viewer/',location.href);url.searchParams.set('previewId',id);url.hash=encodeURIComponent(JSON.stringify(p));
 replaceFrame(url.href);refresh();armPreviewTimeout();
}
for(const k of ['title','description','language','precision','height','jump','jumpEnabled','crouchEnabled','size','logoEnabled','walkMargin','pauseOrbit','mobileLogoScale'])$(k).addEventListener('input',()=>{readInputs();state.published=false;refresh()});
document.querySelectorAll('[name=profile]').forEach(x=>x.onchange=()=>{readInputs();state.published=false;refresh()});
$('apply').onclick=apply;
for(const kind of ['visual','collision'])$(kind).onchange=async e=>{const f=e.target.files[0];if(!f)return;if(!f.name.toLowerCase().endsWith('.glb'))return notify('Selecciona un archivo GLB.');const c=context();try{await dbOp('readwrite',c.id+':'+kind,f);recordProject(c.id,{published:false});if(!isCurrent(c))return;files[kind]=f;delete state.entry;writeStudio();clearAnalysis();save();refresh();notify(f.name+' guardado. Pulsa Aplicar para actualizar.')}catch(err){if(isCurrent(c))notify('No se pudo guardar: '+err.message)}};
$('logo').onchange=async e=>{const f=e.target.files[0];if(!f)return;const c=context();try{const bmp=await createImageBitmap(f);const canvas=document.createElement('canvas'),s=Math.min(1,480/Math.max(bmp.width,bmp.height));canvas.width=Math.max(1,Math.round(bmp.width*s));canvas.height=Math.max(1,Math.round(bmp.height*s));canvas.getContext('2d').drawImage(bmp,0,0,canvas.width,canvas.height);const logo=canvas.toDataURL('image/webp',.9);recordProject(c.id,{logo,logoEnabled:true,published:false});if(!isCurrent(c)){bmp.close();return;}state.logo=logo;state.logoEnabled=true;$('logoEnabled').checked=true;bmp.close();refresh();save();setLogoMode(true);notify('Arrastra el logo hasta la posición que prefieras.');}catch{notify('No se pudo leer la imagen.');}};
function setLogoMode(value){if(value&&!logoURL())return notify('Añade el logo del cliente primero.');logoMode=value;$('placement').hidden=!value;$('logoEdit').textContent=value?'Terminar posición':'Posicionar logo';renderPreviewStatus();if(!value)apply()}
$('logoEdit').onclick=()=>setLogoMode(!logoMode);$('editLogo2').onclick=()=>setLogoMode(true);
document.querySelectorAll('[data-pos]').forEach(b=>b.onclick=()=>{const [x,y]=b.dataset.pos.split(',').map(Number);state.placement.x=x;state.placement.y=y;refresh();setLogoMode(true)});
let drag=false;$('placement').onpointerdown=e=>{drag=true;$('placement').setPointerCapture(e.pointerId);moveLogo(e)};$('placement').onpointermove=e=>{if(drag)moveLogo(e)};$('placement').onpointerup=()=>{drag=false;save()};function moveLogo(e){const r=$('placement').getBoundingClientRect();const half=state.placement.size/2;state.placement.x=Math.max(half,Math.min(100-half,(e.clientX-r.left)*100/r.width));state.placement.y=Math.max(7,Math.min(93,(e.clientY-r.top)*100/r.height));refresh()}
async function publishTour(publication){readInputs();save();if(!(files.visual&&files.collision))return notify('Necesitas los dos GLB antes de preparar la entrega.');if((files.visual&&!files.collision)||(!files.visual&&files.collision))return notify('Los dos GLB deben pertenecer al mismo proyecto.');const c=context(),cfg=structuredClone(patch()),deliveryInfo={company:state.company,recipient:state.recipient,cover:state.cover},snapshot={...files};try{let link;if(server){publishing.add(c.id);$('publish').textContent='Publicando…';$('publish').disabled=true;const assets={};for(const k of ['visual','collision',...textureKinds.map(textureKey)])if(snapshot[k]){const r=await fetch((k.endsWith('Texture')?'/api/upload-texture':'/api/upload')+'?name='+encodeURIComponent(snapshot[k].name),{method:'POST',body:snapshot[k]});if(!r.ok)throw Error(await r.text());assets[k]=(await r.json()).key}const r=await fetch('/api/publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({config:{...cfg,cover:deliveryInfo.cover},assets,publication})});if(!r.ok)throw Error(await r.text());const result=await r.json();link=new URL(result.url,location.origin).href;deliveryInfo.disabled=result.publication?.status==='disabled';recordProject(c.id,{published:true});if(!isCurrent(c))return;refresh();$('deliveryMessage').textContent=result.publication?'Publicación guardada en Inmersia.':result.storage==='r2'?'Recorrido guardado en Cloudflare R2.':'Recorrido guardado en el servidor local.';$('deliveryNote').textContent=result.publication?(result.publication.status==='disabled'?'El enlace está desactivado; reactívalo en Publicaciones.':'Enlace comercial. Disponible cuando el Worker y el dominio estén conectados.'):'Enlace de prueba local. Requiere un servidor público HTTPS para compartirlo.'}else{const visual=URL.createObjectURL(snapshot.visual),collision=URL.createObjectURL(snapshot.collision);deliveryURLs.push(visual,collision);const viewerURL=new URL('./viewer/',location.href);viewerURL.hash=encodeURIComponent(JSON.stringify({...cfg,visual,collision,surfaceTextures:textureURLs(snapshot,deliveryURLs)}));link=viewerURL.href;$('deliveryMessage').textContent='Vista de prueba local preparada.';$('deliveryNote').textContent='Solo funciona en este navegador mientras el editor permanezca abierto y el proyecto actual siga activo. No es un enlace comercial ni se puede compartir con otros dispositivos.';}$('deliveryMessage').textContent+=' Idioma: '+LANGUAGES[cfg.language]+'.';showKit(link,cfg,deliveryInfo)}catch(e){if(isCurrent(c))notify('No se pudo publicar: '+e.message)}finally{publishing.delete(c.id);if(!switching&&state.id===c.id)refresh()}};
const commercialURL='https://inmersia.dev/';
function slugFromName(n){return n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60)||'recorrido'}
let listGeneration=0;
async function apiJSON(url,options){const response=await fetch(url,options);const value=await response.json();if(!response.ok)throw Error(value.error||'No se pudo completar');return value}
async function loadPublished(){return (await apiJSON('/api/publications')).items}
function publicationFields(){
 const update=$('publicationMode').value==='update',unlisted=$('publicationVisibility').value==='unlisted';$('publicationExistingField').hidden=!update;$('publicationVisibilityField').hidden=update;$('publicationSlugField').hidden=update||unlisted;$('publicationAvailability').textContent='';
}
$('publish').onclick=async()=>{
 if(state.showContact){
  if(![state.email,state.phone,state.web,state.whatsapp].some(Boolean)){
   setTab('brandPanel');return notify('Añade al menos un canal de contacto o desactiva el contacto público.');
  }
  for(const k of ['web','email','phone','whatsapp']){
   const v=state[k];
   if(!v)continue;
   const valid=k==='web'?/^https:\/\/[^\s]+$/i.test(v)&&$(k).validity.valid:k==='email'?/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(v)&&$(k).validity.valid:/^\+?[\d ().-]{6,28}$/.test(v)&&v.replace(/\D/g,'').length>=6;
   if(!valid){setTab('brandPanel');$(k).focus();return notify('Revisa el formato de los datos de contacto.')}
  }
 }
 if(!cloudStorage)return publishTour();
 readInputs();$('publicationMode').value='new';$('publicationVisibility').value='named';$('publicationSlug').value=slugFromName(state.title);
 $('publicationExisting').replaceChildren();publicationFields();$('publicationDialog').showModal();const c=context();
 try{const items=await loadPublished();if(!isCurrent(c))return;for(const item of items){const opt=elem('option','',item.title+' · '+item.slug);opt.value=item.slug;$('publicationExisting').append(opt)}$('publicationMode').querySelector('[value=update]').disabled=!items.length}catch(e){$('publicationAvailability').textContent=e.message}
};
$('publicationMode').onchange=publicationFields;$('publicationVisibility').onchange=publicationFields;$('publicationSlug').oninput=()=>{$('publicationAvailability').textContent=''};
$('checkPublication').onclick=async()=>{const slug=$('publicationSlug').value.trim();try{const result=await apiJSON('/api/publications/check?slug='+encodeURIComponent(slug));$('publicationAvailability').textContent=result.available?'Disponible':'Este nombre ya está reservado'}catch(e){$('publicationAvailability').textContent=e.message}};
$('cancelPublication').onclick=()=>$('publicationDialog').close();
$('confirmPublication').onclick=async()=>{const mode=$('publicationMode').value,visibility=$('publicationVisibility').value,slug=mode==='update'?$('publicationExisting').value:$('publicationSlug').value.trim();
 if((mode==='update'||visibility==='named')&&!/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(slug))return $('publicationAvailability').textContent='Usa letras minúsculas, números o guiones.';
 if(mode==='update'&&!confirm('¿Publicar el modelo actual como nueva versión de '+slug+'? El enlace no cambiará.'))return;
 $('publicationDialog').close();await publishTour({mode,visibility,slug});
};
$('managePublications').onclick=()=>{$('publicationsDialog').showModal();reloadPublications()};
$('closePublications').onclick=()=>$('publicationsDialog').close();$('refreshPublications').onclick=reloadPublications;
async function reloadPublications(){
 const run=++listGeneration,container=$('publishedList');container.textContent='Cargando publicaciones…';
 try{const items=await loadPublished();if(run!==listGeneration)return;container.replaceChildren();if(!items.length){container.textContent='Todavía no hay publicaciones comerciales.';return}
 for(const item of items){
  const card=elem('section','published-card'),header=elem('div','published-head'),title=elem('strong','',item.title),status=elem('span','hint',item.status==='active'?'Activo':'Desactivado');header.append(title,status);card.append(header,elem('div','hint',item.url),elem('div','hint',mb(item.bytes)+' en versiones · '+item.versions.length+' versiones'));
  const actions=elem('div','published-actions');
  const button=(label,fn)=>{const b=elem('button','secondary',label);b.onclick=fn;actions.append(b);return b};
  button('Copiar enlace',async()=>{try{await navigator.clipboard.writeText(item.url);notify('Enlace copiado.')}catch{prompt('Copia el enlace',item.url)}});
  if(item.status==='active')button('Entrega',async()=>{
   try{
    const cfg=await apiJSON('/api/publications/'+item.slug+'/kit');
    $('deliveryMessage').textContent='Recorrido publicado';$('deliveryNote').textContent='Recursos para este enlace.';
    showKit(item.url,cfg,{cover:cfg.cover});
   }catch(e){alert(e.message)}
  });
  button('Abrir',()=>open(item.url,'_blank','noopener'));
  button(item.status==='active'?'Desactivar':'Reactivar',()=>manageLink(item,item.status==='active'?'disable':'activate'));
  if(item.versions.length>1){const select=elem('select','');for(const v of item.versions){const opt=elem('option','',new Date(v.created).toLocaleString('es-ES')+' · '+v.title);opt.value=v.id;opt.selected=v.id===item.current;select.append(opt)}actions.append(select);button('Restaurar versión',()=>manageLink(item,'restore',select.value))}
  const del=button('Eliminar',()=>manageLink(item,'delete'));del.classList.add('delete-action');card.append(actions);container.append(card);
 }
 }catch(e){if(run===listGeneration)container.textContent=e.message}
}
async function manageLink(item,action,version){
 if(action==='delete'&&prompt('Se eliminarán los archivos de todas las versiones de '+item.slug+'. Escribe el nombre del enlace para confirmar.')!==item.slug)return;
 if(action==='restore'&&!confirm('¿Restaurar esta versión manteniendo el mismo enlace?'))return;
 try{const r=await apiJSON('/api/publications/'+encodeURIComponent(item.slug),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,version})});notify(r.failed?'Enlace eliminado; algunos archivos requieren revisión en R2.':'Publicación actualizada.');await reloadPublications()}catch(e){notify(e.message);await reloadPublications()}
}
$('copyLink').onclick=async()=>{try{await navigator.clipboard.writeText($('link').value);notify('Enlace copiado.')}catch{$('link').select();notify('Selecciona y copia el enlace.')}};$('openLink').onclick=()=>open($('link').value,'_blank','noopener');$('closeDialog').onclick=()=>$('delivery').close();
$('sourceFile').onchange=async e=>{const f=e.target.files[0];if(!f)return;if(sourceFile||files.visual||files.collision){if(!confirm('¿Cambiar el archivo de origen? Se restablecerá el borrador para no mezclar modelos.')){e.target.value='';return}const {title,preset,company,language}=state;await startBlank();archive=null;Object.assign(state,{title,preset,company,language},structuredClone(preset.settings));render();}const c=context();try{await dbOp('readwrite',c.id+':source',f);if(!isCurrent(c))return;sourceFile=f;analysisFile=null;dependencies=[];$('analysisFile').value='';$('dependencies').value='';$('analysisFileLabel').textContent='';clearAnalysis();jobs.delete(c.id);syncConversion()}catch(err){if(isCurrent(c))notify('No se pudo guardar el origen: '+err.message)}};
$('convert').onclick=async()=>{
 if(!server||!sourceFile||jobs.get(state.id)?.running)return;
 const c=context(),source=sourceFile,jobState={running:true,message:'Subiendo archivo…'};jobs.set(c.id,jobState);syncConversion();
 const status=msg=>{jobState.message=msg;if(!switching&&state.id===c.id)syncConversion()};
 try{
 const r=await fetch('/api/convert?name='+encodeURIComponent(source.name),{method:'POST',body:source});if(!r.ok)throw Error(await r.text());const {id}=await r.json();let job;
 do{await new Promise(r=>setTimeout(r,1500));job=await fetch('/api/job/'+id).then(r=>r.json());status(job.status==='running'?'Procesando con Blender…':job.status==='done'?'Guardando archivos…':job.error||'Error');}while(job.status==='running');
 if(job.status!=='done')throw Error(job.error||'No se pudo convertir');
 const pair={};for(const k of ['visual','collision']){const res=await fetch('/api/job/'+id+'/'+k);if(!res.ok)throw Error('Archivo generado no disponible');pair[k]=new File([await res.blob()],k+'.glb')}
 if(!isCurrent(c))return;for(const k of ['visual','collision'])await dbOp('readwrite',c.id+':'+k,pair[k]);
 recordProject(c.id,{published:false});status('Archivos listos');
 if(!switching&&state.id===c.id){files={...files,...pair};clearAnalysis();render();apply()}
 }catch(e){status(e.message);if(isCurrent(c))notify(e.message)}finally{jobState.running=false;if(!switching&&state.id===c.id)syncConversion()}
};

const lookControls=[
 ['exposure','Exposición',.2,2,.05,''],
 ['light','Intensidad de luz',0,3,.1,'×'],
 ['reflection','Reflejos',0,5,.1,'×'],
 ['hdri','Entorno HDRI'],
 ['hdriRotation','Rotación HDRI',0,360,5,'°'],
 ['shadow','Activar sombras'],
 ['shadowAmount','Intensidad de sombras',0,1,.05,'%'],
 ['ao','Oclusión ambiental',0,1,.05,'%'],
 ['resolution','Resolución de renderizado',.5,1.5,.05,'×'],
 ['antialias','Suavizado de bordes']
];
for(const [key,label,min,max,step,suffix] of lookControls){
 const row=document.createElement(min===undefined?'label':'div');row.className=min===undefined?'toggle':'param';
 const input=document.createElement('input');input.id='look_'+key;
 if(min===undefined){const span=document.createElement('span');span.textContent=label;input.type='checkbox';row.append(span,input)}
 else{const name=document.createElement('label');name.htmlFor=input.id;name.textContent=label;const output=document.createElement('output');output.id=input.id+'Out';name.append(output);input.type='range';input.min=min;input.max=max;input.step=step;row.append(name,input)}
 input.addEventListener('input',()=>{readInputs();state.published=false;updateLookOutputs();refresh()});
 $('renderControls').append(row)
}
const environmentRanges=[
 ['reflection','Reflejos',0,1,.05,'%'],
 ['metalness','Metalizado',0,1,.05,'%'],
 ['roughness','Rugosidad',.05,1,.05,'%'],
 ['tile','Tamaño de repetición',.25,20,.25,' m']
];
const envControls={};
for(const [kind,title,choices] of [['floor','Suelo',[['solid','Liso']]],['walls','Paredes y fondo',[['backdrop','Fondo continuo'],['solid','Paredes']]]]){
 const section=document.createElement('div');section.className='environment-group';section.append(elem('h3','',title));
 const field=elem('label','field','Superficie');const select=document.createElement('select');select.id='env_'+kind+'_material';
 for(const [value,name] of choices){const option=elem('option','',name);option.value=value;select.append(option)}field.append(select);if(choices.length>1)section.append(field);
 const colorLabel=elem('label','field','Color'),colorRow=elem('span','environment-color'),color=document.createElement('input'),colorOutput=elem('output','','');
 color.type='color';color.id='env_'+kind+'_color';colorOutput.id=color.id+'Out';colorRow.append(color,colorOutput);colorLabel.append(colorRow);section.append(colorLabel);
 const controls={material:select,color,colorOutput,ranges:{}};
 const textureBox=elem('div','texture-box'),uploadLabel=elem('label','upload','Subir textura'),textureInput=document.createElement('input');
 textureInput.type='file';textureInput.accept='image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';textureInput.id='texture_'+kind;uploadLabel.append(textureInput);
 const info=elem('div','hint','Sin textura · JPG, PNG o WebP');info.setAttribute('aria-live','polite');
 const actions=elem('div','texture-actions'),optimizeMode=document.createElement('select');optimizeMode.setAttribute('aria-label','Resolución máxima de textura');
 for(const [v,label] of [['4096','4K · Alta fidelidad'],['2048','2K · Equilibrada'],['1024','1K · Ligera']]){const opt=elem('option','',label);opt.value=v;optimizeMode.append(opt)}optimizeMode.value='2048';
 const optimize=elem('button','','Optimizar'),restore=elem('button','quiet','Usar original'),remove=elem('button','quiet','Quitar textura');
 actions.append(optimizeMode,optimize,restore,remove);textureBox.append(uploadLabel,info,actions);section.append(textureBox);
 Object.assign(controls,{textureInput,info,actions,optimizeMode,optimize,restore,remove});
 textureInput.onchange=()=>{const file=textureInput.files[0];textureInput.value='';if(file)loadTexture(kind,file)};
 optimize.onclick=()=>optimizeTexture(kind);restore.onclick=()=>restoreTexture(kind);remove.onclick=()=>removeTexture(kind);
 for(const [key,name,min,max,step,suffix] of [...environmentRanges,...(kind==='walls'?[['height','Altura mínima',2,20,.5,' m'],['margin','Separación de paredes',1,15,.5,' m']]:[])]){
  const row=elem('div','param'),label=elem('label','',name),output=elem('output','',''),input=document.createElement('input');
  input.id='env_'+kind+'_'+key;label.htmlFor=input.id;output.id=input.id+'Out';input.type='range';input.min=min;input.max=max;input.step=step;label.append(output);row.append(label,input);section.append(row);controls.ranges[key]={input,output,row,suffix};
  input.addEventListener('input',environmentChanged);
 }
 select.addEventListener('change',environmentChanged);
 color.addEventListener('input',environmentChanged);envControls[kind]=controls;$('environmentControls').append(section);
}
function textureURLs(snapshot,urls){const out={};for(const k of textureKinds){const f=snapshot[textureKey(k)];if(f){out[k]=URL.createObjectURL(f);urls.push(out[k]);}}return out}
function updateTextureControls(){for(const k of textureKinds){const c=envControls[k],x=textures[k],f=files[textureKey(k)];if(!c)continue;c.actions.hidden=!x;c.optimize.disabled=!!x?.busy;c.restore.disabled=!!x?.busy||f===x?.original;c.remove.disabled=false;c.optimizeMode.disabled=!!x?.busy;
 c.info.textContent=x?.busy?'Procesando textura…':x&&f?x.original.name+' · '+x.width+' × '+x.height+' · '+mb(x.original.size)+(f!==x.original?' → '+mb(f.size)+' ('+x.optimizedWidth+' × '+x.optimizedHeight+')':' · original'):'Sin textura · JPG, PNG o WebP';
 }}
function textureChanged(){state.published=false;updateTextureControls();environmentChanged();save()}
async function decodeTexture(file){try{return await createImageBitmap(file)}catch{const img=new Image(),url=URL.createObjectURL(file);try{img.src=url;await img.decode();return img}finally{URL.revokeObjectURL(url)}}}
async function loadTexture(kind,file){
 if(!/\.(png|jpe?g|webp)$/i.test(file.name)||file.size>32*1024*1024)return notify('Selecciona JPG, PNG o WebP de hasta 32 MB.');
 const c=context(),rev=++textureRevision[kind];let bmp;
 try{bmp=await decodeTexture(file);if(!isCurrent(c)||rev!==textureRevision[kind])return;
 if(bmp.width*bmp.height>64e6||Math.max(bmp.width,bmp.height)>8192)throw Error('Máximo 8192 píxeles por lado y 64 megapíxeles.');
 textures[kind]={original:file,width:bmp.width,height:bmp.height};files[textureKey(kind)]=file;
 envControls[kind].color.value='#ffffff';if(kind==='walls')envControls[kind].material.value='solid';textureChanged();notify('Textura cargada. Puedes conservarla original u optimizarla.');
 }catch(e){if(isCurrent(c)&&rev===textureRevision[kind])notify('No se pudo cargar: '+e.message)}finally{bmp?.close?.()}
}
async function optimizeTexture(kind){
 const x=textures[kind];if(!x||x.busy)return;const c=context(),rev=++textureRevision[kind],limit=+envControls[kind].optimizeMode.value;let bmp;
 x.busy=true;updateTextureControls();
 try{bmp=await decodeTexture(x.original);const ratio=Math.min(1,limit/Math.max(bmp.width,bmp.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bmp.width*ratio));canvas.height=Math.max(1,Math.round(bmp.height*ratio));const ctx=canvas.getContext('2d');ctx.drawImage(bmp,0,0,canvas.width,canvas.height);
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',limit===4096?.92:limit===2048?.86:.8));if(!blob||blob.type!=='image/webp')throw Error('Este navegador no permite exportar WebP.');
 if(!isCurrent(c)||rev!==textureRevision[kind])return;
 if(blob.size>=x.original.size){files[textureKey(kind)]=x.original;notify('El original ya pesa menos; se conserva sin recomprimir.')}else{files[textureKey(kind)]=new File([blob],x.original.name.replace(/\.[^.]+$/,'')+'-optimizada.webp',{type:'image/webp'});x.optimizedWidth=canvas.width;x.optimizedHeight=canvas.height;notify('Textura optimizada: '+mb(x.original.size)+' → '+mb(blob.size)+'.');}
 x.busy=false;textureChanged();
 }catch(e){if(isCurrent(c)&&rev===textureRevision[kind]){x.busy=false;updateTextureControls();notify('No se pudo optimizar: '+e.message)}}finally{bmp?.close?.()}
}
function restoreTexture(kind){const x=textures[kind];if(!x)return;textureRevision[kind]++;x.busy=false;files[textureKey(kind)]=x.original;textureChanged()}
function removeTexture(kind){textureRevision[kind]++;delete textures[kind];delete files[textureKey(kind)];textureChanged()}
function environmentChanged(){updateEnvironmentOutputs();updateTextureControls();readInputs();state.published=false;refresh()}
function readEnvironment(){return normalizeEnvironment(Object.fromEntries(Object.entries(envControls).map(([kind,c])=>[kind,{material:c.material.value,color:c.color.value,...Object.fromEntries(Object.entries(c.ranges).map(([key,{input}])=>[key,+input.value]))}])))}
function writeEnvironment(raw){const normalized=normalizeEnvironment(raw);for(const [kind,c] of Object.entries(envControls)){const value=normalized[kind];c.material.value=value.material;c.color.value=value.color;for(const [key,{input}] of Object.entries(c.ranges))input.value=value[key]}updateEnvironmentOutputs()}
function updateEnvironmentOutputs(){for(const [kind,c] of Object.entries(envControls)){c.colorOutput.value=c.color.value.toUpperCase();const background=kind==='walls'&&c.material.value==='backdrop';for(const [key,{input,output,row,suffix}] of Object.entries(c.ranges)){row.hidden=background||(key==='tile'&&!files[textureKey(kind)]);output.value=suffix==='%'?Math.round(+input.value*100)+'%':(+input.value).toFixed(2)+suffix;}}}
$('resetEnvironment').onclick=()=>{for(const k of textureKinds){textureRevision[k]++;delete textures[k];delete files[textureKey(k)];}updateTextureControls();writeEnvironment();readInputs();state.published=false;refresh()};
function writeLook(raw){const x=normalizeLook(raw);$('lightMode').value=x.lightMode;$('toneMapping').value=x.toneMapping;for(const [k,,min] of lookControls){const input=$('look_'+k);if(min===undefined)input.checked=x[k];else input.value=x[k]}writeEnvironment(x.environment);updateLookOutputs()}
function readLook(){return normalizeLook({...Object.fromEntries(lookControls.map(([k,,min])=>[k,min===undefined?$('look_'+k).checked:+$('look_'+k).value])),lightMode:$('lightMode').value,toneMapping:$('toneMapping').value,environment:readEnvironment()})}
function updateLookOutputs(){for(const [k,,min,,,suffix] of lookControls){if(min===undefined)continue;const val=+$('look_'+k).value;const valOut=suffix==='%'?Math.round(val*100)+'%':suffix==='°'?Math.round(val)+'°':val.toFixed(2)+(suffix||'');$('look_'+k+'Out').textContent=valOut}$('look_shadowAmount').disabled=!$('look_shadow').checked;$('look_hdriRotation').disabled=!$('look_hdri').checked}
$('toneMapping').onchange=$('lightMode').onchange=()=>{readInputs();state.published=false;refresh()};
$('resetLook').onclick=()=>{writeLook({...blankProject(state.id).look,environment:state.look.environment});readInputs();state.published=false;refresh()};
function setTab(name){$('tabHeading').textContent=document.querySelector('[data-tab='+name+']').textContent;document.querySelector('.right').scrollTop=0;for(const btn of document.querySelectorAll('.tab')){const active=btn.dataset.tab===name;btn.classList.toggle('active',active);btn.setAttribute('aria-selected',String(active));$(btn.dataset.tab).hidden=!active}}
document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
function elem(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
function metric(container,name,value){const d=elem('div','metric');d.append(elem('small','',name),elem('b','',String(value)));container.append(d)}
function diag(container,label,value,cls=''){const d=elem('div','diagnostic '+cls);d.append(elem('span','',label),elem('b','',String(value)));container.append(d)}
const count=n=>Number.isFinite(n)?Number(n).toLocaleString('es-ES'):'—';
async function inspectFile(file){
 if(file.name.toLowerCase().endsWith('.blend')){
  if(!server)throw Error('El análisis de .blend necesita el servidor Blender propio. Puedes analizar un GLB o GLTF aquí.');
  const r=await fetch('/api/analyze-blend?name='+encodeURIComponent(file.name),{method:'POST',body:file});if(!r.ok){const a=await r.json();throw Error(a.error||'No se pudo analizar el .blend')}return await r.json()
 }
 return inspectModel(await readModel(file),{name:file.name,bytes:file.size,dependencies:dependencies.map(f=>({name:f.name,path:f.webkitRelativePath||f.name,size:f.size}))})
}
async function analyzeProject(){
 const run=++analysisRun,id=state.id,target=$('analysisTarget').value,kind=$('spaceType').value;
 $('analysisResult').replaceChildren(elem('p','hint','Inspeccionando archivo…'));$('recommendation').replaceChildren();$('applyRecommendation').disabled=true;currentRecommendation=null;
 let report=null,original=false;
 try{
  if(target==='source'&&(analysisFile||sourceFile)){report=await inspectFile(analysisFile||sourceFile);original=true}
  else if(target==='collision'&&files.collision){report=await inspectFile(files.collision)}
  else if(target==='selected'&&files.visual){report=await inspectFile(files.visual)}
  else throw Error(target==='source'?'Sube el archivo de origen de este proyecto para analizarlo.':'Este proyecto todavía no tiene ese archivo.');
  if(run!==analysisRun||id!==state.id)return;
  $('analysisSource').textContent=(original?'Origen: ':'Archivo: ')+report.name;
  const result=$('analysisResult');result.replaceChildren();
  const metrics=elem('div','metric-grid');
  metric(metrics,'Archivo',mb(report.bytes));metric(metrics,'Triángulos de malla',count(report.tris));metric(metrics,'Materiales',count(report.materials));metric(metrics,'Texturas / imágenes',count(report.images));metric(metrics,'Texturas (bytes)',report.textureBytes==null?'No determinado':mb(report.textureBytes));metric(metrics,'Mallas',count(report.meshes));result.append(metrics);
  diag(result,'Posiciones',report.attributes?.POSITION||'No determinado');
  diag(result,'Normales',report.attributes?.NORMAL||'No determinado');
  diag(result,'Recursos externos',report.missing?.length?report.missing.length+' no encontrados':'Sin faltantes detectados',report.missing?.length?'warn':'good');
  diag(result,'Iluminación del archivo',report.lights==null?'No determinada':count(report.lights)+' luces');
  diag(result,'Rendimiento','FPS: pendiente de prueba');
  if(report.missing?.length){const warn=elem('div','notice-box','Recursos que faltan: '+report.missing.slice(0,20).join(', ')+(report.missing.length>20?'…':''));result.append(warn)}
  if(report.nonTriangle)result.append(elem('p','notice-box','Hay primitivas no triangulares; requieren revisión.'));
  if(report.notes?.length)result.append(elem('p','hint',report.notes.join(' · ')));
  if(report.required?.length)result.append(elem('p','hint','Extensiones requeridas: '+report.required.join(', ')+'. Verificar compatibilidad del visor.'));
  if(target==='collision'){diag(result,'Modelo de colisión','Revisar correspondencia con el visual');$('recommendation').append(elem('p','hint','Analiza el origen o el modelo visual para generar recomendaciones.'));return}
  currentRecommendation=recommend(report,kind,false);
  const rec=$('recommendation');diag(rec,'Perfil visual',currentRecommendation.profile?'Máxima precisión geométrica':'Conservar GLB disponible');diag(rec,'Precisión de colisiones',currentRecommendation.nav.precision+'%');diag(rec,'Altura de cámara',currentRecommendation.nav.height.toFixed(2)+' m');diag(rec,'Salto',currentRecommendation.nav.jumpEnabled?currentRecommendation.nav.jump.toFixed(2)+' m':'Desactivado');diag(rec,'Exposición inicial',currentRecommendation.look.exposure.toFixed(2));diag(rec,'Iluminación base',currentRecommendation.look.lightMode==='neutral'?'Estudio neutro':'Iluminación del proyecto');diag(rec,'Sombras y oclusión','Desactivadas hasta probar rendimiento');
  const ul=elem('ul','recommend-list');for(const note of currentRecommendation.notes)ul.append(elem('li','',note));rec.append(ul,elem('p','hint','Recomendación inicial por reglas. No modifica la geometría ni los archivos; los ajustes de conversión se revisan aparte.'));
  $('applyRecommendation').disabled=false;
 }catch(error){if(run!==analysisRun)return;$('analysisSource').textContent='Análisis no disponible';$('analysisResult').replaceChildren(elem('p','notice-box',error.message));}
}
$('analyze').onclick=()=>{$('spaceType').value=state.spaceType;$('analysisDialog').showModal();analyzeProject()};
$('closeAnalysis').onclick=()=>$('analysisDialog').close();
$('analysisTarget').onchange=analyzeProject;
$('spaceType').onchange=()=>{state.spaceType=$('spaceType').value;save();analyzeProject()};
$('analysisFile').onchange=e=>{analysisFile=e.target.files[0]||null;$('analysisFileLabel').textContent=analysisFile?analysisFile.name:'';$('analysisTarget').value='source';analyzeProject()};
$('dependencies').onchange=e=>{dependencies=[...e.target.files];$('analysisFileLabel').textContent=[analysisFile?.name,dependencies.length+' dependencias'].filter(Boolean).join(' · ');analyzeProject()};
$('applyRecommendation').onclick=()=>{
 if(!currentRecommendation)return;
 const r=currentRecommendation;readInputs();if(r.profile)state.profile=r.profile;Object.assign(state,r.nav);state.look=normalizeLook({...r.look,environment:state.look.environment});state.published=false;render();save();$('analysisDialog').close();setTab('navPanel');apply();notify('Configuración inicial aplicada. Revisa el resultado caminando por el modelo.');
};
function renderReferences(){
 referenceURLs.forEach(URL.revokeObjectURL);referenceURLs=[];
 $('referenceList').replaceChildren();$('shelfImages').replaceChildren();$('compareRef').hidden=!referenceFiles.length;if(!referenceFiles.length)$('referenceShelf').hidden=true;
 referenceFiles.forEach((f,i)=>{const url=URL.createObjectURL(f);referenceURLs.push(url);
  for(const [container,removable] of [[$('referenceList'),true],[$('shelfImages'),false]]){const figure=elem('figure');const pic=document.createElement('img');pic.src=url;pic.alt=f.name;figure.append(pic,elem('figcaption','',f.name));if(removable){const b=elem('button','','×');b.setAttribute('aria-label','Quitar '+f.name);b.onclick=async()=>{const c=context();referenceFiles.splice(i,1);await dbOp('readwrite',c.id+':refs',referenceFiles);if(isCurrent(c))renderReferences()};figure.append(b)}container.append(figure)}
 })
}
$('referenceImages').onchange=async e=>{const c=context(),added=[...e.target.files].filter(f=>f.type.startsWith('image/')&&f.size<25_000_000);referenceFiles=[...referenceFiles,...added].slice(0,8);await dbOp('readwrite',c.id+':refs',referenceFiles);if(isCurrent(c)){renderReferences();e.target.value=''}};
$('compareRef').onclick=()=>{$('referenceShelf').hidden=!$('referenceShelf').hidden};
$('hideRefs').onclick=()=>$('referenceShelf').hidden=true;
$('intake').onclick=()=>$('intakeDialog').showModal();$('closeIntake').onclick=()=>$('intakeDialog').close();
$('copyGuide').onclick=async()=>{const text='Para preparar tu recorrido interactivo, envíanos el proyecto 3D con los materiales, texturas y recursos incluidos (o un GLB de máxima calidad). Si puedes, adjunta 3–5 renders de referencia y el logotipo. No es necesario buscar ni enviar las texturas individualmente: utiliza la función de empaquetar o archivar recursos de tu programa.';try{await navigator.clipboard.writeText(text);$('copyGuide').textContent='Solicitud copiada'}catch{notify(text)}};
// The workspace starts empty. Only an explicit save writes files to the private server.
const main=document.querySelector('main');
const rootAPI='/api/studio/';
const privateFields=['company','recipient','publicName','phone','whatsapp','web','email'];
const basePresets=[
 ['Vivienda',1.65,90,'interior'],
 ['Gimnasio',1.65,75,'interior'],['Interiorismo',1.6,90,'interior'],
 ['Comercio',1.65,85,'interior'],['Construcción modular',1.65,95,'general'],
 ['General',1.6,100,'general']
].map(([title,height,precision,spaceType])=>({title,settings:{
 height,precision,spaceType,clickWalk:spaceType==='interior',jumpEnabled:false,
 jump:.3,crouchEnabled:title==='General',
 look:normalizeLook(blankProject('').look),experience:normalizeExperience({})
}}));
let presets=basePresets,chosen=presets[0],clients=[],defaults,archive,busy=false;
const stored=new WeakMap();
const action=(text,run)=>{const b=elem('button','',text);b.type='button';b.onclick=run;return b};
async function perform(fn){
 if(busy)return;
 busy=true;document.body.setAttribute('aria-busy','true');
 try{await fn()}catch(err){notify(err.message)}finally{busy=false;document.body.removeAttribute('aria-busy')}
}
const list=kind=>apiJSON(rootAPI+kind);
const put=(kind,data,old)=>apiJSON(rootAPI+kind+(old?'/'+old.id:''),{
 method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,updated:old?.updated})
});
async function storeFile(f){
 if(!f)return null;
 if(!stored.has(f)){
  const {ref}=await apiJSON(rootAPI+'assets',{method:'POST',body:f});
  stored.set(f,{ref,name:f.name,type:f.type,size:f.size});
 }
 return stored.get(f);
}
async function loadFile(meta){
 if(!meta)return null;
 const r=await fetch(rootAPI+'assets/'+meta.ref);
 if(!r.ok)throw Error('Falta el archivo '+meta.name);
 const blob=await r.blob();
 if(blob.size!==meta.size)throw Error('Revisa la copia de '+meta.name);
 const f=new File([blob],meta.name,{type:meta.type});stored.set(f,meta);return f;
}
async function saveDraft(){
 if(!server)return notify('Para guardar, usa el servidor local de INMERSIA.');
 if(jobs.get(state.id)?.running)return notify('Espera a que termine el procesamiento.');
 readInputs();save();
 const c=context(),draft=structuredClone(state),snapshot={...files,source:sourceFile};
 const refs=[...referenceFiles],materials=structuredClone(Object.fromEntries(Object.entries(textures).map(([k,{original,...rest}])=>[k,rest])));
 for(const k of textureKinds)snapshot[k+'Original']=textures[k]?.original;
 const data={title:draft.title,client:draft.company,template:draft.preset.title,draft,materials,assets:{},refs:[]};
 $('save').textContent='Guardando…';$('save').disabled=true;
 try{
  for(const [k,f] of Object.entries(snapshot))data.assets[k]=await storeFile(f);
  for(const ref of refs)data.refs.push(await storeFile(ref));
  if(!isCurrent(c))return;
  const result=await put('projects',data,archive);
  if(isCurrent(c)){archive=result;notify('Proyecto guardado en este ordenador.')}
 }finally{$('save').textContent='Guardar';$('save').disabled=false}
}
async function openDraft(row,copy){
 notify('Abriendo proyecto…');
 const data=await list('projects/'+row.id),assets={},refs=[];
 for(const [k,meta] of Object.entries(data.assets))assets[k]=await loadFile(meta);
 for(const meta of data.refs)refs.push(await loadFile(meta));
 await startBlank();
 archive=copy?null:{id:data.id,updated:data.updated};
 Object.assign(state,data.draft,{id:state.id,published:false});
 if(state.preset)state.preset.title=presetTitle(state.preset.title);
 if(copy)state.title=(state.title.slice(0,70)+' · copia');
 sourceFile=assets.source;referenceFiles=refs;textures=data.materials;
 for(const k of textureKinds)if(textures[k])Object.assign(textures[k],{original:assets[k+'Original'],busy:false});
 for(const k of ['visual','collision','floorTexture','wallsTexture'])files[k]=assets[k];
 renderReferences();updateTextureControls();enterEditor();
 if(readyModel())apply();
}
function studioConfig(){
 return {clickWalk:!!state.clickWalk,entry:state.entry,contact:state.showContact?{
 name:state.publicName,phone:state.phone,whatsapp:state.whatsapp,email:state.email,web:state.web}:undefined};
}
function writeStudio(){
 for(const k of privateFields)$(k).value=state[k]||'';
 for(const k of ['showContact','clickWalk'])$(k).checked=!!state[k];
 $('coverFile').value='';
 $('coverPreview').hidden=$('clearCover').hidden=!state.cover;
 if(state.cover)$('coverPreview').src=state.cover;else $('coverPreview').removeAttribute('src');
 $('activePreset').textContent=state.preset?.title||'General';
 $('presetInfo').textContent='Los cambios solo afectan a este proyecto.';
 $('resetPreset').textContent='Restablecer valores de '+$('activePreset').textContent;
 $('entryHint').textContent=state.entry?'Posición guardada. Aplica para comprobarla.':'Entra en el recorrido, sitúate en el punto deseado y vuelve a la panorámica para guardarlo.';
 $('autoEntry').hidden=!state.entry;
}
function enterEditor(){
 $('notice').hidden=true;
 main.hidden=false;$('home').hidden=true;document.body.classList.remove('at-home');
 save();render();setTab('filesPanel');
}
function newProfile(){
 const name=$('clientName').value.trim(),client=clients.find(c=>c.title===name);
 return {...client?.fields,company:name,title:$('newTitle').value.trim()||'Nuevo proyecto',
  language:defaults?.language||'es',preset:structuredClone(chosen),...structuredClone(chosen.settings)};
}
$('createProject').onsubmit=e=>{e.preventDefault();perform(async()=>{
 const profile=newProfile();await startBlank();archive=null;Object.assign(state,profile);enterEditor();
})};
function selectPreset(item){
 chosen=item;$('presets').replaceChildren();
 for(const p of presets){
  const b=action(p.title,()=>selectPreset(p));b.setAttribute('aria-pressed',String(item===p));$('presets').append(b);
 }
 $('presetHint').textContent=summaryOf(item);
}
function summaryOf(item){
 const s=item.settings;
 return s.height.toFixed(2).replace('.',',')+' m · Colisiones '+s.precision+' % · '+(s.jumpEnabled?'Con salto':'Sin salto');
}
function line(container,title,note,...buttons){
 const row=elem('div','sheet record'),info=elem('div');
 info.append(elem('h3','',title),elem('small','',note));row.append(info,...buttons);container.append(row);
}
async function library(){
 if(server){
  const [customers,templates]=await Promise.all([list('clients'),list('templates')]);
  clients=customers;defaults=templates.find(t=>t.preferences);
  presets=await studioPresets(basePresets,templates,(row,old)=>put('templates',row,old));
 }
 $('clientNames').replaceChildren(...clients.map(c=>new Option(c.title,c.title)));
 $('defaultLang').value=defaults?.language||'es';
 selectPreset(presets.find(p=>p.title===chosen.title)||presets[0]);
}
async function page(name){
 for(const section of document.querySelectorAll('.home-work>section'))section.hidden=section.id!==name;
 for(const btn of document.querySelectorAll('[data-page]'))btn.classList.toggle('selected',btn.dataset.page===name);
 if(name==='proyectos'){
  const box=$('savedProjects');box.textContent='Cargando…';
  const rows=server?await list('projects'):[];
  box.textContent=rows.length?'':'Todavía no hay proyectos guardados.';
  for(const row of rows)line(box,row.title,[row.client,presetTitle(row.template),new Date(row.updated).toLocaleString('es-ES')].filter(Boolean).join(' · '),
   action('Abrir',()=>perform(()=>openDraft(row,false))),action('Duplicar',()=>perform(()=>openDraft(row,true))));
 }
 if(name==='clientes'){
  $('clientList').textContent=clients.length?'':'Guarda tu primera ficha en Marca y contacto.';
  for(const client of clients)line($('clientList'),client.title,client.fields.recipient||'Sin correo privado',
   action('Nuevo proyecto',()=>{$('clientName').value=client.title;page('inicio')}));
 }
 if(name==='plantillas'){
  $('templateList').replaceChildren();
  for(const item of presets)line($('templateList'),item.title,summaryOf(item),action('Usar plantilla',()=>{selectPreset(item);page('inicio')}));
 }
 if(name==='configuracion')$('serverInfo').textContent=server?'Servidor local activo · '+(cloudStorage?cloudMessage||'Cloudflare configurado':'Entrega local'):'Sin servidor local';
}
for(const btn of document.querySelectorAll('[data-page]'))btn.onclick=()=>perform(()=>page(btn.dataset.page));
$('createNew').onclick=()=>page('inicio');
$('publicationsHome').onclick=()=>cloudStorage?$('managePublications').click():notify('Las publicaciones comerciales requieren Cloudflare R2.');
$('defaultLang').innerHTML=$('language').innerHTML;
$('saveDefaults').onclick=()=>perform(async()=>{
 const settings={title:'Preferencias',preferences:true,language:$('defaultLang').value};
 defaults={...settings,...await put('templates',settings,defaults)};notify('Preferencia guardada.');
});
$('backHome').onclick=()=>perform(async()=>{
 if(publishing.size||jobs.get(state.id)?.running)return notify('Espera a que termine la operación.');
 if(!confirm('¿Volver al inicio? Los cambios que no hayas guardado se perderán.'))return;
 await startBlank();archive=null;main.hidden=true;$('home').hidden=false;document.body.classList.add('at-home');
 $('breadcrumb').textContent='Estudio privado';$('createProject').reset();chosen=basePresets[0];await page('inicio');await library();
});
$('save').onclick=()=>perform(saveDraft);
$('saveClient').onclick=()=>perform(async()=>{
 const fields=Object.fromEntries(privateFields.map(k=>[k,$(k).value.trim()]));
 if(!fields.company)return notify('Escribe el nombre del cliente.');
 if(!$('recipient').reportValidity())return;
 const old=clients.find(c=>c.title===fields.company);
 if(old&&!confirm('¿Actualizar la ficha de '+fields.company+'?'))return;
 await put('clients',{title:fields.company,fields},old);await library();notify('Ficha guardada. En cada proyecto debes activar el contacto público.');
});
$('savePreset').onclick=()=>perform(async()=>{
 const title=presetTitle(prompt('Nombre de la nueva plantilla de visualización y movimiento')?.trim().slice(0,60));
 if(!title)return;
 if(presets.some(p=>p.title.toLowerCase()===title.toLowerCase()))return notify('Ya existe una plantilla con ese nombre.');
 readInputs();
 const settings=Object.fromEntries(['height','precision','jump','jumpEnabled','crouchEnabled','spaceType','clickWalk','look','experience'].map(k=>[k,state[k]]));
 await put('templates',{title,settings});await library();notify('Plantilla guardada sin archivos, posición ni datos del cliente.');
});
$('resetPreset').onclick=()=>{
 if(!confirm('¿Restablecer los ajustes visuales y de movimiento de la plantilla?'))return;
 Object.assign(state,structuredClone(state.preset.settings),{published:false});render();save();
};
for(const key of [...privateFields,'clickWalk','showContact'])$(key).oninput=()=>{
 state[key]=$(key).type==='checkbox'?$(key).checked:$(key).value.trim();state.published=false;refresh();
};
$('autoEntry').onclick=()=>{delete state.entry;state.published=false;writeStudio();refresh()};
$('setEntry').onclick=()=>{
 if(currentPreview?.status!=='ready')return notify('Aplica la vista previa y entra en el recorrido primero.');
 $('preview').contentWindow.postMessage({type:'read-entry',id:currentPreview.id},location.origin);
};
window.addEventListener('message',e=>{
 if(e.origin!==location.origin||e.source!==$('preview').contentWindow||!currentPreview||e.data?.id!==currentPreview.id||e.data?.type!=='entry')return;
 if(!e.data.entry)return notify('Camina hasta el punto de entrada, ponte de pie y vuelve a la panorámica.');
 state.entry=e.data.entry;state.published=false;writeStudio();refresh();notify('Entrada elegida. Aplica para comprobarla.');
});
$('clearCover').onclick=()=>{delete state.cover;state.published=false;writeStudio();refresh()};
$('coverFile').onchange=async e=>{
 const file=e.target.files[0],c=context();if(!file)return;
 try{
  const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  canvas.width=1200;canvas.height=630;const scale=Math.max(1200/bitmap.width,630/bitmap.height);
  ctx.fillStyle='white';ctx.fillRect(0,0,1200,630);
  ctx.drawImage(bitmap,(1200-bitmap.width*scale)/2,(630-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale);bitmap.close();
  if(!isCurrent(c))return;
  for(const q of [.86,.7,.5,.32]){
   const jpeg=canvas.toDataURL('image/jpeg',q);
   if(jpeg.length<300000){state.cover=jpeg;state.published=false;writeStudio();refresh();return}
  }
  notify('Prueba una portada más sencilla.');
 }catch{notify('No se pudo leer la portada.')}
};

try{const r=await fetch('/api/status');if(r.ok){const status=await r.json();server=status.server===true;cloudStorage=status.storage==='r2'}}catch{}if(cloudStorage){fetch('/api/r2/status').then(r=>r.json()).then(r=>{cloudMessage=r.message;if(state&&!switching)refresh()}).catch(()=>{cloudMessage='No se pudo verificar R2';if(state&&!switching)refresh()})}$('converterHelp').textContent=server?'Conversión mediante el motor de producción.':'La conversión Blender necesita el servidor propio. Para probar aquí, importa los dos GLB en Opciones avanzadas.';$('managePublications').hidden=!cloudStorage;await startBlank();


$('createProject').reset();selectPreset(chosen);await perform(library);

function showKit(link,cfg,info){
 $('link').value=link;
 const box=elem('div','','Preparando recursos…');
 $('resources').replaceChildren(box);$('delivery').showModal();
 if(info.disabled){box.textContent='Activa el enlace antes de preparar el correo.';return}
 import('./kit.mjs').then(({makeKit})=>makeKit(box,link,cfg,info))
  .catch(()=>{box.textContent='El enlace está listo, pero los recursos no se pudieron preparar.'});
}
