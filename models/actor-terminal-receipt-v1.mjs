// Abstract terminal publication and two observers; no memory model or deep diagnostic immutability proof.
function verify(){
 // Abstract one terminal owner, two independent observers. 0 pending,
 // 1 completed, 2 cancelled, 3 failed. cause stays diagnostic.
 const initial={owner:0,receipt:0,first:0,second:0,cause:0};
 const ops=["complete","cancel","fail","observe0","observe1","rewrite0","rewrite1","secondaryFault"];
 const mutants=["mutableReceipt","republish","differentOutcome","secondaryFaultWins"];
 function step(s,op,m){
  const t={...s};
  const publication={complete:1,cancel:2,fail:3}[op];
  if(publication&&(!s.owner||m==="republish")){t.owner=publication;t.receipt=publication;t.cause=publication===3?1:0;}
  if(op==="observe0"&&s.receipt)t.first=s.receipt;
  if(op==="observe1"&&s.receipt)t.second=m==="differentOutcome"?s.receipt%3+1:s.receipt;
  if((op==="rewrite0"&&s.first||op==="rewrite1"&&s.second)&&m==="mutableReceipt")t.receipt=s.receipt%3+1;
  if(op==="secondaryFault"&&s.owner&&m==="secondaryFaultWins"){t.owner=3;t.receipt=3;t.cause=2;}
  return t;
 }
 function invariant(s,t){
  if(s.owner&&(s.owner!==t.owner||s.cause!==t.cause))return "terminal publication changed";
  if(t.owner!==t.receipt)return "receipt differs from owner";
  if(t.first&&t.first!==t.owner||t.second&&t.second!==t.owner)return "observer disagrees";
  return null;
 }
 function explore(m){
  const q=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);let transitions=0;const witnesses=[false,false,false];
  for(let i=0;i<q.length;i++){const {s,trace}=q[i];if(s.owner&&s.first===s.owner&&s.second===s.owner)witnesses[s.owner-1]=true;
   for(const op of ops){const t=step(s,op,m),err=invariant(s,t);transitions++;if(err)return {err,trace:[...trace,op]};const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,trace:[...trace,op]});}}}
  return {states:seen.size,transitions,witnesses};
 }
 const baseline=explore("none");if(baseline.err||!baseline.witnesses.every(Boolean))throw Error(JSON.stringify(baseline));const detected={};for(const m of mutants){const r=explore(m);if(!r.err)throw Error("undetected "+m);detected[m]=r;}return {baseline,detected};
}
console.log(JSON.stringify(verify(),null,2));
