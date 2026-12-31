// MODEL_ONLY: two publishers, two physical image slots, up to three successful replacements.
// Up to two cleanup attempts per incarnation; stale acknowledgments and publication plans retained.
// Atomic sequentially consistent transitions. No implementation refinement or liveness claim.
function explore(mutant="none"){
 const maxEpoch=3,maxAttempt=2;
 const start={epoch:0,route:0,plans:[-1,-1],slots:[{g:0,p:"current",pin:0,a:0},{g:-1,p:"free",pin:0,a:0}],old:[null,null]};
 const key=s=>JSON.stringify(s), seen=new Set([key(start)]), q=[{s:start,parent:-1,label:""}];
 let edges=0,stalePub=0,staleAck=0,competing=0,reused=0;
 function trace(k,label){const out=[label];while(k>0){out.push(q[k].label);k=q[k].parent;}return out.reverse();}
 function invariant(s){
  if(s.slots.filter(x=>x.p==="current").length!==1||s.slots[s.route].p!=="current"||s.slots[s.route].g!==s.epoch)return "route/epoch inconsistent";
  for(const x of s.slots){if(["free","cleaning","failed"].includes(x.p)&&x.pin!==0)return "physical image cleanup while pinned";}
  return null;
 }
 for(let k=0;k<q.length;k++){
  const s=q[k].s,next=[];
  function step(label,change,invalid=null){const t=JSON.parse(key(s));change(t);next.push({label,t,invalid});}
  for(let p=0;p<2;p++){
   if(s.plans[p]<0)step("prepare "+p,t=>{t.plans[p]=t.epoch;});
   else{
    step("withdraw "+p,t=>{t.plans[p]=-1;});
    const free=s.slots.findIndex(x=>x.p==="free");
    if(free>=0&&s.epoch<maxEpoch){
     const stale=s.plans[p]!==s.epoch;
     if(stale)stalePub++;
     if(!stale||mutant==="stale-publication"){
      if(s.plans[1-p]===s.epoch)competing++;
      if(s.slots[free].g>=0)reused++;
      step("publish "+p,t=>{t.slots[t.route].p="retired";t.epoch++;t.route=free;t.slots[free]={g:t.epoch,p:"current",pin:0,a:0};t.plans[p]=-1;},stale?"stale publication accepted":null);
     }
    }
   }
  }
  for(let i=0;i<2;i++){
   const x=s.slots[i],o=s.old[i];
   if(x.p==="current"&&!x.pin)step("admit "+i,t=>{t.slots[i].pin=1;});
   if(x.pin)step("release "+i,t=>{t.slots[i].pin=0;});
   if((x.p==="retired"||x.p==="failed")&&x.a<maxAttempt&&(!x.pin||mutant==="ignore-pin"))
    step("begin cleanup "+i,t=>{t.slots[i].p="cleaning";t.slots[i].a++;});
   if(x.p==="cleaning"){
    step("cleanup failed "+i,t=>{t.old[i]=[x.g,x.a];t.slots[i].p="failed";});
    step("cleanup succeeded "+i,t=>{t.old[i]=[x.g,x.a];t.slots[i].p="free";});
    if(o&&(o[0]!==x.g||o[1]!==x.a)){
     staleAck++;
     if(mutant==="stale-cleanup-ack"||(mutant==="ignore-attempt"&&o[0]===x.g))
      step("accept stale cleanup "+i,t=>{t.slots[i].p="free";},"stale cleanup acknowledgment accepted");
    }
   }
  }
  for(const {label,t,invalid} of next){
   edges++;
   const bad=invalid||invariant(t);
   if(bad)return {states:seen.size,edges,bad,trace:trace(k,label)};
   const z=key(t);if(!seen.has(z)){seen.add(z);q.push({s:t,parent:k,label});}
  }
 }
 return {states:seen.size,edges,stalePub,staleAck,competing,reused,bad:null};
}
function run(){
 const baseline=explore();
 if(baseline.bad||!baseline.stalePub||!baseline.staleAck||!baseline.competing||!baseline.reused)throw Error(JSON.stringify(baseline));
 const controls={};
 for(const m of ["stale-publication","stale-cleanup-ack","ignore-attempt","ignore-pin"]){controls[m]=explore(m);if(!controls[m].bad)throw Error("undetected "+m);}
 return {baseline,controls};
}
console.log(JSON.stringify(run(),null,2));
