// Portable bounded reference for actor-session cleanup attempts.
// Two siblings, ordered stop then join attempts, abstract error/interrupt outcomes.
// Does not prove physical retirement, actual runtime scheduling, or code-image lifetime.
// Companion Java #2471 at 3600117ed0c1997c00c58c76b3f241173d412f24.
// All backend runtime/guest evidence NOT_EXECUTED; Java helper tested separately.
function verify(){
 const initial={phase:"body",primary:"none",failure:"none",interrupt:false,stops:0,joins:0};
 const actions=["body-ok","body-error","body-interrupt","ok","error","interrupt"];
 function transition(s,a,mut){
  const n={...s};
  if(s.phase==="done")return null;
  if(s.phase==="body"){
   if(!a.startsWith("body-"))return null;
   n.phase="stop";n.primary=a==="body-ok"?"none":a;n.interrupt=a==="body-interrupt";return n;
  }
  if(a.startsWith("body-"))return null;
  if(a!=="ok"){
   if(n.failure==="none")n.failure=a;
   if(a==="interrupt")n.interrupt=true;
   if(mut==="skip-siblings"){n.phase="done";return n;}
   if(mut==="mask-primary"&&n.primary!=="none")n.primary=a;
   if(mut==="lose-interrupt"&&a==="interrupt")n.interrupt=false;
  }
  if(s.phase==="stop"){n.stops++;if(n.stops===2||mut==="join-too-early")n.phase="join";}
  else {n.joins++;if(n.joins===2)n.phase="done";}
  return n;
 }
 function violation(s,a,n){
  if(s.phase!=="body"&&n.primary!==s.primary)return "primary failure changed";
  if((s.interrupt||a==="interrupt"||a==="body-interrupt")&&!n.interrupt)return "interrupt lost";
  if(n.joins>0&&n.stops!==2)return "join before all stop attempts";
  if(n.phase==="done"&&(n.stops!==2||n.joins!==2))return "skipped sibling";
  return null;
 }
 function explore(mut){const q=[{s:initial,t:[]}],seen=new Set([JSON.stringify(initial)]);let edges=0;for(let i=0;i<q.length;i++){const {s,t}=q[i];for(const a of actions){const n=transition(s,a,mut);if(!n)continue;edges++;const v=violation(s,a,n);if(v)return {states:seen.size,edges,violation:v,witness:[...t,a]};const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push({s:n,t:[...t,a]});}}}return {states:seen.size,edges,violation:null};}
 const reference=explore("none");if(reference.violation)throw Error(reference.violation);
 const mutants={};for(const m of ["skip-siblings","mask-primary","lose-interrupt","join-too-early"]){const r=explore(m);if(!r.violation)throw Error(m);mutants[m]=r;}return {reference,mutants};
}
console.log(JSON.stringify(verify(),null,2));
