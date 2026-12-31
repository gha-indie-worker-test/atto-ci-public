// MODEL_ONLY. Two generations, one selection, two-channel abstract quorum. Serialized transitions; no implementation refinement or weak-memory/liveness claim.
function checkTurnStopCommit(){
 const initial={generation:1,phase:"active",cancel:false,closed:false,claim:false,channels:3,charges:0,commits:0,publication:0,retired:false};
 const events=["claim","stopClose","stopPublish","commit","publish","release","complete","rearm","staleClaim","staleCommit"];
 function step(s,e,m){
  let n={...s};
  if(e==="claim"&&s.phase==="active"&&!s.closed&&!s.claim&&s.commits===0)n.claim=true;
  if(e==="stopClose"&&s.phase==="active"&&!s.closed){n.closed=true;if(m==="stop-drops-claim")n.claim=false;}
  if(e==="stopPublish"&&s.phase==="active"&&(s.closed||m==="publish-before-close"))n.cancel=true;
  if((e==="commit"||e==="staleCommit"&&m==="stale-commit")&&s.phase==="active"&&s.claim&&(!s.closed||m==="commit-after-close")&&!s.commits){
   n.channels=m==="partial-commit"?s.channels&~1:0;n.charges++;n.commits++;
  }
  if(e==="publish"&&s.commits===1&&s.claim&&s.publication===0)n.publication=1;
  if(e==="release"&&s.claim&&(s.commits===0||s.publication===1||m==="release-before-publication"))n.claim=false;
  if(e==="complete"&&s.phase==="active"&&(!s.claim||m==="retire-with-claim")&&(s.commits===0||s.publication===1)){
   n.closed=true;n.phase="terminal";n.retired=true;
  }
  if(e==="rearm"&&s.generation<2&&s.phase==="terminal")n={...initial,generation:2};
  if(e==="staleClaim"&&m==="stale-claim"&&s.generation===2&&!s.closed&&!s.claim)n.claim=true;
  return n;
 }
 function assert(s,n,e){
  const must=(v,msg)=>{if(!v)throw Error(msg);};
  must(!n.cancel||n.closed,"STOP publication before commit fence closes");
  must(n.commits<=1&&n.charges===n.commits,"single policy charge");
  must(n.channels===(n.commits?0:3),"all-or-nothing quorum");
  must(n.phase!=="terminal"||n.closed&&n.retired&&!n.claim,"retirement before physical claim drain");
  if(s.generation===n.generation){
   if(n.commits!==s.commits)must(e==="commit"&&!s.closed&&s.claim,"commit after STOP or stale authority");
   if(s.claim&&!n.claim)must(e==="release"&&(s.commits===0||s.publication===1),"physical credit lost before callback returned");
   if(!s.claim&&n.claim)must(e==="claim"&&!s.closed,"foreign or stale claim");
  }
 }
 function explore(m="none"){
  const key=JSON.stringify,q=[{s:initial,path:[]}],seen=new Set([key(initial)]);let edges=0,stoppedClaim=0,stoppedAfterCommit=0,rearms=0;
  for(let i=0;i<q.length;i++){
   const {s,path}=q[i];
   for(const e of events){let n=step(s,e,m);edges++;try{assert(s,n,e)}catch(err){return {failure:err.message,path:[...path,e]};}
    if(e==="stopClose"&&s.claim&&!s.closed)stoppedClaim++;
    if(e==="stopClose"&&s.commits&&!s.closed)stoppedAfterCommit++;
    if(n.generation!==s.generation)rearms++;
    let k=key(n);if(!seen.has(k)){seen.add(k);q.push({s:n,path:[...path,e]});}
   }
  }
  return {states:seen.size,edges,stoppedClaim,stoppedAfterCommit,rearms};
 }
 const baseline=explore();if(baseline.failure||!baseline.stoppedClaim||!baseline.stoppedAfterCommit||!baseline.rearms)throw Error(JSON.stringify(baseline));
 const mutations={};for(const m of ["stop-drops-claim","publish-before-close","commit-after-close","partial-commit","release-before-publication","retire-with-claim","stale-claim","stale-commit"]){const r=explore(m);if(!r.failure)throw Error("undetected "+m);mutations[m]=r;}
 return {baseline,mutations};
}
console.log(JSON.stringify(checkTurnStopCommit(),null,2));
