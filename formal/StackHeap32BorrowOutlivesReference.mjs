// Additional finite refinement: storage-kind placement is necessary, not sufficient.
// A heap borrow must be live at admission and its allocation must outlive the destination.
// Time intervals are an abstract proof domain, not an implementation clock or lifetime oracle.
function verifyLifetime(){
  // Finite half-open time intervals model allocation and destination lifetimes.
  // Owner-local heap does NOT imply that the allocation outlives the destination.
  const intervals=[];for(let start=0;start<5;start++)for(let end=start+1;end<=5;end++)intervals.push([start,end]);
  let cases=0,accepted=0;const mutants={sameActorOnly:0,ignoreStart:0,ignoreEnd:0,ignoreEpoch:0,allowRetired:0};
  for(const a of intervals)for(const d of intervals)for(let now=0;now<5;now++)for(const owner of [0,1])for(const actor of [0,1])for(const generation of [0,1,2])for(const expectedGeneration of [0,1,2])for(const live of [false,true]){
    const times=Array.from({length:d[1]-d[0]},(_,i)=>d[0]+i);
    const oracle=live&&owner===actor&&generation===expectedGeneration&&a[0]<=now&&now<a[1]&&now<=d[0]&&times.every(t=>a[0]<=t&&t<a[1]);
    const base=live&&owner===actor&&generation===expectedGeneration&&a[0]<=now&&now<a[1]&&now<=d[0];
    const impl=base&&a[0]<=d[0]&&d[1]<=a[1];
    if(oracle!==impl)throw Error("lifetime mismatch");cases++;if(impl)accepted++;
    const alternatives={sameActorOnly:base,ignoreStart:live&&owner===actor&&generation===expectedGeneration&&now<a[1]&&now<=d[0]&&d[1]<=a[1],ignoreEnd:base&&a[0]<=d[0],ignoreEpoch:live&&owner===actor&&a[0]<=now&&now<a[1]&&now<=d[0]&&a[0]<=d[0]&&d[1]<=a[1],allowRetired:owner===actor&&generation===expectedGeneration&&a[0]<=now&&now<a[1]&&now<=d[0]&&a[0]<=d[0]&&d[1]<=a[1]};
    for(const m of Object.keys(mutants))if(alternatives[m]!==oracle)mutants[m]++;
  }
  if(Object.values(mutants).some(n=>n===0))throw Error("undetected lifetime mutant");
  return {cases,accepted,mutants};
}
console.log(JSON.stringify(verifyLifetime()));
