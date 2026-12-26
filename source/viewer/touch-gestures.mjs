// WebKit can interpret repeated taps as native page zoom even when the
// pointer event was cancelled. Consume the actual touch events on controls
// driven by Pointer Events, without disabling browser zoom in the editor.
export function guardPointerSurface(element){
 const cancel=event=>{if(event.cancelable)event.preventDefault()};
 for(const name of ['touchstart','touchmove','touchend','dblclick'])element.addEventListener(name,cancel,{passive:false});
}
// Jump is immediate on pointerdown (one request per intentional tap).
// Mouse and keyboard use their own paths; a compatibility click from a
// cancelled touch must not make a second jump.
export function bindJumpInput(element,requestJump){
 const cancel=event=>{if(event.cancelable)event.preventDefault()};
 for(const name of ['touchstart','touchmove','touchend','dblclick'])element.addEventListener(name,cancel,{passive:false});
 element.addEventListener('pointerdown',event=>{
  if(event.button!==0)return;
  cancel(event);requestJump();
 });
 element.addEventListener('click',event=>{if(event.detail===0&&event.pointerType!=='touch')requestJump()});
}
