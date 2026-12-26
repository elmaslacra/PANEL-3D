// Some mobile browsers update innerWidth/innerHeight before or after their
// fixed-position layout. Measure the actual scene container instead.
export function readViewerSize(element){
 const rect=element.getBoundingClientRect();
 const width=Math.round(rect.width),height=Math.round(rect.height);
 return Number.isFinite(width)&&Number.isFinite(height)&&width>0&&height>0?{width,height}:null;
}
export function createViewportSync(element,apply){
 let last=null;
 return (force=false)=>{
  const size=readViewerSize(element);
  if(!size||!force&&last&&last.width===size.width&&last.height===size.height)return false;
  apply(size.width,size.height);
  last=size;
  return true;
 };
}
