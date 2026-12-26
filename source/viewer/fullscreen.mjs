// Device rotation is not a trusted activation. Retry once on the next gesture
// if the initial landscape request is rejected. Never repeatedly force it.
export function createAutoFullscreen({eligible,active,request}){
 let generation=0,done=false,pending=false;
 function attempt(gesture){
  if(!eligible()||done)return;
  if(active()){done=true;return}
  if(pending)return
  const run=generation;pending=true;
  const complete=success=>{
   if(run!==generation)return;
   pending=false;if(success||gesture||active())done=true;
   // If a gesture arrived during a prior request, wait for the next genuine
   // gesture rather than retrying asynchronously without user activation.
  };
  try{Promise.resolve(request()).then(()=>complete(true),()=>complete(false))}
  catch{complete(false)}
 }
 return {landscape(){attempt(false)},gesture(){attempt(true)},portrait(){generation++;done=false;pending=false}};
}
