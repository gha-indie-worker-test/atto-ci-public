// Exhaustive finite interleaving reference model, not compiler or allocator execution.
function verify(mutant="none"){
 // Two independent borrowed handles/transactions; fixed quota of three
 // units, each reservation costs one or two. Generations 0..1, then retire.
 const initial={g:0,mode:0,h:[-1,-1],p:[0,0],f:[0,0],cost:[0,0],q:0};
 // mode 0 open, 1 retiring, 2 closed, 3 exhausted.
 // phase 0 idle, 1 init, 2 suspended, 3 live, 4 rollback.
 const actions=["retire","finish","reopen",...Array.from({length:2},(_,i)=>["bind","drop","reserve","reserveSmall","foreign","init","suspend","resume","publish","cancel","destroy","cleanup","release"].map(a=>a+i)).flat()];
 const key=s=>JSON.stringify(s);
 function step(s,a){
  const t={...s,h:[...s.h],p:[...s.p],f:[...s.f],cost:[...s.cost]};
  if(a==="retire"){
   if(s.mode!==0)return null;t.mode=1;
   for(let i=0;i<2;i++)if(s.p[i]!==0&&s.p[i]!==4&&mutant!=="retire_keeps_live")t.p[i]=4;
   return t;
  }
  if(a==="finish"){
   if(s.mode!==1||((s.q!==0||s.h.some(x=>x>=0))&&mutant!=="early_close"))return null;
   t.mode=2;return t;
  }
  if(a==="reopen"){
   if(s.mode!==2)return null;
   if(s.g===1){if(mutant==="generation_wrap"){t.g=0;t.mode=0;}else t.mode=3;}
   else {t.g++;t.mode=0;}return t;
  }
  const i=Number(a.at(-1)),op=a.slice(0,-1),p=s.p[i],f=s.f[i];
  const valid=s.h[i]===s.g&&s.mode===0;
  switch(op){
   case "bind":if(s.mode!==0||s.h[i]>=0)return null;t.h[i]=s.g;break;
   case "drop":if(s.h[i]<0||p!==0)return null;t.h[i]=-1;break;
   case "reserve":case "reserveSmall":case "foreign":{
    const cost=op==="reserveSmall"?1:2;
    if(!valid||p!==0||(s.q+cost>3&&mutant!=="quota_overrun")||(op==="foreign"&&mutant!=="foreign_owner"))return null;
    t.cost[i]=cost;t.q+=cost;t.p[i]=1;break;}
   case "init":if(!valid||p!==1||f===2)return null;t.f[i]++;break;
   case "suspend":if(!valid||p!==1)return null;t.p[i]=2;break;
   case "resume":if(!(p===2&&valid)&&!(mutant==="stale_resume"&&p===4&&s.mode===1))return null;t.p[i]=1;break;
   case "publish":if(!(p===1&&valid)&&!(mutant==="retired_publish"&&p===4&&s.mode===1))return null;if(f!==2&&mutant!=="partial_publish")return null;t.p[i]=3;break;
   case "cancel":if(p!==1&&p!==2)return null;t.p[i]=4;break;
   case "destroy":if(p!==3)return null;t.p[i]=4;break;
   case "cleanup":if(p!==4||f===0)return null;t.f[i]--;if(mutant==="double_drop")t.f[i]--;break;
   case "release":if(p!==4||f!==0)return null;t.p[i]=0;if(mutant!=="leak")t.q-=s.cost[i];t.cost[i]=0;break;
  }
  return t;
 }
 function violation(s,a,t){
  if(t.q<0||t.q>3||t.q!==t.cost.reduce((a,b)=>a+b,0))return "quota/ledger";
  if(t.g<s.g)return "generation wrap";
  if(t.mode>=2&&(t.q!==0||t.h.some(x=>x>=0)))return "closed with live authority";
  for(let i=0;i<2;i++){
   if((t.p[i]===0)!==(t.cost[i]===0)||t.cost[i]<0||t.cost[i]>2)return "reservation lifecycle";
   if(t.f[i]<0||t.f[i]>2||t.p[i]===0&&t.f[i]!==0)return "field lifecycle";
   if(t.p[i]===3&&(t.f[i]!==2||t.mode!==0))return "partial or retired publication";
   if([1,2,3].includes(t.p[i])&&(t.h[i]!==t.g||t.mode!==0))return "stale active transaction";
  }
  if(a.startsWith("foreign"))return "foreign authority";
  if(a.startsWith("cleanup")){const i=Number(a.at(-1));if(t.f[i]!==s.f[i]-1)return "double cleanup";}
  if(a.startsWith("bind")&&t.q!==s.q)return "binding allocation";
  return null;
 }
 const seen=new Map([[key(initial),[]]]),queue=[initial];let edges=0,denied=0;
 for(let n=0;n<queue.length;n++){
  const s=queue[n],trace=seen.get(key(s));
  for(const a of actions){const t=step(s,a);if(!t){denied++;continue;}edges++;
   const bad=violation(s,a,t);if(bad)return {mutant,bad,trace:[...trace,a],states:seen.size,edges,denied};
   const k=key(t);if(!seen.has(k)){seen.set(k,[...trace,a]);queue.push(t)}
  }
 }
 // Conditional liveness: from each retiring state, some cleanup schedule reaches closed.
 for(const s of queue.filter(x=>x.mode===1)){
  let t=s;for(let i=0;i<2;i++){while(t.f[i]>0)t=step(t,"cleanup"+i);if(t.p[i]===4)t=step(t,"release"+i);if(t.h[i]>=0)t=step(t,"drop"+i)}
  if(!step(t,"finish"))throw Error("retirement cannot drain");
 }
 return {mutant,bad:null,states:seen.size,edges,denied,retiring:queue.filter(x=>x.mode===1).length,overlap:queue.filter(x=>x.p.every(y=>y!==0)).length};
}
function run(){
 const baseline=verify();if(baseline.bad)throw Error(JSON.stringify(baseline));
 const mutations=["quota_overrun","foreign_owner","partial_publish","retire_keeps_live","early_close","generation_wrap","double_drop","leak","stale_resume","retired_publish"];
 const mutants=mutations.map(verify);
 if(mutants.some(x=>!x.bad))throw Error(JSON.stringify(mutants));
 return {baseline,mutants};
}
console.log(JSON.stringify(run(),null,2));

// Run the independent capture-order oracle under the same host-only gate.
import './contextual-capture-order-model-v1.mjs';
