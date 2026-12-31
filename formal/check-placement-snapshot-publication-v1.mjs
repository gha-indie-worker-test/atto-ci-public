// Two serialized writers, one reader, SC events; cross-field coherence only.
// Unaccepted samples are inconclusive, not a proof of fallback progress.
function verify(){
 const results={schedules:0,accepted:0,inconclusive:0,mutants:{skipEpochCheck:0,acceptOdd:0,wrapEpoch:0}};
 const writers=["begin","a","b","end","begin","a","b","end"], readers=["first","a","b","last"];
 function replay(order,mutant=""){
  let epoch=0,a=0,b=0,version=0;const r={};
  for(const e of order){
   if(e[0]==="w"){
    if(e[1]==="begin"){version++;epoch++}
    else if(e[1]==="a")a=version;
    else if(e[1]==="b")b=version;
    else epoch++;
    if(mutant==="wrapEpoch")epoch%=2;
   }else if(e[1]==="first"||e[1]==="last")r[e[1]]=epoch;
   else r[e[1]]=e[1]==="a"?a:b;
  }
  const accepted=(mutant==="skipEpochCheck"||r.first===r.last)&&(mutant==="acceptOdd"||r.first%2===0);
  const coherent=r.a===r.b; // Only cross-field coherence; not a linearizability proof.
  return {accepted,coherent};
 }
 function visit(w,r,order){
  if(w===writers.length&&r===readers.length){
   results.schedules++;const v=replay(order);if(v.accepted){results.accepted++;if(!v.coherent)throw Error("torn accepted snapshot")}else results.inconclusive++;
   for(const m of Object.keys(results.mutants)){const v=replay(order,m);if(v.accepted&&!v.coherent)results.mutants[m]++}
   return;
  }
  if(w<writers.length)visit(w+1,r,[...order,["w",writers[w]]]);
  if(r<readers.length)visit(w,r+1,[...order,["r",readers[r]]]);
 }
 visit(0,0,[]);
 for(const n of Object.values(results.mutants))if(!n)throw Error("undetected mutant");
 return results;
}
console.log(JSON.stringify(verify()));
