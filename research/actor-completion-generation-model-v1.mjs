// HOST_ONLY finite abstraction: one reusable slot, two allocation generations,
// two queues, up to two submissions per queue/generation, two abstract cells.
// No actual device, compiler lowering, concurrency memory ordering, or liveness proof.
function verify() {
 const initial={g:1,phase:0,lost:false,quiescent:false,seq:[0,0],active:[null,null],ledger:[null,null]};
 const maskOverlap=(a,b)=>(a.range&b.range)!==0&&(a.write||b.write);
 const key=JSON.stringify;
 function transitions(s,mutant) {
  const result=[];
  const add=(label,patch)=>result.push([label,{...s,...patch}]);
  const set=(a,i,v)=>a.map((x,j)=>i===j?v:x);
  if(s.phase===0&&!s.lost)for(let i=0;i<2;i++)if(!s.active[i]&&s.seq[i]<2){
   for(const range of [1,2,3])for(const write of [false,true]){
    const op={g:s.g,q:i,n:s.seq[i]+1,range,write,cancel:false};
    if(mutant!=="ignore_overlap"&&s.active.some(x=>x&&maskOverlap(x,op)))continue;
    add(`submit q${i} #${op.n} range${range} ${write?"W":"R"}`,{seq:set(s.seq,i,op.n),active:set(s.active,i,op),ledger:set(s.ledger,i,op)});
   }
  }
  for(let i=0;i<2;i++){
   const a=s.active[i];
   if(a&&!a.cancel){
    const op={...a,cancel:true};
    add(`cancel q${i}`,{active:set(s.active,i,op),ledger:set(s.ledger,i,mutant==="cancel_clears_debt"?null:op)});
   }
   if(a&&!s.lost){
    add(`complete g${a.g}/q${i}/${a.n}`,{active:set(s.active,i,null),ledger:set(s.ledger,i,null)});
   }
   if(a){
    // Old receipts have completed before a new submission or a slot reincarnation.
    // Valid replay is a no-op. Count it as an explored transition.
    if(a.n>1)add(`duplicate receipt g${s.g}/q${i}/${a.n-1}`,mutant==="ignore_sequence"?{ledger:set(s.ledger,i,null)}:{});
    if(s.g>1)add(`old-generation receipt g1/q${i}/${a.n}`,mutant==="ignore_generation"?{ledger:set(s.ledger,i,null)}:{});
   }
  }
  if(s.phase===0)add("retire owner",{phase:1});
  if(s.phase<2&&!s.lost)add("device loss",{lost:true,quiescent:false,phase:1});
  if(s.lost&&!s.quiescent)add("trusted device quiescence",{quiescent:true,active:[null,null],ledger:[null,null]});
  if(s.phase===1&&!s.ledger.some(Boolean)&&(!s.lost||s.quiescent||mutant==="loss_is_quiescence"))add("finalize",{phase:2});
  if(s.phase===2)add("reclaim",{phase:3});
  if(s.phase===3&&s.g===1)add("reuse slot as generation 2",{...initial,g:2});
  return result;
 }
 function invariant(s){
  if(s.active[0]&&s.active[1]&&maskOverlap(...s.active))return "conflicting ranges";
  for(let i=0;i<2;i++)if(key(s.active[i])!==key(s.ledger[i]))return "lost physical obligation";
  if(s.phase>=2&&(s.active.some(Boolean)||(s.lost&&!s.quiescent)))return "finalization before quiescence";
  if(s.active.some(x=>x&&x.g!==s.g))return "cross-generation access";
  return null;
 }
 function explore(mutant){
  const queue=[initial],seen=new Map([[key(initial),0]]),parents=[[-1,""]];let edges=0,terminal=0,replays=0,reuse=0;
  for(let i=0;i<queue.length;i++){
   const s=queue[i],failure=invariant(s);
   if(failure){const path=[];for(let j=i;parents[j][0]>=0;j=parents[j][0])path.push(parents[j][1]);return {failure,path:path.reverse()};}
   const ts=transitions(s,mutant);
   if(!ts.length){terminal++;if(s.phase!==3||s.g!==2)throw Error("unexpected dead end");}
   for(const [label,t] of ts){edges++;if(label.includes("receipt"))replays++;if(label.startsWith("reuse"))reuse++;const k=key(t);if(!seen.has(k)){seen.set(k,queue.length);parents.push([i,label]);queue.push(t);}}
  }
  return {states:seen.size,edges,terminal,replays,reuse};
 }
 const baseline=explore("baseline");if(baseline.failure||!baseline.replays||!baseline.reuse||!baseline.terminal)throw Error(JSON.stringify(baseline));
 const mutations={};
 for(const m of ["ignore_overlap","cancel_clears_debt","ignore_sequence","ignore_generation","loss_is_quiescence"]){const r=explore(m);if(!r.failure)throw Error("undetected "+m);mutations[m]=r;}
 return {baseline,mutations};
}
console.log(JSON.stringify(verify(),null,2));
