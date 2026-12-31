// Bounded proof obligation: an allocation generation is not an invocation epoch.
function checkInvocationEpoch() {
 const actions=["enter","stop","reclaim",...Array.from({length:3},(_,i)=>"leave"+(i+1))];
 const initial={epoch:0,active:0,stopped:false,live:true};
 function step(s,a,mutant){
  const n={...s};
  if(a==="enter"){
   if(!s.live||s.stopped||s.active||s.epoch===3)return null;
   n.epoch++;n.active=n.epoch;
  }else if(a==="stop"){
   if(s.stopped)return null;n.stopped=true;
  }else if(a==="reclaim"){
   if(!s.stopped||s.active||!s.live)return null;n.live=false;
  }else{
   const id=Number(a.slice(5));
   if(!s.active||(!mutant&&id!==s.active))return null;
   n.active=0;
  }
  return n;
 }
 function explore(mutant){
  const queue=[{state:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);
  let attempts=0,admitted=0;
  for(let i=0;i<queue.length;i++){
   const {state:s,trace}=queue[i];
   for(const a of actions){
    attempts++;const n=step(s,a,mutant);if(!n)continue;
    if(a.startsWith("leave")&&Number(a.slice(5))!==s.active)
     return {why:"wrong invocation release",trace:[...trace,a],attempts,admitted};
    admitted++;
    if(n.active&&!n.live)throw Error("active invocation without environment");
    const k=JSON.stringify(n);
    if(!seen.has(k)){seen.add(k);queue.push({state:n,trace:[...trace,a]})}
   }
  }
  return {states:seen.size,attempts,admitted};
 }
 const correct=explore(false), mutant=explore(true);
 if(correct.why||!mutant.why)throw Error("missing release fence");
 // Real delayed replay: invocation 1 completed; invocation 2 owns the same allocation.
 const replay=["enter","leave1","enter"];
 let s=initial;
 for(const a of replay){s=step(s,a,false);if(!s)throw Error("bad replay setup")}
 if(s.active!==2||step(s,"leave1",false)!==null)throw Error("old invocation accepted");
 const unsafe=step(s,"leave1",true);
 if(!unsafe||unsafe.active!==0)throw Error("missing stale-release witness");
 const stopped=step(s,"stop",false);
 if(step(stopped,"reclaim",false)!==null)throw Error("reclaim with active invocation");
 const unsafeStopped=step(unsafe,"stop",true);
 if(step(unsafeStopped,"reclaim",true)?.live!==false)throw Error("missing premature reclaim witness");
 return {correct,mutant,issuedReplay:[...replay,"leave1","stop","reclaim"]};
}
console.log(JSON.stringify(checkInvocationEpoch()));
