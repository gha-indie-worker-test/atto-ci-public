// Abstract restricted echo refinement: one checked read, one owned payload,
// one admission, and independent delivery. Serialized transitions, finite
// payload identities, no OS or general scheduler liveness proof.
function explore(mutant=""){
 const initial={phase:"read",tag:-1,record:-1,transferred:-1,queued:-1,admission:"",delivered:-1,exit:-1,closed:false,writes:0};
 const key=JSON.stringify,clone=s=>JSON.parse(key(s));
 const queue=[[initial,[]]],seen=new Set([key(initial)]);let transitions=0,pressure=0,failures=0,deliveries=0;
 for(let i=0;i<queue.length;i++){
  const [s,trace]=queue[i],edges=[];
  const add=(name,fn)=>{const t=clone(s);fn(t);edges.push([name,t]);};
  if(s.phase==="read"){
   for(const record of [0,1])add("record "+record,t=>{t.tag=0;t.record=record;t.transferred=mutant==="corrupt-payload"?1-record:record;t.phase="write";});
   for(const tag of [1,2])add("terminal "+tag,t=>{t.tag=tag;t.exit=tag===1?11:14;t.phase=mutant==="echo-terminal"?"write":"drain";});
  }
  if(s.phase==="write"){
   add("pressure",t=>{if(mutant==="commit-on-pressure"){t.queued=t.transferred;t.writes++;}});
   add("admit",t=>{t.queued=t.transferred;t.transferred=-1;t.writes++;t.admission="ok";t.exit=0;t.phase="drain";});
   add("reject",t=>{t.transferred=-1;t.admission="error";t.exit=12;t.phase="drain";});
  }
  if(s.phase==="drain"){
   if(s.queued!==-1){
    add("deliver",t=>{t.delivered=t.queued;t.queued=-1;});
    add("delivery failure",t=>{t.queued=-1;if(t.exit===0&&mutant!=="conceal-delivery-failure")t.exit=74;});
   }else add("close",t=>{t.closed=true;t.phase="done";});
   if(mutant==="close-before-drain"&&s.queued!==-1)add("premature close",t=>{t.closed=true;t.phase="done";});
  }
  for(const [name,t] of edges){
   transitions++;let error=null;
   if(t.tag!==0&&(t.phase==="write"||t.writes||t.queued!==-1||t.delivered!==-1))error="terminal input reached output";
   if(t.tag===0&&[t.transferred,t.queued,t.delivered].some(x=>x!==-1&&x!==t.record))error="payload identity changed";
   if(t.writes>1||name==="pressure"&&key(s)!==key(t))error="pressure committed output";
   if(t.admission==="error"&&(t.writes||t.exit!==12))error="failed admission committed";
   if(name==="delivery failure"&&s.exit===0&&t.exit!==74)error="delivery failure hidden by success";
   if(t.closed&&t.queued!==-1)error="close before drain";
   if(name==="pressure")pressure++;if(name==="reject"||name==="delivery failure")failures++;if(name==="deliver")deliveries++;
   if(error)return {error,trace:[...trace,name]};
   const k=key(t);if(!seen.has(k)){seen.add(k);queue.push([t,[...trace,name]]);}
  }
 }
 return {states:seen.size,transitions,pressure,failures,deliveries};
}
const profile=explore();
if(profile.error||!profile.pressure||!profile.failures||!profile.deliveries)throw Error(JSON.stringify(profile));
const controls=["corrupt-payload","echo-terminal","commit-on-pressure","conceal-delivery-failure","close-before-drain"].map(mutant=>({mutant,...explore(mutant)}));
for(const c of controls)if(!c.error)throw Error("undetected "+c.mutant);
console.log(JSON.stringify({profile,controls},null,2));
