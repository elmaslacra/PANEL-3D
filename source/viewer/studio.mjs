// Only these opt-in fields may leave the private editor.
export function studioOptions(raw) {
  const options = {clickWalk:raw?.clickWalk===true};
  const vector = v => Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
  const pose = raw?.entry;
  if (vector(pose?.position) && vector(pose.direction) && Math.hypot(...pose.direction)>.01)
    options.entry = {position:pose.position,direction:pose.direction};
  const text = v => typeof v==='string' ? v.trim().slice(0,200) : '';
  const c = raw?.contact;
  if(c && typeof c==='object'){
    const contact = {name:text(c.name)};
    for(const k of ['phone','whatsapp'])
      if(/^\+?[\d ().-]{6,28}$/.test(text(c[k])))contact[k]=text(c[k]);
    if(/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(text(c.email)))contact.email=text(c.email);
    try{const u=new URL(text(c.web));if(u.protocol==='https:'&&!u.username&&!u.password)contact.web=u.href}catch{}
    if(Object.keys(contact).length>1)options.contact=contact;
  }
  return options;
}

export function mountContact(c,language){
 if(!c)return;
 const [label,close]=({es:['Contacto','Cerrar'],en:['Contact','Close'],ca:['Contacte','Tanca'],fr:['Contact','Fermer'],pt:['Contacto','Fechar']})[language]||['Contacto','Cerrar'];
 const btn=document.createElement('button'),modal=document.createElement('dialog');
 btn.id='tour-contact';btn.title=label;btn.setAttribute('aria-label',label);
 btn.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" width="21" stroke-width="1.7" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M3 7l9 6 9-6"/></svg>';
 const css=document.createElement('style');
 css.textContent='#view-actions #tour-contact{width:44px;padding:0}body:not(.is-overview) #view-actions #tour-contact{display:none!important}#tour-card{margin:auto;background:white;color:#181818;padding:24px;width:min(320px,86vw);max-height:85dvh;overflow:auto;border:none;border-radius:14px;font:15px system-ui;overflow-wrap:anywhere}#tour-card::backdrop{background:#0005}#tour-card a{display:block;color:inherit;padding:12px 0;border-bottom:1px solid #eee}#tour-card button{margin-top:16px;padding:10px;width:100%;border:0;border-radius:7px;background:#171717;color:white;cursor:pointer}';
 modal.id='tour-card';modal.setAttribute('aria-label',label);
 const title=document.createElement('strong');title.textContent=c.name||label;modal.append(title);
 for(const [text,href] of [[c.phone,'tel:'+c.phone],[c.whatsapp&&'WhatsApp','https://wa.me/'+c.whatsapp?.replace(/\D/g,'')],[c.email,'mailto:'+c.email],[c.web,c.web]]){
  if(!text)continue;
  const a=document.createElement('a');a.textContent=text;a.href=href;a.target='_blank';a.rel='noopener noreferrer';modal.append(a);
 }
 const done=document.createElement('button');done.textContent=close;done.onclick=()=>modal.close();modal.append(done);
 btn.onclick=()=>modal.showModal();document.head.append(css);document.querySelector('#view-actions').prepend(btn);document.body.append(modal);
}
