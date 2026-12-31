// Finite reference transition model; not actual compiler or allocator execution.
function explore(mutant="none"){
 const initial={gen:0,open:true,retired:false,handle:-1,phase:0,mask:0,charged:0,published:false,cleanup:[],fallback:0};
 // phase 0 idle, 1 initializing, 2 live, 3 rolling back.
 const actions=["bind","drop","start","foreignStart","init","publish","fail","destroy","cleanup","release","revoke","reopen","close","oom"];
 const key=s=>JSON.stringify(s);
 function step(s,a){
  const t={...s,cleanup:[...s.cleanup]};
  const valid=s.handle>=0&&s.open&&(s.handle===s.gen||mutant==="stale_generation");
  switch(a){
   case "bind":if(!s.open||s.handle>=0)return null;t.handle=s.gen;if(mutant==="bind_allocates")t.charged=1;break;
   case "drop":if(s.handle<0||s.phase!==0)return null;t.handle=-1;break;
   case "start":case "foreignStart":
    if(!valid||s.phase!==0||(a==="foreignStart"&&mutant!=="foreign_owner"))return null;
    t.phase=1;t.charged=1;t.cleanup=[];break;
   case "oom":if(!valid||s.phase!==0)return null;if(mutant==="fallback")t.fallback=1;break;
   case "init":if(s.phase!==1||s.mask===7)return null;t.mask=(s.mask<<1)|1;break;
   case "publish":if(s.phase!==1||(s.mask!==7&&mutant!=="partial_publish"))return null;t.phase=2;t.published=true;break;
   case "fail":if(s.phase!==1)return null;t.phase=3;break;
   case "destroy":if(s.phase!==2)return null;t.phase=3;t.published=false;break;
   case "cleanup":
    if(s.phase!==3||s.mask===0)return null;
    {const field=s.mask===7?2:s.mask===3?1:0;t.cleanup.push(mutant==="wrong_drop_order"?0:field);t.mask>>=1;}
    break;
   case "release":if(s.phase!==3||s.mask!==0)return null;t.phase=0;t.charged=mutant==="leak"?1:0;t.cleanup=[];break;
   case "revoke":if(!s.open||s.phase!==0)return null;t.open=false;break;
   case "close":if(!s.open||s.phase!==0||(s.handle>=0&&mutant!=="close_borrowed"))return null;t.open=false;break;
   case "reopen":if(s.open||s.phase!==0||s.retired)return null;
    if(s.gen===2){if(mutant==="wrap_generation"){t.gen=0;t.open=true;}else t.retired=true;}
    else {t.gen++;t.open=true;}break;
  }
  return t;
 }
 function invariant(s,a,t){
  if(t.fallback!==0)return "fallback";
  if(t.charged!==Number(t.phase!==0))return "charge ledger";
  if(t.published!==(t.phase===2)||t.published&&t.mask!==7)return "partial publication";
  if(t.phase===0&&t.mask!==0)return "idle initialized fields";
  if(t.gen<s.gen)return "generation wrap";
  if(a==="bind"&&(t.charged!==s.charged||t.phase!==s.phase))return "binding allocates";
  if(a==="foreignStart"||a==="start"&&(!s.open||s.handle!==s.gen))return "unauthorized allocation";
  if(a==="close"&&s.handle>=0)return "borrowed close";
  if(a==="cleanup"){
   const old=s.mask===7?2:s.mask===3?1:0;
   if(t.cleanup.at(-1)!==old||t.cleanup.length!==s.cleanup.length+1)return "cleanup order";
  }
  if(a==="oom"&&key(s)!==key(t))return "OOM changed state";
  if(t.retired&&t.open)return "retired arena reopened";
  return null;
 }
 const visited=new Map([[key(initial),[]]]),queue=[initial];let edges=0,denied=0;
 for(let i=0;i<queue.length;i++){
  const s=queue[i],trace=visited.get(key(s));
  for(const a of actions){
   const t=step(s,a);if(!t){denied++;continue;}edges++;
   const violation=invariant(s,a,t);if(violation)return {mutant,violation,trace:[...trace,a],states:visited.size,edges,denied};
   const k=key(t);if(!visited.has(k)){visited.set(k,[...trace,a]);queue.push(t);}
  }
 }
 return {mutant,states:visited.size,edges,denied,violation:null};
}
function run(){
 const baseline=explore();if(baseline.violation)throw Error(JSON.stringify(baseline));
 const mutants=["bind_allocates","stale_generation","foreign_owner","partial_publish","wrong_drop_order","leak","fallback","close_borrowed","wrap_generation"].map(explore);
 if(mutants.some(m=>!m.violation))throw Error("undetected mutant");
 return {baseline,mutants};
}
console.log(JSON.stringify(run(),null,2));
