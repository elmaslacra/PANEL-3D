import assert from 'node:assert/strict';
import {MESSAGES,translate,poseHintKey} from '../source/viewer/i18n.mjs';
import {LANGUAGES,normalizeDelivery,MAX_DESCRIPTION} from '../source/viewer/delivery-language.mjs';
assert.deepEqual(Object.keys(MESSAGES),Object.keys(LANGUAGES));
for(const [lang,strings] of Object.entries(MESSAGES)){
 assert.deepEqual(Object.keys(strings),Object.keys(MESSAGES.es));
 assert.ok(Object.values(strings).every(s=>typeof s==='string'&&s.trim()));
 assert.equal(translate(lang,'enter'),strings.enter);
 assert.notEqual(translate(lang,'rotatePhone'),'rotatePhone');
}
assert.equal(translate('xx','enter'),'Recorrido interactivo');
assert.equal(translate('en','resume'),'Interactive tour');
assert.equal(translate('fr','rotateTablet'),'Tournez votre tablette');
assert.equal(translate('pt','jump'),'Saltar');
assert.equal(translate('ca','crouch'),'Ajupir-se');
assert.deepEqual(normalizeDelivery({language:'fr',description:'  Bienvenue !  '}),{language:'fr',description:'Bienvenue !'});
assert.equal(normalizeDelivery({language:'__proto__',description:3}).language,'es');
assert.equal(normalizeDelivery({description:'x'.repeat(500)}).description.length,MAX_DESCRIPTION);
console.log('PASS: all five dictionaries, orientation copy, locale fallback and project description constraints');

for(const lang of Object.keys(MESSAGES)){
 for(const crouched of [true,false]){assert.ok(!/\bC\b/.test(translate(lang,poseHintKey(crouched,true))));assert.ok(/\bC\b/.test(translate(lang,poseHintKey(crouched,false))));}
}
assert.equal(translate('es',poseHintKey(false,true)),'Vista de pie');
console.log('PASS: touch posture messages use no keyboard instructions in any language');
