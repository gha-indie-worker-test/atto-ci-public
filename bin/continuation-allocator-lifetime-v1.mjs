// Bounded atomic reference for strong/weak handle storage lifetime, not C++ refinement.
function verifyAllocatorLifetime(){
 const initial={owner:true,closed:false,pending:false,execution:false,weak:0,storage:true};
 const events=["register","copy_ticket","drop_ticket","claim","cancel","finish","close","destroy_owner","release_storage"];
 const key=JSON.stringify,assert=(b,m)=>{if(!b)throw Error(m);};
 const strong=s=>s.owner||s.execution;
 const releasable=s=>!strong(s)&&s.weak===0;
 function step(s,e){const n={...s};
  if(!s.storage)return n;
  switch(e){
   case "register":if(s.owner&&!s.closed&&!s.pending&&!s.execution&&s.weak<2){n.pending=true;n.weak++;}break;
   case "copy_ticket":if(s.weak>0&&s.weak<2)n.weak++;break;
   case "drop_ticket":if(s.weak>0)n.weak--;break;
   case "claim":if(s.owner&&!s.closed&&s.pending&&s.weak>0){n.pending=false;n.execution=true;}break;
   case "cancel":if(s.pending&&s.weak>0)n.pending=false;break;
   case "finish":if(s.execution)n.execution=false;break;
   case "close":if(s.owner){n.closed=true;n.pending=false;}break;
   case "destroy_owner":if(s.owner){n.owner=false;n.closed=true;n.pending=false;}break;
   case "release_storage":if(releasable(s))n.storage=false;break;
  }
  return n;
 }
 function check(s,e,n){
  assert(n.weak>=0&&n.weak<=2,"weak count");
  assert(!n.pending||n.owner&&!n.closed,"pending after closure");
  assert(!n.execution||n.storage,"execution needs storage");
  assert(n.weak===0||n.storage,"weak ticket needs control block");
  assert(n.storage||!n.owner&&!n.execution&&n.weak===0,"premature storage release");
  if(s.closed)assert(n.closed,"reopened");
  if(!s.owner)assert(!n.owner,"owner resurrection");
  if(!s.storage)assert(key(s)===key(n),"terminal storage");
  if(s.storage&&!n.storage)assert(e==="release_storage"&&releasable(s),"release guard");
  if(s.execution&&!n.execution)assert(e==="finish","implicit execution release");
  if(n.weak<s.weak)assert(e==="drop_ticket"&&n.weak===s.weak-1,"implicit weak release");
  if(e==="destroy_owner"&&s.owner)assert(n.closed&&!n.owner&&!n.pending&&n.execution===s.execution&&n.weak===s.weak,"destruction effects");
 }
 const q=[initial],seen=new Set([key(initial)]);let transitions=0,deniedRelease=0,progress=0;
 for(let i=0;i<q.length;i++){
  const s=q[i];for(const e of events){const n=step(s,e);check(s,e,n);transitions++;if(e==="release_storage"&&s.storage&&!releasable(s))deniedRelease++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
  if(!s.owner&&s.storage){const rank=Number(s.execution)+s.weak+1;assert(events.some(e=>{const n=step(s,e);return !n.storage||Number(n.execution)+n.weak+1<rank;}),"no conditional drain path");progress++;}
 }
 const trace=(...es)=>es.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},initial);
 const live=trace("register","copy_ticket","claim","destroy_owner");
 assert(trace("register","claim","destroy_owner","release_storage").storage,"execution pin");
 assert(trace("register","claim","destroy_owner","finish","release_storage").storage,"weak pin");
 assert(trace("register","copy_ticket","claim","destroy_owner","finish","drop_ticket","release_storage").storage,"last weak pin");
 assert(!trace("register","copy_ticket","claim","destroy_owner","finish","drop_ticket","drop_ticket","release_storage").storage,"valid release");
 assert(trace("register","destroy_owner").closed&&!trace("register","destroy_owner").pending,"logical close");
 const mutations=[[live,"release_storage",{...live,storage:false}],[live,"destroy_owner",{...live,execution:false}],[live,"finish",{...live,execution:false,weak:0}],[live,"drop_ticket",{...live,weak:0}]];
 for(const [s,e,n] of mutations){let rejected=false;try{check(s,e,n);}catch{rejected=true;}assert(rejected,"mutation survived");}
 return {subject:"bounded_allocator_lifetime_reference",states:seen.size,transitions,denied_storage_release_transitions:deniedRelease,conditional_drain_checks:progress,trace_controls:5,mutation_controls:4,backend_refinement:"NOT_PROVEN"};
}
console.log(JSON.stringify(verifyAllocatorLifetime()));
