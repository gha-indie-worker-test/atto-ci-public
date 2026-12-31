// Bounded frame arena lifecycle and access authority model.
function verify(){
 const init={stopped:false,closed:false,finalized:false,turn:false,carrier:false,scheduled:false,cleanup:false,loan:false,receipt:false,arena:false,retired:false};
 const key=JSON.stringify,check=(b,m)=>{if(!b)throw Error(m)};
 const actions=["schedule","enter","leave","unschedule","stop","close","cleanup-on","cleanup-off","loan-on","loan-off","receipt-on","receipt-off","finalize"].map(op=>({op}));
 for(const op of ["access"])for(const trusted of [false,true])for(const exact of [false,true])for(const ownCarrier of [false,true])actions.push({op,trusted,exact,ownCarrier});
 function step(s,a,m=""){
  const n={...s};
  switch(a.op){
   case "schedule":if(s.finalized||s.scheduled||s.stopped)return null;n.scheduled=true;n.carrier=true;break;
   case "enter":if(!s.carrier||!s.scheduled||s.turn||s.finalized||(s.stopped&&!s.cleanup))return null;n.turn=true;break;
   case "leave":if(!s.turn)return null;n.turn=false;break;
   case "unschedule":if(!s.scheduled||s.turn)return null;n.scheduled=false;n.carrier=false;break;
   case "stop":if(s.stopped)return null;n.stopped=true;break;
   case "close":if(s.closed)return null;n.closed=true;n.stopped=true;break;
   case "cleanup-on":if(s.finalized||s.stopped||s.cleanup)return null;n.cleanup=true;break;
   case "cleanup-off":if(!s.cleanup)return null;n.cleanup=false;break;
   case "loan-on":if(!s.turn||s.stopped||s.loan)return null;n.loan=true;break;
   case "loan-off":if(!s.loan)return null;n.loan=false;break;
   case "receipt-on":if(!s.turn||s.stopped||s.receipt)return null;n.receipt=true;break;
   case "receipt-off":if(!s.receipt)return null;n.receipt=false;break;
   case "access":
    if(s.finalized||(!a.trusted&&m!=="untrusted")||(!a.exact&&m!=="foreign")||(!a.ownCarrier&&m!=="wrong-carrier")||(!s.turn&&m!=="no-turn")||!s.carrier||!s.scheduled)return null;
    if(!s.arena){if((s.stopped||s.closed)&&m!=="mint-after-stop")return null;n.arena=true;}break;
   case "finalize":
    if(s.finalized||!s.stopped||(s.turn&&m!=="early-retire")||(s.carrier&&m!=="early-retire")||(s.scheduled&&m!=="early-retire")||s.cleanup||s.loan||s.receipt)return null;
    n.finalized=true;if(s.arena)n.retired=true;n.arena=false;break;
   default:return null;
  }
  return n;
 }
 const q=[init],seen=new Set([key(init)]),mutants=Object.fromEntries(["untrusted","foreign","wrong-carrier","no-turn","mint-after-stop","early-retire"].map(m=>[m,0]));let checks=0,accepted=0,retireChecks=0,accessChecks=0,cleanupAccess=0;
 for(let i=0;i<q.length;i++){const s=q[i];for(const a of actions){checks++;const n=step(s,a);
  if(a.op==="access"){accessChecks++;if(!a.trusted||!a.exact||!a.ownCarrier||!s.turn)check(!n,"foreign admission");if(n&&s.stopped) {check(s.arena,"mint after stop");cleanupAccess++;}}
  if(n){accepted++;check(!n.finalized||!n.turn&&!n.carrier&&!n.scheduled&&!n.cleanup&&!n.loan&&!n.receipt&&!n.arena,"early finalization");if(n.retired){retireChecks++;check(n.finalized,"retired without finalization");}check(!s.retired||n.retired,"retirement monotonicity");check(!s.finalized||n.finalized,"finalization monotonicity");const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
  for(const m of Object.keys(mutants))if(key(step(s,a,m))!==key(n))mutants[m]++;
 }}
 check(Object.values(mutants).every(x=>x>0),"negative controls");
 return {states:seen.size,checks,accepted,accessChecks,retireChecks,cleanupAccess,mutants,scope:"one cell abstract physical lease, one loan and receipt; trusted/exact/carrier inputs; no Java implementation refinement"};
}
console.log(JSON.stringify(verify()));
