// Finite host reference: one async lock grant slot, three generations, one cancellation authority.
// Failed retirement is quarantine, NOT clean completion; no scheduler or compiler refinement claim.
"use strict";
function explore(mut="correct"){
 const start={gen:0,phase:"idle",owner:0,receipt:0,cancel:false,failed:false,retired:false,poison:false};
 const actions=["request","claim","publish","cancel","detach","release","release_fail","settle","retire","reuse",...Array.from({length:3},(_,i)=>"stale"+(i+1))];
 const key=JSON.stringify,q=[{s:start,trace:[]}],seen=new Set([key(start)]);let edges=0,accepted=0;const witnesses=new Set();
 function step(s,a){
  let n={...s},ok=true;
  switch(a){
   case "request":if(s.phase!=="idle"||s.cancel||s.retired||s.failed||s.owner||s.poison||s.gen===3)ok=false;else{n.gen++;n.phase="queued";n.receipt=n.gen}break;
   case "claim":if(s.phase!=="queued"||s.cancel)ok=false;else{n.phase="claimed";n.owner=s.gen}break;
   case "publish":if(s.phase!=="claimed"||(s.cancel&&mut!=="publish_cancelled"))ok=false;else n.phase="published";break;
   case "cancel":if(s.cancel||s.retired)ok=false;else n.cancel=true;break;
   case "detach":if(s.phase!=="queued"||!s.cancel)ok=false;else n.phase="returned";break;
   case "release":case "release_fail":
    if(!["claimed","published"].includes(s.phase)||!s.owner||(!s.cancel&&s.phase==="claimed"))ok=false;
    else{n.phase="returned";if(a==="release_fail"){n.failed=true;n.poison=true}else{n.owner=0;if(s.cancel&&s.phase==="published")n.poison=true;}if(mut==="poison_unpublished"&&s.phase==="claimed")n.poison=true;}break;
   case "settle":if(s.phase!=="returned"||!s.receipt)ok=false;else{n.receipt=0;n.phase="idle"}break;
   case "retire":if(!s.cancel||s.retired||((s.phase!=="idle"||s.receipt||s.owner)&&!s.failed&&mut!=="early_retire")||(s.receipt&&mut!=="early_retire"))ok=false;else n.retired=true;break;
   case "reuse":if(!s.retired||s.failed||s.owner||s.receipt||s.gen===3)ok=false;else{n.retired=false;n.cancel=false;}break;
   default:{let ticket=Number(a.slice(5));if(s.owner&&ticket!==s.gen&&mut==="stale_unlock"){n.owner=0;n.phase="returned"}else ok=false;}
  }
  return {n,ok}
 }
 function violation(s,a,n,ok){
  if(!ok&&key(s)!==key(n))return"denial changed state";
  if(n.owner&&n.owner!==n.gen)return"wrong owner generation";
  if(n.retired&&(n.receipt||n.phase!=="idle"||(!n.failed&&n.owner)))return"false quiescence";
  if(n.failed&&!n.poison)return"failure not quarantined";
  if(a==="publish"&&s.cancel&&ok)return"grant after cancellation";
  if(a.startsWith("stale")&&ok)return"stale completion accepted";
  if(a==="release"&&s.phase==="claimed"&&!s.poison&&n.poison)return"unpublished grant poisoned";
  if(s.retired&&a!=="reuse"&&key(s)!==key(n))return"terminal mutated";
  if(n.gen<s.gen)return"generation rolled back";
  if(s.poison&&!n.poison)return"poison silently cleared";
  if(a==="request"&&s.poison&&ok)return"poisoned lock readmission";
  return null
 }
 for(let i=0;i<q.length;i++){let {s,trace}=q[i];for(let a of actions){let {n,ok}=step(s,a);edges++;if(ok)accepted++;let bad=violation(s,a,n,ok);if(bad)return{mut,states:seen.size,edges,bad,trace:[...trace,a]};if(ok){if(a==="release"&&s.phase==="claimed")witnesses.add("unpublished-return");if(a==="release"&&s.phase==="published"&&s.cancel)witnesses.add("abandoned-poison");if(a==="release_fail")witnesses.add("failed-release-quarantine");if(a==="reuse")witnesses.add("generation-reuse");if(a==="detach")witnesses.add("queued-detach");}let k=key(n);if(!seen.has(k)){seen.add(k);q.push({s:n,trace:[...trace,a]})}}}
 return{mut,states:seen.size,edges,accepted,witnesses:[...witnesses].sort(),bad:null}
}
const modes=["correct","publish_cancelled","early_retire","stale_unlock","poison_unpublished"];
const results=modes.map(explore);
console.log(JSON.stringify(results,null,2));
if(results[0].bad||results[0].witnesses.length!==5||results.slice(1).some(x=>!x.bad))process.exitCode=1;
