// A customer model must not inherit the demo's identity or surface finish.
export function configureGenericScene(config){
 config.offset=[0,0,0];
 config.spawnCandidates=[[0,0,0]];
 config.spawnDirection=null;
 config.description='Explora el espacio en primera persona.';
 config.logo=null;
 config.ground={...config.ground,texture:null};
 config.lights=[{type:'directional',color:'#ffffff',intensity:1,position:[-4,7,3]},{type:'directional',color:'#ffffff',intensity:.35,position:[4,3,-3]}];
 return config;
}
