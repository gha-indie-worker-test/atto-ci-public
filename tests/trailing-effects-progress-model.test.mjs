// Exhaustive finite abstract transition system, NOT a compiler or runtime proof.
// Bits: outlives=1, pinned provenance=2, noninterference=4,
// synchronization/progress=8, cancellation/retirement fence=16.
import test from 'node:test';
import assert from 'node:assert/strict';
function explore(mode="sound"){
 const init={phase:"running",guard:false,loan:"none",proof:0,quiet:false};
 const key=s=>JSON.stringify(s);
 const queue=[{s:init,trace:[]}],seen=new Set([key(init)]);let transitions=0;
 const inv=s=>{if(s.phase==="suspended"&&(s.guard||s.loan==="actor"||(s.loan==="local"&&s.proof!==31)))return "invalid suspension";if(s.phase==="retired"&&(!s.quiet||s.guard||s.loan!=="none"))return "premature retirement";return null};
 function next(s){const a=[];const add=(label,patch)=>a.push([label,{...s,...patch}]);
 if(s.phase==="running"){
 if(!s.guard&&s.loan!=="actor")add("acquire",{guard:true});
 if(s.guard&&s.loan!=="actor")add("release",{guard:false});
 if(s.loan==="none"){
 if(s.guard)add("borrow actor",{loan:"actor"});
 for(let proof=0;proof<32;proof++)add("borrow local "+proof,{loan:"local",proof});
 }
 if(s.loan!=="none")add("last use",{loan:"none",proof:0});
 const safeGuard=!s.guard||mode==="guard";
 const safeLoan=s.loan==="none"||(s.loan==="local"&&(s.proof===31||(mode==="pin"&&(s.proof&2)!==0)));
 if(safeGuard&&safeLoan)add("await",{phase:"suspended"});
 }
 if(s.phase==="suspended")add("resume",{phase:"running"});
 if(s.phase==="running"||s.phase==="suspended")add("cancel",{phase:"cancelled"});
 if(s.phase==="cancelled"){
 if(s.loan!=="none")add("cleanup loan",{loan:"none",proof:0});
 if(s.guard&&s.loan!=="actor")add("cleanup guard",{guard:false});
 if(!s.guard&&s.loan==="none"&&!s.quiet)add("observe physical quiescence",{quiet:true});
 if(s.quiet||mode==="retire")add("retire",{phase:"retired"});
 }
 return a;
 }
 for(let i=0;i<queue.length;i++){const {s,trace}=queue[i];const err=inv(s);if(err)return {states:seen.size,transitions,violation:err,trace};for(const [label,t] of next(s)){transitions++;if(!seen.has(key(t))){seen.add(key(t));queue.push({s:t,trace:[...trace,label]});}}}
 return {states:seen.size,transitions,violation:null};
}
test('reachable abstract states preserve suspension and retirement invariants',()=>{
 const r=explore();
 assert.equal(r.violation,null);
 assert.ok(r.states>100);
});
test('weakened admission rules have concrete reachable counterexamples',()=>{
 for(const mode of ['guard','pin','retire']){
  const r=explore(mode);
  assert.ok(r.violation,mode);
  assert.ok(r.trace.length,mode);
 }
});
