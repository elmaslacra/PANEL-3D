export const SITE='https://inmersia.dev';
export const roles=['visual','collision','floorTexture','wallsTexture'];
export const validRevision=id=>typeof id==='string'&&/^[a-f0-9]{40}$/.test(id);
export const reserved=new Set(['api','viewer','assets','login','admin','r','favicon','robots','sitemap','health','status','www']);
export const validSlug=s=>typeof s==='string'&&/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(s)&&!reserved.has(s);
export const linkKey=s=>'links/'+s+'.json';
export const manifestKey=id=>'projects/'+id+'/manifest.json';
export const types={'.glb':'model/gltf-binary','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'};
export const knownObject=(id,role,key)=>roles.includes(role)&&typeof key==='string'&&Object.keys(types).some(ext=>key==='projects/'+id+'/'+role+ext&&((role==='visual'||role==='collision')=== (ext==='.glb')));
export const validLink=(link,slug)=>link?.slug===slug&&validSlug(slug)&&['active','disabled','deleted'].includes(link.status)&&validRevision(link.current)&&Array.isArray(link.versions);
export function publicConfig(meta,slug,revision){
 const v=structuredClone(meta.config);delete v.cover;
 for(const role of ['visual','collision'])v[role]='/api/public/'+slug+'/'+revision+'/'+role;
 v.surfaceTextures=Object.fromEntries(['floor','walls'].filter(k=>knownObject(revision,k+'Texture',meta.objects[k+'Texture'])).map(k=>[k,'/api/public/'+slug+'/'+revision+'/'+k+'Texture']));
 v.logo=meta.logo?'/api/public/'+slug+'/'+revision+'/logo':null;v.logoEnabled=!!meta.logo&&v.logoEnabled!==false;
 v.environment='/viewer/assets/hdr/abandoned_garage_1k.hdr';return v;
}
