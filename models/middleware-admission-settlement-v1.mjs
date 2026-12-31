// Abstract single-stage admission/settlement linearization. Atomic steps, no memory-order proof.
function verify(){
 // One stage, one next call (with an optional duplicate), one parent, one child.
 // claim includes publication of runtime-owned placeholder; dispatch may follow later.
 const init={claimed:false,settled:false,placeholder:false,dispatched:0,childDone:false,published:false,observerDone:false,retired:false,cleanup:false};
 const ops=["claim","dispatch","parent","child","observe","publish","cleanup","retire"];
 const mutants=["lateClaim","missingPlaceholder","duplicateDispatch","observerDrain","earlyRetire"];
 function step(s,op,m){const t={...s};
  if(op==="claim"&&!s.claimed&&(!s.settled||m==="lateClaim")){t.claimed=true;t.placeholder=m!=="missingPlaceholder";}
  if(op==="dispatch"&&s.claimed&&(!s.dispatched||m==="duplicateDispatch")){t.dispatched++;t.placeholder=true;}
  if(op==="parent")t.settled=true;
  if(op==="child"&&s.dispatched)t.childDone=true;
  if(op==="observe"){t.observerDone=true;if(m==="observerDrain"&&s.claimed)t.childDone=true;}
  if(op==="publish"&&s.settled&&(!s.placeholder||s.childDone))t.published=true;
  if(op==="cleanup"&&s.childDone)t.cleanup=true;
  if(op==="retire"&&s.published&&(!s.claimed||s.cleanup||m==="earlyRetire"))t.retired=true;
  return t;
 }
 function check(s,op,t){
  if(s.settled&&!s.claimed&&t.claimed)return "admission after settlement";
  if(t.claimed&&!t.placeholder)return "claim without placeholder";
  if(t.dispatched>1)return "duplicate dispatch";
  if(op==="observe"&&s.childDone!==t.childDone)return "observer settled child";
  if(t.published&&(!t.settled||t.claimed&&!t.childDone))return "early parent publication";
  if(t.retired&&t.claimed&&!t.cleanup)return "retired before cleanup";
  return null;
 }
 function explore(m){const q=[{s:init,trace:[]}],seen=new Set([JSON.stringify(init)]);let transitions=0;const witness={parentFirst:false,claimFirst:false,claimPendingAtSettlement:false};
  for(let j=0;j<q.length;j++){const {s,trace}=q[j];if(s.published&&!s.claimed)witness.parentFirst=true;if(s.retired&&s.claimed)witness.claimFirst=true;if(s.claimed&&s.settled&&!s.dispatched&&!s.published)witness.claimPendingAtSettlement=true;
   for(const op of ops){const t=step(s,op,m),err=check(s,op,t);transitions++;if(err)return {err,trace:[...trace,op]};const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,op]});}}}
  return {states:seen.size,transitions,witness};
 }
 const baseline=explore("none");if(baseline.err||!Object.values(baseline.witness).every(Boolean))throw Error(JSON.stringify(baseline));const detected={};for(const m of mutants){const r=explore(m);if(!r.err)throw Error("undetected "+m);detected[m]=r;}return {baseline,detected};
}
console.log(JSON.stringify(verify(),null,2));
