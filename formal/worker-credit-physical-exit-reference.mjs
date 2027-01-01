// Draft standalone bounded reference, not production runtime evidence.
// Run: node formal/worker-credit-physical-exit-reference.mjs
// Scope: test(runtime): model worker capacity retained through cancelled physical work.
// Reconcile with existing contracts and connect to real runtime/guest traces before promotion.
const run = function(assert){const seen=new Set(),todo=[[0,0,0]],cap=2;let transitions=0;while(todo.length){const s=todo.pop(),key=s.join("");if(seen.has(key))continue;seen.add(key);const active=s.filter(x=>x!==0).length;assert(active<=cap,"physical worker bound");for(let i=0;i<s.length;i++){let options=[];if(s[i]===0&&active<cap)options=[1];if(s[i]===1)options=[2,0];if(s[i]===2)options=[0];for(const v of options){const t=s.slice();t[i]=v;todo.push(t);transitions++}}}assert(seen.size===19,"all valid states");const cancelled=[2,2,0];assert(cancelled.filter(x=>x===1).length===0&&cancelled.filter(x=>x!==0).length===cap,"negative control: logical cancellation frees no slot");return {states:seen.size,transitions}};
console.log(JSON.stringify(run((ok,msg)=>{if(!ok)throw new Error(msg)})));

// Independent bounded ticket-aware model. Two physical credits, three slots,
// four monotonic admissions. Not a proof of production runtime or liveness.
function verifyWorkerCredits(){
 const cap=2, slots=3, generationLimit=4;
 const initial={next:0,phase:[0,0,0],ticket:[0,0,0]};
 const key=s=>JSON.stringify(s), check=(ok,msg)=>{if(!ok)throw Error(msg)};
 function step(s,op,i,t,mutation=""){
  const n={next:s.next,phase:[...s.phase],ticket:[...s.ticket]};
  const occupied=s.phase.filter(p=>p!==0).length;
  if(op==="start"&&s.phase[i]===0&&s.next<generationLimit&&
    (mutation==="cancel-frees-credit"?s.phase.filter(p=>p===1).length:occupied)<cap){
   n.phase[i]=1;n.ticket[i]=++n.next;
  }else if(op==="cancel"&&s.phase[i]===1&&s.ticket[i]===t){
   n.phase[i]=2;
  }else if(op==="exit"&&s.phase[i]!==0&&(mutation==="ignore-exit-ticket"||s.ticket[i]===t)){
   n.phase[i]=0;n.ticket[i]=0;
  }
  return n;
 }
 function explore(mutation=""){
  const queue=[initial], seen=new Set([key(initial)]);
  let transitions=0, mismatched=0, cancelled=0;
  for(let j=0;j<queue.length;j++){
   const s=queue[j],occupied=s.phase.filter(p=>p!==0).length;
   for(let i=0;i<slots;i++)for(const op of ["start","cancel","exit"])for(const t of(op==="start"?[0]:[0,1,2,3,4])){
    const n=step(s,op,i,t,mutation);transitions++;
    const reason=n.phase.filter(p=>p!==0).length>cap?"physical capacity":op!=="start"&&s.phase[i]!==0&&s.ticket[i]!==t&&key(s)!==key(n)?"stale ticket changed state":op==="cancel"&&n.phase.filter(p=>p!==0).length!==occupied?"cancel released credit":null;
    if(reason)return {violation:reason,witness:{s,op,i,t,n}};
    check(n.phase.every((p,k)=>(p===0)===(n.ticket[k]===0)),"ticket occupancy");
    check(new Set(n.ticket.filter(Boolean)).size===n.ticket.filter(Boolean).length,"unique active tickets");
    check(n.next>=s.next&&n.next<=generationLimit,"generation bound");
    if(op!=="start"&&s.phase[i]!==0&&s.ticket[i]!==t)mismatched++;
    if(op==="cancel"&&s.phase[i]===1&&s.ticket[i]===t)cancelled++;
    const k=key(n);if(!seen.has(k)){seen.add(k);queue.push(n)}
   }
  }
  return {states:seen.size,transitions,mismatched,cancelled};
 }
 const baseline=explore();check(!baseline.violation,"baseline invariant");
 const capacity=explore("cancel-frees-credit"), stale=explore("ignore-exit-ticket");
 check(capacity.violation==="physical capacity","capacity mutation detected");
 check(stale.violation==="stale ticket changed state","ticket mutation detected");
 return {baseline,capacity,stale,scope:"bounded reference only"};
}
console.log(JSON.stringify(verifyWorkerCredits()));
