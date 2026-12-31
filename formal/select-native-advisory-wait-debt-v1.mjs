// MODEL_ONLY: two single-slot channels, two generations, coalesced per-arm publication debt; atomic abstract transitions, not C++ weak-memory refinement or scheduler liveness.
function verifyNativeAdvisoryWait(){
 const initial={generation:1,phase:"idle",mask:0,arms:0,dirty:false,debt:0,oldDebt:0,commits:0};
 const events=["begin","attach0","attach1","clear","scan","park","write0","write1","publish0","publish1","publishOld0","publishOld1","close","rearm"];
 function step(s,e,m){
  let n={...s},i=Number(e.slice(-1)),bit=1<<i;
  if(e==="begin"&&s.phase==="idle"){n.phase="attach";n.dirty=true;}
  if(e.startsWith("attach")&&s.phase==="attach"&&!(s.arms&bit)){
   n.arms|=bit;if(s.mask&bit)n.dirty=true;
   if(n.arms===3)n.phase="armed";
  }
  if(e==="clear"&&(s.phase==="armed"||s.phase==="parked"&&s.dirty)){
   n.phase="scan";if(m!=="clear-after-scan")n.dirty=false;
  }
  if(e==="scan"&&(s.phase==="scan"||m==="scan-before-all-arms"&&s.phase==="attach")){
   if(s.mask===3&&m!=="omit-recheck"){n.mask=0;n.commits++;n.phase="terminal";n.arms=0;}
   else n.phase="miss";
  }
  if(e==="park"&&s.phase==="miss"){n.phase="parked";if(m==="clear-after-scan")n.dirty=false;}
  if(e.startsWith("write")&&!(s.mask&bit)){n.mask|=bit;if(s.arms&bit)n.debt|=bit;}
  if(e==="publish0"||e==="publish1"){
   if(s.debt&bit){n.debt&=~bit;if(m!=="drop-notification")n.dirty=true;}
  }
  if(e.startsWith("publishOld")&&(s.oldDebt&bit)){
   n.oldDebt&=~bit;if(m==="stale-publication")n.dirty=true;
  }
  if(e==="close"&&s.phase!=="terminal"){n.phase="terminal";if(m!=="leak-arms")n.arms=0;}
  if(e==="rearm"&&s.phase==="terminal"&&s.generation===1)n={...initial,generation:2,mask:s.mask,oldDebt:s.debt};
  return n;
 }
 function check(s,n,e){
  const ok=(v,msg)=>{if(!v)throw Error(msg);};
  ok(n.phase!=="terminal"||n.arms===0,"terminal arm leak");
  ok(!["armed","scan","miss","parked"].includes(n.phase)||n.arms===3,"scan or park before all arms attach");
  ok(n.commits<=1,"duplicate commit");
  if(n.generation===s.generation){
   if(n.commits!==s.commits)ok(e==="scan"&&s.mask===3&&n.mask===0,"partial or foreign commit");
   if(e.startsWith("publishOld"))ok(n.dirty===s.dirty,"old callback changed current readiness");
   if(e.startsWith("publish")||e.startsWith("attach")||e==="clear"||e==="park"||e==="close")ok(s.mask===n.mask,"advisory path consumed");
  }
  if(n.phase==="parked"&&n.mask===3&&n.debt===0)ok(n.dirty,"lost wake with no publication debt");
 }
 function explore(m){
  let q=[{s:initial,p:[]}],seen=new Set([JSON.stringify(initial)]),edges=0,stale=0;
  for(let k=0;k<q.length;k++){let {s,p}=q[k];for(let e of events){let n=step(s,e,m);edges++;try{check(s,n,e)}catch(err){return {failure:err.message,path:[...p,e]}}
    if(e.startsWith("publishOld")&&n.oldDebt!==s.oldDebt)stale++;
    let key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push({s:n,p:[...p,e]});}
  }}return {states:q.length,edges,stale};
 }
 const baseline=explore("none");if(baseline.failure||!baseline.stale)throw Error(JSON.stringify(baseline));
 const mutations={};for(const m of ["clear-after-scan","scan-before-all-arms","omit-recheck","drop-notification","stale-publication","leak-arms"]){const r=explore(m);if(!r.failure)throw Error("undetected "+m);mutations[m]=r;}
 return {baseline,mutations};
}
console.log(JSON.stringify(verifyNativeAdvisoryWait(),null,2));
