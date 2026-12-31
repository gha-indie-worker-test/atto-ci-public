// Abstract one-descriptor rejected-registration/STOP interleaving; not native implementation proof.
function verify(){
 // One preparation, one caller-owned wake; STOP and rollback can interleave.
 const init={sealed:false,phase:0,desc:0,wake:1,out:0,result:0,throws:false};
 // phase 0 entry,1 begun,2 rejected,3 finished; desc 0 inactive,1 preparing; wake 1 caller,0 refunded.
 const ops=["begin","beginNull","reject","seal","rollback","refund"];
 function step(s,op,m){
  const t={...s};
  if(op==="begin"&&s.phase===0){if(s.sealed){t.phase=3;t.result=1;}else{t.phase=1;t.desc=1;t.out=1;}}
  if(op==="beginNull"&&s.phase===0){t.phase=3;t.result=1;if(m==="orphan"){t.desc=1;}}
  if(op==="reject"&&s.phase===1){t.phase=2;}
  if(op==="seal"){t.sealed=true;t.desc=0;}
  if(op==="rollback"&&s.phase===2){t.phase=3;t.result=1;if(!s.desc&&m==="stopThrow")t.throws=true;t.desc=0;if(m==="consumeWake")t.wake=0;}
  if(op==="refund"&&s.phase===3&&s.wake)t.wake=0;
  return t;
 }
 function invariant(s,op,t){
  if(t.desc&&!t.out)return "ownerless descriptor";
  if(t.throws)return "STOP-detached rollback threw";
  if(t.phase===3&&t.desc)return "finished with live descriptor";
  if(op!=="refund"&&t.wake!==s.wake)return "rejected registration consumed caller wake";
  return null;
 }
 function explore(m){const q=[{s:init,trace:[]}],seen=new Set([JSON.stringify(init)]);let transitions=0,stopRace=false;for(let j=0;j<q.length;j++){const {s,trace}=q[j];if(s.sealed&&s.phase===2&&!s.desc)stopRace=true;for(const op of ops){const t=step(s,op,m),err=invariant(s,op,t);transitions++;if(err)return {err,trace:[...trace,op]};const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,op]});}}}return {states:seen.size,transitions,stopRace};}
 const baseline=explore("none");if(baseline.err||!baseline.stopRace)throw Error(JSON.stringify(baseline));const detected={};for(const m of ["orphan","stopThrow","consumeWake"]){const r=explore(m);if(!r.err)throw Error("undetected "+m);detected[m]=r;}return {baseline,detected};
}
console.log(JSON.stringify(verify(),null,2));
