// MODEL_ONLY: one logical turn, two carriers, two generations. Serialized abstract transitions; no concrete scheduler refinement or liveness guarantee.
function verifyLogicalCarrierV1(){
 const initial={generation:1,ticket:1,phase:"pending",owner:0,ready:false,stop:false,commits:0,retired:0,activeMask:0,staleTicket:0};
 const events=["signal","claim1","claim2","claimStale1","claimStale2","commit1","commit2","yield1","yield2","release1","release2","stop","rearm"];
 const bit=i=>1<<(i-1);
 function step(s,a,m){
  let n={...s},i=Number(a.slice(-1)),own=s.owner===i&&i>0;
  if(a==="signal"&&s.phase==="pending"&&!s.stop)n.ready=true;
  if(a.startsWith("claim")){
   const stale=a.includes("Stale");
   if((!stale||m==="stale-admit"&&s.staleTicket!==0)&&s.ready&&(!s.stop||m==="claim-after-stop")&&
    (s.phase==="pending"||m==="overlap"&&s.phase==="running"&&!own)){
     n.owner=i;n.activeMask|=bit(i);n.phase="running";
   }
  }
  if(a.startsWith("commit")&&s.phase==="running"&&(own||m==="foreign-commit")&&(!s.stop||m==="commit-after-stop")){
   n.commits++;n.phase="publishing";
  }
  if(a.startsWith("yield")&&s.phase==="running"&&own&&!s.stop){
   n.phase="pending";n.owner=0;n.activeMask=0;n.ready=false;
  }
  if(a.startsWith("release")&&own&&(s.phase==="publishing"||s.phase==="running"&&s.stop)){
   n.phase="terminal";n.owner=0;n.activeMask=0;n.retired=1;
  }
  if(a==="stop"&&!s.stop){
   n.stop=true;
   if(s.phase==="pending"){n.phase="terminal";n.retired=1;}
   else if(m==="stop-revokes-carrier"&&(s.phase==="running"||s.phase==="publishing")){n.phase="terminal";n.owner=0;n.activeMask=0;n.retired=1;}
  }
  if(a==="rearm"&&s.generation<2&&(s.phase==="terminal"||m==="early-rearm"&&s.phase==="publishing")){
   n={...initial,generation:s.generation+1,ticket:s.ticket+1,staleTicket:s.ticket};
  }
  return n;
 }
 function check(s,n,a){
  const must=(ok,why)=>{if(!ok)throw Error(why);};
  must(n.activeMask===0||n.activeMask===1||n.activeMask===2,"two physical carriers");
  must(n.activeMask===(n.owner?bit(n.owner):0),"owner and carrier mismatch");
  must(n.commits<=1,"duplicate commit");
  must((n.phase==="running"||n.phase==="publishing")===(n.owner!==0),"carrier lifetime mismatch");
  must(n.phase!=="terminal"||n.retired===1,"terminal before retirement");
  if(n.generation!==s.generation)must(s.phase==="terminal"&&s.owner===0&&s.retired===1,"rearm before physical retirement");
  else{
   if(n.commits!==s.commits)must(a==="commit"+s.owner&&s.phase==="running"&&!s.stop,"commit outside logical authority");
   if(s.owner!==0&&n.owner===0)must(a==="release"+s.owner||a==="yield"+s.owner,"physical authority revoked by foreign event");
   if(s.owner===0&&n.owner!==0)must(s.phase==="pending"&&s.ready&&!s.stop&&!a.includes("Stale"),"invalid logical ticket admission");
  }
 }
 function explore(m="none"){
  const key=JSON.stringify,q=[{s:initial,path:[]}],seen=new Set([key(initial)]);
  let edges=0,rearms=0,migrations=0,stopPublishing=0;
  for(let k=0;k<q.length;k++){
   const {s,path}=q[k];
   for(const a of events){
    const n=step(s,a,m);edges++;
    try{check(s,n,a);}catch(e){return {failure:e.message,path:[...path,a]};}
    if(n.generation!==s.generation)rearms++;
    if(a==="stop"&&s.phase==="publishing"&&!s.stop)stopPublishing++;
    if(a==="claim2"&&s.generation===1&&path.includes("yield1")&&n.owner===2)migrations++;
    const h=key(n);if(!seen.has(h)){seen.add(h);q.push({s:n,path:[...path,a]});}
   }
  }
  // Independent explicit migration trace; BFS canonicalization can collapse
  // different histories into the same pending state.
  let s=initial;for(const a of ["signal","claim1","yield1","signal","claim2","commit2","stop","release2","rearm"]){let n=step(s,a,m);check(s,n,a);s=n;}
  mustMigration(s);
  function mustMigration(x){if(x.generation!==2||x.owner!==0||x.commits!==0)throw Error("migration trace failed");}
  return {states:seen.size,edges,rearms,stopPublishing};
 }
 const baseline=explore();
 if(baseline.failure||!baseline.rearms||!baseline.stopPublishing)throw Error(JSON.stringify(baseline));
 const mutations={};
 for(const m of ["stale-admit","overlap","foreign-commit","commit-after-stop","stop-revokes-carrier","early-rearm"]){
  const r=explore(m);if(!r.failure)throw Error("undetected mutation "+m);mutations[m]=r;
 }
 return {baseline,mutations};
}
console.log(JSON.stringify(verifyLogicalCarrierV1(),null,2));
