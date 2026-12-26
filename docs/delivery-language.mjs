export const LANGUAGES=Object.freeze({es:'Español',en:'English',fr:'Français',pt:'Português',ca:'Català'});
export const MAX_DESCRIPTION=360;
export function normalizeDelivery(raw={}){
 const language=typeof raw?.language==='string'&&Object.hasOwn(LANGUAGES,raw.language)?raw.language:'es';
 const description=typeof raw?.description==='string'?raw.description.trim().slice(0,MAX_DESCRIPTION):'';
 return {language,description};
}
