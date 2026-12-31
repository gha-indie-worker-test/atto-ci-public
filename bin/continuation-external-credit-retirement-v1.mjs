// Abstract credit conservation with external leases; no native memory or concurrency proof.
function verifyRetirement(){
 const initial={phase:"open",pending:0,running:0,external:0,returned:0,accepted:0};
 const events=["admit","claim","cancel","finish","retain","release","close","reclaim"];
 const limit=3;
 function step(s,e){
  const n={...s};
  if(e==="admit"&&s.phase==="open"&&s.pending+s.running<2&&s.accepted<limit){n.pending++;n.accepted++;}
  if(e==="claim"&&s.phase==="open"&&s.pending){n.pending--;n.running++;}
  if(e==="cancel"&&s.pending){n.pending--;n.returned++;}
  if(e==="finish"&&s.running){n.running--;n.returned++;}
  if(e==="retain"&&s.phase==="open"&&s.external<2)n.external++;
  if(e==="release"&&s.external)n.external--;
  if(e==="close"&&s.phase==="open"){n.phase="closed";n.returned+=s.pending;n.pending=0;}
  if(e==="reclaim"&&s.phase==="closed"&&s.running===0&&s.external===0&&s.pending===0)n.phase="reclaimed";
  return n;
 }
 const key=JSON.stringify;
 function check(s,e,n){
  const assert=(v,m)=>{if(!v)throw Error(m);};
  assert(n.pending>=0&&n.running>=0&&n.external>=0&&n.external<=2,"nonnegative bounded counts");
  assert(n.pending+n.running<=2,"continuation capacity");
  assert(n.accepted===n.pending+n.running+n.returned,"credit conservation");
  assert(n.accepted>=s.accepted&&n.returned>=s.returned,"monotone ledger");
  if(s.phase!=="open"){assert(n.phase!=="open"&&n.accepted===s.accepted&&n.external<=s.external,"sealed admission");}
  if(n.phase!=="open")assert(n.pending===0,"closed pending");
  if(n.phase==="reclaimed")assert(n.running===0&&n.external===0&&n.returned===n.accepted,"premature reclamation");
  if(s.phase==="reclaimed")assert(key(s)===key(n),"terminal stability");
  if(e!=="release")assert(n.external>=s.external,"external release without event");
  if(e!=="finish")assert(n.running>=s.running,"execution release without finish");
 }
 const q=[initial],seen=new Set([key(initial)]);let transitions=0,progress=0;
 for(let i=0;i<q.length;i++){const s=q[i];for(const e of events){const n=step(s,e);check(s,e,n);transitions++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
 if(s.phase==="closed"){const rank=s.running+s.external;const possible=events.some(e=>{const n=step(s,e);return rank? n.running+n.external<rank:n.phase==="reclaimed";});if(!possible)throw Error("no drain path");progress++;}
 }
 const trace=(...es)=>es.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},initial);
 const assert=x=>{if(!x)throw Error("trace failed");};
 const pinned=trace("admit","claim","retain","close");
 assert(trace("admit","claim","retain","close","reclaim").phase==="closed");
 assert(trace("admit","retain","close","release","reclaim").phase==="reclaimed");
 assert(trace("admit","claim","retain","close","finish","reclaim").phase==="closed");
 assert(trace("admit","claim","retain","close","release","finish","reclaim").phase==="reclaimed");
 assert(trace("close","admit","retain").accepted===0);
 const mutations=[[pinned,"reclaim",{...pinned,phase:"reclaimed"}],[pinned,"close",{...pinned,external:0}],[pinned,"close",{...pinned,running:0,returned:pinned.returned+1}],[pinned,"admit",{...pinned,accepted:pinned.accepted+1,pending:1}]];
 for(const [s,e,n] of mutations){let rejected=false;try{check(s,e,n);}catch{rejected=true;}assert(rejected);}
 return {subject:"bounded_atomic_reference_only",states:seen.size,transitions,conditional_progress_checks:progress,trace_controls:5,mutation_controls:mutations.length,backend_refinement:"NOT_PROVEN"};
}
console.log(JSON.stringify(verifyRetirement()));
