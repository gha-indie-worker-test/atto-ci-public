// MODEL_ONLY: two generations, two frame slots, one replacement; atomic SC steps.
// Cancellation is not physical completion. Running cancellation requires dispatch-stop acknowledgment.
// Frame and image cleanup may fail and retry. No runtime refinement, weak-memory, unbounded cardinality or liveness claim.
function verify(mutant="none"){
 const start={route:0,published:false,images:["current","prepared"],pins:[0,0],frames:[null,null]};
 const queue=[{s:start,trace:[]}],seen=new Set([JSON.stringify(start)]);
 let edges=0,collected=0,retried=0,dispatchAcks=0,frameRetries=0;
 function invariant(s){
  if(s.images[s.route]!=="current")return "route not current";
  for(let g=0;g<2;g++){
   const live=s.frames.filter(f=>f&&f.g===g).length;
   if(s.pins[g]!==live)return "pin accounting differs from physical frame ownership";
   if(["cleaning","failed","reclaimed"].includes(s.images[g])&&live)return "image cleanup with live frames";
  }
  for(const f of s.frames)if(f&&f.active&&["cleanup","cleanup-failed"].includes(f.phase))return "frame cleanup before physical dispatch stopped";
  return null;
 }
 for(let k=0;k<queue.length;k++){
  const {s,trace}=queue[k],next=[];
  function step(label,f){const t=JSON.parse(JSON.stringify(s));f(t);next.push([label,t]);}
  if(!s.published)step("publish",t=>{t.route=1;t.published=true;t.images=["retired","current"];});
  for(let i=0;i<2;i++){
   const f=s.frames[i];
   if(!f){step("admit "+i,t=>{t.frames[i]={g:t.route,phase:"running",active:true};t.pins[t.route]++;});continue;}
   if(f.phase==="running"){
    step("suspend "+i,t=>{t.frames[i].phase="suspended";t.frames[i].active=false;});
    step("finish "+i,t=>{t.frames[i]=null;t.pins[f.g]--;});
   }
   if(f.phase==="suspended")step("resume "+i,t=>{if(mutant==="resume-latest")t.frames[i].g=t.route;t.frames[i].phase="running";t.frames[i].active=true;});
   if(["running","suspended"].includes(f.phase))step("cancel "+i,t=>{t.frames[i].phase="cancelled";if(mutant==="cancel-drops-pin")t.pins[f.g]--;});
   if(f.phase==="cancelled"&&f.active)step("dispatch stopped "+i,t=>{t.frames[i].active=false;});
   if(["cancelled","cleanup-failed"].includes(f.phase)&&(!f.active||mutant==="cleanup-before-stop"))
    step("begin frame cleanup "+i,t=>{t.frames[i].phase="cleanup";});
   if(f.phase==="cleanup"){
    step("frame cleanup fails "+i,t=>{t.frames[i].phase="cleanup-failed";});
    step("frame cleanup succeeds "+i,t=>{t.frames[i]=null;t.pins[f.g]--;});
   }
  }
  for(let g=0;g<2;g++){
   if(["retired","failed"].includes(s.images[g])&&(s.pins[g]===0||mutant==="ignore-pins"))
    step("begin image cleanup "+g,t=>{t.images[g]="cleaning";});
   if(s.images[g]==="cleaning"){
    step("image cleanup fails "+g,t=>{t.images[g]=mutant==="failed-is-reclaimed"?"reclaimed":"failed";});
    step("image cleanup succeeds "+g,t=>{t.images[g]="reclaimed";});
   }
  }
  for(const [label,t] of next){
   edges++;
   const bad=invariant(t)||(label.startsWith("image cleanup fails")&&t.images.includes("reclaimed")&&!s.images.includes("reclaimed")?"failure acknowledged as reclamation":null);
   if(bad)return {states:seen.size,edges,bad,trace:[...trace,label]};
   if(label.startsWith("image cleanup succeeds"))collected++;
   if(label.startsWith("begin image cleanup")&&s.images.includes("failed"))retried++;
   if(label.startsWith("dispatch stopped"))dispatchAcks++;
   if(label.startsWith("begin frame cleanup")&&s.frames[Number(label.split(" ").at(-1))]?.phase==="cleanup-failed")frameRetries++;
   const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);queue.push({s:t,trace:[...trace,label]});}
  }
 }
 return {states:seen.size,edges,collected,retried,dispatchAcks,frameRetries,bad:null};
}
function main(){
 const baseline=verify();
 if(baseline.bad||!baseline.collected||!baseline.retried||!baseline.dispatchAcks||!baseline.frameRetries)throw Error(JSON.stringify(baseline));
 const controls={};
 for(const name of ["cancel-drops-pin","resume-latest","ignore-pins","failed-is-reclaimed","cleanup-before-stop"]){controls[name]=verify(name);if(!controls[name].bad)throw Error("undetected mutant "+name);}
 return {baseline,controls};
}
console.log(JSON.stringify(main(),null,2));
