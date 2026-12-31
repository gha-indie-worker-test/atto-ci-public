// Bounded destruction-state reference, not guest execution.
function destructorModel(){
 const init={g:0,phase:"empty",strong:0,readers:0,begun:0,done:0};
 const events=["construct","retain","lease","drop","end","complete","staleDrop"];
 function step(s,e,fault=""){
  const n={...s};
  if(e==="construct"&&(s.phase==="empty"||(fault==="early_reuse"&&s.phase==="destroying"))&&s.g<2){n.g++;n.phase="live";n.strong=1;n.readers=0;}
  else if(e==="retain"&&s.phase==="live"&&s.strong>0&&s.strong<2)n.strong++;
  else if(e==="lease"&&s.phase==="live"&&s.strong>0&&s.readers<2)n.readers++;
  else if(e==="drop"&&s.phase==="live"&&s.strong>0)n.strong--;
  else if(e==="end"&&s.phase==="live"&&s.readers>0)n.readers--;
  else if(e==="complete"&&s.phase==="destroying"){n.done++;n.phase="empty";}
  else if(e==="staleDrop"&&fault==="stale_release"&&s.g===2&&s.phase==="live"&&s.strong>0)n.strong--;
  if(n.phase==="live"&&n.strong===0&&(n.readers===0||fault==="ignore_readers")){
   n.phase="destroying";n.begun++;
   if(fault==="double_claim")n.begun++;
  }
  return n;
 }
 function valid(s,e,n){
  if(n.done>n.begun||n.begun>n.g||n.g-n.done>1)return false;
  if(n.phase==="empty"&&(n.strong||n.readers||n.done!==n.g||n.begun!==n.g))return false;
  if(n.phase==="destroying"&&(n.strong||n.readers||n.begun!==n.g||n.done!==n.g-1))return false;
  if(n.phase==="live"&&(n.begun!==n.g-1||n.done!==n.g-1||n.strong+n.readers===0))return false;
  if(e==="staleDrop"&&JSON.stringify(s)!==JSON.stringify(n))return false;
  return true;
 }
 function explore(fault=""){
  const q=[init],seen=new Set([JSON.stringify(init)]);let edges=0;
  for(let i=0;i<q.length;i++)for(const e of events){
   const n=step(q[i],e,fault);edges++;
   if(!valid(q[i],e,n))return {violation:true,event:e,state:q[i],next:n};
   const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);q.push(n);}
  }
  return {violation:false,states:q.length,edges};
 }
 const normal=explore();if(normal.violation)throw Error("normal failed");
 const faults=["early_reuse","ignore_readers","double_claim","stale_release"].map(fault=>({fault,...explore(fault)}));
 if(faults.some(x=>!x.violation))throw Error("mutant escaped");
 return {normal,faults,scope:"two incarnations, up to two owners and readers, abstract serialized transitions; not C++ memory model or liveness proof"};
}
console.log(JSON.stringify(destructorModel(),null,2));
