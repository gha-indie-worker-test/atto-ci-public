// Bounded abstract oracle only, not production scheduler verification.
// Run: node conformance/runtime-suspension-reasons-v1-model.mjs
function check(){
 const events=["ready","cancel","fail","stale","wrong_domain","resume","retire","reclaim"];
 const initial={winner:null,dispatched:false,retired:false,reclaimed:false};
 function step(s,e){
  if(s.reclaimed)return s;
  if(["ready","cancel","fail"].includes(e)&&s.winner===null)return {...s,winner:e};
  if(e==="resume"&&s.winner!==null&&!s.dispatched)return {...s,dispatched:true};
  if(e==="retire"&&s.winner!==null)return {...s,retired:true};
  if(e==="reclaim"&&s.retired&&s.dispatched)return {...s,reclaimed:true};
  return s;
 }
 const seen=new Set(), queue=[initial];let edges=0;
 while(queue.length){
  const s=queue.pop(), key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
  for(const e of events){
   const n=step(s,e);edges++;
   if(s.winner!==null&&n.winner!==s.winner)throw Error("terminal outcome changed");
   if(n.dispatched&&n.winner===null)throw Error("premature dispatch");
   if(n.reclaimed&&(!n.retired||!n.dispatched))throw Error("premature reclamation");
   if(["stale","wrong_domain"].includes(e)&&JSON.stringify(s)!==JSON.stringify(n))throw Error("foreign wake mutated state");
   if(e==="resume"&&s.dispatched&&n!==s)throw Error("duplicate dispatch");
   if(e==="reclaim"&&(!s.retired||!s.dispatched)&&n!==s)throw Error("reclaim before cleanup");
   queue.push(n);
  }
 }
 if(seen.size!==16||edges!==128)throw Error("unexpected state space "+seen.size+"/"+edges);
 return {states:seen.size,transitions:edges};
}
console.log(JSON.stringify(check()));

// Separate bounded lifecycle model. Release/park is an abstract atomic decision;
// each backend must prove its implementation refines this decision. Loss is
// conservatively sticky even after retirement; physical quiescence is explicit.
function lifecycle(){
 const events=["register","release","ready","cancel","fail","stop","guest_claim","cleanup_claim","guest_resume","finish","retire","quiesce","reclaim","loss","stale","wrong_domain"];
 const initial={registered:false,released:false,parked:false,winner:null,stopped:false,claim:null,resumed:false,finished:false,retired:false,quiescent:false,reclaimed:false,loss:false};
 function step(s,e){
  if(e==="loss")return s.loss?s:{...s,loss:true};
  if(s.reclaimed)return s;
  if(e==="register"&&!s.registered)return {...s,registered:true};
  if(!s.registered)return s;
  if(e==="release"&&!s.released)return {...s,released:true,parked:s.winner===null};
  if(["ready","cancel","fail"].includes(e)&&s.winner===null)return {...s,winner:e};
  if(e==="stop"&&!s.stopped&&!s.retired)return {...s,stopped:true,winner:s.winner??"cancel"};
  if(e==="guest_claim"&&s.released&&s.winner==="ready"&&!s.stopped&&!s.claim&&!s.retired)return {...s,claim:"guest"};
  if(e==="cleanup_claim"&&s.released&&s.winner!==null&&(s.stopped||s.winner!=="ready")&&!s.claim&&!s.retired)return {...s,claim:"cleanup"};
  if(e==="guest_resume"&&s.claim==="guest"&&!s.stopped&&!s.resumed&&!s.finished)return {...s,resumed:true};
  if(e==="finish"&&s.claim&&!s.finished&&(s.claim==="cleanup"||s.resumed||s.stopped))return {...s,finished:true};
  if(e==="retire"&&s.released&&s.winner!==null&&!s.retired&&(s.claim?s.finished:(s.stopped||s.winner!=="ready")))return {...s,retired:true};
  if(e==="quiesce"&&s.retired&&!s.quiescent)return {...s,quiescent:true};
  if(e==="reclaim"&&s.quiescent&&!s.reclaimed)return {...s,reclaimed:true};
  return s;
 }
 function valid(s){return s.parked&&s.winner!==null&&s.retired&&!s.loss}
 function assert(ok,msg){if(!ok)throw Error(msg)}
 const seen=new Set(),q=[initial];let edges=0;
 while(q.length){const s=q.pop(),k=JSON.stringify(s);if(seen.has(k))continue;seen.add(k);
  for(const e of events){const n=step(s,e);edges++;
   assert(s.winner===null||n.winner===s.winner,"winner rewritten");
   assert(!n.parked||n.released,"park without lease release");
   if(!s.parked&&n.parked)assert(e==="release"&&s.winner===null,"fabricated park");
   assert(!n.claim||(n.winner!==null&&n.released),"premature claim");
   assert(n.claim!=="guest"||n.winner==="ready","non-ready guest claim");
   assert(!n.resumed||n.claim==="guest","cleanup reported as guest resume");
   if(!s.resumed&&n.resumed)assert(!s.stopped&&!s.finished,"resume after stop or finish");
   if(s.claim)assert(n.claim===s.claim,"duplicate/replaced claim");
   if(s.resumed)assert(n.resumed,"resume lost");
   if(s.retired)assert(n.retired,"retirement lost");
   assert(!n.reclaimed||(n.retired&&n.quiescent&&n.released&&(!n.claim||n.finished)),"premature reclaim");
   if(["stale","wrong_domain"].includes(e))assert(n===s,"foreign event mutated state");
   if(s.loss)assert(n.loss&&!valid(n),"loss not sticky");
   if(!n.parked)assert(!valid(n),"fast path fabricated a wait receipt");
   q.push(n);
  }
 }
 const trace=(...es)=>es.reduce(step,initial);
 const early=trace("register","ready","release","guest_claim","guest_resume","finish","retire","quiesce","reclaim");
 assert(early.reclaimed&&!early.parked&&!valid(early),"early wake misclassified");
 const late=trace("register","release","ready","guest_claim","guest_resume","finish","retire","quiesce","reclaim");
 assert(late.reclaimed&&valid(late),"genuine wait lost");
 assert(!valid(step(late,"loss")),"late loss did not invalidate receipt");
 const stop=trace("register","release","ready","guest_claim","stop","guest_resume","finish","retire","quiesce","reclaim");
 assert(stop.reclaimed&&!stop.resumed&&stop.winner==="ready","stop rewrote winner or resumed guest");
 const cleanup=trace("register","release","fail","cleanup_claim","guest_resume","finish","retire","quiesce","reclaim");
 assert(cleanup.reclaimed&&!cleanup.resumed&&cleanup.claim==="cleanup","cleanup conflated with guest");
 const noDispatch=trace("register","release","cancel","retire","quiesce","reclaim");
 assert(noDispatch.reclaimed&&noDispatch.claim===null,"no-dispatch retirement unreachable");
 return {states:seen.size,transitions:edges,directedTraces:5};
}
console.log(JSON.stringify({lifecycle:lifecycle()}));

// Independent release/publication interleaving negative controls.
function releaseRace(){
 // Exhaust all order-preserving interleavings of observer reads and producer.
 function permutations(threads){let result=[];function visit(prefix,rest){if(rest.every(t=>t.length===0)){result.push(prefix);return}for(let i=0;i<rest.length;i++)if(rest[i].length){let next=rest.map(t=>t.slice());let e=next[i].shift();visit([...prefix,e],next)}}visit([],threads);return result}
 function check(ok,msg){if(!ok)throw Error(msg)}
 const broken=[];
 for(const observer of [["read","release"],["release","read"]]){
  for(const trace of permutations([observer,["publish"]])){
   let pending=true,observed=null,truth=null;
   for(const event of trace){
    if(event==="read")observed=pending;
    if(event==="release")truth=pending;
    if(event==="publish")pending=false;
   }
   if(observed!==truth)broken.push(trace.join(" -> "));
  }
 }
 check(broken.length===2,"negative controls failed to expose both snapshot races");
 let cases=0;
 // Proposed abstract authority word: release and publication are indivisible
 // operations on the same state; cancel/fail arbitrate the same winner slot.
 // This is SC linearization, not a proof of a Java/C memory-order implementation.
 for(const trace of permutations([["release"],["ready"],["cancel"],["fail"]])){
  let winner=null,released=false,parked=false;let winnerAtRelease=null;
  for(const e of trace){
   if(e==="release"){winnerAtRelease=winner;released=true;parked=winner===null}
   else if(winner===null)winner=e;
  }
  check(released&&winner!==null,"missing release or winner");
  check(parked===(winnerAtRelease===null),"incorrect atomic classification");
  check(winner===trace.find(e=>e!=="release"),"terminal winner rewritten");
  cases++;
 }
 check(cases===24,"incomplete permutation enumeration");
 return {splitSnapshotCounterexamples:broken,atomicLinearizations:cases};
}
console.log(JSON.stringify({releaseRace:releaseRace()}));

// Independent two-generation callback-claim/delivery model.
function callbackReuse(){
 // Two bounded wait generations. Claiming a producer callback and delivering
 // its payload are separate steps. Cancellation can retire the logical wait
 // while a callback is already claimed. Payload storage belongs to the
 // registration; stale delivery cannot touch a reused scheduler slot.
 const initial={epoch:0,active:false,released:false,winner:0,payload:0,dispatched:false,callbacks:[0,0]};
 const events=["begin","release","cancel","dispatch","retire","claim1","deliver1","claim2","deliver2"];
 function step(s,e,checkEpoch=true){
  if(e==="begin"&&!s.active&&s.epoch<2)return {...s,epoch:s.epoch+1,active:true,released:false,winner:0,payload:0,dispatched:false};
  if(e==="release"&&s.active&&!s.released)return {...s,released:true};
  if(e==="cancel"&&s.active&&!s.winner)return {...s,winner:2};
  if(e==="dispatch"&&s.active&&s.released&&s.winner===1&&!s.dispatched)return {...s,dispatched:true};
  if(e==="retire"&&s.active&&s.released&&(s.winner===2||s.dispatched))return {...s,active:false};
  if(e.startsWith("claim")){
   const g=Number(e.slice(-1));
   if(s.active&&s.epoch===g&&s.callbacks[g-1]===0&&!s.winner){
    const callbacks=s.callbacks.slice();callbacks[g-1]=1;return {...s,callbacks};
   }
  }
  if(e.startsWith("deliver")){
   const g=Number(e.slice(-1));
   if(s.callbacks[g-1]===1){
    const callbacks=s.callbacks.slice();callbacks[g-1]=2;
    // A claimed callback may still finish after detach/cancellation.
    // Only an authenticated current generation may publish its payload.
    if(s.active&&!s.winner&&(!checkEpoch||s.epoch===g))return {...s,callbacks,winner:1,payload:g};
    return {...s,callbacks};
   }
  }
  return s;
 }
 const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 const seen=new Set(),q=[initial];let transitions=0,stale=0;
 while(q.length){
  const s=q.pop(),k=JSON.stringify(s);if(seen.has(k))continue;seen.add(k);
  for(const e of events){
   const n=step(s,e);transitions++;
   assert(n.winner!==1||n.payload===n.epoch,"foreign payload published");
   assert(!n.dispatched||(n.released&&n.winner===1&&n.payload===n.epoch),"dispatch before authenticated payload");
   if(s.epoch===n.epoch&&s.winner)assert(n.winner===s.winner&&n.payload===s.payload,"terminal publication rewritten");
   if(e==="deliver1"&&s.epoch===2&&s.callbacks[0]===1){
    stale++;
    for(const key of ["epoch","active","released","winner","payload","dispatched"])assert(s[key]===n[key],"old callback changed current wait");
   }
   q.push(n);
  }
 }
 const witness=["begin","claim1","release","cancel","retire","begin","deliver1"];
 const unsafe=witness.reduce((s,e)=>step(s,e,false),initial);
 const safe=witness.reduce((s,e)=>step(s,e,true),initial);
 assert(unsafe.winner===1&&unsafe.payload===1&&unsafe.epoch===2,"negative control not reachable");
 assert(safe.epoch===2&&safe.winner===0&&safe.payload===0,"generation fence failed");
 assert(stale>0,"stale delivery untested");
 return {states:seen.size,transitions,staleDeliveryEdges:stale,unfencedCounterexample:witness};
}
console.log(JSON.stringify({callbackReuse:callbackReuse()}));

// Bounded WAITING-cancellation preparation model; queued cancellation,
// native revocation and Java weak memory are outside this abstraction.
function cleanupPreparation(){
 const initial={phase:"waiting",lease:true,epoch:1,payload:0,preparing:false,debt:0,cleanup:false,revoked:false,retired:false,oldClaimed:false};
 const events=["claim_old","deliver_old","release","cancel_prepare","revoke_done","dispatch","enter_cleanup","cleanup_publish","terminate","retire"];
 function step(s,e){
  if(s.retired)return s;
  switch(e){
   case "claim_old": if(s.epoch===1&&s.phase==="waiting"&&!s.oldClaimed)return {...s,oldClaimed:true};break;
   case "deliver_old": if(s.oldClaimed&&s.epoch===1&&s.phase==="waiting"&&!s.preparing&&!s.payload)return {...s,oldClaimed:false,payload:1};if(s.oldClaimed)return {...s,oldClaimed:false};break;
   case "release": if(s.lease)return {...s,lease:false};break;
   case "cancel_prepare": if(s.phase==="waiting"&&!s.preparing&&!s.cleanup&&!s.revoked)return {...s,epoch:0,payload:0,preparing:true,debt:s.debt+1};break;
   case "revoke_done": if(s.preparing)return {...s,preparing:false,debt:s.debt-1,revoked:true,payload:s.phase==="waiting"?2:0};break;
   case "dispatch": if(s.phase==="waiting"&&!s.lease&&!s.preparing&&s.payload)return {...s,phase:"queued",debt:s.debt+1};break;
   case "enter_cleanup": if(s.phase==="queued"&&s.payload===2&&s.revoked)return {...s,phase:"waiting",epoch:2,payload:0,cleanup:true,debt:s.debt-1};break;
   case "cleanup_publish": if(s.cleanup&&s.phase==="waiting"&&!s.payload)return {...s,payload:3};break;
   case "terminate": if(s.phase!=="terminal")return {...s,phase:"terminal",payload:0,debt:s.debt-(s.phase==="queued"?1:0)};break;
   case "retire": if(s.phase==="terminal"&&!s.lease&&s.debt===0)return {...s,retired:true};break;
  }
  return s;
 }
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 let q=[initial],seen=new Set(),transitions=0,stale=0;
 while(q.length){
  let s=q.pop(),k=JSON.stringify(s);if(seen.has(k))continue;seen.add(k);
  for(const e of events){let n=step(s,e);transitions++;
   check(n.debt>=0,"retirement debt underflow");
   check(!n.preparing||(n.debt>0&&n.epoch===0&&n.payload===0),"preparation without debt or epoch revocation");
   check(!n.retired||(!n.lease&&!n.preparing&&n.debt===0),"premature retirement");
   if(s.preparing&&e==="dispatch")check(n===s,"dispatch during revocation");
   if(s.cleanup&&e==="cancel_prepare")check(n===s,"old cancellation entered shielded cleanup");
   if(s.epoch===2&&s.oldClaimed&&e==="deliver_old"){stale++;check(n.payload===s.payload&&n.epoch===s.epoch,"stale payload mutation");}
   if(!s.cleanup&&n.cleanup)check(s.revoked&&!s.preparing,"cleanup before revocation");
   q.push(n);
  }
 }
 const trace=(...es)=>es.reduce(step,initial);
 let terminal=trace("claim_old","cancel_prepare","release","terminate","retire");
 check(!terminal.retired&&terminal.debt===1,"terminal cancellation lost outstanding revoker debt");
 terminal=["revoke_done","retire"].reduce(step,terminal);
 check(terminal.retired,"retirement after revoker completion unreachable");
 let cleanup=trace("claim_old","cancel_prepare","release","revoke_done","dispatch","enter_cleanup","deliver_old","cleanup_publish");
 check(cleanup.epoch===2&&cleanup.payload===3,"shielded cleanup failed");
 // Deliberately omit the debt fence to verify the negative control.
 let unsafe=trace("cancel_prepare","release","terminate");
 unsafe={...unsafe,debt:0};
 check(step(unsafe,"retire").retired&&unsafe.preparing,"missing-debt counterexample not reproduced");
 check(stale>0,"stale edge unreachable");
 return {states:seen.size,transitions,staleCleanupEdges:stale,directedTraces:2,negativeControls:1};
}
console.log(JSON.stringify({cleanupPreparation:cleanupPreparation()}));
