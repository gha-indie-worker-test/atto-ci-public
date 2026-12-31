// MODEL_ONLY: conservative observer-detach policy candidate, not a normative
// post-commit cancellation policy or a proof of the concrete scheduler.
// One serialized arbiter, two offers, independent carrier/provider debts.
// Assume owner fault routing, and defer settlement until both physical receipts.
// A losing observer never rolls back the committed channel operation.
function verify(){
 const actions=["commit0","commit1","cancel","ok","fault","carrier","provider","settle","reclaim","stale"];
 const initial=()=>({phase:"pending",winner:-1,commits:0,observer:"active",carrier:1,provider:1,produced:0,owned:0,drops:0,deliveries:0,faults:0,routed:0,settled:0,reclaimed:0});
 function step(s,e,m){
  const n={...s};if(s.reclaimed)return n;
  if(e.startsWith("commit")&&(s.phase==="pending"||(m==="double-commit"&&s.phase==="committed"))){n.phase="committed";n.winner=Number(e.slice(-1));n.commits++;}
  else if(e==="cancel"&&s.observer==="active"&&!s.settled){
   n.observer="detached";
   if(s.phase==="pending")n.phase="aborted";
   else if(m==="rollback"&&s.commits)n.phase="aborted";
  }else if((e==="ok"||e==="fault")&&s.phase==="committed"){
   n.phase=e;
   if(e==="ok"){n.produced=1;n.owned=1;}
  }else if(e==="stale"&&m==="stale-complete"&&s.phase==="pending"){n.phase="ok";n.produced=1;n.owned=1;}
  else if(e==="carrier"&&s.phase!=="pending")n.carrier=0;
  else if(e==="provider"&&s.phase!=="pending")n.provider=0;
  else if(e==="settle"&&!s.settled&&["ok","fault","aborted"].includes(s.phase)&&((!s.carrier&&!s.provider)||m==="early-settle")){
   n.settled=1;
   if(s.phase==="ok"){
    if(s.observer==="active"){n.deliveries++;n.observer="delivered";}
    else if(m!=="leak")n.drops++;
    n.owned=0;
   }else if(s.phase==="fault"){
    if(s.observer==="active"){n.faults++;n.observer="delivered";}
    else if(m!=="swallow-fault")n.routed++;
   }
  }else if(e==="settle"&&m==="duplicate-settle"&&s.settled&&s.phase==="ok"){n.deliveries++;}
  else if(e==="reclaim"&&((s.settled&&!s.carrier&&!s.provider&&!s.owned)||m==="early-reclaim"))n.reclaimed=1;
  return n;
 }
 function invariant(s){
  if(s.commits>1||((s.winner>=0)!==(s.commits===1)))return "winner uniqueness";
  if(s.phase==="aborted"&&s.commits!==0)return "no rollback";
  if(["committed","ok","fault"].includes(s.phase)&&s.commits!==1)return "commit before outcome";
  if(s.produced!==s.owned+s.drops+s.deliveries)return "owned result conservation";
  if(s.drops+s.deliveries>1||s.faults+s.routed>1)return "one disposition";
  if(s.settled&&(s.carrier||s.provider))return "settlement before physical retirement";
  if(s.settled&&s.phase==="fault"&&s.faults+s.routed!==1)return "fault disposition";
  if(s.reclaimed&&(!s.settled||s.carrier||s.provider||s.owned))return "reclaim with debt";
  if(s.observer==="detached"&&(s.deliveries||s.faults))return "detached observer resumed";
  return null;
 }
 function explore(m=""){
  const queue=[[initial(),[]]],seen=new Set();let transitions=0,detachedAfterCommit=0,detachedDrop=0,detachedFault=0;
  for(let i=0;i<queue.length;i++){
   const [s,trace]=queue[i],key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
   const failure=invariant(s);if(failure)return {failure,trace,states:seen.size,transitions};
   if(s.commits&&s.observer==="detached")detachedAfterCommit++;
   if(s.drops)detachedDrop++;if(s.routed)detachedFault++;
   for(const e of actions){transitions++;queue.push([step(s,e,m),[...trace,e]]);}
  }
  return {states:seen.size,transitions,detachedAfterCommit,detachedDrop,detachedFault};
 }
 const baseline=explore();if(baseline.failure||!baseline.detachedAfterCommit||!baseline.detachedDrop||!baseline.detachedFault)throw Error(JSON.stringify(baseline));
 const mutations={};for(const m of ["double-commit","rollback","stale-complete","early-settle","leak","swallow-fault","duplicate-settle","early-reclaim"]){const r=explore(m);if(!r.failure)throw Error("undetected "+m);mutations[m]=r;}
 return {baseline,mutations};
}
console.log(JSON.stringify(verify()));
