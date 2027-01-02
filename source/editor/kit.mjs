import {qr,zipSync,strToU8} from './delivery-vendor.mjs';

const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function base64(bytes){
 let raw='';
 for(let i=0;i<bytes.length;i+=16000)raw+=String.fromCharCode(...bytes.subarray(i,i+16000));
 return btoa(raw);
}
const wrap=s=>s.match(/.{1,76}/g).join('\r\n');
function download(name,data,type){
 const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');
 a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
const copy={
 es:['Tu recorrido 3D está listo para compartir.','Abrir recorrido interactivo','Recursos para tu equipo','El ZIP incluye la guía de navegación, el código QR y el código para integrar el visor en tu web.','¿Necesitas un ajuste? Responde a este correo.','Arrastra para girar la panorámica y usa la rueda o dos dedos para acercarte. Entra en el recorrido para caminar.','En ordenador, usa WASD o las flechas y mueve el ratón para mirar. Esc vuelve a la panorámica.','En móvil o tableta, gira la pantalla en horizontal. Usa las flechas y arrastra para mirar.','Apunta al suelo y pulsa para avanzar.','Espacio para saltar.','C para agacharte.'],
 en:['Your 3D tour is ready to share.','Open interactive tour','Resources for your team','The ZIP includes a navigation guide, QR code and embed code for your site.','Need a change? Reply to this email.','Drag to orbit and use the wheel or pinch to zoom. Enter the tour to walk.','Use WASD or the arrow keys to walk and the mouse to look around. Press Esc to return to the overview.','On a phone or tablet, turn to landscape. Use the arrows and drag to look around.','Click the ground to move.','Space to jump.','C to crouch.'],
 fr:['Votre visite 3D est prête à être partagée.','Ouvrir la visite interactive','Ressources pour votre équipe','Le ZIP contient le guide, le code QR et le code d’intégration pour votre site.','Une modification ? Répondez à cet e-mail.','Faites glisser pour tourner et zoomez avec la molette ou deux doigts. Entrez pour marcher.','Utilisez WASD ou les flèches et la souris pour regarder. Échap pour revenir à la vue panoramique.','Sur mobile ou tablette, passez en mode paysage. Utilisez les flèches et faites glisser pour regarder.','Cliquez au sol pour avancer.','Espace pour sauter.','C pour vous accroupir.'],
 pt:['O seu percurso 3D está pronto para partilhar.','Abrir percurso interativo','Recursos para a sua equipa','O ZIP inclui o guia, o código QR e o código de integração para o seu site.','Precisa de ajustes? Responda a este e-mail.','Arraste para rodar e use a roda ou dois dedos para ampliar. Entre para caminhar.','Use WASD ou as setas e mova o rato para olhar. Esc para voltar à panorâmica.','No telemóvel ou tablet, rode para a horizontal. Use as setas e arraste para olhar.','Clique no chão para avançar.','Espaço para saltar.','C para se agachar.'],
 ca:['El teu recorregut 3D està a punt per compartir.','Obre el recorregut interactiu','Recursos per al teu equip','El ZIP inclou la guia, el codi QR i el codi per integrar el visor al teu web.','Necessites cap ajust? Respon a aquest correu.','Arrossega per girar i fes servir la roda o dos dits per ampliar. Entra per caminar.','Fes servir WASD o les fletxes i el ratolí per mirar. Esc per tornar a la panoràmica.','En mòbil o tauleta, gira la pantalla en horitzontal. Fes servir les fletxes i arrossega per mirar.','Prem el terra per avançar.','Espai per saltar.','C per ajupir-te.']
};
export async function makeKit(box,url,cfg,info){
 const link=new URL(url);
 if(link.protocol!=='https:'||link.hostname!=='inmersia.dev'){
  box.textContent='El paquete comercial se habilita con un enlace de inmersia.dev.';return;
 }
 const [intro,open,resources,description,reply,orbit,desktop,mobile,click,jump,crouch]=copy[cfg.language]||copy.es;
 const title=escape(cfg.title),href=escape(link.href);
 const iframe='<iframe src="'+href+'" title="'+title+'" style="width:100%;aspect-ratio:16/9;border:0" loading="lazy" allow="fullscreen; pointer-lock" allowfullscreen></iframe>';
 const guide=[orbit,desktop,mobile,cfg.studio?.clickWalk&&click,cfg.jumpEnabled&&jump,cfg.crouchEnabled&&crouch].filter(Boolean);
 const code=await qr(link.href,{width:800,margin:4,errorCorrectionLevel:'M'});
 const png=Uint8Array.from(atob(code.split(',')[1]),c=>c.charCodeAt(0));
 const page='<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+title+'</title><main style="font:17px/1.6 system-ui;max-width:640px;margin:6vw auto;padding:24px">INMERSIA<h1>'+title+'</h1><a href="'+href+'">'+open+'</a>'+guide.map(t=>'<p>'+t+'</p>').join('')+'<img width="154" alt="QR" src="'+code+'"></main>';
 const zip=zipSync({'Guia.html':strToU8(page),'QR.png':png,'iframe.txt':strToU8(iframe),'Enlace.txt':strToU8(link.href)});
 function mail(cover){
  return '<article style="font:16px/1.5 Arial,sans-serif;max-width:580px;margin:auto;padding:28px;border:1px solid #e6e6e6;border-radius:16px;color:#191919;background:white"><strong>INMERSIA</strong><hr style="border:0;border-top:1px solid #eee;margin:22px 0"><small>'+escape(info.company)+'</small><h2 style="margin:5px 0;font-size:30px">'+title+'</h2><p>'+intro+'</p>'+
   (cover?'<img width="540" style="width:100%;border-radius:12px" alt="'+title+'" src="'+escape(cover)+'">':'')+
   '<a target="_blank" rel="noopener" style="display:block;text-align:center;padding:14px;background:#191919;color:white;text-decoration:none;border-radius:8px;margin:16px 0" href="'+href+'">'+open+'</a><p style="text-align:center;overflow-wrap:anywhere">'+href+'</p><hr style="border:0;border-top:1px solid #eee;margin:22px 0"><b>'+resources+'</b><p>'+description+'</p><small>'+reply+'</small></article>';
 }
 function eml(){
  const b='inmersia_'+crypto.randomUUID();
  const addr=/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+$/.test(info.recipient||'')?info.recipient:'';
  const lines=['X-Unsent: 1','To: '+addr,'Subject: =?UTF-8?B?'+base64(strToU8('INMERSIA · '+cfg.title))+'?=','MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="'+b+'"','',
   '--'+b,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',wrap(base64(strToU8(mail(info.cover?'cid:cover@inmersia.dev':''))))];
  if(info.cover)lines.push('--'+b,'Content-Type: image/jpeg','Content-ID: <cover@inmersia.dev>','Content-Disposition: inline','Content-Transfer-Encoding: base64','',wrap(info.cover.split(',')[1]));
  lines.push('--'+b,'Content-Type: application/zip; name="Inmersia.zip"','Content-Disposition: attachment; filename="Inmersia.zip"','Content-Transfer-Encoding: base64','',wrap(base64(zip)),'--'+b+'--','');
  download('Entrega.eml',lines.join('\r\n'),'message/rfc822');
 }
 box.innerHTML='<div class="dialog-actions"></div><details><summary>Integrar en una web</summary><textarea readonly rows="4" aria-label="Código para integrar"></textarea></details><details><summary>Vista previa del correo</summary>'+mail(info.cover)+'</details><p class="hint">El borrador incluye el ZIP adjunto. Revisa el destinatario antes de enviarlo desde tu correo.</p>';
 const area=box.querySelector('textarea');area.value=iframe;
 for(const [label,fn] of [['Correo .eml',eml],['Descargar ZIP',()=>download('Inmersia.zip',zip,'application/zip')],['QR',()=>download('QR.png',png,'image/png')],['Copiar iframe',async e=>{
  const b=e.currentTarget;try{await navigator.clipboard.writeText(iframe);b.textContent='Copiado'}catch{area.parentElement.open=true;area.select()}
 }]]){
  const btn=document.createElement('button');btn.textContent=label;btn.onclick=fn;box.firstChild.append(btn);
 }
}
